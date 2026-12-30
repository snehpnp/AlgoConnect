import prisma from '../models/prismaClient';
import { getSystemSetting } from '../controllers/settings.controller';
import { SocketService } from './socket.service';
import { KeywordExpanderService } from './leadCrawlerKeyword.service';
import { SearchEngineService } from './leadCrawlerSearch.service';
import { DeepCrawlerService } from './leadCrawlerScraper.service';
import { LeadExtractorService } from './leadCrawlerExtractor.service';
import { inferCountry, normalizeDomain, sleep } from './leadCrawlerUtils';

export interface StartCrawlParams {
  seedKeyword: string;
  targetLimit?: number;
  aiProvider?: string; // auto | groq | gemini | ollama | heuristic
  scraperMode?: string; // hybrid | browser | axios
  concurrency?: number;
  maxSubpages?: number;
  freshStart?: boolean;
  groqApiKey?: string;
  geminiApiKey?: string;
  serperApiKey?: string;
  ollamaModel?: string;
  country?: string;
  userId?: number;
}

export interface ActivityEntry {
  ts: string;
  level: string;
  message: string;
}

class LeadCrawlerEngine {
  private currentJobId: number | null = null;
  private status = 'idle'; // idle | running | paused | completed | stopped | error
  private seedKeyword = '';
  private targetCountry = '';
  private targetLimit = 50;
  private aiProvider = 'auto';
  private scraperMode = 'hybrid';
  private concurrency = 4;
  private activeWorkers = 0;

  private isPaused = false;
  private stopRequested = false;
  private feederDone = false;
  private savingLead = false;
  private discovering = false;
  private claimingUrl = false;
  private claimingKeyword = false;

  private knownDomains = new Set<string>();
  private activityLog: ActivityEntry[] = [];

  private expander = new KeywordExpanderService();
  private searchEngine = new SearchEngineService();
  private crawler = new DeepCrawlerService();
  private extractor = new LeadExtractorService();

  private async log(level: string, message: string): Promise<void> {
    const entry: ActivityEntry = {
      ts: new Date().toLocaleTimeString('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }),
      level,
      message,
    };
    this.activityLog.unshift(entry);
    if (this.activityLog.length > 200) this.activityLog.pop();
    SocketService.broadcast('lead_crawler:activity', { entry });
  }

  private async getLatestJobId(): Promise<number | null> {
    if (this.currentJobId) return this.currentJobId;
    const latest = await (prisma as any).crawlJob.findFirst({ orderBy: { id: 'desc' } });
    if (latest) {
      this.currentJobId = latest.id;
      this.seedKeyword = latest.seedKeyword;
      this.targetLimit = latest.targetLimit;
      this.aiProvider = latest.aiProvider;
      this.scraperMode = latest.scraperMode;
      this.concurrency = latest.concurrency;
      if (this.status === 'idle' && latest.status !== 'running') {
        this.status = latest.status;
      }
      return latest.id;
    }
    return null;
  }

  async getStats(jobId?: number | null) {
    const id = jobId ?? this.currentJobId;
    if (!id) {
      return {
        leadsCount: 0,
        queuedUrls: 0,
        processingUrls: 0,
        visitedUrls: 0,
        keywordsTotal: 0,
        keywordsPending: 0,
        emailsFound: 0,
        phonesFound: 0,
        whatsappFound: 0,
        activeWorkers: this.activeWorkers,
      };
    }

    const [
      leadsCount,
      queuedUrls,
      processingUrls,
      visitedUrls,
      keywordsTotal,
      keywordsPending,
      leadsMeta,
    ] = await Promise.all([
      (prisma as any).crawledLead.count({ where: { jobId: id } }),
      (prisma as any).crawlUrlQueue.count({ where: { jobId: id, status: 'queued' } }),
      (prisma as any).crawlUrlQueue.count({ where: { jobId: id, status: 'processing' } }),
      (prisma as any).crawlUrlQueue.count({ where: { jobId: id, status: { in: ['done', 'failed'] } } }),
      (prisma as any).crawlKeyword.count({ where: { jobId: id } }),
      (prisma as any).crawlKeyword.count({ where: { jobId: id, status: 'pending' } }),
      (prisma as any).crawledLead.findMany({
        where: { jobId: id },
        select: { emails: true, phones: true, whatsappNumbers: true, whatsappLinks: true },
      }),
    ]);

    let emailsFound = 0;
    let phonesFound = 0;
    let whatsappFound = 0;
    for (const r of leadsMeta) {
      emailsFound += Array.isArray(r.emails) ? r.emails.length : 0;
      phonesFound += Array.isArray(r.phones) ? r.phones.length : 0;
      const wNum = Array.isArray(r.whatsappNumbers) ? r.whatsappNumbers.length : 0;
      const wLink = Array.isArray(r.whatsappLinks) ? r.whatsappLinks.length : 0;
      whatsappFound += Math.max(wNum, wLink);
    }

    return {
      leadsCount,
      queuedUrls,
      processingUrls,
      visitedUrls,
      keywordsTotal,
      keywordsPending,
      emailsFound,
      phonesFound,
      whatsappFound,
      activeWorkers: this.activeWorkers,
    };
  }

  async getSnapshot() {
    const jobId = await this.getLatestJobId();
    const [stats, keywords, leads, hasGroq, hasGemini, hasSerper] = await Promise.all([
      this.getStats(jobId),
      jobId
        ? (prisma as any).crawlKeyword.findMany({ where: { jobId }, orderBy: { id: 'asc' } })
        : [],
      jobId
        ? (prisma as any).crawledLead.findMany({ where: { jobId }, orderBy: { id: 'desc' }, take: 10000 })
        : [],
      getSystemSetting('GROQ_API_KEY'),
      getSystemSetting('GEMINI_API_KEY'),
      getSystemSetting('SERPER_API_KEY'),
    ]);

    return {
      jobId,
      status: this.status,
      seedKeyword: this.seedKeyword,
      targetLimit: this.targetLimit,
      aiProvider: this.aiProvider,
      scraperMode: this.scraperMode,
      concurrency: this.concurrency,
      stats,
      keywords,
      activity: this.activityLog.slice(0, 100),
      leads,
      envHasGroq: Boolean(hasGroq),
      envHasGemini: Boolean(hasGemini),
      envHasSerper: Boolean(hasSerper),
    };
  }

  private async broadcastStatus() {
    const jobId = this.currentJobId;
    const [stats, keywords] = await Promise.all([
      this.getStats(jobId),
      jobId
        ? (prisma as any).crawlKeyword.findMany({ where: { jobId }, orderBy: { id: 'asc' } })
        : [],
    ]);
    SocketService.broadcast('lead_crawler:status', {
      jobId,
      status: this.status,
      seedKeyword: this.seedKeyword,
      targetLimit: this.targetLimit,
      stats,
      keywords,
    });
  }

  private async waitIfPaused(): Promise<void> {
    while (this.isPaused && !this.stopRequested) {
      await sleep(400);
    }
  }

  private async addKeywordsBulk(jobId: number, keywords: string[], origin: string): Promise<string[]> {
    const added: string[] = [];
    for (const raw of keywords) {
      const cleaned = raw.trim().replace(/\s+/g, ' ').toLowerCase();
      if (!cleaned || cleaned.length < 2) continue;
      try {
        await (prisma as any).crawlKeyword.create({
          data: { jobId, keyword: cleaned, origin, status: 'pending' },
        });
        added.push(cleaned);
      } catch {
        // unique constraint duplicate — ignore
      }
    }
    return added;
  }

  private async claimNextKeyword(jobId: number): Promise<any | null> {
    while (this.claimingKeyword) await sleep(50);
    this.claimingKeyword = true;
    try {
      // Prioritize manually added keywords before AI-expanded/discovered ones
      let kw = await (prisma as any).crawlKeyword.findFirst({
        where: { jobId, status: 'pending', origin: 'manual' },
        orderBy: { id: 'asc' },
      });
      if (!kw) {
        kw = await (prisma as any).crawlKeyword.findFirst({
          where: { jobId, status: 'pending' },
          orderBy: { id: 'asc' },
        });
      }
      if (!kw) return null;
      await (prisma as any).crawlKeyword.update({
        where: { id: kw.id },
        data: { status: 'searching' },
      });
      return kw;
    } finally {
      this.claimingKeyword = false;
    }
  }

  private async claimNextUrl(jobId: number): Promise<any | null> {
    while (this.claimingUrl) await sleep(40);
    this.claimingUrl = true;
    try {
      const row = await (prisma as any).crawlUrlQueue.findFirst({
        where: { jobId, status: 'queued' },
        orderBy: { id: 'asc' },
      });
      if (!row) return null;
      await (prisma as any).crawlUrlQueue.update({
        where: { id: row.id },
        data: { status: 'processing' },
      });
      return row;
    } finally {
      this.claimingUrl = false;
    }
  }

  async start(params: StartCrawlParams) {
    if (this.status === 'running' || this.status === 'paused') {
      await this.stop();
    }

    const seedKeyword = params.seedKeyword.trim();
    const targetLimit = Math.max(1, Math.min(10000, params.targetLimit || 50));
    const aiProvider = params.aiProvider || 'auto';
    const scraperMode = params.scraperMode || 'hybrid';
    const concurrency = Math.max(1, Math.min(8, params.concurrency || 4));
    const maxSubpages = Math.max(0, Math.min(12, params.maxSubpages ?? 5));
    const freshStart = params.freshStart !== false;

    const [envGroq, envGemini, envSerper] = await Promise.all([
      getSystemSetting('GROQ_API_KEY'),
      getSystemSetting('GEMINI_API_KEY'),
      getSystemSetting('SERPER_API_KEY'),
    ]);

    const groqApiKey = (params.groqApiKey || envGroq || '').trim();
    const geminiApiKey = (params.geminiApiKey || envGemini || '').trim();
    const serperApiKey = (params.serperApiKey || envSerper || '').trim();
    const ollamaModel = (params.ollamaModel || process.env.OLLAMA_MODEL || 'llama3.2').trim();

    this.expander = new KeywordExpanderService({ groqApiKey, geminiApiKey, ollamaModel });
    this.searchEngine = new SearchEngineService(serperApiKey, geminiApiKey);
    this.crawler = new DeepCrawlerService(maxSubpages, scraperMode);
    this.extractor = new LeadExtractorService({ groqApiKey, geminiApiKey, ollamaModel });

    if (freshStart || !this.currentJobId) {
      if (freshStart) {
        this.activityLog = [];
      }
      const job = await (prisma as any).crawlJob.create({
        data: {
          seedKeyword,
          targetLimit,
          aiProvider,
          scraperMode,
          concurrency,
          maxSubpages,
          status: 'running',
          createdByUserId: params.userId || null,
        },
      });
      this.currentJobId = job.id;
      this.knownDomains.clear();
    } else {
      await (prisma as any).crawlUrlQueue.updateMany({
        where: { jobId: this.currentJobId, status: 'processing' },
        data: { status: 'queued' },
      });
      await (prisma as any).crawlKeyword.updateMany({
        where: { jobId: this.currentJobId, status: 'searching' },
        data: { status: 'pending' },
      });
      await (prisma as any).crawlJob.update({
        where: { id: this.currentJobId },
        data: { seedKeyword, targetLimit, aiProvider, scraperMode, concurrency, maxSubpages, status: 'running' },
      });
      const [qRows, lRows] = await Promise.all([
        (prisma as any).crawlUrlQueue.findMany({ where: { jobId: this.currentJobId }, select: { domain: true } }),
        (prisma as any).crawledLead.findMany({ where: { jobId: this.currentJobId }, select: { domain: true } }),
      ]);
      this.knownDomains = new Set([
        ...qRows.map((r: any) => r.domain),
        ...lRows.map((r: any) => r.domain),
      ]);
    }

    const jobId = this.currentJobId!;
    this.seedKeyword = seedKeyword;
    this.targetCountry = (params.country || '').trim();
    this.targetLimit = targetLimit;
    this.aiProvider = aiProvider;
    this.scraperMode = scraperMode;
    this.concurrency = concurrency;
    this.status = 'running';
    this.isPaused = false;
    this.stopRequested = false;
    this.feederDone = false;
    this.activeWorkers = 0;

    await this.log(
      'system',
      `Autopilot started for seed '${seedKeyword}'${this.targetCountry ? ` [Country: ${this.targetCountry}]` : ''} (Target: ${targetLimit} websites, Mode: ${scraperMode}, Workers: ${concurrency}).`
    );
    await this.broadcastStatus();

    // Run orchestrator asynchronously so HTTP request returns immediately
    void this.runAutopilot(jobId);

    return { ok: true, status: this.status, jobId };
  }

  private async runAutopilot(jobId: number) {
    try {
      await this.addKeywordsBulk(jobId, [this.seedKeyword], 'seed');
      await this.log('ai', `Expanding seed keyword '${this.seedKeyword}' into high-intent niches...`);

      const { keywords: expanded, providerUsed } = await this.expander.expandSeed(
        this.seedKeyword,
        this.aiProvider,
        12
      );
      const added = await this.addKeywordsBulk(jobId, expanded, 'expanded');
      await this.log(
        'ai',
        `Generated ${added.length} related keywords via ${providerUsed}: ${added.slice(0, 6).join(', ')}${added.length > 6 ? '...' : ''}`
      );
      await this.broadcastStatus();

      const feederPromise = this.searchFeederLoop(jobId).finally(() => {
        this.feederDone = true;
      });
      const workerPromises = Array.from({ length: this.concurrency }, (_v, idx) =>
        this.crawlerWorkerLoop(jobId, idx + 1)
      );

      await Promise.allSettled([feederPromise, ...workerPromises]);

      if (this.stopRequested) {
        this.status = 'stopped';
        await this.log('warn', 'Crawler stopped by user.');
      } else {
        const stats = await this.getStats(jobId);
        this.status = 'completed';
        await this.log(
          'success',
          `Autopilot finished! Collected ${stats.leadsCount}/${this.targetLimit} leads (${stats.emailsFound} emails, ${stats.whatsappFound} WhatsApp).`
        );
      }
      await (prisma as any).crawlJob.update({
        where: { id: jobId },
        data: { status: this.status },
      });
    } catch (err: any) {
      this.status = 'error';
      await this.log('error', `Autopilot error: ${err?.message || String(err)}`);
      await (prisma as any).crawlJob.update({
        where: { id: jobId },
        data: { status: 'error' },
      }).catch(() => {});
    } finally {
      this.activeWorkers = 0;
      await this.crawler.close();
      await this.broadcastStatus();
    }
  }

  private async searchFeederLoop(jobId: number) {
    let consecutiveEmpty = 0;

    while (!this.stopRequested) {
      await this.waitIfPaused();
      if (this.stopRequested) break;

      const stats = await this.getStats(jobId);
      if (stats.leadsCount >= this.targetLimit) break;

      const remainingNeeded = this.targetLimit - stats.leadsCount;
      if (stats.queuedUrls >= Math.max(20, Math.min(500, remainingNeeded * 2))) {
        await sleep(1500);
        continue;
      }

      let kwRow = await this.claimNextKeyword(jobId);
      if (!kwRow && !this.discovering) {
        this.discovering = true;
        try {
          kwRow = await this.claimNextKeyword(jobId);
          if (!kwRow) {
            const [existingRows, recentLeads] = await Promise.all([
              (prisma as any).crawlKeyword.findMany({ where: { jobId }, select: { keyword: true } }),
              (prisma as any).crawledLead.findMany({
                where: { jobId },
                orderBy: { id: 'desc' },
                take: 15,
                select: { websiteName: true, businessSummary: true },
              }),
            ]);
            const existing = new Set<string>(existingRows.map((k: any) => k.keyword));
            let summaries: string[] = recentLeads
              .filter((ld: any) => ld.businessSummary)
              .map((ld: any) => `${ld.websiteName}: ${ld.businessSummary}`);
            if (summaries.length === 0) summaries = [this.seedKeyword];

            const { keywords: newKws, providerUsed } = await this.expander.discoverFromContext(
              this.seedKeyword,
              summaries,
              existing,
              this.aiProvider,
              8
            );
            const added = await this.addKeywordsBulk(jobId, newKws, 'discovered');
            if (added.length > 0) {
              await this.log(
                'ai',
                `Continuous discovery (${providerUsed}) added ${added.length} fresh keywords: ${added.slice(0, 4).join(', ')}...`
              );
              await this.broadcastStatus();
              kwRow = await this.claimNextKeyword(jobId);
            }
          }
        } finally {
          this.discovering = false;
        }
      }

      if (!kwRow) {
        consecutiveEmpty++;
        const queuedLeft = await (prisma as any).crawlUrlQueue.count({
          where: { jobId, status: 'queued' },
        });
        if (consecutiveEmpty >= 5 && queuedLeft === 0) {
          await this.log('warn', 'No further keywords or URLs to discover.');
          break;
        }
        await sleep(2000);
        continue;
      }

      consecutiveEmpty = 0;
      const searchKw =
        this.targetCountry && !kwRow.keyword.toLowerCase().includes(this.targetCountry.toLowerCase())
          ? `${kwRow.keyword} ${this.targetCountry}`
          : kwRow.keyword;
      await this.log('search', `Searching web for '${searchKw}'...`);
      const items = await this.searchEngine.searchKeyword(
        searchKw,
        this.knownDomains,
        25,
        async (lvl, msg) => this.log(lvl, msg)
      );

      let inserted = 0;
      for (const item of items) {
        const domain = normalizeDomain(item.url);
        if (!domain) continue;
        try {
          await (prisma as any).crawlUrlQueue.create({
            data: {
              jobId,
              domain,
              url: item.url,
              sourceKeyword: item.sourceKeyword,
              status: 'queued',
            },
          });
          inserted++;
        } catch {
          // unique domain already queued
        }
      }

      await (prisma as any).crawlKeyword.update({
        where: { id: kwRow.id },
        data: { status: 'done', urlsFound: inserted },
      });
      await this.broadcastStatus();
    }
  }

  private async crawlerWorkerLoop(jobId: number, _workerId: number) {
    let idleTicks = 0;

    while (!this.stopRequested) {
      await this.waitIfPaused();
      if (this.stopRequested) break;

      const leadsNow = await (prisma as any).crawledLead.count({ where: { jobId } });
      if (leadsNow >= this.targetLimit) break;

      const item = await this.claimNextUrl(jobId);
      if (!item) {
        idleTicks++;
        const queuedLeft = await (prisma as any).crawlUrlQueue.count({
          where: { jobId, status: 'queued' },
        });
        if (this.feederDone && queuedLeft === 0) break;
        if (idleTicks > 60 && queuedLeft === 0) break;
        await sleep(800);
        continue;
      }

      idleTicks = 0;
      this.activeWorkers++;
      await this.broadcastStatus();

      try {
        const siteData = await this.crawler.crawlWebsite(item.url, async (msg) => {
          await this.log('crawl', msg);
        });

        if (!siteData || !siteData.combinedText) {
          await (prisma as any).crawlUrlQueue.update({
            where: { id: item.id },
            data: { status: 'failed', errorMessage: 'Empty or unreachable site' },
          });
          await this.log('warn', `Skipped ${item.domain} (unreachable or empty content)`);
          continue;
        }

        const payload = await this.extractor.extractLead(
          siteData,
          item.sourceKeyword,
          this.aiProvider
        );

        const junkTitleRegex = /\b(404|not found|page not found|human verification|access denied|just a moment|cloudflare|attention required|verify you are human|captcha|forbidden|error 403|error 500|error 502|error 503|service unavailable|domain for sale|coming soon|under construction|account suspended|suspended domain)\b/i;
        if (junkTitleRegex.test(String(payload.websiteName || '').trim())) {
          await this.log('warn', `Skipped junk/error page: ${payload.domain} ("${payload.websiteName}")`);
          await (prisma as any).crawlUrlQueue.update({
            where: { id: item.id },
            data: { status: 'done' },
          });
          continue;
        }

        // Strict relevance check: ensure crawled site actually relates to the seed keyword
        const relevanceStopwords = new Set([
          'the', 'and', 'for', 'with', 'from', 'that', 'this', 'best', 'top',
          'company', 'companies', 'agency', 'agencies', 'firm', 'firms',
          'service', 'services', 'solution', 'solutions', 'provider', 'providers',
          'consultant', 'consultants', 'india', 'usa', 'uk', 'online', 'near', 'me',
          'panels', 'panel', 'platform', 'software', 'system', 'systems', 'app',
        ]);
        const seedTokens = this.seedKeyword
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((t) => t.length >= 3 && !relevanceStopwords.has(t));

        if (seedTokens.length > 0) {
          const haystack = [
            payload.domain,
            payload.websiteName,
            payload.businessSummary,
            (siteData.combinedText || '').slice(0, 4000),
          ]
            .join(' ')
            .toLowerCase();

          const hasMatch = seedTokens.some((token) => haystack.includes(token));
          if (!hasMatch) {
            await this.log(
              'warn',
              `Skipped off-topic site: ${payload.domain} (no match for "${this.seedKeyword}")`
            );
            await (prisma as any).crawlUrlQueue.update({
              where: { id: item.id },
              data: { status: 'done' },
            });
            continue;
          }
        }

        while (this.savingLead) await sleep(40);
        this.savingLead = true;
        let savedLead: any = null;
        try {
          const currentCount = await (prisma as any).crawledLead.count({ where: { jobId } });
          if (currentCount < this.targetLimit && !this.stopRequested) {
            const country = inferCountry({
              locationAddress: payload.locationAddress,
              phones: payload.phones,
              domain: payload.domain,
              explicitCountry: payload.country,
            });
            if (
              this.targetCountry &&
              country.trim().toLowerCase() !== this.targetCountry.toLowerCase()
            ) {
              await this.log(
                'warn',
                `Skipped ${payload.domain} (country "${country || 'Unknown'}" ≠ "${this.targetCountry}")`
              );
              return;
            }
            savedLead = await (prisma as any).crawledLead.create({
              data: {
                jobId,
                domain: payload.domain,
                websiteName: payload.websiteName.slice(0, 200),
                websiteUrl: payload.websiteUrl,
                sourceKeyword: payload.sourceKeyword,
                emails: payload.emails,
                phones: payload.phones,
                whatsappNumbers: payload.whatsappNumbers,
                whatsappLinks: payload.whatsappLinks,
                instagram: payload.instagram,
                linkedin: payload.linkedin,
                facebook: payload.facebook,
                youtube: payload.youtube,
                twitterX: payload.twitterX,
                telegram: payload.telegram,
                businessSummary: payload.businessSummary,
                locationAddress: payload.locationAddress,
                country,
                pagesCrawled: payload.pagesCrawled,
                discoveredKeywords: payload.discoveredKeywords,
              },
            }).catch(() => null);
          }
        } finally {
          this.savingLead = false;
        }

        await (prisma as any).crawlUrlQueue.update({
          where: { id: item.id },
          data: { status: 'done' },
        });

        if (savedLead) {
          if (Array.isArray(payload.discoveredKeywords) && payload.discoveredKeywords.length > 0) {
            await this.addKeywordsBulk(jobId, payload.discoveredKeywords, 'discovered');
          }

          const eCnt = payload.emails.length;
          const pCnt = payload.phones.length;
          const wCnt = Math.max(payload.whatsappNumbers.length, payload.whatsappLinks.length);
          await this.log(
            'success',
            `[${item.domain}] Found ${eCnt} email(s), ${pCnt} phone(s), ${wCnt} WhatsApp (${payload.pagesCrawled} pages).`
          );

          const [stats, keywords] = await Promise.all([
            this.getStats(jobId),
            (prisma as any).crawlKeyword.findMany({ where: { jobId }, orderBy: { id: 'asc' } }),
          ]);
          SocketService.broadcast('lead_crawler:lead', {
            lead: savedLead,
            stats,
            keywords,
          });
        }
      } catch (err: any) {
        await (prisma as any).crawlUrlQueue.update({
          where: { id: item.id },
          data: { status: 'failed', errorMessage: String(err?.message || err).slice(0, 500) },
        }).catch(() => {});
        await this.log('error', `Error crawling ${item.domain}: ${err?.message || err}`);
      } finally {
        this.activeWorkers = Math.max(0, this.activeWorkers - 1);
        await this.broadcastStatus();
      }
    }
  }

  async pause() {
    if (this.status === 'running') {
      this.isPaused = true;
      this.status = 'paused';
      if (this.currentJobId) {
        await (prisma as any).crawlJob.update({
          where: { id: this.currentJobId },
          data: { status: 'paused' },
        }).catch(() => {});
      }
      await this.log('warn', 'Crawler paused by user.');
      await this.broadcastStatus();
    }
    return { ok: true, status: this.status };
  }

  async resume() {
    if (this.status === 'paused') {
      this.isPaused = false;
      this.status = 'running';
      if (this.currentJobId) {
        await (prisma as any).crawlJob.update({
          where: { id: this.currentJobId },
          data: { status: 'running' },
        }).catch(() => {});
      }
      await this.log('system', 'Crawler resumed.');
      await this.broadcastStatus();
    }
    return { ok: true, status: this.status };
  }

  async stop() {
    this.stopRequested = true;
    this.isPaused = false;
    await this.crawler.close();
    if (this.status === 'running' || this.status === 'paused') {
      this.status = 'stopped';
      if (this.currentJobId) {
        await (prisma as any).crawlJob.update({
          where: { id: this.currentJobId },
          data: { status: 'stopped' },
        }).catch(() => {});
      }
    }
    this.activeWorkers = 0;
    await this.broadcastStatus();
    return { ok: true, status: this.status };
  }

  async addManualKeywords(rawInput: string | string[], userId?: number) {
    const pieces = Array.isArray(rawInput)
      ? rawInput
      : String(rawInput || '').split(/[\r\n,]+/);

    const cleanedList = Array.from(
      new Set(
        pieces
          .map((p) => String(p || '').trim().replace(/\s+/g, ' ').toLowerCase())
          .filter((p) => p.length >= 2 && p.length <= 120)
      )
    );

    if (cleanedList.length === 0) {
      return { ok: false, error: 'Please enter at least one valid keyword (min 2 characters).' };
    }

    let jobId = await this.getLatestJobId();
    if (!jobId) {
      const job = await (prisma as any).crawlJob.create({
        data: {
          seedKeyword: cleanedList[0],
          targetLimit: this.targetLimit || 50,
          aiProvider: this.aiProvider || 'auto',
          scraperMode: this.scraperMode || 'hybrid',
          concurrency: this.concurrency || 4,
          maxSubpages: 5,
          status: 'idle',
          createdByUserId: userId || null,
        },
      });
      jobId = job.id;
      this.currentJobId = jobId;
      this.seedKeyword = job.seedKeyword;
    }

    const added = await this.addKeywordsBulk(jobId!, cleanedList, 'manual');
    const skipped = cleanedList.length - added.length;

    if (added.length > 0) {
      await this.log(
        'info',
        `Added ${added.length} manual keyword(s): ${added.slice(0, 5).join(', ')}${added.length > 5 ? '...' : ''}`
      );
      await this.broadcastStatus();
    }

    const keywords = await (prisma as any).crawlKeyword.findMany({
      where: { jobId },
      orderBy: { id: 'asc' },
    });

    return { ok: true, jobId, added, skipped, keywords };
  }

  async deleteKeyword(keywordId: number) {
    const existing = await (prisma as any).crawlKeyword.findUnique({ where: { id: keywordId } });
    if (!existing) return { ok: false, error: 'Keyword not found' };
    await (prisma as any).crawlKeyword.delete({ where: { id: keywordId } });
    await this.log('warn', `Deleted keyword '${existing.keyword}' from pipeline.`);
    await this.broadcastStatus();
    return { ok: true, deleted: existing };
  }

  async reset() {
    await this.stop();
    await prisma.$transaction([
      (prisma as any).crawledLead.deleteMany({}),
      (prisma as any).crawlUrlQueue.deleteMany({}),
      (prisma as any).crawlKeyword.deleteMany({}),
      (prisma as any).crawlJob.deleteMany({}),
    ]).catch(() => {});
    this.currentJobId = null;
    this.knownDomains.clear();
    this.activityLog = [];
    this.seedKeyword = '';
    this.status = 'idle';
    await this.broadcastStatus();
    return { ok: true, status: this.status };
  }
}

export const leadCrawlerEngine = new LeadCrawlerEngine();
