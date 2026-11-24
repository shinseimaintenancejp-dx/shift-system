import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { DEFAULT_OVERTIME_RULES } from '../src/lib/overtime-engine';
import { syncJapaneseHolidaysToDb } from '../src/lib/japanese-holidays';

const prisma = new PrismaClient();

async function main() {
  await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL;');

  await prisma.systemConfig.upsert({
    where: { key: 'overtime_rules' },
    update: {},
    create: {
      key: 'overtime_rules',
      valueJson: JSON.stringify(DEFAULT_OVERTIME_RULES),
    },
  });

  const adminHash = await bcrypt.hash('admin123', 10);
  await prisma.user.upsert({
    where: { loginId: 'admin' },
    update: {
      role: 'SUPER_ADMIN',
      canEditSchedule: true,
      isActive: true,
    },
    create: {
      loginId: 'admin',
      passwordHash: adminHash,
      name: 'システム最高管理者',
      role: 'SUPER_ADMIN',
      canEditSchedule: true,
      mustChangePassword: false,
      isActive: true,
    },
  });

  await syncJapaneseHolidaysToDb(false);
  console.log('Production base seed completed successfully.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
