import bcrypt from 'bcryptjs';
import { prisma, ensureWalMode } from './prisma';
import { DEFAULT_OVERTIME_RULES } from './overtime-engine';
import {
  EMPLOYEE_CODE_LENGTH,
  normalizeEmployeeCode,
  normalizeLoginNameKey,
} from './employee-code';
import { syncJapaneseHolidaysToDb } from './japanese-holidays';
import {
  DEFAULT_OFFICE_FACILITIES,
  DEFAULT_OFFICE_LABELS,
} from './office/constants';
import { resolveModularStateFromDbUser } from './permissions/registry';

let initPromise: Promise<void> | null = null;
let normalizeCodesPromise: Promise<void> | null = null;
let employeeLoginNamePromise: Promise<void> | null = null;
let officeInitPromise: Promise<void> | null = null;
let modularRbacPromise: Promise<void> | null = null;

const OFFICE_SCHEDULE_INIT_KEY = 'office_schedule_init_v1';
const OFFICE_ADMIN_DEFAULT_HIDE_KEY = 'office_admin_default_hide_v1';
const MODULAR_RBAC_INIT_KEY = 'rbac_modular_v1';
const EMPLOYEE_DEFAULT_LOGIN_NAME_KEY = 'employee_default_login_name_v1';

/**
 * Idempotently migrates all existing User accounts from the legacy 5-Actor model
 * to the 3-Layer Modular RBAC schema (`systemRole`, `isShiftManager`, `UserModulePermission`).
 * Safe to call repeatedly; executes inside a single SQLite transaction and records `SystemConfig.rbac_modular_v1`.
 */
export async function ensureModularRbacMigrated(): Promise<void> {
  if (modularRbacPromise) {
    return modularRbacPromise;
  }

  modularRbacPromise = (async () => {
    try {
      await ensureWalMode();

      const existingMeta = await prisma.systemConfig.findUnique({
        where: { key: MODULAR_RBAC_INIT_KEY },
      });

      const usersWithoutPerms = await prisma.user.findMany({
        where: existingMeta
          ? { modulePermissions: { none: {} } }
          : undefined,
        include: { modulePermissions: true },
      });

      if (existingMeta && usersWithoutPerms.length === 0) {
        return;
      }

      await prisma.$transaction(async (tx) => {
        for (const u of usersWithoutPerms) {
          const resolved = resolveModularStateFromDbUser(u);

          await tx.user.update({
            where: { id: u.id },
            data: {
              systemRole: resolved.systemRole,
              isShiftManager: resolved.isShiftManager,
            },
          });

          await tx.userModulePermission.upsert({
            where: {
              userId_moduleKey: { userId: u.id, moduleKey: 'shift' },
            },
            update: {
              level: resolved.permissions.shift,
            },
            create: {
              userId: u.id,
              moduleKey: 'shift',
              level: resolved.permissions.shift,
              metaJson: '{}',
            },
          });

          await tx.userModulePermission.upsert({
            where: {
              userId_moduleKey: { userId: u.id, moduleKey: 'portal' },
            },
            update: {
              level: resolved.permissions.portal,
              metaJson: JSON.stringify({
                showRow: resolved.showInOfficeSchedule,
              }),
            },
            create: {
              userId: u.id,
              moduleKey: 'portal',
              level: resolved.permissions.portal,
              metaJson: JSON.stringify({
                showRow: resolved.showInOfficeSchedule,
              }),
            },
          });
        }

        if (!existingMeta) {
          await tx.systemConfig.upsert({
            where: { key: MODULAR_RBAC_INIT_KEY },
            update: {
              valueJson: JSON.stringify({
                migratedAt: new Date().toISOString(),
                migratedCount: usersWithoutPerms.length,
                version: 1,
              }),
            },
            create: {
              key: MODULAR_RBAC_INIT_KEY,
              valueJson: JSON.stringify({
                migratedAt: new Date().toISOString(),
                migratedCount: usersWithoutPerms.length,
                version: 1,
              }),
            },
          });
        }
      });
    } catch (err) {
      modularRbacPromise = null;
      console.error('Modular RBAC migration error:', err);
    }
  })();

  return modularRbacPromise;
}

/**
 * Idempotently initializes the independent Office Schedule & Bulletin Board module:
 * 1. Backfills existing non-employee system accounts (S00001...) to `officeScheduleLevel = 'ALL'` (once).
 * 2. Configures `admin` (`SUPER_ADMIN`) with `officeScheduleLevel = 'ALL'` and `showInOfficeSchedule = false` by default.
 * 3. Seeds default Cybozu-style event labels (`社内`, `現場`, `外出`, `会議`, `来客`, `休み`) and facilities (`応接室`, `会議室`, `社用車`).
 */
export async function ensureOfficeScheduleInitialized(): Promise<void> {
  if (officeInitPromise) {
    return officeInitPromise;
  }

  officeInitPromise = (async () => {
    try {
      await ensureWalMode();

      const existingMeta = await prisma.systemConfig.findUnique({
        where: { key: OFFICE_SCHEDULE_INIT_KEY },
      });

      if (!existingMeta) {
        await prisma.$transaction(async (tx) => {
          // Backfill existing office/management accounts (employeeId == null)
          await tx.user.updateMany({
            where: {
              employeeId: null,
              NOT: { loginId: 'admin' },
              officeScheduleLevel: 'NONE',
            },
            data: {
              officeScheduleLevel: 'ALL',
              showInOfficeSchedule: true,
            },
          });

          // Technical super-admin defaults to full access with hidden schedule row (Q2; toggleable ON in /users)
          await tx.user.updateMany({
            where: {
              loginId: 'admin',
              officeScheduleLevel: 'NONE',
            },
            data: {
              officeScheduleLevel: 'ALL',
              showInOfficeSchedule: false,
            },
          });

          // Employee accounts (技能実習生 / 特定技能) default to showInOfficeSchedule = true when enabled later, while level stays NONE
          const labelCount = await tx.officeEventLabel.count();
          if (labelCount === 0) {
            for (const item of DEFAULT_OFFICE_LABELS) {
              await tx.officeEventLabel.create({
                data: {
                  name: item.name,
                  colorKey: item.colorKey,
                  displayOrder: item.displayOrder,
                  isActive: true,
                },
              });
            }
          }

          const facilityCount = await tx.officeFacility.count();
          if (facilityCount === 0) {
            for (const fac of DEFAULT_OFFICE_FACILITIES) {
              await tx.officeFacility.create({
                data: {
                  name: fac.name,
                  category: fac.category,
                  displayOrder: fac.displayOrder,
                  isActive: true,
                },
              });
            }
          }

          await tx.systemConfig.upsert({
            where: { key: OFFICE_SCHEDULE_INIT_KEY },
            update: {
              valueJson: JSON.stringify({
                initializedAt: new Date().toISOString(),
                version: 1,
              }),
            },
            create: {
              key: OFFICE_SCHEDULE_INIT_KEY,
              valueJson: JSON.stringify({
                initializedAt: new Date().toISOString(),
                version: 1,
              }),
            },
          });
        });
      }

      // One-time idempotent default alignment (Q2): hide technical `admin` row by default (user can re-enable in /users)
      const adminHideMeta = await prisma.systemConfig.findUnique({
        where: { key: OFFICE_ADMIN_DEFAULT_HIDE_KEY },
      });
      if (!adminHideMeta) {
        await prisma.$transaction(async (tx) => {
          await tx.user.updateMany({
            where: { loginId: 'admin' },
            data: { showInOfficeSchedule: false },
          });
          await tx.systemConfig.upsert({
            where: { key: OFFICE_ADMIN_DEFAULT_HIDE_KEY },
            update: { valueJson: JSON.stringify({ appliedAt: new Date().toISOString() }) },
            create: {
              key: OFFICE_ADMIN_DEFAULT_HIDE_KEY,
              valueJson: JSON.stringify({ appliedAt: new Date().toISOString() }),
            },
          });
        });
      }
    } catch (err) {
      officeInitPromise = null;
      console.error('Office schedule initialization error:', err);
    }
  })();

  return officeInitPromise;
}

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
          OR: [
            { isShiftManager: true },
            { role: 'LEADER' },
            { role: 'VIEWER', canEditSchedule: true },
          ],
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
            select: { id: true, loginId: true, loginName: true },
          });

          if (linkedUser && linkedUser.loginId !== padded) {
            const userCollision = await tx.user.findUnique({
              where: { loginId: padded },
              select: { id: true },
            });
            if (!userCollision || userCollision.id === linkedUser.id) {
              const shouldSyncLoginName =
                !linkedUser.loginName ||
                linkedUser.loginName === emp.employeeCode;
              await tx.user.update({
                where: { id: linkedUser.id },
                data: {
                  loginId: padded,
                  ...(shouldSyncLoginName
                    ? {
                        loginName: padded,
                        loginNameKey: normalizeLoginNameKey(padded),
                      }
                    : {}),
                },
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
 * Idempotently sets default `loginName` equal to `loginId` (`employeeCode`)
 * for all Trainee / Tokutei employee user accounts (`employeeId !== null`)
 * whose `loginName` is currently blank/null.
 */
export async function ensureEmployeeDefaultLoginNames(): Promise<void> {
  if (employeeLoginNamePromise) {
    return employeeLoginNamePromise;
  }

  employeeLoginNamePromise = (async () => {
    try {
      await ensureWalMode();

      const existingMeta = await prisma.systemConfig.findUnique({
        where: { key: EMPLOYEE_DEFAULT_LOGIN_NAME_KEY },
      });

      const missingUsers = await prisma.user.findMany({
        where: {
          employeeId: { not: null },
          OR: [{ loginName: null }, { loginName: '' }],
        },
        select: { id: true, loginId: true },
      });

      if (existingMeta && missingUsers.length === 0) {
        return;
      }

      await prisma.$transaction(async (tx) => {
        const existingKeys = await tx.user.findMany({
          where: { loginNameKey: { not: null } },
          select: { id: true, loginNameKey: true },
        });
        const keyOwnerMap = new Map<string, string>();
        for (const row of existingKeys) {
          if (row.loginNameKey) {
            keyOwnerMap.set(row.loginNameKey, row.id);
          }
        }

        let updatedCount = 0;
        for (const u of missingUsers) {
          const defaultName = u.loginId.trim();
          const defaultKey = normalizeLoginNameKey(defaultName);
          if (!defaultKey) continue;

          const ownerId = keyOwnerMap.get(defaultKey);
          if (ownerId && ownerId !== u.id) {
            continue;
          }

          await tx.user.update({
            where: { id: u.id },
            data: {
              loginName: defaultName,
              loginNameKey: defaultKey,
            },
          });
          keyOwnerMap.set(defaultKey, u.id);
          updatedCount++;
        }

        await tx.systemConfig.upsert({
          where: { key: EMPLOYEE_DEFAULT_LOGIN_NAME_KEY },
          update: {
            valueJson: JSON.stringify({
              appliedAt: new Date().toISOString(),
              updatedCount,
              version: 1,
            }),
          },
          create: {
            key: EMPLOYEE_DEFAULT_LOGIN_NAME_KEY,
            valueJson: JSON.stringify({
              appliedAt: new Date().toISOString(),
              updatedCount,
              version: 1,
            }),
          },
        });
      });
    } catch (err) {
      employeeLoginNamePromise = null;
      console.error('Employee default loginName backfill error:', err);
    }
  })();

  return employeeLoginNamePromise;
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
        await ensureEmployeeDefaultLoginNames();
        await ensureOfficeScheduleInitialized();
        await ensureModularRbacMigrated();
        await syncJapaneseHolidaysToDb(false);
        return;
      }

      const initialAdminPwd = process.env.INITIAL_ADMIN_PASSWORD || 'admin123';
      const forceChangeOnProd = process.env.NODE_ENV === 'production';
      const adminHash = await bcrypt.hash(initialAdminPwd, 10);
      await prisma.user.upsert({
        where: { loginId: 'admin' },
        update: {
          systemRole: 'SUPER_ADMIN',
          role: 'SUPER_ADMIN',
          canEditSchedule: true,
          officeScheduleLevel: 'ALL',
          isActive: true,
        },
        create: {
          loginId: 'admin',
          passwordHash: adminHash,
          name: 'システム最高管理者',
          systemRole: 'SUPER_ADMIN',
          isShiftManager: false,
          role: 'SUPER_ADMIN',
          canEditSchedule: true,
          officeScheduleLevel: 'ALL',
          showInOfficeSchedule: false,
          mustChangePassword: forceChangeOnProd,
          isActive: true,
        },
      });

      await ensureEmployeeDefaultLoginNames();
      await ensureOfficeScheduleInitialized();
      await ensureModularRbacMigrated();
      await syncJapaneseHolidaysToDb(false);
    } catch (err) {
      initPromise = null;
      console.error('Database seed check error:', err);
    }
  })();

  return initPromise;
}
