import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import {
  formatSystemAccountLoginId,
  normalizeLoginName,
  normalizeLoginNameKey,
  parseSystemAccountSeq,
} from '@/lib/employee-code';
import {
  assertLoginNameAvailable,
  canActorManageTargetAccount,
  canManageUsers,
  generateInitialPassword,
  getCurrentUser,
  isSuperAdmin,
  validatePermissionAssignment,
} from '@/lib/auth';
import {
  deriveLegacyFieldsFromModular,
  detectMatchingPresetKey,
  normalizePortalLevel,
  normalizeShiftLevel,
  normalizeSystemRole,
  PortalPermissionLevel,
  resolveModularStateFromDbUser,
  resolveUserSummaryBadge,
  SHIFT_LEVEL_RANK,
  ShiftPermissionLevel,
  SYSTEM_ROLE_RANK,
  SystemRole,
  USER_PERMISSION_PRESETS,
  VALID_PORTAL_LEVELS,
  VALID_SHIFT_LEVELS,
  VALID_SYSTEM_ROLES,
} from '@/lib/permissions/registry';

const SYSTEM_ACCOUNT_SEQ_KEY = 'system_account_s_seq';

async function computeNextSystemAccountSeq(
  db: Prisma.TransactionClient | typeof prisma
): Promise<{ nextSeq: number; nextLoginId: string }> {
  const [sUsers, seqConfig] = await Promise.all([
    db.user.findMany({
      where: { loginId: { startsWith: 'S' } },
      select: { loginId: true },
    }),
    db.systemConfig.findUnique({
      where: { key: SYSTEM_ACCOUNT_SEQ_KEY },
    }),
  ]);

  let maxDbSeq = 0;
  const existingLoginIds = new Set<string>();
  for (const u of sUsers) {
    existingLoginIds.add(u.loginId);
    const parsed = parseSystemAccountSeq(u.loginId);
    if (parsed !== null && parsed > maxDbSeq) {
      maxDbSeq = parsed;
    }
  }

  const savedSeq = seqConfig?.valueJson
    ? parseInt(seqConfig.valueJson, 10) || 0
    : 0;
  let nextSeq = Math.max(maxDbSeq, savedSeq) + 1;
  while (existingLoginIds.has(formatSystemAccountLoginId(nextSeq))) {
    nextSeq += 1;
  }

  return {
    nextSeq,
    nextLoginId: formatSystemAccountLoginId(nextSeq),
  };
}

function formatUserResponseRow(
  u: {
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
    initialPassword: string | null;
    isActive: boolean;
    employeeId: string | null;
    createdAt: Date;
    employee?: {
      id: string;
      employeeCode: string;
      fullName: string;
      category: string;
      managerName: string;
      status: string;
    } | null;
    modulePermissions?: Array<{
      moduleKey: string;
      level: string;
      metaJson: string;
    }>;
  },
  actor: Awaited<ReturnType<typeof getCurrentUser>>
) {
  const modular = resolveModularStateFromDbUser(u);
  const syncedLegacy = deriveLegacyFieldsFromModular({
    systemRole: modular.systemRole,
    shift: modular.permissions.shift,
    portal: modular.permissions.portal,
    isShiftManager: modular.isShiftManager,
  });
  const presetKey = detectMatchingPresetKey({
    systemRole: modular.systemRole,
    shift: modular.permissions.shift,
    portal: modular.permissions.portal,
    isShiftManager: modular.isShiftManager,
  });
  const summaryBadge = resolveUserSummaryBadge({
    systemRole: modular.systemRole,
    shift: modular.permissions.shift,
    portal: modular.permissions.portal,
    isShiftManager: modular.isShiftManager,
  });
  const canManage = canActorManageTargetAccount(actor, {
    id: u.id,
    systemRole: modular.systemRole,
    shift: modular.permissions.shift,
    portal: modular.permissions.portal,
    isShiftManager: modular.isShiftManager,
  });

  return {
    id: u.id,
    loginId: u.loginId,
    loginName: u.loginName ?? null,
    name: u.name,
    systemRole: modular.systemRole,
    isShiftManager: modular.isShiftManager,
    permissions: modular.permissions,
    presetKey,
    summaryBadge,
    canManage,
    role: syncedLegacy.role,
    canEditSchedule: syncedLegacy.canEditSchedule,
    officeScheduleLevel: modular.permissions.portal,
    showInOfficeSchedule: modular.showInOfficeSchedule,
    mustChangePassword: u.mustChangePassword,
    initialPassword: canManage ? u.initialPassword : null,
    isActive: u.isActive,
    employeeId: u.employeeId,
    employee: u.employee ?? null,
    createdAt: u.createdAt,
  };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!canManageUsers(user)) {
    return NextResponse.json(
      { error: 'この操作を行う権限がありません。' },
      { status: 403 }
    );
  }

  const users = await prisma.user.findMany({
    include: {
      modulePermissions: true,
      employee: {
        select: {
          id: true,
          employeeCode: true,
          fullName: true,
          category: true,
          managerName: true,
          status: true,
        },
      },
    },
    orderBy: [{ loginId: 'asc' }],
  });

  const formatted = users
    .map((u) => formatUserResponseRow(u, user))
    .sort((a, b) => {
      const sysDiff =
        SYSTEM_ROLE_RANK[b.systemRole] - SYSTEM_ROLE_RANK[a.systemRole];
      if (sysDiff !== 0) return sysDiff;
      const officeFirstA = a.employeeId ? 1 : 0;
      const officeFirstB = b.employeeId ? 1 : 0;
      if (officeFirstA !== officeFirstB) return officeFirstA - officeFirstB;
      const shiftDiff =
        SHIFT_LEVEL_RANK[b.permissions.shift] -
        SHIFT_LEVEL_RANK[a.permissions.shift];
      if (shiftDiff !== 0) return shiftDiff;
      return a.loginId.localeCompare(b.loginId, 'ja');
    });

  const { nextLoginId } = await computeNextSystemAccountSeq(prisma);

  return NextResponse.json({ users: formatted, nextLoginId });
}

export async function POST(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!canManageUsers(currentUser)) {
      return NextResponse.json(
        { error: 'アカウント作成は管理者のみ実行可能です。' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      name?: string;
      loginName?: string;
      presetKey?: string;
      systemRole?: string;
      shiftLevel?: string;
      portalLevel?: string;
      isShiftManager?: boolean;
      // Legacy fallback fields
      role?: string;
      canEditSchedule?: boolean;
      officeScheduleLevel?: string;
      showInOfficeSchedule?: boolean;
      customPassword?: string;
    };

    const name = (body.name || '').trim();
    if (!name) {
      return NextResponse.json(
        { error: '氏名・表示名を入力してください。' },
        { status: 400 }
      );
    }

    const parsedLoginName = normalizeLoginName(body.loginName);
    if (parsedLoginName.error) {
      return NextResponse.json(
        { error: parsedLoginName.error },
        { status: 400 }
      );
    }
    const loginNameConflict = await assertLoginNameAvailable(
      prisma,
      parsedLoginName.loginNameKey
    );
    if (loginNameConflict) {
      return NextResponse.json({ error: loginNameConflict }, { status: 400 });
    }

    const matchedPreset = body.presetKey
      ? USER_PERMISSION_PRESETS.find((p) => p.key === body.presetKey)
      : undefined;

    let systemRole: SystemRole = matchedPreset?.systemRole ?? 'USER';
    let shiftLevel: ShiftPermissionLevel = matchedPreset?.shift ?? 'NONE';
    let portalLevel: PortalPermissionLevel = matchedPreset?.portal ?? 'ALL';
    let isShiftManager: boolean = matchedPreset?.isShiftManager ?? false;

    if (!matchedPreset && body.role && !body.shiftLevel && !body.portalLevel) {
      // Legacy API payload compatibility
      const mapped = resolveModularStateFromDbUser({
        role: body.role,
        canEditSchedule: Boolean(body.canEditSchedule),
        officeScheduleLevel: body.officeScheduleLevel || 'ALL',
        showInOfficeSchedule:
          typeof body.showInOfficeSchedule === 'boolean'
            ? body.showInOfficeSchedule
            : true,
      });
      systemRole = mapped.systemRole;
      shiftLevel = mapped.permissions.shift;
      portalLevel = mapped.permissions.portal;
      isShiftManager = mapped.isShiftManager;
    }

    if (typeof body.systemRole === 'string') {
      if (!VALID_SYSTEM_ROLES.has(body.systemRole)) {
        return NextResponse.json(
          { error: '指定されたアカウント管理権限が不正です。' },
          { status: 400 }
        );
      }
      systemRole = normalizeSystemRole(body.systemRole);
    }

    if (typeof body.shiftLevel === 'string') {
      if (!VALID_SHIFT_LEVELS.has(body.shiftLevel)) {
        return NextResponse.json(
          { error: '指定されたシフト管理権限が不正です。' },
          { status: 400 }
        );
      }
      shiftLevel = normalizeShiftLevel(body.shiftLevel);
    }

    if (typeof body.portalLevel === 'string') {
      if (!VALID_PORTAL_LEVELS.has(body.portalLevel)) {
        return NextResponse.json(
          { error: '指定された社内ポータル権限が不正です。' },
          { status: 400 }
        );
      }
      portalLevel = normalizePortalLevel(body.portalLevel);
    } else if (typeof body.officeScheduleLevel === 'string') {
      if (VALID_PORTAL_LEVELS.has(body.officeScheduleLevel)) {
        portalLevel = normalizePortalLevel(body.officeScheduleLevel);
      }
    }

    if (typeof body.isShiftManager === 'boolean') {
      isShiftManager = body.isShiftManager;
    }

    if (systemRole === 'SUPER_ADMIN') {
      shiftLevel = 'MANAGE';
      portalLevel = 'MANAGE';
    }

    const validationError = validatePermissionAssignment(currentUser, {
      systemRole,
      shift: shiftLevel,
      portal: portalLevel,
      isShiftManager,
    });
    if (validationError) {
      return NextResponse.json({ error: validationError }, { status: 403 });
    }

    const showInOfficeSchedule =
      typeof body.showInOfficeSchedule === 'boolean'
        ? body.showInOfficeSchedule
        : matchedPreset?.showInOfficeSchedule ?? true;

    const syncedLegacy = deriveLegacyFieldsFromModular({
      systemRole,
      shift: shiftLevel,
      portal: portalLevel,
      isShiftManager,
    });

    let createdFullUser: Parameters<typeof formatUserResponseRow>[0] | null =
      null;
    let nextAvailableLoginId = 'S00001';

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const result = await prisma.$transaction(async (tx) => {
          if (parsedLoginName.loginNameKey) {
            const conflict = await assertLoginNameAvailable(
              tx,
              parsedLoginName.loginNameKey
            );
            if (conflict) {
              return { conflict, created: null, followingLoginId: '' };
            }
          }
          const { nextSeq, nextLoginId } = await computeNextSystemAccountSeq(
            tx
          );
          const initPass =
            body.customPassword && body.customPassword.trim().length >= 6
              ? body.customPassword.trim()
              : generateInitialPassword(nextLoginId);
          const passwordHash = await bcrypt.hash(initPass, 10);

          await tx.systemConfig.upsert({
            where: { key: SYSTEM_ACCOUNT_SEQ_KEY },
            update: { valueJson: String(nextSeq) },
            create: {
              key: SYSTEM_ACCOUNT_SEQ_KEY,
              valueJson: String(nextSeq),
            },
          });

          const created = await tx.user.create({
            data: {
              loginId: nextLoginId,
              loginName: parsedLoginName.loginName,
              loginNameKey: parsedLoginName.loginNameKey,
              name,
              systemRole,
              isShiftManager,
              role: syncedLegacy.role,
              canEditSchedule: syncedLegacy.canEditSchedule,
              officeScheduleLevel: syncedLegacy.officeScheduleLevel,
              showInOfficeSchedule,
              passwordHash,
              initialPassword: initPass,
              mustChangePassword: true,
              isActive: true,
              modulePermissions: {
                create: [
                  {
                    moduleKey: 'shift',
                    level: shiftLevel,
                    metaJson: '{}',
                  },
                  {
                    moduleKey: 'portal',
                    level: portalLevel,
                    metaJson: JSON.stringify({ showRow: showInOfficeSchedule }),
                  },
                ],
              },
            },
            include: {
              modulePermissions: true,
            },
          });

          return {
            conflict: null as string | null,
            created,
            followingLoginId: formatSystemAccountLoginId(nextSeq + 1),
          };
        });

        if (result.conflict || !result.created) {
          return NextResponse.json(
            {
              error:
                result.conflict ??
                '指定されたログイン名は既に他のアカウントで使用されています。',
            },
            { status: 400 }
          );
        }

        createdFullUser = result.created;
        nextAvailableLoginId = result.followingLoginId;
        break;
      } catch (txErr) {
        if (
          txErr instanceof Prisma.PrismaClientKnownRequestError &&
          txErr.code === 'P2002'
        ) {
          const targets = Array.isArray(txErr.meta?.target)
            ? txErr.meta.target.map(String)
            : [String(txErr.meta?.target || '')];
          if (targets.some((t) => t.includes('loginNameKey'))) {
            return NextResponse.json(
              {
                error:
                  '指定されたログイン名は既に他のアカウントで使用されています。',
              },
              { status: 400 }
            );
          }
          if (attempt < 2) {
            continue;
          }
        }
        throw txErr;
      }
    }

    if (!createdFullUser) {
      return NextResponse.json(
        { error: 'ログインIDの自動採番に失敗しました。再度お試しください。' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      user: formatUserResponseRow(createdFullUser, currentUser),
      nextLoginId: nextAvailableLoginId,
    });
  } catch (err) {
    console.error('Create user error:', err);
    return NextResponse.json(
      { error: 'ユーザー作成中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!canManageUsers(currentUser)) {
      return NextResponse.json(
        { error: 'アカウント情報の更新は管理者のみ実行可能です。' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      id?: string;
      name?: string;
      loginName?: string | null;
      presetKey?: string;
      systemRole?: string;
      shiftLevel?: string;
      portalLevel?: string;
      isShiftManager?: boolean;
      // Legacy fallback fields
      role?: string;
      canEditSchedule?: boolean;
      officeScheduleLevel?: string;
      showInOfficeSchedule?: boolean;
      isActive?: boolean;
      resetPassword?: boolean;
    };

    if (!body.id) {
      return NextResponse.json(
        { error: '対象ユーザーIDが指定されていません。' },
        { status: 400 }
      );
    }

    const target = await prisma.user.findUnique({
      where: { id: body.id },
      include: { modulePermissions: true },
    });
    if (!target) {
      return NextResponse.json(
        { error: '対象ユーザーが見つかりません。' },
        { status: 404 }
      );
    }

    const existingModular = resolveModularStateFromDbUser(target);

    if (
      !canActorManageTargetAccount(currentUser, {
        id: target.id,
        systemRole: existingModular.systemRole,
        shift: existingModular.permissions.shift,
        portal: existingModular.permissions.portal,
        isShiftManager: existingModular.isShiftManager,
      })
    ) {
      return NextResponse.json(
        {
          error:
            '上位または他部門の権限を保有するアカウントは変更できません。',
        },
        { status: 403 }
      );
    }

    let loginNamePatch:
      | { loginName: string | null; loginNameKey: string | null }
      | undefined = undefined;
    if (body.loginName !== undefined) {
      const parsedLoginName = normalizeLoginName(body.loginName, {
        allowNumericLoginId: target.employeeId ? target.loginId : null,
      });
      if (parsedLoginName.error) {
        return NextResponse.json(
          { error: parsedLoginName.error },
          { status: 400 }
        );
      }
      const resolvedLoginName =
        target.employeeId !== null && parsedLoginName.loginName === null
          ? target.loginId
          : parsedLoginName.loginName;
      const resolvedLoginNameKey =
        target.employeeId !== null && parsedLoginName.loginNameKey === null
          ? normalizeLoginNameKey(target.loginId)
          : parsedLoginName.loginNameKey;

      const loginNameConflict = await assertLoginNameAvailable(
        prisma,
        resolvedLoginNameKey,
        target.id
      );
      if (loginNameConflict) {
        return NextResponse.json({ error: loginNameConflict }, { status: 400 });
      }
      loginNamePatch = {
        loginName: resolvedLoginName,
        loginNameKey: resolvedLoginNameKey,
      };
    }

    const matchedPreset = body.presetKey
      ? USER_PERMISSION_PRESETS.find((p) => p.key === body.presetKey)
      : undefined;

    let nextSystemRole: SystemRole =
      matchedPreset?.systemRole ?? existingModular.systemRole;
    let nextShift: ShiftPermissionLevel =
      matchedPreset?.shift ?? existingModular.permissions.shift;
    let nextPortal: PortalPermissionLevel =
      matchedPreset?.portal ?? existingModular.permissions.portal;
    let nextIsShiftManager: boolean =
      matchedPreset?.isShiftManager ?? existingModular.isShiftManager;
    let nextShowRow: boolean = existingModular.showInOfficeSchedule;

    // Support legacy `role` payload if passed without modular fields
    if (
      !matchedPreset &&
      body.role &&
      body.shiftLevel === undefined &&
      body.systemRole === undefined
    ) {
      const legacyMapped = resolveModularStateFromDbUser({
        role: body.role,
        canEditSchedule:
          typeof body.canEditSchedule === 'boolean'
            ? body.canEditSchedule
            : target.canEditSchedule,
        officeScheduleLevel:
          body.officeScheduleLevel || existingModular.permissions.portal,
        showInOfficeSchedule: existingModular.showInOfficeSchedule,
      });
      nextSystemRole = legacyMapped.systemRole;
      nextShift = legacyMapped.permissions.shift;
      nextIsShiftManager = legacyMapped.isShiftManager;
      if (body.role === 'SUPER_ADMIN') {
        nextPortal = 'MANAGE';
      }
    }

    if (typeof body.systemRole === 'string') {
      if (!VALID_SYSTEM_ROLES.has(body.systemRole)) {
        return NextResponse.json(
          { error: '指定されたアカウント管理権限が不正です。' },
          { status: 400 }
        );
      }
      nextSystemRole = normalizeSystemRole(body.systemRole);
    }

    if (typeof body.shiftLevel === 'string') {
      if (!VALID_SHIFT_LEVELS.has(body.shiftLevel)) {
        return NextResponse.json(
          { error: '指定されたシフト管理権限が不正です。' },
          { status: 400 }
        );
      }
      nextShift = normalizeShiftLevel(body.shiftLevel);
    }

    if (typeof body.portalLevel === 'string') {
      if (!VALID_PORTAL_LEVELS.has(body.portalLevel)) {
        return NextResponse.json(
          { error: '指定された社内ポータル権限が不正です。' },
          { status: 400 }
        );
      }
      nextPortal = normalizePortalLevel(body.portalLevel);
    } else if (
      typeof body.officeScheduleLevel === 'string' &&
      VALID_PORTAL_LEVELS.has(body.officeScheduleLevel)
    ) {
      nextPortal = normalizePortalLevel(body.officeScheduleLevel);
    }

    if (typeof body.isShiftManager === 'boolean') {
      nextIsShiftManager = body.isShiftManager;
    }

    // Prevent self-demotion from SUPER_ADMIN so system never loses its super admin
    if (
      target.id === currentUser?.id &&
      isSuperAdmin(currentUser) &&
      nextSystemRole !== 'SUPER_ADMIN'
    ) {
      return NextResponse.json(
        { error: '自分自身の「最高管理者」権限を解除することはできません。' },
        { status: 400 }
      );
    }

    if (nextSystemRole === 'SUPER_ADMIN') {
      nextShift = 'MANAGE';
      nextPortal = 'MANAGE';
    }

    const validationError = validatePermissionAssignment(currentUser, {
      systemRole: nextSystemRole,
      shift: nextShift,
      portal: nextPortal,
      isShiftManager: nextIsShiftManager,
    });
    if (validationError) {
      return NextResponse.json({ error: validationError }, { status: 403 });
    }

    if (typeof body.showInOfficeSchedule === 'boolean') {
      nextShowRow = body.showInOfficeSchedule;
    } else if (
      existingModular.permissions.portal === 'NONE' &&
      nextPortal !== 'NONE'
    ) {
      nextShowRow = true;
    }

    if (typeof body.isActive === 'boolean') {
      if (target.id === currentUser?.id && !body.isActive) {
        return NextResponse.json(
          { error: '自分自身のアカウントを停止することはできません。' },
          { status: 400 }
        );
      }
    }

    const syncedLegacy = deriveLegacyFieldsFromModular({
      systemRole: nextSystemRole,
      shift: nextShift,
      portal: nextPortal,
      isShiftManager: nextIsShiftManager,
    });

    const passwordPatch: {
      passwordHash?: string;
      initialPassword?: string;
      mustChangePassword?: boolean;
    } = {};
    if (body.resetPassword) {
      const newInitPass = generateInitialPassword(target.loginId);
      passwordPatch.passwordHash = await bcrypt.hash(newInitPass, 10);
      passwordPatch.initialPassword = newInitPass;
      passwordPatch.mustChangePassword = true;
    }

    const txResult = await prisma.$transaction(async (tx) => {
      if (loginNamePatch?.loginNameKey) {
        const conflict = await assertLoginNameAvailable(
          tx,
          loginNamePatch.loginNameKey,
          target.id
        );
        if (conflict) {
          return { conflict, usr: null };
        }
      }

      await tx.userModulePermission.upsert({
        where: {
          userId_moduleKey: { userId: target.id, moduleKey: 'shift' },
        },
        update: { level: nextShift },
        create: {
          userId: target.id,
          moduleKey: 'shift',
          level: nextShift,
          metaJson: '{}',
        },
      });

      await tx.userModulePermission.upsert({
        where: {
          userId_moduleKey: { userId: target.id, moduleKey: 'portal' },
        },
        update: {
          level: nextPortal,
          metaJson: JSON.stringify({ showRow: nextShowRow }),
        },
        create: {
          userId: target.id,
          moduleKey: 'portal',
          level: nextPortal,
          metaJson: JSON.stringify({ showRow: nextShowRow }),
        },
      });

      const usr = await tx.user.update({
        where: { id: target.id },
        data: {
          ...(typeof body.name === 'string' && body.name.trim()
            ? { name: body.name.trim() }
            : {}),
          ...(loginNamePatch ?? {}),
          systemRole: nextSystemRole,
          isShiftManager: nextIsShiftManager,
          role: syncedLegacy.role,
          canEditSchedule: syncedLegacy.canEditSchedule,
          officeScheduleLevel: syncedLegacy.officeScheduleLevel,
          showInOfficeSchedule: nextShowRow,
          ...(typeof body.isActive === 'boolean'
            ? { isActive: body.isActive }
            : {}),
          ...passwordPatch,
        },
        include: {
          modulePermissions: true,
          employee: {
            select: {
              id: true,
              employeeCode: true,
              fullName: true,
              category: true,
              managerName: true,
              status: true,
            },
          },
        },
      });

      if (!nextIsShiftManager) {
        await tx.employee.updateMany({
          where: { managerUserId: usr.id },
          data: { managerUserId: null, managerName: '' },
        });
      } else if (usr.name !== target.name) {
        await tx.employee.updateMany({
          where: { managerUserId: usr.id },
          data: { managerName: usr.name },
        });
      }

      return { conflict: null as string | null, usr };
    });

    if (txResult.conflict || !txResult.usr) {
      return NextResponse.json(
        {
          error:
            txResult.conflict ??
            '指定されたログイン名は既に他のアカウントで使用されています。',
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      user: formatUserResponseRow(txResult.usr, currentUser),
    });
  } catch (err) {
    console.error('Update user error:', err);
    return NextResponse.json(
      { error: 'ユーザー更新中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!canManageUsers(currentUser)) {
      return NextResponse.json(
        { error: 'アカウント削除の権限がありません。' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json(
        { error: '対象アカウントIDが指定されていません。' },
        { status: 400 }
      );
    }

    if (id === currentUser?.id) {
      return NextResponse.json(
        { error: '自分自身のアカウントは削除できません。' },
        { status: 400 }
      );
    }

    const target = await prisma.user.findUnique({
      where: { id },
      include: { modulePermissions: true },
    });
    if (!target) {
      return NextResponse.json(
        { error: '対象アカウントが見つかりません。' },
        { status: 404 }
      );
    }

    const existingModular = resolveModularStateFromDbUser(target);
    if (
      !canActorManageTargetAccount(currentUser, {
        id: target.id,
        systemRole: existingModular.systemRole,
        shift: existingModular.permissions.shift,
        portal: existingModular.permissions.portal,
        isShiftManager: existingModular.isShiftManager,
      })
    ) {
      return NextResponse.json(
        { error: '上位または他部門の権限を保有するアカウントは削除できません。' },
        { status: 403 }
      );
    }

    await prisma.$transaction(async (tx) => {
      // Clean up orphan OfficeEvents where the deleted user was the sole attendee
      const userAttendances = await tx.officeEventAttendee.findMany({
        where: { userId: id },
        select: {
          eventId: true,
          event: {
            select: {
              id: true,
              date: true,
              endDate: true,
              title: true,
              isPublic: true,
              _count: { select: { attendees: true } },
            },
          },
        },
      });

      const orphanEvents = userAttendances
        .map((a) => a.event)
        .filter((ev) => ev._count.attendees <= 1);

      if (orphanEvents.length > 0) {
        await tx.officeEvent.deleteMany({
          where: { id: { in: orphanEvents.map((e) => e.id) } },
        });
        await tx.officeEventChangeLog.create({
          data: {
            eventId: null,
            actionType: 'DELETE',
            eventDateSummary: `${orphanEvents.length}件`,
            eventTitle: 'アカウント削除に伴う単独予定の自動整理',
            attendeeNames: target.name,
            changedByUserId: currentUser?.id || null,
            changedByName: currentUser?.name || '',
            detailNote: `アカウント「${target.name}（${target.loginId}）」削除により単独予定を自動削除`,
          },
        });
      }

      await tx.user.delete({ where: { id } });
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Delete user error:', err);
    return NextResponse.json(
      { error: 'アカウント削除中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
