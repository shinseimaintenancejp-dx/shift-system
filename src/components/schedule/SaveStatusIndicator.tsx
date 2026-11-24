'use client';

import React from 'react';
import { AlertTriangle, Check, RefreshCw } from 'lucide-react';
import { WriteStatus } from '@/hooks/useWriteTracker';

interface SaveStatusIndicatorProps {
  status: WriteStatus;
  lastSavedAt: Date | null;
  errorMessage: string | null;
  canRetry: boolean;
  onRetry: () => void;
}

/**
 * Real DB write-status indicator placed next to ● 調整中 / ● 下書き:
 *  - SAVING: ⟳ 保存中…
 *  - ERROR:  ⚠ 保存できませんでした［再試行］
 *  - IDLE / SAVED: ✓ すべて保存済み（HH:mm）
 */
export function SaveStatusIndicator({
  status,
  lastSavedAt,
  errorMessage,
  canRetry,
  onRetry,
}: SaveStatusIndicatorProps) {
  if (status === 'SAVING') {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 whitespace-nowrap tabular-nums"
      >
        <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        <span>保存中…</span>
      </span>
    );
  }

  if (status === 'ERROR') {
    return (
      <span
        role="alert"
        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-800 whitespace-nowrap"
        title={errorMessage || '通信エラーのため変更を保存できませんでした'}
      >
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden="true" />
        <span>保存できませんでした</span>
        {canRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="ml-0.5 rounded bg-rose-600 px-2 py-0.5 text-[11px] font-extrabold text-white hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/70 transition-colors"
          >
            再試行
          </button>
        )}
      </span>
    );
  }

  const timeText = lastSavedAt
    ? `（${lastSavedAt.toLocaleTimeString('ja-JP', {
        hour: '2-digit',
        minute: '2-digit',
      })}）`
    : '';

  return (
    <span
      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 shadow-2xs whitespace-nowrap tabular-nums"
      title="変更操作のたびにデータベースへ即時保存されます（タブを閉じても保持されます）"
    >
      <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
      <span>すべて保存済み{timeText}</span>
    </span>
  );
}
