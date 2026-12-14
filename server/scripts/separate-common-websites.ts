import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { isSkippedHost } from '../src/services/leadScrape.service';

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

function parseMinCount(): number {
  const arg = process.argv.find((a) => a.startsWith('--min-count='));
  if (!arg) return 2;
  const n = Number(arg.slice('--min-count='.length));
  return Number.isFinite(n) && n >= 2 ? n : 2;
}

async function main() {
  const isDryRun = process.argv.includes('--dry-run');
  const minCount = parseMinCount();

  console.log(
    isDryRun
      ? `🔍 DRY-RUN: Separating Common (>= ${minCount} leads or aggregator) vs Unique websites...`
      : `🏷️ Separating Common (>= ${minCount} leads or aggregator) vs Unique websites...`
  );

  const leads = await prisma.lead.findMany({
    where: {
      website: { not: null },
      NOT: { website: '' },
    },
    select: {
      id: true,
      website: true,
      hasOwnWebsite: true,
      enrichmentNotes: true,
    },
  });

  const byHost = new Map<string, typeof leads>();
  for (const lead of leads) {
    const host = normalizeHost(lead.website || '');
    if (!host) continue;
    const list = byHost.get(host) || [];
    list.push(lead);
    byHost.set(host, list);
  }

  const commonIds: number[] = [];
  const uniqueIds: number[] = [];

  for (const [host, list] of byHost.entries()) {
    const isCommon = list.length >= minCount || isSkippedHost(`https://${host}`);
    for (const lead of list) {
      if (isCommon) {
        if (lead.hasOwnWebsite !== false || lead.enrichmentNotes !== 'Common Website') {
          commonIds.push(lead.id);
        }
      } else {
        if (lead.hasOwnWebsite !== true || lead.enrichmentNotes === 'Common Website') {
          uniqueIds.push(lead.id);
        }
      }
    }
  }

  console.log(`Total leads with website: ${leads.length}`);
  console.log(`  - To mark as Common Website: ${commonIds.length}`);
  console.log(`  - To mark as Unique Own Website: ${uniqueIds.length}`);

  if (isDryRun) {
    console.log('\n🔍 Dry-run complete. Re-run without --dry-run to apply.');
    return;
  }

  if (commonIds.length > 0) {
    await prisma.lead.updateMany({
      where: { id: { in: commonIds } },
      data: { hasOwnWebsite: false, enrichmentNotes: 'Common Website' },
    });
  }

  if (uniqueIds.length > 0) {
    await prisma.lead.updateMany({
      where: { id: { in: uniqueIds } },
      data: { hasOwnWebsite: true, enrichmentNotes: null },
    });
  }

  console.log(`\n✅ Done! Marked ${commonIds.length} Common Website(s) and ${uniqueIds.length} Unique Own Website(s).`);
}

main()
  .catch((e) => {
    console.error('❌ Error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
