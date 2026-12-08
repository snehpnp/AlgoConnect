import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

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
      ? `🔍 DRY-RUN: Finding websites shared by >= ${minCount} leads...`
      : `🧹 Clearing websites shared by >= ${minCount} leads...`
  );

  const leadsWithWebsite = await prisma.lead.findMany({
    where: {
      website: { not: null },
      NOT: { website: '' },
    },
    select: {
      id: true,
      name: true,
      website: true,
      email: true,
      phone: true,
      scrapedEmail: true,
      scrapedPhone: true,
    },
  });

  const byHost = new Map<string, typeof leadsWithWebsite>();
  for (const lead of leadsWithWebsite) {
    const host = normalizeHost(lead.website || '');
    if (!host) continue;
    const list = byHost.get(host) || [];
    list.push(lead);
    byHost.set(host, list);
  }

  const duplicateHosts = [...byHost.entries()]
    .filter(([, list]) => list.length >= minCount)
    .sort((a, b) => b[1].length - a[1].length);

  console.log(`Found ${duplicateHosts.length} duplicate website host(s) across ${duplicateHosts.reduce((s, [, l]) => s + l.length, 0)} lead(s).`);

  for (const [host, list] of duplicateHosts.slice(0, 30)) {
    console.log(`  - ${host}: ${list.length} leads`);
  }

  if (isDryRun) {
    console.log('\n🔍 Dry-run complete. Re-run without --dry-run to clear these duplicate websites.');
    return;
  }

  let updatedCount = 0;
  for (const [, list] of duplicateHosts) {
    for (const lead of list) {
      const updateData: Record<string, any> = {
        website: null,
        hasOwnWebsite: false,
        scrapedEmail: null,
        scrapedPhone: null,
        isEnriched: false,
      };

      // Clear email/phone only if they were copied from the scraped duplicate website
      if (lead.scrapedEmail && lead.email === lead.scrapedEmail) {
        updateData.email = null;
      }
      if (lead.scrapedPhone && lead.phone === lead.scrapedPhone) {
        updateData.phone = null;
      }

      await prisma.lead.update({
        where: { id: lead.id },
        data: updateData,
      });
      updatedCount++;
    }
  }

  console.log(`\n✅ Done! Cleared duplicate websites on ${updatedCount} lead(s).`);
}

main()
  .catch((e) => {
    console.error('❌ Error clearing duplicate websites:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
