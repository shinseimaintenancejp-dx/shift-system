import { EmployeeOvertimeEvaluation } from '@/lib/overtime-engine';
import {
  addDays,
  AssignmentRecord,
  ChangeLogRecord,
  CurrentSchedule,
  EmployeeRecord,
  GenbaRecord,
  LeaveRecord,
  ShiftRecord,
} from '@/types/schedule';

/**
 * Normalizes Japanese / ASCII search strings so full-width/half-width digits & letters
 * and Hiragana/Katakana match interchangeably (e.g. "ぐえん" === "グエン", "００５２９" === "00529").
 */
export function normalizeJaSearchText(input: string): string {
  return input
    .trim()
    .replace(/[！-～]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0xfee0)
    )
    .replace(/　/g, ' ')
    .replace(/[ぁ-ん]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) + 0x60)
    )
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function matchesEmployeeSearch(
  emp: EmployeeRecord,
  rawQuery: string
): boolean {
  const q = normalizeJaSearchText(rawQuery);
  if (!q) return true;
  const compactQ = q.replace(/\s+/g, '');
  const code = normalizeJaSearchText(emp.employeeCode);
  const codeTrimZero = code.replace(/^0+/, '');
  const qTrimZero = compactQ.replace(/^0+/, '');
  const name = normalizeJaSearchText(emp.fullName);
  const nameCompact = name.replace(/\s+/g, '');
  const furi = normalizeJaSearchText(emp.furigana || '');
  const furiCompact = furi.replace(/\s+/g, '');
  const mgr = normalizeJaSearchText(emp.managerName || '');

  return (
    code.includes(compactQ) ||
    (Boolean(qTrimZero) && /^\d+$/.test(compactQ) && codeTrimZero === qTrimZero) ||
    name.includes(q) ||
    nameCompact.includes(compactQ) ||
    furi.includes(q) ||
    furiCompact.includes(compactQ) ||
    mgr.includes(q)
  );
}

export interface CoworkerItem {
  assignmentId: string;
  employeeId: string;
  employeeCode: string;
  fullName: string;
  category: 'TOKUTEI' | 'TRAINEE';
  isMe: boolean;
  shiftCodeName: string;
  startTime: string | null;
  endTime: string | null;
  paidHours: number | null;
  replacedFromEmployeeName: string | null;
}

export function getCoworkersForGenbaDay(params: {
  assignments: AssignmentRecord[];
  employeesById: Map<string, EmployeeRecord>;
  genbaId: string;
  dayOfWeek: number;
  myEmployeeId: string | null;
  canViewAllShiftHours: boolean;
}): CoworkerItem[] {
  const {
    assignments,
    employeesById,
    genbaId,
    dayOfWeek,
    myEmployeeId,
    canViewAllShiftHours,
  } = params;

  return assignments
    .filter(
      (a) => a.dayOfWeek === dayOfWeek && a.genbaShift.genbaId === genbaId
    )
    .map((a) => {
      const emp = employeesById.get(a.employeeId);
      const isMe = Boolean(myEmployeeId && a.employeeId === myEmployeeId);
      return {
        assignmentId: a.id,
        employeeId: a.employeeId,
        employeeCode: emp?.employeeCode || '',
        fullName: emp?.fullName || '不明',
        category: emp?.category || 'TOKUTEI',
        isMe,
        shiftCodeName: a.genbaShift.codeName,
        startTime: a.genbaShift.startTime,
        endTime: a.genbaShift.endTime,
        paidHours: canViewAllShiftHours || isMe ? a.paidHours : null,
        replacedFromEmployeeName: a.replacedFromEmployeeName,
      };
    })
    .sort((x, y) => {
      if (x.isMe !== y.isMe) return x.isMe ? -1 : 1;
      if (x.shiftCodeName !== y.shiftCodeName) {
        return x.shiftCodeName.localeCompare(y.shiftCodeName, 'ja');
      }
      return x.employeeCode.localeCompare(y.employeeCode, undefined, {
        numeric: true,
      });
    });
}

export function countOtherCoworkersAtGenbaDay(params: {
  assignments: AssignmentRecord[];
  genbaId: string;
  dayOfWeek: number;
  excludeEmployeeId: string;
}): number {
  const distinctOthers = new Set<string>();
  for (const a of params.assignments) {
    if (
      a.dayOfWeek === params.dayOfWeek &&
      a.genbaShift.genbaId === params.genbaId &&
      a.employeeId !== params.excludeEmployeeId
    ) {
      distinctOthers.add(a.employeeId);
    }
  }
  return distinctOthers.size;
}

export interface DayRosterItem {
  employee: EmployeeRecord;
  daySlots: AssignmentRecord[];
  dayAbsentLogs: ChangeLogRecord[];
  activeLeaveOnDay: LeaveRecord | null;
  isOnLeaveOnDay: boolean;
  hasHandoverOrChange: boolean;
  evaluation: EmployeeOvertimeEvaluation | undefined;
  hasOvertimeOrConflictAlert: boolean;
}

export function buildDayRosterItems(params: {
  employees: EmployeeRecord[];
  schedule: CurrentSchedule;
  dayOfWeek: number;
  evaluations: Record<string, EmployeeOvertimeEvaluation>;
}): DayRosterItem[] {
  const { employees, schedule, dayOfWeek, evaluations } = params;
  const targetDate = addDays(schedule.weekStartDate, dayOfWeek - 1);

  return employees
    .filter((emp) => emp.status !== 'RESIGNED')
    .map((emp) => {
      const daySlots = schedule.assignments
        .filter((a) => a.employeeId === emp.id && a.dayOfWeek === dayOfWeek)
        .sort((a, b) => a.slotIndex - b.slotIndex);

      const dayAbsentLogs = schedule.changeLogs.filter(
        (lg) =>
          lg.fromEmployeeId === emp.id &&
          lg.dayOfWeek === dayOfWeek &&
          lg.actionType !== 'REMOVE_SHIFT' &&
          Boolean(lg.toEmployeeName)
      );

      const activeLeaveOnDay =
        emp.leaves.find(
          (lv) => lv.startDate <= targetDate && lv.endDate >= targetDate
        ) || null;

      const isOnLeaveOnDay =
        emp.status === 'ON_LEAVE' || Boolean(activeLeaveOnDay);

      const hasHandoverOrChange =
        daySlots.some((s) => Boolean(s.replacedFromEmployeeName)) ||
        dayAbsentLogs.length > 0;

      const ev = evaluations[emp.id];
      const hasOvertimeOrConflictAlert = Boolean(
        ev &&
          (ev.weeklySeverity !== 'NONE' ||
            ev.dayConflicts.length > 0 ||
            ev.cumulativeAlerts.length > 0)
      );

      return {
        employee: emp,
        daySlots,
        dayAbsentLogs,
        activeLeaveOnDay,
        isOnLeaveOnDay,
        hasHandoverOrChange,
        evaluation: ev,
        hasOvertimeOrConflictAlert,
      };
    });
}

export type HeadcountStatus =
  | 'SHORTAGE'
  | 'OK'
  | 'EXCESS'
  | 'OFF_ASSIGNED'
  | 'OFF_EMPTY';

export interface MobileGenbaShiftDayRow {
  shift: ShiftRecord;
  requiredCount: number;
  assignedCount: number;
  status: HeadcountStatus;
  members: CoworkerItem[];
}

export interface MobileGenbaDayCard {
  genba: GenbaRecord;
  shiftRows: MobileGenbaShiftDayRow[];
  hasShortage: boolean;
  totalAssigned: number;
}

function computeRequiredHeadcountForDay(
  shift: ShiftRecord,
  dayOfWeek: number
): { isOn: boolean; requiredCount: number } {
  let dailyMap: Record<string, unknown> = {};
  try {
    dailyMap = JSON.parse(shift.dailyHeadcountJson || '{}');
  } catch {
    dailyMap = {};
  }
  const activeSet = new Set(shift.activeDays.split(','));
  const isOn = activeSet.has(String(dayOfWeek));
  const requiredCount =
    dailyMap[String(dayOfWeek)] !== undefined
      ? Number(dailyMap[String(dayOfWeek)])
      : isOn
        ? shift.defaultHeadcount
        : 0;
  return { isOn, requiredCount };
}

export function buildMobileGenbaCardsForDay(params: {
  genbas: GenbaRecord[];
  schedule: CurrentSchedule;
  employeesById: Map<string, EmployeeRecord>;
  dayOfWeek: number;
  myEmployeeId: string | null;
  canViewAllShiftHours: boolean;
  showHeadcountCheck: boolean;
  shortageOnly: boolean;
  searchQuery: string;
}): MobileGenbaDayCard[] {
  const {
    genbas,
    schedule,
    employeesById,
    dayOfWeek,
    myEmployeeId,
    canViewAllShiftHours,
    showHeadcountCheck,
    shortageOnly,
    searchQuery,
  } = params;

  const q = normalizeJaSearchText(searchQuery);
  const cards: MobileGenbaDayCard[] = [];

  for (const genba of genbas) {
    if (q) {
      const matchGenba =
        normalizeJaSearchText(genba.name).includes(q) ||
        normalizeJaSearchText(genba.genbaCode || '').includes(q) ||
        normalizeJaSearchText(genba.address || '').includes(q) ||
        genba.shifts.some((s) =>
          normalizeJaSearchText(s.codeName).includes(q)
        );
      if (!matchGenba) continue;
    }

    const shiftRows: MobileGenbaShiftDayRow[] = [];
    for (const shift of genba.shifts) {
      const { isOn, requiredCount } = computeRequiredHeadcountForDay(
        shift,
        dayOfWeek
      );
      const shiftAssignments = schedule.assignments.filter(
        (a) => a.dayOfWeek === dayOfWeek && a.genbaShiftId === shift.id
      );
      const assignedCount = shiftAssignments.length;

      let status: HeadcountStatus = 'OFF_EMPTY';
      if (!isOn && requiredCount === 0) {
        status = assignedCount > 0 ? 'OFF_ASSIGNED' : 'OFF_EMPTY';
      } else if (assignedCount < requiredCount) {
        status = 'SHORTAGE';
      } else if (assignedCount === requiredCount) {
        status = 'OK';
      } else {
        status = 'EXCESS';
      }

      // Skip completely inactive/unassigned shifts on that day
      if (!showHeadcountCheck && assignedCount === 0) {
        continue;
      }
      if (status === 'OFF_EMPTY') {
        continue;
      }
      if (shortageOnly && status !== 'SHORTAGE') {
        continue;
      }

      const members: CoworkerItem[] = shiftAssignments
        .map((a) => {
          const emp = employeesById.get(a.employeeId);
          const isMe = Boolean(myEmployeeId && a.employeeId === myEmployeeId);
          return {
            assignmentId: a.id,
            employeeId: a.employeeId,
            employeeCode: emp?.employeeCode || '',
            fullName: emp?.fullName || '不明',
            category: emp?.category || 'TOKUTEI',
            isMe,
            shiftCodeName: shift.codeName,
            startTime: shift.startTime,
            endTime: shift.endTime,
            paidHours: canViewAllShiftHours || isMe ? a.paidHours : null,
            replacedFromEmployeeName: a.replacedFromEmployeeName,
          };
        })
        .sort((x, y) => {
          if (x.isMe !== y.isMe) return x.isMe ? -1 : 1;
          return x.employeeCode.localeCompare(y.employeeCode, undefined, {
            numeric: true,
          });
        });

      shiftRows.push({
        shift,
        requiredCount,
        assignedCount,
        status,
        members,
      });
    }

    if (shiftRows.length === 0) continue;

    cards.push({
      genba,
      shiftRows,
      hasShortage: shiftRows.some((r) => r.status === 'SHORTAGE'),
      totalAssigned: shiftRows.reduce((sum, r) => sum + r.assignedCount, 0),
    });
  }

  return cards;
}
