'use client';

import React from 'react';
import { Building2, Users } from 'lucide-react';
import { SearchableGenbaSelect } from '@/components/SearchableGenbaSelect';
import { EmployeeOvertimeEvaluation } from '@/lib/overtime-engine';
import {
  addDays,
  CurrentSchedule,
  EmployeeRecord,
  formatShortMonthDay,
  formatWeekdayWithDate,
  GenbaRecord,
  HOLIDAY_BADGE_LABEL,
  ShiftRecord,
  SUNDAY_HEADER_CLASS,
  WEEKDAYS,
} from '@/types/schedule';

interface PrintScheduleViewProps {
  currentSchedule: CurrentSchedule;
  employees: EmployeeRecord[];
  currentUserName: string;
  holidays: Record<string, string>;
}

export function PrintScheduleView({
  currentSchedule,
  employees,
  currentUserName,
  holidays,
}: PrintScheduleViewProps) {
  return (
    <div className="print-only hidden">
      <div className="mb-2.5 flex items-end justify-between border-b border-slate-200 pb-2">
        <div>
          <h1 className="text-[15px] font-bold tracking-tight text-slate-700">
            週間シフト勤務表（技能実習生・特定技能）
          </h1>
          <p className="mt-0.5 text-[10.5px] font-medium text-slate-500 tabular-nums">
            対象期間：{currentSchedule.weekStartDate}（月）〜{' '}
            {currentSchedule.weekEndDate}（日）
          </p>
        </div>
        <div className="rounded-lg border border-slate-200/80 bg-[#F9FBFE] px-2.5 py-1 text-right text-[9.5px] font-medium text-slate-500 tabular-nums">
          <p>
            スタッフ総数：
            <span className="font-semibold text-slate-600">
              {employees.filter((e) => e.status !== 'RESIGNED').length}名
            </span>{' '}
            ／ 出力者：
            <span className="font-semibold text-slate-600">
              {currentUserName}
            </span>
          </p>
        </div>
      </div>

      <table className="print-table w-full table-fixed border-collapse text-left">
        <colgroup>
          <col style={{ width: '15.5%' }} />
          {WEEKDAYS.map((w) => (
            <col key={w.day} style={{ width: '12.07%' }} />
          ))}
        </colgroup>
        <thead>
          <tr className="bg-[#F9FBFE] text-slate-600">
            <th className="bg-[#F9FBFE] font-semibold text-slate-600">
              スタッフ
            </th>
            {WEEKDAYS.map((w) => {
              const dateStr = addDays(
                currentSchedule.weekStartDate,
                w.day - 1
              );
              const holidayName = holidays[dateStr] || null;
              const isRedDay = w.day === 7 || Boolean(holidayName);
              return (
                <th
                  key={w.day}
                  className={`text-center font-semibold tabular-nums ${
                    isRedDay
                      ? 'bg-[#FFF6F7] text-rose-700'
                      : w.day === 6
                        ? 'bg-[#F4FAFF] text-sky-700'
                        : 'bg-[#F9FBFE] text-slate-600'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-center gap-1">
                    <span>{formatWeekdayWithDate(w.label, dateStr)}</span>
                    {holidayName && (
                      <span className="rounded-full border border-rose-200/90 bg-white px-1.5 py-0.2 text-[8px] font-semibold leading-tight text-rose-600">
                        {HOLIDAY_BADGE_LABEL}
                      </span>
                    )}
                  </div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {employees
            .filter((emp) => emp.status !== 'RESIGNED')
            .map((emp, empIdx) => {
              const empAssignments = currentSchedule.assignments.filter(
                (a) => a.employeeId === emp.id
              );
              const activeLeave = emp.leaves.find(
                (lv) =>
                  lv.startDate <= currentSchedule.weekEndDate &&
                  lv.endDate >= currentSchedule.weekStartDate
              );
              const isOnLeaveThisWeek =
                emp.status === 'ON_LEAVE' || Boolean(activeLeave);

              const absentLogsThisWeek = currentSchedule.changeLogs.filter(
                (lg) =>
                  lg.fromEmployeeId === emp.id &&
                  lg.actionType !== 'REMOVE_SHIFT' &&
                  Boolean(lg.toEmployeeName)
              );

              const rowBg = isOnLeaveThisWeek
                ? 'bg-[#F8FAFC]'
                : empIdx % 2 === 0
                  ? 'bg-white'
                  : 'bg-[#FCFDFF]';

              return (
                <tr key={emp.id} className={`${rowBg} align-top`}>
                  <td className={rowBg}>
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-slate-700">
                        {emp.fullName}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.2 text-[8.5px] font-semibold ${
                          emp.category === 'TOKUTEI'
                            ? 'border border-indigo-100 bg-indigo-50/70 text-indigo-600'
                            : 'border border-teal-100 bg-teal-50/70 text-teal-700'
                        }`}
                      >
                        {emp.category === 'TOKUTEI' ? '特定' : '実習'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[9px] font-medium text-slate-400 tabular-nums">
                      #{emp.employeeCode}
                      {emp.managerName
                        ? ` • マネージャー: ${emp.managerName}`
                        : ''}
                    </div>
                    {isOnLeaveThisWeek && (
                      <div className="mt-0.5 inline-block rounded border border-slate-200 bg-white px-1.5 py-0.2 text-[8.5px] font-medium text-slate-500 tabular-nums">
                        休職中
                        {activeLeave
                          ? ` (${formatShortMonthDay(activeLeave.startDate)}〜${formatShortMonthDay(activeLeave.endDate)})`
                          : ''}
                      </div>
                    )}
                  </td>

                  {WEEKDAYS.map((w) => {
                    const dayDateStr = addDays(
                      currentSchedule.weekStartDate,
                      w.day - 1
                    );
                    const isRedDay =
                      w.day === 7 || Boolean(holidays[dayDateStr]);
                    const daySlots = empAssignments
                      .filter((a) => a.dayOfWeek === w.day)
                      .sort((a, b) => a.slotIndex - b.slotIndex);
                    const dayAbsentLogs = absentLogsThisWeek.filter(
                      (lg) => lg.dayOfWeek === w.day
                    );

                    const cellBg = !isOnLeaveThisWeek
                      ? isRedDay
                        ? 'bg-[#FFF9FA]'
                        : w.day === 6
                          ? 'bg-[#F7FBFF]'
                          : ''
                      : '';

                    return (
                      <td key={w.day} className={`align-top ${cellBg}`}>
                        {daySlots.length === 0 && dayAbsentLogs.length === 0 ? (
                          <div className="py-1 text-center text-slate-300">
                            —
                          </div>
                        ) : (
                          <div className="space-y-1">
                            {daySlots.map((slot) => (
                              <div
                                key={slot.id}
                                className={`rounded-md border px-1.5 py-0.5 ${
                                  slot.replacedFromEmployeeName
                                    ? 'border-sky-200/80 bg-[#F5FAFF]'
                                    : 'border-slate-200/85 bg-white'
                                }`}
                              >
                                <div className="font-semibold text-slate-700">
                                  <span className="block whitespace-normal break-words [overflow-wrap:anywhere] leading-snug">
                                    {slot.genbaShift.codeName}
                                  </span>
                                </div>
                                {slot.replacedFromEmployeeName && (
                                  <div className="mt-0.5 rounded border border-sky-100 bg-white/95 px-1 py-0.2 text-[8px] font-semibold text-sky-700">
                                    🔄 {slot.replacedFromEmployeeName}より引継
                                    {slot.updatedByUserName
                                      ? ` (${slot.updatedByUserName})`
                                      : ''}
                                  </div>
                                )}
                              </div>
                            ))}

                            {dayAbsentLogs.length > 0 && (
                              <div className="rounded-md border border-amber-200/80 bg-[#FFFDF5] px-1.5 py-0.5 text-[8px] font-semibold text-amber-700">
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
                      </td>
                    );
                  })}
                </tr>
              );
            })}
        </tbody>
      </table>
    </div>
  );
}

interface HeadcountMatrixViewProps {
  currentSchedule: CurrentSchedule;
  genbas: GenbaRecord[];
  allShifts: (ShiftRecord & { genbaName: string })[];
  selectedGenbaId: string;
  onSelectGenbaId: (id: string) => void;
  holidays: Record<string, string>;
  canViewAllShiftHours: boolean;
}

export function HeadcountMatrixView({
  currentSchedule,
  genbas,
  allShifts,
  selectedGenbaId,
  onSelectGenbaId,
  holidays,
  canViewAllShiftHours,
}: HeadcountMatrixViewProps) {
  const visibleShifts =
    selectedGenbaId === 'ALL'
      ? allShifts
      : allShifts.filter((s) => s.genbaId === selectedGenbaId);

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/65 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/65 bg-[#F9FBFE] px-5 py-3.5 text-slate-700">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-700">
          <Users className="h-5 w-5 text-indigo-400" />
          <span>現場別・シフト別 必要人数 / 配置人数 チェック表</span>
        </h2>

        <div className="flex items-center gap-2 text-sm">
          <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">
            現場を選択：
          </span>
          <SearchableGenbaSelect
            genbas={genbas.map((g) => ({
              id: g.id,
              genbaCode: g.genbaCode,
              name: g.name,
              address: g.address,
              tel: g.tel,
              shiftCount: g.shifts.length,
            }))}
            value={selectedGenbaId}
            onChange={onSelectGenbaId}
            allLabel="すべての現場を表示"
            placeholder="現場名・所在地で素早く検索..."
          />
        </div>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label="現場別・シフト別 必要人数チェック表"
        className="schedule-scroll-container max-h-[calc(100vh-250px)] overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
      >
        <table className="print-table w-full min-w-[1580px] table-fixed border-separate border-spacing-0 text-left text-sm">
          <colgroup>
            <col className="w-[21%]" />
            <col className="w-[15%]" />
            {canViewAllShiftHours && <col className="w-[12.5%]" />}
            {WEEKDAYS.map((w) => (
              <col key={w.day} />
            ))}
          </colgroup>
          <thead>
            <tr className="bg-[#F9FBFE] text-slate-600">
              <th className="sticky top-0 z-20 border-b border-slate-200/65 bg-[#F9FBFE] px-4 py-3.5 font-bold whitespace-nowrap">
                現場名
              </th>
              <th className="sticky top-0 z-20 border-b border-slate-200/65 bg-[#F9FBFE] px-4 py-3.5 font-bold whitespace-nowrap">
                シフト名
              </th>
              {canViewAllShiftHours && (
                <th className="sticky top-0 z-20 border-b border-slate-200/65 bg-[#F9FBFE] px-4 py-3.5 font-bold whitespace-nowrap">
                  時間 / 実働
                </th>
              )}
              {WEEKDAYS.map((w) => {
                const dateStr = addDays(
                  currentSchedule.weekStartDate,
                  w.day - 1
                );
                const holidayName = holidays[dateStr] || null;
                const isRedDay = w.day === 7 || Boolean(holidayName);
                return (
                  <th
                    key={w.day}
                    className={`sticky top-0 z-20 border-b border-slate-200/65 px-3 py-3 text-center font-bold whitespace-nowrap ${
                      isRedDay ? SUNDAY_HEADER_CLASS : w.headerClass
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-center gap-1.5 tabular-nums">
                      <span>{formatWeekdayWithDate(w.label, dateStr)}</span>
                      {holidayName && (
                        <span className="rounded-full border border-rose-200/90 bg-white/95 px-2 py-0.5 text-[11px] font-bold text-rose-600 whitespace-nowrap">
                          {HOLIDAY_BADGE_LABEL}
                        </span>
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/80">
            {visibleShifts.map((shift) => {
              let dailyMap: Record<string, unknown> = {};
              try {
                dailyMap = JSON.parse(shift.dailyHeadcountJson || '{}');
              } catch {
                dailyMap = {};
              }
              const activeSet = new Set(shift.activeDays.split(','));

              return (
                <tr key={shift.id} className="hover:bg-[#F8FAFC] transition-colors">
                  <td
                    title={shift.genbaName}
                    className="max-w-[260px] whitespace-normal break-words [overflow-wrap:anywhere] border-b border-slate-200/80 px-4 py-3.5 font-extrabold leading-snug text-slate-800"
                  >
                    {shift.genbaName}
                  </td>
                  <td className="max-w-[220px] whitespace-normal break-words [overflow-wrap:anywhere] border-b border-slate-200/80 px-4 py-3.5 font-bold leading-snug text-indigo-700">
                    {shift.codeName}
                  </td>
                  {canViewAllShiftHours && (
                    <td className="border-b border-slate-200/80 px-4 py-3.5 text-slate-600 tabular-nums whitespace-nowrap">
                      {shift.startTime && shift.endTime
                        ? `${shift.startTime}〜${shift.endTime}`
                        : '時間自由'}
                      {shift.paidHours !== null && (
                        <>
                          {' '}
                          （<strong>{shift.paidHours}h</strong>）
                        </>
                      )}
                    </td>
                  )}
                  {WEEKDAYS.map((w) => {
                    const dateStr = addDays(
                      currentSchedule.weekStartDate,
                      w.day - 1
                    );
                    const isRedDay = w.day === 7 || Boolean(holidays[dateStr]);
                    const cellTint = isRedDay
                      ? 'bg-rose-50/15'
                      : w.day === 6
                        ? 'bg-sky-50/15'
                        : '';
                    const isOn = activeSet.has(String(w.day));
                    const requiredCount =
                      dailyMap[String(w.day)] !== undefined
                        ? Number(dailyMap[String(w.day)])
                        : isOn
                          ? shift.defaultHeadcount
                          : 0;

                    const assignedCount = currentSchedule.assignments.filter(
                      (a) =>
                        a.genbaShiftId === shift.id && a.dayOfWeek === w.day
                    ).length;

                    if (!isOn && requiredCount === 0) {
                      if (assignedCount > 0) {
                        return (
                          <td
                            key={w.day}
                            className={`border-b border-slate-200/80 px-3 py-3 text-center ${cellTint}`}
                          >
                            <span className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800 tabular-nums">
                              休日配置 ({assignedCount}人)
                            </span>
                          </td>
                        );
                      }
                      return (
                        <td
                          key={w.day}
                          className={`border-b border-slate-200/80 px-3 py-3 text-center text-slate-300 ${cellTint}`}
                        >
                          —
                        </td>
                      );
                    }

                    const status =
                      assignedCount < requiredCount
                        ? 'SHORTAGE'
                        : assignedCount === requiredCount
                          ? 'OK'
                          : 'EXCESS';

                    return (
                      <td
                        key={w.day}
                        className={`border-b border-slate-200/80 px-3 py-3 text-center whitespace-nowrap ${cellTint}`}
                      >
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 text-sm font-extrabold tabular-nums ${status === 'SHORTAGE'
                            ? 'border-rose-200 bg-rose-50/90 text-rose-700'
                            : status === 'OK'
                              ? 'border-emerald-200 bg-emerald-50/90 text-emerald-700'
                              : 'border-violet-200 bg-violet-50/90 text-violet-700'
                            }`}
                        >
                          <span>
                            {assignedCount} / {requiredCount}人
                          </span>
                          <span className="text-xs">
                            {status === 'SHORTAGE'
                              ? `不足(-${requiredCount - assignedCount})`
                              : status === 'OK'
                                ? '適正'
                                : `超過(+${assignedCount - requiredCount})`}
                          </span>
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface GenbaRosterViewProps {
  currentSchedule: CurrentSchedule;
  genbas: GenbaRecord[];
  employees: EmployeeRecord[];
  selectedRosterGenbaId: string;
  onSelectRosterGenbaId: (id: string) => void;
  holidays: Record<string, string>;
  isViewerScoped?: boolean;
  currentEmployeeId?: string | null;
}

export function GenbaRosterView({
  currentSchedule,
  genbas,
  employees,
  selectedRosterGenbaId,
  onSelectRosterGenbaId,
  holidays,
  isViewerScoped = false,
  currentEmployeeId = null,
}: GenbaRosterViewProps) {
  if (genbas.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200/70 bg-white p-12 text-center shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
        <Building2 className="mx-auto h-11 w-11 text-slate-300" />
        <h2 className="mt-3.5 text-base font-bold text-slate-700">
          {isViewerScoped
            ? 'この週にあなたが配置されている現場はありません'
            : '表示できる現場がありません'}
        </h2>
        {isViewerScoped && (
          <p className="mt-1 text-xs font-medium text-slate-500">
            シフトが配置されると、同じ現場に入るメンバーをここで確認できます。
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/70 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="font-bold text-slate-700 whitespace-nowrap tabular-nums">
            {isViewerScoped
              ? `あなたの配置現場（${genbas.length}件）：`
              : '現場を選択：'}
          </span>
          <SearchableGenbaSelect
            genbas={genbas.map((g) => ({
              id: g.id,
              genbaCode: g.genbaCode,
              name: g.name,
              address: g.address,
              tel: g.tel,
              shiftCount: g.shifts.length,
            }))}
            value={selectedRosterGenbaId}
            onChange={onSelectRosterGenbaId}
            allLabel={
              isViewerScoped
                ? '自分の配置現場をすべて表示'
                : 'すべての現場を表示'
            }
            placeholder="現場名・所在地で素早く検索..."
          />
        </div>
        {isViewerScoped && (
          <span className="text-xs font-medium text-slate-500">
            ※あなたが今週配置されている現場と一緒に入るメンバーのみ表示しています
          </span>
        )}
      </div>

      {genbas
        .filter(
          (g) =>
            selectedRosterGenbaId === 'ALL' || g.id === selectedRosterGenbaId
        )
        .map((g) => (
          <div
            key={g.id}
            className="overflow-hidden rounded-2xl border border-slate-200/75 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.02)]"
          >
            <div className="border-b border-slate-200/70 bg-[#F9FBFE] px-5 py-3 text-base font-bold text-slate-700 break-words">
              現場：{g.name}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-white text-slate-600">
                    <th className="w-44 border-r border-slate-200/80 px-4 py-3 font-bold whitespace-nowrap">
                      曜日・日付
                    </th>
                    <th className="px-4 py-3 font-bold">配置スタッフ一覧</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80">
                  {WEEKDAYS.map((w) => {
                    const dayItems = currentSchedule.assignments.filter(
                      (a) =>
                        a.dayOfWeek === w.day &&
                        a.genbaShift.genbaId === g.id
                    );
                    const dateStr = addDays(
                      currentSchedule.weekStartDate,
                      w.day - 1
                    );
                    const holidayName = holidays[dateStr] || null;
                    const isRedDay = w.day === 7 || Boolean(holidayName);

                    return (
                      <tr key={w.day}>
                        <td
                          className={`border-r border-slate-200/80 px-4 py-3 font-bold tabular-nums ${
                            isRedDay ? SUNDAY_HEADER_CLASS : w.headerClass
                          }`}
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="whitespace-nowrap">
                              {formatWeekdayWithDate(w.label, dateStr)}
                            </span>
                            {holidayName && (
                              <span className="rounded-full border border-rose-200/90 bg-white/95 px-2 py-0.5 text-[11px] font-bold text-rose-600 whitespace-nowrap">
                                {HOLIDAY_BADGE_LABEL}
                              </span>
                            )}
                          </div>
                        </td>
                        <td
                          className={`px-4 py-3 ${
                            isRedDay
                              ? 'bg-rose-50/15'
                              : w.day === 6
                                ? 'bg-sky-50/15'
                                : ''
                          }`}
                        >
                          {dayItems.length === 0 ? (
                            <span className="text-slate-400">配置なし</span>
                          ) : (
                            <div className="flex flex-wrap gap-2.5">
                              {dayItems.map((item) => {
                                const emp = employees.find(
                                  (e) => e.id === item.employeeId
                                );
                                const isMe =
                                  Boolean(currentEmployeeId) &&
                                  item.employeeId === currentEmployeeId;
                                return (
                                  <div
                                    key={item.id}
                                    className={`flex flex-wrap items-center gap-2 rounded-xl border px-3 py-1.5 shadow-2xs ${
                                      isMe
                                        ? 'border-indigo-200 bg-indigo-50/50'
                                        : 'border-slate-200/90 bg-[#FAFCFF]'
                                    }`}
                                  >
                                    <span className="font-bold text-slate-700">
                                      {emp?.fullName || '不明'}
                                    </span>
                                    {isMe && (
                                      <span className="rounded border border-indigo-200/80 bg-white px-1.5 py-0.2 text-[11px] font-bold text-indigo-600">
                                        自分
                                      </span>
                                    )}
                                    <span className="max-w-[220px] whitespace-normal break-words [overflow-wrap:anywhere] rounded-lg border border-slate-200/80 bg-white px-2 py-0.5 text-xs font-semibold leading-snug text-slate-600">
                                      {item.genbaShift.codeName}
                                    </span>
                                    {item.replacedFromEmployeeName && (
                                      <span className="rounded-lg border border-sky-200/80 bg-sky-50 px-2 py-0.5 text-xs font-bold text-sky-800">
                                        🔄 {item.replacedFromEmployeeName}
                                        より引継
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}
    </div>
  );
}

interface MobileCardViewProps {
  currentSchedule: CurrentSchedule;
  filteredEmployees: EmployeeRecord[];
  evaluations: Record<string, EmployeeOvertimeEvaluation>;
  canEdit: boolean;
  holidays: Record<string, string>;
  canViewAllShiftHours: boolean;
  currentEmployeeId: string | null;
}

export function MobileCardView({
  currentSchedule,
  filteredEmployees,
  evaluations,
  canEdit,
  holidays,
  canViewAllShiftHours,
  currentEmployeeId,
}: MobileCardViewProps) {
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
      {filteredEmployees.map((emp) => {
        const empAssignments = currentSchedule.assignments.filter(
          (a) => a.employeeId === emp.id
        );
        const ev = evaluations[emp.id];
        const canSeeEmpShiftHours =
          canViewAllShiftHours ||
          (Boolean(currentEmployeeId) && emp.id === currentEmployeeId);

        return (
          <div
            key={emp.id}
            className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200/80 bg-[#F8FAFC] px-5 py-4 text-slate-800">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-extrabold text-slate-800">
                    {emp.fullName}
                  </span>
                  <span
                    className={`rounded-md border px-2 py-0.5 text-xs font-bold ${
                      emp.category === 'TOKUTEI'
                        ? 'border-indigo-200/80 bg-indigo-50 text-indigo-700'
                        : 'border-teal-200/80 bg-teal-50 text-teal-700'
                    }`}
                  >
                    {emp.category === 'TOKUTEI' ? '特定技能' : '技能実習生'}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  #{emp.employeeCode} • マネージャー: {emp.managerName || '—'}
                </p>
              </div>
              {canEdit && canSeeEmpShiftHours && (
                <div className="text-right tabular-nums">
                  <div className="text-base font-extrabold text-indigo-700">
                    週 {ev?.totalWeeklyHours ?? 0}h
                  </div>
                  <div className="text-xs font-medium text-slate-500">
                    残業 +{ev?.weeklyOvertimeHours ?? 0}h
                  </div>
                </div>
              )}
            </div>

            <div className="divide-y divide-slate-100 p-4">
              {WEEKDAYS.map((w) => {
                const daySlots = empAssignments.filter(
                  (a) => a.dayOfWeek === w.day
                );
                const dateStr = addDays(
                  currentSchedule.weekStartDate,
                  w.day - 1
                );
                const holidayName = holidays[dateStr] || null;
                const isRedDay = w.day === 7 || Boolean(holidayName);
                return (
                  <div
                    key={w.day}
                    className={`flex items-start justify-between gap-3 py-2.5 text-sm ${
                      isRedDay
                        ? '-mx-2.5 rounded-xl bg-[#FFF6F7]/70 px-2.5'
                        : w.day === 6
                          ? '-mx-2.5 rounded-xl bg-[#F4FAFF]/70 px-2.5'
                          : ''
                    }`}
                  >
                    <div className="flex w-32 shrink-0 flex-wrap items-center gap-1.5 font-bold text-slate-700 tabular-nums">
                      <span
                        className={`whitespace-nowrap ${
                          isRedDay
                            ? 'text-rose-700'
                            : w.day === 6
                              ? 'text-sky-700'
                              : ''
                        }`}
                      >
                        {formatWeekdayWithDate(w.label, dateStr)}
                      </span>
                      {holidayName && (
                        <span className="rounded-full border border-rose-200/90 bg-white/95 px-1.5 py-0.2 text-[10.5px] font-bold leading-tight text-rose-600 whitespace-nowrap">
                          {HOLIDAY_BADGE_LABEL}
                        </span>
                      )}
                    </div>
                    <div className="flex-1 space-y-1.5">
                      {daySlots.length === 0 ? (
                        <span className="text-slate-400">休日</span>
                      ) : (
                        daySlots.map((s) => (
                          <div
                            key={s.id}
                            className="rounded-xl border border-slate-200/90 bg-[#FAFCFF] px-3 py-2"
                          >
                            <div className="flex items-start justify-between gap-2 font-bold text-slate-800">
                              <span className="min-w-0 flex-1 whitespace-normal break-words [overflow-wrap:anywhere] leading-snug">
                                {s.genbaShift.codeName}
                              </span>
                              {canSeeEmpShiftHours && s.paidHours !== null && (
                                <span className="shrink-0 text-indigo-700 tabular-nums">
                                  {s.paidHours}h
                                </span>
                              )}
                            </div>
                            {s.replacedFromEmployeeName && (
                              <div className="mt-1 rounded-lg border border-sky-200/80 bg-sky-50 px-2 py-0.5 text-xs font-bold text-sky-800">
                                🔄 {s.replacedFromEmployeeName}より引継
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
