/**
 * Modular RBAC Registry (3-Layer Extensible Permission Architecture)
 * - Layer 1: SystemRole ('SUPER_ADMIN' | 'ADMIN' | 'USER')
 * - Layer 2: Independent per-module permission levels ('shift', 'portal', + future modules)
 * - Layer 3: One-click Japanese business presets ('業務プリセット')
 */

export type SystemRole = 'SUPER_ADMIN' | 'ADMIN' | 'USER';

export type ShiftPermissionLevel =
  | 'NONE'
  | 'VIEW_SELF'
  | 'VIEW_ALL'
  | 'EDIT'
  | 'MANAGE';

export type PortalPermissionLevel = 'NONE' | 'SELF' | 'ALL' | 'MANAGE';

export type LegacyUserRole =
  | 'SUPER_ADMIN'
  | 'SCHEDULER'
  | 'TANTOU'
  | 'LEADER'
  | 'VIEWER';

export type ModuleKey = 'shift' | 'portal';

export interface UserModulePermissionsMap {
  shift: ShiftPermissionLevel;
  portal: PortalPermissionLevel;
}

export const SYSTEM_ROLES: SystemRole[] = ['SUPER_ADMIN', 'ADMIN', 'USER'];
export const SHIFT_LEVELS: ShiftPermissionLevel[] = [
  'NONE',
  'VIEW_SELF',
  'VIEW_ALL',
  'EDIT',
  'MANAGE',
];
export const PORTAL_LEVELS: PortalPermissionLevel[] = [
  'NONE',
  'SELF',
  'ALL',
  'MANAGE',
];

export const VALID_SYSTEM_ROLES = new Set<string>(SYSTEM_ROLES);
export const VALID_SHIFT_LEVELS = new Set<string>(SHIFT_LEVELS);
export const VALID_PORTAL_LEVELS = new Set<string>(PORTAL_LEVELS);

export const SYSTEM_ROLE_RANK: Record<SystemRole, number> = {
  USER: 0,
  ADMIN: 1,
  SUPER_ADMIN: 2,
};

export const SHIFT_LEVEL_RANK: Record<ShiftPermissionLevel, number> = {
  NONE: 0,
  VIEW_SELF: 1,
  VIEW_ALL: 2,
  EDIT: 3,
  MANAGE: 4,
};

export const PORTAL_LEVEL_RANK: Record<PortalPermissionLevel, number> = {
  NONE: 0,
  SELF: 1,
  ALL: 2,
  MANAGE: 3,
};

export interface PermissionMetaItem {
  label: string;
  shortLabel: string;
  desc: string;
  badgeClass: string;
}

export const SYSTEM_ROLE_META: Record<SystemRole, PermissionMetaItem> = {
  SUPER_ADMIN: {
    label: '最高管理者',
    shortLabel: '最高管理者',
    desc: '全モジュール最高権限・労務設定・全アカウントの作成と変更が可能',
    badgeClass: 'border-rose-200 bg-rose-50 text-rose-700',
  },
  ADMIN: {
    label: '部門管理者（アカウント管理可）',
    shortLabel: '部門管理者',
    desc: '一般ユーザーの作成・権限変更が可能（自身の保有権限の範囲内）',
    badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  },
  USER: {
    label: '一般ユーザー',
    shortLabel: '一般',
    desc: '許可された各機能モジュールのみ利用（アカウント管理画面は非表示）',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-600',
  },
};

export const SHIFT_LEVEL_META: Record<ShiftPermissionLevel, PermissionMetaItem> =
  {
    NONE: {
      label: '利用不可（非表示）',
      shortLabel: '利用不可',
      desc: 'シフト表・現場管理を非表示にします（社内ポータル専用スタッフ向け）',
      badgeClass: 'border-slate-200 bg-slate-100 text-slate-500',
    },
    VIEW_SELF: {
      label: '閲覧（自分の時間のみ）',
      shortLabel: '閲覧（自分）',
      desc: 'シフト表を閲覧し、自分自身の勤務時間のみ確認できます',
      badgeClass: 'border-slate-200 bg-[#F8FAFC] text-slate-700',
    },
    VIEW_ALL: {
      label: '閲覧（全体・現場実績）',
      shortLabel: '全体閲覧',
      desc: '全スタッフの勤務時間および「現場・実績」を閲覧できます（編集不可）',
      badgeClass: 'border-sky-200 bg-sky-50 text-sky-800',
    },
    EDIT: {
      label: 'シフト調整可',
      shortLabel: 'シフト調整',
      desc: '公開済シフトの調整・急遽欠勤引継が可能（「現場・実績」閲覧含む）',
      badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    },
    MANAGE: {
      label: 'シフト管理者（全権限）',
      shortLabel: 'シフト管理',
      desc: '週シフト作成・公開・削除、「スタッフ管理」「現場マスタ」の全操作が可能',
      badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    },
  };

export const PORTAL_LEVEL_META: Record<
  PortalPermissionLevel,
  PermissionMetaItem
> = {
  NONE: {
    label: '利用不可（非表示）',
    shortLabel: '利用不可',
    desc: '社内ポータルを非表示にし、スケジュール表にも表示しません',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-500',
  },
  SELF: {
    label: '閲覧＋自分の予定のみ',
    shortLabel: '自分のみ',
    desc: '掲示板と公開予定の閲覧、自分自身の予定のみ登録・編集できます',
    badgeClass: 'border-teal-200 bg-teal-50 text-teal-800',
  },
  ALL: {
    label: '全員の予定編集・掲示投稿',
    shortLabel: '全員編集',
    desc: '事務・フロント標準：全員の予定登録・編集と掲示板投稿が可能です',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  MANAGE: {
    label: 'ポータル管理者（全権限）',
    shortLabel: 'ポータル管理',
    desc: '部門長向け：全掲示の固定・編集・削除、「ラベル設定」「施設設定」の管理が可能',
    badgeClass: 'border-violet-200 bg-violet-50 text-violet-800',
  },
};

/**
 * Extensible Module Registry:
 * Adding a 3rd or 4th module in the future only requires adding an entry here
 * without altering the `User` Prisma model.
 */
export const MODULE_REGISTRY = {
  portal: {
    key: 'portal' as const,
    nameJa: '社内ポータル',
    levels: PORTAL_LEVELS,
    rankMap: PORTAL_LEVEL_RANK,
    metaMap: PORTAL_LEVEL_META,
  },
  shift: {
    key: 'shift' as const,
    nameJa: 'シフト管理',
    levels: SHIFT_LEVELS,
    rankMap: SHIFT_LEVEL_RANK,
    metaMap: SHIFT_LEVEL_META,
  },
} as const;

export type PermissionPresetKey =
  | 'OFFICE_ONLY'
  | 'TANTOU_HYBRID'
  | 'PORTAL_ADMIN'
  | 'SHIFT_ADMIN'
  | 'FIELD_MANAGER'
  | 'STAFF_GENERAL';

export interface PermissionPresetItem {
  key: PermissionPresetKey;
  label: string;
  shortLabel: string;
  targetAudience: string;
  badgeClass: string;
  systemRole: SystemRole;
  shift: ShiftPermissionLevel;
  portal: PortalPermissionLevel;
  isShiftManager: boolean;
  showInOfficeSchedule: boolean;
}

export const USER_PERMISSION_PRESETS: PermissionPresetItem[] = [
  {
    key: 'OFFICE_ONLY',
    label: 'フロント・事務（ポータル専用）',
    shortLabel: 'フロント・事務',
    targetAudience: '社内ポータルのみ利用し、シフト表は非表示にする事務・総務・受付スタッフ',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    systemRole: 'USER',
    shift: 'NONE',
    portal: 'ALL',
    isShiftManager: false,
    showInOfficeSchedule: true,
  },
  {
    key: 'TANTOU_HYBRID',
    label: '現場担当・事務（シフト調整＋ポータル）',
    shortLabel: '現場担当・事務',
    targetAudience: '社内ポータルの利用に加え、公開済シフトの調整・現場実績閲覧を行う担当者',
    badgeClass: 'border-teal-200 bg-teal-50 text-teal-800',
    systemRole: 'USER',
    shift: 'EDIT',
    portal: 'ALL',
    isShiftManager: false,
    showInOfficeSchedule: true,
  },
  {
    key: 'PORTAL_ADMIN',
    label: '部門管理者・部長（ポータル管理）',
    shortLabel: '部門長・ポータル管理',
    targetAudience: '掲示板・ラベル・施設の管理と事務スタッフのアカウント発行を行う部門長',
    badgeClass: 'border-violet-200 bg-violet-50 text-violet-800',
    systemRole: 'ADMIN',
    shift: 'VIEW_ALL',
    portal: 'MANAGE',
    isShiftManager: false,
    showInOfficeSchedule: true,
  },
  {
    key: 'SHIFT_ADMIN',
    label: 'シフト管理者',
    shortLabel: 'シフト管理者',
    targetAudience: '週間シフト作成・公開・スタッフ管理・現場マスタ管理・アカウント発行を行う管理者',
    badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    systemRole: 'ADMIN',
    shift: 'MANAGE',
    portal: 'ALL',
    isShiftManager: false,
    showInOfficeSchedule: true,
  },
  {
    key: 'FIELD_MANAGER',
    label: '現場マネージャー',
    shortLabel: '現場マネージャー',
    targetAudience: '実習生・特定技能チームを受け持つマネージャー（スタッフ管理の選択対象）',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    systemRole: 'USER',
    shift: 'VIEW_SELF',
    portal: 'NONE',
    isShiftManager: true,
    showInOfficeSchedule: true,
  },
  {
    key: 'STAFF_GENERAL',
    label: 'スタッフ（実習生・特定技能）',
    shortLabel: 'スタッフ（一般）',
    targetAudience: '自分のシフト・勤務時間を確認する技能実習生・特定技能スタッフ',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-700',
    systemRole: 'USER',
    shift: 'VIEW_SELF',
    portal: 'NONE',
    isShiftManager: false,
    showInOfficeSchedule: true,
  },
];

export function normalizeSystemRole(raw?: string | null): SystemRole {
  if (raw && VALID_SYSTEM_ROLES.has(raw)) {
    return raw as SystemRole;
  }
  return 'USER';
}

export function normalizeShiftLevel(raw?: string | null): ShiftPermissionLevel {
  if (raw && VALID_SHIFT_LEVELS.has(raw)) {
    return raw as ShiftPermissionLevel;
  }
  return 'NONE';
}

export function normalizePortalLevel(
  raw?: string | null
): PortalPermissionLevel {
  if (raw && VALID_PORTAL_LEVELS.has(raw)) {
    return raw as PortalPermissionLevel;
  }
  return 'NONE';
}

export function parsePortalMetaShowRow(
  metaJson: string | null | undefined,
  fallbackShowRow: boolean
): boolean {
  if (!metaJson) return fallbackShowRow;
  try {
    const parsed = JSON.parse(metaJson) as { showRow?: unknown };
    if (typeof parsed.showRow === 'boolean') {
      return parsed.showRow;
    }
  } catch {
    // ignore malformed json
  }
  return fallbackShowRow;
}

/**
 * Synchronizes legacy columns (`role`, `canEditSchedule`, `officeScheduleLevel`)
 * from modular RBAC state so additive schema stays 100% backward-compatible.
 */
export function deriveLegacyFieldsFromModular(params: {
  systemRole: SystemRole;
  shift: ShiftPermissionLevel;
  portal: PortalPermissionLevel;
  isShiftManager: boolean;
}): {
  role: LegacyUserRole;
  canEditSchedule: boolean;
  officeScheduleLevel: 'NONE' | 'SELF' | 'ALL';
} {
  const { systemRole, shift, portal, isShiftManager } = params;

  if (systemRole === 'SUPER_ADMIN') {
    return {
      role: 'SUPER_ADMIN',
      canEditSchedule: true,
      officeScheduleLevel: 'ALL',
    };
  }

  let role: LegacyUserRole = 'VIEWER';
  if (shift === 'MANAGE') {
    role = 'SCHEDULER';
  } else if (isShiftManager) {
    role = 'LEADER';
  } else if (shift === 'EDIT' || shift === 'VIEW_ALL') {
    role = 'TANTOU';
  } else {
    role = 'VIEWER';
  }

  const canEditSchedule = shift === 'MANAGE' || shift === 'EDIT';
  const officeScheduleLevel: 'NONE' | 'SELF' | 'ALL' =
    portal === 'MANAGE' || portal === 'ALL'
      ? 'ALL'
      : portal === 'SELF'
        ? 'SELF'
        : 'NONE';

  return { role, canEditSchedule, officeScheduleLevel };
}

/**
 * Derives Modular RBAC state from a DB User (with optional `modulePermissions` rows),
 * gracefully falling back to legacy `role` / `canEditSchedule` / `officeScheduleLevel`
 * if migration has not yet run on a row.
 */
export function resolveModularStateFromDbUser(dbUser: {
  role: string;
  canEditSchedule: boolean;
  officeScheduleLevel: string;
  showInOfficeSchedule: boolean;
  systemRole?: string | null;
  isShiftManager?: boolean | null;
  modulePermissions?: Array<{
    moduleKey: string;
    level: string;
    metaJson: string;
  }>;
}): {
  systemRole: SystemRole;
  isShiftManager: boolean;
  permissions: UserModulePermissionsMap;
  showInOfficeSchedule: boolean;
} {
  const isLegacySuperAdmin =
    dbUser.role === 'SUPER_ADMIN' || dbUser.systemRole === 'SUPER_ADMIN';

  const shiftRow = dbUser.modulePermissions?.find(
    (m) => m.moduleKey === 'shift'
  );
  const portalRow = dbUser.modulePermissions?.find(
    (m) => m.moduleKey === 'portal'
  );

  if (isLegacySuperAdmin) {
    const showRow = portalRow
      ? parsePortalMetaShowRow(portalRow.metaJson, dbUser.showInOfficeSchedule)
      : dbUser.showInOfficeSchedule;
    return {
      systemRole: 'SUPER_ADMIN',
      isShiftManager: Boolean(dbUser.isShiftManager),
      permissions: {
        shift: 'MANAGE',
        portal: 'MANAGE',
      },
      showInOfficeSchedule: showRow,
    };
  }

  if (shiftRow || portalRow) {
    const systemRole = normalizeSystemRole(dbUser.systemRole);
    const shift = shiftRow ? normalizeShiftLevel(shiftRow.level) : 'NONE';
    const portal = portalRow ? normalizePortalLevel(portalRow.level) : 'NONE';
    const showInOfficeSchedule = portalRow
      ? parsePortalMetaShowRow(portalRow.metaJson, dbUser.showInOfficeSchedule)
      : dbUser.showInOfficeSchedule;
    return {
      systemRole,
      isShiftManager: Boolean(dbUser.isShiftManager),
      permissions: { shift, portal },
      showInOfficeSchedule,
    };
  }

  // Fallback mapping from legacy 5-Actor model
  const legacyPortal: PortalPermissionLevel =
    dbUser.officeScheduleLevel === 'ALL'
      ? 'ALL'
      : dbUser.officeScheduleLevel === 'SELF'
        ? 'SELF'
        : 'NONE';

  if (dbUser.role === 'SCHEDULER') {
    return {
      systemRole: 'ADMIN',
      isShiftManager: false,
      permissions: { shift: 'MANAGE', portal: legacyPortal },
      showInOfficeSchedule: dbUser.showInOfficeSchedule,
    };
  }
  if (dbUser.role === 'TANTOU') {
    return {
      systemRole: 'USER',
      isShiftManager: false,
      permissions: { shift: 'EDIT', portal: legacyPortal },
      showInOfficeSchedule: dbUser.showInOfficeSchedule,
    };
  }
  if (
    dbUser.role === 'LEADER' ||
    (dbUser.role === 'VIEWER' && dbUser.canEditSchedule)
  ) {
    return {
      systemRole: 'USER',
      isShiftManager: true,
      permissions: {
        shift: dbUser.canEditSchedule ? 'EDIT' : 'VIEW_SELF',
        portal: legacyPortal,
      },
      showInOfficeSchedule: dbUser.showInOfficeSchedule,
    };
  }

  return {
    systemRole: 'USER',
    isShiftManager: false,
    permissions: { shift: 'VIEW_SELF', portal: legacyPortal },
    showInOfficeSchedule: dbUser.showInOfficeSchedule,
  };
}

export function detectMatchingPresetKey(state: {
  systemRole: SystemRole;
  shift: ShiftPermissionLevel;
  portal: PortalPermissionLevel;
  isShiftManager: boolean;
}): PermissionPresetKey | null {
  if (state.systemRole === 'SUPER_ADMIN') return null;
  for (const preset of USER_PERMISSION_PRESETS) {
    if (
      preset.systemRole === state.systemRole &&
      preset.shift === state.shift &&
      preset.portal === state.portal &&
      preset.isShiftManager === state.isShiftManager
    ) {
      return preset.key;
    }
  }
  return null;
}

/**
 * Produces a concise, 100% Japanese summary badge for AppHeader, User Table, and Portal Member Row.
 */
export function resolveUserSummaryBadge(state: {
  systemRole: SystemRole;
  shift: ShiftPermissionLevel;
  portal: PortalPermissionLevel;
  isShiftManager: boolean;
}): {
  label: string;
  shortLabel: string;
  badgeClass: string;
} {
  if (state.systemRole === 'SUPER_ADMIN') {
    return {
      label: '最高管理者',
      shortLabel: '最高管理者',
      badgeClass: 'border-rose-200 bg-rose-50 text-rose-700',
    };
  }
  if (state.shift === 'MANAGE' && state.portal === 'MANAGE') {
    return {
      label: '統括管理者',
      shortLabel: '統括管理',
      badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    };
  }
  if (state.portal === 'MANAGE') {
    return {
      label: '部門管理者（ポータル管理）',
      shortLabel: '部門長',
      badgeClass: 'border-violet-200 bg-violet-50 text-violet-800',
    };
  }
  if (state.shift === 'MANAGE') {
    return {
      label: 'シフト管理者',
      shortLabel: 'シフト管理',
      badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    };
  }
  if (state.isShiftManager) {
    return state.shift === 'EDIT'
      ? {
          label: '現場マネージャー（調整可）',
          shortLabel: 'マネージャー',
          badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
        }
      : {
          label: '現場マネージャー',
          shortLabel: 'マネージャー',
          badgeClass: 'border-sky-200 bg-sky-50 text-sky-700',
        };
  }
  if (state.shift === 'NONE' && state.portal !== 'NONE') {
    return {
      label: 'フロント・事務（ポータル専用）',
      shortLabel: 'フロント・事務',
      badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    };
  }
  if (state.shift === 'EDIT') {
    return {
      label: '現場担当・事務',
      shortLabel: '現場担当',
      badgeClass: 'border-teal-200 bg-teal-50 text-teal-800',
    };
  }
  if (state.shift === 'VIEW_ALL') {
    return {
      label: '社内スタッフ（閲覧）',
      shortLabel: '社内閲覧',
      badgeClass: 'border-sky-200 bg-sky-50 text-sky-700',
    };
  }
  if (state.systemRole === 'ADMIN') {
    return {
      label: '部門管理者',
      shortLabel: '部門管理',
      badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    };
  }
  return {
    label: 'スタッフ（一般）',
    shortLabel: 'スタッフ',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-600',
  };
}
