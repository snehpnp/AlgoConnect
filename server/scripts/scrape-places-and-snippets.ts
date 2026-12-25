import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import {
  findWebsiteFromSearch,
  isSkippedHost,
  scrapeWebsiteContactInfo,
  searchContactInSnippetsWithSerper,
  searchPlacesWithSerper,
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

interface Stats {
  processed: number;
  updated: number;
  phonesFound: number;
  emailsFound: number;
  websitesFound: number;
  noData: number;
  errors: number;
}

async function processLead(
  id: number,
  adminUserId: number | null,
  usedHosts: Set<string>,
  isDryRun: boolean,
  stats: Stats
) {
  try {
    const lead = await prisma.lead.findUnique({ where: { id } });
    if (!lead) return;

    const missingEmail = !lead.email || !lead.email.trim();
    const missingPhone = !lead.phone || !lead.phone.trim();
    const missingWebsite = !lead.website || !lead.website.trim();

    if (!missingEmail && !missingPhone && !missingWebsite) return;

    const updateData: Record<string, any> = {};
    let phoneFound: string | null = null;
    let emailFound: string | null = null;
    let websiteFound: string | null = null;

    // 1. Option 1: Google Maps / Places via Serper (Phone + Website)
    if (missingPhone || missingWebsite) {
      const place = await searchPlacesWithSerper(lead.name, lead.city, lead.state);
      if (place) {
        if (place.phone && missingPhone) {
          phoneFound = place.phone;
          updateData.scrapedPhone = place.phone;
          updateData.phone = place.phone;
        }
        if (place.website && missingWebsite && !isSkippedHost(place.website)) {
          const host = normalizeHost(place.website);
          if (host && !usedHosts.has(host)) {
            const siteRes = await scrapeWebsiteContactInfo(place.website, {
              name: lead.name,
              registrationNo: lead.registrationNo,
            });
            if (siteRes.verified) {
              usedHosts.add(host);
              websiteFound = place.website;
              updateData.website = place.website;
              updateData.hasOwnWebsite = true;
              if (siteRes.emailFound && missingEmail) {
                emailFound = siteRes.emailFound;
                updateData.scrapedEmail = siteRes.emailFound;
                updateData.email = siteRes.emailFound;
              }
              if (siteRes.phoneFound && !phoneFound && missingPhone) {
                phoneFound = siteRes.phoneFound;
                updateData.scrapedPhone = siteRes.phoneFound;
                updateData.phone = siteRes.phoneFound;
              }
            }
          }
        }
      }
    }

    // 2. Fallback: Google Web Search for official website (if still missing website)
    if (missingWebsite && !websiteFound) {
      const webSite = await findWebsiteFromSearch(lead.name, lead.registrationNo);
      if (webSite && !isSkippedHost(webSite)) {
        const host = normalizeHost(webSite);
        if (host && !usedHosts.has(host)) {
          const siteRes = await scrapeWebsiteContactInfo(webSite, {
            name: lead.name,
            registrationNo: lead.registrationNo,
          });
          if (siteRes.verified) {
            usedHosts.add(host);
            websiteFound = webSite;
            updateData.website = webSite;
            updateData.hasOwnWebsite = true;
            if (siteRes.emailFound && missingEmail && !emailFound) {
              emailFound = siteRes.emailFound;
              updateData.scrapedEmail = siteRes.emailFound;
              updateData.email = siteRes.emailFound;
            }
            if (siteRes.phoneFound && missingPhone && !phoneFound) {
              phoneFound = siteRes.phoneFound;
              updateData.scrapedPhone = siteRes.phoneFound;
              updateData.phone = siteRes.phoneFound;
            }
          }
        }
      }
    }

    // 3. Google Search Snippets via Serper (Email + Phone)
    if ((missingEmail && !emailFound) || (missingPhone && !phoneFound)) {
      const snippetRes = await searchContactInSnippetsWithSerper(lead.name, lead.registrationNo);
      if (snippetRes.emailFound && missingEmail && !emailFound) {
        emailFound = snippetRes.emailFound;
        updateData.scrapedEmail = snippetRes.emailFound;
        updateData.email = snippetRes.emailFound;
      }
      if (snippetRes.phoneFound && missingPhone && !phoneFound) {
        phoneFound = snippetRes.phoneFound;
        updateData.scrapedPhone = snippetRes.phoneFound;
        updateData.phone = snippetRes.phoneFound;
      }
    }

    if (Object.keys(updateData).length === 0) {
      stats.noData++;
      console.log(`⚠️ [Lead #${id}] ${lead.name} -> No verified data found`);
      return;
    }

    updateData.isEnriched = true;
    if (websiteFound) stats.websitesFound++;
    if (emailFound) stats.emailsFound++;
    if (phoneFound) stats.phonesFound++;
    stats.updated++;

    const parts = [
      websiteFound ? `Website: ${websiteFound}` : '',
      emailFound ? `Email: ${emailFound}` : '',
      phoneFound ? `Phone: ${phoneFound}` : '',
    ].filter(Boolean);

    if (!isDryRun) {
      await prisma.lead.update({ where: { id }, data: updateData });
      if (adminUserId) {
        await prisma.activityLog.create({
          data: {
            userId: adminUserId,
            action: 'SCRAPED_CONTACT_INFO',
            details: `Places/Snippet scrape Lead #${lead.id}. ${parts.join(' | ')}`,
          },
        });
      }
    }

    console.log(`${isDryRun ? '🔍' : '✅'} [Lead #${id}] ${lead.name} -> ${parts.join(' | ')}`);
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
  const cseKey = await getSystemSetting('GOOGLE_CSE_API_KEY');
  const serpApiKey = await getSystemSetting('SERPAPI_KEY');

  console.log('🔑 Configured search keys:', {
    HASDATA_API_KEY: Boolean(hasDataKey),
    SERPER_API_KEY: Boolean(serperKey),
    TAVILY_API_KEYS: Boolean(tavilyKeys),
    GOOGLE_CSE_API_KEY: Boolean(cseKey),
    SERPAPI_KEY: Boolean(serpApiKey),
  });

  if (serperKey) {
    try {
      const r = await fetch('https://google.serper.dev/search', {
        method: 'POST',
        headers: { 'X-API-KEY': serperKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: 'test', num: 1 }),
      });
      if (!r.ok) {
        const msg = await r.text();
        console.error(`❌ SERPER_API_KEY check failed (${r.status}): ${msg}`);
      } else {
        console.log('✅ SERPER_API_KEY is active.');
      }
    } catch (e: any) {
      console.error('❌ SERPER_API_KEY network error:', e?.message || e);
    }
  } else if (!tavilyKeys && !cseKey && !serpApiKey) {
    console.error('❌ No active search API key found in DB SystemSetting or .env! Add SERPER_API_KEY.');
  }
}

async function main() {
  await preflightCheck();
  const isDryRun = process.argv.includes('--dry-run');
  const limitArg = process.argv.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? parseArg('limit', 0) : undefined;
  const concurrency = parseArg('concurrency', 5);

  const leads = await prisma.lead.findMany({
    where: {
      OR: [
        { email: null },
        { email: '' },
        { phone: null },
        { phone: '' },
        { website: null },
        { website: '' },
      ],
    },
    orderBy: { id: 'asc' },
    ...(limit ? { take: limit } : {}),
    select: { id: true },
  });

  const leadIds = leads.map((l) => l.id);
  console.log(`Found ${leadIds.length} lead(s) missing email or phone.`);
  if (leadIds.length === 0) return;

  const existingWebsites = await prisma.lead.findMany({
    where: { website: { not: null }, NOT: { website: '' } },
    select: { website: true },
  });
  const usedHosts = new Set<string>(
    existingWebsites.map((l) => normalizeHost(l.website || '')).filter(Boolean)
  );

  const adminUser = await prisma.user.findFirst({
    orderBy: { id: 'asc' },
    select: { id: true },
  });

  const stats: Stats = {
    processed: 0,
    updated: 0,
    phonesFound: 0,
    emailsFound: 0,
    websitesFound: 0,
    noData: 0,
    errors: 0,
  };

  const queue = [...leadIds];
  async function worker(workerId: number) {
    while (queue.length > 0) {
      const id = queue.shift();
      if (id === undefined) break;
      await processLead(id, adminUser?.id ?? null, usedHosts, isDryRun, stats);
      if (stats.processed % 25 === 0) {
        console.log(
          `📊 [Worker ${workerId}] Progress: ${stats.processed}/${leadIds.length} | Updated: ${stats.updated} | Phones: ${stats.phonesFound} | Emails: ${stats.emailsFound} | Websites: ${stats.websitesFound}`
        );
      }
    }
  }

  console.log(
    `${isDryRun ? '🔍 DRY-RUN ' : ''}Starting Places + Snippet scraping with ${concurrency} workers...`
  );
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
