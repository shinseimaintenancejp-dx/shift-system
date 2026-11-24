import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import {
  clearPresence,
  getActiveEditors,
  isPastScheduleWeek,
  WEEKDAY_LABELS,
} from './schedule-concurrency';

/**
 * Shared 調整中 (adjusting) session management.
 *
 * Model (agreed): ONE shared adjusting copy per week. Every participant edits the
 * same live data; viewers / non-participants see `publishedSnapshotJson` until
 * someone presses 公開確定 (which publishes everyone's changes).
 *
 * Participants are persisted in `ScheduleEditorSession`, so closing the tab or
 * shutting down the PC keeps the user in 調整中 (edits themselves are written to
 * the DB immediately on every operation — there is no separate "save" step).
 *
 * Leaving without saving (保存しない) / manager removal / auto-removal revert ONLY
 * the leaving participant's own changes:
 *   - unit of revert = cell (employee × day)
 *   - cells changed in the same operation (revision) form a group — e.g. a
 *     handover touches the absent employee's cell and the receiver's cell — and a
 *     group is reverted all-or-nothing
 *   - a group is kept (not reverted) if any of its cells was also changed by
 *     another participant during this session; those cells are reported back
 *   - when the leaving user is the LAST participant, the whole week is restored to
 *     the published snapshot and the status returns to 公開
 */

type Tx = Prisma.TransactionClient;

interface SnapshotAssignment {
  id: string;
  employeeId: string;
  workDate: string;
  dayOfWeek: number;
  slotIndex: number;
  genbaShiftId: string;
  paidHours: number;
  replacedFromEmployeeId?: string | null;
  replacedFromEmployeeName?: string | null;
  updatedByUserName?: string | null;
  updatedByUserId?: string | null;
  lastRevision?: number;
  note?: string;
}

interface SnapshotLog {
  id: string;
  dayOfWeek: number;
  workDate?: string;
  actionType: string;
  fromEmployeeId?: string | null;
  fromEmployeeName?: string;
  toEmployeeId?: string | null;
  toEmployeeName?: string;
  genbaShiftName?: string;
  paidHours?: number;
  changedByName?: string;
  changedByUserId?: string | null;
  reason?: string;
  createdAt?: string;
}

interface ParsedSnapshot {
  assignments: SnapshotAssignment[];
  changeLogs: SnapshotLog[];
}

export function parseSnapshot(json: string | null | undefined): ParsedSnapshot | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as Partial<ParsedSnapshot>;
    if (!Array.isArray(parsed.assignments)) return null;
    return {
      assignments: parsed.assignments,
      changeLogs: Array.isArray(parsed.changeLogs) ? parsed.changeLogs : [],
    };
  } catch {
    return null;
  }
}

const cellKey = (employeeId: string, dayOfWeek: number) => `${employeeId}|${dayOfWeek}`;

function splitCellKey(key: string): { employeeId: string; dayOfWeek: number } {
  const [employeeId, day] = key.split('|');
  return { employeeId, dayOfWeek: Number(day) };
}

function assignmentCreateData(scheduleId: string, a: SnapshotAssignment) {
  return {
    id: a.id,
    scheduleId,
    employeeId: a.employeeId,
    workDate: a.workDate,
    dayOfWeek: a.dayOfWeek,
    slotIndex: a.slotIndex,
    genbaShiftId: a.genbaShiftId,
    paidHours: a.paidHours,
    replacedFromEmployeeId: a.replacedFromEmployeeId ?? null,
    replacedFromEmployeeName: a.replacedFromEmployeeName ?? null,
    updatedByUserName: a.updatedByUserName ?? null,
    updatedByUserId: a.updatedByUserId ?? null,
    lastRevision: a.lastRevision ?? 0,
    note: a.note ?? '',
  };
}

function logCreateData(scheduleId: string, l: SnapshotLog) {
  return {
    id: l.id,
    scheduleId,
    dayOfWeek: l.dayOfWeek,
    workDate: l.workDate ?? '',
    actionType: l.actionType,
    fromEmployeeId: l.fromEmployeeId ?? null,
    fromEmployeeName: l.fromEmployeeName ?? '',
    toEmployeeId: l.toEmployeeId ?? null,
    toEmployeeName: l.toEmployeeName ?? '',
    genbaShiftName: l.genbaShiftName ?? '',
    paidHours: l.paidHours ?? 0,
    changedByName: l.changedByName ?? '',
    changedByUserId: l.changedByUserId ?? null,
    reason: l.reason ?? '',
    ...(l.createdAt ? { createdAt: new Date(l.createdAt) } : {}),
  };
}

const logTouchesCell = (
  l: { dayOfWeek: number; fromEmployeeId?: string | null; toEmployeeId?: string | null },
  employeeId: string,
  dayOfWeek: number
) =>
  l.dayOfWeek === dayOfWeek &&
  (l.fromEmployeeId === employeeId || l.toEmployeeId === employeeId);

/** Restore the whole week to the published snapshot (used when the last participant leaves). */
async function restoreWholeWeek(tx: Tx, scheduleId: string, snapshot: ParsedSnapshot) {
  await tx.shiftAssignment.deleteMany({ where: { scheduleId } });
  for (const a of snapshot.assignments) {
    await tx.shiftAssignment.create({ data: assignmentCreateData(scheduleId, a) });
  }
  await tx.scheduleChangeLog.deleteMany({ where: { scheduleId } });
  for (const l of snapshot.changeLogs) {
    await tx.scheduleChangeLog.create({ data: logCreateData(scheduleId, l) });
  }
}

/** Restore a single cell (employee × day) and the change logs that reference it. */
async function restoreCell(
  tx: Tx,
  scheduleId: string,
  employeeId: string,
  dayOfWeek: number,
  snapshot: ParsedSnapshot,
  recreatedLogIds: Set<string>
) {
  await tx.shiftAssignment.deleteMany({ where: { scheduleId, employeeId, dayOfWeek } });
  for (const a of snapshot.assignments) {
    if (a.employeeId === employeeId && a.dayOfWeek === dayOfWeek) {
      await tx.shiftAssignment.create({ data: assignmentCreateData(scheduleId, a) });
    }
  }

  const snapshotLogIds = new Set(snapshot.changeLogs.map((l) => l.id));
  const currentLogs = await tx.scheduleChangeLog.findMany({
    where: {
      scheduleId,
      dayOfWeek,
      OR: [{ fromEmployeeId: employeeId }, { toEmployeeId: employeeId }],
    },
    select: { id: true },
  });
  const currentIds = new Set(currentLogs.map((l) => l.id));
  // Logs created during the session for this cell -> remove
  const toDelete = currentLogs.filter((l) => !snapshotLogIds.has(l.id)).map((l) => l.id);
  if (toDelete.length > 0) {
    await tx.scheduleChangeLog.deleteMany({ where: { id: { in: toDelete } } });
  }
  // Published logs for this cell that were removed during the session -> bring back
  for (const l of snapshot.changeLogs) {
    if (
      logTouchesCell(l, employeeId, dayOfWeek) &&
      !currentIds.has(l.id) &&
      !recreatedLogIds.has(l.id)
    ) {
      await tx.scheduleChangeLog.create({ data: logCreateData(scheduleId, l) });
      recreatedLogIds.add(l.id);
    }
  }
}

export interface LeaveResult {
  /** true if the week went back to 公開 (last participant left) */
  closedSession: boolean;
  revertedCellCount: number;
  /** Cells kept because another participant also changed them */
  keptCells: { employeeName: string; dayLabel: string }[];
}

/**
 * Remove `userId` from the shared adjusting session of `scheduleId` and revert only
 * their own changes. MUST be called inside withScheduleLock(scheduleId).
 */
export async function leaveSessionAndRevert(
  scheduleId: string,
  userId: string,
  actorName: string
): Promise<LeaveResult> {
  const schedule = await prisma.weeklySchedule.findUnique({ where: { id: scheduleId } });
  if (!schedule || schedule.status !== 'ADJUSTING') {
    await prisma.scheduleEditorSession.deleteMany({ where: { scheduleId, userId } });
    return { closedSession: false, revertedCellCount: 0, keptCells: [] };
  }

  const snapshot = parseSnapshot(schedule.publishedSnapshotJson);
  const sessions = await prisma.scheduleEditorSession.findMany({ where: { scheduleId } });
  const remaining = sessions.filter((s) => s.userId !== userId);

  // ---- Last participant leaves: restore the whole week and return to 公開 ----
  if (remaining.length === 0) {
    await prisma.$transaction(async (tx) => {
      if (snapshot) {
        await restoreWholeWeek(tx, scheduleId, snapshot);
      }
      await tx.scheduleEdit.deleteMany({
        where: { scheduleId, revision: { gt: schedule.adjustingBaseRevision } },
      });
      await tx.scheduleEditorSession.deleteMany({ where: { scheduleId } });
      await tx.weeklySchedule.update({
        where: { id: scheduleId },
        data: {
          status: 'PUBLISHED',
          statusChangedByName: actorName,
          revision: { increment: 1 },
        },
      });
    });
    return { closedSession: true, revertedCellCount: 0, keptCells: [] };
  }

  // ---- Others are still adjusting: revert only this user's own cells ----
  const edits = await prisma.scheduleEdit.findMany({
    where: { scheduleId, revision: { gt: schedule.adjustingBaseRevision } },
    select: { id: true, userId: true, employeeId: true, dayOfWeek: true, revision: true },
  });
  const mine = edits.filter((e) => e.userId === userId);
  const touchedByOthers = new Set(
    edits.filter((e) => e.userId !== userId).map((e) => cellKey(e.employeeId, e.dayOfWeek))
  );

  // Group cells changed in the same operation (union-find by revision)
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    const p = parent.get(k);
    if (p === undefined || p === k) {
      parent.set(k, k);
      return k;
    }
    const root = find(p);
    parent.set(k, root);
    return root;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  const cellsByRevision = new Map<number, string[]>();
  for (const e of mine) {
    const k = cellKey(e.employeeId, e.dayOfWeek);
    find(k);
    const list = cellsByRevision.get(e.revision) || [];
    list.push(k);
    cellsByRevision.set(e.revision, list);
  }
  for (const cells of cellsByRevision.values()) {
    for (let i = 1; i < cells.length; i++) union(cells[0], cells[i]);
  }
  const groups = new Map<string, string[]>();
  for (const k of parent.keys()) {
    const root = find(k);
    const list = groups.get(root) || [];
    list.push(k);
    groups.set(root, list);
  }

  const revertCells: string[] = [];
  const keptCellKeys: string[] = [];
  for (const cells of groups.values()) {
    if (cells.some((k) => touchedByOthers.has(k))) {
      keptCellKeys.push(...cells);
    } else {
      revertCells.push(...cells);
    }
  }

  await prisma.$transaction(async (tx) => {
    if (snapshot) {
      const recreatedLogIds = new Set<string>();
      for (const k of revertCells) {
        const { employeeId, dayOfWeek } = splitCellKey(k);
        await restoreCell(tx, scheduleId, employeeId, dayOfWeek, snapshot, recreatedLogIds);
      }
    }
    const revertSet = new Set(revertCells);
    const editIdsToDelete = mine
      .filter((e) => revertSet.has(cellKey(e.employeeId, e.dayOfWeek)))
      .map((e) => e.id);
    if (editIdsToDelete.length > 0) {
      await tx.scheduleEdit.deleteMany({ where: { id: { in: editIdsToDelete } } });
    }
    await tx.scheduleEditorSession.deleteMany({ where: { scheduleId, userId } });
    await tx.weeklySchedule.update({
      where: { id: scheduleId },
      data: { revision: { increment: 1 } },
    });
  });

  let keptCells: LeaveResult['keptCells'] = [];
  if (keptCellKeys.length > 0) {
    const empIds = Array.from(new Set(keptCellKeys.map((k) => splitCellKey(k).employeeId)));
    const emps = await prisma.employee.findMany({
      where: { id: { in: empIds } },
      select: { id: true, fullName: true },
    });
    const nameById = new Map(emps.map((e) => [e.id, e.fullName]));
    keptCells = keptCellKeys.map((k) => {
      const { employeeId, dayOfWeek } = splitCellKey(k);
      return {
        employeeName: nameById.get(employeeId) || '',
        dayLabel: WEEKDAY_LABELS[dayOfWeek] || '',
      };
    });
  }

  return { closedSession: false, revertedCellCount: revertCells.length, keptCells };
}

/**
 * Housekeeping for one schedule. MUST be called inside withScheduleLock(scheduleId).
 *  - auto-removes participants with no edit for `autoRemoveEditorDays` (reverting their own changes)
 *  - closes an orphaned 調整中 (no participants left) back to the published snapshot
 */
export async function maintainEditSession(
  scheduleId: string,
  autoRemoveEditorDays: number
): Promise<{ autoRemovedNames: string[] }> {
  const schedule = await prisma.weeklySchedule.findUnique({
    where: { id: scheduleId },
    select: {
      id: true,
      weekEndDate: true,
      status: true,
      deletedAt: true,
      publishedSnapshotJson: true,
      adjustingBaseRevision: true,
    },
  });
  if (!schedule || schedule.deletedAt || schedule.status !== 'ADJUSTING') {
    return { autoRemovedNames: [] };
  }

  // Past weeks are strictly read-only: close any leftover 調整中 session & restore published snapshot
  if (isPastScheduleWeek(schedule.weekEndDate)) {
    const snapshot = parseSnapshot(schedule.publishedSnapshotJson);
    const sessions = await prisma.scheduleEditorSession.findMany({
      where: { scheduleId },
    });
    await prisma.$transaction(async (tx) => {
      if (snapshot) {
        await restoreWholeWeek(tx, scheduleId, snapshot);
      }
      await tx.scheduleEdit.deleteMany({
        where: { scheduleId, revision: { gt: schedule.adjustingBaseRevision } },
      });
      await tx.scheduleEditorSession.deleteMany({ where: { scheduleId } });
      await tx.weeklySchedule.update({
        where: { id: scheduleId },
        data: {
          status: 'PUBLISHED',
          statusChangedByName: 'システム（過去週のため自動終了）',
          revision: { increment: 1 },
        },
      });
    });
    clearPresence(scheduleId);
    return { autoRemovedNames: sessions.map((s) => s.userName) };
  }

  const threshold = new Date(Date.now() - autoRemoveEditorDays * 24 * 60 * 60 * 1000);
  const sessions = await prisma.scheduleEditorSession.findMany({ where: { scheduleId } });
  const autoRemovedNames: string[] = [];
  for (const s of sessions) {
    if (s.lastActivityAt < threshold) {
      await leaveSessionAndRevert(scheduleId, s.userId, `自動解除（${s.userName}）`);
      autoRemovedNames.push(s.userName);
    }
  }

  if (sessions.length === 0) {
    // Orphaned 調整中 (e.g. legacy data): nobody owns the unpublished changes -> restore & close
    await leaveSessionAndRevert(scheduleId, '__orphan__', 'システム');
  }

  return { autoRemovedNames };
}

export interface ParticipantSummary {
  userId: string;
  userName: string;
  joinedAt: string;
  lastActivityAt: string;
  isOnline: boolean;
  isStale: boolean;
  changeCount: number;
}

export async function getParticipantSummaries(
  scheduleId: string,
  adjustingBaseRevision: number,
  staleEditorDays: number
): Promise<ParticipantSummary[]> {
  const [sessions, edits] = await Promise.all([
    prisma.scheduleEditorSession.findMany({ where: { scheduleId } }),
    prisma.scheduleEdit.findMany({
      where: { scheduleId, revision: { gt: adjustingBaseRevision } },
      select: { userId: true, revision: true },
    }),
  ]);
  const online = new Set(getActiveEditors(scheduleId).map((e) => e.userId));
  const revsByUser = new Map<string, Set<number>>();
  for (const e of edits) {
    const set = revsByUser.get(e.userId) || new Set<number>();
    set.add(e.revision);
    revsByUser.set(e.userId, set);
  }
  const staleThreshold = Date.now() - staleEditorDays * 24 * 60 * 60 * 1000;
  return sessions
    .map((s) => ({
      userId: s.userId,
      userName: s.userName,
      joinedAt: s.joinedAt.toISOString(),
      lastActivityAt: s.lastActivityAt.toISOString(),
      isOnline: online.has(s.userId),
      isStale: s.lastActivityAt.getTime() < staleThreshold,
      changeCount: revsByUser.get(s.userId)?.size ?? 0,
    }))
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
}
