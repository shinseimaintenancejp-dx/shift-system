import { SignJWT, jwtVerify } from 'jose';
import type {
  LegacyUserRole,
  PortalPermissionLevel,
  ShiftPermissionLevel,
  SystemRole,
  UserModulePermissionsMap,
} from './permissions/registry';

export const SESSION_COOKIE_NAME = 'kaisha_shift_session';

export type UserRole = LegacyUserRole;

export interface SessionUser {
  id: string;
  loginId: string;
  loginName?: string | null;
  name: string;
  role: UserRole;
  systemRole?: SystemRole;
  isShiftManager?: boolean;
  canEditSchedule: boolean;
  mustChangePassword: boolean;
  employeeId: string | null;
  permissions?: UserModulePermissionsMap;
  officeScheduleLevel?: PortalPermissionLevel;
  showInOfficeSchedule?: boolean;
  defaultLandingPath?: '/office-schedule' | '/';
}

const getJwtSecret = (): Uint8Array => {
  const secret =
    process.env.JWT_SECRET || 'kaisha-trainee-shift-manager-secret-key-2026-v1';
  return new TextEncoder().encode(secret);
};

export async function createSessionToken(user: SessionUser): Promise<string> {
  return new SignJWT({
    id: user.id,
    loginId: user.loginId,
    loginName: user.loginName ?? null,
    name: user.name,
    role: user.role,
    systemRole: user.systemRole || 'USER',
    mustChangePassword: user.mustChangePassword,
    employeeId: user.employeeId,
    defaultLandingPath: user.defaultLandingPath || '/',
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(getJwtSecret());
}

export async function verifySessionToken(
  token: string
): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    const landing =
      payload.defaultLandingPath === '/office-schedule'
        ? '/office-schedule'
        : '/';
    return {
      id: String(payload.id),
      loginId: String(payload.loginId),
      loginName: payload.loginName ? String(payload.loginName) : null,
      name: String(payload.name),
      role: (payload.role as UserRole) || 'VIEWER',
      systemRole: (payload.systemRole as SystemRole) || undefined,
      canEditSchedule: Boolean(payload.canEditSchedule),
      mustChangePassword: Boolean(payload.mustChangePassword),
      employeeId: payload.employeeId ? String(payload.employeeId) : null,
      defaultLandingPath: landing,
    };
  } catch {
    return null;
  }
}

export type { ShiftPermissionLevel, PortalPermissionLevel, SystemRole };
