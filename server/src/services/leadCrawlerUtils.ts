/**
 * Shared utilities for Lead Crawler: domain normalization, URL validation,
 * country inference, and browser user-agents.
 */

export const USER_AGENTS: string[] = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:136.0) Gecko/20100101 Firefox/136.0',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15',
];

export const randomUserAgent = (): string =>
  USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];

export const BLOCKED_DOMAINS = new Set<string>([
  'wikipedia.org', 'wikimedia.org', 'wikidata.org', 'grokipedia.com',
  'youtube.com', 'youtu.be', 'facebook.com', 'fb.com', 'instagram.com',
  'linkedin.com', 'twitter.com', 'x.com', 'tiktok.com', 'pinterest.com',
  'reddit.com', 'quora.com', 'medium.com', 'substack.com', 'tumblr.com',
  'vimeo.com', 'dailymotion.com', 'amazon.com', 'amazon.in', 'amazon.co.uk',
  'flipkart.com', 'ebay.com', 'aliexpress.com', 'play.google.com', 'apps.apple.com',
  'github.com', 'gitlab.com', 'stackoverflow.com', 'justdial.com', 'indiamart.com',
  'sulekha.com', 'yelp.com', 'tripadvisor.com', 'glassdoor.com', 'glassdoor.co.in',
  'indeed.com', 'naukri.com', 'crunchbase.com', 'merriam-webster.com',
  'dictionary.com', 'britannica.com', 'investopedia.com', 'scribd.com',
  'slideshare.net', 'duckduckgo.com', 'google.com', 'bing.com', 'yahoo.com',
  'whatsapp.com', 'zoominfo.com', 'moneycontrol.com', 'cambridge.org',
  'zhihu.com', 'microsoft.com', 'apple.com', 'xnxx.com', 'xvideos.com',
  'xhamster.com', 'xhamster19.com', 'spankbang.com', 'xfreehd.com',
  'viralxxxporn.com', 'pornhub.com', 'redtube.com', 'youporn.com',
  'search.brave.com', 'brave.com',
]);

const ADULT_OR_SPAM_KEYWORDS = [
  'porn', 'xxx', 'xnxx', 'xvideos', 'xhamster', 'spankbang', 'xfreehd',
  'hentai', 'redtube', 'youporn', 'chaturbate', 'onlyfans', 'stripchat',
  'brazzers', 'bangbros', 'escort', 'camgirl', 'nsfw', 'sexvideo',
];

export const SKIP_EXTENSIONS: string[] = [
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.zip', '.rar', '.7z', '.tar', '.gz', '.png', '.jpg', '.jpeg',
  '.gif', '.svg', '.webp', '.mp4', '.mp3', '.avi', '.mov', '.xml', '.json',
];

export const normalizeDomain = (rawUrl: string): string => {
  if (!rawUrl) return '';
  let candidate = rawUrl.trim();
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    let host = (parsed.hostname || '').toLowerCase().trim();
    if (host.startsWith('www.')) host = host.slice(4);
    return host;
  } catch {
    let host = candidate.replace(/^https?:\/\//i, '').split('/')[0].toLowerCase().trim();
    if (host.includes('@')) host = host.split('@').pop() || '';
    if (host.includes(':')) host = host.split(':')[0];
    if (host.startsWith('www.')) host = host.slice(4);
    return host;
  }
};

export const isValidLeadUrl = (url: string): boolean => {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const pathLower = parsed.pathname.toLowerCase();
  if (SKIP_EXTENSIONS.some((ext) => pathLower.endsWith(ext))) return false;

  const domain = normalizeDomain(url);
  if (!domain || !domain.includes('.')) return false;

  const parts = domain.split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    const candidate = parts.slice(i).join('.');
    if (BLOCKED_DOMAINS.has(candidate)) return false;
  }

  if (['.gov', '.gov.in', '.nic.in', '.edu', '.ac.in', '.youtube', '.google'].some((suffix) => domain.endsWith(suffix))) {
    return false;
  }
  if (ADULT_OR_SPAM_KEYWORDS.some((kw) => domain.includes(kw))) {
    return false;
  }
  return true;
};

const COUNTRY_ALIASES: Record<string, string> = {
  india: 'India',
  bharat: 'India',
  usa: 'United States',
  'u.s.a': 'United States',
  'u.s.a.': 'United States',
  'u.s.': 'United States',
  'united states': 'United States',
  'united states of america': 'United States',
  uk: 'United Kingdom',
  'u.k.': 'United Kingdom',
  'united kingdom': 'United Kingdom',
  'great britain': 'United Kingdom',
  england: 'United Kingdom',
  scotland: 'United Kingdom',
  wales: 'United Kingdom',
  uae: 'United Arab Emirates',
  'u.a.e.': 'United Arab Emirates',
  'united arab emirates': 'United Arab Emirates',
  singapore: 'Singapore',
  australia: 'Australia',
  canada: 'Canada',
  germany: 'Germany',
  deutschland: 'Germany',
  france: 'France',
  netherlands: 'Netherlands',
  japan: 'Japan',
  switzerland: 'Switzerland',
  spain: 'Spain',
  italy: 'Italy',
  brazil: 'Brazil',
  mexico: 'Mexico',
  'south africa': 'South Africa',
  'new zealand': 'New Zealand',
  malaysia: 'Malaysia',
  indonesia: 'Indonesia',
  philippines: 'Philippines',
  'saudi arabia': 'Saudi Arabia',
  qatar: 'Qatar',
  kuwait: 'Kuwait',
  oman: 'Oman',
  bahrain: 'Bahrain',
  ireland: 'Ireland',
  poland: 'Poland',
  sweden: 'Sweden',
  norway: 'Norway',
  denmark: 'Denmark',
  israel: 'Israel',
  'south korea': 'South Korea',
  'hong kong': 'Hong Kong',
  taiwan: 'Taiwan',
  thailand: 'Thailand',
  vietnam: 'Vietnam',
  pakistan: 'Pakistan',
  bangladesh: 'Bangladesh',
  'sri lanka': 'Sri Lanka',
  nepal: 'Nepal',
  nigeria: 'Nigeria',
  kenya: 'Kenya',
};

const LOCATION_HINTS: Array<[string, string]> = [
  ['india', 'India'], ['mumbai', 'India'], ['bengaluru', 'India'], ['bangalore', 'India'],
  ['new delhi', 'India'], ['delhi', 'India'], ['gurugram', 'India'], ['gurgaon', 'India'],
  ['noida', 'India'], ['hyderabad', 'India'], ['chennai', 'India'], ['pune', 'India'],
  ['kolkata', 'India'], ['ahmedabad', 'India'], ['surat', 'India'], ['jaipur', 'India'],
  ['chandigarh', 'India'], ['kochi', 'India'], ['indore', 'India'], ['lucknow', 'India'],
  ['maharashtra', 'India'], ['karnataka', 'India'], ['tamil nadu', 'India'],
  ['telangana', 'India'], ['gujarat', 'India'], ['haryana', 'India'],
  ['uttar pradesh', 'India'], ['west bengal', 'India'], ['rajasthan', 'India'],
  ['kerala', 'India'], ['united states', 'United States'], ['u.s.a', 'United States'],
  ['usa', 'United States'], ['new york', 'United States'], ['california', 'United States'],
  ['san francisco', 'United States'], ['los angeles', 'United States'],
  ['texas', 'United States'], ['florida', 'United States'], ['chicago', 'United States'],
  ['seattle', 'United States'], ['boston', 'United States'], ['austin', 'United States'],
  ['united kingdom', 'United Kingdom'], ['london', 'United Kingdom'],
  ['manchester', 'United Kingdom'], ['birmingham', 'United Kingdom'],
  ['edinburgh', 'United Kingdom'], ['united arab emirates', 'United Arab Emirates'],
  ['dubai', 'United Arab Emirates'], ['abu dhabi', 'United Arab Emirates'],
  ['sharjah', 'United Arab Emirates'], ['uae', 'United Arab Emirates'],
  ['singapore', 'Singapore'], ['australia', 'Australia'], ['sydney', 'Australia'],
  ['melbourne', 'Australia'], ['brisbane', 'Australia'], ['canada', 'Canada'],
  ['toronto', 'Canada'], ['vancouver', 'Canada'], ['montreal', 'Canada'],
  ['germany', 'Germany'], ['berlin', 'Germany'], ['munich', 'Germany'],
  ['frankfurt', 'Germany'], ['france', 'France'], ['paris', 'France'],
  ['netherlands', 'Netherlands'], ['amsterdam', 'Netherlands'], ['japan', 'Japan'],
  ['tokyo', 'Japan'], ['switzerland', 'Switzerland'], ['zurich', 'Switzerland'],
  ['spain', 'Spain'], ['madrid', 'Spain'], ['barcelona', 'Spain'],
  ['italy', 'Italy'], ['milan', 'Italy'], ['rome', 'Italy'],
  ['hong kong', 'Hong Kong'], ['malaysia', 'Malaysia'], ['kuala lumpur', 'Malaysia'],
  ['indonesia', 'Indonesia'], ['jakarta', 'Indonesia'], ['saudi arabia', 'Saudi Arabia'],
  ['riyadh', 'Saudi Arabia'], ['qatar', 'Qatar'], ['doha', 'Qatar'],
  ['ireland', 'Ireland'], ['dublin', 'Ireland'], ['new zealand', 'New Zealand'],
  ['auckland', 'New Zealand'], ['south africa', 'South Africa'],
  ['johannesburg', 'South Africa'], ['cape town', 'South Africa'],
];

const CCTLD_COUNTRIES: Array<[string, string]> = [
  ['.co.in', 'India'], ['.org.in', 'India'], ['.net.in', 'India'], ['.firm.in', 'India'], ['.in', 'India'],
  ['.co.uk', 'United Kingdom'], ['.org.uk', 'United Kingdom'], ['.me.uk', 'United Kingdom'], ['.uk', 'United Kingdom'],
  ['.com.au', 'Australia'], ['.net.au', 'Australia'], ['.au', 'Australia'],
  ['.us', 'United States'], ['.ca', 'Canada'], ['.ae', 'United Arab Emirates'],
  ['.com.sg', 'Singapore'], ['.sg', 'Singapore'], ['.de', 'Germany'], ['.fr', 'France'],
  ['.nl', 'Netherlands'], ['.co.jp', 'Japan'], ['.jp', 'Japan'], ['.ch', 'Switzerland'],
  ['.es', 'Spain'], ['.it', 'Italy'], ['.com.br', 'Brazil'], ['.br', 'Brazil'],
  ['.com.mx', 'Mexico'], ['.mx', 'Mexico'], ['.co.za', 'South Africa'], ['.za', 'South Africa'],
  ['.co.nz', 'New Zealand'], ['.nz', 'New Zealand'], ['.com.my', 'Malaysia'], ['.my', 'Malaysia'],
  ['.co.id', 'Indonesia'], ['.id', 'Indonesia'], ['.com.ph', 'Philippines'], ['.ph', 'Philippines'],
  ['.com.sa', 'Saudi Arabia'], ['.sa', 'Saudi Arabia'], ['.qa', 'Qatar'],
  ['.com.pk', 'Pakistan'], ['.pk', 'Pakistan'], ['.com.bd', 'Bangladesh'], ['.bd', 'Bangladesh'],
  ['.com.np', 'Nepal'], ['.np', 'Nepal'], ['.lk', 'Sri Lanka'], ['.ie', 'Ireland'],
  ['.com.hk', 'Hong Kong'], ['.hk', 'Hong Kong'], ['.co.kr', 'South Korea'], ['.kr', 'South Korea'],
  ['.se', 'Sweden'], ['.no', 'Norway'], ['.dk', 'Denmark'], ['.pl', 'Poland'],
  ['.il', 'Israel'], ['.th', 'Thailand'], ['.vn', 'Vietnam'], ['.ng', 'Nigeria'], ['.ke', 'Kenya'],
];

const PHONE_PREFIX_COUNTRIES: Array<[string, string]> = [
  ['+971', 'United Arab Emirates'], ['+966', 'Saudi Arabia'], ['+974', 'Qatar'],
  ['+977', 'Nepal'], ['+880', 'Bangladesh'], ['+353', 'Ireland'],
  ['+91', 'India'], ['+44', 'United Kingdom'], ['+65', 'Singapore'],
  ['+61', 'Australia'], ['+49', 'Germany'], ['+33', 'France'],
  ['+81', 'Japan'], ['+41', 'Switzerland'], ['+31', 'Netherlands'],
  ['+34', 'Spain'], ['+39', 'Italy'], ['+55', 'Brazil'], ['+52', 'Mexico'],
  ['+60', 'Malaysia'], ['+62', 'Indonesia'], ['+63', 'Philippines'],
  ['+92', 'Pakistan'], ['+94', 'Sri Lanka'], ['+27', 'South Africa'],
  ['+64', 'New Zealand'], ['+82', 'South Korea'], ['+86', 'China'],
  ['+1', 'United States / Canada'],
];

export const normalizeCountryName = (raw?: string): string => {
  const cleaned = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const lowered = cleaned.toLowerCase().replace(/^[.,]+|[.,]+$/g, '');
  if (COUNTRY_ALIASES[lowered]) return COUNTRY_ALIASES[lowered];
  return cleaned.slice(0, 80);
};

export const inferCountry = (params: {
  locationAddress?: string;
  phones?: string[];
  domain?: string;
  explicitCountry?: string;
}): string => {
  const explicit = normalizeCountryName(params.explicitCountry);
  if (explicit) return explicit;

  const addrLower = ` ${String(params.locationAddress || '').toLowerCase()} `;
  if (addrLower.trim()) {
    for (const [phrase, country] of LOCATION_HINTS) {
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(?<![a-z])${escaped}(?![a-z])`, 'i');
      if (regex.test(addrLower)) return country;
    }
  }

  const dom = normalizeDomain(params.domain || '');
  if (dom) {
    for (const [suffix, country] of CCTLD_COUNTRIES) {
      if (dom.endsWith(suffix)) return country;
    }
  }

  for (const phone of params.phones || []) {
    const compact = String(phone).replace(/[\s.\-()]/g, '');
    for (const [prefix, country] of PHONE_PREFIX_COUNTRIES) {
      if (compact.startsWith(prefix)) return country;
    }
  }

  return '';
};

export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));
