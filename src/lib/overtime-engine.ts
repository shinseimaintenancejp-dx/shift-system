export interface OvertimeConfig {
  weeklyStandardHours: number;
  standardDays7h: number;
  standardDays5h: number;
  maxWeeklyWorkDays: number;
  strictWeeklyPatternWarning: boolean;
  weeklyHeavyOvertimeHours: number;
  monthlyWarningOvertimeHours: number;
  monthlyLimitOvertimeHours: number;
  monthlySpecialCapHours: number;
  multiMonthAvgLimitHours: number;
  yearlyWarningOvertimeHours: number;
  yearlyLimitOvertimeHours: number;
  daily8hWarningEnabled: boolean;
  minTransitMinutes: number;
  // 調整中 participants with no edit for this many days are marked ⚠ 放置
  staleEditorDays: number;
  // ...and automatically removed (their own changes reverted) after this many days
  autoRemoveEditorDays: number;
}

export const DEFAULT_OVERTIME_RULES: OvertimeConfig = {
  weeklyStandardHours: 40,
  standardDays7h: 5,
  standardDays5h: 1,
  maxWeeklyWorkDays: 6,
  strictWeeklyPatternWarning: true,
  weeklyHeavyOvertimeHours: 15,
  monthlyWarningOvertimeHours: 35,
  monthlyLimitOvertimeHours: 45,
  monthlySpecialCapHours: 100,
  multiMonthAvgLimitHours: 80,
  yearlyWarningOvertimeHours: 300,
  yearlyLimitOvertimeHours: 360,
  daily8hWarningEnabled: false,
  minTransitMinutes: 30,
  staleEditorDays: 2,
  autoRemoveEditorDays: 7,
};

export interface ShiftSlotInput {
  id?: string;
  dayOfWeek: number; // 1..7
  slotIndex: number;
  genbaShiftId: string;
  genbaId: string;
  genbaName: string;
  codeName: string;
  startTime: string | null;
  endTime: string | null;
  paidHours: number;
}

export interface DayConflictWarning {
  dayOfWeek: number;
  type: 'OVERLAP' | 'SHORT_TRANSIT' | 'DAILY_8H';
  severity: 'DANGER' | 'WARNING';
  message: string;
  slotIndices: number[];
}

export interface EmployeeOvertimeEvaluation {
  employeeId: string;
  totalWeeklyHours: number;
  weeklyOvertimeHours: number;
  remainingStandardHours: number;
  workedDaysCount: number;
  dailyHoursMap: Record<number, number>; // dayOfWeek -> hours
  weeklyPatternExceeded: boolean;
  weeklyPatternReason: string | null;
  weeklySeverity: 'NONE' | 'WARNING' | 'DANGER';
  dayConflicts: DayConflictWarning[];
  // Cumulative 36協定 metrics
  monthlyOvertimeHours: number;
  maxMultiMonthAvgOvertime: number;
  monthsOver45hCount: number;
  yearlyOvertimeHours: number;
  cumulativeAlerts: {
    level: 'WARNING' | 'DANGER';
    code: string;
    label: string;
  }[];
}

export function parseTimeToMinutes(timeStr: string | null | undefined): number | null {
  if (!timeStr) return null;
  const trimmed = timeStr.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  if (isNaN(hours) || isNaN(minutes)) return null;
  return hours * 60 + minutes;
}

export function evaluateDayConflicts(
  slots: ShiftSlotInput[],
  config: OvertimeConfig
): DayConflictWarning[] {
  const warnings: DayConflictWarning[] = [];

  for (let day = 1; day <= 7; day++) {
    const daySlots = slots
      .filter((s) => s.dayOfWeek === day && s.paidHours > 0)
      .sort((a, b) => a.slotIndex - b.slotIndex);

    if (daySlots.length === 0) continue;

    // Optional daily 8h check
    if (config.daily8hWarningEnabled) {
      const dayTotal = daySlots.reduce((acc, s) => acc + s.paidHours, 0);
      if (dayTotal > 8) {
        warnings.push({
          dayOfWeek: day,
          type: 'DAILY_8H',
          severity: 'WARNING',
          message: `1日8時間超（計${Number(dayTotal.toFixed(2))}h）`,
          slotIndices: daySlots.map((s) => s.slotIndex),
        });
      }
    }

    // Time overlap & transit check between pairs of slots with startTime & endTime
    const timedSlots = daySlots
      .map((s) => {
        const startMin = parseTimeToMinutes(s.startTime);
        let endMin = parseTimeToMinutes(s.endTime);
        if (startMin !== null && endMin !== null && endMin <= startMin) {
          endMin += 24 * 60; // Overnight shift
        }
        return { ...s, startMin, endMin };
      })
      .filter((s) => s.startMin !== null && s.endMin !== null) as (ShiftSlotInput & {
      startMin: number;
      endMin: number;
    })[];

    for (let i = 0; i < timedSlots.length; i++) {
      for (let j = i + 1; j < timedSlots.length; j++) {
        const a = timedSlots[i];
        const b = timedSlots[j];

        // Check overlap: StartA < EndB && StartB < EndA
        if (a.startMin < b.endMin && b.startMin < a.endMin) {
          warnings.push({
            dayOfWeek: day,
            type: 'OVERLAP',
            severity: 'DANGER',
            message: `時間帯重複：${a.codeName}（${a.startTime}〜${a.endTime}）と ${b.codeName}（${b.startTime}〜${b.endTime}）`,
            slotIndices: [a.slotIndex, b.slotIndex],
          });
        } else if (a.genbaId !== b.genbaId) {
          // Check transit time between different Genbas
          const gap =
            a.endMin <= b.startMin
              ? b.startMin - a.endMin
              : a.startMin - b.endMin;
          if (gap >= 0 && gap < config.minTransitMinutes) {
            warnings.push({
              dayOfWeek: day,
              type: 'SHORT_TRANSIT',
              severity: 'WARNING',
              message: `現場間移動時間不足（${gap}分 < ${config.minTransitMinutes}分）：${a.codeName} ⇄ ${b.codeName}`,
              slotIndices: [a.slotIndex, b.slotIndex],
            });
          }
        }
      }
    }
  }

  return warnings;
}

export function evaluateWeeklyAndCumulativeOvertime(params: {
  employeeId: string;
  weekSlots: ShiftSlotInput[];
  config: OvertimeConfig;
  monthlyOvertimeOtherWeeks: number;
  recentMonthsOvertime: number[]; // Preceding months [M-1, M-2, M-3, M-4, M-5]
  yearlyOvertimeOtherWeeks: number;
  monthsOver45hOtherMonths: number;
}): EmployeeOvertimeEvaluation {
  const {
    employeeId,
    weekSlots,
    config,
    monthlyOvertimeOtherWeeks,
    recentMonthsOvertime,
    yearlyOvertimeOtherWeeks,
    monthsOver45hOtherMonths,
  } = params;

  const dailyHoursMap: Record<number, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
    6: 0,
    7: 0,
  };

  for (const s of weekSlots) {
    if (s.dayOfWeek >= 1 && s.dayOfWeek <= 7) {
      dailyHoursMap[s.dayOfWeek] = Number(
        (dailyHoursMap[s.dayOfWeek] + (Number(s.paidHours) || 0)).toFixed(2)
      );
    }
  }

  const dailyHoursList = Object.values(dailyHoursMap).filter((h) => h > 0);
  const workedDaysCount = dailyHoursList.length;
  const totalWeeklyHours = Number(
    dailyHoursList.reduce((acc, h) => acc + h, 0).toFixed(2)
  );

  const weeklyOvertimeHours = Number(
    Math.max(0, totalWeeklyHours - config.weeklyStandardHours).toFixed(2)
  );
  const remainingStandardHours = Number(
    Math.max(0, config.weeklyStandardHours - totalWeeklyHours).toFixed(2)
  );

  // Check company weekly standard rule: 5 days x 7h + 1 day x 5h (<= 40h, max 6 days)
  let weeklyPatternExceeded = false;
  let weeklyPatternReason: string | null = null;

  if (totalWeeklyHours > config.weeklyStandardHours) {
    weeklyPatternExceeded = true;
    weeklyPatternReason = `週合計${totalWeeklyHours}h（基準${config.weeklyStandardHours}hを+${weeklyOvertimeHours}h超過）`;
  } else if (workedDaysCount > config.maxWeeklyWorkDays) {
    weeklyPatternExceeded = true;
    weeklyPatternReason = `週${workedDaysCount}日勤務（上限${config.maxWeeklyWorkDays}日を超過）`;
  } else if (config.strictWeeklyPatternWarning && workedDaysCount > 0) {
    // Check if daily hours exceed the sorted pattern [7, 7, 7, 7, 7, 5]
    const sortedDesc = [...dailyHoursList].sort((a, b) => b - a);
    const allowedPattern: number[] = [
      ...Array(config.standardDays7h).fill(7),
      ...Array(config.standardDays5h).fill(5),
    ];
    for (let i = 0; i < sortedDesc.length; i++) {
      const cap = allowedPattern[i] ?? 0;
      if (sortedDesc[i] > cap) {
        weeklyPatternExceeded = true;
        weeklyPatternReason = `社内標準枠超過（基準：7h×${config.standardDays7h}日＋5h×${config.standardDays5h}日）`;
        break;
      }
    }
  }

  let weeklySeverity: 'NONE' | 'WARNING' | 'DANGER' = 'NONE';
  if (weeklyOvertimeHours > config.weeklyHeavyOvertimeHours) {
    weeklySeverity = 'DANGER';
  } else if (weeklyOvertimeHours > 0 || weeklyPatternExceeded) {
    weeklySeverity = 'WARNING';
  }

  const dayConflicts = evaluateDayConflicts(weekSlots, config);

  // Cumulative calculations (Month / 2-6 Months Avg / Year)
  const monthlyOvertimeHours = Number(
    (monthlyOvertimeOtherWeeks + weeklyOvertimeHours).toFixed(2)
  );
  const yearlyOvertimeHours = Number(
    (yearlyOvertimeOtherWeeks + weeklyOvertimeHours).toFixed(2)
  );

  // Compute max 2..6 month moving average including current month
  const allMonths = [monthlyOvertimeHours, ...recentMonthsOvertime];
  let maxMultiMonthAvgOvertime = monthlyOvertimeHours;
  for (let span = 2; span <= Math.min(6, allMonths.length); span++) {
    const sum = allMonths.slice(0, span).reduce((a, b) => a + b, 0);
    const avg = Number((sum / span).toFixed(2));
    if (avg > maxMultiMonthAvgOvertime) {
      maxMultiMonthAvgOvertime = avg;
    }
  }

  const monthsOver45hCount =
    monthsOver45hOtherMonths +
    (monthlyOvertimeHours > config.monthlyLimitOvertimeHours ? 1 : 0);

  const cumulativeAlerts: {
    level: 'WARNING' | 'DANGER';
    code: string;
    label: string;
  }[] = [];

  if (monthlyOvertimeHours >= config.monthlySpecialCapHours) {
    cumulativeAlerts.push({
      level: 'DANGER',
      code: 'MONTH_100H',
      label: `単月残業${monthlyOvertimeHours}h（法定絶対上限${config.monthlySpecialCapHours}h違反）`,
    });
  } else if (monthlyOvertimeHours > config.monthlyLimitOvertimeHours) {
    cumulativeAlerts.push({
      level: 'DANGER',
      code: 'MONTH_45H',
      label: `月間残業${monthlyOvertimeHours}h（36協定上限${config.monthlyLimitOvertimeHours}h超過）`,
    });
  } else if (monthlyOvertimeHours >= config.monthlyWarningOvertimeHours) {
    cumulativeAlerts.push({
      level: 'WARNING',
      code: 'MONTH_WARN',
      label: `月間残業${monthlyOvertimeHours}h（上限${config.monthlyLimitOvertimeHours}h接近）`,
    });
  }

  if (maxMultiMonthAvgOvertime > config.multiMonthAvgLimitHours) {
    cumulativeAlerts.push({
      level: 'DANGER',
      code: 'MULTI_MONTH_80H',
      label: `複数月平均残業${maxMultiMonthAvgOvertime}h（法定上限${config.multiMonthAvgLimitHours}h超過）`,
    });
  }

  if (monthsOver45hCount > 6) {
    cumulativeAlerts.push({
      level: 'DANGER',
      code: 'OVER_6_MONTHS',
      label: `月45h超が年${monthsOver45hCount}回（特別条項上限6回超過）`,
    });
  }

  if (yearlyOvertimeHours > config.yearlyLimitOvertimeHours) {
    cumulativeAlerts.push({
      level: 'DANGER',
      code: 'YEAR_360H',
      label: `年間残業${yearlyOvertimeHours}h（36協定年間上限${config.yearlyLimitOvertimeHours}h超過）`,
    });
  } else if (yearlyOvertimeHours >= config.yearlyWarningOvertimeHours) {
    cumulativeAlerts.push({
      level: 'WARNING',
      code: 'YEAR_WARN',
      label: `年間残業${yearlyOvertimeHours}h（年間上限${config.yearlyLimitOvertimeHours}h接近）`,
    });
  }

  return {
    employeeId,
    totalWeeklyHours,
    weeklyOvertimeHours,
    remainingStandardHours,
    workedDaysCount,
    dailyHoursMap,
    weeklyPatternExceeded,
    weeklyPatternReason,
    weeklySeverity,
    dayConflicts,
    monthlyOvertimeHours,
    maxMultiMonthAvgOvertime,
    monthsOver45hCount,
    yearlyOvertimeHours,
    cumulativeAlerts,
  };
}

export interface AvailabilitySlotInfo {
  codeName: string;
  genbaName: string;
  startTime: string | null;
  endTime: string | null;
  paidHours: number;
}

export interface AvailabilityEvaluationResult {
  isMatch: boolean;
  status:
    | 'FREE_ALL_DAY'
    | 'FREE_TIME_RANGE'
    | 'NEEDS_TIME_CONFIRM'
    | 'BUSY'
    | 'ON_LEAVE';
  badgeLabel: string;
  untimedShiftNames: string[];
  timedShiftSummaries: string[];
  over40hWarning: string | null;
}

export function evaluateEmployeeAvailability(params: {
  daySlots: AvailabilitySlotInfo[];
  searchStartTime?: string | null;
  searchEndTime?: string | null;
  isOnLeave: boolean;
  totalWeeklyHours: number;
  weeklyStandardHours?: number;
}): AvailabilityEvaluationResult {
  const {
    daySlots,
    searchStartTime,
    searchEndTime,
    isOnLeave,
    totalWeeklyHours,
    weeklyStandardHours = 40,
  } = params;

  const over40hWarning =
    totalWeeklyHours >= weeklyStandardHours
      ? `週${totalWeeklyHours}h（${weeklyStandardHours}h以上）`
      : null;

  if (isOnLeave) {
    return {
      isMatch: false,
      status: 'ON_LEAVE',
      badgeLabel: '休職中',
      untimedShiftNames: [],
      timedShiftSummaries: [],
      over40hWarning,
    };
  }

  // Case 1: 0 shifts on that day -> Free all day!
  if (daySlots.length === 0) {
    return {
      isMatch: true,
      status: 'FREE_ALL_DAY',
      badgeLabel: '終日空き',
      untimedShiftNames: [],
      timedShiftSummaries: [],
      over40hWarning,
    };
  }

  const timedSlots: (AvailabilitySlotInfo & {
    startMin: number;
    endMin: number;
  })[] = [];
  const untimedSlots: AvailabilitySlotInfo[] = [];

  for (const s of daySlots) {
    const sMin = parseTimeToMinutes(s.startTime);
    let eMin = parseTimeToMinutes(s.endTime);
    if (sMin !== null && eMin !== null) {
      if (eMin <= sMin) eMin += 24 * 60;
      timedSlots.push({ ...s, startMin: sMin, endMin: eMin });
    } else {
      untimedSlots.push(s);
    }
  }

  const untimedShiftNames = untimedSlots.map(
    (u) => `${u.codeName}（${u.paidHours}h）`
  );
  const timedShiftSummaries = timedSlots.map(
    (t) => `${t.codeName}（${t.startTime}〜${t.endTime}）`
  );

  const reqStartMin = parseTimeToMinutes(searchStartTime);
  let reqEndMin = parseTimeToMinutes(searchEndTime);
  const hasValidTimeRange = reqStartMin !== null && reqEndMin !== null;

  if (!hasValidTimeRange) {
    // Only Date selected (No time range specified):
    // Show FREE_ALL_DAY (handled above) AND employees who only have untimed shifts (NEEDS_TIME_CONFIRM)
    if (timedSlots.length === 0 && untimedSlots.length > 0) {
      return {
        isMatch: true,
        status: 'NEEDS_TIME_CONFIRM',
        badgeLabel: `要時間確認：${untimedShiftNames.join('・')} の予定あり`,
        untimedShiftNames,
        timedShiftSummaries,
        over40hWarning,
      };
    }

    return {
      isMatch: false,
      status: 'BUSY',
      badgeLabel: '予定あり',
      untimedShiftNames,
      timedShiftSummaries,
      over40hWarning,
    };
  }

  // Date + Time Range [reqStartMin, reqEndMin] specified:
  if (reqEndMin! <= reqStartMin!) {
    reqEndMin! += 24 * 60;
  }

  // Check if any timed slot overlaps with [reqStartMin, reqEndMin]
  const hasOverlap = timedSlots.some(
    (t) => t.startMin < reqEndMin! && reqStartMin! < t.endMin
  );

  if (hasOverlap) {
    return {
      isMatch: false,
      status: 'BUSY',
      badgeLabel: '時間帯重複（稼働中）',
      untimedShiftNames,
      timedShiftSummaries,
      over40hWarning,
    };
  }

  // No timed slot overlaps! Now check if there are any untimed shifts on that day
  if (untimedSlots.length > 0) {
    return {
      isMatch: true,
      status: 'NEEDS_TIME_CONFIRM',
      badgeLabel: `要時間確認：${untimedShiftNames.join('・')} の予定あり`,
      untimedShiftNames,
      timedShiftSummaries,
      over40hWarning,
    };
  }

  return {
    isMatch: true,
    status: 'FREE_TIME_RANGE',
    badgeLabel: `${searchStartTime}〜${searchEndTime} 空き`,
    untimedShiftNames: [],
    timedShiftSummaries,
    over40hWarning,
  };
}

