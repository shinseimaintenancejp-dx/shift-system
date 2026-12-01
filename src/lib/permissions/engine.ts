import {
  PORTAL_LEVEL_RANK,
  PortalPermissionLevel,
  SHIFT_LEVEL_RANK,
  ShiftPermissionLevel,
  SystemRole,
  UserModulePermissionsMap,
} from './registry';

export interface PermissionSubject {
  id?: string;
  role?: string;
  systemRole?: SystemRole;
  isShiftManager?: boolean;
  canEditSchedule?: boolean;
  officeScheduleLevel?: PortalPermissionLevel | string;
  employeeId?: string | null;
  permissions?: UserModulePermissionsMap;
}

export function isSuperAdmin(user: PermissionSubject | null | undefined): boolean {
  if (!user) return false;
  return user.systemRole === 'SUPER_ADMIN' || user.role === 'SUPER_ADMIN';
}

export function getEffectiveSystemRole(
  user: PermissionSubject | null | undefined
): SystemRole {
  if (!user) return 'USER';
  if (isSuperAdmin(user)) return 'SUPER_ADMIN';
  if (user.systemRole === 'ADMIN') return 'ADMIN';
  if (!user.systemRole && user.role === 'SCHEDULER') return 'ADMIN';
  return 'USER';
}

export function getEffectiveShiftLevel(
  user: PermissionSubject | null | undefined
): ShiftPermissionLevel {
  if (!user) return 'NONE';
  if (isSuperAdmin(user)) return 'MANAGE';
  if (user.permissions?.shift) {
    return user.permissions.shift;
  }
  // Legacy fallback
  if (user.role === 'SCHEDULER') return 'MANAGE';
  if (user.role === 'TANTOU') return 'EDIT';
  if (user.role === 'LEADER') {
    return user.canEditSchedule ? 'EDIT' : 'VIEW_SELF';
  }
  if (user.role === 'VIEWER') {
    return user.canEditSchedule ? 'EDIT' : 'VIEW_SELF';
  }
  return 'NONE';
}

export function getEffectivePortalLevel(
  user: PermissionSubject | null | undefined
): PortalPermissionLevel {
  if (!user) return 'NONE';
  if (isSuperAdmin(user)) return 'MANAGE';
  if (user.permissions?.portal) {
    return user.permissions.portal;
  }
  // Legacy fallback
  if (user.officeScheduleLevel === 'ALL') return 'ALL';
  if (user.officeScheduleLevel === 'SELF') return 'SELF';
  return 'NONE';
}

// ============================================================================
// Platform Capabilities (/users & /settings)
// ============================================================================

export function canManageUsers(
  user: PermissionSubject | null | undefined
): boolean {
  if (!user) return false;
  const sysRole = getEffectiveSystemRole(user);
  return sysRole === 'SUPER_ADMIN' || sysRole === 'ADMIN';
}

export function canManageLaborSettings(
  user: PermissionSubject | null | undefined
): boolean {
  return isSuperAdmin(user);
}

// ============================================================================
// Module 1: Shift Management (`shift`) Capabilities
// ============================================================================

export function canAccessShift(
  user: PermissionSubject | null | undefined
): boolean {
  return (
    SHIFT_LEVEL_RANK[getEffectiveShiftLevel(user)] >= SHIFT_LEVEL_RANK.VIEW_SELF
  );
}

export function canViewAllShiftHours(
  user: PermissionSubject | null | undefined
): boolean {
  return (
    SHIFT_LEVEL_RANK[getEffectiveShiftLevel(user)] >= SHIFT_LEVEL_RANK.VIEW_ALL
  );
}

/**
 * Who can access `/genbas` (`現場・実績`):
 * - Anyone with `shift >= VIEW_ALL` (`VIEW_ALL`, `EDIT`, `MANAGE`)
 * - Or a designated `現場マネージャー` (`isShiftManager = true`) who has shift access (`VIEW_SELF`+),
 *   with working hours masked unless `canViewAllShiftHours(user)` is true.
 */
export function canAccessGenbaPage(
  user: PermissionSubject | null | undefined
): boolean {
  if (!user) return false;
  if (canViewAllShiftHours(user)) return true;
  return Boolean(user.isShiftManager) && canAccessShift(user);
}

export function canEditShift(
  user: PermissionSubject | null | undefined
): boolean {
  return SHIFT_LEVEL_RANK[getEffectiveShiftLevel(user)] >= SHIFT_LEVEL_RANK.EDIT;
}

export function canManageShift(
  user: PermissionSubject | null | undefined
): boolean {
  return (
    SHIFT_LEVEL_RANK[getEffectiveShiftLevel(user)] >= SHIFT_LEVEL_RANK.MANAGE
  );
}

// ============================================================================
// Module 2: Internal Portal (`portal`) Capabilities
// ============================================================================

export function canAccessPortal(
  user: PermissionSubject | null | undefined
): boolean {
  return (
    PORTAL_LEVEL_RANK[getEffectivePortalLevel(user)] >= PORTAL_LEVEL_RANK.SELF
  );
}

export function canEditAllPortal(
  user: PermissionSubject | null | undefined
): boolean {
  return (
    PORTAL_LEVEL_RANK[getEffectivePortalLevel(user)] >= PORTAL_LEVEL_RANK.ALL
  );
}

export function canManagePortal(
  user: PermissionSubject | null | undefined
): boolean {
  return (
    PORTAL_LEVEL_RANK[getEffectivePortalLevel(user)] >= PORTAL_LEVEL_RANK.MANAGE
  );
}

/**
 * Genba Master Lookup inside `社内ポータル` (`← 現場マスタから取り込む`):
 * Allowed when `portal >= ALL` AND the user is either an office/management staff (`employeeId === null`),
 * a shift manager (`isShiftManager`), or holds `shift >= VIEW_ALL`.
 * Strictly blocks Trainee/Tokutei (`employeeId !== null` with `shift = VIEW_SELF`).
 */
export function canLookupGenbaInPortal(
  user: PermissionSubject | null | undefined
): boolean {
  if (!user) return false;
  if (!canEditAllPortal(user)) return false;
  return (
    user.employeeId === null ||
    user.employeeId === undefined ||
    canViewAllShiftHours(user) ||
    Boolean(user.isShiftManager)
  );
}

// ============================================================================
// Smart Default Landing Path
// ============================================================================

/**
 * Resolves the default landing route upon login / password change / brand logo click:
 * - Office & management staff (`employeeId === null`) with Portal enabled (`portal !== 'NONE'`)
 *    ALWAYS prioritize `/office-schedule` (`社内ポータル`).
 * - Any account with `shift === 'NONE'` and `portal !== 'NONE'` lands on `/office-schedule`.
 * - Linked field employees (`employeeId !== null`, e.g. 技能実習生・特定技能・現場MG) with shift access
 *   land on `/` (`シフト表`).
 */
export function resolveDefaultLandingPath(
  user: PermissionSubject | null | undefined
): '/office-schedule' | '/' {
  if (!user) return '/';
  const hasPortal = canAccessPortal(user);
  const hasShift = canAccessShift(user);

  if (!user.employeeId && hasPortal) {
    return '/office-schedule';
  }
  if (!hasShift && hasPortal) {
    return '/office-schedule';
  }
  return '/';
}

// ============================================================================
// Anti-Privilege-Escalation Guard for `/users` (`ADMIN` vs `SUPER_ADMIN`)
// ============================================================================

export interface TargetAccountSnapshot {
  id: string;
  systemRole: SystemRole;
  shift: ShiftPermissionLevel;
  portal: PortalPermissionLevel;
  isShiftManager: boolean;
}

/**
 * Checks whether `actor` is allowed to manage (edit/reset PW/deactivate/delete) an existing target row.
 * - `SUPER_ADMIN`: Can manage all accounts.
 * - `ADMIN`: Can ONLY manage `USER` accounts whose `shift` and `portal` levels do NOT exceed `actor`'s own levels
 *   (prevents both vertical escalation and horizontal takeover via password reset).
 */
export function canActorManageTargetAccount(
  actor: PermissionSubject | null | undefined,
  target: TargetAccountSnapshot
): boolean {
  if (!actor || !canManageUsers(actor)) return false;
  if (isSuperAdmin(actor)) return true;

  // Actor is `ADMIN`
  if (target.systemRole !== 'USER') {
    return false;
  }
  const actorShiftRank = SHIFT_LEVEL_RANK[getEffectiveShiftLevel(actor)];
  const actorPortalRank = PORTAL_LEVEL_RANK[getEffectivePortalLevel(actor)];

  if (SHIFT_LEVEL_RANK[target.shift] > actorShiftRank) {
    return false;
  }
  if (PORTAL_LEVEL_RANK[target.portal] > actorPortalRank) {
    return false;
  }
  if (
    target.isShiftManager &&
    actorShiftRank < SHIFT_LEVEL_RANK.EDIT &&
    !actor.isShiftManager
  ) {
    return false;
  }
  return true;
}

/**
 * Validates requested target permission levels on Create or Update (`POST` / `PATCH /api/users`).
 * Returns `null` if valid, or a clear Japanese error message if disallowed.
 */
export function validatePermissionAssignment(
  actor: PermissionSubject | null | undefined,
  requested: {
    systemRole: SystemRole;
    shift: ShiftPermissionLevel;
    portal: PortalPermissionLevel;
    isShiftManager: boolean;
  }
): string | null {
  if (!actor || !canManageUsers(actor)) {
    return 'アカウント管理の権限がありません。';
  }
  if (isSuperAdmin(actor)) {
    return null;
  }

  // Actor is `ADMIN`: cannot create/promote to SUPER_ADMIN or ADMIN
  if (requested.systemRole !== 'USER') {
    return '部門管理者は「一般ユーザー」のアカウントのみ作成・設定できます（「最高管理者」「部門管理者」の付与は最高管理者のみ可能です）。';
  }

  const actorShiftRank = SHIFT_LEVEL_RANK[getEffectiveShiftLevel(actor)];
  const actorPortalRank = PORTAL_LEVEL_RANK[getEffectivePortalLevel(actor)];

  if (SHIFT_LEVEL_RANK[requested.shift] > actorShiftRank) {
    return '自分の保有する「シフト管理権限」より高い権限を付与することはできません。';
  }
  if (PORTAL_LEVEL_RANK[requested.portal] > actorPortalRank) {
    return '自分の保有する「社内ポータル権限」より高い権限を付与することはできません。';
  }
  if (
    requested.isShiftManager &&
    actorShiftRank < SHIFT_LEVEL_RANK.EDIT &&
    !actor.isShiftManager
  ) {
    return 'シフト調整・管理権限を持たない管理者は「現場マネージャー」を指定できません。';
  }

  return null;
}
