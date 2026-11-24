import type { Prisma } from '@prisma/client';
import { parseTimeToMinutes } from './overtime-engine';

/**
 * Concurrency helpers for multi-editor schedule adjustment (調整中).
 *
 * The app runs as a single Next.js process inside one container (Container 2),
 * so an in-process async mutex per schedule is enough to serialize
 * "check -> write" sequences. Each write is additionally wrapped in a
 * Prisma transaction for atomicity, and the DB enforces
 * @@unique([scheduleId, employeeId, dayOfWeek, genbaShiftId]) as a last guard.
 */

type GlobalState = {
  __scheduleLocks?: Map<string, Promise<void>>;
  __schedulePresence?: Map<string, Map<string, PresenceEntry>>;
};

const g = globalThis as unknown as GlobalState;

export async function withScheduleLock<T>(
  scheduleId: string,
  fn: () => Promise<T>
): Promise<T> {
  if (!g.__scheduleLocks) g.__scheduleLocks = new Map();
  const locks = g.__scheduleLocks;

  const prev = locks.get(scheduleId) ?? Promise.resolve();
  let release: () => void = () => undefined;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  locks.set(scheduleId, chained);

  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(scheduleId) === chained) {
      locks.delete(scheduleId);
    }
  }
}

// ---------------------------------------------------------------------------
// Presence (who is currently editing in 調整中). Ephemeral, in-memory.
// ---------------------------------------------------------------------------

export interface PresenceEntry {
  userId: string;
  userName: string;
  lastSeenAt: number;
}

export const PRESENCE_TTL_MS = 15_000;

function presenceMap(scheduleId: string): Map<string, PresenceEntry> {
  if (!g.__schedulePresence) g.__schedulePresence = new Map();
  let m = g.__schedulePresence.get(scheduleId);
  if (!m) {
    m = new Map();
    g.__schedulePresence.set(scheduleId, m);
  }
  return m;
}

export function touchPresence(
  scheduleId: string,
  userId: string,
  userName: string
): void {
  presenceMap(scheduleId).set(userId, {
    userId,
    userName,
    lastSeenAt: Date.now(),
  });
}

export function leavePresence(scheduleId: string, userId: string): void {
  presenceMap(scheduleId).delete(userId);
}

export function clearPresence(scheduleId: string): void {
  g.__schedulePresence?.delete(scheduleId);
}

export function getActiveEditors(scheduleId: string): PresenceEntry[] {
  const m = presenceMap(scheduleId);
  const now = Date.now();
  const result: PresenceEntry[] = [];
  for (const [uid, entry] of m) {
    if (now - entry.lastSeenAt > PRESENCE_TTL_MS) {
      m.delete(uid);
    } else {
      result.push(entry);
    }
  }
  return result.sort((a, b) => a.userName.localeCompare(b.userName, 'ja'));
}

// ---------------------------------------------------------------------------
// Revision & edit journal
// ---------------------------------------------------------------------------

export async function bumpRevision(
  tx: Prisma.TransactionClient,
  scheduleId: string
): Promise<number> {
  const updated = await tx.weeklySchedule.update({
    where: { id: scheduleId },
    data: { revision: { increment: 1 } },
    select: { revision: true },
  });
  return updated.revision;
}

export async function recordEdit(
  tx: Prisma.TransactionClient,
  data: {
    scheduleId: string;
    revision: number;
    userId: string;
    userName: string;
    employeeId: string;
    employeeName: string;
    dayOfWeek: number;
    genbaShiftId?: string | null;
    summary: string;
  }
): Promise<void> {
  await tx.scheduleEdit.create({
    data: {
      ...data,
      genbaShiftId: data.genbaShiftId ?? null,
    },
  });
}

// ---------------------------------------------------------------------------
// Business helpers
// ---------------------------------------------------------------------------

/** 必要人数 of a GenbaShift on a given weekday (same rule as the schedule grid). */
export function getRequiredHeadcount(
  shift: { activeDays: string; defaultHeadcount: number; dailyHeadcountJson: string },
  dayOfWeek: number
): number {
  let dailyMap: Record<string, unknown> = {};
  try {
    dailyMap = JSON.parse(shift.dailyHeadcountJson || '{}') as Record<string, unknown>;
  } catch {
    dailyMap = {};
  }
  const activeSet = new Set(shift.activeDays.split(','));
  const key = String(dayOfWeek);
  if (dailyMap[key] !== undefined) return Number(dailyMap[key]) || 0;
  return activeSet.has(key) ? shift.defaultHeadcount : 0;
}

/** Returns [start, end] in minutes, or null when the shift has no fixed time range (要時間確認). */
export function getShiftRange(shift: {
  startTime: string | null;
  endTime: string | null;
}): [number, number] | null {
  const s = parseTimeToMinutes(shift.startTime);
  let e = parseTimeToMinutes(shift.endTime);
  if (s === null || e === null) return null;
  if (e <= s) e += 24 * 60; // overnight
  return [s, e];
}

export function rangesOverlap(a: [number, number], b: [number, number]): boolean {
  return a[0] < b[1] && b[0] < a[1];
}

export function formatRange(shift: {
  startTime: string | null;
  endTime: string | null;
}): string {
  return shift.startTime && shift.endTime
    ? `${shift.startTime}〜${shift.endTime}`
    : '時間未設定';
}

export const WEEKDAY_LABELS: Record<number, string> = {
  1: '月曜',
  2: '火曜',
  3: '水曜',
  4: '木曜',
  5: '金曜',
  6: '土曜',
  7: '日曜',
};

/** Current calendar date in Japan Standard Time (Asia/Tokyo) as YYYY-MM-DD. */
export function getTodayJstDateStr(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

/** True when the entire Mon–Sun schedule week has ended before today (JST). */
export function isPastScheduleWeek(
  weekEndDate: string,
  todayJst: string = getTodayJstDateStr()
): boolean {
  return Boolean(weekEndDate && weekEndDate < todayJst);
}

// ---------------------------------------------------------------------------
// Conflict response payload
// ---------------------------------------------------------------------------

export type ConflictCode =
  | 'SCHEDULE_ALREADY_PUBLISHED'
  | 'TIME_OVERLAP_HARD_BLOCK'
  | 'DUPLICATE_SHIFT_HARD_BLOCK'
  | 'SLOT_ALREADY_DELETED'
  | 'SLOT_MODIFIED_CONFLICT'
  | 'SLOT_DELETED_CONFLICT'
  | 'HEADCOUNT_EXCEEDED_CONFIRM'
  | 'OVERTIME_EXCEEDED_CONFIRM'
  | 'PUBLISH_CONFIRM_REQUIRED'
  | 'NOT_PARTICIPANT'
  | 'DELETE_ADJUSTING_CONFIRM';

export interface ConflictItem {
  code: ConflictCode;
  message: string;
}

export interface ConflictPayload {
  title: string;
  hardBlocks: ConflictItem[];
  confirms: ConflictItem[];
  currentRevision: number;
  /** For slot conflicts: the assignment id the client should target when re-sending after confirmation. */
  resolvedAssignmentId?: string | null;
}
