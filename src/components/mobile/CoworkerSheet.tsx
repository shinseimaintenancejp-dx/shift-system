'use client';

import React, { useEffect, useId, useRef } from 'react';
import { Building2, Users, X } from 'lucide-react';
import { CoworkerItem } from '@/lib/mobile-schedule-selectors';
import {
  formatWeekdayWithDate,
  HOLIDAY_BADGE_LABEL,
  WEEKDAYS,
} from '@/types/schedule';

export interface CoworkerSheetTarget {
  genbaId: string;
  genbaName: string;
  dayOfWeek: number;
  dateStr: string;
  focusShiftCodeName?: string;
}

interface CoworkerSheetProps {
  target: CoworkerSheetTarget | null;
  onClose: () => void;
  coworkers: CoworkerItem[];
  holidayName: string | null;
}

export function CoworkerSheet({
  target,
  onClose,
  coworkers,
  holidayName,
}: CoworkerSheetProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const open = Boolean(target);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Fallback for Safari where HTMLDialogElement.prototype.closedBy is not yet supported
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

  const dayMeta = target
    ? WEEKDAYS.find((w) => w.day === target.dayOfWeek)
    : null;
  const isRedDay = Boolean(
    target && (target.dayOfWeek === 7 || Boolean(holidayName))
  );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      {...({ closedby: 'any' } as Record<string, string>)}
      className="app-dialog mobile-bottom-sheet rounded-t-3xl border border-slate-200/90 bg-white p-0 text-slate-700 shadow-2xl"
    >
      {target && (
        <div className="flex max-h-[84dvh] flex-col">
          <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-slate-200" />

          <div className="flex items-start justify-between gap-3 border-b border-slate-200/70 px-4 pb-3 pt-2.5">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold tabular-nums">
                <span
                  className={
                    isRedDay
                      ? 'text-rose-700'
                      : target.dayOfWeek === 6
                        ? 'text-sky-700'
                        : 'text-slate-600'
                  }
                >
                  {dayMeta
                    ? formatWeekdayWithDate(dayMeta.label, target.dateStr)
                    : target.dateStr}
                </span>
                {holidayName && (
                  <span className="rounded-full border border-rose-200/90 bg-rose-50/70 px-2 py-0.2 text-[10.5px] font-bold text-rose-600">
                    {HOLIDAY_BADGE_LABEL}
                  </span>
                )}
              </div>

              <h2
                id={titleId}
                className="mt-1 flex items-start gap-1.5 text-base font-bold leading-snug text-slate-800 break-words"
              >
                <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />
                <span>{target.genbaName}</span>
              </h2>
              <p className="mt-0.5 text-xs font-medium text-slate-500 tabular-nums">
                この日の配置メンバー：{coworkers.length}枠
              </p>
            </div>

            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="閉じる"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-[#F9FBFE] text-slate-500 hover:bg-slate-100 active:bg-slate-200/70"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {coworkers.length === 0 ? (
              <div className="rounded-2xl border border-slate-200/70 bg-[#F9FBFE] p-6 text-center text-sm font-medium text-slate-500">
                この日に配置されているメンバーはいません。
              </div>
            ) : (
              <div className="space-y-2">
                {coworkers.map((cw) => (
                  <div
                    key={cw.assignmentId}
                    className={`rounded-2xl border px-3.5 py-2.5 ${
                      cw.isMe
                        ? 'border-indigo-200/90 bg-indigo-50/45'
                        : 'border-slate-200/80 bg-[#FCFDFF]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Users className="h-4 w-4 shrink-0 text-slate-400" />
                        <span className="truncate text-sm font-bold text-slate-800">
                          {cw.fullName}
                        </span>
                        {cw.isMe && (
                          <span className="shrink-0 rounded-md border border-indigo-200 bg-white px-1.5 py-0.5 text-[11px] font-bold text-indigo-700">
                            自分
                          </span>
                        )}
                      </div>
                      <span
                        className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold ${
                          cw.category === 'TOKUTEI'
                            ? 'border-indigo-100 bg-indigo-50/70 text-indigo-700'
                            : 'border-teal-100 bg-teal-50/70 text-teal-700'
                        }`}
                      >
                        {cw.category === 'TOKUTEI' ? '特定' : '実習'}
                      </span>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="rounded-lg border border-slate-200/85 bg-white px-2.5 py-1 font-semibold text-slate-700 break-words [overflow-wrap:anywhere]">
                        {cw.shiftCodeName}
                      </span>

                      <div className="flex items-center gap-1.5 tabular-nums">
                        {cw.startTime && cw.endTime && (
                          <span className="text-slate-500">
                            {cw.startTime}〜{cw.endTime}
                          </span>
                        )}
                        {cw.paidHours !== null && (
                          <span className="rounded-md border border-slate-200/80 bg-[#F8FAFC] px-1.5 py-0.5 font-semibold text-slate-600">
                            {cw.paidHours}h
                          </span>
                        )}
                      </div>
                    </div>

                    {cw.replacedFromEmployeeName && (
                      <div className="mt-1.5 rounded-lg border border-sky-200/80 bg-sky-50/80 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                        🔄 {cw.replacedFromEmployeeName}より引継
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
