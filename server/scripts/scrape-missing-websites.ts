import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import {
  findCandidateWebsitesFromSearch,
  hasActiveSearchProvider,
  scrapeWebsiteContactInfo,
} from '../src/services/leadScrape.service';
import { getSystemSetting } from '../src/controllers/settings.controller';

const prisma = new PrismaClient();

function normalizeHost(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return '';
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withProto).hostname.replace(/^www\./, '');
  } catch {
    return trimmed.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0];
  }
}

function parseArg(name: string, defaultValue: number): number {
  const prefix = `--${name}=`;
  const arg = process.argv.find((a) => a.startsWith(prefix));
  if (!arg) return defaultValue;
  const parsed = Number(arg.slice(prefix.length));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultValue;
}

async function getLeadsWithoutWebsite(limit?: number) {
  const leads = await prisma.lead.findMany({
    where: {
      AND: [
        { OR: [{ website: null }, { website: '' }] },
        { isEnriched: false },
      ],
    },
    orderBy: { id: 'asc' },
    ...(limit ? { take: limit } : {}),
    select: { id: true },
  });
  return leads.map((l) => l.id);
}

interface Stats {
  processed: number;
  websitesFound: number;
  emailsFound: number;
  phonesFound: number;
  noWebsite: number;
  errors: number;
  skippedDuplicateWebsite: number;
}

async function markAsNoWebsite(id: number) {
  await prisma.lead.update({
    where: { id },
    data: {
      hasOwnWebsite: false,
      isEnriched: true,
      enrichmentNotes: 'No website found',
    },
  });
}

async function scrapeMissingWebsiteLead(
  id: number,
  adminUserId: number | null,
  usedHosts: Set<string>,
  stats: Stats
) {
  try {
    if (!(await hasActiveSearchProvider())) {
      return;
    }

    const lead = await prisma.lead.findUnique({ where: { id } });
    if (!lead) return;

    if (lead.website && lead.website.trim()) {
      return;
    }

    const candidates = await findCandidateWebsitesFromSearch(lead.name, lead.registrationNo || '');
    if (candidates.length === 0) {
      if (await hasActiveSearchProvider()) {
        await markAsNoWebsite(id);
        stats.noWebsite++;
        console.log(`⚠️ [Lead #${id}] ${lead.name} -> Marked as no website`);
      }
      return;
    }

    let website: string | null = null;
    let host = '';
    let emailFound: string | null = null;
    let phoneFound: string | null = null;
    let isCommonWebsite = false;
    let fallbackCandidate: string | null = null;

    for (const candidate of candidates) {
      const candidateHost = normalizeHost(candidate);
      if (!candidateHost) continue;

      if (!fallbackCandidate) fallbackCandidate = candidate;

      if (usedHosts.has(candidateHost)) {
        stats.skippedDuplicateWebsite++;
        continue;
      }

      const siteRes = await scrapeWebsiteContactInfo(candidate, {
        name: lead.name,
        registrationNo: lead.registrationNo,
      });

      if (siteRes.verified) {
        website = candidate;
        host = candidateHost;
        emailFound = siteRes.emailFound;
        phoneFound = siteRes.phoneFound;
        break;
      }
    }

    // If no unique own website verified, scrape fallback candidate and tag it as Common Website
    if (!website && fallbackCandidate) {
      const siteRes = await scrapeWebsiteContactInfo(fallbackCandidate);
      website = fallbackCandidate;
      host = normalizeHost(fallbackCandidate);
      emailFound = siteRes.emailFound;
      phoneFound = siteRes.phoneFound;
      isCommonWebsite = true;
    }

    if (!website || !host) {
      if (await hasActiveSearchProvider()) {
        await markAsNoWebsite(id);
        stats.noWebsite++;
        console.log(`⚠️ [Lead #${id}] ${lead.name} -> Marked as no website`);
      }
      return;
    }
    usedHosts.add(host);

    const updateData: Record<string, any> = {
      website,
      hasOwnWebsite: !isCommonWebsite,
      isEnriched: true,
      enrichmentNotes: isCommonWebsite ? 'Common Website' : null,
    };
    stats.websitesFound++;

    if (emailFound) {
      updateData.scrapedEmail = emailFound;
      if (!lead.email) updateData.email = emailFound;
      stats.emailsFound++;
    }
    if (phoneFound) {
      updateData.scrapedPhone = phoneFound;
      if (!lead.phone) updateData.phone = phoneFound;
      stats.phonesFound++;
    }

    await prisma.lead.update({ where: { id }, data: updateData });

    const parts = [
      `Website: ${website}`,
      emailFound ? `Email: ${emailFound}` : '',
      phoneFound ? `Phone: ${phoneFound}` : '',
    ].filter(Boolean);

    if (adminUserId) {
      await prisma.activityLog.create({
        data: {
          userId: adminUserId,
          action: 'SCRAPED_CONTACT_INFO',
          details: `Scraped missing-website Lead #${lead.id}. ${parts.join(' | ')}`,
        },
      });
    }

    console.log(`✅ [Lead #${id}] ${lead.name} -> ${parts.join(' | ')}`);
  } catch (error: any) {
    stats.errors++;
    console.error(`❌ [Lead #${id}] Error:`, error?.message || error);
  } finally {
    stats.processed++;
  }
}

async function preflightCheck() {
  const hasDataKey = await getSystemSetting('HASDATA_API_KEY');
  const serperKey = await getSystemSetting('SERPER_API_KEY');
  const tavilyKeys = await getSystemSetting('TAVILY_API_KEYS');
  console.log('🔑 Search keys:', {
    HASDATA_API_KEY: Boolean(hasDataKey),
    SERPER_API_KEY: Boolean(serperKey),
    TAVILY_API_KEYS: Boolean(tavilyKeys),
  });
}

async function main() {
  await preflightCheck();
  const limitArg = process.argv.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? parseArg('limit', 0) : undefined;
  const concurrency = parseArg('concurrency', 3);

  console.log('Fetching leads with missing website...');
  const leadIds = await getLeadsWithoutWebsite(limit);
  console.log(`Found ${leadIds.length} leads without website.`);

  if (leadIds.length === 0) {
    return;
  }

  const adminUser = await prisma.user.findFirst({
    orderBy: { id: 'asc' },
    select: { id: true },
  });

  const existingWebsites = await prisma.lead.findMany({
    where: { website: { not: null }, NOT: { website: '' } },
    select: { website: true },
  });
  const usedHosts = new Set<string>(
    existingWebsites.map((l) => normalizeHost(l.website || '')).filter(Boolean)
  );
  console.log(`Loaded ${usedHosts.size} existing website host(s) for duplicate prevention.`);

  const stats: Stats = {
    processed: 0,
    websitesFound: 0,
    emailsFound: 0,
    phonesFound: 0,
    noWebsite: 0,
    errors: 0,
    skippedDuplicateWebsite: 0,
  };

  const queue = [...leadIds];
  async function worker(workerId: number) {
    while (queue.length > 0) {
      const id = queue.shift();
      if (id === undefined) break;
      await scrapeMissingWebsiteLead(id, adminUser?.id ?? null, usedHosts, stats);
      if (stats.processed % 25 === 0) {
        console.log(
          `📊 [Worker ${workerId}] Progress: ${stats.processed}/${leadIds.length} | Websites: ${stats.websitesFound} | Emails: ${stats.emailsFound} | Phones: ${stats.phonesFound}`
        );
      }
    }
  }

  console.log(`Starting missing-website scraping with ${concurrency} concurrent workers...`);
  await Promise.all(Array.from({ length: concurrency }, (_, i) => worker(i + 1)));

  console.log('\n🎉 Done!', stats);
}

main()
  .catch((e) => {
    console.error('❌ Fatal error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
