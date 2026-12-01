export const WEEKDAY_JA = ['日', '月', '火', '水', '木', '金', '土'] as const;

export function getTodayJstYmd(): string {
  const now = new Date();
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const ry = dt.getUTCFullYear();
  const rm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const rd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ry}-${rm}-${rd}`;
}

export function getDayOfWeekUtc(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
}

/**
 * Returns the Monday (`YYYY-MM-DD`) of the week containing `ymd`.
 */
export function getMondayOfYmd(ymd: string): string {
  const dow = getDayOfWeekUtc(ymd); // 0=Sun, 1=Mon..6=Sat
  const offset = dow === 0 ? -6 : 1 - dow;
  return addDaysYmd(ymd, offset);
}

export function buildSevenDays(startYmd: string): Array<{
  ymd: string;
  monthDay: string;
  dayNum: number;
  dowIndex: number; // 0=Sun..6=Sat
  weekdayJa: string;
}> {
  const list = [];
  for (let i = 0; i < 7; i++) {
    const ymd = addDaysYmd(startYmd, i);
    const [, m, d] = ymd.split('-').map(Number);
    const dowIndex = getDayOfWeekUtc(ymd);
    list.push({
      ymd,
      monthDay: `${m}/${d}`,
      dayNum: d,
      dowIndex,
      weekdayJa: WEEKDAY_JA[dowIndex],
    });
  }
  return list;
}

export function formatFullDateJa(ymd: string): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const [y, m, d] = ymd.split('-').map(Number);
  const dow = getDayOfWeekUtc(ymd);
  return `${y}年${m}月${d}日（${WEEKDAY_JA[dow]}）`;
}

export function formatShortDateJa(ymd: string): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const [, m, d] = ymd.split('-').map(Number);
  const dow = getDayOfWeekUtc(ymd);
  return `${m}/${d}（${WEEKDAY_JA[dow]}）`;
}

export function formatTimestampJst(iso: string): string {
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return iso;
  const jst = new Date(dt.getTime() + 9 * 60 * 60 * 1000);
  const y = jst.getUTCFullYear();
  const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(jst.getUTCDate()).padStart(2, '0');
  const hh = String(jst.getUTCHours()).padStart(2, '0');
  const mm = String(jst.getUTCMinutes()).padStart(2, '0');
  return `${y}/${m}/${d} ${hh}:${mm}`;
}

export function isWithinRecentDays(iso: string, days: number): boolean {
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return false;
  return Date.now() - dt.getTime() <= days * 24 * 60 * 60 * 1000;
}

export const HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) =>
  String(i).padStart(2, '0')
);

export const MINUTE_OPTIONS = [
  '00',
  '05',
  '10',
  '15',
  '20',
  '25',
  '30',
  '35',
  '40',
  '45',
  '50',
  '55',
];

export function splitTimeParts(t: string | null | undefined): {
  hour: string;
  minute: string;
} {
  if (!t || !/^\d{2}:\d{2}$/.test(t)) {
    return { hour: '', minute: '' };
  }
  const [hour, minute] = t.split(':');
  return { hour, minute };
}

export function combineTimeParts(hour: string, minute: string): string | null {
  if (!hour) return null;
  const mm = minute || '00';
  return `${hour}:${mm}`;
}

export function getYearMonthFromYmd(ymd: string): string {
  return ymd.slice(0, 7);
}

export function shiftYearMonth(ym: string, deltaMonths: number): string {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(
    2,
    '0'
  )}`;
}

export function formatYearMonthJa(ym: string): string {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [y, m] = ym.split('-').map(Number);
  return `${y}年${m}月`;
}

export function getLastDayOfYearMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(days).padStart(2, '0')}`;
}

export interface DateRangeDayItem {
  ymd: string;
  dayNum: number;
  monthNum: number;
  monthDay: string;
  dowIndex: number; // 0=Sun..6=Sat
  weekdayJa: string;
  yearMonth: string;
}

export function buildDateRangeList(
  startYmd: string,
  endYmd: string
): DateRangeDayItem[] {
  if (!startYmd || !endYmd || endYmd < startYmd) return [];
  const items: DateRangeDayItem[] = [];
  let cur = startYmd;
  let guard = 0;
  while (cur <= endYmd && guard < 400) {
    const [y, m, d] = cur.split('-').map(Number);
    const dowIndex = getDayOfWeekUtc(cur);
    items.push({
      ymd: cur,
      dayNum: d,
      monthNum: m,
      monthDay: `${m}/${d}`,
      dowIndex,
      weekdayJa: WEEKDAY_JA[dowIndex],
      yearMonth: `${y}-${String(m).padStart(2, '0')}`,
    });
    cur = addDaysYmd(cur, 1);
    guard++;
  }
  return items;
}

export interface MonthCalendarDayCell {
  ymd: string;
  dayNum: number;
  monthDay: string;
  dowIndex: number; // 0=Sun..6=Sat
  weekdayJa: string;
  inCurrentMonth: boolean;
}

/**
 * Builds a Monday-start (`月〜日`) full month grid (5 or 6 weeks × 7 days)
 * along with its inclusive `[gridStartYmd, gridEndYmd]` query bounds.
 */
export function buildMonthCalendarGrid(ym: string): {
  gridStartYmd: string;
  gridEndYmd: string;
  weeks: MonthCalendarDayCell[][];
} {
  const [y, m] = ym.split('-').map(Number);
  const firstOfMonth = `${y}-${String(m).padStart(2, '0')}-01`;
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lastOfMonth = `${y}-${String(m).padStart(2, '0')}-${String(
    daysInMonth
  ).padStart(2, '0')}`;

  const gridStartYmd = getMondayOfYmd(firstOfMonth);
  const lastDow = getDayOfWeekUtc(lastOfMonth); // 0=Sun..6=Sat
  const tailOffset = lastDow === 0 ? 0 : 7 - lastDow;
  const gridEndYmd = addDaysYmd(lastOfMonth, tailOffset);

  const weeks: MonthCalendarDayCell[][] = [];
  let cur = gridStartYmd;
  let guard = 0;
  while (cur <= gridEndYmd && guard < 10) {
    const row: MonthCalendarDayCell[] = [];
    for (let i = 0; i < 7; i++) {
      const [, cm, cd] = cur.split('-').map(Number);
      const dowIndex = getDayOfWeekUtc(cur);
      row.push({
        ymd: cur,
        dayNum: cd,
        monthDay: `${cm}/${cd}`,
        dowIndex,
        weekdayJa: WEEKDAY_JA[dowIndex],
        inCurrentMonth: cm === m,
      });
      cur = addDaysYmd(cur, 1);
    }
    weeks.push(row);
    guard++;
  }

  return { gridStartYmd, gridEndYmd, weeks };
}
