'use client';

import React from 'react';
import { CheckCircle2, X } from 'lucide-react';

interface ToastSnackbarProps {
  message: string | null | false;
  onClose: () => void;
  children?: React.ReactNode;
}

/**
 * Floating top-right Toast / Snackbar container (zero Cumulative Layout Shift).
 * Positioned fixed at the top-right corner of the viewport and slides smoothly
 * from top to bottom without pushing page content down.
 */
export function ToastSnackbar({
  message,
  onClose,
  children,
}: ToastSnackbarProps) {
  return (
    <div
      role="region"
      aria-label="通知"
      aria-live="polite"
      className="no-print pointer-events-none fixed right-5 top-4 z-50 flex max-w-[min(92vw,28rem)] flex-col gap-2.5"
    >
      {message && (
        <div
          key={message}
          className="toast-slide-down pointer-events-auto flex items-start gap-3 rounded-2xl border border-emerald-200/80 bg-white/95 px-4 py-3.5 text-sm font-semibold text-slate-700 shadow-[0_8px_24px_-6px_rgba(15,23,42,0.08)] ring-1 ring-emerald-500/10 backdrop-blur-md"
        >
          <CheckCircle2
            className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500"
            aria-hidden="true"
          />
          <span className="flex-1 leading-relaxed">{message}</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="通知を閉じる"
            className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {children}
    </div>
  );
}
