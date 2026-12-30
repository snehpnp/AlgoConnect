import axios from 'axios';
import * as cheerio from 'cheerio';
import { isValidLeadUrl, normalizeDomain, randomUserAgent, sleep } from './leadCrawlerUtils';

export interface DiscoveredUrlItem {
  url: string;
  domain: string;
  sourceKeyword: string;
}

const cleanDdgRedirect = (href: string): string => {
  if (href.includes('duckduckgo.com/l/?') || href.startsWith('/l/?')) {
    try {
      const full = href.startsWith('http') ? href : `https://duckduckgo.com${href}`;
      const u = new URL(full);
      const uddg = u.searchParams.get('uddg');
      if (uddg) return decodeURIComponent(uddg);
    } catch {
      return href;
    }
  }
  return href;
};

export class SearchEngineService {
  private serperApiKey: string;
  private geminiApiKey: string;
  private geminiModel: string;
  private lastSearchTs = 0;
  private braveCooldownUntil = 0;
  private ddgCooldownUntil = 0;

  constructor(serperApiKey?: string, geminiApiKey?: string, geminiModel?: string) {
    this.serperApiKey = (serperApiKey || process.env.SERPER_API_KEY || '').trim();
    this.geminiApiKey = (geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
    this.geminiModel = (geminiModel || process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
  }

  private async respectRateLimit(minDelayMs = 1500): Promise<void> {
    const now = Date.now();
    const elapsed = now - this.lastSearchTs;
    if (elapsed < minDelayMs) {
      await sleep(minDelayMs - elapsed + Math.floor(Math.random() * 500 + 200));
    }
    this.lastSearchTs = Date.now();
  }

  private async searchSerper(query: string, maxResults = 25): Promise<{ urls: string[]; note?: string }> {
    if (!this.serperApiKey) return { urls: [] };
    const urls: string[] = [];
    const pages = Math.max(1, Math.min(3, Math.ceil(maxResults / 10)));

    for (let page = 1; page <= pages; page++) {
      try {
        const resp = await axios.post(
          'https://google.serper.dev/search',
          { q: query, num: 10, page },
          {
            headers: {
              'X-API-KEY': this.serperApiKey,
              'Content-Type': 'application/json',
            },
            timeout: 15000,
          }
        );
        const organic = resp.data?.organic || [];
        for (const item of organic) {
          if (item?.link) urls.push(String(item.link));
        }
      } catch (err: any) {
        const status = err?.response?.status;
        const msg = err?.response?.data?.message || err?.message || 'Serper error';
        return { urls, note: status ? `Serper HTTP ${status}: ${msg}` : `Serper: ${msg}` };
      }
    }
    return { urls };
  }

  private async searchBrave(query: string, maxResults = 25): Promise<{ urls: string[]; note?: string }> {
    const urls: string[] = [];
    const seen = new Set<string>();
    const pages = Math.max(1, Math.min(2, Math.ceil(maxResults / 15)));

    for (let offset = 0; offset < pages; offset++) {
      try {
        const resp = await axios.get('https://search.brave.com/search', {
          params: offset > 0 ? { q: query, offset } : { q: query },
          headers: {
            'User-Agent': randomUserAgent(),
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          timeout: 12000,
          validateStatus: () => true,
        });
        if (resp.status !== 200) {
          return { urls, note: `Brave HTTP ${resp.status}` };
        }
        const html = String(resp.data || '');
        if (html.includes('PoW') || html.includes('captcha')) {
          return { urls, note: 'Brave rate-limited/captcha' };
        }
        const $ = cheerio.load(html);
        $('div.snippet a[href^="http"], [data-type="web"] a[href^="http"]').each((_idx, el) => {
          const href = String($(el).attr('href') || '').trim();
          if (href && /^https?:\/\//i.test(href) && !seen.has(href)) {
            seen.add(href);
            urls.push(href);
          }
        });
        if (offset < pages - 1) await sleep(600);
      } catch (err: any) {
        return { urls, note: err?.message || 'Brave network error' };
      }
    }
    return { urls };
  }

  private async searchDuckDuckGoHtml(query: string): Promise<{ urls: string[]; note?: string }> {
    const urls: string[] = [];
    try {
      const resp = await axios.get('https://html.duckduckgo.com/html/', {
        params: { q: query },
        headers: {
          'User-Agent': randomUserAgent(),
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        timeout: 6000,
        maxRedirects: 5,
        validateStatus: () => true,
      });
      if (resp.status !== 200) return { urls, note: `DDG-HTML HTTP ${resp.status}` };
      const html = String(resp.data || '');
      if (html.includes('anomaly') || html.includes('captcha') || html.includes('Unfortunately, bots use DuckDuckGo')) {
        return { urls, note: 'DDG-HTML blocked/captcha' };
      }
      const $ = cheerio.load(html);
      $('a.result__a, a.result__url').each((_idx, el) => {
        const href = $(el).attr('href') || '';
        if (href) {
          const cleaned = cleanDdgRedirect(href);
          if (/^https?:\/\//i.test(cleaned)) urls.push(cleaned);
        }
      });
      return { urls };
    } catch (err: any) {
      return { urls, note: err?.message || 'DDG-HTML timeout' };
    }
  }

  private async searchDuckDuckGoLite(query: string): Promise<{ urls: string[]; note?: string }> {
    const urls: string[] = [];
    try {
      const form = new URLSearchParams({ q: query });
      const resp = await axios.post('https://lite.duckduckgo.com/lite/', form.toString(), {
        headers: {
          'User-Agent': randomUserAgent(),
          'Content-Type': 'application/x-www-form-urlencoded',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        timeout: 6000,
        validateStatus: () => true,
      });
      if (resp.status !== 200) return { urls, note: `DDG-Lite HTTP ${resp.status}` };
      const $ = cheerio.load(String(resp.data || ''));
      $('a.result-link').each((_idx, el) => {
        const href = $(el).attr('href') || '';
        if (href) {
          const cleaned = cleanDdgRedirect(href);
          if (/^https?:\/\//i.test(cleaned)) urls.push(cleaned);
        }
      });
      return { urls };
    } catch (err: any) {
      return { urls, note: err?.message || 'DDG-Lite timeout' };
    }
  }

  private async searchWithGeminiDiscovery(
    query: string,
    knownDomains: Set<string>,
    maxResults = 15
  ): Promise<{ urls: string[]; note?: string }> {
    if (!this.geminiApiKey) return { urls: [], note: 'No Gemini key' };
    try {
      const excludeSample = Array.from(knownDomains).slice(0, 60).join(', ');
      const prompt =
        `List ${Math.min(20, Math.max(10, maxResults))} real, active, official B2B company website URLs (https://...) that EXACTLY match the niche/query: "${query}".\n` +
        (excludeSample ? `Do NOT repeat these already-listed domains: ${excludeSample}\n` : '') +
        `Return ONLY valid JSON: {"urls": ["https://example.com", ...]}\n` +
        `Strict rules:\n` +
        `- Stay strictly faithful to the exact words and domain meaning of "${query}". Do NOT drift into unrelated industries.\n` +
        `- Prioritize independent small-to-mid-size businesses, boutique firms, and specialist service providers with direct contact details.\n` +
        `- Skip mega-corporations, mass-market consumer apps, giant banks/enterprises, and large directory/aggregator portals.\n` +
        `- Only official company/business websites with NO spaces in the URL.\n` +
        `- Strictly skip wikipedia, youtube, facebook, instagram, linkedin, twitter, x, reddit, quora, justdial, indiamart, zoominfo, amazon, flipkart, or adult sites.\n` +
        `- Only include real active domains you are confident exist.`;

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.geminiModel)}:generateContent?key=${encodeURIComponent(this.geminiApiKey)}`;
      const resp = await axios.post(
        endpoint,
        {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
        },
        { timeout: 20000, validateStatus: () => true }
      );
      if (resp.status !== 200) {
        return { urls: [], note: `Gemini-Discovery HTTP ${resp.status}` };
      }
      const rawText = String(resp.data?.candidates?.[0]?.content?.parts?.[0]?.text || '')
        .trim()
        .replace(/^```(?:json)?\s*|\s*```$/gi, '');
      const parsed = JSON.parse(rawText);
      const list: string[] = Array.isArray(parsed?.urls)
        ? parsed.urls
        : Array.isArray(parsed)
        ? parsed
        : [];
      const urls = list
        .map((u) => String(u || '').trim().toLowerCase())
        .filter((u) => /^https?:\/\/[^\s"'<>]+$/i.test(u) && !u.includes(' '));
      return { urls };
    } catch (err: any) {
      return { urls: [], note: err?.message || 'Gemini-Discovery error' };
    }
  }

  async searchKeyword(
    keyword: string,
    knownDomains: Set<string>,
    maxResults = 25,
    logCb?: (level: string, msg: string) => Promise<void>
  ): Promise<DiscoveredUrlItem[]> {
    await this.respectRateLimit();
    let rawUrls: string[] = [];
    let engineUsed = 'Brave';
    const notes: string[] = [];

    if (this.serperApiKey) {
      const serper = await this.searchSerper(keyword, maxResults);
      rawUrls = serper.urls;
      if (serper.note) notes.push(serper.note);
      if (rawUrls.length > 0) engineUsed = 'Serper';
    }
    if (rawUrls.length === 0 && this.geminiApiKey) {
      const gem = await this.searchWithGeminiDiscovery(keyword, knownDomains, maxResults);
      rawUrls = gem.urls;
      if (gem.note) notes.push(gem.note);
      if (rawUrls.length > 0) engineUsed = 'Gemini-Discovery';
    }
    if (rawUrls.length === 0 && Date.now() >= this.braveCooldownUntil) {
      const brave = await this.searchBrave(keyword, maxResults);
      rawUrls = brave.urls;
      if (brave.note) {
        notes.push(brave.note);
        if (brave.note.includes('429') || brave.note.includes('captcha')) {
          this.braveCooldownUntil = Date.now() + 3 * 60 * 1000;
        }
      }
      if (rawUrls.length > 0) engineUsed = 'Brave';
    }
    if (rawUrls.length === 0 && Date.now() >= this.ddgCooldownUntil) {
      const ddgHtml = await this.searchDuckDuckGoHtml(keyword);
      rawUrls = ddgHtml.urls;
      if (ddgHtml.note) notes.push(ddgHtml.note);
      if (rawUrls.length > 0) {
        engineUsed = 'DuckDuckGo-HTML';
      } else {
        const ddgLite = await this.searchDuckDuckGoLite(keyword);
        rawUrls = ddgLite.urls;
        if (ddgLite.note) notes.push(ddgLite.note);
        if (rawUrls.length > 0) {
          engineUsed = 'DuckDuckGo-Lite';
        } else {
          this.ddgCooldownUntil = Date.now() + 3 * 60 * 1000;
        }
      }
    }

    const discovered: DiscoveredUrlItem[] = [];
    for (const raw of rawUrls) {
      const url = raw.trim();
      if (!isValidLeadUrl(url)) continue;
      const domain = normalizeDomain(url);
      if (!domain || knownDomains.has(domain)) continue;
      knownDomains.add(domain);
      discovered.push({ url, domain, sourceKeyword: keyword });
    }

    if (logCb) {
      const noteSuffix = rawUrls.length === 0 && notes.length > 0 ? ` (${notes.join(' | ')})` : '';
      await logCb(
        rawUrls.length === 0 ? 'warn' : 'info',
        `[${engineUsed}] '${keyword}' -> ${discovered.length} new unique websites queued (from ${rawUrls.length} results)${noteSuffix}`
      );
    }
    return discovered;
  }
}
