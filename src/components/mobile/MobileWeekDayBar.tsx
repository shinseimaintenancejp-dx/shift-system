'use client';

import React from 'react';
import { ChevronLeft, ChevronRight, Lock, RefreshCw } from 'lucide-react';
import {
  addDays,
  CurrentSchedule,
  formatShortMonthDay,
  HOLIDAY_BADGE_LABEL,
  isPastScheduleWeek,
  ScheduleSummary,
  WEEKDAYS,
} from '@/types/schedule';

interface MobileWeekDayBarProps {
  schedules: ScheduleSummary[];
  currentSchedule: CurrentSchedule | null;
  todayJst: string;
  holidays: Record<string, string>;
  selectedDay: number;
  onSelectDay: (day: number) => void;
  onSelectWeek: (weekStartDate: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
  showDayChips: boolean;
  showStatusBadge: boolean;
}

export function MobileWeekDayBar({
  schedules,
  currentSchedule,
  todayJst,
  holidays,
  selectedDay,
  onSelectDay,
  onSelectWeek,
  onRefresh,
  refreshing,
  showDayChips,
  showStatusBadge,
}: MobileWeekDayBarProps) {
  // schedules is ordered descending by weekStartDate (newest first)
  const currentIdx = currentSchedule
    ? schedules.findIndex((s) => s.weekStartDate === currentSchedule.weekStartDate)
    : -1;
  const olderWeek =
    currentIdx >= 0 && currentIdx + 1 < schedules.length
      ? schedules[currentIdx + 1]
      : null;
  const newerWeek = currentIdx > 0 ? schedules[currentIdx - 1] : null;

  const isPast = Boolean(
    currentSchedule &&
      (currentSchedule.isPastWeek ||
        isPastScheduleWeek(currentSchedule.weekEndDate, todayJst))
  );

  return (
    <div className="sticky top-14 z-30 border-b border-slate-200/70 bg-white/95 px-3 py-2.5 backdrop-blur-xs">
      {/* Row 1: Prev / Week Select / Next / Refresh */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={!olderWeek}
          onClick={() => olderWeek && onSelectWeek(olderWeek.weekStartDate)}
          aria-label="前の週へ"
          className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/85 bg-[#F9FBFE] text-slate-600 disabled:opacity-35 active:bg-slate-100"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        <div className="min-w-0 flex-1">
          {schedules.length > 0 ? (
            <select
              aria-label="表示する週を選択"
              value={currentSchedule?.weekStartDate || ''}
              onChange={(e) => onSelectWeek(e.target.value)}
              className="h-11 w-full rounded-xl border border-slate-200/90 bg-[#FCFDFF] px-2.5 text-base font-bold text-slate-700 tabular-nums focus:border-indigo-400 focus:bg-white focus:outline-none"
            >
              {schedules.map((s) => {
                const past =
                  s.isPastWeek || isPastScheduleWeek(s.weekEndDate, todayJst);
                const startShort = s.weekStartDate.slice(5).replace('-', '/');
                const endShort = s.weekEndDate.slice(5).replace('-', '/');
                const yearPrefix = s.weekStartDate.slice(0, 4);
                return (
                  <option key={s.id} value={s.weekStartDate}>
                    {yearPrefix}/{startShort}〜{endShort}
                    {past
                      ? '（過去）'
                      : s.status === 'DRAFT'
                        ? '（下書き）'
                        : s.status === 'ADJUSTING'
                          ? '（調整中）'
                          : ''}
                  </option>
                );
              })}
            </select>
          ) : (
            <div className="flex h-11 items-center justify-center rounded-xl border border-slate-200/80 bg-[#F9FBFE] px-3 text-sm font-semibold text-slate-400">
              シフト表なし
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={!newerWeek}
          onClick={() => newerWeek && onSelectWeek(newerWeek.weekStartDate)}
          aria-label="次の週へ"
          className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/85 bg-[#F9FBFE] text-slate-600 disabled:opacity-35 active:bg-slate-100"
        >
          <ChevronRight className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="最新の状態に更新"
          title="最新の状態に更新"
          className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/85 bg-white text-slate-600 active:bg-slate-100 disabled:opacity-50"
        >
          <RefreshCw
            className={`h-4 w-4 ${refreshing ? 'animate-spin text-indigo-600' : ''}`}
          />
        </button>
      </div>

      {/* Optional compact status row for editors/managers */}
      {showStatusBadge && currentSchedule && (
        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5">
            {isPast ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-[#F8FAFC] px-2 py-0.5 font-semibold text-slate-600">
                <Lock className="h-3 w-3" />
                <span>過去のシフト</span>
              </span>
            ) : currentSchedule.status === 'DRAFT' ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50/80 px-2 py-0.5 font-bold text-amber-800">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                <span>下書き</span>
              </span>
            ) : currentSchedule.status === 'ADJUSTING' ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50/80 px-2 py-0.5 font-bold text-sky-700">
                <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
                <span>調整中</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50/80 px-2 py-0.5 font-bold text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <span>公開中</span>
              </span>
            )}
          </div>
          <span className="text-[11px] font-medium text-slate-400">
            ※編集はPC画面から行ってください
          </span>
        </div>
      )}

      {/* Row 2: 7-Day Selector Strip */}
      {showDayChips && currentSchedule && (
        <div className="mt-2 grid grid-cols-7 gap-1">
          {WEEKDAYS.map((w) => {
            const dateStr = addDays(currentSchedule.weekStartDate, w.day - 1);
            const holidayName = holidays[dateStr] || null;
            const isRedDay = w.day === 7 || Boolean(holidayName);
            const isToday = dateStr === todayJst;
            const active = selectedDay === w.day;

            return (
              <button
                key={w.day}
                type="button"
                onClick={() => onSelectDay(w.day)}
                className={`relative flex min-h-[48px] flex-col items-center justify-center rounded-xl border px-0.5 py-1 transition-all tabular-nums ${
                  active
                    ? isRedDay
                      ? 'border-rose-400 bg-[#FFF0F3] text-rose-800 shadow-2xs ring-1 ring-rose-300/70'
                      : w.day === 6
                        ? 'border-sky-400 bg-[#EBF6FF] text-sky-800 shadow-2xs ring-1 ring-sky-300/70'
                        : 'border-indigo-400 bg-indigo-50/90 text-indigo-800 shadow-2xs ring-1 ring-indigo-300/70'
                    : isRedDay
                      ? 'border-rose-200/60 bg-[#FFF6F7] text-rose-700'
                      : w.day === 6
                        ? 'border-sky-200/60 bg-[#F4FAFF] text-sky-700'
                        : 'border-slate-200/70 bg-[#F9FBFE] text-slate-600'
                }`}
              >
                <div className="flex items-center gap-0.5 text-xs font-bold leading-none">
                  <span>{w.label}</span>
                  {holidayName && (
                    <span className="text-[9px] font-bold text-rose-600">
                      {HOLIDAY_BADGE_LABEL}
                    </span>
                  )}
                </div>
                <span className="mt-1 text-[10.5px] font-semibold leading-none opacity-85">
                  {formatShortMonthDay(dateStr)}
                </span>
                {isToday && (
                  <span className="mt-0.5 h-1 w-3.5 rounded-full bg-indigo-500" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
