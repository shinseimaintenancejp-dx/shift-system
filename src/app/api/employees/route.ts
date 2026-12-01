import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import {
  assertLoginNameAvailable,
  canManageShift,
  generateInitialPassword,
  getCurrentUser,
} from '@/lib/auth';
import {
  deriveLegacyFieldsFromModular,
  resolveModularStateFromDbUser,
} from '@/lib/permissions/registry';
import { parseCsvRows } from '@/lib/csv-utils';
import {
  normalizeEmployeeCode,
  normalizeLoginName,
  normalizeLoginNameKey,
} from '@/lib/employee-code';

async function getActiveManagerUsers() {
  return prisma.user.findMany({
    where: {
      isActive: true,
      OR: [
        { isShiftManager: true },
        {
          modulePermissions: { none: {} },
          OR: [{ role: 'LEADER' }, { role: 'VIEWER', canEditSchedule: true }],
        },
      ],
    },
    select: {
      id: true,
      loginId: true,
      name: true,
    },
    orderBy: [{ name: 'asc' }, { loginId: 'asc' }],
  });
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: '認証が必要です。' }, { status: 401 });
  }
  if (!canManageShift(user)) {
    return NextResponse.json(
      { error: 'スタッフ一覧の閲覧はシフト管理者のみ実行可能です。' },
      { status: 403 }
    );
  }

  const [employees, managerUsers] = await Promise.all([
    prisma.employee.findMany({
      include: {
        user: {
          include: {
            modulePermissions: true,
          },
        },
        leaves: {
          orderBy: { startDate: 'desc' },
        },
      },
      orderBy: [{ displayOrder: 'asc' }, { employeeCode: 'asc' }],
    }),
    getActiveManagerUsers(),
  ]);

  const canViewCreds = canManageShift(user);
  const sanitized = employees.map((emp) => {
    if (!emp.user) {
      return { ...emp, user: null };
    }
    const modular = resolveModularStateFromDbUser(emp.user);
    return {
      ...emp,
      user: {
        id: emp.user.id,
        loginId: emp.user.loginId,
        loginName: emp.user.loginName ?? null,
        role: emp.user.role,
        systemRole: modular.systemRole,
        isShiftManager: modular.isShiftManager,
        shiftLevel: modular.permissions.shift,
        portalLevel: modular.permissions.portal,
        initialPassword: canViewCreds ? emp.user.initialPassword : null,
        mustChangePassword: emp.user.mustChangePassword,
        canEditSchedule:
          modular.permissions.shift === 'EDIT' ||
          modular.permissions.shift === 'MANAGE',
        isActive: emp.user.isActive,
      },
    };
  });

  return NextResponse.json({ employees: sanitized, managerUsers });
}

export async function POST(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!canManageShift(currentUser)) {
      return NextResponse.json(
        { error: 'スタッフ登録・変更はシフト管理者のみ実行可能です。' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      action?: 'create' | 'add_leave' | 'delete_leave' | 'import_csv';
      employeeCode?: string;
      fullName?: string;
      furigana?: string;
      gender?: string;
      birthDate?: string;
      postalCode?: string;
      address?: string;
      phone?: string;
      mobilePhone?: string;
      category?: string;
      managerUserId?: string | null;
      managerName?: string;
      status?: string;
      hireDate?: string;
      notes?: string;
      accountRole?: 'VIEWER' | 'LEADER';
      canEditSchedule?: boolean;
      loginName?: string | null;
      // For leave
      employeeId?: string;
      leaveId?: string;
      startDate?: string;
      endDate?: string;
      reason?: string;
      // For CSV
      csvText?: string;
    };

    const action = body.action || 'create';

    if (action === 'add_leave') {
      if (!body.employeeId || !body.startDate || !body.endDate) {
        return NextResponse.json(
          { error: 'スタッフID・休職開始日・休職終了日は必須です。' },
          { status: 400 }
        );
      }
      if (body.startDate > body.endDate) {
        return NextResponse.json(
          { error: '休職終了日は開始日以降の日付を指定してください。' },
          { status: 400 }
        );
      }

      const leave = await prisma.employeeLeave.create({
        data: {
          employeeId: body.employeeId,
          startDate: body.startDate,
          endDate: body.endDate,
          reason: (body.reason || '').trim(),
          createdBy: currentUser?.name || '管理者',
        },
      });

      return NextResponse.json({ leave });
    }

    if (action === 'delete_leave') {
      if (!body.leaveId) {
        return NextResponse.json(
          { error: '削除する休職期間IDが指定されていません。' },
          { status: 400 }
        );
      }
      await prisma.employeeLeave.delete({ where: { id: body.leaveId } });
      return NextResponse.json({ ok: true });
    }

    if (action === 'import_csv') {
      const csvText = body.csvText || '';
      const rows = parseCsvRows(csvText);
      if (rows.length === 0) {
        return NextResponse.json(
          { error: 'CSVデータが空です。' },
          { status: 400 }
        );
      }

      // Detect header row & build flexible column index mapping
      let startIdx = 0;
      const headerRow = rows[0].map((c) => (c || '').trim());
      const firstCell = headerRow[0] || '';
      const hasHeader =
        firstCell.includes('社員番号') ||
        firstCell.toLowerCase().includes('code') ||
        firstCell.toLowerCase().includes('id');
      if (hasHeader) {
        startIdx = 1;
      }

      const findCol = (...names: string[]): number => {
        if (!hasHeader) return -1;
        return headerRow.findIndex((h) => names.some((n) => h === n));
      };

      const isExtendedHrCsv = hasHeader && findCol('フリガナ', '生年月日', '入社年月日') >= 0;
      const colCode = hasHeader ? Math.max(0, findCol('社員番号')) : 0;
      const colName = hasHeader ? (findCol('氏名') >= 0 ? findCol('氏名') : 1) : 1;
      const colFurigana = findCol('フリガナ', 'ふりがな');
      const colGender = findCol('性別');
      const colBirthDate = findCol('生年月日');
      const colPostalCode = findCol('郵便番号');
      const colAddress = findCol('住所');
      const colPhone = findCol('電話番号');
      const colMobilePhone = findCol('携帯番号', '携帯電話');
      const colCategory = isExtendedHrCsv
        ? findCol('従業員区分', '区分')
        : hasHeader && findCol('区分', '従業員区分') >= 0
          ? findCol('区分', '従業員区分')
          : 2;
      const colManager = isExtendedHrCsv
        ? findCol('マネージャー', '担当者')
        : hasHeader
          ? findCol('マネージャー', '担当者')
          : 3;
      const colStatus = isExtendedHrCsv
        ? findCol('ステータス', '状態', '在籍状態')
        : hasHeader && findCol('ステータス', '状態', '在籍状態') >= 0
          ? findCol('ステータス', '状態', '在籍状態')
          : 4;
      const colHireDate = findCol('入社年月日', '入社日');
      const colNotes = isExtendedHrCsv
        ? findCol('備考')
        : hasHeader
          ? findCol('備考')
          : 5;

      const createdAccounts: {
        employeeCode: string;
        loginName: string;
        fullName: string;
        initialPassword: string;
      }[] = [];
      let updatedCount = 0;

      const maxOrderAgg = await prisma.employee.aggregate({
        _max: { displayOrder: true },
      });
      let nextOrder = (maxOrderAgg._max.displayOrder || 0) + 1;

      const managerUsers = await getActiveManagerUsers();
      const resolveCsvManager = (
        rawMgr: string
      ): { id: string | null; name: string } | null => {
        if (!rawMgr) return { id: null, name: '' };
        const matched = managerUsers.find(
          (u) =>
            u.name === rawMgr ||
            u.loginId.toLowerCase() === rawMgr.toLowerCase()
        );
        return matched ? { id: matched.id, name: matched.name } : null;
      };

      // Pre-validate all non-empty CSV rows so no invalid employee codes or managers partially commit
      for (let i = startIdx; i < rows.length; i++) {
        const row = rows[i];
        const rawCode = (row[colCode] || '').trim();
        const fullName = (row[colName] || '').trim();
        const rawManager =
          colManager >= 0 ? (row[colManager] || '').trim() : '';
        if (!rawCode && !fullName) continue;
        if (!rawCode || !fullName) {
          return NextResponse.json(
            {
              error: `CSV ${i + 1}行目：社員番号と氏名は必須です。`,
            },
            { status: 400 }
          );
        }
        if (!normalizeEmployeeCode(rawCode)) {
          return NextResponse.json(
            {
              error: `CSV ${i + 1}行目の社員番号「${rawCode}」が不正です。5桁以内の数字で指定してください（5桁未満は先頭に0が自動補完されます）。`,
            },
            { status: 400 }
          );
        }
        if (resolveCsvManager(rawManager) === null) {
          return NextResponse.json(
            {
              error: `CSV ${i + 1}行目のマネージャー「${rawManager}」は「マネージャー」権限のアカウントに存在しません。空欄にするか、登録済みのマネージャー名（またはID）を指定してください。`,
            },
            { status: 400 }
          );
        }
      }

      for (let i = startIdx; i < rows.length; i++) {
        const row = rows[i];
        const rawCode = (row[colCode] || '').trim();
        const fullName = (row[colName] || '').trim();
        const furigana =
          colFurigana >= 0 ? (row[colFurigana] || '').trim() : undefined;
        const gender =
          colGender >= 0 ? (row[colGender] || '').trim() : undefined;
        const birthDate =
          colBirthDate >= 0 ? (row[colBirthDate] || '').trim() : undefined;
        const postalCode =
          colPostalCode >= 0 ? (row[colPostalCode] || '').trim() : undefined;
        const address =
          colAddress >= 0 ? (row[colAddress] || '').trim() : undefined;
        const phone =
          colPhone >= 0 ? (row[colPhone] || '').trim() : undefined;
        const mobilePhone =
          colMobilePhone >= 0 ? (row[colMobilePhone] || '').trim() : undefined;
        const rawCategory =
          colCategory >= 0 ? (row[colCategory] || '').trim() : '';
        const resolvedMgr =
          colManager >= 0
            ? resolveCsvManager((row[colManager] || '').trim())
            : undefined;
        const managerName =
          resolvedMgr !== undefined ? (resolvedMgr?.name ?? '') : undefined;
        const managerUserId =
          resolvedMgr !== undefined ? (resolvedMgr?.id ?? null) : undefined;
        const rawStatus =
          colStatus >= 0 ? (row[colStatus] || '').trim() : '';
        const hireDate =
          colHireDate >= 0 ? (row[colHireDate] || '').trim() : undefined;
        const notes =
          colNotes >= 0 ? (row[colNotes] || '').trim() : undefined;

        if (!rawCode && !fullName) continue;
        const employeeCode = normalizeEmployeeCode(rawCode);
        if (!employeeCode || !fullName) continue;

        // Default to TOKUTEI (特定技能) unless explicitly specified as 技能実習生 / TRAINEE
        const category =
          rawCategory === '技能実習生' ||
          rawCategory.toUpperCase() === 'TRAINEE'
            ? 'TRAINEE'
            : 'TOKUTEI';

        let status = 'ACTIVE';
        if (rawStatus.includes('休') || rawStatus.toUpperCase() === 'ON_LEAVE') {
          status = 'ON_LEAVE';
        } else if (
          rawStatus.includes('退') ||
          rawStatus.includes('無効') ||
          rawStatus.toUpperCase() === 'RESIGNED'
        ) {
          status = 'RESIGNED';
        }

        const existing = await prisma.employee.findUnique({
          where: { employeeCode },
        });

        if (existing) {
          await prisma.employee.update({
            where: { id: existing.id },
            data: {
              fullName,
              category,
              status,
              ...(furigana !== undefined ? { furigana } : {}),
              ...(gender !== undefined ? { gender } : {}),
              ...(birthDate !== undefined ? { birthDate } : {}),
              ...(postalCode !== undefined ? { postalCode } : {}),
              ...(address !== undefined ? { address } : {}),
              ...(phone !== undefined ? { phone } : {}),
              ...(mobilePhone !== undefined ? { mobilePhone } : {}),
              ...(managerName !== undefined ? { managerName } : {}),
              ...(managerUserId !== undefined ? { managerUserId } : {}),
              ...(hireDate !== undefined ? { hireDate } : {}),
              ...(notes !== undefined ? { notes } : {}),
            },
          });
          await prisma.user.updateMany({
            where: { employeeId: existing.id },
            data: {
              name: fullName,
              isActive: status !== 'RESIGNED',
            },
          });
          updatedCount++;
        } else {
          const initPass = generateInitialPassword(employeeCode);
          const passHash = await bcrypt.hash(initPass, 10);
          const orderToUse = nextOrder++;

          await prisma.$transaction(async (tx) => {
            const newEmp = await tx.employee.create({
              data: {
                employeeCode,
                fullName,
                furigana: furigana ?? '',
                gender: gender ?? '',
                birthDate: birthDate ?? '',
                postalCode: postalCode ?? '',
                address: address ?? '',
                phone: phone ?? '',
                mobilePhone: mobilePhone ?? '',
                category,
                managerUserId: managerUserId ?? null,
                managerName: managerName ?? '',
                status,
                hireDate: hireDate ?? '',
                notes: notes ?? '',
                displayOrder: orderToUse,
              },
            });

            const existingUser = await tx.user.findUnique({
              where: { loginId: employeeCode },
            });

            if (!existingUser) {
              await tx.user.create({
                data: {
                  loginId: employeeCode,
                  loginName: employeeCode,
                  loginNameKey: normalizeLoginNameKey(employeeCode),
                  passwordHash: passHash,
                  initialPassword: initPass,
                  name: fullName,
                  systemRole: 'USER',
                  isShiftManager: false,
                  role: 'VIEWER',
                  canEditSchedule: false,
                  officeScheduleLevel: 'NONE',
                  showInOfficeSchedule: true,
                  mustChangePassword: true,
                  isActive: status !== 'RESIGNED',
                  employeeId: newEmp.id,
                  modulePermissions: {
                    create: [
                      {
                        moduleKey: 'shift',
                        level: 'VIEW_SELF',
                        metaJson: '{}',
                      },
                      {
                        moduleKey: 'portal',
                        level: 'NONE',
                        metaJson: JSON.stringify({ showRow: true }),
                      },
                    ],
                  },
                },
              });
            }
          });

          createdAccounts.push({
            employeeCode,
            loginName: employeeCode,
            fullName,
            initialPassword: initPass,
          });
        }
      }

      return NextResponse.json({
        importedCount: createdAccounts.length,
        updatedCount,
        createdAccounts,
      });
    }

    // Default: Create single employee + auto-create User account
    const rawEmployeeCode = (body.employeeCode || '').trim();
    const fullName = (body.fullName || '').trim();
    const furigana = (body.furigana || '').trim();
    const gender = (body.gender || '').trim();
    const birthDate = (body.birthDate || '').trim();
    const postalCode = (body.postalCode || '').trim();
    const address = (body.address || '').trim();
    const phone = (body.phone || '').trim();
    const mobilePhone = (body.mobilePhone || '').trim();
    const category =
      body.category === 'TRAINEE' ? 'TRAINEE' : 'TOKUTEI';
    const rawManagerUserId = (body.managerUserId || '').trim();
    const rawManagerName = (body.managerName || '').trim();
    const status = body.status || 'ACTIVE';
    const hireDate = (body.hireDate || '').trim();
    const notes = (body.notes || '').trim();

    if (!rawEmployeeCode || !fullName) {
      return NextResponse.json(
        { error: '社員番号と氏名は必須項目です。' },
        { status: 400 }
      );
    }

    const employeeCode = normalizeEmployeeCode(rawEmployeeCode);
    if (!employeeCode) {
      return NextResponse.json(
        {
          error:
            '社員番号は5桁以内の数字で入力してください（5桁未満の場合は先頭に0が自動補完されます。例：25 → 00025）。',
        },
        { status: 400 }
      );
    }

    let resolvedManagerUserId: string | null = null;
    let resolvedManagerName = '';
    if (rawManagerUserId || rawManagerName) {
      const managerUsers = await getActiveManagerUsers();
      const matched = rawManagerUserId
        ? managerUsers.find((u) => u.id === rawManagerUserId)
        : managerUsers.find((u) => u.name === rawManagerName);
      if (!matched) {
        return NextResponse.json(
          {
            error:
              'マネージャーは「マネージャー」権限を持つユーザーから選択してください。',
          },
          { status: 400 }
        );
      }
      resolvedManagerUserId = matched.id;
      resolvedManagerName = matched.name;
    }

    const exists = await prisma.employee.findUnique({
      where: { employeeCode },
    });
    if (exists) {
      return NextResponse.json(
        { error: `社員番号「${employeeCode}」は既に登録されています。` },
        { status: 400 }
      );
    }

    const userExists = await prisma.user.findUnique({
      where: { loginId: employeeCode },
    });
    if (userExists) {
      return NextResponse.json(
        { error: `ログインID「${employeeCode}」は既に使用されています。` },
        { status: 400 }
      );
    }

    const parsedEmpLoginName = normalizeLoginName(body.loginName, {
      allowNumericLoginId: employeeCode,
    });
    if (parsedEmpLoginName.error) {
      return NextResponse.json(
        { error: parsedEmpLoginName.error },
        { status: 400 }
      );
    }
    const resolvedEmpLoginName = parsedEmpLoginName.loginName ?? employeeCode;
    const resolvedEmpLoginNameKey =
      parsedEmpLoginName.loginNameKey ?? normalizeLoginNameKey(employeeCode);

    const empLoginNameConflict = await assertLoginNameAvailable(
      prisma,
      resolvedEmpLoginNameKey
    );
    if (empLoginNameConflict) {
      return NextResponse.json(
        { error: empLoginNameConflict },
        { status: 400 }
      );
    }

    const maxOrder = await prisma.employee.aggregate({
      _max: { displayOrder: true },
    });
    const displayOrder = (maxOrder._max.displayOrder || 0) + 1;
    const initPass = generateInitialPassword(employeeCode);
    const passwordHash = await bcrypt.hash(initPass, 10);

    const result = await prisma.$transaction(async (tx) => {
      if (resolvedEmpLoginNameKey) {
        const conflict = await assertLoginNameAvailable(
          tx,
          resolvedEmpLoginNameKey
        );
        if (conflict) {
          return { conflict, emp: null, usr: null };
        }
      }

      const emp = await tx.employee.create({
        data: {
          employeeCode,
          fullName,
          furigana,
          gender,
          birthDate,
          postalCode,
          address,
          phone,
          mobilePhone,
          category,
          managerUserId: resolvedManagerUserId,
          managerName: resolvedManagerName,
          status,
          hireDate,
          displayOrder,
          notes,
        },
      });

      const isShiftManager = body.accountRole === 'LEADER';
      const empCanEdit = isShiftManager ? Boolean(body.canEditSchedule) : false;
      const empShiftLevel = empCanEdit ? 'EDIT' : 'VIEW_SELF';
      const syncedLegacy = deriveLegacyFieldsFromModular({
        systemRole: 'USER',
        shift: empShiftLevel,
        portal: 'NONE',
        isShiftManager,
      });

      const usr = await tx.user.create({
        data: {
          loginId: employeeCode,
          loginName: resolvedEmpLoginName,
          loginNameKey: resolvedEmpLoginNameKey,
          passwordHash,
          initialPassword: initPass,
          name: fullName,
          systemRole: 'USER',
          isShiftManager,
          role: syncedLegacy.role,
          canEditSchedule: syncedLegacy.canEditSchedule,
          officeScheduleLevel: 'NONE',
          showInOfficeSchedule: true,
          mustChangePassword: true,
          isActive: status !== 'RESIGNED',
          employeeId: emp.id,
          modulePermissions: {
            create: [
              {
                moduleKey: 'shift',
                level: empShiftLevel,
                metaJson: '{}',
              },
              {
                moduleKey: 'portal',
                level: 'NONE',
                metaJson: JSON.stringify({ showRow: true }),
              },
            ],
          },
        },
      });

      return { conflict: null as string | null, emp, usr };
    });

    if (result.conflict || !result.emp || !result.usr) {
      return NextResponse.json(
        {
          error:
            result.conflict ??
            '指定されたログイン名は既に他のアカウントで使用されています。',
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      employee: {
        ...result.emp,
        user: {
          id: result.usr.id,
          loginId: result.usr.loginId,
          loginName: result.usr.loginName ?? null,
          initialPassword: result.usr.initialPassword,
          mustChangePassword: result.usr.mustChangePassword,
          canEditSchedule: result.usr.canEditSchedule,
          isActive: result.usr.isActive,
        },
        leaves: [],
      },
      generatedCredentials: {
        loginId: result.usr.loginId,
        loginName: result.usr.loginName ?? null,
        initialPassword: result.usr.initialPassword,
      },
    });
  } catch (err) {
    console.error('Employee POST error:', err);
    return NextResponse.json(
      { error: 'スタッフ処理中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!canManageShift(currentUser)) {
      return NextResponse.json(
        { error: 'スタッフ情報の更新はシフト管理者のみ実行可能です。' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      id?: string;
      fullName?: string;
      furigana?: string;
      gender?: string;
      birthDate?: string;
      postalCode?: string;
      address?: string;
      phone?: string;
      mobilePhone?: string;
      category?: string;
      managerUserId?: string | null;
      managerName?: string;
      status?: string;
      hireDate?: string;
      notes?: string;
      accountRole?: 'VIEWER' | 'LEADER';
      canEditSchedule?: boolean;
      loginName?: string | null;
    };

    if (!body.id) {
      return NextResponse.json(
        { error: 'スタッフIDが指定されていません。' },
        { status: 400 }
      );
    }

    let patchManagerUserId: string | null | undefined = undefined;
    let patchManagerName: string | undefined = undefined;

    if (body.managerUserId !== undefined || body.managerName !== undefined) {
      const rawId = (body.managerUserId || '').trim();
      const rawName = (body.managerName || '').trim();
      if (!rawId && !rawName) {
        patchManagerUserId = null;
        patchManagerName = '';
      } else {
        const managerUsers = await getActiveManagerUsers();
        const matched = rawId
          ? managerUsers.find((u) => u.id === rawId)
          : managerUsers.find((u) => u.name === rawName);
        if (!matched) {
          return NextResponse.json(
            {
              error:
                'マネージャーは「マネージャー」権限を持つユーザーから選択してください。',
            },
            { status: 400 }
          );
        }
        patchManagerUserId = matched.id;
        patchManagerName = matched.name;
      }
    }

    const existingLinkedUser =
      body.loginName !== undefined ||
      body.fullName ||
      body.status ||
      body.accountRole ||
      typeof body.canEditSchedule === 'boolean'
        ? await prisma.user.findUnique({
            where: { employeeId: body.id },
            include: { modulePermissions: true },
          })
        : null;

    let patchLoginName:
      | { loginName: string | null; loginNameKey: string | null }
      | undefined = undefined;
    if (body.loginName !== undefined) {
      const parsedLoginName = normalizeLoginName(body.loginName, {
        allowNumericLoginId: existingLinkedUser?.loginId ?? null,
      });
      if (parsedLoginName.error) {
        return NextResponse.json(
          { error: parsedLoginName.error },
          { status: 400 }
        );
      }
      if (existingLinkedUser) {
        const resolvedLoginName =
          parsedLoginName.loginName ?? existingLinkedUser.loginId;
        const resolvedLoginNameKey =
          parsedLoginName.loginNameKey ??
          normalizeLoginNameKey(existingLinkedUser.loginId);
        const conflict = await assertLoginNameAvailable(
          prisma,
          resolvedLoginNameKey,
          existingLinkedUser.id
        );
        if (conflict) {
          return NextResponse.json({ error: conflict }, { status: 400 });
        }
        patchLoginName = {
          loginName: resolvedLoginName,
          loginNameKey: resolvedLoginNameKey,
        };
      } else {
        patchLoginName = {
          loginName: parsedLoginName.loginName,
          loginNameKey: parsedLoginName.loginNameKey,
        };
      }
    }

    const employeeUpdateData = {
      fullName: body.fullName?.trim(),
      furigana: body.furigana?.trim(),
      gender: body.gender?.trim(),
      birthDate: body.birthDate?.trim(),
      postalCode: body.postalCode?.trim(),
      address: body.address?.trim(),
      phone: body.phone?.trim(),
      mobilePhone: body.mobilePhone?.trim(),
      category:
        body.category === 'TOKUTEI' || body.category === 'TRAINEE'
          ? body.category
          : undefined,
      ...(patchManagerUserId !== undefined
        ? { managerUserId: patchManagerUserId }
        : {}),
      ...(patchManagerName !== undefined
        ? { managerName: patchManagerName }
        : {}),
      status: body.status,
      hireDate: body.hireDate?.trim(),
      notes: body.notes?.trim(),
    };

    if (existingLinkedUser) {
      const linkedUser = existingLinkedUser;
      const curModular = resolveModularStateFromDbUser(linkedUser);
      const nextIsManager =
        body.accountRole === 'LEADER'
          ? true
          : body.accountRole === 'VIEWER'
            ? false
            : curModular.isShiftManager;
      const nextShiftLevel =
        body.accountRole === 'VIEWER'
          ? 'VIEW_SELF'
          : typeof body.canEditSchedule === 'boolean'
            ? body.canEditSchedule
              ? 'EDIT'
              : 'VIEW_SELF'
            : curModular.permissions.shift;
      const syncedLegacy = deriveLegacyFieldsFromModular({
        systemRole: curModular.systemRole,
        shift: nextShiftLevel,
        portal: curModular.permissions.portal,
        isShiftManager: nextIsManager,
      });

      const txPatchResult = await prisma.$transaction(async (tx) => {
        if (patchLoginName?.loginNameKey) {
          const conflict = await assertLoginNameAvailable(
            tx,
            patchLoginName.loginNameKey,
            linkedUser.id
          );
          if (conflict) {
            return { conflict, updated: null };
          }
        }

        const empUpdated = await tx.employee.update({
          where: { id: body.id },
          data: employeeUpdateData,
        });

        await tx.user.update({
          where: { id: linkedUser.id },
          data: {
            ...(body.fullName ? { name: body.fullName.trim() } : {}),
            ...(body.status
              ? { isActive: body.status !== 'RESIGNED' }
              : {}),
            ...(patchLoginName ?? {}),
            isShiftManager: nextIsManager,
            role: syncedLegacy.role,
            canEditSchedule: syncedLegacy.canEditSchedule,
          },
        });
        await tx.userModulePermission.upsert({
          where: {
            userId_moduleKey: { userId: linkedUser.id, moduleKey: 'shift' },
          },
          update: { level: nextShiftLevel },
          create: {
            userId: linkedUser.id,
            moduleKey: 'shift',
            level: nextShiftLevel,
            metaJson: '{}',
          },
        });
        if (!nextIsManager) {
          await tx.employee.updateMany({
            where: { managerUserId: linkedUser.id },
            data: { managerUserId: null, managerName: '' },
          });
        } else if (body.fullName && body.fullName.trim() !== linkedUser.name) {
          await tx.employee.updateMany({
            where: { managerUserId: linkedUser.id },
            data: { managerName: body.fullName.trim() },
          });
        }
        return { conflict: null as string | null, updated: empUpdated };
      });

      if (txPatchResult.conflict || !txPatchResult.updated) {
        return NextResponse.json(
          {
            error:
              txPatchResult.conflict ??
              '指定されたログイン名は既に他のアカウントで使用されています。',
          },
          { status: 400 }
        );
      }

      return NextResponse.json({ employee: txPatchResult.updated });
    }

    const updated = await prisma.employee.update({
      where: { id: body.id },
      data: employeeUpdateData,
    });

    return NextResponse.json({ employee: updated });
  } catch (err) {
    console.error('Employee PATCH error:', err);
    return NextResponse.json(
      { error: 'スタッフ更新中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!canManageShift(currentUser)) {
      return NextResponse.json(
        { error: 'スタッフ削除はシフト管理者のみ実行可能です。' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json(
        { error: 'スタッフIDが指定されていません。' },
        { status: 400 }
      );
    }

    await prisma.user.deleteMany({ where: { employeeId: id } });
    await prisma.employee.delete({ where: { id } });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Employee DELETE error:', err);
    return NextResponse.json(
      { error: 'スタッフ削除中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
