import axios from 'axios';
import Groq from 'groq-sdk';
import { CrawledSiteData } from './leadCrawlerScraper.service';
import { inferCountry } from './leadCrawlerUtils';

const EMAIL_REGEX = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,10}\b/g;
const OBFUSCATED_EMAIL_REGEX =
  /\b([a-zA-Z0-9._%+-]+)\s*(?:\[at\]|\(at\)|\{at\}|\s+at\s+)\s*([a-zA-Z0-9.-]+)\s*(?:\[dot\]|\(dot\)|\{dot\}|\s+dot\s+)\s*([a-zA-Z]{2,10})\b/gi;

const EMAIL_BAD_EXTENSIONS = [
  '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.ico', '.bmp',
  '.css', '.js', '.woff', '.woff2', '.ttf', '.map',
];

const EMAIL_BAD_DOMAINS = new Set([
  'example.com', 'example.org', 'example.net', 'domain.com', 'yourdomain.com',
  'email.com', 'test.com', 'sentry.io', 'sentry.wixpress.com', 'wixpress.com',
  'wix.com', 'squarespace.com', 'schema.org', 'w3.org', 'googleapis.com',
  'googleusercontent.com',
]);

const EMAIL_BAD_LOCAL_PREFIXES = [
  'yourname', 'username', 'email', 'name@', 'example', 'sample', 'test@', 'u003e',
];

const PHONE_CANDIDATE_REGEX =
  /(?<!\d)(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,5}\)?[\s.-]?){2,4}\d{3,5}(?!\d)/g;
const INDIAN_MOBILE_REGEX =
  /(?<!\d)(?:\+?91[\s.-]?|0)?([6-9]\d{4}[\s.-]?\d{5}|[6-9]\d{9})(?!\d)/g;
const WHATSAPP_CONTEXT_REGEX =
  /(?:whatsapp|whats\s*app|wa\.me|wa\s*number|chat\s*on\s*wa)[^0-9+]{0,35}(\+?\d[\d\s.\-()]{7,18}\d)/gi;
const WHATSAPP_URL_REGEX =
  /https?:\/\/(?:wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|web\.whatsapp\.com)[^\s"'<>)]+/gi;

const INSTAGRAM_REGEX = /https?:\/\/(?:www\.)?instagram\.com\/([a-zA-Z0-9_.]{2,40})\/?/gi;
const LINKEDIN_REGEX = /https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/(?:company|in|school|showcase)\/[a-zA-Z0-9\-_%]+\/?/gi;
const FACEBOOK_REGEX = /https?:\/\/(?:www\.|m\.)?facebook\.com\/(?!sharer|share\.php|dialog|plugins|tr\?)[a-zA-Z0-9.\-_/?=]+/gi;
const YOUTUBE_REGEX = /https?:\/\/(?:www\.)?youtube\.com\/(?:@[a-zA-Z0-9.\-_]+|channel\/[a-zA-Z0-9\-_]+|c\/[a-zA-Z0-9\-_]+|user\/[a-zA-Z0-9\-_]+)/gi;
const TWITTER_X_REGEX = /https?:\/\/(?:www\.)?(?:twitter\.com|x\.com)\/(?!intent|share|home|search|explore|i\/)[a-zA-Z0-9_]{2,30}\/?/gi;
const TELEGRAM_REGEX = /https?:\/\/(?:t\.me|telegram\.me|telegram\.dog)\/(?!share\/)[a-zA-Z0-9_+/]{3,50}/gi;

const ADDRESS_FALLBACK_REGEX =
  /(?:address|head\s*office|registered\s*office|location|office)\s*[:\-]\s*([^\n]{12,160})/i;

const cleanEmail = (raw: string): string | null => {
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // keep raw
  }
  const email = decoded.trim().replace(/^[.,;:!?"'<>()\[\]{}]+|[.,;:!?"'<>()\[\]{}]+$/g, '').toLowerCase();
  if (!email.includes('@')) return null;
  if (EMAIL_BAD_LOCAL_PREFIXES.some((p) => email.startsWith(p))) return null;
  const idx = email.lastIndexOf('@');
  const local = email.slice(0, idx);
  const domain = email.slice(idx + 1);
  if (!local || !domain || !domain.includes('.')) return null;
  if (EMAIL_BAD_EXTENSIONS.some((ext) => email.endsWith(ext))) return null;
  for (const bd of EMAIL_BAD_DOMAINS) {
    if (domain === bd || domain.endsWith(`.${bd}`)) return null;
  }
  const tld = domain.split('.').pop() || '';
  if (tld.length < 2 || tld.length > 6 || !/^[a-z]+$/.test(tld)) return null;
  if (/@\d+x\./.test(email)) return null;
  if (local.length > 64 || domain.length > 100) return null;
  return email;
};

const normalizePhone = (raw: string): string | null => {
  const cleaned = raw.trim().replace(/[^\d+]/g, '');
  const digitsOnly = cleaned.replace(/^\++/, '');
  if (digitsOnly.length < 10 || digitsOnly.length > 14) return null;
  if (new Set(digitsOnly).size <= 2) return null;
  if (['1234567890', '0123456789', '9876543210'].includes(digitsOnly)) return null;
  if (digitsOnly.length === 8 && (digitsOnly.startsWith('19') || digitsOnly.startsWith('20'))) return null;

  if (digitsOnly.length === 10 && '6789'.includes(digitsOnly[0]) && !cleaned.startsWith('+')) {
    return `+91 ${digitsOnly.slice(0, 5)} ${digitsOnly.slice(5)}`;
  }
  if (digitsOnly.startsWith('91') && digitsOnly.length === 12) {
    return `+91 ${digitsOnly.slice(2, 7)} ${digitsOnly.slice(7)}`;
  }
  if (cleaned.startsWith('+')) {
    return `+${digitsOnly}`;
  }
  return digitsOnly;
};

const extractWhatsappPhoneFromUrl = (rawUrl: string): string | null => {
  try {
    const parsed = new URL(rawUrl);
    const phoneParam = parsed.searchParams.get('phone');
    if (phoneParam) return normalizePhone(phoneParam);
    const pathDigits = parsed.pathname.replace(/\D/g, '');
    if (pathDigits.length >= 10 && pathDigits.length <= 14) {
      return normalizePhone(pathDigits.length > 10 ? `+${pathDigits}` : pathDigits);
    }
  } catch {
    return null;
  }
  return null;
};

const cleanSocialList = (items: string[], limit = 5): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const norm = item.trim().replace(/\/+$/, '');
    const key = norm.toLowerCase();
    if (norm && !seen.has(key)) {
      seen.add(key);
      out.push(norm);
      if (out.length >= limit) break;
    }
  }
  return out;
};

export interface ExtractedLeadPayload {
  websiteName: string;
  websiteUrl: string;
  domain: string;
  sourceKeyword: string;
  emails: string[];
  phones: string[];
  whatsappNumbers: string[];
  whatsappLinks: string[];
  instagram: string[];
  linkedin: string[];
  facebook: string[];
  youtube: string[];
  twitterX: string[];
  telegram: string[];
  businessSummary: string;
  locationAddress: string;
  country: string;
  pagesCrawled: number;
  discoveredKeywords: string[];
}

export interface LeadExtractorConfig {
  groqApiKey?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  ollamaUrl?: string;
  ollamaModel?: string;
}

export class LeadExtractorService {
  private groqApiKey: string;
  private geminiApiKey: string;
  private geminiModel: string;
  private ollamaUrl: string;
  private ollamaModel: string;

  constructor(config: LeadExtractorConfig = {}) {
    this.groqApiKey = (config.groqApiKey || process.env.GROQ_API_KEY || '').trim();
    this.geminiApiKey = (config.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
    this.geminiModel = (config.geminiModel || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
    this.ollamaUrl = (config.ollamaUrl || process.env.OLLAMA_BASE_URL || 'http://localhost:11434').replace(/\/+$/, '');
    this.ollamaModel = (config.ollamaModel || process.env.OLLAMA_MODEL || 'llama3.2').trim();
  }

  private extractDeterministic(site: CrawledSiteData) {
    const text = site.combinedText;
    const allLinksBlob = Array.from(site.allHrefs).sort().join('\n');

    // 1. Emails
    const emailsSet = new Set<string>();
    for (const raw of site.mailtoLinks) {
      const cleaned = cleanEmail(raw);
      if (cleaned) emailsSet.add(cleaned);
    }
    for (const m of text.match(EMAIL_REGEX) || []) {
      const cleaned = cleanEmail(m);
      if (cleaned) emailsSet.add(cleaned);
    }
    let obfMatch: RegExpExecArray | null;
    OBFUSCATED_EMAIL_REGEX.lastIndex = 0;
    while ((obfMatch = OBFUSCATED_EMAIL_REGEX.exec(text)) !== null) {
      const cleaned = cleanEmail(`${obfMatch[1]}@${obfMatch[2]}.${obfMatch[3]}`);
      if (cleaned) emailsSet.add(cleaned);
    }

    // 2. WhatsApp links & numbers
    const waLinksSet = new Set<string>(site.whatsappLinks);
    for (const m of `${text}\n${allLinksBlob}`.match(WHATSAPP_URL_REGEX) || []) {
      waLinksSet.add(m.trim());
    }
    const waNumbersSet = new Set<string>();
    for (const wUrl of waLinksSet) {
      const num = extractWhatsappPhoneFromUrl(wUrl);
      if (num) waNumbersSet.add(num);
    }
    let waCtxMatch: RegExpExecArray | null;
    WHATSAPP_CONTEXT_REGEX.lastIndex = 0;
    while ((waCtxMatch = WHATSAPP_CONTEXT_REGEX.exec(text)) !== null) {
      const num = normalizePhone(waCtxMatch[1]);
      if (num) waNumbersSet.add(num);
    }

    // 3. Phones
    const phonesSet = new Set<string>();
    for (const rawTel of site.telLinks) {
      const num = normalizePhone(rawTel);
      if (num) phonesSet.add(num);
    }
    let indMatch: RegExpExecArray | null;
    INDIAN_MOBILE_REGEX.lastIndex = 0;
    while ((indMatch = INDIAN_MOBILE_REGEX.exec(text)) !== null) {
      const num = normalizePhone(indMatch[1]);
      if (num) phonesSet.add(num);
    }
    for (const m of text.match(PHONE_CANDIDATE_REGEX) || []) {
      if (m.includes('+') || /[\s\-()]/.test(m)) {
        const num = normalizePhone(m);
        if (num) phonesSet.add(num);
      }
    }
    for (const w of waNumbersSet) phonesSet.add(w);

    // 4. Social profiles
    const searchSurface = `${allLinksBlob}\n${text}`;
    const igSkip = new Set(['p', 'reel', 'reels', 'explore', 'accounts', 'stories', 'tv', 'about', 'legal']);
    const igList: string[] = [];
    let igMatch: RegExpExecArray | null;
    INSTAGRAM_REGEX.lastIndex = 0;
    while ((igMatch = INSTAGRAM_REGEX.exec(searchSurface)) !== null) {
      if (!igSkip.has(igMatch[1].toLowerCase())) {
        igList.push(`https://instagram.com/${igMatch[1]}`);
      }
    }

    const liList = searchSurface.match(LINKEDIN_REGEX) || [];
    const fbList = (searchSurface.match(FACEBOOK_REGEX) || []).filter(
      (u) => !['facebook.com', 'facebook.com/'].some((e) => u.toLowerCase().endsWith(e))
    );
    const ytList = searchSurface.match(YOUTUBE_REGEX) || [];
    const txList = searchSurface.match(TWITTER_X_REGEX) || [];
    const tgList = searchSurface.match(TELEGRAM_REGEX) || [];

    return {
      emails: Array.from(emailsSet).sort().slice(0, 10),
      phones: Array.from(phonesSet).sort().slice(0, 10),
      whatsappNumbers: Array.from(waNumbersSet).sort().slice(0, 6),
      whatsappLinks: Array.from(waLinksSet).sort().slice(0, 6),
      instagram: cleanSocialList(igList),
      linkedin: cleanSocialList(liList),
      facebook: cleanSocialList(fbList),
      youtube: cleanSocialList(ytList),
      twitterX: cleanSocialList(txList),
      telegram: cleanSocialList(tgList),
    };
  }

  private heuristicEnrichment(site: CrawledSiteData) {
    const rawTitle = (site.siteTitle || site.domain).trim();
    const cleanName = rawTitle.split(/\s*[|\-–—:]\s*/)[0].trim() || site.domain;

    let summary = site.metaDescription.trim();
    if (!summary) {
      const lines = site.combinedText
        .split(/\r?\n/)
        .map((ln) => ln.trim())
        .filter((ln) => ln.length > 45 && !ln.startsWith('[PAGE:'));
      summary = lines.length > 0 ? lines.slice(0, 2).join(' ').slice(0, 260) : `Website at ${site.domain}`;
    }

    let locationAddress = '';
    const locMatch = site.combinedText.match(ADDRESS_FALLBACK_REGEX);
    if (locMatch) {
      locationAddress = locMatch[1].replace(/\s+/g, ' ').replace(/^[\s,.;]+|[\s,.;]+$/g, '');
    }

    return {
      businessName: cleanName.slice(0, 140),
      businessSummary: summary.slice(0, 320),
      locationAddress: locationAddress.slice(0, 180),
      country: inferCountry({ locationAddress, domain: site.domain }),
      discoveredKeywords: [] as string[],
    };
  }

  private async enrichWithAi(site: CrawledSiteData, sourceKeyword: string, provider: string) {
    if (provider === 'heuristic') return this.heuristicEnrichment(site);

    const snippet = site.combinedText.slice(0, 6500);
    const prompt =
      `Analyze the following website text crawled from ${site.rootUrl} ` +
      `(title: '${site.siteTitle}', meta: '${site.metaDescription}', seed query: '${sourceKeyword}').\n` +
      `Return valid JSON with exact keys:\n` +
      `{\n` +
      `  "business_name": "Clean official company/brand name",\n` +
      `  "business_summary": "1-2 sentence summary of products/services",\n` +
      `  "location_address": "City, state, country, or street address found (empty if unknown)",\n` +
      `  "country": "Canonical country name e.g. India, United States (empty if unknown)",\n` +
      `  "discovered_keywords": ["2 to 4 new B2B sub-niche search queries"]\n` +
      `}\n\n` +
      `Website Content:\n${snippet}`;

    let rawJson = '';

    if ((provider === 'auto' || provider === 'groq') && this.groqApiKey) {
      try {
        const groq = new Groq({ apiKey: this.groqApiKey });
        const completion = await groq.chat.completions.create({
          model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
          messages: [
            { role: 'system', content: 'Respond ONLY with valid JSON matching the requested schema.' },
            { role: 'user', content: prompt },
          ],
          response_format: { type: 'json_object' },
          temperature: 0.2,
        });
        rawJson = completion.choices?.[0]?.message?.content || '';
      } catch {
        rawJson = '';
      }
    }

    if (!rawJson && (provider === 'auto' || provider === 'gemini') && this.geminiApiKey) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.geminiModel)}:generateContent?key=${encodeURIComponent(this.geminiApiKey)}`;
        const resp = await axios.post(
          url,
          {
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
          },
          { timeout: 20000 }
        );
        rawJson = resp.data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      } catch {
        rawJson = '';
      }
    }

    if (!rawJson && (provider === 'auto' || provider === 'ollama')) {
      try {
        const resp = await axios.post(
          `${this.ollamaUrl}/api/chat`,
          {
            model: this.ollamaModel,
            messages: [
              { role: 'system', content: 'Respond ONLY with valid JSON.' },
              { role: 'user', content: prompt },
            ],
            format: 'json',
            stream: false,
          },
          { timeout: 15000 }
        );
        rawJson = resp.data?.message?.content || '';
      } catch {
        rawJson = '';
      }
    }

    if (rawJson) {
      const cleaned = rawJson.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '');
      try {
        const parsed = JSON.parse(cleaned);
        if (parsed && typeof parsed === 'object') {
          const heuristic = this.heuristicEnrichment(site);
          const loc = String(parsed.location_address || heuristic.locationAddress).slice(0, 220);
          return {
            businessName: String(parsed.business_name || heuristic.businessName).slice(0, 140),
            businessSummary: String(parsed.business_summary || heuristic.businessSummary).slice(0, 400),
            locationAddress: loc,
            country: inferCountry({
              locationAddress: loc,
              domain: site.domain,
              explicitCountry: String(parsed.country || ''),
            }),
            discoveredKeywords: Array.isArray(parsed.discovered_keywords)
              ? parsed.discovered_keywords.map((k: any) => String(k).trim()).filter(Boolean).slice(0, 4)
              : [],
          };
        }
      } catch {
        // fallback to heuristic
      }
    }

    return this.heuristicEnrichment(site);
  }

  async extractLead(
    site: CrawledSiteData,
    sourceKeyword: string,
    provider = 'auto'
  ): Promise<ExtractedLeadPayload> {
    const det = this.extractDeterministic(site);
    const aiInfo = await this.enrichWithAi(site, sourceKeyword, provider);

    const country = inferCountry({
      locationAddress: aiInfo.locationAddress,
      phones: det.phones,
      domain: site.domain,
      explicitCountry: aiInfo.country,
    });

    return {
      websiteName: aiInfo.businessName || site.domain,
      websiteUrl: site.rootUrl,
      domain: site.domain,
      sourceKeyword,
      ...det,
      businessSummary: aiInfo.businessSummary,
      locationAddress: aiInfo.locationAddress,
      country,
      pagesCrawled: site.pagesCrawled,
      discoveredKeywords: aiInfo.discoveredKeywords,
    };
  }
}
