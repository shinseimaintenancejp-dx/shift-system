import { SignJWT, jwtVerify } from 'jose';

export const SESSION_COOKIE_NAME = 'kaisha_shift_session';

/**
 * 5-Actor Role System:
 * - VIEWER      (Tác nhân 1): スタッフ（一般） — View only, cannot edit schedules
 * - LEADER      (Tác nhân 2): リーダー（MG）   — Normal account granted leader role; view by default, can edit/update schedules when canEditSchedule is enabled
 * - TANTOU      (Tác nhân 3): 現場担当・事務   — Genba Tantou / Jimuka; created from アカウント, always can view & edit/update published schedules
 * - SCHEDULER   (Tác nhân 4): シフト管理者     — Manager; can create, edit, delete, publish schedules, and create/manage accounts for Actors 1, 2, 3
 * - SUPER_ADMIN (Tác nhân 5): 最高管理者       — Super Admin; full access to everything
 */
export type UserRole =
  | 'SUPER_ADMIN'
  | 'SCHEDULER'
  | 'TANTOU'
  | 'LEADER'
  | 'VIEWER';

export interface SessionUser {
  id: string;
  loginId: string;
  name: string;
  role: UserRole;
  canEditSchedule: boolean;
  mustChangePassword: boolean;
  employeeId: string | null;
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
    name: user.name,
    role: user.role,
    canEditSchedule: user.canEditSchedule,
    mustChangePassword: user.mustChangePassword,
    employeeId: user.employeeId,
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
    return {
      id: String(payload.id),
      loginId: String(payload.loginId),
      name: String(payload.name),
      role: (payload.role as UserRole) || 'VIEWER',
      canEditSchedule: Boolean(payload.canEditSchedule),
      mustChangePassword: Boolean(payload.mustChangePassword),
      employeeId: payload.employeeId ? String(payload.employeeId) : null,
    };
  } catch {
    return null;
  }
}
