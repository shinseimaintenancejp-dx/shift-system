'use client';

import React, { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  CalendarOff,
  Users,
} from 'lucide-react';
import { countOtherCoworkersAtGenbaDay } from '@/lib/mobile-schedule-selectors';
import { EmployeeOvertimeEvaluation } from '@/lib/overtime-engine';
import {
  addDays,
  CurrentSchedule,
  EmployeeRecord,
  formatShortMonthDay,
  formatWeekdayWithDate,
  HOLIDAY_BADGE_LABEL,
  WEEKDAYS,
} from '@/types/schedule';
import { CoworkerSheetTarget } from './CoworkerSheet';

interface MobileMyWeekProps {
  myEmployee: EmployeeRecord | null;
  schedule: CurrentSchedule;
  holidays: Record<string, string>;
  todayJst: string;
  myEvaluation: EmployeeOvertimeEvaluation | undefined;
  onOpenCoworkers: (target: CoworkerSheetTarget) => void;
  onJumpToOtherTab?: () => void;
  jumpTabLabel?: string;
}

export function MobileMyWeek({
  myEmployee,
  schedule,
  holidays,
  todayJst,
  myEvaluation,
  onOpenCoworkers,
  onJumpToOtherTab,
  jumpTabLabel,
}: MobileMyWeekProps) {
  const todayRowRef = useRef<HTMLDivElement | null>(null);
  const scrolledWeekRef = useRef<string | null>(null);

  useEffect(() => {
    if (!myEmployee) return;
    const isCurrentWeek =
      schedule.weekStartDate <= todayJst && schedule.weekEndDate >= todayJst;
    if (isCurrentWeek && scrolledWeekRef.current !== schedule.id) {
      scrolledWeekRef.current = schedule.id;
      const timer = window.setTimeout(() => {
        todayRowRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      }, 120);
      return () => window.clearTimeout(timer);
    }
  }, [myEmployee, schedule.id, schedule.weekStartDate, schedule.weekEndDate, todayJst]);

  if (!myEmployee) {
    return (
      <div className="rounded-2xl border border-slate-200/75 bg-white p-8 text-center shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
        <CalendarDays className="mx-auto h-10 w-10 text-slate-300" />
        <h2 className="mt-3 text-base font-bold text-slate-700">
          個人シフト対象外のアカウントです
        </h2>
        <p className="mt-1 text-xs font-medium leading-relaxed text-slate-500">
          このアカウントにはスタッフ個人のシフト枠が紐づいていません。下のタブからスタッフや現場のシフトをご確認ください。
        </p>
        {onJumpToOtherTab && jumpTabLabel && (
          <button
            type="button"
            onClick={onJumpToOtherTab}
            className="mt-4 inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/90 px-4 py-2 text-sm font-bold text-indigo-700"
          >
            <Users className="h-4 w-4" />
            <span>{jumpTabLabel}を見る</span>
          </button>
        )}
      </div>
    );
  }

  const myAssignments = schedule.assignments.filter(
    (a) => a.employeeId === myEmployee.id
  );
  const workDaysCount = new Set(myAssignments.map((a) => a.dayOfWeek)).size;
  const computedTotalHours =
    myEvaluation?.totalWeeklyHours ??
    Number(
      myAssignments
        .reduce((sum, a) => sum + (a.paidHours ?? 0), 0)
        .toFixed(2)
    );

  const activeLeave = myEmployee.leaves.find(
    (lv) =>
      lv.startDate <= schedule.weekEndDate &&
      lv.endDate >= schedule.weekStartDate
  );
  const isOnLeaveThisWeek =
    myEmployee.status === 'ON_LEAVE' || Boolean(activeLeave);

  const myAbsentLogs = schedule.changeLogs.filter(
    (lg) =>
      lg.fromEmployeeId === myEmployee.id &&
      lg.actionType !== 'REMOVE_SHIFT' &&
      Boolean(lg.toEmployeeName)
  );

  return (
    <div className="space-y-3">
      {/* Personal Summary Card */}
      <div className="rounded-2xl border border-slate-200/75 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-bold text-slate-800 break-words">
                {myEmployee.fullName}
              </span>
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                  myEmployee.category === 'TOKUTEI'
                    ? 'border-indigo-100 bg-indigo-50/70 text-indigo-700'
                    : 'border-teal-100 bg-teal-50/70 text-teal-700'
                }`}
              >
                {myEmployee.category === 'TOKUTEI' ? '特定技能' : '技能実習生'}
              </span>
            </div>
            <p className="mt-0.5 text-xs font-medium text-slate-500 tabular-nums">
              #{myEmployee.employeeCode}
              {myEmployee.managerName
                ? ` • マネージャー: ${myEmployee.managerName}`
                : ''}
            </p>
          </div>

          <div className="shrink-0 rounded-xl border border-indigo-100 bg-[#F6F8FF] px-3 py-1.5 text-right tabular-nums">
            <div className="text-[11px] font-semibold text-slate-500">
              今週 {workDaysCount}日出勤
            </div>
            <div className="text-base font-bold text-indigo-700">
              {computedTotalHours}h
            </div>
          </div>
        </div>

        {myEvaluation && myEvaluation.weeklyOvertimeHours > 0 && (
          <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/80 px-2.5 py-1 text-xs font-bold text-amber-800 tabular-nums">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>週残業 +{myEvaluation.weeklyOvertimeHours}h</span>
          </div>
        )}

        {isOnLeaveThisWeek && (
          <div className="mt-2.5 flex items-center gap-1.5 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-1.5 text-xs font-semibold text-amber-800 tabular-nums">
            <CalendarOff className="h-3.5 w-3.5 shrink-0" />
            <span>
              一時休職中
              {activeLeave
                ? `（${formatShortMonthDay(activeLeave.startDate)}〜${formatShortMonthDay(activeLeave.endDate)}）`
                : ''}
            </span>
          </div>
        )}
      </div>

      {/* 7-Day Vertical Schedule Timeline */}
      <div className="space-y-2.5">
        {WEEKDAYS.map((w) => {
          const dateStr = addDays(schedule.weekStartDate, w.day - 1);
          const holidayName = holidays[dateStr] || null;
          const isRedDay = w.day === 7 || Boolean(holidayName);
          const isToday = dateStr === todayJst;

          const daySlots = myAssignments
            .filter((a) => a.dayOfWeek === w.day)
            .sort((a, b) => a.slotIndex - b.slotIndex);

          const dayAbsentLogs = myAbsentLogs.filter(
            (lg) => lg.dayOfWeek === w.day
          );

          return (
            <div
              key={w.day}
              ref={isToday ? todayRowRef : undefined}
              className={`rounded-2xl border p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.02)] ${
                isToday
                  ? 'border-indigo-300/90 bg-[#F7F9FF] ring-1 ring-indigo-200/60'
                  : isRedDay
                    ? 'border-rose-200/65 bg-[#FFF7F8]'
                    : w.day === 6
                      ? 'border-sky-200/65 bg-[#F5FAFF]'
                      : 'border-slate-200/75 bg-white'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold tabular-nums">
                  <span
                    className={
                      isRedDay
                        ? 'text-rose-700'
                        : w.day === 6
                          ? 'text-sky-700'
                          : 'text-slate-700'
                    }
                  >
                    {formatWeekdayWithDate(w.label, dateStr)}
                  </span>
                  {holidayName && (
                    <span className="rounded-full border border-rose-200/90 bg-white px-2 py-0.2 text-[11px] font-bold text-rose-600">
                      {HOLIDAY_BADGE_LABEL}
                    </span>
                  )}
                  {isToday && (
                    <span className="rounded-full border border-indigo-200 bg-white px-2 py-0.2 text-[11px] font-bold text-indigo-600">
                      今日
                    </span>
                  )}
                </div>

                {daySlots.length === 0 && dayAbsentLogs.length === 0 && (
                  <span className="rounded-lg border border-slate-200/70 bg-white/80 px-2.5 py-0.5 text-xs font-medium text-slate-400">
                    休日
                  </span>
                )}
              </div>

              {daySlots.length > 0 && (
                <div className="mt-2.5 space-y-2">
                  {daySlots.map((slot) => {
                    const otherCount = countOtherCoworkersAtGenbaDay({
                      assignments: schedule.assignments,
                      genbaId: slot.genbaShift.genbaId,
                      dayOfWeek: w.day,
                      excludeEmployeeId: myEmployee.id,
                    });

                    return (
                      <div
                        key={slot.id}
                        className={`rounded-xl border p-3 ${
                          slot.replacedFromEmployeeName
                            ? 'border-sky-200/85 bg-sky-50/55'
                            : 'border-slate-200/85 bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-[15px] font-bold leading-snug text-slate-800 break-words [overflow-wrap:anywhere]">
                              {slot.genbaShift.codeName}
                            </div>
                            <div className="mt-1 flex items-start gap-1 text-xs font-medium text-slate-500 break-words">
                              <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                              <span>{slot.genbaShift.genba.name}</span>
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-col items-end gap-1 tabular-nums">
                            {slot.paidHours !== null && (
                              <span className="rounded-lg border border-indigo-200/80 bg-indigo-50/70 px-2 py-0.5 text-xs font-bold text-indigo-700">
                                {slot.paidHours}h
                              </span>
                            )}
                            {slot.genbaShift.startTime &&
                              slot.genbaShift.endTime && (
                                <span className="text-[11px] font-semibold text-slate-500">
                                  {slot.genbaShift.startTime}〜
                                  {slot.genbaShift.endTime}
                                </span>
                              )}
                          </div>
                        </div>

                        {slot.replacedFromEmployeeName && (
                          <div className="mt-2 rounded-lg border border-sky-200/80 bg-white/95 px-2.5 py-1 text-xs font-semibold text-sky-800">
                            🔄 {slot.replacedFromEmployeeName}より引継
                            {slot.updatedByUserName
                              ? `（${slot.updatedByUserName}）`
                              : ''}
                          </div>
                        )}

                        <div className="mt-2.5 flex justify-end border-t border-slate-100 pt-2">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenCoworkers({
                                genbaId: slot.genbaShift.genbaId,
                                genbaName: slot.genbaShift.genba.name,
                                dayOfWeek: w.day,
                                dateStr,
                                focusShiftCodeName: slot.genbaShift.codeName,
                              })
                            }
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-indigo-200/80 bg-indigo-50/75 px-3 py-1.5 text-xs font-bold text-indigo-700 active:bg-indigo-100"
                          >
                            <Users className="h-3.5 w-3.5" />
                            <span>
                              一緒に入るメンバー（他{otherCount}名）
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {dayAbsentLogs.length > 0 && (
                <div className="mt-2 rounded-xl border border-amber-200/85 bg-amber-50/80 px-3 py-2 text-xs font-semibold text-amber-800">
                  ⚠️ 日程調整：
                  {dayAbsentLogs.map((lg, i) => (
                    <span key={lg.id || i} className="block">
                      {lg.genbaShiftName} → {lg.toEmployeeName}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
