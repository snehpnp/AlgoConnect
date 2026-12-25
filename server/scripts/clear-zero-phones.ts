import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/**
 * Returns true if the given phone string consists solely of zeros
 * (ignoring common formatting characters like spaces, dashes, parentheses, and '+'),
 * and has at least 6 zeros (e.g. "000000", "0000000000", "000-000-0000").
 */
function isZeroPhone(value: string | null | undefined): boolean {
  if (!value) return false;
  const digitsOnly = value.replace(/[\s\-()+.]/g, '');
  return digitsOnly.length >= 6 && /^0+$/.test(digitsOnly);
}

async function main() {
  const isDryRun = process.argv.includes('--dry-run');
  console.log(isDryRun ? '🔍 Running in DRY-RUN mode (no changes will be saved)...' : '🧹 Clearing all-zero phone numbers from Lead records...');

  const leads = await prisma.lead.findMany({
    where: {
      OR: [
        { phone: { contains: '000000' } },
        { phone2: { contains: '000000' } },
        { scrapedPhone: { contains: '000000' } },
      ],
    },
    select: {
      id: true,
      name: true,
      phone: true,
      phone2: true,
      scrapedPhone: true,
    },
  });

  console.log(`Found ${leads.length} lead(s) containing "000000" in phone fields.`);

  let updatedLeads = 0;
  let clearedFields = 0;

  for (const lead of leads) {
    const updates: { phone?: null; phone2?: null; scrapedPhone?: null } = {};

    if (isZeroPhone(lead.phone)) {
      updates.phone = null;
      clearedFields++;
    }
    if (isZeroPhone(lead.phone2)) {
      updates.phone2 = null;
      clearedFields++;
    }
    if (isZeroPhone(lead.scrapedPhone)) {
      updates.scrapedPhone = null;
      clearedFields++;
    }

    if (Object.keys(updates).length > 0) {
      updatedLeads++;
      console.log(
        `Lead #${lead.id} (${lead.name}): clearing ${Object.keys(updates).join(', ')} | before: phone=${JSON.stringify(lead.phone)}, phone2=${JSON.stringify(lead.phone2)}, scrapedPhone=${JSON.stringify(lead.scrapedPhone)}`
      );

      if (!isDryRun) {
        await prisma.lead.update({
          where: { id: lead.id },
          data: updates,
        });
      }
    } else {
      console.log(
        `Skipping Lead #${lead.id} (${lead.name}): not an all-zero number | phone=${JSON.stringify(lead.phone)}, phone2=${JSON.stringify(lead.phone2)}, scrapedPhone=${JSON.stringify(lead.scrapedPhone)}`
      );
    }
  }

  console.log(
    isDryRun
      ? `\n🔍 Dry-run complete: would update ${updatedLeads} lead(s) (${clearedFields} field(s)).`
      : `\n✅ Done! Updated ${updatedLeads} lead(s) and cleared ${clearedFields} phone field(s).`
  );
}

main()
  .catch((e) => {
    console.error('❌ Error clearing zero phone numbers:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
