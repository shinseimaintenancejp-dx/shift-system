import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  canAccessShift,
  canManageShift,
  canUserEditSchedule,
  canUserViewAllShiftHours,
  getCurrentUser,
  getEffectiveShiftLevel,
} from '@/lib/auth';
import {
  DEFAULT_OVERTIME_RULES,
  evaluateWeeklyAndCumulativeOvertime,
  OvertimeConfig,
  ShiftSlotInput,
} from '@/lib/overtime-engine';
import {
  bumpRevision,
  clearPresence,
  ConflictItem,
  ConflictPayload,
  formatRange,
  getActiveEditors,
  getRequiredHeadcount,
  getShiftRange,
  getTodayJstDateStr,
  isPastScheduleWeek,
  leavePresence,
  rangesOverlap,
  recordEdit,
  touchPresence,
  WEEKDAY_LABELS,
  withScheduleLock,
} from '@/lib/schedule-concurrency';
import {
  getParticipantSummaries,
  leaveSessionAndRevert,
  maintainEditSession,
  parseSnapshot,
  ParticipantSummary,
} from '@/lib/edit-session';
import { getJapaneseHolidaysMap } from '@/lib/japanese-holidays';

let legacyRemoveShiftCleaned = false;

async function ensureLegacyLogsCleanedOnce(): Promise<void> {
  if (legacyRemoveShiftCleaned) return;
  legacyRemoveShiftCleaned = true;
  try {
    await prisma.scheduleChangeLog.deleteMany({
      where: { actionType: 'REMOVE_SHIFT' },
    });
  } catch {
    legacyRemoveShiftCleaned = false;
  }
}

function addDaysToDateStr(dateStr: string, daysToAdd: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + daysToAdd));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

async function buildPublishedSnapshotJson(scheduleId: string): Promise<string> {
  const [assignments, changeLogs] = await Promise.all([
    prisma.shiftAssignment.findMany({
      where: { scheduleId },
      include: {
        genbaShift: {
          include: { genba: true },
        },
      },
      orderBy: [{ dayOfWeek: 'asc' }, { slotIndex: 'asc' }],
    }),
    prisma.scheduleChangeLog.findMany({
      where: { scheduleId },
      orderBy: { createdAt: 'desc' },
    }),
  ]);
  return JSON.stringify({ assignments, changeLogs });
}

type AssignmentWithShift = Prisma.ShiftAssignmentGetPayload<{
  include: { genbaShift: true };
}>;

function conflictResponse(payload: ConflictPayload) {
  return NextResponse.json(
    { error: payload.title, conflict: payload },
    { status: 409 }
  );
}

function publishedConflictResponse(schedule: {
  revision: number;
  statusChangedByName: string;
}) {
  return conflictResponse({
    title: 'シフトは既に公開されています',
    hardBlocks: [
      {
        code: 'SCHEDULE_ALREADY_PUBLISHED',
        message: `${schedule.statusChangedByName || '他の担当者'}さんがシフトを公開したため、編集モードは終了しました。変更する場合は再度「シフト調整」を行ってください。`,
      },
    ],
    confirms: [],
    currentRevision: schedule.revision,
  });
}

function notParticipantConflictResponse(revision: number) {
  return conflictResponse({
    title: '調整セッションに参加していません',
    hardBlocks: [
      {
        code: 'NOT_PARTICIPANT',
        message:
          'このシフト表を編集するには、先に画面上部の「シフト調整」または「調整に参加」ボタンを押してください。',
      },
    ],
    confirms: [],
    currentRevision: revision,
  });
}

function pastWeekReadOnlyResponse(
  message = '過去の週間シフト表は閲覧専用のため編集できません。'
) {
  return NextResponse.json(
    { error: message, code: 'PAST_WEEK_READONLY' },
    { status: 403 }
  );
}

/**
 * Returns a predicate: was this row's content changed by ANOTHER user after the client's baseRevision?
 * (Own edits never count as conflicts. Slot re-indexing does not bump lastRevision.)
 */
function makeOtherRecentChecker(
  baseRevision: number | null,
  currentRevision: number,
  userId: string
) {
  const stale = baseRevision !== null && baseRevision < currentRevision;
  return (row: { lastRevision: number; updatedByUserId: string | null }) =>
    stale &&
    baseRevision !== null &&
    row.lastRevision > baseRevision &&
    row.updatedByUserId !== userId;
}

function isUniqueViolation(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
  );
}

async function loadOvertimeConfig(): Promise<OvertimeConfig> {
  const cfgRow = await prisma.systemConfig.findUnique({
    where: { key: 'overtime_rules' },
  });
  if (cfgRow?.valueJson) {
    try {
      return { ...DEFAULT_OVERTIME_RULES, ...JSON.parse(cfgRow.valueJson) };
    } catch {
      return DEFAULT_OVERTIME_RULES;
    }
  }
  return DEFAULT_OVERTIME_RULES;
}

/** Re-index remaining slots of an employee/day to 1..N without touching lastRevision. */
async function compactDaySlots(
  tx: Prisma.TransactionClient,
  scheduleId: string,
  employeeId: string,
  dayOfWeek: number
): Promise<void> {
  const remaining = await tx.shiftAssignment.findMany({
    where: { scheduleId, employeeId, dayOfWeek },
    orderBy: { slotIndex: 'asc' },
  });
  for (let i = 0; i < remaining.length; i++) {
    const desiredIndex = i + 1;
    if (remaining[i].slotIndex !== desiredIndex) {
      await tx.shiftAssignment.update({
        where: { id: remaining[i].id },
        data: { slotIndex: desiredIndex },
      });
    }
  }
}

/** 4A: adding would exceed 必要人数 and another editor recently filled this shift/day. */
async function checkHeadcountConflict(params: {
  scheduleId: string;
  dayOfWeek: number;
  shift: {
    id: string;
    codeName: string;
    activeDays: string;
    defaultHeadcount: number;
    dailyHeadcountJson: string;
  };
  excludeAssignmentId: string | null;
  isOtherRecent: (row: {
    lastRevision: number;
    updatedByUserId: string | null;
  }) => boolean;
}): Promise<ConflictItem | null> {
  const required = getRequiredHeadcount(params.shift, params.dayOfWeek);
  if (required <= 0) return null;
  const rows = await prisma.shiftAssignment.findMany({
    where: {
      scheduleId: params.scheduleId,
      dayOfWeek: params.dayOfWeek,
      genbaShiftId: params.shift.id,
    },
    select: {
      id: true,
      lastRevision: true,
      updatedByUserId: true,
      updatedByUserName: true,
    },
  });
  const others = rows.filter((r) => r.id !== params.excludeAssignmentId);
  const countAfter = others.length + 1;
  const recent = others.filter(params.isOtherRecent);
  if (countAfter <= required || recent.length === 0) return null;
  const names = Array.from(
    new Set(recent.map((r) => r.updatedByUserName || '他の担当者'))
  ).join('、');
  const dayLabel = WEEKDAY_LABELS[params.dayOfWeek] || '';
  return {
    code: 'HEADCOUNT_EXCEEDED_CONFIRM',
    message: `直前に「${names}」さんが配置したため、「${params.shift.codeName}」（${dayLabel}）は必要人数に達しています（現在 ${others.length}/${required}名）。このまま追加すると人員超過（${countAfter}/${required}名）となります。`,
  };
}

/** 3A-sub: weekly hours/days exceed the company rule because another editor just changed this employee. */
async function checkOvertimeConflict(params: {
  scheduleId: string;
  employeeId: string;
  employeeName: string;
  dayOfWeek: number;
  addPaidHours: number;
  excludeAssignmentId: string | null;
  baseRevision: number;
  userId: string;
}): Promise<ConflictItem | null> {
  const staleEdits = await prisma.scheduleEdit.findMany({
    where: {
      scheduleId: params.scheduleId,
      employeeId: params.employeeId,
      revision: { gt: params.baseRevision },
      NOT: { userId: params.userId },
    },
    select: { userName: true },
  });
  if (staleEdits.length === 0) return null;

  const config = await loadOvertimeConfig();
  const weekSlots = await prisma.shiftAssignment.findMany({
    where: { scheduleId: params.scheduleId, employeeId: params.employeeId },
    select: { id: true, dayOfWeek: true, paidHours: true },
  });
  const kept = weekSlots.filter((s) => s.id !== params.excludeAssignmentId);
  const total = Number(
    (kept.reduce((sum, s) => sum + s.paidHours, 0) + params.addPaidHours).toFixed(
      2
    )
  );
  const days = new Set(kept.map((s) => s.dayOfWeek));
  days.add(params.dayOfWeek);

  const overHours = total > config.weeklyStandardHours;
  const overDays = days.size > config.maxWeeklyWorkDays;
  if (!overHours && !overDays) return null;

  const names = Array.from(
    new Set(staleEdits.map((e) => e.userName || '他の担当者'))
  ).join('、');
  const parts: string[] = [];
  if (overHours)
    parts.push(`週間合計が ${total}h（上限 ${config.weeklyStandardHours}h）`);
  if (overDays)
    parts.push(`勤務日数が ${days.size}日（上限 ${config.maxWeeklyWorkDays}日）`);
  return {
    code: 'OVERTIME_EXCEEDED_CONFIRM',
    message: `「${names}」さんが直前に「${params.employeeName}」のシフトを変更したため、この割り当てを行うと${parts.join('、')}となります。`,
  };
}

/** Run session housekeeping only when an ADJUSTING schedule actually needs past-week/orphan/auto-remove cleanup. */
async function runAdjustingHousekeepingIfNeeded(
  autoRemoveEditorDays: number
): Promise<void> {
  const adjusting = await prisma.weeklySchedule.findMany({
    where: { deletedAt: null, status: 'ADJUSTING' },
    select: {
      id: true,
      weekEndDate: true,
      editorSessions: { select: { lastActivityAt: true } },
    },
  });
  if (adjusting.length === 0) return;

  const todayJst = getTodayJstDateStr();
  const cutoff = Date.now() - autoRemoveEditorDays * 24 * 60 * 60 * 1000;
  for (const s of adjusting) {
    const needsCleanup =
      isPastScheduleWeek(s.weekEndDate, todayJst) ||
      s.editorSessions.length === 0 ||
      s.editorSessions.some((es) => es.lastActivityAt.getTime() < cutoff);
    if (needsCleanup) {
      await withScheduleLock(s.id, () =>
        maintainEditSession(s.id, autoRemoveEditorDays)
      );
    }
  }
}

export async function GET(req: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: '認証が必要です。' }, { status: 401 });
    }
    if (!canAccessShift(user)) {
      return NextResponse.json(
        { error: 'シフト管理へのアクセス権限がありません。' },
        { status: 403 }
      );
    }

    await ensureLegacyLogsCleanedOnce();

    const isCreator = canManageShift(user);
    const canEdit = canUserEditSchedule(user);
    const { searchParams } = new URL(req.url);
    const requestedWeek = searchParams.get('weekStartDate');
    const isMobileView = searchParams.get('view') === 'mobile';

    const config: OvertimeConfig = await loadOvertimeConfig();
    const todayJst = getTodayJstDateStr();

    // Auto-remove abandoned adjusting participants (>= autoRemoveEditorDays), close past-week/orphan sessions
    await runAdjustingHousekeepingIfNeeded(config.autoRemoveEditorDays);

    const staleCutoff = Date.now() - config.staleEditorDays * 24 * 60 * 60 * 1000;

    // List all non-deleted schedules visible to user
    const rawSchedules = await prisma.weeklySchedule.findMany({
      where: {
        deletedAt: null,
        ...(isCreator ? {} : { status: { in: ['PUBLISHED', 'ADJUSTING'] } }),
      },
      orderBy: { weekStartDate: 'desc' },
      select: {
        id: true,
        weekStartDate: true,
        weekEndDate: true,
        status: true,
        publishedAt: true,
        copySummaryNote: true,
        editorSessions: {
          select: {
            userId: true,
            userName: true,
            lastActivityAt: true,
          },
        },
      },
    });

    const allSchedules = rawSchedules.map((s) => {
      const pastWeek = isPastScheduleWeek(s.weekEndDate, todayJst);
      const isParticipant =
        !pastWeek &&
        canEdit &&
        s.status === 'ADJUSTING' &&
        s.editorSessions.some((es) => es.userId === user.id);
      const hasUnpublishedAdjustments =
        !pastWeek &&
        canEdit &&
        s.status === 'ADJUSTING' &&
        s.editorSessions.length > 0;
      const hasStaleParticipant =
        hasUnpublishedAdjustments &&
        s.editorSessions.some((es) => es.lastActivityAt.getTime() < staleCutoff);

      return {
        id: s.id,
        weekStartDate: s.weekStartDate,
        weekEndDate: s.weekEndDate,
        publishedAt: s.publishedAt,
        copySummaryNote: s.copySummaryNote,
        // DB-authoritative per-account mode (no localStorage / editingWeeks query param)
        status:
          s.status === 'ADJUSTING' && !isParticipant ? 'PUBLISHED' : s.status,
        hasUnpublishedAdjustments,
        participantCount:
          !pastWeek && canEdit && s.status === 'ADJUSTING'
            ? s.editorSessions.length
            : 0,
        hasStaleParticipant,
        isPastWeek: pastWeek,
      };
    });

    // Soft-deleted schedules (visible to シフト管理者 / 最高管理者 for restore)
    const deletedSchedules = isCreator
      ? await prisma.weeklySchedule.findMany({
          where: { NOT: { deletedAt: null } },
          orderBy: { deletedAt: 'desc' },
          select: {
            id: true,
            weekStartDate: true,
            weekEndDate: true,
            status: true,
            deletedAt: true,
            deletedByName: true,
          },
        })
      : [];

    let targetSchedule = null;

    if (requestedWeek) {
      targetSchedule = await prisma.weeklySchedule.findFirst({
        where: { weekStartDate: requestedWeek, deletedAt: null },
        include: {
          assignments: {
            include: {
              genbaShift: {
                include: { genba: true },
              },
            },
            orderBy: [{ dayOfWeek: 'asc' }, { slotIndex: 'asc' }],
          },
          changeLogs: {
            orderBy: { createdAt: 'desc' },
          },
          editorSessions: {
            select: { userId: true },
          },
        },
      });
      if (
        targetSchedule &&
        !isCreator &&
        targetSchedule.status === 'DRAFT'
      ) {
        targetSchedule = null;
      }
    } else if (allSchedules.length > 0) {
      targetSchedule = await prisma.weeklySchedule.findFirst({
        where: { id: allSchedules[0].id, deletedAt: null },
        include: {
          assignments: {
            include: {
              genbaShift: {
                include: { genba: true },
              },
            },
            orderBy: [{ dayOfWeek: 'asc' }, { slotIndex: 'asc' }],
          },
          changeLogs: {
            orderBy: { createdAt: 'desc' },
          },
          editorSessions: {
            select: { userId: true },
          },
        },
      });
    }

    const employees = await prisma.employee.findMany({
      include: {
        leaves: true,
      },
      orderBy: [{ displayOrder: 'asc' }, { employeeCode: 'asc' }],
    });

    const genbas = await prisma.genba.findMany({
      where: { isActive: true },
      include: {
        shifts: {
          where: { isActive: true },
          orderBy: [{ displayOrder: 'asc' }, { paidHours: 'desc' }],
        },
      },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
    });

    const shiftLevel = getEffectiveShiftLevel(user);
    const isLeader = Boolean(user.isShiftManager);
    const isNormalViewer = shiftLevel === 'VIEW_SELF' && !isLeader;

    // Build all-time Genba experience counts per employee -> genbaId -> shiftCount (skip on mobile view)
    const genbaExperienceMap: Record<string, Record<string, number>> = {};
    if (!isMobileView && !isNormalViewer) {
      const allAssignmentsForHistory = await prisma.shiftAssignment.findMany({
        where: {
          schedule: { deletedAt: null },
        },
        select: {
          employeeId: true,
          genbaShift: {
            select: { genbaId: true },
          },
        },
      });

      for (const row of allAssignmentsForHistory) {
        const gId = row.genbaShift.genbaId;
        if (!genbaExperienceMap[row.employeeId]) {
          genbaExperienceMap[row.employeeId] = {};
        }
        genbaExperienceMap[row.employeeId][gId] =
          (genbaExperienceMap[row.employeeId][gId] || 0) + 1;
      }
    }

    const canViewAllShiftHours = canUserViewAllShiftHours(user);
    const selfEmployeeId =
      user.employeeId ||
      employees.find((e) => e.employeeCode === user.loginId)?.id ||
      null;
    const viewerEmployeeId = isNormalViewer ? selfEmployeeId : null;

    // Sanitize employee projection: NEVER expose personal contact/address/birthdate fields on /api/schedules
    const publicEmployees = employees.map((emp) => {
      const isMine = Boolean(selfEmployeeId && emp.id === selfEmployeeId);
      const isManagedByMe =
        isLeader &&
        (emp.managerUserId === user.id ||
          (!emp.managerUserId &&
            Boolean(emp.managerName) &&
            emp.managerName.trim() === user.name.trim()));
      return {
        id: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        furigana: emp.furigana,
        category: emp.category,
        managerUserId: emp.managerUserId,
        managerName: emp.managerName,
        status: emp.status,
        notes: canViewAllShiftHours || isMine ? emp.notes : '',
        isMine,
        isManagedByMe,
        leaves: emp.leaves.map((lv) => ({
          id: lv.id,
          startDate: lv.startDate,
          endDate: lv.endDate,
          reason: canViewAllShiftHours || isMine ? lv.reason : '',
        })),
      };
    });

    const managedEmployeeIds = new Set(
      publicEmployees.filter((e) => e.isManagedByMe).map((e) => e.id)
    );

    const maskGenbaShiftHours = <
      T extends { shifts: Array<{ paidHours: number | null }> },
    >(
      list: T[]
    ) =>
      canViewAllShiftHours
        ? list
        : list.map((g) => ({
            ...g,
            shifts: g.shifts.map((s) => ({ ...s, paidHours: null })),
          }));

    const todayYear = Number(todayJst.slice(0, 4)) || new Date().getFullYear();
    const targetStartYear = targetSchedule
      ? Number(targetSchedule.weekStartDate.slice(0, 4)) || todayYear
      : todayYear;
    const targetEndYear = targetSchedule
      ? Number(targetSchedule.weekEndDate.slice(0, 4)) || todayYear
      : todayYear;
    const holidayMinYear = Math.min(todayYear - 1, targetStartYear - 1);
    const holidayMaxYear = Math.max(todayYear + 2, targetEndYear + 1);
    const holidays = await getJapaneseHolidaysMap(
      `${holidayMinYear}-01-01`,
      `${holidayMaxYear}-12-31`
    );

    if (!targetSchedule) {
      return NextResponse.json({
        schedules: allSchedules,
        deletedSchedules: deletedSchedules.filter(
          (ds) => !isPastScheduleWeek(ds.weekEndDate, todayJst)
        ),
        currentSchedule: null,
        employees: publicEmployees,
        genbas: isNormalViewer || (isMobileView && isLeader) ? [] : maskGenbaShiftHours(genbas),
        evaluations: {},
        genbaExperienceMap,
        holidays,
        config,
        todayJst,
        requestedWeekNotFound: requestedWeek || null,
      });
    }

    const dbStatus = targetSchedule.status;
    const isTargetPastWeek = isPastScheduleWeek(
      targetSchedule.weekEndDate,
      todayJst
    );
    const isTargetParticipant =
      !isTargetPastWeek &&
      canEdit &&
      dbStatus === 'ADJUSTING' &&
      targetSchedule.editorSessions.some((es) => es.userId === user.id);
    const isActivelyEditingTarget =
      !isMobileView &&
      !isTargetPastWeek &&
      ((dbStatus === 'DRAFT' && isCreator) || isTargetParticipant);

    if (isActivelyEditingTarget) {
      touchPresence(targetSchedule.id, user.id, user.name);
    }

    const participants: ParticipantSummary[] =
      !isTargetPastWeek && canEdit && dbStatus === 'ADJUSTING'
        ? await getParticipantSummaries(
            targetSchedule.id,
            targetSchedule.adjustingBaseRevision,
            config.staleEditorDays
          )
        : [];

    const draftEditors =
      !isTargetPastWeek && isCreator && dbStatus === 'DRAFT'
        ? getActiveEditors(targetSchedule.id).map((e) => ({
            userId: e.userId,
            userName: e.userName,
          }))
        : [];

    // Non-participants (including editors who haven't clicked 調整に参加 yet) see publishedSnapshotJson
    let effectiveAssignments = targetSchedule.assignments;
    let effectiveChangeLogs = targetSchedule.changeLogs;
    let effectiveStatus = targetSchedule.status;

    if (dbStatus === 'ADJUSTING' && !isTargetParticipant) {
      if (targetSchedule.publishedSnapshotJson) {
        try {
          const parsed = JSON.parse(targetSchedule.publishedSnapshotJson) as {
            assignments?: typeof targetSchedule.assignments;
            changeLogs?: typeof targetSchedule.changeLogs;
          };
          if (Array.isArray(parsed.assignments)) {
            effectiveAssignments = parsed.assignments;
          }
          if (Array.isArray(parsed.changeLogs)) {
            effectiveChangeLogs = parsed.changeLogs;
          }
        } catch {
          // fallback to current if JSON invalid
        }
      }
      effectiveStatus = 'PUBLISHED';
    }

    // Q7: Cumulative overtime across other weeks:
    // - Editors currently editing (下書き or 調整中 participant) see live working hours across weeks
    // - Staff & read-only viewers see published hours (using publishedSnapshotJson for ADJUSTING weeks, excluding DRAFT)
    const refYearMonth = targetSchedule.weekStartDate.slice(0, 7); // YYYY-MM
    const refYear = targetSchedule.weekStartDate.slice(0, 4); // YYYY

    const otherSchedules = await prisma.weeklySchedule.findMany({
      where: {
        deletedAt: null,
        NOT: { id: targetSchedule.id },
        weekStartDate: {
          gte: `${Number(refYear) - 1}-01-01`,
        },
        ...(isActivelyEditingTarget
          ? isCreator
            ? {}
            : { status: { in: ['PUBLISHED', 'ADJUSTING'] } }
          : { status: { in: ['PUBLISHED', 'ADJUSTING'] } }),
      },
      select: {
        id: true,
        weekStartDate: true,
        status: true,
        publishedSnapshotJson: true,
        assignments: {
          select: {
            employeeId: true,
            paidHours: true,
          },
        },
      },
    });

    const empMonthOvertimeMap: Record<string, Record<string, number>> = {};
    for (const sch of otherSchedules) {
      const ym = sch.weekStartDate.slice(0, 7);
      const empWeekHours: Record<string, number> = {};

      const sourceAssignments =
        !isActivelyEditingTarget && sch.status === 'ADJUSTING'
          ? (parseSnapshot(sch.publishedSnapshotJson)?.assignments ??
              sch.assignments)
          : sch.assignments;

      for (const a of sourceAssignments) {
        empWeekHours[a.employeeId] =
          (empWeekHours[a.employeeId] || 0) + a.paidHours;
      }
      for (const [empId, totalH] of Object.entries(empWeekHours)) {
        const ot = Math.max(0, totalH - config.weeklyStandardHours);
        if (!empMonthOvertimeMap[empId]) empMonthOvertimeMap[empId] = {};
        empMonthOvertimeMap[empId][ym] = Number(
          ((empMonthOvertimeMap[empId][ym] || 0) + ot).toFixed(2)
        );
      }
    }

    const [ry, rm] = refYearMonth.split('-').map(Number);
    const prevMonths: string[] = [];
    for (let mOffset = 1; mOffset <= 5; mOffset++) {
      const dt = new Date(Date.UTC(ry, rm - 1 - mOffset, 1));
      const py = dt.getUTCFullYear();
      const pm = String(dt.getUTCMonth() + 1).padStart(2, '0');
      prevMonths.push(`${py}-${pm}`);
    }

    const evaluations: Record<string, unknown> = {};
    for (const emp of employees) {
      const empAssignments = effectiveAssignments.filter(
        (a) => a.employeeId === emp.id
      );
      const weekSlots: ShiftSlotInput[] = empAssignments.map((a) => ({
        id: a.id,
        dayOfWeek: a.dayOfWeek,
        slotIndex: a.slotIndex,
        genbaShiftId: a.genbaShiftId,
        genbaId: a.genbaShift.genbaId,
        genbaName: a.genbaShift.genba.name,
        codeName: a.genbaShift.codeName,
        startTime: a.genbaShift.startTime,
        endTime: a.genbaShift.endTime,
        paidHours: a.paidHours,
      }));

      const monthMap = empMonthOvertimeMap[emp.id] || {};
      const monthlyOvertimeOtherWeeks = monthMap[refYearMonth] || 0;
      const recentMonthsOvertime = prevMonths.map((ym) => monthMap[ym] || 0);

      let yearlyOvertimeOtherWeeks = 0;
      let monthsOver45hOtherMonths = 0;
      for (const [ym, ot] of Object.entries(monthMap)) {
        if (ym.startsWith(refYear)) {
          yearlyOvertimeOtherWeeks += ot;
          if (ym !== refYearMonth && ot > config.monthlyLimitOvertimeHours) {
            monthsOver45hOtherMonths += 1;
          }
        }
      }

      evaluations[emp.id] = evaluateWeeklyAndCumulativeOvertime({
        employeeId: emp.id,
        weekSlots,
        config,
        monthlyOvertimeOtherWeeks,
        recentMonthsOvertime,
        yearlyOvertimeOtherWeeks,
        monthsOver45hOtherMonths,
      });
    }

    const sanitizedAssignments = canViewAllShiftHours
      ? effectiveAssignments
      : effectiveAssignments.map((a) => {
          const isOwnShift =
            Boolean(selfEmployeeId) && a.employeeId === selfEmployeeId;
          if (isOwnShift) return a;
          return {
            ...a,
            paidHours: null,
            genbaShift: {
              ...a.genbaShift,
              paidHours: null,
            },
          };
        });

    const sanitizedChangeLogs = canViewAllShiftHours
      ? effectiveChangeLogs
      : effectiveChangeLogs.map((lg) => {
          const isOwnLog =
            Boolean(selfEmployeeId) &&
            (lg.fromEmployeeId === selfEmployeeId ||
              lg.toEmployeeId === selfEmployeeId);
          return isOwnLog ? lg : { ...lg, paidHours: null };
        });

    const currentSchedulePayload = {
      id: targetSchedule.id,
      weekStartDate: targetSchedule.weekStartDate,
      weekEndDate: targetSchedule.weekEndDate,
      status: effectiveStatus,
      publishedAt: targetSchedule.publishedAt,
      copySummaryNote: targetSchedule.copySummaryNote,
      revision: targetSchedule.revision,
      statusChangedByName: targetSchedule.statusChangedByName,
      isPastWeek: isTargetPastWeek,
      hasUnpublishedAdjustments:
        !isTargetPastWeek &&
        canEdit &&
        dbStatus === 'ADJUSTING' &&
        participants.length > 0,
      participants,
      draftEditors,
      assignments: sanitizedAssignments,
      changeLogs: sanitizedChangeLogs,
    };

    const visibleGenbasForUser = isNormalViewer
      ? (() => {
          if (!viewerEmployeeId) return [];
          const myGenbaIds = new Set(
            effectiveAssignments
              .filter((a) => a.employeeId === viewerEmployeeId)
              .map((a) => a.genbaShift.genbaId)
          );
          return maskGenbaShiftHours(
            genbas.filter((g) => myGenbaIds.has(g.id))
          );
        })()
      : isMobileView && isLeader
        ? (() => {
            const relevantGenbaIds = new Set(
              effectiveAssignments
                .filter(
                  (a) =>
                    (selfEmployeeId && a.employeeId === selfEmployeeId) ||
                    managedEmployeeIds.has(a.employeeId)
                )
                .map((a) => a.genbaShift.genbaId)
            );
            return maskGenbaShiftHours(
              genbas.filter((g) => relevantGenbaIds.has(g.id))
            );
          })()
        : maskGenbaShiftHours(genbas);

    const visibleEvaluations = canViewAllShiftHours
      ? evaluations
      : selfEmployeeId && evaluations[selfEmployeeId]
        ? { [selfEmployeeId]: evaluations[selfEmployeeId] }
        : {};

    return NextResponse.json({
      schedules: allSchedules,
      deletedSchedules: deletedSchedules.filter(
        (ds) => !isPastScheduleWeek(ds.weekEndDate, todayJst)
      ),
      currentSchedule: currentSchedulePayload,
      employees: publicEmployees,
      genbas: visibleGenbasForUser,
      evaluations: visibleEvaluations,
      genbaExperienceMap,
      holidays,
      config,
      todayJst,
    });
  } catch (err) {
    console.error('Schedules GET error:', err);
    return NextResponse.json(
      { error: 'スケジュール取得中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: '認証が必要です。' }, { status: 401 });
    }
    if (!canUserEditSchedule(user)) {
      return NextResponse.json(
        { error: 'シフト編集権限がありません。' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      action:
        | 'init_week'
        | 'delete_week'
        | 'restore_week'
        | 'purge_deleted_week'
        | 'upsert_slot'
        | 'delete_slot'
        | 'handover_shifts'
        | 'update_status'
        | 'discard_adjustments'
        | 'remove_participant'
        | 'sync'
        | 'presence_leave';
      // init_week
      weekStartDate?: string;
      mode?: 'BLANK' | 'COPY_PREVIOUS';
      sourceWeekStartDate?: string;
      // delete_week / restore_week / remove_participant
      scheduleId?: string;
      confirmAdjustingDelete?: boolean;
      targetUserId?: string;
      // upsert_slot / delete_slot
      employeeId?: string;
      dayOfWeek?: number;
      slotIndex?: number;
      genbaShiftId?: string | null;
      deleteMode?: 'DELETE_COMPLETELY' | 'RESTORE_TO_ORIGINAL';
      customPaidHours?: number;
      note?: string;
      // Concurrency control (調整中の同時編集)
      baseRevision?: number;
      expectedAssignmentId?: string | null;
      // handover_shifts
      fromEmployeeId?: string;
      reason?: string;
      transfers?: {
        assignmentId: string;
        toEmployeeId: string | null;
      }[];
      // update_status
      status?: 'DRAFT' | 'PUBLISHED' | 'ADJUSTING';
      confirmPublish?: boolean;
      expectedRevision?: number;
      // sync
      sinceRevision?: number;
    };

    // -----------------------------------------------------------------------
    // init_week: create a new weekly schedule (DRAFT)
    // -----------------------------------------------------------------------
    if (body.action === 'init_week') {
      if (!canManageShift(user)) {
        return NextResponse.json(
          { error: '新しい週のシフト表を作成する権限がありません。' },
          { status: 403 }
        );
      }
      const weekStartDate = (body.weekStartDate || '').trim();
      if (!weekStartDate) {
        return NextResponse.json(
          { error: '対象週の月曜日を指定してください。' },
          { status: 400 }
        );
      }

      const weekEndDate = addDaysToDateStr(weekStartDate, 6);
      if (isPastScheduleWeek(weekEndDate)) {
        return NextResponse.json(
          {
            error:
              '過去の週のシフト表は新規作成・編集できません。今週または来週以降の月曜日を指定してください。',
            code: 'PAST_WEEK_READONLY',
          },
          { status: 400 }
        );
      }

      const existing = await prisma.weeklySchedule.findUnique({
        where: { weekStartDate },
      });
      if (existing) {
        if (existing.deletedAt) {
          return NextResponse.json(
            {
              error: `対象週（${weekStartDate}〜）は削除済みのシフト表に存在します。上部の「削除済み（復元）」から復元するか、完全削除してから新規作成してください。`,
            },
            { status: 400 }
          );
        }
        return NextResponse.json(
          { error: `対象週（${weekStartDate}〜）のシフト表は既に存在します。` },
          { status: 400 }
        );
      }

      const mode = body.mode || 'BLANK';
      if (mode === 'BLANK') {
        const created = await prisma.weeklySchedule.create({
          data: {
            weekStartDate,
            weekEndDate,
            status: 'DRAFT',
            createdByName: user?.name || '管理者',
            copySummaryNote: '空白のシフト表として新規作成',
          },
        });
        return NextResponse.json({
          schedule: created,
          copyResult: {
            copiedEmployeeCount: 0,
            skippedLeaveEmployees: [],
            skippedResignedCount: 0,
            message: '空白の週間シフト表を作成しました。',
          },
        });
      }

      // COPY_PREVIOUS mode (exclude soft-deleted weeks)
      const prevSchedule = body.sourceWeekStartDate
        ? await prisma.weeklySchedule.findFirst({
            where: {
              weekStartDate: body.sourceWeekStartDate,
              deletedAt: null,
            },
            include: { assignments: true },
          })
        : await prisma.weeklySchedule.findFirst({
            where: {
              weekStartDate: { lt: weekStartDate },
              deletedAt: null,
            },
            orderBy: { weekStartDate: 'desc' },
            include: { assignments: true },
          });

      if (!prevSchedule) {
        const created = await prisma.weeklySchedule.create({
          data: {
            weekStartDate,
            weekEndDate,
            status: 'DRAFT',
            createdByName: user?.name || '管理者',
            copySummaryNote: '前週データがないため空白で作成',
          },
        });
        return NextResponse.json({
          schedule: created,
          copyResult: {
            copiedEmployeeCount: 0,
            skippedLeaveEmployees: [],
            skippedResignedCount: 0,
            message:
              'コピー元の前週データが見つからなかったため、空白のシフト表を作成しました。',
          },
        });
      }

      // If source week is currently ADJUSTING, copy from its published snapshot unless creator wants live?
      // Creators copying previous week expect published baseline if non-participant, or live if DRAFT/PUBLISHED:
      const sourceAssignments =
        prevSchedule.status === 'ADJUSTING'
          ? (parseSnapshot(prevSchedule.publishedSnapshotJson)?.assignments ??
              prevSchedule.assignments)
          : prevSchedule.assignments;

      const employees = await prisma.employee.findMany({
        include: { leaves: true },
      });
      const empById = new Map(employees.map((e) => [e.id, e]));

      const copiedEmployeeIds = new Set<string>();
      const skippedLeaveEmployeesMap = new Map<string, string>();
      const skippedResignedIds = new Set<string>();

      const assignmentsToCreate: {
        employeeId: string;
        workDate: string;
        dayOfWeek: number;
        slotIndex: number;
        genbaShiftId: string;
        paidHours: number;
      }[] = [];

      for (const a of sourceAssignments) {
        const emp = empById.get(a.employeeId);
        if (!emp) continue;

        if (emp.status === 'RESIGNED') {
          skippedResignedIds.add(emp.id);
          continue;
        }

        const targetWorkDate = addDaysToDateStr(
          weekStartDate,
          a.dayOfWeek - 1
        );

        const overlappingLeave = emp.leaves.find(
          (lv) => lv.startDate <= weekEndDate && lv.endDate >= weekStartDate
        );

        if (emp.status === 'ON_LEAVE' || overlappingLeave) {
          const reasonText = overlappingLeave
            ? `${emp.fullName}（${overlappingLeave.startDate}〜${overlappingLeave.endDate} ${overlappingLeave.reason || '一時休職'}）`
            : `${emp.fullName}（一時休職中）`;
          skippedLeaveEmployeesMap.set(emp.id, reasonText);
          continue;
        }

        copiedEmployeeIds.add(emp.id);
        assignmentsToCreate.push({
          employeeId: emp.id,
          workDate: targetWorkDate,
          dayOfWeek: a.dayOfWeek,
          slotIndex: a.slotIndex,
          genbaShiftId: a.genbaShiftId,
          paidHours: a.paidHours,
        });
      }

      const skippedLeaveList = Array.from(skippedLeaveEmployeesMap.values());
      const summaryParts: string[] = [
        `前週（${prevSchedule.weekStartDate}〜）からスタッフ ${copiedEmployeeIds.size} 名分のシフトをコピーしました。`,
      ];
      if (skippedLeaveList.length > 0) {
        summaryParts.push(
          `一時休職中のためコピー対象外（${skippedLeaveList.length}名）：${skippedLeaveList.join('、')}`
        );
      }
      if (skippedResignedIds.size > 0) {
        summaryParts.push(`退職済スキップ：${skippedResignedIds.size}名`);
      }

      const summaryNote = summaryParts.join(' / ');

      const created = await prisma.$transaction(async (tx) => {
        const sch = await tx.weeklySchedule.create({
          data: {
            weekStartDate,
            weekEndDate,
            status: 'DRAFT',
            createdByName: user?.name || '管理者',
            copySummaryNote: summaryNote,
          },
        });

        for (const item of assignmentsToCreate) {
          await tx.shiftAssignment.create({
            data: {
              scheduleId: sch.id,
              ...item,
            },
          });
        }

        return sch;
      });

      return NextResponse.json({
        schedule: created,
        copyResult: {
          copiedEmployeeCount: copiedEmployeeIds.size,
          skippedLeaveEmployees: skippedLeaveList,
          skippedResignedCount: skippedResignedIds.size,
          message: summaryNote,
        },
      });
    }

    // -----------------------------------------------------------------------
    // delete_week: Soft Delete (Q6 — only シフト管理者 / 最高管理者; warns if ADJUSTING)
    // -----------------------------------------------------------------------
    if (body.action === 'delete_week') {
      if (!canManageShift(user)) {
        return NextResponse.json(
          { error: '週間シフト表を削除する権限がありません。' },
          { status: 403 }
        );
      }
      if (!body.scheduleId) {
        return NextResponse.json(
          { error: '削除対象のスケジュールIDが必要です。' },
          { status: 400 }
        );
      }
      const scheduleId = body.scheduleId;

      return await withScheduleLock(scheduleId, async () => {
        const target = await prisma.weeklySchedule.findUnique({
          where: { id: scheduleId },
          include: { editorSessions: true },
        });
        if (!target || target.deletedAt) {
          return NextResponse.json(
            { error: '削除対象の週間シフトが見つかりません。' },
            { status: 404 }
          );
        }

        if (isPastScheduleWeek(target.weekEndDate)) {
          return pastWeekReadOnlyResponse(
            '過去の週間シフト表は閲覧専用のため削除できません。'
          );
        }

        if (target.status === 'ADJUSTING' && !body.confirmAdjustingDelete) {
          const names = target.editorSessions
            .map((s) => s.userName)
            .filter(Boolean)
            .join('、');
          const who = names
            ? `担当者「${names}」（計${target.editorSessions.length}名）`
            : '担当者';
          return conflictResponse({
            title: '調整中の週間シフト表の削除確認',
            hardBlocks: [],
            confirms: [
              {
                code: 'DELETE_ADJUSTING_CONFIRM',
                message: `現在、${who}がこの週間シフト表を「調整中」です。このまま削除すると、未公開の調整内容は破棄され、シフト表は「削除済み（復元可能）」へ移動します。本当に削除してもよろしいですか？`,
              },
            ],
            currentRevision: target.revision,
          });
        }

        // If it was ADJUSTING, revert to published snapshot first so restoring later restores clean published state
        if (target.status === 'ADJUSTING') {
          await leaveSessionAndRevert(
            scheduleId,
            '__delete_cleanup__',
            user.name || '管理者'
          );
          // Ensure any remaining sessions are also cleared and snapshot restored
          const remaining = await prisma.scheduleEditorSession.findMany({
            where: { scheduleId },
          });
          for (const s of remaining) {
            await leaveSessionAndRevert(
              scheduleId,
              s.userId,
              user.name || '管理者'
            );
          }
        }

        clearPresence(target.id);
        await prisma.weeklySchedule.update({
          where: { id: target.id },
          data: {
            deletedAt: new Date(),
            deletedByName: user.name || '管理者',
            revision: { increment: 1 },
          },
        });

        return NextResponse.json({
          ok: true,
          softDeleted: true,
          deletedWeekStartDate: target.weekStartDate,
        });
      });
    }

    // -----------------------------------------------------------------------
    // restore_week: Restore a soft-deleted weekly schedule (Q6)
    // -----------------------------------------------------------------------
    if (body.action === 'restore_week') {
      if (!canManageShift(user)) {
        return NextResponse.json(
          { error: '削除済みの週間シフト表を復元する権限がありません。' },
          { status: 403 }
        );
      }
      if (!body.scheduleId) {
        return NextResponse.json(
          { error: '復元対象のスケジュールIDが必要です。' },
          { status: 400 }
        );
      }
      const scheduleId = body.scheduleId;

      return await withScheduleLock(scheduleId, async () => {
        const target = await prisma.weeklySchedule.findUnique({
          where: { id: scheduleId },
        });
        if (!target || !target.deletedAt) {
          return NextResponse.json(
            { error: '復元対象の削除済みシフト表が見つかりません。' },
            { status: 404 }
          );
        }

        if (isPastScheduleWeek(target.weekEndDate)) {
          return pastWeekReadOnlyResponse(
            '過去の週間シフト表は変更・復元できません。'
          );
        }

        await prisma.weeklySchedule.update({
          where: { id: scheduleId },
          data: {
            deletedAt: null,
            deletedByName: '',
            revision: { increment: 1 },
          },
        });

        const cfg = await loadOvertimeConfig();
        await maintainEditSession(scheduleId, cfg.autoRemoveEditorDays);

        return NextResponse.json({
          ok: true,
          restoredWeekStartDate: target.weekStartDate,
        });
      });
    }

    // -----------------------------------------------------------------------
    // purge_deleted_week: Permanently remove an already soft-deleted schedule
    // -----------------------------------------------------------------------
    if (body.action === 'purge_deleted_week') {
      if (!canManageShift(user)) {
        return NextResponse.json(
          { error: '完全削除する権限がありません。' },
          { status: 403 }
        );
      }
      if (!body.scheduleId) {
        return NextResponse.json(
          { error: '削除対象のスケジュールIDが必要です。' },
          { status: 400 }
        );
      }
      const target = await prisma.weeklySchedule.findUnique({
        where: { id: body.scheduleId },
      });
      if (!target || !target.deletedAt) {
        return NextResponse.json(
          { error: '完全削除できるのは削除済みのシフト表のみです。' },
          { status: 400 }
        );
      }
      clearPresence(target.id);
      await prisma.weeklySchedule.delete({ where: { id: target.id } });
      return NextResponse.json({
        ok: true,
        purgedWeekStartDate: target.weekStartDate,
      });
    }

    // -----------------------------------------------------------------------
    // Auto-sync (5s polling) + presence heartbeat for BOTH 調整中 and 下書き
    // -----------------------------------------------------------------------
    if (body.action === 'sync') {
      if (!body.scheduleId) {
        return NextResponse.json(
          { error: 'スケジュールIDが必要です。' },
          { status: 400 }
        );
      }
      const cfg = await loadOvertimeConfig();
      await runAdjustingHousekeepingIfNeeded(cfg.autoRemoveEditorDays);

      const sch = await prisma.weeklySchedule.findUnique({
        where: { id: body.scheduleId },
        select: {
          id: true,
          status: true,
          revision: true,
          adjustingBaseRevision: true,
          statusChangedByName: true,
          deletedAt: true,
          deletedByName: true,
          editorSessions: {
            select: { userId: true },
          },
        },
      });
      if (!sch || sch.deletedAt) {
        return NextResponse.json({
          revision: sch?.revision ?? 0,
          status: 'DELETED',
          statusChangedByName: sch?.deletedByName || '管理者',
          editors: [],
          participants: [],
          edits: [],
        });
      }

      const isCreator = canManageShift(user);
      const isParticipant =
        sch.status === 'ADJUSTING' &&
        sch.editorSessions.some((es) => es.userId === user.id);

      // If week is ADJUSTING in DB, but this user was removed from the session by a manager (or auto-removed)
      if (sch.status === 'ADJUSTING' && !isParticipant) {
        leavePresence(sch.id, user.id);
        const participants = await getParticipantSummaries(
          sch.id,
          sch.adjustingBaseRevision,
          cfg.staleEditorDays
        );
        return NextResponse.json({
          revision: sch.revision,
          status: 'PUBLISHED',
          removedFromSession: true,
          statusChangedByName: sch.statusChangedByName,
          editors: [],
          participants,
          edits: [],
        });
      }

      if (
        (sch.status === 'ADJUSTING' && isParticipant) ||
        (sch.status === 'DRAFT' && isCreator)
      ) {
        touchPresence(sch.id, user.id, user.name);
      }

      const since =
        typeof body.sinceRevision === 'number' ? body.sinceRevision : null;
      const edits =
        since !== null && sch.revision > since
          ? await prisma.scheduleEdit.findMany({
              where: {
                scheduleId: sch.id,
                revision: { gt: since },
                NOT: { userId: user.id },
              },
              orderBy: { revision: 'asc' },
              take: 50,
              select: {
                userName: true,
                employeeId: true,
                employeeName: true,
                dayOfWeek: true,
                summary: true,
              },
            })
          : [];

      const participants =
        sch.status === 'ADJUSTING'
          ? await getParticipantSummaries(
              sch.id,
              sch.adjustingBaseRevision,
              cfg.staleEditorDays
            )
          : [];

      return NextResponse.json({
        revision: sch.revision,
        status: sch.status,
        statusChangedByName: sch.statusChangedByName,
        editors:
          sch.status === 'ADJUSTING' || sch.status === 'DRAFT'
            ? getActiveEditors(sch.id).map((e) => ({
                userId: e.userId,
                userName: e.userName,
              }))
            : [],
        participants,
        edits,
      });
    }

    if (body.action === 'presence_leave') {
      if (body.scheduleId) {
        leavePresence(body.scheduleId, user.id);
      }
      return NextResponse.json({ ok: true });
    }

    // -----------------------------------------------------------------------
    // upsert_slot: add / change / delete one shift slot (with conflict & session check)
    // -----------------------------------------------------------------------
    if (body.action === 'upsert_slot') {
      const {
        scheduleId,
        employeeId,
        dayOfWeek,
        slotIndex,
        genbaShiftId,
        deleteMode,
      } = body;

      if (!scheduleId || !employeeId || !dayOfWeek || !slotIndex) {
        return NextResponse.json(
          { error: '必須パラメータが不足しています。' },
          { status: 400 }
        );
      }

      const baseRevision =
        typeof body.baseRevision === 'number' ? body.baseRevision : null;
      const expectedAssignmentId = body.expectedAssignmentId;

      return await withScheduleLock(scheduleId, async () => {
        const schedule = await prisma.weeklySchedule.findUnique({
          where: { id: scheduleId },
        });
        if (!schedule || schedule.deletedAt) {
          return NextResponse.json(
            { error: '対象スケジュールが見つかりません。' },
            { status: 404 }
          );
        }

        if (isPastScheduleWeek(schedule.weekEndDate)) {
          return pastWeekReadOnlyResponse();
        }

        if (schedule.status === 'DRAFT' && !canManageShift(user)) {
          return NextResponse.json(
            {
              error:
                '下書き中のシフトは作成権限を持つ管理者のみ編集できます。',
            },
            { status: 403 }
          );
        }

        if (schedule.status === 'PUBLISHED') {
          return publishedConflictResponse(schedule);
        }

        // Enforce participation in ADJUSTING session
        if (schedule.status === 'ADJUSTING') {
          const mySession = await prisma.scheduleEditorSession.findUnique({
            where: {
              scheduleId_userId: { scheduleId, userId: user.id },
            },
          });
          if (!mySession) {
            return notParticipantConflictResponse(schedule.revision);
          }
        }

        const employee = await prisma.employee.findUnique({
          where: { id: employeeId },
        });
        if (!employee) {
          return NextResponse.json(
            { error: '対象スタッフが見つかりません。' },
            { status: 404 }
          );
        }

        const isPostPublish = schedule.status === 'ADJUSTING';
        const editorName = user.name || '管理者';
        const dayLabel = WEEKDAY_LABELS[dayOfWeek] || '';
        const isOtherRecent = makeOtherRecentChecker(
          baseRevision,
          schedule.revision,
          user.id
        );

        let target: AssignmentWithShift | null = null;
        if (expectedAssignmentId) {
          const found = await prisma.shiftAssignment.findUnique({
            where: { id: expectedAssignmentId },
            include: { genbaShift: true },
          });
          if (
            found &&
            found.scheduleId === scheduleId &&
            found.employeeId === employeeId &&
            found.dayOfWeek === dayOfWeek
          ) {
            target = found;
          }
        } else if (expectedAssignmentId === undefined) {
          target = await prisma.shiftAssignment.findUnique({
            where: {
              scheduleId_employeeId_dayOfWeek_slotIndex: {
                scheduleId,
                employeeId,
                dayOfWeek,
                slotIndex,
              },
            },
            include: { genbaShift: true },
          });
        }

        // ---------------- DELETE ----------------
        if (!genbaShiftId) {
          if (!target) {
            if (expectedAssignmentId) {
              return conflictResponse({
                title: 'シフトは既に削除されています',
                hardBlocks: [
                  {
                    code: 'SLOT_ALREADY_DELETED',
                    message: `「${employee.fullName}」の${dayLabel}の対象シフトは、他の担当者によって既に削除・変更されています。画面を最新状態に更新しました。`,
                  },
                ],
                confirms: [],
                currentRevision: schedule.revision,
              });
            }
            return NextResponse.json({
              ok: true,
              deleted: false,
              revision: schedule.revision,
            });
          }

          if (isOtherRecent(target)) {
            return conflictResponse({
              title: '編集の競合が検出されました',
              hardBlocks: [],
              confirms: [
                {
                  code: 'SLOT_MODIFIED_CONFLICT',
                  message: `直前に「${target.updatedByUserName || '他の担当者'}」さんが「${employee.fullName}」の${dayLabel}のシフトを「${target.genbaShift.codeName}」へ変更しました。変更後のこのシフトを削除してもよろしいですか？`,
                },
              ],
              currentRevision: schedule.revision,
              resolvedAssignmentId: target.id,
            });
          }

          const existingSlot = target;
          const newRevision = await prisma.$transaction(async (tx) => {
            const rev = await bumpRevision(tx, scheduleId);

            await tx.shiftAssignment.delete({ where: { id: existingSlot.id } });
            await compactDaySlots(tx, scheduleId, employeeId, dayOfWeek);

            await recordEdit(tx, {
              scheduleId,
              revision: rev,
              userId: user.id,
              userName: editorName,
              employeeId,
              employeeName: employee.fullName,
              dayOfWeek,
              genbaShiftId: existingSlot.genbaShiftId,
              summary: `${dayLabel}「${existingSlot.genbaShift.codeName}」を削除`,
            });

            if (isPostPublish) {
              await tx.scheduleEditorSession.update({
                where: {
                  scheduleId_userId: { scheduleId, userId: user.id },
                },
                data: { lastActivityAt: new Date(), userName: editorName },
              });
            }

            if (
              existingSlot.replacedFromEmployeeId ||
              existingSlot.replacedFromEmployeeName
            ) {
              const origEmp = existingSlot.replacedFromEmployeeId
                ? await tx.employee.findUnique({
                    where: { id: existingSlot.replacedFromEmployeeId },
                  })
                : existingSlot.replacedFromEmployeeName
                  ? await tx.employee.findFirst({
                      where: {
                        fullName: existingSlot.replacedFromEmployeeName,
                      },
                    })
                  : null;

              const matchingLog = await tx.scheduleChangeLog.findFirst({
                where: {
                  scheduleId,
                  dayOfWeek,
                  ...(origEmp
                    ? { fromEmployeeId: origEmp.id }
                    : existingSlot.replacedFromEmployeeName
                      ? {
                          fromEmployeeName:
                            existingSlot.replacedFromEmployeeName,
                        }
                      : {}),
                  toEmployeeId: employeeId,
                  genbaShiftName: existingSlot.genbaShift.codeName,
                },
                orderBy: { createdAt: 'desc' },
              });

              if (matchingLog) {
                await tx.scheduleChangeLog.delete({
                  where: { id: matchingLog.id },
                });
              }

              // 元担当者へ戻す
              if (deleteMode === 'RESTORE_TO_ORIGINAL' && origEmp) {
                const origDaySlots = await tx.shiftAssignment.findMany({
                  where: { scheduleId, employeeId: origEmp.id, dayOfWeek },
                  orderBy: { slotIndex: 'desc' },
                });

                const alreadyHasSameShift = origDaySlots.some(
                  (s) => s.genbaShiftId === existingSlot.genbaShiftId
                );

                if (!alreadyHasSameShift) {
                  const nextOrigSlotIdx =
                    origDaySlots.length > 0 ? origDaySlots[0].slotIndex + 1 : 1;

                  await tx.shiftAssignment.create({
                    data: {
                      scheduleId,
                      employeeId: origEmp.id,
                      workDate: existingSlot.workDate,
                      dayOfWeek,
                      slotIndex: nextOrigSlotIdx,
                      genbaShiftId: existingSlot.genbaShiftId,
                      paidHours: existingSlot.paidHours,
                      updatedByUserId: user.id,
                      lastRevision: rev,
                    },
                  });

                  await recordEdit(tx, {
                    scheduleId,
                    revision: rev,
                    userId: user.id,
                    userName: editorName,
                    employeeId: origEmp.id,
                    employeeName: origEmp.fullName,
                    dayOfWeek,
                    genbaShiftId: existingSlot.genbaShiftId,
                    summary: `${dayLabel}「${existingSlot.genbaShift.codeName}」を元担当者へ戻しました`,
                  });
                }
              }
            }
            return rev;
          });

          if (isPostPublish || schedule.status === 'DRAFT') {
            touchPresence(scheduleId, user.id, editorName);
          }

          return NextResponse.json({
            ok: true,
            deleted: true,
            restored: deleteMode === 'RESTORE_TO_ORIGINAL',
            revision: newRevision,
          });
        }

        // ---------------- ADD / CHANGE ----------------
        const shift = await prisma.genbaShift.findUnique({
          where: { id: genbaShiftId },
        });
        if (!shift) {
          return NextResponse.json(
            { error: '指定されたシフト枠が見つかりません。' },
            { status: 404 }
          );
        }

        if (target && target.genbaShiftId === genbaShiftId) {
          return NextResponse.json({
            assignment: target,
            revision: schedule.revision,
          });
        }

        const hardBlocks: ConflictItem[] = [];
        const confirms: ConflictItem[] = [];
        let resolvedAssignmentId: string | null = target?.id ?? null;

        // 2A: slot-level conflict
        if (expectedAssignmentId && !target) {
          resolvedAssignmentId = null;
          confirms.push({
            code: 'SLOT_DELETED_CONFLICT',
            message: `直前に他の担当者が「${employee.fullName}」の${dayLabel}の対象シフトを削除・変更しました。「${shift.codeName}」を新しいシフト枠として追加しますか？`,
          });
        } else if (target && isOtherRecent(target)) {
          confirms.push({
            code: 'SLOT_MODIFIED_CONFLICT',
            message: `直前に「${target.updatedByUserName || '他の担当者'}」さんが「${employee.fullName}」の${dayLabel}のシフトを「${target.genbaShift.codeName}」へ変更しました。あなたの変更「${shift.codeName}」で上書きしてもよろしいですか？`,
          });
        }

        const daySlots = await prisma.shiftAssignment.findMany({
          where: { scheduleId, employeeId, dayOfWeek },
          include: { genbaShift: true },
          orderBy: { slotIndex: 'asc' },
        });
        const otherDaySlots = daySlots.filter((s) => s.id !== target?.id);

        // Duplicate shift on the same day (always blocked)
        const dup = otherDaySlots.find((s) => s.genbaShiftId === genbaShiftId);
        if (dup) {
          hardBlocks.push({
            code: 'DUPLICATE_SHIFT_HARD_BLOCK',
            message: isOtherRecent(dup)
              ? `「${employee.fullName}」には、${dup.updatedByUserName || '他の担当者'}さんが直前に同日の別枠へ「${dup.genbaShift.codeName}」を割り当てたため、同じシフトは追加できません。`
              : `このスタッフは同日の別枠に既に「${dup.genbaShift.codeName}」が割り当てられています。`,
          });
        }

        // 3A: time overlap with a shift another editor just assigned -> hard block
        const newRange = getShiftRange(shift);
        if (newRange) {
          for (const s of otherDaySlots) {
            if (!isOtherRecent(s) || s.genbaShiftId === genbaShiftId) continue;
            const r = getShiftRange(s.genbaShift);
            if (r && rangesOverlap(newRange, r)) {
              hardBlocks.push({
                code: 'TIME_OVERLAP_HARD_BLOCK',
                message: `「${employee.fullName}」には、${s.updatedByUserName || '他の担当者'}さんが直前に「${s.genbaShift.codeName}（${formatRange(s.genbaShift)}）」を割り当てたため、この時間帯は空きがありません。別のスタッフを選択してください。`,
              });
            }
          }
        }

        const paidHours =
          body.customPaidHours !== undefined &&
          !isNaN(Number(body.customPaidHours))
            ? Number(body.customPaidHours)
            : shift.paidHours;

        if (
          hardBlocks.length === 0 &&
          baseRevision !== null &&
          baseRevision < schedule.revision
        ) {
          const headcountMsg = await checkHeadcountConflict({
            scheduleId,
            dayOfWeek,
            shift,
            excludeAssignmentId: target?.id ?? null,
            isOtherRecent,
          });
          if (headcountMsg) confirms.push(headcountMsg);

          const overtimeMsg = await checkOvertimeConflict({
            scheduleId,
            employeeId,
            employeeName: employee.fullName,
            dayOfWeek,
            addPaidHours: paidHours,
            excludeAssignmentId: target?.id ?? null,
            baseRevision,
            userId: user.id,
          });
          if (overtimeMsg) confirms.push(overtimeMsg);
        }

        if (hardBlocks.length > 0 || confirms.length > 0) {
          return conflictResponse({
            title:
              hardBlocks.length > 0
                ? 'シフトを割り当てできません'
                : '編集の競合が検出されました',
            hardBlocks,
            confirms: hardBlocks.length > 0 ? [] : confirms,
            currentRevision: schedule.revision,
            resolvedAssignmentId,
          });
        }

        const workDate = addDaysToDateStr(
          schedule.weekStartDate,
          dayOfWeek - 1
        );

        try {
          const result = await prisma.$transaction(async (tx) => {
            const rev = await bumpRevision(tx, scheduleId);
            let assignment;

            if (target) {
              assignment = await tx.shiftAssignment.update({
                where: { id: target.id },
                data: {
                  genbaShiftId,
                  paidHours,
                  updatedByUserName: isPostPublish ? editorName : undefined,
                  updatedByUserId: user.id,
                  lastRevision: rev,
                  note: body.note !== undefined ? body.note : undefined,
                },
              });
            } else {
              const occupied = new Set(daySlots.map((s) => s.slotIndex));
              const nextIndex =
                daySlots.length > 0
                  ? Math.max(...daySlots.map((s) => s.slotIndex)) + 1
                  : 1;
              const finalIndex = occupied.has(slotIndex)
                ? nextIndex
                : slotIndex;

              assignment = await tx.shiftAssignment.create({
                data: {
                  scheduleId,
                  employeeId,
                  workDate,
                  dayOfWeek,
                  slotIndex: finalIndex,
                  genbaShiftId,
                  paidHours,
                  updatedByUserName: isPostPublish ? editorName : null,
                  updatedByUserId: user.id,
                  lastRevision: rev,
                  note: body.note || '',
                },
              });
            }

            if (isPostPublish) {
              await tx.scheduleChangeLog.create({
                data: {
                  scheduleId,
                  dayOfWeek,
                  workDate,
                  actionType: 'ADD_SHIFT',
                  toEmployeeId: employee.id,
                  toEmployeeName: employee.fullName,
                  genbaShiftName: shift.codeName,
                  paidHours,
                  changedByName: editorName,
                  changedByUserId: user.id,
                  reason: body.note || '公開後のシフト追加・更新',
                },
              });

              await tx.scheduleEditorSession.update({
                where: {
                  scheduleId_userId: { scheduleId, userId: user.id },
                },
                data: { lastActivityAt: new Date(), userName: editorName },
              });
            }

            await recordEdit(tx, {
              scheduleId,
              revision: rev,
              userId: user.id,
              userName: editorName,
              employeeId,
              employeeName: employee.fullName,
              dayOfWeek,
              genbaShiftId,
              summary: target
                ? `${dayLabel}「${target.genbaShift.codeName}」→「${shift.codeName}」`
                : `${dayLabel}「${shift.codeName}」を追加`,
            });

            return { assignment, rev };
          });

          if (isPostPublish || schedule.status === 'DRAFT') {
            touchPresence(scheduleId, user.id, editorName);
          }

          return NextResponse.json({
            assignment: result.assignment,
            revision: result.rev,
          });
        } catch (err) {
          if (isUniqueViolation(err)) {
            return conflictResponse({
              title: 'シフトを割り当てできません',
              hardBlocks: [
                {
                  code: 'DUPLICATE_SHIFT_HARD_BLOCK',
                  message: `「${employee.fullName}」の${dayLabel}には、同じシフトが既に割り当てられています。画面を最新状態に更新しました。`,
                },
              ],
              confirms: [],
              currentRevision: schedule.revision,
            });
          }
          throw err;
        }
      });
    }

    // -----------------------------------------------------------------------
    // handover_shifts: 日程調整 (all-or-nothing, enforces participation)
    // -----------------------------------------------------------------------
    if (body.action === 'handover_shifts') {
      const { scheduleId, fromEmployeeId, dayOfWeek, transfers, reason } = body;
      if (
        !scheduleId ||
        !fromEmployeeId ||
        !dayOfWeek ||
        !Array.isArray(transfers)
      ) {
        return NextResponse.json(
          { error: '日程調整の必須パラメータが不足しています。' },
          { status: 400 }
        );
      }

      const baseRevision =
        typeof body.baseRevision === 'number' ? body.baseRevision : null;

      return await withScheduleLock(scheduleId, async () => {
        const schedule = await prisma.weeklySchedule.findUnique({
          where: { id: scheduleId },
        });
        const fromEmployee = await prisma.employee.findUnique({
          where: { id: fromEmployeeId },
        });

        if (!schedule || schedule.deletedAt || !fromEmployee) {
          return NextResponse.json(
            { error: '対象データが見つかりません。' },
            { status: 404 }
          );
        }

        if (isPastScheduleWeek(schedule.weekEndDate)) {
          return pastWeekReadOnlyResponse(
            '過去の週間シフト表は閲覧専用のため日程調整できません。'
          );
        }

        if (schedule.status === 'DRAFT') {
          return NextResponse.json(
            {
              error:
                '下書き状態では日程調整はできません。シフトを公開した後に実行してください。',
            },
            { status: 400 }
          );
        }

        if (schedule.status === 'PUBLISHED') {
          return publishedConflictResponse(schedule);
        }

        if (schedule.status === 'ADJUSTING') {
          const mySession = await prisma.scheduleEditorSession.findUnique({
            where: {
              scheduleId_userId: { scheduleId, userId: user.id },
            },
          });
          if (!mySession) {
            return notParticipantConflictResponse(schedule.revision);
          }
        }

        const dayLabel = WEEKDAY_LABELS[dayOfWeek] || '';
        const isOtherRecent = makeOtherRecentChecker(
          baseRevision,
          schedule.revision,
          user.id
        );
        const isStale =
          baseRevision !== null && baseRevision < schedule.revision;

        const hardBlocks: ConflictItem[] = [];
        const confirms: ConflictItem[] = [];

        type PlannedTransfer = {
          orig: AssignmentWithShift;
          toEmployee: { id: string; fullName: string } | null;
        };
        const planned: PlannedTransfer[] = [];

        for (const item of transfers) {
          const orig = await prisma.shiftAssignment.findUnique({
            where: { id: item.assignmentId },
            include: { genbaShift: true },
          });
          if (
            !orig ||
            orig.scheduleId !== scheduleId ||
            orig.employeeId !== fromEmployee.id ||
            orig.dayOfWeek !== dayOfWeek
          ) {
            hardBlocks.push({
              code: 'SLOT_ALREADY_DELETED',
              message: `「${fromEmployee.fullName}」の${dayLabel}の対象シフトの一部は、他の担当者によって既に変更・削除されています。画面を最新状態に更新しましたので、内容を確認して再度実行してください。`,
            });
            continue;
          }
          if (isOtherRecent(orig)) {
            confirms.push({
              code: 'SLOT_MODIFIED_CONFLICT',
              message: `直前に「${orig.updatedByUserName || '他の担当者'}」さんが「${fromEmployee.fullName}」の${dayLabel}のシフトを「${orig.genbaShift.codeName}」へ変更しています。この内容で日程調整を続行しますか？`,
            });
          }
          let toEmployee: { id: string; fullName: string } | null = null;
          if (item.toEmployeeId) {
            toEmployee = await prisma.employee.findUnique({
              where: { id: item.toEmployeeId },
              select: { id: true, fullName: true },
            });
            if (!toEmployee) {
              hardBlocks.push({
                code: 'SLOT_ALREADY_DELETED',
                message: '引継先のスタッフが見つかりません。',
              });
              continue;
            }
          }
          planned.push({ orig, toEmployee });
        }

        const byReceiver = new Map<string, PlannedTransfer[]>();
        for (const p of planned) {
          if (!p.toEmployee) continue;
          const list = byReceiver.get(p.toEmployee.id) || [];
          list.push(p);
          byReceiver.set(p.toEmployee.id, list);
        }

        for (const [toId, items] of byReceiver) {
          const toName = items[0].toEmployee?.fullName || '';
          const existing = await prisma.shiftAssignment.findMany({
            where: { scheduleId, employeeId: toId, dayOfWeek },
            include: { genbaShift: true },
          });

          for (const p of items) {
            const dupRow = existing.find(
              (s) => s.genbaShiftId === p.orig.genbaShiftId
            );
            if (dupRow) {
              hardBlocks.push({
                code: 'DUPLICATE_SHIFT_HARD_BLOCK',
                message: isOtherRecent(dupRow)
                  ? `「${toName}」には、${dupRow.updatedByUserName || '他の担当者'}さんが直前に「${dupRow.genbaShift.codeName}」を割り当てたため、同じシフトは引き継げません。別のスタッフを選択してください。`
                  : `「${toName}」には同日に既に「${p.orig.genbaShift.codeName}」が割り当てられています。`,
              });
              continue;
            }
            const newRange = getShiftRange(p.orig.genbaShift);
            if (!newRange) continue;
            for (const s of existing) {
              if (!isOtherRecent(s)) continue;
              const r = getShiftRange(s.genbaShift);
              if (r && rangesOverlap(newRange, r)) {
                hardBlocks.push({
                  code: 'TIME_OVERLAP_HARD_BLOCK',
                  message: `「${toName}」には、${s.updatedByUserName || '他の担当者'}さんが直前に「${s.genbaShift.codeName}（${formatRange(s.genbaShift)}）」を割り当てたため、「${p.orig.genbaShift.codeName}」の時間帯は空きがありません。別のスタッフを選択してください。`,
                });
              }
            }
          }

          if (isStale && baseRevision !== null) {
            const addHours = items.reduce(
              (sum, p) => sum + p.orig.paidHours,
              0
            );
            const overtimeMsg = await checkOvertimeConflict({
              scheduleId,
              employeeId: toId,
              employeeName: toName,
              dayOfWeek,
              addPaidHours: addHours,
              excludeAssignmentId: null,
              baseRevision,
              userId: user.id,
            });
            if (overtimeMsg) confirms.push(overtimeMsg);
          }
        }

        if (hardBlocks.length > 0 || confirms.length > 0) {
          return conflictResponse({
            title:
              hardBlocks.length > 0
                ? '日程調整を実行できません（全件未反映）'
                : '編集の競合が検出されました',
            hardBlocks,
            confirms: hardBlocks.length > 0 ? [] : confirms,
            currentRevision: schedule.revision,
          });
        }

        const workDate = addDaysToDateStr(
          schedule.weekStartDate,
          dayOfWeek - 1
        );
        const managerName = user.name || '管理者';

        const newRevision = await prisma.$transaction(async (tx) => {
          const rev = await bumpRevision(tx, scheduleId);

          for (const p of planned) {
            const orig = p.orig;
            if (p.toEmployee) {
              const toEmployee = p.toEmployee;
              const existingSlots = await tx.shiftAssignment.findMany({
                where: { scheduleId, employeeId: toEmployee.id, dayOfWeek },
                orderBy: { slotIndex: 'desc' },
              });
              if (
                existingSlots.some(
                  (s) => s.genbaShiftId === orig.genbaShiftId
                )
              ) {
                throw new Error(
                  `${toEmployee.fullName} には同日に既に「${orig.genbaShift.codeName}」が割り当てられています。`
                );
              }
              const nextSlotIndex =
                existingSlots.length > 0 ? existingSlots[0].slotIndex + 1 : 1;

              await tx.shiftAssignment.delete({ where: { id: orig.id } });

              await tx.shiftAssignment.create({
                data: {
                  scheduleId,
                  employeeId: toEmployee.id,
                  workDate,
                  dayOfWeek,
                  slotIndex: nextSlotIndex,
                  genbaShiftId: orig.genbaShiftId,
                  paidHours: orig.paidHours,
                  replacedFromEmployeeId: fromEmployee.id,
                  replacedFromEmployeeName: fromEmployee.fullName,
                  updatedByUserName: managerName,
                  updatedByUserId: user.id,
                  lastRevision: rev,
                  note: reason || `${fromEmployee.fullName}より急遽引継`,
                },
              });

              await tx.scheduleChangeLog.create({
                data: {
                  scheduleId,
                  dayOfWeek,
                  workDate,
                  actionType: 'REASSIGN',
                  fromEmployeeId: fromEmployee.id,
                  fromEmployeeName: fromEmployee.fullName,
                  toEmployeeId: toEmployee.id,
                  toEmployeeName: toEmployee.fullName,
                  genbaShiftName: orig.genbaShift.codeName,
                  paidHours: orig.paidHours,
                  changedByName: managerName,
                  changedByUserId: user.id,
                  reason: reason || '急遽欠勤による日程調整',
                },
              });

              await recordEdit(tx, {
                scheduleId,
                revision: rev,
                userId: user.id,
                userName: managerName,
                employeeId: toEmployee.id,
                employeeName: toEmployee.fullName,
                dayOfWeek,
                genbaShiftId: orig.genbaShiftId,
                summary: `${dayLabel}「${orig.genbaShift.codeName}」を${fromEmployee.fullName}より引継`,
              });
              await recordEdit(tx, {
                scheduleId,
                revision: rev,
                userId: user.id,
                userName: managerName,
                employeeId: fromEmployee.id,
                employeeName: fromEmployee.fullName,
                dayOfWeek,
                genbaShiftId: orig.genbaShiftId,
                summary: `${dayLabel}「${orig.genbaShift.codeName}」→ ${toEmployee.fullName}`,
              });
            } else {
              await tx.shiftAssignment.delete({ where: { id: orig.id } });

              await tx.scheduleChangeLog.create({
                data: {
                  scheduleId,
                  dayOfWeek,
                  workDate,
                  actionType: 'ABSENT',
                  fromEmployeeId: fromEmployee.id,
                  fromEmployeeName: fromEmployee.fullName,
                  genbaShiftName: orig.genbaShift.codeName,
                  paidHours: orig.paidHours,
                  changedByName: managerName,
                  changedByUserId: user.id,
                  reason: reason || '急遽欠勤（未割当）',
                },
              });

              await recordEdit(tx, {
                scheduleId,
                revision: rev,
                userId: user.id,
                userName: managerName,
                employeeId: fromEmployee.id,
                employeeName: fromEmployee.fullName,
                dayOfWeek,
                genbaShiftId: orig.genbaShiftId,
                summary: `${dayLabel}「${orig.genbaShift.codeName}」→ 未割当`,
              });
            }
          }

          await compactDaySlots(tx, scheduleId, fromEmployee.id, dayOfWeek);
          await tx.scheduleEditorSession.update({
            where: {
              scheduleId_userId: { scheduleId, userId: user.id },
            },
            data: { lastActivityAt: new Date(), userName: managerName },
          });
          return rev;
        });

        touchPresence(scheduleId, user.id, managerName);
        return NextResponse.json({ ok: true, revision: newRevision });
      });
    }

    // -----------------------------------------------------------------------
    // update_status: 下書き -> 公開, 公開 <-> 調整中 (DB editor sessions + 5A offline & online)
    // -----------------------------------------------------------------------
    if (body.action === 'update_status') {
      const scheduleId = body.scheduleId;
      const requestedStatus = body.status;
      if (!scheduleId || !requestedStatus) {
        return NextResponse.json(
          { error: 'スケジュールIDとステータスが必要です。' },
          { status: 400 }
        );
      }

      return await withScheduleLock(scheduleId, async () => {
        const existingSchedule = await prisma.weeklySchedule.findUnique({
          where: { id: scheduleId },
        });
        if (!existingSchedule || existingSchedule.deletedAt) {
          return NextResponse.json(
            { error: '対象スケジュールが見つかりません。' },
            { status: 404 }
          );
        }
        if (isPastScheduleWeek(existingSchedule.weekEndDate)) {
          return pastWeekReadOnlyResponse(
            '過去の週間シフト表は閲覧専用のためステータスを変更できません。'
          );
        }
        const editorName = user.name || '管理者';

        // 1. 下書き -> 公開 (schedule creators only)
        if (existingSchedule.status === 'DRAFT') {
          if (!canManageShift(user)) {
            return NextResponse.json(
              { error: '下書きを公開する権限がありません。' },
              { status: 403 }
            );
          }
          if (requestedStatus !== 'PUBLISHED') {
            return NextResponse.json({ schedule: existingSchedule });
          }
          const snapJson = await buildPublishedSnapshotJson(scheduleId);
          await prisma.weeklySchedule.updateMany({
            where: { id: scheduleId, status: 'DRAFT' },
            data: {
              status: 'PUBLISHED',
              publishedAt: new Date(),
              publishedSnapshotJson: snapJson,
              statusChangedByName: editorName,
              revision: { increment: 1 },
            },
          });
          clearPresence(scheduleId);
          const updated = await prisma.weeklySchedule.findUnique({
            where: { id: scheduleId },
          });
          return NextResponse.json({ schedule: updated });
        }

        // 2. Once published, cannot revert back to 下書き
        if (requestedStatus === 'DRAFT') {
          return NextResponse.json(
            {
              error:
                '公開済みのシフトは下書きへ戻せません。「公開」と「調整中」を切り替えてください。',
            },
            { status: 400 }
          );
        }

        // 3. 公開 -> 調整中 (or joining an active 調整中 session)
        if (requestedStatus === 'ADJUSTING') {
          const now = new Date();

          if (existingSchedule.status === 'ADJUSTING') {
            const otherSessions = await prisma.scheduleEditorSession.findMany({
              where: {
                scheduleId,
                NOT: { userId: user.id },
              },
            });
            await prisma.scheduleEditorSession.upsert({
              where: {
                scheduleId_userId: { scheduleId, userId: user.id },
              },
              update: {
                lastActivityAt: now,
                userName: editorName,
              },
              create: {
                scheduleId,
                userId: user.id,
                userName: editorName,
                joinedAt: now,
                lastActivityAt: now,
              },
            });
            touchPresence(scheduleId, user.id, editorName);
            return NextResponse.json({
              schedule: existingSchedule,
              alreadyAdjusting: otherSessions.length > 0,
            });
          }

          const snapJson = await buildPublishedSnapshotJson(scheduleId);
          const updated = await prisma.$transaction(async (tx) => {
            await tx.scheduleEditorSession.deleteMany({
              where: { scheduleId },
            });
            await tx.scheduleEditorSession.create({
              data: {
                scheduleId,
                userId: user.id,
                userName: editorName,
                joinedAt: now,
                lastActivityAt: now,
              },
            });
            return await tx.weeklySchedule.update({
              where: { id: scheduleId },
              data: {
                status: 'ADJUSTING',
                publishedSnapshotJson: snapJson,
                adjustingBaseRevision: existingSchedule.revision,
                adjustingStartedAt: now,
                statusChangedByName: editorName,
                revision: { increment: 1 },
              },
            });
          });
          touchPresence(scheduleId, user.id, editorName);
          return NextResponse.json({ schedule: updated });
        }

        // 4. 調整中 -> 公開 (5A + Item H: include BOTH online and offline persisted participants)
        if (requestedStatus === 'PUBLISHED') {
          if (existingSchedule.status === 'PUBLISHED') {
            return NextResponse.json({
              schedule: existingSchedule,
              alreadyPublished: true,
            });
          }

          const mySession = await prisma.scheduleEditorSession.findUnique({
            where: {
              scheduleId_userId: { scheduleId, userId: user.id },
            },
          });
          if (!mySession) {
            return notParticipantConflictResponse(existingSchedule.revision);
          }

          const cfg = await loadOvertimeConfig();
          const [sessions, sessionEdits] = await Promise.all([
            prisma.scheduleEditorSession.findMany({ where: { scheduleId } }),
            prisma.scheduleEdit.findMany({
              where: {
                scheduleId,
                revision: { gt: existingSchedule.adjustingBaseRevision },
              },
              select: { userId: true, userName: true, revision: true },
            }),
          ]);

          const perUser = new Map<
            string,
            { userName: string; revs: Set<number>; lastActivityAt?: Date }
          >();
          for (const s of sessions) {
            perUser.set(s.userId, {
              userName: s.userName,
              revs: new Set<number>(),
              lastActivityAt: s.lastActivityAt,
            });
          }
          for (const e of sessionEdits) {
            const cur = perUser.get(e.userId) || {
              userName: e.userName,
              revs: new Set<number>(),
            };
            cur.revs.add(e.revision);
            perUser.set(e.userId, cur);
          }

          const onlineIds = new Set(
            getActiveEditors(scheduleId).map((e) => e.userId)
          );
          const staleCutoff =
            Date.now() - cfg.staleEditorDays * 24 * 60 * 60 * 1000;

          const hasOtherParticipants = Array.from(perUser.keys()).some(
            (uid) => uid !== user.id
          );

          const confirmed =
            body.confirmPublish === true &&
            body.expectedRevision === existingSchedule.revision;

          if (hasOtherParticipants && !confirmed) {
            const summary: {
              userName: string;
              changeCount: number;
              isMe: boolean;
              isActive: boolean;
              isStale: boolean;
            }[] = [];

            const meEntry = perUser.get(user.id);
            summary.push({
              userName: editorName,
              changeCount: meEntry ? meEntry.revs.size : 0,
              isMe: true,
              isActive: true,
              isStale: false,
            });

            for (const [uid, v] of perUser) {
              if (uid === user.id) continue;
              summary.push({
                userName: v.userName,
                changeCount: v.revs.size,
                isMe: false,
                isActive: onlineIds.has(uid),
                isStale: Boolean(
                  v.lastActivityAt &&
                    v.lastActivityAt.getTime() < staleCutoff
                ),
              });
            }

            return NextResponse.json(
              {
                error: 'シフト公開の確認（複数名による調整）',
                conflict: {
                  title: 'シフト公開の確認（複数名による調整）',
                  hardBlocks: [],
                  confirms: [
                    {
                      code: 'PUBLISH_CONFIRM_REQUIRED',
                      message:
                        '今すぐ公開すると、オンライン・オフラインを含むすべての参加者の変更内容がスタッフ全員に公開され、調整モードが終了します。',
                    },
                  ],
                  currentRevision: existingSchedule.revision,
                } satisfies ConflictPayload,
                publishSummary: summary,
              },
              { status: 409 }
            );
          }

          const snapJson = await buildPublishedSnapshotJson(scheduleId);
          const updated = await prisma.$transaction(async (tx) => {
            await tx.scheduleEditorSession.deleteMany({
              where: { scheduleId },
            });
            return await tx.weeklySchedule.update({
              where: { id: scheduleId },
              data: {
                status: 'PUBLISHED',
                publishedAt: new Date(),
                publishedSnapshotJson: snapJson,
                statusChangedByName: editorName,
                revision: { increment: 1 },
              },
            });
          });
          clearPresence(scheduleId);
          return NextResponse.json({ schedule: updated });
        }

        return NextResponse.json(
          { error: '不正なステータスです。' },
          { status: 400 }
        );
      });
    }

    // -----------------------------------------------------------------------
    // discard_adjustments: 保存しない — cell-level partial revert of THIS user's changes (Q4)
    // -----------------------------------------------------------------------
    if (body.action === 'discard_adjustments') {
      const scheduleId = body.scheduleId;
      if (!scheduleId) {
        return NextResponse.json(
          { error: 'スケジュールIDが必要です。' },
          { status: 400 }
        );
      }

      return await withScheduleLock(scheduleId, async () => {
        const existingSchedule = await prisma.weeklySchedule.findUnique({
          where: { id: scheduleId },
        });
        if (!existingSchedule || existingSchedule.deletedAt) {
          return NextResponse.json(
            { error: '対象スケジュールが見つかりません。' },
            { status: 404 }
          );
        }

        if (isPastScheduleWeek(existingSchedule.weekEndDate)) {
          const cfg = await loadOvertimeConfig();
          await maintainEditSession(scheduleId, cfg.autoRemoveEditorDays);
          return pastWeekReadOnlyResponse();
        }

        leavePresence(scheduleId, user.id);

        const leaveResult = await leaveSessionAndRevert(
          scheduleId,
          user.id,
          user.name || '管理者'
        );
        if (leaveResult.closedSession) {
          clearPresence(scheduleId);
        }

        return NextResponse.json({
          ok: true,
          ...leaveResult,
        });
      });
    }

    // -----------------------------------------------------------------------
    // remove_participant: Manager removes an abandoned/other participant & reverts their changes (Q5)
    // -----------------------------------------------------------------------
    if (body.action === 'remove_participant') {
      if (!canManageShift(user)) {
        return NextResponse.json(
          { error: '調整セッションの参加者を解除する権限がありません。' },
          { status: 403 }
        );
      }
      const { scheduleId, targetUserId } = body;
      if (!scheduleId || !targetUserId) {
        return NextResponse.json(
          { error: 'スケジュールIDと対象ユーザーIDが必要です。' },
          { status: 400 }
        );
      }

      return await withScheduleLock(scheduleId, async () => {
        const targetSession = await prisma.scheduleEditorSession.findUnique({
          where: {
            scheduleId_userId: { scheduleId, userId: targetUserId },
          },
        });
        if (!targetSession) {
          return NextResponse.json(
            { error: '指定された担当者は既に調整セッションから退出しています。' },
            { status: 404 }
          );
        }

        leavePresence(scheduleId, targetUserId);
        const leaveResult = await leaveSessionAndRevert(
          scheduleId,
          targetUserId,
          user.name || '管理者'
        );
        if (leaveResult.closedSession) {
          clearPresence(scheduleId);
        }

        return NextResponse.json({
          ok: true,
          removedUserName: targetSession.userName,
          ...leaveResult,
        });
      });
    }

    return NextResponse.json(
      { error: '不正なアクションです。' },
      { status: 400 }
    );
  } catch (err) {
    console.error('Schedules POST error:', err);
    const msg =
      err instanceof Error
        ? err.message
        : 'スケジュール処理中にエラーが発生しました。';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
