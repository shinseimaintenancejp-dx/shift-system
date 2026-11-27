'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarOff,
  ChevronRight,
  Search,
  Users,
  X,
} from 'lucide-react';
import {
  buildDayRosterItems,
  countOtherCoworkersAtGenbaDay,
  matchesEmployeeSearch,
} from '@/lib/mobile-schedule-selectors';
import { EmployeeOvertimeEvaluation } from '@/lib/overtime-engine';
import {
  addDays,
  CurrentSchedule,
  EmployeeRecord,
  formatWeekdayWithDate,
  HOLIDAY_BADGE_LABEL,
  WEEKDAYS,
} from '@/types/schedule';
import { CoworkerSheetTarget } from './CoworkerSheet';

interface MobileDayRosterProps {
  mode: 'MANAGED_TEAM' | 'ALL_STAFF';
  employees: EmployeeRecord[];
  schedule: CurrentSchedule;
  selectedDay: number;
  holidays: Record<string, string>;
  evaluations: Record<string, EmployeeOvertimeEvaluation>;
  weeklyStandardHours: number;
  canViewAllShiftHours: boolean;
  myEmployeeId: string | null;
  onOpenEmployeeWeek: (emp: EmployeeRecord) => void;
  onOpenCoworkers: (target: CoworkerSheetTarget) => void;
}

type RosterQuickFilter =
  | 'ALL'
  | 'WORKING'
  | 'OFF'
  | 'CHANGED'
  | 'ALERT'
  | 'AVAILABLE';

export function MobileDayRoster({
  mode,
  employees,
  schedule,
  selectedDay,
  holidays,
  evaluations,
  weeklyStandardHours,
  canViewAllShiftHours,
  myEmployeeId,
  onOpenEmployeeWeek,
  onOpenCoworkers,
}: MobileDayRosterProps) {
  const [search, setSearch] = useState('');
  const [quickFilter, setQuickFilter] = useState<RosterQuickFilter>('ALL');
  const [managerFilter, setManagerFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState<
    'ALL' | 'TOKUTEI' | 'TRAINEE'
  >('ALL');

  const dateStr = addDays(schedule.weekStartDate, selectedDay - 1);
  const holidayName = holidays[dateStr] || null;
  const dayMeta = WEEKDAYS.find((w) => w.day === selectedDay) || WEEKDAYS[0];
  const isRedDay = selectedDay === 7 || Boolean(holidayName);

  const managers = useMemo(
    () =>
      Array.from(
        new Set(employees.map((e) => e.managerName).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b, 'ja')),
    [employees]
  );

  const baseItems = useMemo(
    () =>
      buildDayRosterItems({
        employees,
        schedule,
        dayOfWeek: selectedDay,
        evaluations,
      }),
    [employees, schedule, selectedDay, evaluations]
  );

  const counts = useMemo(() => {
    let working = 0;
    let off = 0;
    let changed = 0;
    let alert = 0;
    let available = 0;
    for (const item of baseItems) {
      if (item.daySlots.length > 0) working++;
      else off++;
      if (item.hasHandoverOrChange) changed++;
      if (item.hasOvertimeOrConflictAlert) alert++;
      const totalH = item.evaluation?.totalWeeklyHours ?? 0;
      if (!item.isOnLeaveOnDay && totalH < weeklyStandardHours) available++;
    }
    return {
      all: baseItems.length,
      working,
      off,
      changed,
      alert,
      available,
    };
  }, [baseItems, weeklyStandardHours]);

  const filteredItems = useMemo(() => {
    return baseItems.filter((item) => {
      if (
        mode === 'ALL_STAFF' &&
        categoryFilter !== 'ALL' &&
        item.employee.category !== categoryFilter
      ) {
        return false;
      }
      if (
        mode === 'ALL_STAFF' &&
        managerFilter !== 'ALL' &&
        item.employee.managerName !== managerFilter
      ) {
        return false;
      }
      if (!matchesEmployeeSearch(item.employee, search)) {
        return false;
      }
      if (quickFilter === 'WORKING') return item.daySlots.length > 0;
      if (quickFilter === 'OFF') return item.daySlots.length === 0;
      if (quickFilter === 'CHANGED') return item.hasHandoverOrChange;
      if (quickFilter === 'ALERT') return item.hasOvertimeOrConflictAlert;
      if (quickFilter === 'AVAILABLE') {
        const totalH = item.evaluation?.totalWeeklyHours ?? 0;
        return !item.isOnLeaveOnDay && totalH < weeklyStandardHours;
      }
      return true;
    });
  }, [
    baseItems,
    mode,
    categoryFilter,
    managerFilter,
    search,
    quickFilter,
    weeklyStandardHours,
  ]);

  if (mode === 'MANAGED_TEAM' && baseItems.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200/75 bg-white p-8 text-center shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
        <Users className="mx-auto h-10 w-10 text-slate-300" />
        <h2 className="mt-3 text-base font-bold text-slate-700">
          担当スタッフが登録されていません
        </h2>
        <p className="mt-1 text-xs font-medium leading-relaxed text-slate-500">
          管理者が「スタッフ管理」画面であなたをマネージャーに設定すると、ここに担当スタッフのシフトが表示されます。
        </p>
      </div>
    );
  }

  const filterChips: { key: RosterQuickFilter; label: string; show: boolean }[] =
    [
      { key: 'ALL', label: `全員 (${counts.all})`, show: true },
      { key: 'WORKING', label: `出勤 (${counts.working})`, show: true },
      { key: 'OFF', label: `休日 (${counts.off})`, show: true },
      {
        key: 'CHANGED',
        label: `🔄 引継 (${counts.changed})`,
        show: counts.changed > 0 || quickFilter === 'CHANGED',
      },
      {
        key: 'ALERT',
        label: `⚠️ 残業・注意 (${counts.alert})`,
        show: mode === 'ALL_STAFF' && canViewAllShiftHours,
      },
      {
        key: 'AVAILABLE',
        label: `空きあり (${counts.available})`,
        show: mode === 'ALL_STAFF' && canViewAllShiftHours,
      },
    ];

  return (
    <div className="space-y-3">
      {/* Filter & Search Card */}
      <div className="rounded-2xl border border-slate-200/75 bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              mode === 'MANAGED_TEAM'
                ? '担当スタッフを氏名・番号で絞り込み...'
                : '氏名・フリガナ・社員番号で検索...'
            }
            className="h-10 w-full rounded-xl border border-slate-200/90 bg-[#FCFDFF] pl-9 pr-9 text-base text-slate-700 focus:border-indigo-400 focus:bg-white focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="検索をクリア"
              className="absolute right-2 top-1.5 flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Horizontal Filter Chips */}
        <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-0.5">
          {filterChips
            .filter((c) => c.show)
            .map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => setQuickFilter(c.key)}
                className={`min-h-[34px] shrink-0 rounded-xl border px-3 py-1 text-xs font-bold whitespace-nowrap tabular-nums transition-colors ${
                  quickFilter === c.key
                    ? 'border-indigo-200 bg-indigo-50/90 text-indigo-700'
                    : 'border-slate-200/75 bg-[#F9FBFE] text-slate-600'
                }`}
              >
                {c.label}
              </button>
            ))}
        </div>

        {/* Extra Manager & Category Selects for Roles 3..5 */}
        {mode === 'ALL_STAFF' && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <select
              aria-label="マネージャー絞り込み"
              value={managerFilter}
              onChange={(e) => setManagerFilter(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200/90 bg-[#FCFDFF] px-2.5 text-base font-medium text-slate-700"
            >
              <option value="ALL">MG：全員</option>
              {managers.map((m) => (
                <option key={m} value={m}>
                  MG：{m}
                </option>
              ))}
            </select>

            <select
              aria-label="区分絞り込み"
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(
                  e.target.value as 'ALL' | 'TOKUTEI' | 'TRAINEE'
                )
              }
              className="h-10 w-full rounded-xl border border-slate-200/90 bg-[#FCFDFF] px-2.5 text-base font-medium text-slate-700"
            >
              <option value="ALL">区分：すべて</option>
              <option value="TOKUTEI">特定技能</option>
              <option value="TRAINEE">技能実習生</option>
            </select>
          </div>
        )}
      </div>

      {/* Selected Day Header Label */}
      <div className="flex items-center justify-between px-1 text-xs font-bold tabular-nums">
        <div className="flex items-center gap-1.5">
          <span
            className={
              isRedDay
                ? 'text-rose-700'
                : selectedDay === 6
                  ? 'text-sky-700'
                  : 'text-slate-700'
            }
          >
            {formatWeekdayWithDate(dayMeta.label, dateStr)}
          </span>
          {holidayName && (
            <span className="rounded-full border border-rose-200 bg-rose-50 px-1.5 py-0.2 text-[10.5px] font-bold text-rose-600">
              {HOLIDAY_BADGE_LABEL}
            </span>
          )}
          <span className="text-slate-500">の配置状況</span>
        </div>
        <span className="text-slate-500">{filteredItems.length}名表示</span>
      </div>

      {/* Day Roster List */}
      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/75 bg-white p-8 text-center text-sm font-medium text-slate-400">
          条件に一致するスタッフがいません。
        </div>
      ) : (
        <div className="space-y-2">
          {filteredItems.map((item) => {
            const {
              employee: emp,
              daySlots,
              dayAbsentLogs,
              isOnLeaveOnDay,
              evaluation: ev,
            } = item;
            const canSeeEmpHours =
              canViewAllShiftHours ||
              Boolean(myEmployeeId && emp.id === myEmployeeId);

            return (
              <div
                key={emp.id}
                className={`rounded-2xl border p-3 shadow-[0_1px_2px_rgba(15,23,42,0.02)] ${
                  isOnLeaveOnDay
                    ? 'border-slate-200/80 bg-[#F8FAFC]'
                    : canSeeEmpHours && ev?.weeklySeverity === 'DANGER'
                      ? 'border-rose-200/80 bg-[#FFFBFB]'
                      : 'border-slate-200/75 bg-white'
                }`}
              >
                {/* Staff Header Row -> Tap to view full 7-day week */}
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenEmployeeWeek(emp)}
                    className="flex min-w-0 flex-1 items-start justify-between gap-2 text-left"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[15px] font-bold text-slate-800 break-words">
                          {emp.fullName}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.2 text-[10.5px] font-semibold ${
                            emp.category === 'TOKUTEI'
                              ? 'border-indigo-100 bg-indigo-50/70 text-indigo-700'
                              : 'border-teal-100 bg-teal-50/70 text-teal-700'
                          }`}
                        >
                          {emp.category === 'TOKUTEI' ? '特定' : '実習'}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] font-medium text-slate-400 tabular-nums">
                        #{emp.employeeCode}
                        {emp.managerName ? ` • MG: ${emp.managerName}` : ''}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                      {canSeeEmpHours && ev && (
                        <span
                          className={`rounded-lg border px-2 py-0.5 text-xs font-bold tabular-nums ${
                            ev.weeklyOvertimeHours > 0
                              ? ev.weeklySeverity === 'DANGER'
                                ? 'border-rose-200 bg-rose-50 text-rose-700'
                                : 'border-amber-200 bg-amber-50 text-amber-800'
                              : 'border-slate-200/80 bg-[#F9FBFE] text-slate-600'
                          }`}
                        >
                          週{ev.totalWeeklyHours}h
                        </span>
                      )}
                      <span className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200/80 bg-[#F9FBFE] px-2 py-1 text-[11px] font-semibold text-slate-600">
                        <span>週間</span>
                        <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                      </span>
                    </div>
                  </button>
                </div>

                {/* Alerts for Roles 3..5 */}
                {canSeeEmpHours &&
                  ev &&
                  ev.cumulativeAlerts.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {ev.cumulativeAlerts.map((al) => (
                        <span
                          key={al.code}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700"
                        >
                          <AlertTriangle className="h-3 w-3" />
                          <span>{al.label}</span>
                        </span>
                      ))}
                    </div>
                  )}

                {/* Day Shifts */}
                <div className="mt-2 border-t border-slate-100 pt-2">
                  {isOnLeaveOnDay && daySlots.length === 0 ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                      <CalendarOff className="h-3.5 w-3.5" />
                      <span>一時休職中</span>
                    </span>
                  ) : daySlots.length === 0 && dayAbsentLogs.length === 0 ? (
                    <span className="text-xs font-medium text-slate-400">
                      休日（予定なし）
                    </span>
                  ) : (
                    <div className="space-y-1.5">
                      {daySlots.map((slot) => {
                        const otherCount = countOtherCoworkersAtGenbaDay({
                          assignments: schedule.assignments,
                          genbaId: slot.genbaShift.genbaId,
                          dayOfWeek: selectedDay,
                          excludeEmployeeId: emp.id,
                        });

                        return (
                          <div
                            key={slot.id}
                            className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 ${
                              slot.replacedFromEmployeeName
                                ? 'border-sky-200/85 bg-sky-50/55'
                                : 'border-slate-200/80 bg-[#FCFDFF]'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold leading-snug text-slate-800 break-words [overflow-wrap:anywhere]">
                                <span>{slot.genbaShift.codeName}</span>
                                {canSeeEmpHours && slot.paidHours !== null && (
                                  <span className="rounded border border-slate-200/80 bg-white px-1.5 py-0.2 text-xs font-semibold text-slate-600 tabular-nums">
                                    {slot.paidHours}h
                                  </span>
                                )}
                              </div>
                              {slot.replacedFromEmployeeName && (
                                <div className="mt-0.5 text-[11px] font-semibold text-sky-800">
                                  🔄 {slot.replacedFromEmployeeName}より引継
                                </div>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                onOpenCoworkers({
                                  genbaId: slot.genbaShift.genbaId,
                                  genbaName: slot.genbaShift.genba.name,
                                  dayOfWeek: selectedDay,
                                  dateStr,
                                  focusShiftCodeName: slot.genbaShift.codeName,
                                })
                              }
                              className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border border-indigo-200/80 bg-white px-2.5 py-1 text-xs font-bold text-indigo-700 tabular-nums active:bg-indigo-50"
                            >
                              <Users className="h-3.5 w-3.5" />
                              <span>同現場({otherCount + 1})</span>
                            </button>
                          </div>
                        );
                      })}

                      {dayAbsentLogs.length > 0 && (
                        <div className="rounded-xl border border-amber-200/80 bg-amber-50/80 px-2.5 py-1.5 text-xs font-semibold text-amber-800">
                          ⚠️ 日程調整：
                          {dayAbsentLogs.map((lg, i) => (
                            <span key={lg.id || i} className="block">
                              {lg.genbaShiftName} → {lg.toEmployeeName}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
