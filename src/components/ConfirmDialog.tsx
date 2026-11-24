'use client';

import React, { useEffect, useId, useRef } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  /** Called when the dialog closes (Esc / back gesture / programmatic close). */
  onClose: () => void;
  title: string;
  tone?: 'danger' | 'warning' | 'info';
  icon?: React.ReactNode;
  children: React.ReactNode;
  footer: React.ReactNode;
  maxWidthClass?: string;
}

const TONE_ICON_CLASS: Record<NonNullable<ConfirmDialogProps['tone']>, string> = {
  danger: 'border border-rose-200/80 bg-rose-50 text-rose-600',
  warning: 'border border-amber-200/80 bg-amber-50 text-amber-600',
  info: 'border border-sky-200/80 bg-sky-50 text-sky-600',
};

/**
 * Native <dialog> opened with showModal(): the browser provides top layer
 * (renders above existing overlays such as the 日程調整 modal), inert page,
 * focus containment, Esc dismissal and focus return to the invoker.
 */
export function ConfirmDialog({
  open,
  onClose,
  title,
  tone = 'warning',
  icon,
  children,
  footer,
  maxWidthClass = 'w-[min(92vw,34rem)]',
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      className={`app-dialog ${maxWidthClass} rounded-2xl border border-slate-200/90 bg-white p-0 text-slate-800 shadow-xl ring-1 ring-slate-900/5`}
    >
      {open && (
        <div className="p-6">
          <div className="flex items-start gap-3">
            {icon && (
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${TONE_ICON_CLASS[tone]}`}
                aria-hidden="true"
              >
                {icon}
              </div>
            )}
            <h2 id={titleId} className="pt-2 text-base font-extrabold text-slate-900">
              {title}
            </h2>
          </div>
          <div className="mt-4">{children}</div>
          <div className="mt-6 flex flex-wrap justify-end gap-2">{footer}</div>
        </div>
      )}
    </dialog>
  );
}
