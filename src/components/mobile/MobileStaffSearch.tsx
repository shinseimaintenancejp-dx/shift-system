'use client';

import React, { useMemo, useState } from 'react';
import { ChevronRight, Search, Users, X } from 'lucide-react';
import { matchesEmployeeSearch } from '@/lib/mobile-schedule-selectors';
import {
  addDays,
  CurrentSchedule,
  EmployeeRecord,
  WEEKDAYS,
} from '@/types/schedule';

interface MobileStaffSearchProps {
  employees: EmployeeRecord[];
  schedule: CurrentSchedule;
  holidays: Record<string, string>;
  myEmployeeId: string | null;
  onSelectEmployee: (emp: EmployeeRecord) => void;
}

export function MobileStaffSearch({
  employees,
  schedule,
  holidays,
  myEmployeeId,
  onSelectEmployee,
}: MobileStaffSearchProps) {
  const [query, setQuery] = useState('');
  const trimmed = query.trim();

  const matchedEmployees = useMemo(() => {
    if (!trimmed) return [];
    return employees.filter(
      (emp) =>
        emp.status !== 'RESIGNED' && matchesEmployeeSearch(emp, trimmed)
    );
  }, [employees, trimmed]);

  return (
    <div className="space-y-3">
      {/* Search Box (text-base prevents iOS Safari auto-zoom) */}
      <div className="rounded-2xl border border-slate-200/75 bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
        <label
          htmlFor="mobile-staff-search-input"
          className="mb-1.5 block text-xs font-bold text-slate-600"
        >
          他スタッフのシフトを検索
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
          <input
            id="mobile-staff-search-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="氏名・フリガナ・社員番号を入力..."
            className="h-11 w-full rounded-xl border border-slate-200/90 bg-[#FCFDFF] pl-10 pr-10 text-base text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="検索をクリア"
              className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Empty prompt before typing */}
      {!trimmed ? (
        <div className="rounded-2xl border border-slate-200/75 bg-white p-8 text-center shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
          <Users className="mx-auto h-10 w-10 text-indigo-300" />
          <h2 className="mt-3 text-sm font-bold text-slate-700">
            氏名・フリガナ・社員番号で検索できます
          </h2>
          <p className="mt-1 text-xs font-medium leading-relaxed text-slate-500">
            確認したいスタッフの名前または5桁の社員番号を入力すると、そのスタッフの週間シフトを確認できます。
          </p>
        </div>
      ) : matchedEmployees.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/75 bg-white p-8 text-center text-sm font-medium text-slate-400">
          「{trimmed}」に一致するスタッフが見つかりません。
        </div>
      ) : (
        <div className="space-y-2">
          <div className="px-1 text-xs font-bold text-slate-500 tabular-nums">
            検索結果：{matchedEmployees.length}名
          </div>

          {matchedEmployees.map((emp) => {
            const empSlots = schedule.assignments.filter(
              (a) => a.employeeId === emp.id
            );
            const workingDaysSet = new Set(empSlots.map((a) => a.dayOfWeek));
            const isMe = Boolean(myEmployeeId && emp.id === myEmployeeId);

            return (
              <button
                key={emp.id}
                type="button"
                onClick={() => onSelectEmployee(emp)}
                className="block w-full rounded-2xl border border-slate-200/80 bg-white p-3.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.02)] active:bg-[#F8FAFC]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[15px] font-bold text-slate-800 break-words">
                        {emp.fullName}
                      </span>
                      {isMe && (
                        <span className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.2 text-[10.5px] font-bold text-indigo-700">
                          自分
                        </span>
                      )}
                      <span
                        className={`rounded border px-1.5 py-0.2 text-[10.5px] font-semibold ${
                          emp.category === 'TOKUTEI'
                            ? 'border-indigo-100 bg-indigo-50/70 text-indigo-700'
                            : 'border-teal-100 bg-teal-50/70 text-teal-700'
                        }`}
                      >
                        {emp.category === 'TOKUTEI' ? '特定技能' : '技能実習生'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs font-medium text-slate-400 tabular-nums">
                      #{emp.employeeCode} • 今週 {workingDaysSet.size}日出勤
                    </div>
                  </div>

                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-indigo-200/80 bg-indigo-50/75 px-2.5 py-1.5 text-xs font-bold text-indigo-700">
                    <span>週間表示</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </div>

                {/* Compact 7-day work indicator strip */}
                <div className="mt-2.5 grid grid-cols-7 gap-1 text-center text-[11px] font-bold">
                  {WEEKDAYS.map((w) => {
                    const dateStr = addDays(schedule.weekStartDate, w.day - 1);
                    const isRed = w.day === 7 || Boolean(holidays[dateStr]);
                    const hasWork = workingDaysSet.has(w.day);
                    return (
                      <div
                        key={w.day}
                        className={`rounded-lg border py-1 ${
                          hasWork
                            ? 'border-indigo-200/90 bg-indigo-50/80 text-indigo-700'
                            : isRed
                              ? 'border-rose-100 bg-[#FFF8F9] text-rose-400'
                              : w.day === 6
                                ? 'border-sky-100 bg-[#F6FBFF] text-sky-400'
                                : 'border-slate-100 bg-[#F9FBFE] text-slate-300'
                        }`}
                      >
                        <div>{w.label}</div>
                        <div className="text-[10px]">
                          {hasWork ? '●' : '—'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
