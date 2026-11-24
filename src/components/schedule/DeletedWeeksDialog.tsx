'use client';

import React, { useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import {
  DeletedScheduleSummary,
  formatDateTimeShortJa,
} from '@/types/schedule';

interface DeletedWeeksDialogProps {
  open: boolean;
  onClose: () => void;
  deletedSchedules: DeletedScheduleSummary[];
  onRestoreWeek: (scheduleId: string, weekStartDate: string) => Promise<void>;
  onPurgeWeek: (scheduleId: string, weekStartDate: string) => Promise<void>;
}

export function DeletedWeeksDialog({
  open,
  onClose,
  deletedSchedules,
  onRestoreWeek,
  onPurgeWeek,
}: DeletedWeeksDialogProps) {
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [confirmPurgeId, setConfirmPurgeId] = useState<string | null>(null);

  const handleClose = () => {
    setConfirmPurgeId(null);
    onClose();
  };

  const handleRestore = async (s: DeletedScheduleSummary) => {
    setProcessingId(s.id);
    try {
      await onRestoreWeek(s.id, s.weekStartDate);
      setConfirmPurgeId(null);
    } finally {
      setProcessingId(null);
    }
  };

  const handlePurge = async (s: DeletedScheduleSummary) => {
    setProcessingId(s.id);
    try {
      await onPurgeWeek(s.id, s.weekStartDate);
      setConfirmPurgeId(null);
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <ConfirmDialog
      open={open}
      onClose={handleClose}
      title={`削除済みの週間シフト表（${deletedSchedules.length}件）`}
      tone="info"
      icon={<RotateCcw className="h-5 w-5" />}
      maxWidthClass="w-[min(94vw,40rem)]"
      footer={
        <button
          type="button"
          autoFocus
          onClick={handleClose}
          className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70"
        >
          閉じる
        </button>
      }
    >
      <div className="space-y-3">
        <p className="text-xs font-medium leading-relaxed text-slate-600">
          削除された週間シフト表はここから元の状態（配置データ・変更履歴を含む）へ復元できます。同じ週を白紙から作り直す場合のみ「完全削除」を実行してください。
        </p>

        {deletedSchedules.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 py-8 text-center text-sm font-medium text-slate-500">
            削除済みの週間シフト表はありません。
          </div>
        ) : (
          <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {deletedSchedules.map((s) => {
              const busy = processingId === s.id;
              const confirmingPurge = confirmPurgeId === s.id;
              return (
                <li
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-slate-900 tabular-nums">
                        {s.weekStartDate.replace(/-/g, '/')} 〜{' '}
                        {s.weekEndDate.replace(/-/g, '/')}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                          s.status === 'DRAFT'
                            ? 'border border-amber-200 bg-amber-50 text-amber-800'
                            : 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {s.status === 'DRAFT' ? '下書き' : '公開済'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs font-medium text-slate-500 tabular-nums">
                      削除日時：{formatDateTimeShortJa(s.deletedAt)}
                      {s.deletedByName ? ` ／ 削除者：${s.deletedByName}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {confirmingPurge ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmPurgeId(null)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                        >
                          キャンセル
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handlePurge(s)}
                          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:border-rose-300 hover:bg-rose-100/80 disabled:opacity-50 transition-colors"
                        >
                          {busy ? '削除中…' : '完全に削除する'}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRestore(s)}
                          className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-extrabold text-indigo-700 hover:border-indigo-300 hover:bg-indigo-100/80 disabled:opacity-50 transition-colors"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>{busy ? '復元中…' : '復元する'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmPurgeId(s.id)}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 transition-colors"
                          title="データベースから完全に消去します（復元できなくなります）"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>完全削除</span>
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </ConfirmDialog>
  );
}
