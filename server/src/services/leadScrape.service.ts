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
  'quora.com', 'reddit.com', 'investopedia.com',
  'getomnified.com', 'affluense.club', 'aktai.app', 'flexiprops.com', 'yourarmor.ai',
  'scribd.com', 'esi.in', 'indialei.in', 'mind2markets.com', 'legalentityidentifier.in',
  'leikart.com', 'rapidlei.com', 'lei-lookup.com', 'casemine.com', 'employproof.org',
  'pmsbazaar.com', 'signalz.in', 'finkeya.com', 'finleaflegal.com', 'instafinancials.com',
  'startupindia.gov.in', 'tradeindia.com', 'tracxn.com', 'rocketreach.co'
];

const AGGREGATOR_KEYWORDS = ['lei-', '-lei', 'zauba', 'tofler', 'probe42', 'cin-', 'gstin'];

const GENERIC_NAME_TOKENS = new Set([
  'private', 'limited', 'ltd', 'pvt', 'llp', 'inc', 'corp', 'company',
  'proprietor', 'proprietorship', 'capital', 'securities', 'advisors', 'advisory',
  'adviser', 'advisers', 'investments', 'investment', 'financial', 'finance',
  'wealth', 'broking', 'broker', 'brokers', 'stock', 'solutions', 'services',
  'service', 'group', 'india', 'indian', 'research', 'analyst', 'fund', 'funds',
  'ventures', 'venture', 'trust', 'management', 'asset', 'assets', 'partners',
  'partner', 'global', 'holdings', 'holding', 'finserv', 'fintech', 'market',
  'markets', 'trading', 'trade', 'enterprises', 'enterprise', 'consultancy',
  'consulting', 'associates', 'and', 'the', 'for', 'shri', 'smt', 'mr', 'mrs', 'ms',
]);

export const getDistinctiveNameTokens = (name: string): string[] => {
  const all = name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3);
  const distinctive = all.filter((t) => !GENERIC_NAME_TOKENS.has(t));
  return distinctive.length > 0 ? distinctive : all;
};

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

export const isSkippedHost = (urlStr: string): boolean => {
  try {
    const host = new URL(urlStr).hostname.replace(/^www\./, '').toLowerCase();
    return (
      SKIP_DOMAINS.some((d) => host.includes(d)) ||
      AGGREGATOR_KEYWORDS.some((kw) => host.includes(kw))
    );
  } catch {
    return true;
  }
};

export const findWebsiteWithGemini = async (
  name: string,
  registrationNo?: string | null
): Promise<string | null> => {
  if (disabledProviders.has('Gemini')) return null;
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
    if (!resp.ok) {
      await markProviderError('Gemini', resp);
      return null;
    }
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

interface SearchResultItem {
  url: string;
  snippet?: string;
}

const getCandidateSearchUrls = (
  results: SearchResultItem[],
  name: string,
  registrationNo?: string | null
): string[] => {
  const distinctiveTokens = getDistinctiveNameTokens(name);
  const prioritized: string[] = [];
  const secondary: string[] = [];
  const seen = new Set<string>();

  for (const r of results) {
    if (!r || !r.url) continue;
    const link = r.url;
    let host = '';
    try {
      host = new URL(link).hostname.replace(/^www\./, '').toLowerCase();
    } catch {
      continue;
    }

    if (
      SKIP_DOMAINS.some((d) => host.includes(d)) ||
      AGGREGATOR_KEYWORDS.some((kw) => host.includes(kw))
    ) {
      continue;
    }
    if (link.toLowerCase().endsWith('.pdf')) continue;

    const origin = originOf(link);
    if (seen.has(origin)) continue;
    seen.add(origin);

    const hostWithoutExt = host.split('.')[0];
    const domainMatchesName = distinctiveTokens.some(
      (token) => token.length >= 3 && hostWithoutExt.includes(token)
    );
    const snippetStr = (r.snippet || '').toLowerCase();
    const hasRegNoInSnippet = Boolean(registrationNo && snippetStr.includes(registrationNo.toLowerCase()));

    if (domainMatchesName || hasRegNoInSnippet) {
      prioritized.push(origin);
    } else {
      secondary.push(origin);
    }
  }

  return [...prioritized, ...secondary].slice(0, 5);
};

const pickBestSearchResult = (
  results: SearchResultItem[],
  name: string,
  registrationNo?: string | null
): string | null => {
  return getCandidateSearchUrls(results, name, registrationNo)[0] || null;
};

export const verifyWebsiteBelongsToLead = (
  html: string,
  name: string,
  registrationNo?: string | null
): boolean => {
  if (!html || html.trim().length < 50) return false;

  const plainText = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase();

  // Reject directory/aggregator pages that list 5+ different SEBI registration numbers
  const sebiMatches = new Set(
    (plainText.match(/\bin[a-z]\d{6,}\b/gi) || []).map((m) => m.toUpperCase())
  );
  if (sebiMatches.size >= 5) return false;

  // Reject common company-directory/database pages
  if (
    plainText.includes('directory record') ||
    plainText.includes('company master data') ||
    plainText.includes('getomnified') ||
    plainText.includes('zaubacorp')
  ) {
    return false;
  }

  if (registrationNo && registrationNo.trim().length >= 5) {
    const cleanReg = registrationNo.trim().toLowerCase();
    if (plainText.includes(cleanReg)) return true;
  }

  const distinctiveTokens = getDistinctiveNameTokens(name);
  if (distinctiveTokens.length === 0) return false;

  const matchedCount = distinctiveTokens.filter((token) => plainText.includes(token)).length;
  const requiredMatches = distinctiveTokens.length === 1 ? 1 : Math.ceil(distinctiveTokens.length / 2);
  return matchedCount >= requiredMatches;
};

const searchWithSerper = async (
  query: string,
  name: string,
  registrationNo?: string | null
): Promise<string | null> => {
  const key = await getSystemSetting('SERPER_API_KEY');
  if (!key) return null;

  try {
    const resp = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query, num: 10 }),
    });
    if (!resp.ok) {
      await markProviderError('Serper', resp);
      return null;
    }
    const data: any = await resp.json();
    const results: SearchResultItem[] = (data.organic || []).map((r: any) => ({
      url: r?.link,
      snippet: r?.snippet,
    }));
    return pickBestSearchResult(results, name, registrationNo);
  } catch {
    return null;
  }
};

const searchWithTavily = async (
  query: string,
  name: string,
  registrationNo?: string | null
): Promise<string | null> => {
  const rawKeys = await getSystemSetting('TAVILY_API_KEYS');
  if (!rawKeys) return null;

  const keys = rawKeys.split(',').map((k) => k.trim()).filter(Boolean);
  for (const apiKey of keys) {
    try {
      const resp = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: apiKey, query, max_results: 10 }),
      });
      if (!resp.ok) continue;
      const data: any = await resp.json();
      const results: SearchResultItem[] = (data.results || []).map((r: any) => ({
        url: r?.url,
        snippet: r?.content,
      }));
      const picked = pickBestSearchResult(results, name, registrationNo);
      if (picked) return picked;
    } catch {
      // try next Tavily key
    }
  }
  return null;
};

const searchWithGoogleCse = async (
  query: string,
  name: string,
  registrationNo?: string | null
): Promise<string | null> => {
  const apiKey = await getSystemSetting('GOOGLE_CSE_API_KEY');
  const cx = await getSystemSetting('GOOGLE_CSE_CX');
  if (!apiKey || !cx) return null;

  try {
    const url = `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(apiKey)}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(query)}&num=10`;
    const resp = await fetch(url);
    if (!resp.ok) {
      await markProviderError('GoogleCSE', resp);
      return null;
    }
    const data: any = await resp.json();
    const results: SearchResultItem[] = (data.items || []).map((r: any) => ({
      url: r?.link,
      snippet: r?.snippet,
    }));
    return pickBestSearchResult(results, name, registrationNo);
  } catch {
    return null;
  }
};

const searchWithSerpApi = async (
  query: string,
  name: string,
  registrationNo?: string | null
): Promise<string | null> => {
  const apiKey = await getSystemSetting('SERPAPI_KEY');
  if (!apiKey) return null;

  try {
    const url = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(query)}&num=10&api_key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url);
    if (!resp.ok) {
      await markProviderError('SerpApi', resp);
      return null;
    }
    const data: any = await resp.json();
    const results: SearchResultItem[] = (data.organic_results || []).map((r: any) => ({
      url: r?.link,
      snippet: r?.snippet,
    }));
    return pickBestSearchResult(results, name, registrationNo);
  } catch {
    return null;
  }
};

const resolveScraperApiUrl = (item: any): string => {
  const rawLink = String(item?.link || '');
  if (rawLink && !rawLink.includes('google.co.in/goto') && !rawLink.includes('google.com/goto')) {
    return rawLink;
  }
  const displayed = String(item?.displayed_link || '');
  const basePart = displayed.split(/\s+›\s+/)[0].trim();
  if (!basePart) return '';
  return /^https?:\/\//i.test(basePart) ? basePart : `https://${basePart}`;
};

const disabledProviders = new Set<string>();

const markProviderError = async (provider: string, resp: Response) => {
  if (disabledProviders.has(provider)) return;
  const msg = await resp.text().catch(() => '');
  console.error(`❌ ${provider} API error (${resp.status}): ${msg.slice(0, 200)}`);
  if ([400, 401, 402, 403, 429].includes(resp.status)) {
    disabledProviders.add(provider);
  }
};

export const hasActiveSearchProvider = async (): Promise<boolean> => {
  const checks: Array<[string, string | null]> = [
    ['Serper', await getSystemSetting('SERPER_API_KEY')],
    ['HasData', await getSystemSetting('HASDATA_API_KEY')],
    ['ScraperAPI', await getSystemSetting('SCRAPERAPI_KEY')],
    ['Tavily', await getSystemSetting('TAVILY_API_KEYS')],
    ['GoogleCSE', await getSystemSetting('GOOGLE_CSE_API_KEY')],
    ['SerpApi', await getSystemSetting('SERPAPI_KEY')],
    ['Gemini', await getSystemSetting('GEMINI_API_KEY')],
  ];
  return checks.some(([name, key]) => Boolean(key) && !disabledProviders.has(name));
};

const searchCandidatesWithHasData = async (
  query: string,
  name: string,
  registrationNo?: string | null
): Promise<string[]> => {
  if (disabledProviders.has('HasData')) return [];
  const apiKey = await getSystemSetting('HASDATA_API_KEY');
  if (!apiKey) return [];

  try {
    const url = `https://api.hasdata.com/scrape/google/serp?q=${encodeURIComponent(query)}&gl=in`;
    const resp = await fetch(url, {
      headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' },
    });
    if (!resp.ok) {
      await markProviderError('HasData', resp);
      return [];
    }
    const data: any = await resp.json();
    const results: SearchResultItem[] = (data.organicResults || []).map((r: any) => ({
      url: r?.link,
      snippet: r?.snippet,
    }));
    return getCandidateSearchUrls(results, name, registrationNo);
  } catch {
    return [];
  }
};

const searchCandidatesWithScraperApi = async (
  query: string,
  name: string,
  registrationNo?: string | null
): Promise<string[]> => {
  const apiKey = await getSystemSetting('SCRAPERAPI_KEY');
  if (!apiKey) return [];

  try {
    const url = `https://api.scraperapi.com/structured/google/search?api_key=${encodeURIComponent(apiKey)}&query=${encodeURIComponent(query)}&country_code=in&num=10`;
    const resp = await fetch(url);
    if (!resp.ok) return [];
    const data: any = await resp.json();
    const results: SearchResultItem[] = (data.organic_results || []).map((r: any) => ({
      url: resolveScraperApiUrl(r),
      snippet: r?.snippet,
    }));
    return getCandidateSearchUrls(results, name, registrationNo);
  } catch {
    return [];
  }
};

const searchCandidatesWithSerper = async (
  query: string,
  name: string,
  registrationNo?: string | null
): Promise<string[]> => {
  if (disabledProviders.has('Serper')) return [];
  const key = await getSystemSetting('SERPER_API_KEY');
  if (!key) return [];

  try {
    const resp = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query, num: 10 }),
    });
    if (!resp.ok) {
      await markProviderError('Serper', resp);
      return [];
    }
    const data: any = await resp.json();
    const results: SearchResultItem[] = (data.organic || []).map((r: any) => ({
      url: r?.link,
      snippet: r?.snippet,
    }));
    return getCandidateSearchUrls(results, name, registrationNo);
  } catch {
    return [];
  }
};

const runSearchProviders = async (
  query: string,
  name: string,
  registrationNo?: string | null
): Promise<string[]> => {
  const serperCandidates = await searchCandidatesWithSerper(query, name, registrationNo);
  if (serperCandidates.length > 0) return serperCandidates;

  const hasDataCandidates = await searchCandidatesWithHasData(query, name, registrationNo);
  if (hasDataCandidates.length > 0) return hasDataCandidates;

  const scraperApiCandidates = await searchCandidatesWithScraperApi(query, name, registrationNo);
  if (scraperApiCandidates.length > 0) return scraperApiCandidates;

  const fallback =
    (await findWebsiteWithGemini(name, registrationNo)) ||
    (await searchWithTavily(query, name, registrationNo)) ||
    (await searchWithGoogleCse(query, name, registrationNo)) ||
    (await searchWithSerpApi(query, name, registrationNo));

  return fallback ? [fallback] : [];
};

export const findCandidateWebsitesFromSearch = async (
  name: string,
  registrationNo?: string | null
): Promise<string[]> => {
  if (!name) return [];

  const primaryQuery = `"${name}" official website`;
  const primary = await runSearchProviders(primaryQuery, name, registrationNo);
  if (primary.length > 0) return primary;

  // Broader fallback without quotes/official-website restriction
  return runSearchProviders(name, name, registrationNo);
};

export const findWebsiteFromSearch = async (
  name: string,
  registrationNo?: string | null
): Promise<string | null> => {
  const candidates = await findCandidateWebsitesFromSearch(name, registrationNo);
  return candidates[0] || null;
};

export const searchPlacesWithSerper = async (
  name: string,
  city?: string | null,
  state?: string | null
): Promise<{ phone: string | null; website: string | null; title: string } | null> => {
  const key = await getSystemSetting('SERPER_API_KEY');
  if (!key || !name) return null;

  const locationPart = [city, state].filter((v) => v && v.trim()).join(' ');
  const q = locationPart ? `${name} ${locationPart}` : name;

  try {
    const resp = await fetch('https://google.serper.dev/places', {
      method: 'POST',
      headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q, gl: 'in', num: 5 }),
    });
    if (!resp.ok) {
      await markProviderError('Serper', resp);
      return null;
    }
    const data: any = await resp.json();
    const places: any[] = data.places || [];

    const distinctiveTokens = getDistinctiveNameTokens(name);
    if (distinctiveTokens.length === 0) return null;
    const requiredMatches = distinctiveTokens.length === 1 ? 1 : Math.ceil(distinctiveTokens.length / 2);

    for (const place of places) {
      const titleLower = String(place?.title || '').toLowerCase();
      if (!titleLower) continue;

      const matchedCount = distinctiveTokens.filter((t) => titleLower.includes(t)).length;
      if (matchedCount < requiredMatches) continue;

      const rawPhone = String(place?.phoneNumber || '');
      const phones = extractPhones(rawPhone);
      const rawWebsite = place?.website ? originOf(String(place.website)) : null;
      const website = rawWebsite && !isSkippedHost(rawWebsite) ? rawWebsite : null;

      if (phones[0] || website) {
        return {
          phone: phones[0] || null,
          website,
          title: String(place.title),
        };
      }
    }
    return null;
  } catch {
    return null;
  }
};

export const searchContactInSnippetsWithSerper = async (
  name: string,
  registrationNo?: string | null
): Promise<{ emailFound: string | null; phoneFound: string | null }> => {
  const key = await getSystemSetting('SERPER_API_KEY');
  if (!key || !name) return { emailFound: null, phoneFound: null };

  const q = registrationNo
    ? `"${name}" "${registrationNo}" email OR contact OR phone`
    : `"${name}" email OR contact OR phone`;

  try {
    const resp = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q, gl: 'in', num: 8 }),
    });
    if (!resp.ok) return { emailFound: null, phoneFound: null };
    const data: any = await resp.json();
    const organic: any[] = data.organic || [];

    const distinctiveTokens = getDistinctiveNameTokens(name);
    const requiredMatches = distinctiveTokens.length <= 1 ? 1 : Math.ceil(distinctiveTokens.length / 2);
    const regLower = registrationNo ? registrationNo.trim().toLowerCase() : '';

    let emailFound: string | null = null;
    let phoneFound: string | null = null;

    for (const item of organic) {
      const text = `${item?.title || ''} ${item?.snippet || ''}`;
      const lower = text.toLowerCase();

      const hasReg = Boolean(regLower && lower.includes(regLower));
      const matchedTokens = distinctiveTokens.filter((t) => lower.includes(t)).length;
      if (!hasReg && matchedTokens < requiredMatches) continue;

      if (!emailFound) {
        const emails = extractEmails(text);
        if (emails[0]) emailFound = emails[0];
      }
      if (!phoneFound) {
        const phones = extractPhones(text);
        if (phones[0]) phoneFound = phones[0];
      }
      if (emailFound && phoneFound) break;
    }

    return { emailFound, phoneFound };
  } catch {
    return { emailFound: null, phoneFound: null };
  }
};

export const scrapeWebsiteContactInfo = async (
  website: string,
  verifyLead?: { name: string; registrationNo?: string | null }
) => {
  const base = normalizeUrl(website);
  const origin = originOf(base);
  const pagesToTry = CONTACT_PATHS.map((p) => (p === '/' ? base : `${origin}${p}`));
  const uniquePages = [...new Set(pagesToTry)];

  const htmlChunks = await Promise.all(uniquePages.map((url) => fetchPageContent(url, 8000)));
  const html = htmlChunks.filter(Boolean).join('\n');

  if (verifyLead && !verifyWebsiteBelongsToLead(html, verifyLead.name, verifyLead.registrationNo)) {
    return {
      htmlFound: html.length > 0,
      verified: false,
      emailFound: null,
      phoneFound: null,
    };
  }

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
    verified: true,
    emailFound,
    phoneFound,
  };
};
