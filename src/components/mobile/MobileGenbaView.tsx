'use client';

import React, { useMemo, useState } from 'react';
import { AlertTriangle, Building2, Search, X } from 'lucide-react';
import { buildMobileGenbaCardsForDay } from '@/lib/mobile-schedule-selectors';
import {
  addDays,
  CurrentSchedule,
  EmployeeRecord,
  formatWeekdayWithDate,
  GenbaRecord,
  HOLIDAY_BADGE_LABEL,
  WEEKDAYS,
} from '@/types/schedule';

interface MobileGenbaViewProps {
  genbas: GenbaRecord[];
  schedule: CurrentSchedule;
  employeesById: Map<string, EmployeeRecord>;
  selectedDay: number;
  holidays: Record<string, string>;
  myEmployeeId: string | null;
  canViewAllShiftHours: boolean;
  showHeadcountCheck: boolean;
  isViewerScoped: boolean;
}

export function MobileGenbaView({
  genbas,
  schedule,
  employeesById,
  selectedDay,
  holidays,
  myEmployeeId,
  canViewAllShiftHours,
  showHeadcountCheck,
  isViewerScoped,
}: MobileGenbaViewProps) {
  const [search, setSearch] = useState('');
  const [shortageOnly, setShortageOnly] = useState(false);

  const dateStr = addDays(schedule.weekStartDate, selectedDay - 1);
  const holidayName = holidays[dateStr] || null;
  const dayMeta = WEEKDAYS.find((w) => w.day === selectedDay) || WEEKDAYS[0];
  const isRedDay = selectedDay === 7 || Boolean(holidayName);

  const allDayCards = useMemo(
    () =>
      buildMobileGenbaCardsForDay({
        genbas,
        schedule,
        employeesById,
        dayOfWeek: selectedDay,
        myEmployeeId,
        canViewAllShiftHours,
        showHeadcountCheck,
        shortageOnly: false,
        searchQuery: '',
      }),
    [
      genbas,
      schedule,
      employeesById,
      selectedDay,
      myEmployeeId,
      canViewAllShiftHours,
      showHeadcountCheck,
    ]
  );

  const shortageShiftCountOnDay = useMemo(() => {
    let count = 0;
    for (const c of allDayCards) {
      for (const r of c.shiftRows) {
        if (r.status === 'SHORTAGE') count++;
      }
    }
    return count;
  }, [allDayCards]);

  const visibleCards = useMemo(
    () =>
      buildMobileGenbaCardsForDay({
        genbas,
        schedule,
        employeesById,
        dayOfWeek: selectedDay,
        myEmployeeId,
        canViewAllShiftHours,
        showHeadcountCheck,
        shortageOnly: showHeadcountCheck && shortageOnly,
        searchQuery: search,
      }),
    [
      genbas,
      schedule,
      employeesById,
      selectedDay,
      myEmployeeId,
      canViewAllShiftHours,
      showHeadcountCheck,
      shortageOnly,
      search,
    ]
  );

  if (genbas.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200/75 bg-white p-8 text-center shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
        <Building2 className="mx-auto h-10 w-10 text-slate-300" />
        <h2 className="mt-3 text-base font-bold text-slate-700">
          {isViewerScoped
            ? '今週あなたが配置されている現場はありません'
            : '表示できる現場がありません'}
        </h2>
        <p className="mt-1 text-xs font-medium text-slate-500">
          シフトが配置されると、同じ現場のメンバーを日別に確認できます。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Search + Shortage Filter */}
      <div className="rounded-2xl border border-slate-200/75 bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="現場名・シフト名で絞り込み..."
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

        {showHeadcountCheck ? (
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 tabular-nums">
              この日の定員チェック（不足 {shortageShiftCountOnDay}枠）
            </span>
            <button
              type="button"
              onClick={() => setShortageOnly((prev) => !prev)}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold tabular-nums transition-colors ${
                shortageOnly
                  ? 'border-rose-300 bg-rose-50 text-rose-700'
                  : 'border-slate-200/80 bg-[#F9FBFE] text-slate-600'
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />
              <span>不足のみ表示</span>
            </button>
          </div>
        ) : (
          isViewerScoped && (
            <p className="mt-2 text-[11px] font-medium text-slate-500">
              ※あなたが今週配置されている現場のメンバーを表示しています
            </p>
          )
        )}
      </div>

      {/* Selected Day Header */}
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
          <span className="text-slate-500">の現場一覧</span>
        </div>
        <span className="text-slate-500">{visibleCards.length}現場</span>
      </div>

      {/* Genba Cards */}
      {visibleCards.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/75 bg-white p-8 text-center text-sm font-medium text-slate-400">
          {shortageOnly
            ? 'この日に人員不足となっているシフトはありません。'
            : 'この日に該当する現場の配置はありません。'}
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleCards.map(({ genba, shiftRows }) => (
            <div
              key={genba.id}
              className="overflow-hidden rounded-2xl border border-slate-200/75 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.02)]"
            >
              <div className="border-b border-slate-200/65 bg-[#F9FBFE] px-3.5 py-2.5">
                <div className="flex items-start gap-1.5 text-sm font-bold text-slate-800 break-words">
                  <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />
                  <span>{genba.name}</span>
                </div>
                {genba.address && (
                  <p className="mt-0.5 pl-5 text-[11px] font-medium text-slate-500 break-words">
                    {genba.address}
                  </p>
                )}
              </div>

              <div className="divide-y divide-slate-100 px-3.5 py-1">
                {shiftRows.map((row) => (
                  <div key={row.shift.id} className="py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold leading-snug text-indigo-800 break-words [overflow-wrap:anywhere]">
                          {row.shift.codeName}
                        </div>
                        <div className="mt-0.5 text-[11px] font-medium text-slate-500 tabular-nums">
                          {row.shift.startTime && row.shift.endTime
                            ? `${row.shift.startTime}〜${row.shift.endTime}`
                            : '時間自由'}
                          {canViewAllShiftHours &&
                            row.shift.paidHours !== null &&
                            ` • 実働 ${row.shift.paidHours}h`}
                        </div>
                      </div>

                      {showHeadcountCheck && (
                        <span
                          className={`shrink-0 rounded-xl border px-2.5 py-1 text-xs font-bold tabular-nums whitespace-nowrap ${
                            row.status === 'SHORTAGE'
                              ? 'border-rose-200 bg-rose-50 text-rose-700'
                              : row.status === 'OK'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : row.status === 'EXCESS'
                                  ? 'border-violet-200 bg-violet-50 text-violet-700'
                                  : 'border-amber-200 bg-amber-50 text-amber-800'
                          }`}
                        >
                          {row.status === 'OFF_ASSIGNED'
                            ? `休日配置 (${row.assignedCount}人)`
                            : `${row.assignedCount}/${row.requiredCount}人 ${
                                row.status === 'SHORTAGE'
                                  ? `不足(-${row.requiredCount - row.assignedCount})`
                                  : row.status === 'OK'
                                    ? '適正'
                                    : `超過(+${row.assignedCount - row.requiredCount})`
                              }`}
                        </span>
                      )}
                    </div>

                    {row.members.length === 0 ? (
                      <div className="mt-2 rounded-xl border border-rose-200/70 bg-rose-50/40 px-2.5 py-1.5 text-xs font-semibold text-rose-600">
                        配置スタッフなし
                      </div>
                    ) : (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {row.members.map((m) => (
                          <div
                            key={m.assignmentId}
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold ${
                              m.isMe
                                ? 'border-indigo-200 bg-indigo-50/70 text-indigo-800'
                                : 'border-slate-200/85 bg-[#FCFDFF] text-slate-700'
                            }`}
                          >
                            <span>{m.fullName}</span>
                            {m.isMe && (
                              <span className="rounded border border-indigo-200 bg-white px-1 py-0.2 text-[10px] font-bold text-indigo-600">
                                自分
                              </span>
                            )}
                            {m.replacedFromEmployeeName && (
                              <span className="text-[10.5px] font-bold text-sky-700">
                                🔄引継
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
