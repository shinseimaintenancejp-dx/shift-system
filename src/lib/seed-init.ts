import bcrypt from 'bcryptjs';
import { prisma, ensureWalMode } from './prisma';
import { DEFAULT_OVERTIME_RULES } from './overtime-engine';
import { EMPLOYEE_CODE_LENGTH, normalizeEmployeeCode } from './employee-code';
import { syncJapaneseHolidaysToDb } from './japanese-holidays';

let initPromise: Promise<void> | null = null;
let normalizeCodesPromise: Promise<void> | null = null;

/**
 * Idempotently upgrades any existing Employee.employeeCode (and linked User.loginId)
 * with 1..4 numeric digits (e.g. "1013", "529") to 5 zero-padded digits ("01013", "00529").
 */
export async function ensureEmployeeCodesNormalized(): Promise<void> {
  if (normalizeCodesPromise) {
    return normalizeCodesPromise;
  }

  normalizeCodesPromise = (async () => {
    try {
      await ensureWalMode();
      const employees = await prisma.employee.findMany({
        select: {
          id: true,
          employeeCode: true,
          managerName: true,
          managerUserId: true,
        },
      });

      const managerUsers = await prisma.user.findMany({
        where: {
          isActive: true,
          OR: [{ role: 'LEADER' }, { role: 'VIEWER', canEditSchedule: true }],
        },
        select: { id: true, name: true },
      });
      const managerIdByName = new Map<string, string>();
      for (const mu of managerUsers) {
        const trimmed = mu.name.trim();
        if (trimmed && !managerIdByName.has(trimmed)) {
          managerIdByName.set(trimmed, mu.id);
        }
      }

      for (const emp of employees) {
        if (!emp.managerUserId && emp.managerName.trim()) {
          const matchedManagerId = managerIdByName.get(emp.managerName.trim());
          if (matchedManagerId) {
            await prisma.employee.update({
              where: { id: emp.id },
              data: { managerUserId: matchedManagerId },
            });
          }
        }

        if (emp.employeeCode.length === EMPLOYEE_CODE_LENGTH && /^\d{5}$/.test(emp.employeeCode)) {
          continue;
        }
        const padded = normalizeEmployeeCode(emp.employeeCode);
        if (!padded || padded === emp.employeeCode) {
          continue;
        }

        await prisma.$transaction(async (tx) => {
          const empCollision = await tx.employee.findUnique({
            where: { employeeCode: padded },
            select: { id: true },
          });
          if (empCollision && empCollision.id !== emp.id) {
            return;
          }

          await tx.employee.update({
            where: { id: emp.id },
            data: { employeeCode: padded },
          });

          const linkedUser = await tx.user.findFirst({
            where: {
              OR: [{ employeeId: emp.id }, { loginId: emp.employeeCode }],
            },
            select: { id: true, loginId: true },
          });

          if (linkedUser && linkedUser.loginId !== padded) {
            const userCollision = await tx.user.findUnique({
              where: { loginId: padded },
              select: { id: true },
            });
            if (!userCollision || userCollision.id === linkedUser.id) {
              await tx.user.update({
                where: { id: linkedUser.id },
                data: { loginId: padded },
              });
            }
          }
        });
      }
    } catch (err) {
      normalizeCodesPromise = null;
      console.error('Employee code 5-digit normalization error:', err);
    }
  })();

  return normalizeCodesPromise;
}

/**
 * Initializes essential production records on a fresh SQLite database:
 * 1. Default 36-Agreement / overtime thresholds (`SystemConfig.overtime_rules`)
 * 2. Initial Super Admin account (`admin`) ONLY when no users exist yet
 * 3. Statutory Japanese public holidays (`JapaneseHoliday`)
 */
export async function ensureDatabaseSeeded(): Promise<void> {
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    try {
      await ensureWalMode();

      await prisma.systemConfig.upsert({
        where: { key: 'overtime_rules' },
        update: {},
        create: {
          key: 'overtime_rules',
          valueJson: JSON.stringify(DEFAULT_OVERTIME_RULES),
        },
      });

      const userCount = await prisma.user.count();
      if (userCount > 0) {
        await ensureEmployeeCodesNormalized();
        await syncJapaneseHolidaysToDb(false);
        return;
      }

      const initialAdminPwd = process.env.INITIAL_ADMIN_PASSWORD || 'admin123';
      const forceChangeOnProd = process.env.NODE_ENV === 'production';
      const adminHash = await bcrypt.hash(initialAdminPwd, 10);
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
          mustChangePassword: forceChangeOnProd,
          isActive: true,
        },
      });

      await syncJapaneseHolidaysToDb(false);
    } catch (err) {
      initPromise = null;
      console.error('Database seed check error:', err);
    }
  })();

  return initPromise;
}
