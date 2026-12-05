import { getSystemSetting } from '../controllers/settings.controller';

const SKIP_DOMAINS = [
  'wikipedia.org', 'youtube.com', 'sebi.gov.in', 'moneycontrol.com',
  'economictimes.indiatimes.com', 'google.com', 'justdial.com',
  'instagram.com', 'facebook.com', 'twitter.com', 'x.com',
  'linkedin.com', 'indiamart.com', 'sulekha.com', 'zaubacorp.com',
  'nseindia.com', 'bseindia.com', 'mca.gov.in', 'companycheck.co.in',
  'probe42.in', 'screener.in', 'tofler.in', 'zoominfo.com', 'pitchbook.com',
  'crunchbase.com', 'vakilsearch.com', 'bloomberg.com', 'algotest.in',
  'indiafilings.com', 'yahoo.com', 'sec.gov', 'reuters.com',
  'tradestreet.in', 'algobulls.com', 'aliceblueonline.com', 'fyers.in',
  'zerodha.com', 'upstox.com', 'groww.in', 'angelone.in', '5paisa.com',
  'thecompanycheck.com', 'ambitionbox.com', 'glassdoor.co.in', 'mycorporateinfo.com',
  'cleartax.in', 'tradebrains.in', 'stockedge.com', 'tickertape.in', 'medium.com',
  'quora.com', 'reddit.com', 'investopedia.com'
];

const CONTACT_PATHS = ['/', '/contact', '/contact-us', '/contactus', '/about', '/about-us'];

const REQUEST_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
};

const isValidEmail = (emailStr: string): boolean => {
  const clean = emailStr.trim().toLowerCase();
  if (clean.length < 6 || !clean.includes('@') || !clean.includes('.')) return false;
  if (/\.(png|jpg|jpeg|gif|svg|css|js|webp|woff2?)$/i.test(clean)) return false;
  if (
    clean.includes('example.com') ||
    clean.includes('sentry.io') ||
    clean.includes('wixpress.com') ||
    clean.includes('cloudflare') ||
    clean.includes('schema.org') ||
    clean.startsWith('noreply@') ||
    clean.startsWith('no-reply@')
  ) {
    return false;
  }
  return true;
};

const normalizeUrl = (raw: string): string => {
  let domain = raw.trim();
  if (!/^https?:\/\//i.test(domain)) domain = `https://${domain}`;
  return domain;
};

const originOf = (urlStr: string): string => {
  try {
    return new URL(urlStr).origin;
  } catch {
    return urlStr.replace(/\/+$/, '');
  }
};

export const fetchPageContent = async (urlStr: string, timeoutMs = 10000): Promise<string> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(urlStr, {
      signal: controller.signal,
      headers: REQUEST_HEADERS,
      redirect: 'follow',
    });
    if (!res.ok) return '';
    const contentType = res.headers.get('content-type') || '';
    if (contentType && !contentType.includes('html') && !contentType.includes('text')) return '';
    const text = await res.text();
    return text.slice(0, 400000);
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
};

export const extractEmails = (html: string, preferredDomain?: string): string[] => {
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const matched = html.match(emailRegex) || [];
  const unique = [...new Set(matched.map((e) => e.trim().toLowerCase()).filter(isValidEmail))];
  if (!preferredDomain) return unique;
  const host = preferredDomain.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0].toLowerCase();
  return unique.sort((a, b) => Number(b.includes(host)) - Number(a.includes(host)));
};

export const extractPhones = (html: string): string[] => {
  const phoneRegex = /(?:\+91[\s-]?)?[6-9]\d{9}/g;
  const matched = html.match(phoneRegex) || [];
  const unique = [...new Set(matched.map((p) => p.replace(/[\s-]/g, '').trim()))];
  return unique;
};

const getGeminiKey = async (): Promise<string | null> => {
  return (await getSystemSetting('GEMINI_API_KEY')) || process.env.GEMINI_API_KEY || null;
};

const isSkippedHost = (urlStr: string): boolean => {
  try {
    const host = new URL(urlStr).hostname.replace(/^www\./, '').toLowerCase();
    return SKIP_DOMAINS.some((d) => host.includes(d));
  } catch {
    return true;
  }
};

export const findWebsiteWithGemini = async (
  name: string,
  registrationNo?: string | null
): Promise<string | null> => {
  const apiKey = await getGeminiKey();
  if (!apiKey || !name) return null;

  const prompt = `Find the official personal or company website URL for this SEBI registered entity:
Name: "${name}"
${registrationNo ? `SEBI Registration No: "${registrationNo}"` : ''}

Rules:
- Return ONLY their own official website URL (e.g. https://example.com).
- Strictly IGNORE directories, aggregators, social media, SEBI/MCA portals, stock brokers, or multi-advisor platforms (like justdial, linkedin, zaubacorp, sebi.gov.in, moneycontrol, indiamart, facebook, instagram, youtube, etc.).
- If you cannot find a genuine official website belonging to this entity, respond with: NONE
- Output ONLY the URL or NONE, nothing else.`;

  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          tools: [{ google_search: {} }],
          generationConfig: { temperature: 0.1 },
        }),
      }
    );
    if (!resp.ok) return null;
    const data: any = await resp.json();
    const text = (data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
    if (!text || text.toUpperCase().includes('NONE')) return null;

    const urlMatch = text.match(/https?:\/\/[^\s"'<>]+/i);
    if (!urlMatch) return null;
    const candidate = originOf(urlMatch[0]);
    if (isSkippedHost(candidate)) return null;
    return candidate;
  } catch {
    return null;
  }
};

export const findWebsiteFromSearch = async (
  name: string,
  registrationNo?: string | null
): Promise<string | null> => {
  // 1. Try Gemini Flash with Google Search Grounding first
  const geminiWebsite = await findWebsiteWithGemini(name, registrationNo);
  if (geminiWebsite) return geminiWebsite;

  // 2. Fallback to Serper API if configured
  const key = await getSystemSetting('SERPER_API_KEY');
  if (!key || !name) return null;

  const query = registrationNo ? `"${name}" "${registrationNo}"` : `"${name}" official website`;
  try {
    const resp = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query, num: 10 }),
    });

    if (!resp.ok) {
      const errorText = await resp.text();
      if (errorText.includes('credits')) {
        throw new Error('Serper API: Not enough credits. Please upgrade your Serper account.');
      }
      return null;
    }
    
    const data: any = JSON.parse(await resp.text());
    const results = data.organic || [];
    
    // Clean name tokens for domain similarity matching (at least 3 chars)
    const cleanNameTokens = name.toLowerCase()
      .replace(/[^a-z0-9]/g, ' ')
      .split(' ')
      .filter(t => t.length >= 3);

    let bestFallback: string | null = null;

    for (const r of results) {
      if (!r || !r.link) continue;
      const link = r.link;
      let host = '';
      try {
        host = new URL(link).hostname.replace(/^www\./, '').toLowerCase();
      } catch {
        continue;
      }
      
      // Skip known aggregators and directories
      if (SKIP_DOMAINS.some((d) => host.includes(d))) continue;
      if (link.toLowerCase().endsWith('.pdf')) continue;

      const hostWithoutExt = host.split('.')[0];
      
      // 1. Check if domain host has similarity with the name
      let domainMatchesName = false;
      for (const token of cleanNameTokens) {
        if (hostWithoutExt.includes(token)) {
          domainMatchesName = true;
          break;
        }
      }

      // 2. Check if snippet contains registration No (strong signal)
      const snippetStr = (r.snippet || '').toLowerCase();
      const hasRegNoInSnippet = registrationNo && snippetStr.includes(registrationNo.toLowerCase());

      // If it matches domain name OR snippet explicitly has registration number, we pick it
      if (domainMatchesName || hasRegNoInSnippet) {
        return originOf(link); // Return base URL, not the deep link
      }

      // Save the first non-skipped valid domain as fallback just in case
      if (!bestFallback) {
        bestFallback = originOf(link);
      }
    }
    
    // Return fallback if we couldn't find a strict match
    return bestFallback;
  } catch {
    return null;
  }
};

export const scrapeWebsiteContactInfo = async (website: string) => {
  const base = normalizeUrl(website);
  const origin = originOf(base);
  const pagesToTry = CONTACT_PATHS.map((p) => (p === '/' ? base : `${origin}${p}`));
  const uniquePages = [...new Set(pagesToTry)];

  const htmlChunks = await Promise.all(uniquePages.map((url) => fetchPageContent(url, 8000)));
  const html = htmlChunks.filter(Boolean).join('\n');
  const emails = extractEmails(html, origin);
  const phones = extractPhones(html);

  let emailFound = emails[0] || null;
  let phoneFound = phones[0] || null;

  // Gemini fallback if regex missed email or phone
  if (html.length > 0 && (!emailFound || !phoneFound)) {
    const apiKey = await getGeminiKey();
    if (apiKey) {
      try {
        const plainText = html
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .slice(0, 15000);

        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{
                parts: [{
                  text: `Extract the contact email and Indian phone/WhatsApp number from this website text. Return ONLY valid JSON: {"email": string|null, "phone": string|null}.\n\nText:\n${plainText}`
                }]
              }],
              generationConfig: { temperature: 0, responseMimeType: 'application/json' },
            }),
          }
        );
        if (resp.ok) {
          const data: any = await resp.json();
          const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
          const parsed = JSON.parse(raw);
          if (!emailFound && parsed.email && isValidEmail(String(parsed.email))) {
            emailFound = String(parsed.email).trim().toLowerCase();
          }
          if (!phoneFound && parsed.phone) {
            const pMatch = String(parsed.phone).match(/(?:\+91[\s-]?)?[6-9]\d{9}/);
            if (pMatch) phoneFound = pMatch[0].replace(/[\s-]/g, '');
          }
        }
      } catch {
        // ignore Gemini extraction errors
      }
    }
  }

  return {
    htmlFound: html.length > 0,
    emailFound,
    phoneFound,
  };
};
