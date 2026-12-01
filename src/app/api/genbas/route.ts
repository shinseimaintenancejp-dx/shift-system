import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  canAccessGenbaPage,
  canManageShift,
  canUserViewAllShiftHours,
  getCurrentUser,
} from '@/lib/auth';
import { parseCsvRows } from '@/lib/csv-utils';
import {
  countChars,
  MAX_GENBA_NAME_LENGTH,
  MAX_SHIFT_CODE_NAME_LENGTH,
} from '@/lib/genba-constants';

function parseWeekdaysInput(raw: string): string {
  if (!raw || !raw.trim()) return '1,2,3,4,5,6,7';
  const map: Record<string, string> = {
    月: '1',
    火: '2',
    水: '3',
    木: '4',
    金: '5',
    土: '6',
    日: '7',
  };
  const found = new Set<string>();
  for (const ch of raw) {
    if (map[ch]) found.add(map[ch]);
    if (['1', '2', '3', '4', '5', '6', '7'].includes(ch)) found.add(ch);
  }
  return found.size > 0
    ? Array.from(found).sort().join(',')
    : '1,2,3,4,5,6,7';
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: '認証が必要です。' }, { status: 401 });
  }
  if (!canAccessGenbaPage(user)) {
    return NextResponse.json(
      { error: 'この画面へのアクセス権限がありません。' },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(req.url);
  const historyGenbaId = searchParams.get('historyGenbaId');

  const canViewAllHours = canUserViewAllShiftHours(user);
  const selfEmployee = !canViewAllHours
    ? await prisma.employee.findFirst({
        where: {
          OR: [
            ...(user.employeeId ? [{ id: user.employeeId }] : []),
            { employeeCode: user.loginId },
          ],
        },
        select: { id: true },
      })
    : null;
  const selfEmployeeId = selfEmployee?.id ?? null;

  const rawGenbas = await prisma.genba.findMany({
    include: {
      shifts: {
        orderBy: [{ displayOrder: 'asc' }, { paidHours: 'desc' }],
      },
    },
    orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
  });

  const genbas = canViewAllHours
    ? rawGenbas
    : rawGenbas.map((g) => ({
        ...g,
        shifts: g.shifts.map((s) => ({ ...s, paidHours: null })),
      }));

  // If history ranking is requested (either for a specific Genba or all Genbas)
  if (historyGenbaId) {
    const whereClause =
      historyGenbaId === 'ALL'
        ? { schedule: { deletedAt: null } }
        : {
            schedule: { deletedAt: null },
            genbaShift: {
              genbaId: historyGenbaId,
            },
          };

    const assignments = await prisma.shiftAssignment.findMany({
      where: whereClause,
      include: {
        employee: true,
        genbaShift: {
          include: { genba: true },
        },
      },
      orderBy: { workDate: 'desc' },
    });

    const statsMap = new Map<
      string,
      {
        employeeId: string;
        employeeCode: string;
        fullName: string;
        category: string;
        managerName: string;
        status: string;
        shiftCount: number;
        totalHours: number;
        lastWorkedDate: string;
        shiftBreakdown: Record<string, number>;
      }
    >();

    for (const a of assignments) {
      if (!a.employee) continue;
      const existing = statsMap.get(a.employeeId);
      if (!existing) {
        statsMap.set(a.employeeId, {
          employeeId: a.employee.id,
          employeeCode: a.employee.employeeCode,
          fullName: a.employee.fullName,
          category: a.employee.category,
          managerName: a.employee.managerName,
          status: a.employee.status,
          shiftCount: 1,
          totalHours: Number(a.paidHours.toFixed(2)),
          lastWorkedDate: a.workDate,
          shiftBreakdown: { [a.genbaShift.codeName]: 1 },
        });
      } else {
        existing.shiftCount += 1;
        existing.totalHours = Number(
          (existing.totalHours + a.paidHours).toFixed(2)
        );
        if (a.workDate > existing.lastWorkedDate) {
          existing.lastWorkedDate = a.workDate;
        }
        existing.shiftBreakdown[a.genbaShift.codeName] =
          (existing.shiftBreakdown[a.genbaShift.codeName] || 0) + 1;
      }
    }

    const sortedRanking = Array.from(statsMap.values()).sort(
      (a, b) => b.shiftCount - a.shiftCount || b.totalHours - a.totalHours
    );
    const ranking = canViewAllHours
      ? sortedRanking
      : sortedRanking.map((r) => ({
          ...r,
          totalHours:
            selfEmployeeId && r.employeeId === selfEmployeeId
              ? r.totalHours
              : null,
        }));

    return NextResponse.json({ genbas, ranking });
  }

  return NextResponse.json({ genbas });
}

export async function POST(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!canManageShift(currentUser)) {
      return NextResponse.json(
        { error: '現場・シフトの登録は管理者のみ実行可能です。' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      action?: 'create_genba' | 'create_shift' | 'import_csv';
      // Genba fields
      genbaCode?: string;
      name?: string;
      address?: string;
      tel?: string;
      managerNote?: string;
      // Shift fields
      genbaId?: string;
      codeName?: string;
      startTime?: string | null;
      endTime?: string | null;
      breakHours?: number;
      paidHours?: number;
      activeDays?: string;
      defaultHeadcount?: number;
      dailyHeadcountJson?: string;
      confirmDuplicateHours?: boolean;
      // CSV
      csvText?: string;
    };

    const action = body.action || 'create_genba';

    if (action === 'create_genba') {
      const name = (body.name || '').trim();
      if (!name) {
        return NextResponse.json(
          { error: '現場名を入力してください。' },
          { status: 400 }
        );
      }
      if (countChars(name) > MAX_GENBA_NAME_LENGTH) {
        return NextResponse.json(
          {
            error: `現場名は${MAX_GENBA_NAME_LENGTH}文字以内で入力してください（現在${countChars(name)}文字）。`,
          },
          { status: 400 }
        );
      }
      const exists = await prisma.genba.findUnique({ where: { name } });
      if (exists) {
        return NextResponse.json(
          { error: `現場「${name}」は既に登録されています。` },
          { status: 400 }
        );
      }

      const maxOrder = await prisma.genba.aggregate({
        _max: { displayOrder: true },
      });
      const genba = await prisma.genba.create({
        data: {
          genbaCode: (body.genbaCode || '').trim(),
          name,
          address: (body.address || '').trim(),
          tel: (body.tel || '').trim(),
          managerNote: (body.managerNote || '').trim(),
          displayOrder: (maxOrder._max.displayOrder || 0) + 1,
        },
        include: { shifts: true },
      });

      return NextResponse.json({ genba });
    }

    if (action === 'create_shift') {
      const genbaId = body.genbaId;
      const codeName = (body.codeName || '').trim();
      const paidHours = Number(body.paidHours);

      if (!genbaId || !codeName) {
        return NextResponse.json(
          { error: '現場およびシフト表示名は必須です。' },
          { status: 400 }
        );
      }

      if (countChars(codeName) > MAX_SHIFT_CODE_NAME_LENGTH) {
        return NextResponse.json(
          {
            error: `シフト表示名は${MAX_SHIFT_CODE_NAME_LENGTH}文字以内で入力してください（現在${countChars(codeName)}文字）。シフト表で見やすい短縮名を指定してください。`,
          },
          { status: 400 }
        );
      }

      if (isNaN(paidHours) || paidHours <= 0) {
        return NextResponse.json(
          { error: '実働時間（合計時間）は0より大きい数値を入力してください。' },
          { status: 400 }
        );
      }

      const codeExists = await prisma.genbaShift.findUnique({
        where: { codeName },
      });
      if (codeExists) {
        return NextResponse.json(
          { error: `シフト表示名「${codeName}」は既に登録されています。` },
          { status: 400 }
        );
      }

      // Check for duplicate paidHours inside the same Genba
      const sameHoursShifts = await prisma.genbaShift.findMany({
        where: {
          genbaId,
          paidHours,
        },
      });

      if (sameHoursShifts.length > 0 && !body.confirmDuplicateHours) {
        const existingNames = sameHoursShifts.map((s) => s.codeName).join('、');
        return NextResponse.json({
          duplicateWarning: true,
          existingShiftNames: sameHoursShifts.map((s) => s.codeName),
          message: `この現場には既に同じ実働時間（${paidHours}時間）のシフト「${existingNames}」が存在します。このまま新規シフトを作成してもよろしいですか？`,
        });
      }

      const startTime = body.startTime?.trim() || null;
      const endTime = body.endTime?.trim() || null;
      const breakHours = Number(body.breakHours) || 0;
      const activeDays = body.activeDays || '1,2,3,4,5,6,7';
      const defaultHeadcount = Number(body.defaultHeadcount) || 1;
      const dailyHeadcountJson = body.dailyHeadcountJson || '{}';

      const shift = await prisma.genbaShift.create({
        data: {
          genbaId,
          codeName,
          startTime,
          endTime,
          breakHours,
          paidHours,
          activeDays,
          defaultHeadcount,
          dailyHeadcountJson,
        },
      });

      return NextResponse.json({ shift });
    }

    if (action === 'import_csv') {
      const rows = parseCsvRows(body.csvText || '');
      if (rows.length === 0) {
        return NextResponse.json(
          { error: 'CSVデータが空です。' },
          { status: 400 }
        );
      }

      const headerCells = rows[0].map((c) => (c || '').trim().toLowerCase());
      const isGenbaMasterCsv =
        headerCells.includes('genba_id') ||
        headerCells.includes('現場id') ||
        (headerCells.includes('genba_name') && !headerCells.includes('実働時間'));

      if (isGenbaMasterCsv) {
        const colGenbaId = headerCells.findIndex(
          (h) => h === 'genba_id' || h === '現場id'
        );
        const colGenbaName = headerCells.findIndex(
          (h) => h === 'genba_name' || h === '現場名'
        );
        const colAddr = headerCells.findIndex(
          (h) => h === 'address' || h === '所在地' || h === '住所'
        );
        const colTel = headerCells.findIndex(
          (h) => h === 'tel' || h === '電話番号'
        );

        if (colGenbaName < 0) {
          return NextResponse.json(
            { error: 'CSVヘッダーに「genba_name（現場名）」列が見つかりません。' },
            { status: 400 }
          );
        }

        const maxOrderAgg = await prisma.genba.aggregate({
          _max: { displayOrder: true },
        });
        let nextOrder = (maxOrderAgg._max.displayOrder || 0) + 1;
        let importedGenbas = 0;

        for (let i = 1; i < rows.length; i++) {
          const r = rows[i];
          const genbaCode =
            colGenbaId >= 0 ? (r[colGenbaId] || '').trim() : '';
          const genbaName = (r[colGenbaName] || '').trim();
          const address = colAddr >= 0 ? (r[colAddr] || '').trim() : '';
          const tel = colTel >= 0 ? (r[colTel] || '').trim() : '';
          if (!genbaName) continue;

          if (countChars(genbaName) > MAX_GENBA_NAME_LENGTH) {
            return NextResponse.json(
              {
                error: `CSV ${i + 1}行目：現場名が${MAX_GENBA_NAME_LENGTH}文字を超えています（${countChars(genbaName)}文字）。`,
              },
              { status: 400 }
            );
          }

          await prisma.genba.upsert({
            where: { name: genbaName },
            update: {
              ...(genbaCode ? { genbaCode } : {}),
              address,
              tel,
            },
            create: {
              genbaCode,
              name: genbaName,
              address,
              tel,
              displayOrder: nextOrder++,
            },
          });
          importedGenbas++;
        }

        return NextResponse.json({
          importedGenbas,
          importedShifts: 0,
          duplicateWarnings: [],
        });
      }

      let startIdx = 0;
      const firstCell = rows[0][0] || '';
      if (
        firstCell.includes('現場') ||
        firstCell.toLowerCase().includes('genba')
      ) {
        startIdx = 1;
      }

      // Pre-validate CSV lengths before writing so partial imports don't occur on invalid shift names
      for (let i = startIdx; i < rows.length; i++) {
        const r = rows[i];
        const genbaName = (r[0] || '').trim();
        const codeName = (r[1] || genbaName).trim();
        const paidHours = parseFloat(r[2] || '0');
        if (!genbaName || isNaN(paidHours) || paidHours <= 0) continue;

        if (countChars(genbaName) > MAX_GENBA_NAME_LENGTH) {
          return NextResponse.json(
            {
              error: `CSV ${i + 1}行目：現場名が${MAX_GENBA_NAME_LENGTH}文字を超えています（${countChars(genbaName)}文字）。`,
            },
            { status: 400 }
          );
        }
        if (countChars(codeName) > MAX_SHIFT_CODE_NAME_LENGTH) {
          return NextResponse.json(
            {
              error: `CSV ${i + 1}行目：シフト表示名「${codeName}」が${MAX_SHIFT_CODE_NAME_LENGTH}文字を超えています（${countChars(codeName)}文字）。現場名は長い名前を登録できますが、シフト表示名は${MAX_SHIFT_CODE_NAME_LENGTH}文字以内の短縮名を指定してください。`,
            },
            { status: 400 }
          );
        }
      }

      let importedGenbas = 0;
      let importedShifts = 0;
      const duplicateWarnings: string[] = [];

      for (let i = startIdx; i < rows.length; i++) {
        const r = rows[i];
        // CSV columns: 現場名, シフト表示名, 実働時間, 開始時間, 終了時間, 休憩時間, 稼働曜日, 標準必要人数, 所在地, 備考
        const genbaName = (r[0] || '').trim();
        const codeName = (r[1] || genbaName).trim();
        const paidHours = parseFloat(r[2] || '0');
        const startTime = (r[3] || '').trim() || null;
        const endTime = (r[4] || '').trim() || null;
        const breakHours = parseFloat(r[5] || '0') || 0;
        const activeDays = parseWeekdaysInput(r[6] || '月火水木金土日');
        const defaultHeadcount = parseInt(r[7] || '1', 10) || 1;
        const address = (r[8] || '').trim();
        const managerNote = (r[9] || '').trim();

        if (!genbaName || isNaN(paidHours) || paidHours <= 0) continue;

        let genba = await prisma.genba.findUnique({
          where: { name: genbaName },
        });
        if (!genba) {
          genba = await prisma.genba.create({
            data: {
              name: genbaName,
              address,
              managerNote,
            },
          });
          importedGenbas++;
        }

        const existingSameHours = await prisma.genbaShift.findMany({
          where: {
            genbaId: genba.id,
            paidHours,
            NOT: { codeName },
          },
        });
        if (existingSameHours.length > 0) {
          duplicateWarnings.push(
            `現場「${genbaName}」内のシフト「${codeName}」は既存シフト（${existingSameHours.map((s) => s.codeName).join('・')}）と同じ実働時間（${paidHours}h）です。`
          );
        }

        const dailyMap: Record<string, number> = {};
        const activeSet = new Set(activeDays.split(','));
        for (let d = 1; d <= 7; d++) {
          dailyMap[String(d)] = activeSet.has(String(d)) ? defaultHeadcount : 0;
        }

        await prisma.genbaShift.upsert({
          where: { codeName },
          update: {
            genbaId: genba.id,
            paidHours,
            startTime,
            endTime,
            breakHours,
            activeDays,
            defaultHeadcount,
            dailyHeadcountJson: JSON.stringify(dailyMap),
          },
          create: {
            genbaId: genba.id,
            codeName,
            paidHours,
            startTime,
            endTime,
            breakHours,
            activeDays,
            defaultHeadcount,
            dailyHeadcountJson: JSON.stringify(dailyMap),
          },
        });
        importedShifts++;
      }

      return NextResponse.json({
        importedGenbas,
        importedShifts,
        duplicateWarnings,
      });
    }

    return NextResponse.json({ error: '不正なリクエストです。' }, { status: 400 });
  } catch (err) {
    console.error('Genba POST error:', err);
    return NextResponse.json(
      { error: '現場・シフト処理中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!canManageShift(currentUser)) {
      return NextResponse.json(
        { error: '更新権限がありません。' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      targetType?: 'genba' | 'shift';
      id?: string;
      genbaCode?: string;
      name?: string;
      address?: string;
      tel?: string;
      managerNote?: string;
      isActive?: boolean;
      // Shift fields
      codeName?: string;
      startTime?: string | null;
      endTime?: string | null;
      breakHours?: number;
      paidHours?: number;
      activeDays?: string;
      defaultHeadcount?: number;
      dailyHeadcountJson?: string;
      confirmDuplicateHours?: boolean;
    };

    if (!body.id) {
      return NextResponse.json({ error: 'IDが必要です。' }, { status: 400 });
    }

    if (body.targetType === 'shift') {
      const existingShift = await prisma.genbaShift.findUnique({
        where: { id: body.id },
      });
      if (!existingShift) {
        return NextResponse.json(
          { error: '対象シフトが見つかりません。' },
          { status: 404 }
        );
      }

      const nextCodeName =
        body.codeName !== undefined
          ? body.codeName.trim()
          : existingShift.codeName;
      if (!nextCodeName) {
        return NextResponse.json(
          { error: 'シフト表示名は必須です。' },
          { status: 400 }
        );
      }
      if (countChars(nextCodeName) > MAX_SHIFT_CODE_NAME_LENGTH) {
        return NextResponse.json(
          {
            error: `シフト表示名は${MAX_SHIFT_CODE_NAME_LENGTH}文字以内で入力してください（現在${countChars(nextCodeName)}文字）。`,
          },
          { status: 400 }
        );
      }
      if (nextCodeName !== existingShift.codeName) {
        const dupCode = await prisma.genbaShift.findUnique({
          where: { codeName: nextCodeName },
        });
        if (dupCode) {
          return NextResponse.json(
            { error: `シフト表示名「${nextCodeName}」は既に登録されています。` },
            { status: 400 }
          );
        }
      }

      const newPaidHours =
        body.paidHours !== undefined
          ? Number(body.paidHours)
          : existingShift.paidHours;

      if (isNaN(newPaidHours) || newPaidHours <= 0) {
        return NextResponse.json(
          { error: '実働時間は0より大きい数値を指定してください。' },
          { status: 400 }
        );
      }

      // Check duplicate paidHours in the same Genba
      const duplicateShifts = await prisma.genbaShift.findMany({
        where: {
          genbaId: existingShift.genbaId,
          paidHours: newPaidHours,
          NOT: { id: existingShift.id },
        },
      });

      if (duplicateShifts.length > 0 && !body.confirmDuplicateHours) {
        return NextResponse.json({
          duplicateWarning: true,
          existingShiftNames: duplicateShifts.map((s) => s.codeName),
          message: `この現場には既に同じ実働時間（${newPaidHours}時間）のシフト「${duplicateShifts.map((s) => s.codeName).join('、')}」が存在します。このまま保存してもよろしいですか？`,
        });
      }

      const updatedShift = await prisma.genbaShift.update({
        where: { id: body.id },
        data: {
          codeName: nextCodeName,
          startTime:
            body.startTime !== undefined
              ? body.startTime?.trim() || null
              : undefined,
          endTime:
            body.endTime !== undefined
              ? body.endTime?.trim() || null
              : undefined,
          breakHours:
            body.breakHours !== undefined ? Number(body.breakHours) : undefined,
          paidHours: newPaidHours,
          activeDays: body.activeDays,
          defaultHeadcount:
            body.defaultHeadcount !== undefined
              ? Number(body.defaultHeadcount)
              : undefined,
          dailyHeadcountJson: body.dailyHeadcountJson,
          isActive: body.isActive,
        },
      });

      return NextResponse.json({ shift: updatedShift });
    }

    if (body.name !== undefined) {
      const trimmedGenbaName = body.name.trim();
      if (!trimmedGenbaName) {
        return NextResponse.json(
          { error: '現場名を入力してください。' },
          { status: 400 }
        );
      }
      if (countChars(trimmedGenbaName) > MAX_GENBA_NAME_LENGTH) {
        return NextResponse.json(
          {
            error: `現場名は${MAX_GENBA_NAME_LENGTH}文字以内で入力してください（現在${countChars(trimmedGenbaName)}文字）。`,
          },
          { status: 400 }
        );
      }
    }

    const updatedGenba = await prisma.genba.update({
      where: { id: body.id },
      data: {
        genbaCode: body.genbaCode?.trim(),
        name: body.name?.trim(),
        address: body.address?.trim(),
        tel: body.tel?.trim(),
        managerNote: body.managerNote?.trim(),
        isActive: body.isActive,
      },
    });

    return NextResponse.json({ genba: updatedGenba });
  } catch (err) {
    console.error('Genba PATCH error:', err);
    return NextResponse.json(
      { error: '更新中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!canManageShift(currentUser)) {
      return NextResponse.json(
        { error: '削除権限がありません。' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const type = searchParams.get('type') || 'genba';

    if (!id) {
      return NextResponse.json({ error: 'IDが必要です。' }, { status: 400 });
    }

    if (type === 'shift') {
      await prisma.genbaShift.delete({ where: { id } });
    } else {
      await prisma.genba.delete({ where: { id } });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Genba DELETE error:', err);
    return NextResponse.json(
      { error: '削除中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
