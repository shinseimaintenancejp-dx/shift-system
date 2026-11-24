import { prisma, ensureWalMode } from './prisma';

const HOLIDAY_SYNC_META_KEY = 'japanese_holidays_sync_meta_v2';
const SYNC_TTL_MS = 24 * 60 * 60 * 1000; // Re-sync external official feed every 24h
const CABINET_OFFICE_CSV_URL =
  'https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv';
const HOLIDAYS_JP_JSON_URL = 'https://holidays-jp.github.io/api/v1/date.json';

interface HolidayEntry {
  date: string; // YYYY-MM-DD
  name: string;
  source: 'CABINET_OFFICE' | 'HOLIDAYS_JP' | 'STATUTORY_LAW';
}

interface HolidaySyncMeta {
  lastSyncedAt: string;
  remoteSource: string;
  count: number;
}

function formatYmd(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function addDaysUtc(dateStr: string, offset: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function getUtcDayOfWeek(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sun .. 6 = Sat
}

function getNthMonday(year: number, month: number, nth: number): number {
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const firstMonday = firstDow === 1 ? 1 : ((8 - firstDow) % 7) + 1;
  return firstMonday + (nth - 1) * 7;
}

/**
 * Computes Japanese public holidays for a given year strictly following
 * 「国民の祝日に関する法律」 (Act on National Holidays, including Happy Monday,
 * NAOJ Equinox formulas, 国民の休日, and 振替休日).
 */
export function computeStatutoryJapaneseHolidays(
  year: number
): Map<string, string> {
  const baseHolidays = new Map<string, string>();

  // 1. Fixed-date statutory holidays
  baseHolidays.set(formatYmd(year, 1, 1), '元日');
  baseHolidays.set(formatYmd(year, 2, 11), '建国記念の日');
  if (year >= 2020) {
    baseHolidays.set(formatYmd(year, 2, 23), '天皇誕生日');
  }
  baseHolidays.set(formatYmd(year, 4, 29), '昭和の日');
  baseHolidays.set(formatYmd(year, 5, 3), '憲法記念日');
  baseHolidays.set(formatYmd(year, 5, 4), 'みどりの日');
  baseHolidays.set(formatYmd(year, 5, 5), 'こどもの日');
  if (year >= 2016) {
    baseHolidays.set(formatYmd(year, 8, 11), '山の日');
  }
  baseHolidays.set(formatYmd(year, 11, 3), '文化の日');
  baseHolidays.set(formatYmd(year, 11, 23), '勤労感謝の日');

  // 2. Happy Monday statutory holidays
  baseHolidays.set(formatYmd(year, 1, getNthMonday(year, 1, 2)), '成人の日');
  baseHolidays.set(formatYmd(year, 7, getNthMonday(year, 7, 3)), '海の日');
  baseHolidays.set(formatYmd(year, 9, getNthMonday(year, 9, 3)), '敬老の日');
  baseHolidays.set(
    formatYmd(year, 10, getNthMonday(year, 10, 2)),
    year >= 2020 ? 'スポーツの日' : '体育の日'
  );

  // 3. Astronomical Vernal & Autumnal Equinoxes (NAOJ standard formula 1980–2099)
  const vernalDay = Math.floor(
    20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4)
  );
  const autumnalDay = Math.floor(
    23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4)
  );
  baseHolidays.set(formatYmd(year, 3, vernalDay), '春分の日');
  baseHolidays.set(formatYmd(year, 9, autumnalDay), '秋分の日');

  const allHolidays = new Map<string, string>(baseHolidays);

  // 4. Citizens' Holiday (国民の休日 — Art. 3 Para. 3):
  // A non-holiday, non-Sunday day sandwiched between two base 国民の祝日
  const sortedBaseDates = Array.from(baseHolidays.keys()).sort();
  for (let i = 0; i < sortedBaseDates.length - 1; i++) {
    const d1 = sortedBaseDates[i];
    const nextDay = addDaysUtc(d1, 1);
    const dayAfterNext = addDaysUtc(d1, 2);
    if (
      sortedBaseDates[i + 1] === dayAfterNext &&
      !allHolidays.has(nextDay) &&
      getUtcDayOfWeek(nextDay) !== 0
    ) {
      allHolidays.set(nextDay, '国民の休日');
    }
  }

  // 5. Substitute Holiday (振替休日 — Art. 3 Para. 2):
  // When a base 国民の祝日 falls on Sunday, the next closest non-holiday day becomes 振替休日
  for (const dateStr of sortedBaseDates) {
    if (getUtcDayOfWeek(dateStr) === 0) {
      let candidate = addDaysUtc(dateStr, 1);
      while (allHolidays.has(candidate)) {
        candidate = addDaysUtc(candidate, 1);
      }
      allHolidays.set(candidate, '振替休日');
    }
  }

  return allHolidays;
}

function normalizeSlashDate(raw: string): string | null {
  const m = raw.trim().match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (!m) return null;
  return formatYmd(Number(m[1]), Number(m[2]), Number(m[3]));
}

async function fetchCabinetOfficeHolidays(
  minYear: number,
  maxYear: number
): Promise<HolidayEntry[] | null> {
  try {
    const res = await fetch(CABINET_OFFICE_CSV_URL, {
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const csvText = new TextDecoder('shift-jis').decode(buf);
    const lines = csvText.split(/\r?\n/);
    const entries: HolidayEntry[] = [];

    for (const line of lines) {
      if (!line.trim()) continue;
      const commaIdx = line.indexOf(',');
      if (commaIdx <= 0) continue;
      const dateStr = normalizeSlashDate(line.slice(0, commaIdx));
      const name = line.slice(commaIdx + 1).trim().replace(/^"|"$/g, '');
      if (!dateStr || !name) continue;
      const yr = Number(dateStr.slice(0, 4));
      if (yr >= minYear && yr <= maxYear) {
        entries.push({ date: dateStr, name, source: 'CABINET_OFFICE' });
      }
    }

    return entries.length > 0 ? entries : null;
  } catch {
    return null;
  }
}

async function fetchHolidaysJpApi(
  minYear: number,
  maxYear: number
): Promise<HolidayEntry[] | null> {
  try {
    const res = await fetch(HOLIDAYS_JP_JSON_URL, {
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const json = (await res.json()) as Record<string, unknown>;
    const entries: HolidayEntry[] = [];

    for (const [rawDate, rawName] of Object.entries(json)) {
      const dateStr = normalizeSlashDate(rawDate);
      const name = typeof rawName === 'string' ? rawName.trim() : '';
      if (!dateStr || !name) continue;
      const yr = Number(dateStr.slice(0, 4));
      if (yr >= minYear && yr <= maxYear) {
        entries.push({ date: dateStr, name, source: 'HOLIDAYS_JP' });
      }
    }

    return entries.length > 0 ? entries : null;
  } catch {
    return null;
  }
}

let activeSyncPromise: Promise<void> | null = null;
let lastInMemoryCheckMs = 0;

/**
 * Automatically fetches Japanese public holidays (Official Cabinet Office CSV ->
 * holidays-jp JSON mirror -> Statutory Law calculator) and upserts them into
 * the SQLite `JapaneseHoliday` table.
 */
export async function syncJapaneseHolidaysToDb(
  forceRemote = false
): Promise<void> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  activeSyncPromise = (async () => {
    try {
      await ensureWalMode();
      const nowYear = new Date().getFullYear();
      const minYear = nowYear - 2;
      const maxYear = nowYear + 3;

      if (!forceRemote) {
        const [existingCount, metaRow] = await Promise.all([
          prisma.japaneseHoliday.count({
            where: {
              date: {
                gte: `${nowYear}-01-01`,
                lte: `${nowYear + 1}-12-31`,
              },
            },
          }),
          prisma.systemConfig.findUnique({
            where: { key: HOLIDAY_SYNC_META_KEY },
          }),
        ]);

        if (existingCount >= 25 && metaRow?.valueJson) {
          try {
            const meta = JSON.parse(metaRow.valueJson) as HolidaySyncMeta;
            const elapsed = Date.now() - new Date(meta.lastSyncedAt).getTime();
            if (!isNaN(elapsed) && elapsed < SYNC_TTL_MS) {
              lastInMemoryCheckMs = Date.now();
              return;
            }
          } catch {
            // proceed to sync
          }
        }
      }

      // 1. Build statutory baseline for [minYear .. maxYear] so future years & offline envs are 100% covered
      const statutoryBaseline = new Map<string, string>();
      const merged = new Map<string, HolidayEntry>();
      for (let yr = minYear; yr <= maxYear; yr++) {
        const calc = computeStatutoryJapaneseHolidays(yr);
        for (const [date, name] of calc.entries()) {
          statutoryBaseline.set(date, name);
          merged.set(date, { date, name, source: 'STATUTORY_LAW' });
        }
      }

      const refineGenericHolidayLabel = (entry: HolidayEntry): HolidayEntry => {
        if (entry.name === '休日') {
          const specific = statutoryBaseline.get(entry.date);
          if (specific === '振替休日' || specific === '国民の休日') {
            return { ...entry, name: specific };
          }
          return { ...entry, name: '振替休日' };
        }
        return entry;
      };

      // 2. Overlay official government data (Cabinet Office CSV first, then holidays-jp JSON)
      let remoteSource = 'STATUTORY_LAW';
      const cabinetEntries = await fetchCabinetOfficeHolidays(minYear, maxYear);
      if (cabinetEntries && cabinetEntries.length > 0) {
        remoteSource = 'CABINET_OFFICE';
        // Replace years covered by Cabinet Office with exact official rows
        const coveredYears = new Set(
          cabinetEntries.map((e) => e.date.slice(0, 4))
        );
        for (const key of Array.from(merged.keys())) {
          if (coveredYears.has(key.slice(0, 4))) {
            merged.delete(key);
          }
        }
        for (const entry of cabinetEntries) {
          merged.set(entry.date, refineGenericHolidayLabel(entry));
        }
      } else {
        const apiEntries = await fetchHolidaysJpApi(minYear, maxYear);
        if (apiEntries && apiEntries.length > 0) {
          remoteSource = 'HOLIDAYS_JP';
          const coveredYears = new Set(
            apiEntries.map((e) => e.date.slice(0, 4))
          );
          for (const key of Array.from(merged.keys())) {
            if (coveredYears.has(key.slice(0, 4))) {
              merged.delete(key);
            }
          }
          for (const entry of apiEntries) {
            merged.set(entry.date, refineGenericHolidayLabel(entry));
          }
        }
      }

      const allEntries = Array.from(merged.values()).sort((a, b) =>
        a.date.localeCompare(b.date)
      );

      await prisma.$transaction([
        prisma.japaneseHoliday.deleteMany({
          where: {
            date: {
              gte: `${minYear}-01-01`,
              lte: `${maxYear}-12-31`,
            },
          },
        }),
        prisma.japaneseHoliday.createMany({
          data: allEntries.map((entry) => ({
            date: entry.date,
            name: entry.name,
            source: entry.source,
          })),
        }),
        prisma.systemConfig.upsert({
          where: { key: HOLIDAY_SYNC_META_KEY },
          update: {
            valueJson: JSON.stringify({
              lastSyncedAt: new Date().toISOString(),
              remoteSource,
              count: allEntries.length,
            } satisfies HolidaySyncMeta),
          },
          create: {
            key: HOLIDAY_SYNC_META_KEY,
            valueJson: JSON.stringify({
              lastSyncedAt: new Date().toISOString(),
              remoteSource,
              count: allEntries.length,
            } satisfies HolidaySyncMeta),
          },
        }),
      ]);

      lastInMemoryCheckMs = Date.now();
    } catch (err) {
      console.error('Japanese holiday DB sync error:', err);
    } finally {
      activeSyncPromise = null;
    }
  })();

  return activeSyncPromise;
}

/**
 * Ensures holidays exist in SQLite for the queried year(s) and returns a
 * `{ [YYYY-MM-DD]: "祝日名" }` map for `[startDate, endDate]`.
 */
export async function getJapaneseHolidaysMap(
  startDate: string,
  endDate: string
): Promise<Record<string, string>> {
  // Fast in-memory throttle: only check DB sync metadata at most once every 30 minutes
  if (Date.now() - lastInMemoryCheckMs > 30 * 60 * 1000) {
    await syncJapaneseHolidaysToDb(false);
  }

  let rows = await prisma.japaneseHoliday.findMany({
    where: {
      date: {
        gte: startDate,
        lte: endDate,
      },
    },
    orderBy: { date: 'asc' },
  });

  // If querying a far-future or historical year not yet cached in SQLite, compute & persist on-the-fly
  const startYear = Number(startDate.slice(0, 4));
  const endYear = Number(endDate.slice(0, 4));
  if (rows.length === 0 && !isNaN(startYear) && !isNaN(endYear)) {
    const yearCount = await prisma.japaneseHoliday.count({
      where: {
        date: {
          gte: `${startYear}-01-01`,
          lte: `${endYear}-12-31`,
        },
      },
    });
    if (yearCount === 0) {
      const toInsert: HolidayEntry[] = [];
      for (let yr = startYear; yr <= endYear; yr++) {
        for (const [date, name] of computeStatutoryJapaneseHolidays(yr)) {
          toInsert.push({ date, name, source: 'STATUTORY_LAW' });
        }
      }
      if (toInsert.length > 0) {
        await prisma.$transaction(
          toInsert.map((e) =>
            prisma.japaneseHoliday.upsert({
              where: { date: e.date },
              update: { name: e.name },
              create: { date: e.date, name: e.name, source: e.source },
            })
          )
        );
        rows = await prisma.japaneseHoliday.findMany({
          where: { date: { gte: startDate, lte: endDate } },
          orderBy: { date: 'asc' },
        });
      }
    }
  }

  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.date] = r.name;
  }
  return map;
}
