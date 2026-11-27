'use client';

import React, { useEffect, useId, useRef } from 'react';
import { AlertTriangle, CalendarOff, Users, X } from 'lucide-react';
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

interface EmployeeWeekSheetProps {
  employee: EmployeeRecord | null;
  onClose: () => void;
  schedule: CurrentSchedule;
  holidays: Record<string, string>;
  todayJst: string;
  evaluation: EmployeeOvertimeEvaluation | undefined;
  canSeeHours: boolean;
  onOpenCoworkers: (target: CoworkerSheetTarget) => void;
}

export function EmployeeWeekSheet({
  employee,
  onClose,
  schedule,
  holidays,
  todayJst,
  evaluation,
  canSeeHours,
  onOpenCoworkers,
}: EmployeeWeekSheetProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const open = Boolean(employee);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const handleBackdropClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const isInside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!isInside) {
        dialog.close();
      }
    };

    dialog.addEventListener('click', handleBackdropClick);
    return () => dialog.removeEventListener('click', handleBackdropClick);
  }, []);

  const empAssignments = employee
    ? schedule.assignments.filter((a) => a.employeeId === employee.id)
    : [];

  const activeLeave = employee
    ? employee.leaves.find(
        (lv) =>
          lv.startDate <= schedule.weekEndDate &&
          lv.endDate >= schedule.weekStartDate
      )
    : null;

  const isOnLeaveThisWeek = Boolean(
    employee && (employee.status === 'ON_LEAVE' || activeLeave)
  );

  const workDaysCount = new Set(empAssignments.map((a) => a.dayOfWeek)).size;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="app-dialog mobile-bottom-sheet rounded-t-3xl border border-slate-200/90 bg-white p-0 text-slate-700 shadow-2xl"
    >
      {employee && (
        <div className="flex max-h-[86dvh] flex-col">
          <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-slate-200" />

          <div className="flex items-start justify-between gap-3 border-b border-slate-200/70 px-4 pb-3 pt-2.5">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id={titleId}
                  className="text-base font-bold text-slate-800 break-words"
                >
                  {employee.fullName}
                </h2>
                <span
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                    employee.category === 'TOKUTEI'
                      ? 'border-indigo-100 bg-indigo-50/70 text-indigo-700'
                      : 'border-teal-100 bg-teal-50/70 text-teal-700'
                  }`}
                >
                  {employee.category === 'TOKUTEI' ? '特定技能' : '技能実習生'}
                </span>
              </div>

              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-slate-500 tabular-nums">
                <span>#{employee.employeeCode}</span>
                {employee.managerName && (
                  <>
                    <span>•</span>
                    <span>マネージャー: {employee.managerName}</span>
                  </>
                )}
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                <span className="rounded-lg border border-slate-200/80 bg-[#F9FBFE] px-2.5 py-1 font-semibold text-slate-700">
                  今週出勤 {workDaysCount}日
                </span>
                {canSeeHours && evaluation && (
                  <>
                    <span className="rounded-lg border border-indigo-200/80 bg-indigo-50/70 px-2.5 py-1 font-bold text-indigo-700">
                      合計 {evaluation.totalWeeklyHours}h
                    </span>
                    {evaluation.weeklyOvertimeHours > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 font-bold text-amber-800">
                        <AlertTriangle className="h-3 w-3" />
                        <span>残業 +{evaluation.weeklyOvertimeHours}h</span>
                      </span>
                    )}
                  </>
                )}
                {isOnLeaveThisWeek && (
                  <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200/80 bg-amber-50/70 px-2 py-1 font-semibold text-amber-800">
                    <CalendarOff className="h-3 w-3" />
                    <span>
                      休職中
                      {activeLeave
                        ? ` (${formatShortMonthDay(activeLeave.startDate)}〜${formatShortMonthDay(activeLeave.endDate)})`
                        : ''}
                    </span>
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="閉じる"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-[#F9FBFE] text-slate-500 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto px-4 py-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            {WEEKDAYS.map((w) => {
              const dateStr = addDays(schedule.weekStartDate, w.day - 1);
              const holidayName = holidays[dateStr] || null;
              const isRedDay = w.day === 7 || Boolean(holidayName);
              const isToday = dateStr === todayJst;
              const daySlots = empAssignments
                .filter((a) => a.dayOfWeek === w.day)
                .sort((a, b) => a.slotIndex - b.slotIndex);

              return (
                <div
                  key={w.day}
                  className={`rounded-2xl border p-3 ${
                    isToday
                      ? 'border-indigo-200/90 bg-[#F7F9FF]'
                      : isRedDay
                        ? 'border-rose-200/60 bg-[#FFF8F9]'
                        : w.day === 6
                          ? 'border-sky-200/60 bg-[#F6FBFF]'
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
                        <span className="rounded-full border border-rose-200/90 bg-white px-1.5 py-0.2 text-[10.5px] font-bold text-rose-600">
                          {HOLIDAY_BADGE_LABEL}
                        </span>
                      )}
                      {isToday && (
                        <span className="rounded-full border border-indigo-200 bg-white px-2 py-0.2 text-[10.5px] font-bold text-indigo-600">
                          今日
                        </span>
                      )}
                    </div>

                    {daySlots.length === 0 && (
                      <span className="text-xs font-medium text-slate-400">
                        休日
                      </span>
                    )}
                  </div>

                  {daySlots.length > 0 && (
                    <div className="mt-2 space-y-2">
                      {daySlots.map((slot) => {
                        const otherCount = countOtherCoworkersAtGenbaDay({
                          assignments: schedule.assignments,
                          genbaId: slot.genbaShift.genbaId,
                          dayOfWeek: w.day,
                          excludeEmployeeId: employee.id,
                        });
                        return (
                          <div
                            key={slot.id}
                            className="rounded-xl border border-slate-200/85 bg-white p-2.5 shadow-2xs"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="text-sm font-bold leading-snug text-slate-800 break-words [overflow-wrap:anywhere]">
                                  {slot.genbaShift.codeName}
                                </div>
                                <div className="mt-0.5 text-xs font-medium text-slate-500 break-words">
                                  現場：{slot.genbaShift.genba.name}
                                </div>
                              </div>

                              <div className="flex shrink-0 flex-col items-end gap-1 tabular-nums">
                                {canSeeHours && slot.paidHours !== null && (
                                  <span className="rounded-md border border-slate-200/80 bg-[#F8FAFC] px-2 py-0.5 text-xs font-bold text-slate-700">
                                    {slot.paidHours}h
                                  </span>
                                )}
                                {slot.genbaShift.startTime &&
                                  slot.genbaShift.endTime && (
                                    <span className="text-[11px] font-medium text-slate-500">
                                      {slot.genbaShift.startTime}〜
                                      {slot.genbaShift.endTime}
                                    </span>
                                  )}
                              </div>
                            </div>

                            {slot.replacedFromEmployeeName && (
                              <div className="mt-1.5 rounded-lg border border-sky-200/80 bg-sky-50/80 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                                🔄 {slot.replacedFromEmployeeName}より引継
                              </div>
                            )}

                            <div className="mt-2 flex justify-end">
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
                                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-3 py-1 text-xs font-bold text-indigo-700 active:bg-indigo-100"
                              >
                                <Users className="h-3.5 w-3.5" />
                                <span>
                                  同じ現場のメンバー（他{otherCount}名）
                                </span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </dialog>
  );
}
