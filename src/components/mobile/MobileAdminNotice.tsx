'use client';

import React from 'react';
import { Monitor } from 'lucide-react';
import { useIsMobileLayout } from '@/hooks/useIsMobileLayout';

export function MobileAdminNotice() {
  const isMobile = useIsMobileLayout();
  if (!isMobile) return null;

  return (
    <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-indigo-200/75 bg-indigo-50/60 px-3.5 py-2.5 text-xs font-semibold leading-relaxed text-indigo-800">
      <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
      <span>
        管理・設定画面はPCでのご利用を推奨します（スマホでは表を横にスクロールして確認できます）。
      </span>
    </div>
  );
}
