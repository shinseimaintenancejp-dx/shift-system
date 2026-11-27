export interface LeaveRecord {
  id: string;
  startDate: string;
  endDate: string;
  reason: string;
}

export interface EmployeeRecord {
  id: string;
  employeeCode: string;
  fullName: string;
  furigana?: string;
  category: 'TOKUTEI' | 'TRAINEE';
  managerUserId?: string | null;
  managerName: string;
  status: 'ACTIVE' | 'ON_LEAVE' | 'RESIGNED';
  notes: string;
  isMine?: boolean;
  isManagedByMe?: boolean;
  leaves: LeaveRecord[];
}

export interface ShiftRecord {
  id: string;
  genbaId: string;
  codeName: string;
  startTime: string | null;
  endTime: string | null;
  breakHours: number;
  paidHours: number | null;
  activeDays: string;
  defaultHeadcount: number;
  dailyHeadcountJson: string;
}

export interface GenbaRecord {
  id: string;
  genbaCode?: string;
  name: string;
  address: string;
  tel?: string;
  managerNote: string;
  shifts: ShiftRecord[];
}

export interface AssignmentRecord {
  id: string;
  scheduleId: string;
  employeeId: string;
  workDate: string;
  dayOfWeek: number;
  slotIndex: number;
  genbaShiftId: string;
  paidHours: number | null;
  replacedFromEmployeeId: string | null;
  replacedFromEmployeeName: string | null;
  updatedByUserName: string | null;
  note: string;
  genbaShift: ShiftRecord & {
    genba: { id: string; name: string };
  };
}

export interface ChangeLogRecord {
  id: string;
  dayOfWeek: number;
  workDate: string;
  actionType: string;
  fromEmployeeId: string | null;
  fromEmployeeName: string;
  toEmployeeId: string | null;
  toEmployeeName: string;
  genbaShiftName: string;
  paidHours: number | null;
  changedByName: string;
  reason: string;
  createdAt: string;
}

export interface ActiveEditor {
  userId: string;
  userName: string;
}

export interface ParticipantSummaryClient {
  userId: string;
  userName: string;
  joinedAt: string;
  lastActivityAt: string;
  isOnline: boolean;
  isStale: boolean;
  changeCount: number;
}

export interface ScheduleSummary {
  id: string;
  weekStartDate: string;
  weekEndDate: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ADJUSTING';
  publishedAt: string | null;
  copySummaryNote: string;
  revision?: number;
  statusChangedByName?: string;
  hasUnpublishedAdjustments?: boolean;
  participantCount?: number;
  hasStaleParticipant?: boolean;
  isPastWeek?: boolean;
}

export interface DeletedScheduleSummary {
  id: string;
  weekStartDate: string;
  weekEndDate: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ADJUSTING';
  deletedAt: string;
  deletedByName: string;
}

export interface CurrentSchedule extends ScheduleSummary {
  participants?: ParticipantSummaryClient[];
  draftEditors?: ActiveEditor[];
  assignments: AssignmentRecord[];
  changeLogs: ChangeLogRecord[];
}

export interface ConflictItemClient {
  code: string;
  message: string;
}

export interface ConflictPayloadClient {
  title: string;
  hardBlocks: ConflictItemClient[];
  confirms: ConflictItemClient[];
  currentRevision: number;
  resolvedAssignmentId?: string | null;
}

export interface PublishSummaryRow {
  userName: string;
  changeCount: number;
  isMe: boolean;
  isActive: boolean;
  isStale?: boolean;
}

export interface SyncResponse {
  revision: number;
  status: 'DRAFT' | 'PUBLISHED' | 'ADJUSTING' | 'DELETED';
  removedFromSession?: boolean;
  statusChangedByName: string;
  editors: ActiveEditor[];
  participants?: ParticipantSummaryClient[];
  edits: {
    userName: string;
    employeeId: string;
    employeeName: string;
    dayOfWeek: number;
    summary: string;
  }[];
}

export const SUNDAY_HEADER_CLASS = 'bg-[#FFF6F7] text-rose-700';

export const HOLIDAY_BADGE_LABEL = '祝';

export const WEEKDAYS = [
  { day: 1, label: '月', headerClass: 'bg-[#F9FBFE] text-slate-600' },
  { day: 2, label: '火', headerClass: 'bg-[#F9FBFE] text-slate-600' },
  { day: 3, label: '水', headerClass: 'bg-[#F9FBFE] text-slate-600' },
  { day: 4, label: '木', headerClass: 'bg-[#F9FBFE] text-slate-600' },
  { day: 5, label: '金', headerClass: 'bg-[#F9FBFE] text-slate-600' },
  { day: 6, label: '土', headerClass: 'bg-[#F4FAFF] text-sky-700' },
  { day: 7, label: '日', headerClass: SUNDAY_HEADER_CLASS },
] as const;

export function addDays(dateStr: string, offset: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function formatShortMonthDay(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${Number(parts[1])}/${Number(parts[2])}`;
}

/** Formats a weekday label & YYYY-MM-DD date as e.g. `火曜（11/24）`. */
export function formatWeekdayWithDate(
  dayLabel: string,
  dateStr: string
): string {
  return `${dayLabel}曜（${formatShortMonthDay(dateStr)}）`;
}

export function formatDateTimeShortJa(iso: string): string {
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return '—';
  const m = dt.getMonth() + 1;
  const d = dt.getDate();
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${m}/${d} ${hh}:${mm}`;
}

export function formatRelativeJa(iso: string): string {
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000));
  if (diffSec < 60) return 'たった今';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}分前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}時間前`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay}日前`;
}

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

export function getMondayOfDateStr(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const utcDay = dt.getUTCDay();
  const dayOfWeek = utcDay === 0 ? 7 : utcDay;
  const mon = new Date(Date.UTC(y, m - 1, d - (dayOfWeek - 1)));
  const yy = mon.getUTCFullYear();
  const mm = String(mon.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(mon.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function isPastScheduleWeek(
  weekEndDate: string,
  todayJst: string = getTodayJstDateStr()
): boolean {
  return Boolean(weekEndDate && weekEndDate < todayJst);
}
