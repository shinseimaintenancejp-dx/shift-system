import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import {
  formatSystemAccountLoginId,
  parseSystemAccountSeq,
} from '@/lib/employee-code';
import {
  canManageTargetRole,
  computeEffectiveCanEditSchedule,
  generateInitialPassword,
  getCurrentUser,
  isManagementUser,
  UserRole,
} from '@/lib/auth';

const SYSTEM_ACCOUNT_SEQ_KEY = 'system_account_s_seq';

const ROLE_ORDER: Record<string, number> = {
  SUPER_ADMIN: 1,
  SCHEDULER: 2,
  TANTOU: 3,
  LEADER: 4,
  VIEWER: 5,
};

const VALID_ROLES = new Set<string>([
  'SUPER_ADMIN',
  'SCHEDULER',
  'TANTOU',
  'LEADER',
  'VIEWER',
]);

function normalizeUserRole(role: string, canEditSchedule: boolean): UserRole {
  if (role === 'VIEWER' && canEditSchedule) {
    return 'LEADER';
  }
  if (VALID_ROLES.has(role)) {
    return role as UserRole;
  }
  return 'VIEWER';
}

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

export async function GET() {
  const user = await getCurrentUser();
  if (!isManagementUser(user)) {
    return NextResponse.json(
      { error: 'この操作を行う権限がありません。' },
      { status: 403 }
    );
  }

  const users = await prisma.user.findMany({
    include: {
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
    .map((u) => {
      const normalizedRole = normalizeUserRole(u.role, u.canEditSchedule);
      const effectiveCanEdit = computeEffectiveCanEditSchedule(
        normalizedRole,
        u.canEditSchedule
      );
      return {
        id: u.id,
        loginId: u.loginId,
        name: u.name,
        role: normalizedRole,
        canEditSchedule: effectiveCanEdit,
        mustChangePassword: u.mustChangePassword,
        initialPassword: u.initialPassword,
        isActive: u.isActive,
        employeeId: u.employeeId,
        employee: u.employee,
        createdAt: u.createdAt,
      };
    })
    .sort((a, b) => {
      const ra = ROLE_ORDER[a.role] ?? 99;
      const rb = ROLE_ORDER[b.role] ?? 99;
      if (ra !== rb) return ra - rb;
      return a.loginId.localeCompare(b.loginId, 'ja');
    });

  const { nextLoginId } = await computeNextSystemAccountSeq(prisma);

  return NextResponse.json({ users: formatted, nextLoginId });
}

export async function POST(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!isManagementUser(currentUser)) {
      return NextResponse.json(
        { error: 'アカウント作成は管理者のみ実行可能です。' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      name?: string;
      role?: string;
      canEditSchedule?: boolean;
      customPassword?: string;
    };

    const name = (body.name || '').trim();
    const role = (body.role || 'TANTOU').trim();

    if (!name) {
      return NextResponse.json(
        { error: '氏名・表示名を入力してください。' },
        { status: 400 }
      );
    }

    if (!VALID_ROLES.has(role)) {
      return NextResponse.json(
        { error: '指定された権限ロールが不正です。' },
        { status: 400 }
      );
    }

    if (!canManageTargetRole(currentUser, role)) {
      return NextResponse.json(
        {
          error:
            'シフト管理者は「現場担当・事務」「マネージャー」「スタッフ（一般）」のアカウントのみ作成可能です。',
        },
        { status: 403 }
      );
    }

    // Compute schedule edit flag according to 5-Actor rules:
    // - SUPER_ADMIN / SCHEDULER / TANTOU: always true
    // - LEADER: default false (view by default), true if explicitly enabled
    // - VIEWER: always false (strictly view-only)
    const canEditSchedule = computeEffectiveCanEditSchedule(
      role,
      role === 'LEADER' ? Boolean(body.canEditSchedule) : false
    );

    let createdUser: {
      id: string;
      loginId: string;
      name: string;
      role: string;
      canEditSchedule: boolean;
      mustChangePassword: boolean;
      initialPassword: string | null;
      isActive: boolean;
    } | null = null;
    let nextAvailableLoginId = 'S00001';

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const result = await prisma.$transaction(async (tx) => {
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
              name,
              role,
              canEditSchedule,
              passwordHash,
              initialPassword: initPass,
              mustChangePassword: true,
              isActive: true,
            },
          });

          return {
            created,
            followingLoginId: formatSystemAccountLoginId(nextSeq + 1),
          };
        });

        createdUser = result.created;
        nextAvailableLoginId = result.followingLoginId;
        break;
      } catch (txErr) {
        if (
          txErr instanceof Prisma.PrismaClientKnownRequestError &&
          txErr.code === 'P2002' &&
          attempt < 2
        ) {
          continue;
        }
        throw txErr;
      }
    }

    if (!createdUser) {
      return NextResponse.json(
        { error: 'ログインIDの自動採番に失敗しました。再度お試しください。' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      user: {
        id: createdUser.id,
        loginId: createdUser.loginId,
        name: createdUser.name,
        role: createdUser.role,
        canEditSchedule: createdUser.canEditSchedule,
        mustChangePassword: createdUser.mustChangePassword,
        initialPassword: createdUser.initialPassword,
        isActive: createdUser.isActive,
      },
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
    if (!isManagementUser(currentUser)) {
      return NextResponse.json(
        { error: 'アカウント情報の更新は管理者のみ実行可能です。' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      id?: string;
      name?: string;
      role?: string;
      canEditSchedule?: boolean;
      isActive?: boolean;
      resetPassword?: boolean;
    };

    if (!body.id) {
      return NextResponse.json(
        { error: '対象ユーザーIDが指定されていません。' },
        { status: 400 }
      );
    }

    const target = await prisma.user.findUnique({ where: { id: body.id } });
    if (!target) {
      return NextResponse.json(
        { error: '対象ユーザーが見つかりません。' },
        { status: 404 }
      );
    }

    const currentTargetRole = normalizeUserRole(
      target.role,
      target.canEditSchedule
    );

    // Prevent Actor 4 (SCHEDULER) from modifying Actor 4 (SCHEDULER) or Actor 5 (SUPER_ADMIN)
    if (!canManageTargetRole(currentUser, currentTargetRole)) {
      return NextResponse.json(
        {
          error:
            '上位または同位権限（最高管理者・シフト管理者）のアカウントは変更できません。',
        },
        { status: 403 }
      );
    }

    const updateData: Record<string, unknown> = {};
    if (typeof body.name === 'string' && body.name.trim()) {
      updateData.name = body.name.trim();
    }

    let nextRole: UserRole = currentTargetRole;
    if (typeof body.role === 'string' && VALID_ROLES.has(body.role)) {
      if (!canManageTargetRole(currentUser, body.role)) {
        return NextResponse.json(
          {
            error:
              'シフト管理者は「現場担当・事務」「マネージャー」「スタッフ（一般）」へのみロール変更が可能です。',
          },
          { status: 403 }
        );
      }
      nextRole = body.role as UserRole;
      updateData.role = nextRole;
    }

    // Determine canEditSchedule based on nextRole and body.canEditSchedule
    if (
      nextRole === 'SUPER_ADMIN' ||
      nextRole === 'SCHEDULER' ||
      nextRole === 'TANTOU'
    ) {
      updateData.canEditSchedule = true;
    } else if (nextRole === 'VIEWER') {
      // Actor 1 is strictly view-only
      updateData.canEditSchedule = false;
    } else if (nextRole === 'LEADER') {
      // Actor 2: default is false (view-only) when newly changed to LEADER unless explicitly passed
      if (typeof body.canEditSchedule === 'boolean') {
        updateData.canEditSchedule = body.canEditSchedule;
      } else if (currentTargetRole !== 'LEADER') {
        updateData.canEditSchedule = false;
      } else {
        updateData.role = 'LEADER';
      }
    }

    if (typeof body.isActive === 'boolean') {
      if (target.id === currentUser?.id && !body.isActive) {
        return NextResponse.json(
          { error: '自分自身のアカウントを停止することはできません。' },
          { status: 400 }
        );
      }
      updateData.isActive = body.isActive;
    }

    if (body.resetPassword) {
      const newInitPass = generateInitialPassword(target.loginId);
      updateData.passwordHash = await bcrypt.hash(newInitPass, 10);
      updateData.initialPassword = newInitPass;
      updateData.mustChangePassword = true;
    }

    const updated = await prisma.user.update({
      where: { id: body.id },
      data: updateData,
    });

    const updatedNormalizedRole = normalizeUserRole(
      updated.role,
      updated.canEditSchedule
    );
    if (updatedNormalizedRole !== 'LEADER') {
      await prisma.employee.updateMany({
        where: { managerUserId: updated.id },
        data: { managerUserId: null, managerName: '' },
      });
    } else if (updated.name !== target.name) {
      await prisma.employee.updateMany({
        where: { managerUserId: updated.id },
        data: { managerName: updated.name },
      });
    }

    return NextResponse.json({
      user: {
        id: updated.id,
        loginId: updated.loginId,
        name: updated.name,
        role: updated.role,
        canEditSchedule: computeEffectiveCanEditSchedule(
          updated.role,
          updated.canEditSchedule
        ),
        mustChangePassword: updated.mustChangePassword,
        initialPassword: updated.initialPassword,
        isActive: updated.isActive,
      },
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
    if (!isManagementUser(currentUser)) {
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

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) {
      return NextResponse.json(
        { error: '対象アカウントが見つかりません。' },
        { status: 404 }
      );
    }

    const targetRole = normalizeUserRole(target.role, target.canEditSchedule);
    if (!canManageTargetRole(currentUser, targetRole)) {
      return NextResponse.json(
        { error: '上位権限のアカウントは削除できません。' },
        { status: 403 }
      );
    }

    await prisma.user.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Delete user error:', err);
    return NextResponse.json(
      { error: 'アカウント削除中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
