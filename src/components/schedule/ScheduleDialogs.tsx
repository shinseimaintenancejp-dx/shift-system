'use client';

import React from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  History,
  RefreshCw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmployeeOvertimeEvaluation } from '@/lib/overtime-engine';
import {
  AssignmentRecord,
  ConflictPayloadClient,
  CurrentSchedule,
  EmployeeRecord,
  ParticipantSummaryClient,
  PublishSummaryRow,
  WEEKDAYS,
} from '@/types/schedule';

export interface HandoverTargetState {
  employee: EmployeeRecord;
  dayOfWeek: number;
  dayAssignments: AssignmentRecord[];
}

export interface DeleteHandoverSlotTargetState {
  assignmentId: string;
  employeeId: string;
  employeeName: string;
  dayOfWeek: number;
  slotIndex: number;
  shiftCodeName: string;
  paidHours: number | null;
  replacedFromEmployeeName: string;
}

interface ScheduleDialogsProps {
  currentSchedule: CurrentSchedule | null;
  employees: EmployeeRecord[];
  evaluations: Record<string, EmployeeOvertimeEvaluation>;
  genbaExperienceMap: Record<string, Record<string, number>>;
  participants: ParticipantSummaryClient[];
  canViewAllShiftHours: boolean;
  currentEmployeeId: string | null;
  // New Week Modal
  showNewWeekModal: boolean;
  onCloseNewWeekModal: () => void;
  newWeekMonday: string;
  minWeekMonday: string;
  newWeekError?: string;
  onChangeNewWeekMonday: (val: string) => void;
  newWeekMode: 'COPY_PREVIOUS' | 'BLANK';
  onChangeNewWeekMode: (mode: 'COPY_PREVIOUS' | 'BLANK') => void;
  creatingWeek: boolean;
  onSubmitInitNewWeek: (e: React.FormEvent) => void;
  // Handover Modal
  handoverTarget: HandoverTargetState | null;
  onCloseHandoverModal: () => void;
  handoverTransfers: Record<string, string>;
  onChangeHandoverTransfers: (map: Record<string, string>) => void;
  handoverReason: string;
  onChangeHandoverReason: (val: string) => void;
  submittingHandover: boolean;
  onSubmitHandover: (e: React.FormEvent) => void;
  // Change Log Modal
  showChangeLogModal: boolean;
  onCloseChangeLogModal: () => void;
  // Delete Handover Slot Modal
  deleteHandoverSlotTarget: DeleteHandoverSlotTargetState | null;
  onCloseDeleteHandoverSlotModal: () => void;
  processingDeleteHandover: boolean;
  onConfirmDeleteHandoverSlot: (
    mode: 'DELETE_COMPLETELY' | 'RESTORE_TO_ORIGINAL'
  ) => void;
  // Conflict Dialog
  conflictDialog: {
    payload: ConflictPayloadClient;
    onConfirm?: () => Promise<void>;
  } | null;
  onCloseConflictDialog: () => void;
  processingConflict: boolean;
  onProceedConflict: () => void;
  // 5A Publish Confirm Dialog
  publishConfirm: {
    summary: PublishSummaryRow[];
    currentRevision: number;
  } | null;
  onClosePublishConfirm: () => void;
  processingPublish: boolean;
  onConfirmPublish: () => void;
  // Cancel Adjusting Mode Dialog
  showCancelAdjustConfirm: boolean;
  onCloseCancelAdjustConfirm: () => void;
  processingCancelAdjust: boolean;
  onDiscardAdjustments: () => void;
  onSaveAndExitAdjustments: () => void;
  // Delete Current Week Confirm Dialog (Soft Delete + Adjusting Warning)
  showDeleteWeekConfirm: boolean;
  onCloseDeleteWeekConfirm: () => void;
  deletingWeek: boolean;
  onConfirmDeleteWeek: () => void;
}

export function ScheduleDialogs({
  currentSchedule,
  employees,
  evaluations,
  genbaExperienceMap,
  participants,
  canViewAllShiftHours,
  currentEmployeeId,
  showNewWeekModal,
  onCloseNewWeekModal,
  newWeekMonday,
  minWeekMonday,
  newWeekError,
  onChangeNewWeekMonday,
  newWeekMode,
  onChangeNewWeekMode,
  creatingWeek,
  onSubmitInitNewWeek,
  handoverTarget,
  onCloseHandoverModal,
  handoverTransfers,
  onChangeHandoverTransfers,
  handoverReason,
  onChangeHandoverReason,
  submittingHandover,
  onSubmitHandover,
  showChangeLogModal,
  onCloseChangeLogModal,
  deleteHandoverSlotTarget,
  onCloseDeleteHandoverSlotModal,
  processingDeleteHandover,
  onConfirmDeleteHandoverSlot,
  conflictDialog,
  onCloseConflictDialog,
  processingConflict,
  onProceedConflict,
  publishConfirm,
  onClosePublishConfirm,
  processingPublish,
  onConfirmPublish,
  showCancelAdjustConfirm,
  onCloseCancelAdjustConfirm,
  processingCancelAdjust,
  onDiscardAdjustments,
  onSaveAndExitAdjustments,
  showDeleteWeekConfirm,
  onCloseDeleteWeekConfirm,
  deletingWeek,
  onConfirmDeleteWeek,
}: ScheduleDialogsProps) {
  const hasActiveAdjustmentsOnDelete = Boolean(
    currentSchedule &&
      (currentSchedule.status === 'ADJUSTING' ||
        currentSchedule.hasUnpublishedAdjustments)
  );

  return (
    <>
      {/* MODAL 1: Initialize New Week Schedule */}
      {showNewWeekModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/12 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-extrabold text-slate-900">
              新しい週のシフト表を作成
            </h2>

            {newWeekError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-semibold text-rose-700"
              >
                {newWeekError}
              </div>
            )}

            <form onSubmit={onSubmitInitNewWeek} noValidate className="mt-5 space-y-4">
              <div>
                <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                  <span>開始日（月曜日）</span>
                  <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                    必須
                  </span>
                </label>
                <input
                  type="date"
                  required
                  min={minWeekMonday}
                  value={newWeekMonday}
                  onChange={(e) => onChangeNewWeekMonday(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums"
                />
                <p className="mt-1 text-xs font-medium text-slate-500 tabular-nums">
                  ※今週（{minWeekMonday.replace(/-/g, '/')}〜）以降の月曜日を指定してください（過去の週は作成できません）。
                </p>
              </div>

              <div className="space-y-2.5">
                <label className="block text-sm font-bold text-slate-700">
                  作成方法
                </label>
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-sm ${
                    newWeekMode === 'COPY_PREVIOUS'
                      ? 'border-indigo-500 bg-indigo-50/60'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <input
                    type="radio"
                    name="weekMode"
                    checked={newWeekMode === 'COPY_PREVIOUS'}
                    onChange={() => onChangeNewWeekMode('COPY_PREVIOUS')}
                    className="mt-1"
                  />
                  <div>
                    <div className="font-bold text-slate-900">
                      前週のシフトをコピーして作成
                    </div>
                    <div className="mt-0.5 text-xs text-slate-600">
                      一時休職中・退職済のスタッフは自動的に除外されます。
                    </div>
                  </div>
                </label>

                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-sm ${
                    newWeekMode === 'BLANK'
                      ? 'border-indigo-500 bg-indigo-50/60'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <input
                    type="radio"
                    name="weekMode"
                    checked={newWeekMode === 'BLANK'}
                    onChange={() => onChangeNewWeekMode('BLANK')}
                    className="mt-1"
                  />
                  <div>
                    <div className="font-bold text-slate-900">
                      空白のシフト表を作成
                    </div>
                  </div>
                </label>
              </div>

              <div className="flex justify-end gap-2.5 pt-3">
                <button
                  type="button"
                  onClick={onCloseNewWeekModal}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={creatingWeek}
                  className="rounded-xl border border-indigo-200 bg-indigo-50 px-5 py-2.5 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 disabled:opacity-50 transition-colors"
                >
                  {creatingWeek ? '作成中...' : '作成する'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Sudden Absence & Shift Reassignment Wizard */}
      {handoverTarget && currentSchedule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/12 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <RefreshCw className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  シフト引継・欠勤調整（{handoverTarget.employee.fullName} ／{' '}
                  {
                    WEEKDAYS.find((w) => w.day === handoverTarget.dayOfWeek)
                      ?.label
                  }
                  曜日）
                </h2>
              </div>
            </div>

            <form onSubmit={onSubmitHandover} noValidate className="mt-5 space-y-4">
              <div className="space-y-3">
                {handoverTarget.dayAssignments.map((assign, idx) => {
                  const targetGenbaId = assign.genbaShift.genbaId;

                  const candidates = employees
                    .filter(
                      (e) =>
                        e.id !== handoverTarget.employee.id &&
                        e.status === 'ACTIVE'
                    )
                    .map((cand) => {
                      const expCount =
                        genbaExperienceMap[cand.id]?.[targetGenbaId] || 0;
                      const dayHours =
                        evaluations[cand.id]?.dailyHoursMap?.[
                          handoverTarget.dayOfWeek
                        ] || 0;
                      const weekHours =
                        evaluations[cand.id]?.totalWeeklyHours || 0;
                      return {
                        ...cand,
                        expCount,
                        dayHours,
                        weekHours,
                      };
                    })
                    .sort(
                      (a, b) =>
                        b.expCount - a.expCount || a.dayHours - b.dayHours
                    );

                  return (
                    <div
                      key={assign.id}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-4"
                    >
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-sm font-extrabold text-slate-900">
                          枠{idx + 1}：{assign.genbaShift.codeName}
                        </span>
                        {(canViewAllShiftHours ||
                          (Boolean(currentEmployeeId) &&
                            handoverTarget.employee.id === currentEmployeeId)) &&
                          assign.paidHours !== null && (
                            <span className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-700 tabular-nums">
                              {assign.paidHours}h
                            </span>
                          )}
                      </div>

                      <select
                        value={handoverTransfers[assign.id] || ''}
                        onChange={(e) =>
                          onChangeHandoverTransfers({
                            ...handoverTransfers,
                            [assign.id]: e.target.value,
                          })
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-900"
                      >
                        <option value="">— 引継なし（欠勤削除のみ） —</option>
                        {candidates.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.fullName} (#{c.employeeCode}) ★実績:{c.expCount}
                            回
                            {canViewAllShiftHours
                              ? ` ／ 当日:${c.dayHours === 0 ? '空き' : `${c.dayHours}h`} ／ 週:${c.weekHours}h`
                              : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>

              <div>
                <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                  <span>理由・メモ</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                    任意
                  </span>
                </label>
                <input
                  type="text"
                  value={handoverReason}
                  onChange={(e) => onChangeHandoverReason(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onCloseHandoverModal}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={submittingHandover}
                  className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-2.5 text-sm font-bold text-amber-800 shadow-2xs hover:border-amber-300 hover:bg-amber-100/80 disabled:opacity-50 transition-colors"
                >
                  {submittingHandover ? '処理中...' : '引継を確定する'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: Schedule Change & Handover Audit Log */}
      {showChangeLogModal && currentSchedule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/12 p-4 backdrop-blur-xs">
          <div className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
                <History className="h-5 w-5 text-sky-600" />
                <span>シフト変更・引継履歴</span>
              </h2>
              <button
                type="button"
                onClick={onCloseChangeLogModal}
                className="rounded-xl border border-slate-200 px-3.5 py-1.5 text-sm font-bold text-slate-600 hover:bg-slate-50"
              >
                閉じる
              </button>
            </div>

            <div className="mt-4 flex-1 space-y-3 overflow-y-auto">
              {currentSchedule.changeLogs.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-400">
                  履歴はまだありません。
                </div>
              ) : (
                currentSchedule.changeLogs.map((log) => {
                  const dayLabel =
                    WEEKDAYS.find((w) => w.day === log.dayOfWeek)?.label || '';
                  return (
                    <div
                      key={log.id}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`rounded-lg px-2.5 py-0.5 text-xs font-bold ${
                              log.actionType === 'REASSIGN'
                                ? 'border border-sky-200 bg-sky-100 text-sky-800'
                                : log.actionType === 'ABSENT'
                                  ? 'border border-rose-200 bg-rose-100 text-rose-800'
                                  : 'bg-indigo-100 text-indigo-800'
                            }`}
                          >
                            {log.actionType === 'REASSIGN'
                              ? '🔄 シフト引継'
                              : log.actionType === 'ABSENT'
                                ? '⚠️ 欠勤'
                                : '更新'}
                          </span>
                          <span className="font-bold text-slate-900 tabular-nums">
                            {log.workDate} ({dayLabel})
                          </span>
                          <span className="font-extrabold text-indigo-700 tabular-nums">
                            {log.genbaShiftName}
                            {(canViewAllShiftHours ||
                              (Boolean(currentEmployeeId) &&
                                (log.fromEmployeeId === currentEmployeeId ||
                                  log.toEmployeeId === currentEmployeeId))) &&
                            log.paidHours !== null
                              ? ` (${log.paidHours}h)`
                              : ''}
                          </span>
                        </div>

                        <span className="text-xs font-semibold text-slate-500">
                          更新: {log.changedByName}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-2 text-slate-700">
                        {log.fromEmployeeName && (
                          <span>
                            元担当: <strong>{log.fromEmployeeName}</strong>
                          </span>
                        )}
                        {log.fromEmployeeName && log.toEmployeeName && (
                          <span>→</span>
                        )}
                        {log.toEmployeeName && (
                          <span>
                            新担当:{' '}
                            <strong className="text-sky-800">
                              {log.toEmployeeName}
                            </strong>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: Quick Confirmation when deleting a handed-over shift */}
      {deleteHandoverSlotTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/12 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <ArrowRightLeft className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900">
                  調整・引継シフトの削除確認
                </h2>
                <p className="mt-1 text-xs font-medium text-slate-600">
                  このシフトは{' '}
                  <strong className="text-slate-900">
                    {deleteHandoverSlotTarget.replacedFromEmployeeName}
                  </strong>{' '}
                  から{' '}
                  <strong className="text-slate-900">
                    {deleteHandoverSlotTarget.employeeName}
                  </strong>{' '}
                  へ調整されたシフトです（
                  {
                    WEEKDAYS.find(
                      (w) => w.day === deleteHandoverSlotTarget.dayOfWeek
                    )?.label
                  }
                  曜日：{deleteHandoverSlotTarget.shiftCodeName}
                  {(canViewAllShiftHours ||
                    (Boolean(currentEmployeeId) &&
                      deleteHandoverSlotTarget.employeeId ===
                        currentEmployeeId)) &&
                  deleteHandoverSlotTarget.paidHours !== null
                    ? ` ${deleteHandoverSlotTarget.paidHours}h`
                    : ''}
                  ）。
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-2.5">
              <button
                type="button"
                disabled={processingDeleteHandover}
                onClick={() =>
                  onConfirmDeleteHandoverSlot('RESTORE_TO_ORIGINAL')
                }
                className="flex w-full items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-left text-sm font-bold text-indigo-900 hover:bg-indigo-100 disabled:opacity-50 transition-colors"
              >
                <div>
                  <div className="flex items-center gap-1.5 font-extrabold text-indigo-950">
                    <RefreshCw className="h-4 w-4 text-indigo-600" />
                    <span>
                      元担当者（
                      {deleteHandoverSlotTarget.replacedFromEmployeeName}
                      ）へシフトを戻す
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs font-medium text-indigo-700">
                    {deleteHandoverSlotTarget.employeeName}
                    から削除し、元担当者のシフト枠へ復元します（日程調整メモも消去）
                  </p>
                </div>
              </button>

              <button
                type="button"
                disabled={processingDeleteHandover}
                onClick={() => onConfirmDeleteHandoverSlot('DELETE_COMPLETELY')}
                className="flex w-full items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-left text-sm font-bold text-rose-900 hover:bg-rose-100 disabled:opacity-50 transition-colors"
              >
                <div>
                  <div className="flex items-center gap-1.5 font-extrabold text-rose-900">
                    <X className="h-4 w-4 text-rose-600" />
                    <span>完全に削除する</span>
                  </div>
                  <p className="mt-0.5 text-xs font-medium text-rose-700">
                    シフトを削除し、元担当者の「⚠️ 日程調整」表示も消去します
                  </p>
                </div>
              </button>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                disabled={processingDeleteHandover}
                onClick={onCloseDeleteHandoverSlotModal}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
              >
                キャンセル
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DIALOG: Edit conflict (2A / 3A / 4A / 週40h / NOT_PARTICIPANT) */}
      <ConfirmDialog
        open={Boolean(conflictDialog)}
        onClose={onCloseConflictDialog}
        title={conflictDialog?.payload.title || ''}
        tone={
          conflictDialog && conflictDialog.payload.hardBlocks.length > 0
            ? 'danger'
            : 'warning'
        }
        icon={<AlertTriangle className="h-5 w-5" />}
        footer={
          conflictDialog?.onConfirm ? (
            <>
              <button
                type="button"
                autoFocus
                disabled={processingConflict}
                onClick={onCloseConflictDialog}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70"
              >
                キャンセル（最新状態を確認）
              </button>
              <button
                type="button"
                disabled={processingConflict}
                onClick={onProceedConflict}
                className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-bold text-amber-800 shadow-2xs hover:border-amber-300 hover:bg-amber-100/80 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/70 transition-colors"
              >
                内容を確認して続行
              </button>
            </>
          ) : (
            <button
              type="button"
              autoFocus
              onClick={onCloseConflictDialog}
              className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 transition-colors"
            >
              確認して閉じる
            </button>
          )
        }
      >
        {conflictDialog && (
          <div className="space-y-2.5">
            {conflictDialog.payload.hardBlocks.length > 0 && (
              <ul className="space-y-2">
                {conflictDialog.payload.hardBlocks.map((item, idx) => (
                  <li
                    key={`hb_${idx}`}
                    className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-bold leading-relaxed text-rose-800"
                  >
                    {item.message}
                  </li>
                ))}
              </ul>
            )}
            {conflictDialog.payload.hardBlocks.length === 0 &&
              conflictDialog.payload.confirms.length > 0 && (
                <ul className="space-y-2">
                  {conflictDialog.payload.confirms.map((item, idx) => (
                    <li
                      key={`cf_${idx}`}
                      className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm font-bold leading-relaxed text-amber-900"
                    >
                      {item.message}
                    </li>
                  ))}
                </ul>
              )}
            <p className="text-xs font-medium text-slate-500">
              画面は最新の状態に更新済みです。
              {conflictDialog.onConfirm
                ? '内容を確認のうえ、続行するかどうかを選択してください。'
                : '内容を確認し、必要に応じて別のスタッフ・シフトを選択してください。'}
            </p>
          </div>
        )}
      </ConfirmDialog>

      {/* DIALOG: 5A — Publish confirmation when multiple participants (online OR offline) are involved */}
      <ConfirmDialog
        open={Boolean(publishConfirm)}
        onClose={onClosePublishConfirm}
        title="シフト公開の確認（複数名による調整）"
        tone="info"
        icon={<Users className="h-5 w-5" />}
        footer={
          <>
            <button
              type="button"
              autoFocus
              disabled={processingPublish}
              onClick={onClosePublishConfirm}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70"
            >
              まだ公開しない（調整を続ける）
            </button>
            <button
              type="button"
              disabled={processingPublish}
              onClick={onConfirmPublish}
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-bold text-emerald-700 shadow-2xs hover:border-emerald-300 hover:bg-emerald-100/80 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 transition-colors"
            >
              すべての変更を確定して公開する
            </button>
          </>
        }
      >
        {publishConfirm && (
          <div className="space-y-3">
            <p className="text-sm font-medium text-slate-700">
              今回の調整セッションには、他の担当者も参加（または変更）しています：
            </p>
            <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200">
              {publishConfirm.summary.map((row, idx) => (
                <li
                  key={`ps_${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm"
                >
                  <span className="font-bold text-slate-900">
                    {row.isMe ? `あなた（${row.userName}）` : row.userName}
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-xs font-extrabold text-indigo-700 tabular-nums">
                      {row.changeCount} 件の変更
                    </span>
                    {!row.isMe &&
                      (row.isActive ? (
                        <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">
                          🟢 オンライン
                        </span>
                      ) : (
                        <span className="rounded-lg border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                          ⚪ オフライン
                        </span>
                      ))}
                    {row.isStale && (
                      <span className="rounded-lg border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-extrabold text-amber-900">
                        ⚠️ 放置
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm font-bold leading-relaxed text-amber-900">
              今すぐ公開すると、すべての参加者の変更内容がスタッフ全員に公開され、調整モードが終了します。公開してもよろしいですか？
            </p>
          </div>
        )}
      </ConfirmDialog>

      {/* DIALOG: Confirm exiting adjusting mode (Save & Exit vs Discard Own Changes vs Continue) */}
      <ConfirmDialog
        open={showCancelAdjustConfirm}
        onClose={onCloseCancelAdjustConfirm}
        title="シフト調整モードの終了確認"
        tone="warning"
        icon={<AlertTriangle className="h-5 w-5" />}
        footer={
          <>
            <button
              type="button"
              autoFocus
              disabled={processingCancelAdjust}
              onClick={onCloseCancelAdjustConfirm}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              戻る（調整を続ける）
            </button>
            <button
              type="button"
              disabled={processingCancelAdjust}
              onClick={onDiscardAdjustments}
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-bold text-rose-700 hover:border-rose-300 hover:bg-rose-100/80 disabled:opacity-50 transition-colors"
            >
              保存しない（自分の変更を戻す）
            </button>
            <button
              type="button"
              disabled={processingCancelAdjust}
              onClick={onSaveAndExitAdjustments}
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-bold text-emerald-700 shadow-2xs hover:border-emerald-300 hover:bg-emerald-100/80 disabled:opacity-50 transition-colors"
            >
              保存して終了（公開確定）
            </button>
          </>
        }
      >
        <div className="space-y-2 text-sm font-medium text-slate-700">
          <p>
            シフト調整モードを終了します。変更内容を公開確定しますか？それとも自分の変更分を破棄して退出しますか？
          </p>
          <ul className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            <li>
              ・<strong className="text-emerald-700">保存して終了（公開確定）</strong>
              ：調整内容を確定し、スタッフ全員へ反映します（他の参加者がいる場合は確認画面が表示されます）。
            </li>
            <li>
              ・<strong className="text-rose-700">保存しない（自分の変更を戻す）</strong>
              ：あなたが変更した枠のみを公開前の状態へ戻して退出します（他の担当者も同時に変更した枠は保持されます）。
            </li>
          </ul>
        </div>
      </ConfirmDialog>

      {/* DIALOG: Soft-delete current weekly schedule (Q6 — only シフト管理者 & 最高管理者) */}
      <ConfirmDialog
        open={showDeleteWeekConfirm && Boolean(currentSchedule)}
        onClose={onCloseDeleteWeekConfirm}
        title="週間シフト表の削除確認"
        tone="danger"
        icon={<Trash2 className="h-5 w-5" />}
        footer={
          <>
            <button
              type="button"
              autoFocus
              disabled={deletingWeek}
              onClick={onCloseDeleteWeekConfirm}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={deletingWeek}
              onClick={onConfirmDeleteWeek}
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-bold text-rose-700 shadow-2xs hover:border-rose-300 hover:bg-rose-100/80 disabled:opacity-50 transition-colors"
            >
              {deletingWeek
                ? '削除中...'
                : hasActiveAdjustmentsOnDelete
                  ? '調整中の変更を破棄して削除する'
                  : '週間シフトを削除する'}
            </button>
          </>
        }
      >
        {currentSchedule && (
          <div className="space-y-2.5 text-sm font-medium text-slate-700">
            <p>
              対象週「
              <strong className="font-extrabold text-slate-900 tabular-nums">
                {currentSchedule.weekStartDate} 〜 {currentSchedule.weekEndDate}
              </strong>
              」の週間シフト表を削除しますか？
            </p>

            {hasActiveAdjustmentsOnDelete && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-bold leading-relaxed text-amber-900">
                ⚠️ 現在、このシフト表は「調整中」です
                {participants.length > 0
                  ? `（参加中：${participants.map((p) => p.userName).join('、')} ／ 計${participants.length}名）`
                  : ''}
                。このまま削除すると、未公開の調整内容は破棄されます。
              </div>
            )}

            <p className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-900">
              ※削除された週間シフト表は「削除済み」へ移動し、管理者はいつでも元の公開状態・下書き状態へ復元できます。
            </p>
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}
