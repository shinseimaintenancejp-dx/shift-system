'use client';

import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

interface ToastSnackbarProps {
  message: string | null | false;
  tone?: ToastTone;
  onClose: () => void;
  children?: React.ReactNode;
}

const TONE_STYLE: Record<
  ToastTone,
  {
    cardClass: string;
    textClass: string;
    Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
    iconClass: string;
  }
> = {
  success: {
    cardClass:
      'border-emerald-200/80 bg-white/95 ring-1 ring-emerald-500/10',
    textClass: 'text-slate-700',
    Icon: CheckCircle2,
    iconClass: 'text-emerald-500',
  },
  error: {
    cardClass: 'border-rose-200/90 bg-white/95 ring-1 ring-rose-500/15',
    textClass: 'text-rose-800',
    Icon: AlertCircle,
    iconClass: 'text-rose-600',
  },
  warning: {
    cardClass: 'border-amber-200/90 bg-white/95 ring-1 ring-amber-500/15',
    textClass: 'text-amber-900',
    Icon: AlertTriangle,
    iconClass: 'text-amber-600',
  },
  info: {
    cardClass: 'border-sky-200/90 bg-white/95 ring-1 ring-sky-500/10',
    textClass: 'text-sky-900',
    Icon: Info,
    iconClass: 'text-sky-600',
  },
};

/**
 * Floating top-right Toast / Snackbar container (zero Cumulative Layout Shift).
 * Positioned fixed at the top-right corner of the viewport and slides smoothly
 * from top to bottom without pushing page content down.
 */
export function ToastSnackbar({
  message,
  tone = 'success',
  onClose,
  children,
}: ToastSnackbarProps) {
  const style = TONE_STYLE[tone];
  const IconComp = style.Icon;

  return (
    <div
      role="region"
      aria-label="通知"
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      className="no-print pointer-events-none fixed right-5 top-4 z-50 flex max-w-[min(92vw,28rem)] flex-col gap-2.5"
    >
      {message && (
        <div
          key={`${tone}:${message}`}
          role={tone === 'error' ? 'alert' : 'status'}
          className={`toast-slide-down pointer-events-auto flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-sm font-semibold shadow-[0_8px_24px_-6px_rgba(15,23,42,0.08)] backdrop-blur-md ${style.cardClass} ${style.textClass}`}
        >
          <IconComp
            className={`mt-0.5 h-5 w-5 shrink-0 ${style.iconClass}`}
            aria-hidden={true}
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
