import { cookies } from 'next/headers';
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import {
  normalizeEmployeeCode,
  normalizeLoginNameKey,
  normalizeSystemAccountLoginId,
} from './employee-code';
import {
  ensureEmployeeCodesNormalized,
  ensureEmployeeDefaultLoginNames,
  ensureModularRbacMigrated,
} from './seed-init';
import { OfficeScheduleLevel } from './office/constants';
import {
  deriveLegacyFieldsFromModular,
  resolveModularStateFromDbUser,
} from './permissions/registry';
import {
  canAccessGenbaPage,
  canAccessPortal,
  canAccessShift,
  canActorManageTargetAccount,
  canEditAllPortal,
  canEditShift,
  canLookupGenbaInPortal,
  canManageLaborSettings,
  canManagePortal,
  canManageShift,
  canManageUsers,
  canViewAllShiftHours,
  getEffectivePortalLevel,
  getEffectiveShiftLevel,
  getEffectiveSystemRole,
  isSuperAdmin,
  resolveDefaultLandingPath,
  validatePermissionAssignment,
} from './permissions/engine';
import {
  createSessionToken,
  SESSION_COOKIE_NAME,
  SessionUser,
  UserRole,
  verifySessionToken,
} from './jwt';

export {
  createSessionToken,
  verifySessionToken,
  SESSION_COOKIE_NAME,
  type SessionUser,
  type UserRole,
  type OfficeScheduleLevel,
  isSuperAdmin,
  getEffectiveSystemRole,
  getEffectiveShiftLevel,
  getEffectivePortalLevel,
  canManageUsers,
  canManageLaborSettings,
  canAccessShift,
  canViewAllShiftHours,
  canAccessGenbaPage,
  canEditShift,
  canManageShift,
  canAccessPortal,
  canEditAllPortal,
  canManagePortal,
  canLookupGenbaInPortal,
  resolveDefaultLandingPath,
  canActorManageTargetAccount,
  validatePermissionAssignment,
};

export function buildSessionUserFromDbUser(dbUser: {
  id: string;
  loginId: string;
  loginName?: string | null;
  name: string;
  role: string;
  systemRole: string;
  isShiftManager: boolean;
  canEditSchedule: boolean;
  officeScheduleLevel: string;
  showInOfficeSchedule: boolean;
  mustChangePassword: boolean;
  employeeId: string | null;
  modulePermissions?: Array<{
    moduleKey: string;
    level: string;
    metaJson: string;
  }>;
}): SessionUser {
  const modular = resolveModularStateFromDbUser(dbUser);
  const syncedLegacy = deriveLegacyFieldsFromModular({
    systemRole: modular.systemRole,
    shift: modular.permissions.shift,
    portal: modular.permissions.portal,
    isShiftManager: modular.isShiftManager,
  });

  const subject = {
    id: dbUser.id,
    role: syncedLegacy.role,
    systemRole: modular.systemRole,
    isShiftManager: modular.isShiftManager,
    canEditSchedule: syncedLegacy.canEditSchedule,
    employeeId: dbUser.employeeId,
    permissions: modular.permissions,
  };

  return {
    id: dbUser.id,
    loginId: dbUser.loginId,
    loginName: dbUser.loginName ?? null,
    name: dbUser.name,
    role: syncedLegacy.role,
    systemRole: modular.systemRole,
    isShiftManager: modular.isShiftManager,
    canEditSchedule: canEditShift(subject),
    mustChangePassword: dbUser.mustChangePassword,
    employeeId: dbUser.employeeId,
    permissions: modular.permissions,
    officeScheduleLevel: modular.permissions.portal,
    showInOfficeSchedule: modular.showInOfficeSchedule,
    defaultLandingPath: resolveDefaultLandingPath(subject),
  };
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  try {
    await ensureEmployeeCodesNormalized();
    await ensureEmployeeDefaultLoginNames();
    await ensureModularRbacMigrated();
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!token) return null;

    const payload = await verifySessionToken(token);
    if (!payload) return null;

    const dbUser = await prisma.user.findUnique({
      where: { id: payload.id },
      include: { modulePermissions: true },
    });

    if (!dbUser || !dbUser.isActive) {
      return null;
    }

    return buildSessionUserFromDbUser(dbUser);
  } catch {
    return null;
  }
}

// ============================================================================
// Backward-compatible semantic aliases delegating to Modular RBAC Engine
// ============================================================================

export function canUserAccessOfficeSchedule(user: SessionUser | null): boolean {
  return canAccessPortal(user);
}

export function canUserEditAllOfficeEvents(user: SessionUser | null): boolean {
  return canEditAllPortal(user);
}

export function canUserManageOfficePortal(user: SessionUser | null): boolean {
  return canManagePortal(user);
}

export function canUserEditSchedule(user: SessionUser | null): boolean {
  return canEditShift(user);
}

export function canUserViewAllShiftHours(user: SessionUser | null): boolean {
  return canViewAllShiftHours(user);
}

export function generateInitialPassword(employeeCode: string): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  const cleanCode = employeeCode.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6);
  return `Ks@${cleanCode || '100'}${suffix}`;
}

/**
 * Ensures a normalized `loginNameKey` does not collide with any other user's
 * `loginNameKey` or `loginId` (case-insensitive / zero-padded code / S-code).
 * Returns a Japanese error message string on conflict, or `null` if available.
 */
export async function assertLoginNameAvailable(
  db: Prisma.TransactionClient | typeof prisma,
  loginNameKey: string | null,
  excludeUserId?: string
): Promise<string | null> {
  if (!loginNameKey) return null;

  const existingByKey = await db.user.findFirst({
    where: { loginNameKey },
    select: { id: true, name: true, loginId: true },
  });
  if (existingByKey && existingByKey.id !== excludeUserId) {
    return `ログイン名は既に「${existingByKey.name}（ID: ${existingByKey.loginId}）」で使用されています。別のログイン名を入力してください。`;
  }

  const empCandidate = normalizeEmployeeCode(loginNameKey);
  const sysCandidate = normalizeSystemAccountLoginId(loginNameKey);
  const allUsers = await db.user.findMany({
    where: excludeUserId ? { NOT: { id: excludeUserId } } : undefined,
    select: { id: true, loginId: true, name: true },
  });

  const collision = allUsers.find((u) => {
    const idKey = normalizeLoginNameKey(u.loginId);
    if (idKey === loginNameKey) return true;
    if (empCandidate && u.loginId === empCandidate) return true;
    if (sysCandidate && u.loginId === sysCandidate) return true;
    return false;
  });

  if (collision) {
    return `ログイン名は他のユーザーのログインID（${collision.loginId}）と重複するため使用できません。`;
  }

  return null;
}
