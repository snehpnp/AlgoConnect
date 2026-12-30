import axios from 'axios';
import * as cheerio from 'cheerio';
import https from 'https';
import os from 'os';
import { normalizeDomain, randomUserAgent, sleep } from './leadCrawlerUtils';

const PRIORITY_PATH_RULES: Array<[number, string[]]> = [
  [100, ['contact', 'contact-us', 'contactus', 'get-in-touch', 'reach-us', 'connect', 'enquiry', 'inquiry']],
  [85, ['about', 'about-us', 'aboutus', 'who-we-are', 'company', 'our-story', 'profile']],
  [75, ['team', 'our-team', 'leadership', 'founders', 'management', 'people', 'advisors']],
  [65, ['support', 'help', 'customer-care', 'locations', 'offices', 'branches', 'find-us']],
  [50, ['privacy', 'privacy-policy', 'terms', 'legal', 'imprint', 'disclaimer']],
];

const SKIP_SUBPAGE_TERMS = [
  '/blog/', '/tag/', '/category/', '/wp-json', '/wp-content', '/feed',
  '/cart', '/checkout', '/login', '/signup', '/register', '/search',
  '.pdf', '.jpg', '.jpeg', '.png', '.gif', '.svg', '.webp', '.zip', '.mp4',
];

const SPA_MARKERS = [
  'enable javascript',
  'you need to enable javascript',
  'loading...',
  '__next_data__',
  'id="root"></div>',
  'id="app"></div>',
  "id='root'></div>",
  "id='app'></div>",
];

export interface CrawledSiteData {
  domain: string;
  rootUrl: string;
  siteTitle: string;
  metaDescription: string;
  combinedText: string;
  pagesCrawled: number;
  crawledUrls: string[];
  mailtoLinks: Set<string>;
  telLinks: Set<string>;
  whatsappLinks: Set<string>;
  allHrefs: Set<string>;
  pageTexts: string[];
  usedBrowser: boolean;
}

const cleanVisibleText = ($: cheerio.CheerioAPI): string => {
  $('script, style, noscript, svg, iframe').remove();
  // Insert spacing around elements so adjacent text nodes (e.g. email + "Only") never fuse together
  $('br, p, div, li, td, th, tr, h1, h2, h3, h4, h5, h6, section, article, footer, header').after('\n');
  $('a, span, label, strong, em').after(' ');
  const raw = $('body').text() || $.root().text();
  return raw
    .split(/\r?\n/)
    .map((ln) => ln.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
};

const scoreInternalLink = (url: string, anchorText: string, inFooter: boolean): number => {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 0;
  }
  const path = parsed.pathname.toLowerCase().replace(/^\/+|\/+$/g, '');
  if (!path) return 0;
  if (SKIP_SUBPAGE_TERMS.some((term) => url.toLowerCase().includes(term))) return -1;

  const textLower = anchorText.toLowerCase().trim();
  let bestScore = 0;
  for (const [weight, keywords] of PRIORITY_PATH_RULES) {
    for (const kw of keywords) {
      if (path.includes(kw) || kw === textLower || ` ${textLower} `.includes(` ${kw} `)) {
        bestScore = Math.max(bestScore, weight);
      }
    }
  }

  if (bestScore === 0 && inFooter && path.split('/').length <= 2) {
    bestScore = 30;
  }

  const depthPenalty = Math.max(0, (path.split('/').length - 1) * 5);
  return bestScore > 0 ? Math.max(0, bestScore - depthPenalty) : 0;
};

const insecureAgent = new https.Agent({ rejectUnauthorized: false });

export class DeepCrawlerService {
  private maxSubpages: number;
  private scraperMode: string; // 'hybrid' | 'browser' | 'axios' | 'stealth' | 'sitemap'
  private domainLastHit = new Map<string, number>();
  private browser: any = null;
  private browserAvailable = true;
  private browserLaunching: Promise<any> | null = null;
  private activeBrowserPages = 0;

  constructor(maxSubpages = 5, scraperMode = 'hybrid') {
    this.maxSubpages = maxSubpages;
    this.scraperMode = scraperMode;
  }

  private async getBrowser(): Promise<any | null> {
    if (!this.browserAvailable) return null;
    if (this.browser) return this.browser;
    if (this.browserLaunching) return this.browserLaunching;

    this.browserLaunching = (async () => {
      try {
        // Dynamically load puppeteer (already bundled by whatsapp-web.js in node_modules)
        let puppeteer: any;
        try {
          puppeteer = require('puppeteer');
        } catch {
          puppeteer = require('puppeteer-core');
        }
        const isWindows = os.platform() === 'win32';
        const executablePath = isWindows
          ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
          : '/usr/bin/google-chrome-stable';

        this.browser = await puppeteer.launch({
          headless: true,
          executablePath,
          args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-blink-features=AutomationControlled',
          ],
        });
        return this.browser;
      } catch {
        this.browserAvailable = false;
        return null;
      } finally {
        this.browserLaunching = null;
      }
    })();

    return this.browserLaunching;
  }

  async close(): Promise<void> {
    if (this.browser) {
      try {
        await this.browser.close();
      } catch {
        // ignore close errors
      }
      this.browser = null;
    }
  }

  private async rateLimitDomain(domain: string, delayMs = 450): Promise<void> {
    const now = Date.now();
    const last = this.domainLastHit.get(domain) || 0;
    if (now - last < delayMs) {
      await sleep(delayMs - (now - last) + Math.floor(Math.random() * 200 + 50));
    }
    this.domainLastHit.set(domain, Date.now());
  }

  private async fetchWithAxios(url: string): Promise<{ status: number; finalUrl: string; html: string }> {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const resp = await axios.get(url, {
          timeout: 15000,
          maxRedirects: 5,
          httpsAgent: insecureAgent,
          validateStatus: () => true,
          responseType: 'text',
          headers: {
            'User-Agent': randomUserAgent(),
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
            'Cache-Control': 'no-cache',
          },
        });
        const ctype = String(resp.headers?.['content-type'] || '').toLowerCase();
        const finalUrl = resp.request?.res?.responseUrl || url;
        if (ctype && !ctype.includes('html') && !ctype.includes('text') && !ctype.includes('xml')) {
          return { status: resp.status, finalUrl, html: '' };
        }
        if ([429, 502, 503, 504].includes(resp.status) && attempt === 0) {
          await sleep(1500);
          continue;
        }
        return {
          status: resp.status,
          finalUrl,
          html: typeof resp.data === 'string' ? resp.data : '',
        };
      } catch {
        if (attempt === 0) {
          await sleep(800);
          continue;
        }
        return { status: 0, finalUrl: url, html: '' };
      }
    }
    return { status: 0, finalUrl: url, html: '' };
  }

  private async fetchWithBrowser(url: string): Promise<{ status: number; finalUrl: string; html: string }> {
    while (this.activeBrowserPages >= 2) {
      await sleep(300);
    }
    const browser = await this.getBrowser();
    if (!browser) return { status: 0, finalUrl: url, html: '' };

    this.activeBrowserPages++;
    let page: any = null;
    try {
      page = await browser.newPage();
      await page.setUserAgent(randomUserAgent());
      await page.setViewport({ width: 1280, height: 800 });
      if (this.scraperMode === 'stealth' || this.scraperMode === 'hybrid') {
        await page.evaluateOnNewDocument(() => {
          Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
          Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
          Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
        });
        await page.setExtraHTTPHeaders({
          'Accept-Language': 'en-US,en;q=0.9',
          'Upgrade-Insecure-Requests': '1',
        });
      }
      await page.setRequestInterception(true);
      page.on('request', (req: any) => {
        if (['image', 'media', 'font'].includes(req.resourceType())) {
          req.abort().catch(() => {});
        } else {
          req.continue().catch(() => {});
        }
      });
      const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 18000 });
      await sleep(1200);
      const html = await page.content();
      return {
        status: resp ? resp.status() : 200,
        finalUrl: page.url() || url,
        html,
      };
    } catch {
      return { status: 0, finalUrl: url, html: '' };
    } finally {
      if (page) {
        try {
          await page.close();
        } catch {
          // ignore
        }
      }
      this.activeBrowserPages = Math.max(0, this.activeBrowserPages - 1);
    }
  }

  private needsBrowser(status: number, html: string): boolean {
    if (this.scraperMode === 'axios' || this.scraperMode === 'sitemap') return false;
    if (this.scraperMode === 'browser' || this.scraperMode === 'stealth') return true;
    if ([403, 429, 503].includes(status) || !html) return true;

    const lower = html.toLowerCase();
    if (html.length < 1200 && SPA_MARKERS.some((m) => lower.includes(m))) return true;

    const $ = cheerio.load(html);
    const text = cleanVisibleText($);
    if (text.length < 200 && (lower.includes('<script') || SPA_MARKERS.some((m) => lower.includes(m)))) {
      return true;
    }
    return false;
  }

  private async fetchPage(
    url: string,
    domain: string
  ): Promise<{ finalUrl: string; html: string; usedBrowser: boolean }> {
    await this.rateLimitDomain(domain);

    if (this.scraperMode === 'browser' || this.scraperMode === 'stealth') {
      const bw = await this.fetchWithBrowser(url);
      if (bw.html) return { finalUrl: bw.finalUrl, html: bw.html, usedBrowser: true };
      const ax = await this.fetchWithAxios(url);
      return { finalUrl: ax.finalUrl, html: ax.html, usedBrowser: false };
    }

    const ax = await this.fetchWithAxios(url);
    if (this.needsBrowser(ax.status, ax.html) && this.browserAvailable) {
      const bw = await this.fetchWithBrowser(url);
      if (bw.html && bw.html.length > ax.html.length) {
        return { finalUrl: bw.finalUrl, html: bw.html, usedBrowser: true };
      }
    }
    return { finalUrl: ax.finalUrl, html: ax.html, usedBrowser: false };
  }

  private parsePageLinksAndText(
    baseUrl: string,
    targetDomain: string,
    html: string,
    siteData: CrawledSiteData
  ): Array<[number, string]> {
    const $ = cheerio.load(html);

    if (!siteData.siteTitle) {
      const ogSite = $('meta[property="og:site_name"]').attr('content');
      siteData.siteTitle = (ogSite || $('title').text() || '').trim();
    }
    if (!siteData.metaDescription) {
      const metaDesc =
        $('meta[name="description"]').attr('content') ||
        $('meta[property="og:description"]').attr('content');
      siteData.metaDescription = (metaDesc || '').trim();
    }

    const candidateInternal: Array<[number, string]> = [];
    $('a[href]').each((_idx, el) => {
      const href = String($(el).attr('href') || '').trim();
      if (!href || href.startsWith('#') || href.toLowerCase().startsWith('javascript:')) return;

      const lowerHref = href.toLowerCase();
      if (lowerHref.startsWith('mailto:')) {
        siteData.mailtoLinks.add(href.slice(7).split('?')[0].trim());
        return;
      }
      if (lowerHref.startsWith('tel:')) {
        siteData.telLinks.add(href.slice(4).trim());
        return;
      }
      if (
        lowerHref.includes('wa.me/') ||
        lowerHref.includes('whatsapp.com') ||
        lowerHref.startsWith('whatsapp://')
      ) {
        siteData.whatsappLinks.add(href);
        siteData.allHrefs.add(href);
        return;
      }

      let absUrl: string;
      try {
        absUrl = new URL(href, baseUrl).toString();
      } catch {
        return;
      }

      let parsed: URL;
      try {
        parsed = new URL(absUrl);
      } catch {
        return;
      }
      if (!['http:', 'https:'].includes(parsed.protocol)) return;

      let cleanUrl = `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
      if (parsed.search && lowerHref.includes('whatsapp')) {
        cleanUrl = absUrl;
      }
      siteData.allHrefs.add(absUrl);

      if (normalizeDomain(cleanUrl) === targetDomain) {
        const inFooter = $(el).closest('footer').length > 0;
        const score = scoreInternalLink(cleanUrl, $(el).text().trim(), inFooter);
        if (score > 0) candidateInternal.push([score, cleanUrl]);
      }
    });

    const visibleText = cleanVisibleText($);
    if (visibleText) {
      siteData.pageTexts.push(`[PAGE: ${baseUrl}]\n${visibleText.slice(0, 8000)}`);
    }

    return candidateInternal;
  }

  async crawlWebsite(
    startUrl: string,
    progressCb?: (msg: string) => Promise<void>
  ): Promise<CrawledSiteData | null> {
    const domain = normalizeDomain(startUrl);
    if (!domain) return null;

    let parsedStart: URL;
    try {
      parsedStart = new URL(startUrl);
    } catch {
      return null;
    }

    const homepageUrl = `${parsedStart.protocol}//${parsedStart.host}/`;
    const siteData: CrawledSiteData = {
      domain,
      rootUrl: homepageUrl,
      siteTitle: '',
      metaDescription: '',
      combinedText: '',
      pagesCrawled: 0,
      crawledUrls: [],
      mailtoLinks: new Set<string>(),
      telLinks: new Set<string>(),
      whatsappLinks: new Set<string>(),
      allHrefs: new Set<string>(),
      pageTexts: [],
      usedBrowser: false,
    };

    const visited = new Set<string>();
    const candidates = new Map<string, number>();

    const initialUrls = [startUrl];
    if (startUrl.replace(/\/+$/, '') !== homepageUrl.replace(/\/+$/, '')) {
      initialUrls.push(homepageUrl);
    }

    for (const entryUrl of initialUrls) {
      const normEntry = entryUrl.replace(/\/+$/, '');
      if (visited.has(normEntry)) continue;
      if (progressCb) {
        let pathLabel = '/';
        try { pathLabel = new URL(entryUrl).pathname || '/'; } catch { /* ignore */ }
        await progressCb(`Scanning ${domain}${pathLabel}...`);
      }
      const { finalUrl, html, usedBrowser } = await this.fetchPage(entryUrl, domain);
      siteData.usedBrowser = siteData.usedBrowser || usedBrowser;
      visited.add(normEntry);
      visited.add(finalUrl.replace(/\/+$/, ''));
      if (!html) continue;

      siteData.pagesCrawled++;
      siteData.crawledUrls.push(finalUrl);
      if (entryUrl === homepageUrl || siteData.rootUrl === homepageUrl) {
        try {
          const pFinal = new URL(finalUrl);
          siteData.rootUrl = `${pFinal.protocol}//${pFinal.host}/`;
        } catch {
          // ignore
        }
      }

      const links = this.parsePageLinksAndText(finalUrl, domain, html, siteData);
      for (const [score, linkUrl] of links) {
        const normLink = linkUrl.replace(/\/+$/, '');
        if (!visited.has(normLink)) {
          candidates.set(normLink, Math.max(candidates.get(normLink) || 0, score));
        }
      }
    }

    if (siteData.pagesCrawled === 0) return null;

    const rankedSubpages = Array.from(candidates.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, this.maxSubpages);

    for (const [subUrl] of rankedSubpages) {
      if (visited.has(subUrl)) continue;
      visited.add(subUrl);
      if (progressCb) {
        let pathLabel = '/';
        try { pathLabel = new URL(subUrl).pathname || '/'; } catch { /* ignore */ }
        await progressCb(`Scanning ${domain}${pathLabel}...`);
      }
      const { finalUrl, html, usedBrowser } = await this.fetchPage(subUrl, domain);
      siteData.usedBrowser = siteData.usedBrowser || usedBrowser;
      if (!html) continue;
      siteData.pagesCrawled++;
      siteData.crawledUrls.push(finalUrl);
      this.parsePageLinksAndText(finalUrl, domain, html, siteData);
    }

    siteData.combinedText = siteData.pageTexts.join('\n\n');
    return siteData;
  }
}
