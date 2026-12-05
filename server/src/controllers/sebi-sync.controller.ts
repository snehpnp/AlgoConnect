import { Request, Response } from 'express';
import axios from 'axios';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const SEBI_URLS: Record<string, { url: string; type: string }> = {
  RA: {
    url: 'https://www.sebi.gov.in/sebiweb/other/OtherAction.do?doRecognisedFpi=yes&intmId=14',
    type: 'Research Analyst (RA)',
  },
  IA: {
    url: 'https://www.sebi.gov.in/sebiweb/other/OtherAction.do?doRecognisedFpi=yes&intmId=13',
    type: 'Investment Adviser (IA)',
  },
  BROKER: {
    url: 'https://www.sebi.gov.in/sebiweb/other/OtherAction.do?doRecognisedFpi=yes&intmId=34',
    type: 'Stock Broker',
  },
};

interface ParsedSebiLead {
  name: string;
  registrationNo: string;
  email: string;
  phone: string;
  city: string;
  state: string;
  type: string;
  source: string;
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
}

function parseSebiHtml(html: string, leadType: string): ParsedSebiLead[] {
  const results: ParsedSebiLead[] = [];
  const rowMatches = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];

  for (const tr of rowMatches) {
    const cellMatches = tr.match(/<td[\s\S]*?<\/td>/gi);
    if (!cellMatches || cellMatches.length < 2) continue;

    const textParts = cellMatches.map((td) => stripTags(td));
    const joined = textParts.join(' ');
    const regMatch = joined.match(/\b(IN[A-Z]\d{9}|INZ\d{9}|INP\d{9}|INH\d{9}|INA\d{9})\b/i);
    const emailMatch = joined.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    const phoneMatch = joined.match(/(?:\+91[\s-]?)?[6-9]\d{9}|\b0\d{2,4}[\s-]?\d{6,8}\b/);

    const name = textParts[0] || textParts[1] || '';
    if (name && name.length > 2 && !name.toLowerCase().includes('no records')) {
      results.push({
        name: name.slice(0, 200),
        registrationNo: regMatch ? regMatch[0].toUpperCase() : '',
        email: emailMatch ? emailMatch[0].toLowerCase() : '',
        phone: phoneMatch ? phoneMatch[0].replace(/\s+/g, '') : '',
        city: '',
        state: '',
        type: leadType,
        source: 'SEBI Portal',
      });
    }
  }

  return results;
}

export const checkSebiNewLeads = async (req: Request, res: Response) => {
  try {
    const category = String(req.body?.category || 'RA').toUpperCase();
    const target = SEBI_URLS[category];
    if (!target) {
      return res.status(400).json({ status: 'error', message: 'Invalid category. Use RA, IA, or BROKER.' });
    }

    const response = await axios.get(target.url, {
      timeout: 20000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
      },
    });

    const parsed = parseSebiHtml(response.data, target.type);

    const existingLeads = await prisma.lead.findMany({
      select: { registrationNo: true, email: true, name: true },
    });

    const existingRegs = new Set(existingLeads.map((l) => (l.registrationNo || '').trim().toUpperCase()).filter(Boolean));
    const existingEmails = new Set(existingLeads.map((l) => (l.email || '').trim().toLowerCase()).filter(Boolean));
    const existingNames = new Set(existingLeads.map((l) => (l.name || '').trim().toLowerCase()).filter(Boolean));

    const newLeads = parsed.filter((item) => {
      if (item.registrationNo && existingRegs.has(item.registrationNo)) return false;
      if (item.email && existingEmails.has(item.email)) return false;
      if (existingNames.has(item.name.toLowerCase())) return false;
      return true;
    });

    return res.status(200).json({
      status: 'success',
      data: {
        category,
        totalFetched: parsed.length,
        existingCount: parsed.length - newLeads.length,
        newCount: newLeads.length,
        newLeads,
      },
    });
  } catch (error: any) {
    console.error('[SEBI Check] Error:', error?.message || error);
    return res.status(500).json({
      status: 'error',
      message: 'Failed to fetch data from SEBI portal. SEBI may be blocking automated requests or timed out.',
    });
  }
};

export const importSebiLeads = async (req: Request, res: Response) => {
  try {
    const leads = Array.isArray(req.body?.leads) ? req.body.leads : [];
    if (leads.length === 0) {
      return res.status(400).json({ status: 'error', message: 'No leads provided to import.' });
    }

    const data = leads.map((l: any) => ({
      name: String(l.name || '').trim(),
      registrationNo: l.registrationNo ? String(l.registrationNo).trim() : null,
      email: l.email ? String(l.email).trim().toLowerCase() : null,
      phone: l.phone ? String(l.phone).trim() : null,
      city: l.city ? String(l.city).trim() : null,
      state: l.state ? String(l.state).trim() : null,
      type: l.type ? String(l.type).trim() : 'Research Analyst (RA)',
      source: 'SEBI Portal',
      salesStage: 'New',
      status: 'Active',
    }));

    const result = await prisma.lead.createMany({
      data,
      skipDuplicates: true,
    });

    return res.status(200).json({
      status: 'success',
      data: { importedCount: result.count },
      message: `Successfully imported ${result.count} new leads.`,
    });
  } catch (error: any) {
    console.error('[SEBI Import] Error:', error?.message || error);
    return res.status(500).json({ status: 'error', message: 'Failed to import SEBI leads.' });
  }
};
