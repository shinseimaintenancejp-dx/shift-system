import { cookies } from 'next/headers';
import { prisma } from './prisma';
import { ensureEmployeeCodesNormalized } from './seed-init';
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
};

export function computeEffectiveCanEditSchedule(
  role: string,
  canEditFlag: boolean
): boolean {
  if (
    role === 'SUPER_ADMIN' ||
    role === 'SCHEDULER' ||
    role === 'TANTOU'
  ) {
    return true;
  }
  if (role === 'LEADER') {
    return Boolean(canEditFlag);
  }
  // VIEWER (Actor 1: normal user) is strictly view-only
  return false;
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  try {
    await ensureEmployeeCodesNormalized();
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!token) return null;

    const payload = await verifySessionToken(token);
    if (!payload) return null;

    const dbUser = await prisma.user.findUnique({
      where: { id: payload.id },
    });

    if (!dbUser || !dbUser.isActive) {
      return null;
    }

    // Backward-compatible migration in runtime: if a VIEWER had canEditSchedule=true from legacy data, treat as LEADER
    const normalizedRole: UserRole =
      dbUser.role === 'VIEWER' && dbUser.canEditSchedule
        ? 'LEADER'
        : (dbUser.role as UserRole);

    return {
      id: dbUser.id,
      loginId: dbUser.loginId,
      name: dbUser.name,
      role: normalizedRole,
      canEditSchedule: computeEffectiveCanEditSchedule(
        normalizedRole,
        dbUser.canEditSchedule
      ),
      mustChangePassword: dbUser.mustChangePassword,
      employeeId: dbUser.employeeId,
    };
  } catch {
    return null;
  }
}

export function isSuperAdmin(user: SessionUser | null): boolean {
  return Boolean(user && user.role === 'SUPER_ADMIN');
}

export function isManagementUser(user: SessionUser | null): boolean {
  return Boolean(
    user && (user.role === 'SUPER_ADMIN' || user.role === 'SCHEDULER')
  );
}

export function canUserEditSchedule(user: SessionUser | null): boolean {
  if (!user) return false;
  return computeEffectiveCanEditSchedule(user.role, user.canEditSchedule);
}

/**
 * Only Actor 3 (TANTOU: 現場担当・事務), Actor 4 (SCHEDULER: シフト管理者),
 * and Actor 5 (SUPER_ADMIN: 最高管理者) can view shift working hours across all employees.
 * Normal users (Actor 1 VIEWER, Actor 2 LEADER) may only see working hours on their own shifts.
 */
export function canUserViewAllShiftHours(user: SessionUser | null): boolean {
  if (!user) return false;
  return (
    user.role === 'SUPER_ADMIN' ||
    user.role === 'SCHEDULER' ||
    user.role === 'TANTOU'
  );
}

/**
 * Checks whether `actor` is allowed to create or modify an account of `targetRole`.
 * - Actor 5 (SUPER_ADMIN): Can manage all roles (1..5).
 * - Actor 4 (SCHEDULER): Can only create/manage Actor 1 (VIEWER), Actor 2 (LEADER), Actor 3 (TANTOU).
 */
export function canManageTargetRole(
  actor: SessionUser | null,
  targetRole: string
): boolean {
  if (!actor) return false;
  if (actor.role === 'SUPER_ADMIN') return true;
  if (actor.role === 'SCHEDULER') {
    return (
      targetRole === 'VIEWER' ||
      targetRole === 'LEADER' ||
      targetRole === 'TANTOU'
    );
  }
  return false;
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
