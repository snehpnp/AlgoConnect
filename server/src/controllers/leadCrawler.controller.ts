import { Request, Response } from 'express';
import ExcelJS from 'exceljs';
import prisma from '../models/prismaClient';
import { asyncHandler } from '../utils/asyncHandler';
import { leadCrawlerEngine } from '../services/leadCrawlerEngine.service';
import { inferCountry } from '../services/leadCrawlerUtils';

const EXPORT_HEADERS = [
  'S.No',
  'Website Name',
  'Website URL',
  'Domain',
  'Source Keyword',
  'Emails',
  'Phone Numbers',
  'WhatsApp Numbers',
  'WhatsApp Links',
  'Instagram',
  'LinkedIn',
  'Facebook',
  'YouTube',
  'X (Twitter)',
  'Telegram',
  'Location / Address',
  'Country',
  'Business Summary',
  'Pages Crawled',
  'Discovered Keywords',
  'Imported',
  'Scraped At',
];

const joinList = (val: any): string =>
  Array.isArray(val) && val.length > 0 ? val.join('; ') : '-';

const formatScrapedAt = (val: any): string => {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '-';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const hh = get('hour') === '00' ? '12' : get('hour');
  return `${get('day')}-${get('month')}-${get('year')} ${hh}:${get('minute')}:${get('second')} ${get('dayPeriod').toUpperCase()}`.trim();
};

const csvEscape = (value: any): string => {
  const s = String(value ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
};

const getExportLeads = async () => {
  const snapshot = await leadCrawlerEngine.getSnapshot();
  const leads = snapshot.leads || [];
  const slug = (snapshot.seedKeyword || 'leads').replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 30) || 'leads';
  return { leads, slug };
};

// GET /api/lead-crawler/state
export const getCrawlerState = asyncHandler(async (_req: Request, res: Response) => {
  const snapshot = await leadCrawlerEngine.getSnapshot();
  res.json({ success: true, data: snapshot });
});

// POST /api/lead-crawler/start
export const startCrawler = asyncHandler(async (req: Request, res: Response) => {
  const {
    seedKeyword,
    targetLimit,
    aiProvider,
    scraperMode,
    concurrency,
    maxSubpages,
    freshStart,
    groqApiKey,
    geminiApiKey,
    serperApiKey,
    ollamaModel,
    country,
  } = req.body || {};

  if (!seedKeyword || !String(seedKeyword).trim()) {
    return res.status(400).json({ success: false, message: 'Seed keyword is required.' });
  }

  const result = await leadCrawlerEngine.start({
    seedKeyword: String(seedKeyword),
    targetLimit: Number(targetLimit) || 50,
    aiProvider: aiProvider || 'auto',
    scraperMode: scraperMode || 'hybrid',
    concurrency: Number(concurrency) || 4,
    maxSubpages: maxSubpages !== undefined ? Number(maxSubpages) : 5,
    freshStart: freshStart !== false,
    groqApiKey: groqApiKey ? String(groqApiKey) : undefined,
    geminiApiKey: geminiApiKey ? String(geminiApiKey) : undefined,
    serperApiKey: serperApiKey ? String(serperApiKey) : undefined,
    ollamaModel: ollamaModel ? String(ollamaModel) : undefined,
    country: country ? String(country).trim() : undefined,
    userId: req.user?.id,
  });

  res.json({ success: true, data: result });
});

// POST /api/lead-crawler/pause
export const pauseCrawler = asyncHandler(async (_req: Request, res: Response) => {
  const result = await leadCrawlerEngine.pause();
  res.json({ success: true, data: result });
});

// POST /api/lead-crawler/resume
export const resumeCrawler = asyncHandler(async (_req: Request, res: Response) => {
  const result = await leadCrawlerEngine.resume();
  res.json({ success: true, data: result });
});

// POST /api/lead-crawler/stop
export const stopCrawler = asyncHandler(async (_req: Request, res: Response) => {
  const result = await leadCrawlerEngine.stop();
  res.json({ success: true, data: result });
});

// POST /api/lead-crawler/reset
export const resetCrawler = asyncHandler(async (_req: Request, res: Response) => {
  const result = await leadCrawlerEngine.reset();
  res.json({ success: true, data: result });
});

// POST /api/lead-crawler/keywords
export const addCrawlerKeywords = asyncHandler(async (req: Request, res: Response) => {
  const raw = req.body?.keywords ?? req.body?.keyword;
  if (!raw || (Array.isArray(raw) && raw.length === 0) || (typeof raw === 'string' && !raw.trim())) {
    return res.status(400).json({ success: false, message: 'Keyword is required.' });
  }
  const result = await leadCrawlerEngine.addManualKeywords(raw, req.user?.id);
  if (!result.ok) {
    return res.status(400).json({ success: false, message: result.error || 'Invalid keyword.' });
  }
  res.status(201).json({ success: true, data: result });
});

// DELETE /api/lead-crawler/keywords/:id
export const deleteCrawlerKeyword = asyncHandler(async (req: Request, res: Response) => {
  const keywordId = parseInt(String(req.params.id), 10);
  if (isNaN(keywordId)) {
    return res.status(400).json({ success: false, message: 'Invalid keyword id.' });
  }
  const result = await leadCrawlerEngine.deleteKeyword(keywordId);
  if (!result.ok) {
    return res.status(404).json({ success: false, message: result.error || 'Keyword not found.' });
  }
  res.json({ success: true, data: result.deleted });
});

// GET /api/lead-crawler/export/csv
export const exportCrawlerCsv = asyncHandler(async (_req: Request, res: Response) => {
  const { leads, slug } = await getExportLeads();
  const rows = [EXPORT_HEADERS.map(csvEscape).join(',')];

  for (let idx = 0; idx < leads.length; idx++) {
    const ld = leads[idx];
    const country = ld.country || inferCountry({
      locationAddress: ld.locationAddress,
      phones: Array.isArray(ld.phones) ? ld.phones : [],
      domain: ld.domain,
    });
    rows.push(
      [
        idx + 1,
        ld.websiteName,
        ld.websiteUrl,
        ld.domain,
        ld.sourceKeyword,
        joinList(ld.emails),
        joinList(ld.phones),
        joinList(ld.whatsappNumbers),
        joinList(ld.whatsappLinks),
        joinList(ld.instagram),
        joinList(ld.linkedin),
        joinList(ld.facebook),
        joinList(ld.youtube),
        joinList(ld.twitterX),
        joinList(ld.telegram),
        ld.locationAddress,
        country,
        ld.businessSummary,
        ld.pagesCrawled,
        joinList(ld.discoveredKeywords),
        ld.isImported ? 'Yes' : 'No',
        formatScrapedAt(ld.createdAt),
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="leads_${slug}.csv"`);
  res.send('\uFEFF' + rows.join('\r\n'));
});

// GET /api/lead-crawler/export/excel
export const exportCrawlerExcel = asyncHandler(async (_req: Request, res: Response) => {
  const { leads, slug } = await getExportLeads();
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Crawled Leads');

  sheet.columns = EXPORT_HEADERS.map((header) => ({
    header,
    width: header === 'Business Summary' ? 42 : header === 'Location / Address' ? 30 : 20,
  }));

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF2563EB' },
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left' };

  for (let idx = 0; idx < leads.length; idx++) {
    const ld = leads[idx];
    const country = ld.country || inferCountry({
      locationAddress: ld.locationAddress,
      phones: Array.isArray(ld.phones) ? ld.phones : [],
      domain: ld.domain,
    });
    sheet.addRow([
      idx + 1,
      ld.websiteName,
      ld.websiteUrl,
      ld.domain,
      ld.sourceKeyword,
      joinList(ld.emails),
      joinList(ld.phones),
      joinList(ld.whatsappNumbers),
      joinList(ld.whatsappLinks),
      joinList(ld.instagram),
      joinList(ld.linkedin),
      joinList(ld.facebook),
      joinList(ld.youtube),
      joinList(ld.twitterX),
      joinList(ld.telegram),
      ld.locationAddress,
      country,
      ld.businessSummary,
      ld.pagesCrawled,
      joinList(ld.discoveredKeywords),
      ld.isImported ? 'Yes' : 'No',
      formatScrapedAt(ld.createdAt),
    ]);
  }

  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  const buffer = await workbook.xlsx.writeBuffer();

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="leads_${slug}.xlsx"`);
  res.send(Buffer.from(buffer));
});

// POST /api/lead-crawler/import-to-leads
// Imports selected (or all unimported) CrawledLead records into AlgoConnect's main Lead table
export const importCrawledLeadsToCrm = asyncHandler(async (req: Request, res: Response) => {
  const { ids, sourceLabel, allJobs } = req.body || {};
  const snapshot = await leadCrawlerEngine.getSnapshot();

  const whereClause: any = {
    isImported: false,
  };
  if (Array.isArray(ids) && ids.length > 0) {
    whereClause.id = { in: ids.map((x: any) => Number(x)).filter((n: number) => !isNaN(n)) };
  } else if (!allJobs) {
    if (!snapshot.jobId) {
      return res.status(400).json({ success: false, message: 'No crawl job found.' });
    }
    whereClause.jobId = snapshot.jobId;
  }

  const toImport = await (prisma as any).crawledLead.findMany({ where: whereClause });
  if (toImport.length === 0) {
    return res.json({
      success: true,
      data: { imported: 0, skipped: 0, message: 'No new unimported leads found.' },
    });
  }

  let imported = 0;
  let skipped = 0;

  for (const item of toImport) {
    const emails: string[] = Array.isArray(item.emails) ? item.emails : [];
    const phones: string[] = Array.isArray(item.phones) ? item.phones : [];
    const waNumbers: string[] = Array.isArray(item.whatsappNumbers) ? item.whatsappNumbers : [];
    const linkedin: string[] = Array.isArray(item.linkedin) ? item.linkedin : [];
    const facebook: string[] = Array.isArray(item.facebook) ? item.facebook : [];
    const twitterX: string[] = Array.isArray(item.twitterX) ? item.twitterX : [];

    const primaryEmail = emails[0] || null;
    const secondaryEmail = emails[1] || null;
    const primaryPhone = waNumbers[0] || phones[0] || null;
    const secondaryPhone = phones.find((p) => p !== primaryPhone) || null;

    // Duplicate check against main Lead table (website domain / primary email / primary phone)
    const orConditions: any[] = [{ website: item.websiteUrl }];
    if (primaryEmail) orConditions.push({ email: primaryEmail });
    if (primaryPhone) orConditions.push({ phone: primaryPhone });

    const existingLead = await prisma.lead.findFirst({ where: { OR: orConditions } });
    if (existingLead) {
      await (prisma as any).crawledLead.update({
        where: { id: item.id },
        data: { isImported: true, importedLeadId: existingLead.id },
      });
      skipped++;
      continue;
    }

    const created = await prisma.lead.create({
      data: {
        name: item.websiteName || item.domain,
        email: primaryEmail,
        email2: secondaryEmail,
        phone: primaryPhone,
        phone2: secondaryPhone,
        scrapedEmail: primaryEmail,
        scrapedPhone: primaryPhone,
        source: sourceLabel || `Lead Crawler (${item.sourceKeyword || snapshot.seedKeyword})`,
        type: 'Crawler',
        status: 'IMPORTED',
        address: item.locationAddress || null,
        state: item.country || null,
        website: item.websiteUrl,
        linkedin: linkedin[0] || null,
        facebook: facebook[0] || null,
        twitter: twitterX[0] || null,
        servicesSummary: item.businessSummary || null,
        isEnriched: true,
        hasOwnWebsite: true,
        userId: req.user?.id || null,
      },
    });

    await (prisma as any).crawledLead.update({
      where: { id: item.id },
      data: { isImported: true, importedLeadId: created.id },
    });
    imported++;
  }

  res.json({
    success: true,
    data: {
      imported,
      skipped,
      message: `Imported ${imported} lead(s) to AlgoConnect CRM${skipped ? ` (${skipped} already existed)` : ''}.`,
    },
  });
});

// Helper to build where clause for history queries
const buildHistoryWhere = (query: Request['query']) => {
  const search = String(query.search || '').trim();
  const importedParam = String(query.imported || 'all').toLowerCase();
  const where: any = {};

  if (importedParam === 'true') where.isImported = true;
  else if (importedParam === 'false') where.isImported = false;

  if (search) {
    where.OR = [
      { websiteName: { contains: search, mode: 'insensitive' } },
      { domain: { contains: search, mode: 'insensitive' } },
      { websiteUrl: { contains: search, mode: 'insensitive' } },
      { sourceKeyword: { contains: search, mode: 'insensitive' } },
      { businessSummary: { contains: search, mode: 'insensitive' } },
      { locationAddress: { contains: search, mode: 'insensitive' } },
      { country: { contains: search, mode: 'insensitive' } },
    ];
  }

  return where;
};

// GET /api/lead-crawler/history
export const getHistoryCrawledLeads = asyncHandler(async (req: Request, res: Response) => {
  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '20'), 10) || 20));
  const skip = (page - 1) * limit;
  const where = buildHistoryWhere(req.query);

  const [total, leads] = await Promise.all([
    (prisma as any).crawledLead.count({ where }),
    (prisma as any).crawledLead.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
  ]);

  res.json({
    success: true,
    data: {
      leads,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    },
  });
});

// GET /api/lead-crawler/history/export/csv
export const exportHistoryCrawledCsv = asyncHandler(async (req: Request, res: Response) => {
  const where = buildHistoryWhere(req.query);
  const leads = await (prisma as any).crawledLead.findMany({
    where,
    orderBy: { createdAt: 'desc' },
  });

  const rows = [EXPORT_HEADERS.map(csvEscape).join(',')];

  for (let idx = 0; idx < leads.length; idx++) {
    const ld = leads[idx];
    const country = ld.country || inferCountry({
      locationAddress: ld.locationAddress,
      phones: Array.isArray(ld.phones) ? ld.phones : [],
      domain: ld.domain,
    });
    rows.push(
      [
        idx + 1,
        ld.websiteName,
        ld.websiteUrl,
        ld.domain,
        ld.sourceKeyword,
        joinList(ld.emails),
        joinList(ld.phones),
        joinList(ld.whatsappNumbers),
        joinList(ld.whatsappLinks),
        joinList(ld.instagram),
        joinList(ld.linkedin),
        joinList(ld.facebook),
        joinList(ld.youtube),
        joinList(ld.twitterX),
        joinList(ld.telegram),
        ld.locationAddress,
        country,
        ld.businessSummary,
        ld.pagesCrawled,
        joinList(ld.discoveredKeywords),
        ld.isImported ? 'Yes' : 'No',
        formatScrapedAt(ld.createdAt),
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="previous_crawled_leads.csv"');
  res.send('\uFEFF' + rows.join('\r\n'));
});

const CRAWLER_KEY_NAMES = ['GEMINI_API_KEY', 'GROQ_API_KEY', 'SERPER_API_KEY'] as const;

const maskKey = (val: string) => {
  if (!val) return '';
  if (val.length <= 8) return '••••••••';
  return `${val.slice(0, 4)}••••${val.slice(-4)}`;
};

// GET /api/lead-crawler/api-keys
export const getCrawlerApiKeys = asyncHandler(async (_req: Request, res: Response) => {
  const rows = await (prisma as any).systemSetting.findMany({
    where: { key: { in: CRAWLER_KEY_NAMES } },
  });
  const byKey = new Map<string, string>();
  for (const r of rows) {
    byKey.set(r.key, String(r.value || '').trim());
  }

  const gemini = byKey.get('GEMINI_API_KEY') || '';
  const groq = byKey.get('GROQ_API_KEY') || '';
  const serper = byKey.get('SERPER_API_KEY') || '';

  res.json({
    success: true,
    data: {
      geminiApiKey: { isSet: Boolean(gemini), masked: maskKey(gemini), value: gemini },
      groqApiKey: { isSet: Boolean(groq), masked: maskKey(groq), value: groq },
      serperApiKey: { isSet: Boolean(serper), masked: maskKey(serper), value: serper },
    },
  });
});

// PUT /api/lead-crawler/api-keys
export const updateCrawlerApiKeys = asyncHandler(async (req: Request, res: Response) => {
  const { geminiApiKey, groqApiKey, serperApiKey } = req.body || {};

  const updates: Array<{ key: string; value: string; description: string }> = [];
  if (geminiApiKey !== undefined) {
    updates.push({
      key: 'GEMINI_API_KEY',
      value: String(geminiApiKey).trim(),
      description: 'Google Gemini API key for Lead Crawler',
    });
  }
  if (groqApiKey !== undefined) {
    updates.push({
      key: 'GROQ_API_KEY',
      value: String(groqApiKey).trim(),
      description: 'Groq API key for Lead Crawler',
    });
  }
  if (serperApiKey !== undefined) {
    updates.push({
      key: 'SERPER_API_KEY',
      value: String(serperApiKey).trim(),
      description: 'Serper API key for Lead Crawler search',
    });
  }

  for (const u of updates) {
    await (prisma as any).systemSetting.upsert({
      where: { key: u.key },
      update: { value: u.value },
      create: { key: u.key, value: u.value },
    });
  }

  res.json({
    success: true,
    message: 'API keys saved to database.',
  });
});
