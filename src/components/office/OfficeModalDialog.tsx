'use client';

import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

interface OfficeModalDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  mobileSheet?: boolean;
  lightDismiss?: boolean;
  children: React.ReactNode;
}

/**
 * Accessible native `<dialog>` wrapper aligned with modern-web-guidance:
 * - Opened via `showModal()` (top-layer, inert background, focus containment, Esc/back gesture)
 * - No redundant `role="dialog"` or `aria-modal`
 * - Uses `closedby="any"` when `lightDismiss` is true, with pointer-bounds fallback for Safari
 * - Relies on `dialog.app-dialog:modal` & `dialog.app-dialog::backdrop` CSS `overscroll-behavior: contain`
 */
export function OfficeModalDialog({
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'w-[min(94vw,42rem)]',
  mobileSheet = false,
  lightDismiss = true,
  children,
}: OfficeModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.returnValue = '';
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Safari fallback for `closedby="any"` light-dismiss using pointerdown + pointerup bounds check
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open || !lightDismiss) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = e.target === dialog && isOutside(e);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && e.target === dialog && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
    };
  }, [open, lightDismiss]);

  const handleNativeClose = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = '';
    }
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={handleNativeClose}
      {...(
        {
          closedby: lightDismiss ? 'any' : 'closerequest',
        } as Record<string, unknown>
      )}
      className={`app-dialog ${
        mobileSheet ? 'mobile-bottom-sheet rounded-t-2xl' : `${maxWidthClass} rounded-2xl`
      } border border-slate-200/90 bg-white p-0 text-slate-700 shadow-xl ring-1 ring-slate-900/5`}
    >
      {open && (
        <div className="flex max-h-[88dvh] flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-slate-200/70 bg-[#F9FBFE] px-5 py-4">
            <div>
              <h1 id={titleId} className="text-lg font-bold text-slate-700">
                {title}
              </h1>
              {subtitle && (
                <p className="mt-0.5 text-sm font-medium text-slate-500">
                  {subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="閉じる"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-5">{children}</div>
        </div>
      )}
    </dialog>
  );
}
