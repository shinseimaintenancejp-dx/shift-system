'use client';

import React from 'react';
import { Building2, CalendarDays, Search, Users } from 'lucide-react';

export type MobileTabKey = 'me' | 'team' | 'staff' | 'genba';

export interface MobileTabDef {
  key: MobileTabKey;
  label: string;
  badgeCount?: number;
  badgeTone?: 'neutral' | 'danger';
  iconKind: 'me' | 'team' | 'search' | 'genba';
}

interface MobileBottomTabsProps {
  tabs: MobileTabDef[];
  activeTab: MobileTabKey;
  onSelectTab: (tab: MobileTabKey) => void;
}

export function MobileBottomTabs({
  tabs,
  activeTab,
  onSelectTab,
}: MobileBottomTabsProps) {
  const renderIcon = (kind: MobileTabDef['iconKind']) => {
    switch (kind) {
      case 'me':
        return <CalendarDays className="h-5 w-5" />;
      case 'team':
        return <Users className="h-5 w-5" />;
      case 'search':
        return <Search className="h-5 w-5" />;
      case 'genba':
        return <Building2 className="h-5 w-5" />;
    }
  };

  return (
    <nav
      aria-label="モバイル表示切替"
      className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/80 bg-white/95 px-2 pt-1.5 pb-[max(0.4rem,env(safe-area-inset-bottom))] backdrop-blur-md"
    >
      <div
        className="mx-auto grid max-w-lg gap-1"
        style={{
          gridTemplateColumns: `repeat(${Math.max(1, tabs.length)}, minmax(0, 1fr))`,
        }}
      >
        {tabs.map((t) => {
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => onSelectTab(t.key)}
              className={`relative flex min-h-[48px] flex-col items-center justify-center rounded-xl px-1 py-1 text-[11px] font-bold transition-colors ${
                active
                  ? 'bg-indigo-50/85 text-indigo-700'
                  : 'text-slate-500 hover:bg-[#F8FAFC] hover:text-slate-700'
              }`}
            >
              <div className="relative flex items-center justify-center">
                {renderIcon(t.iconKind)}
                {typeof t.badgeCount === 'number' && t.badgeCount > 0 && (
                  <span
                    className={`ml-1 rounded-full border px-1.5 py-0.2 text-[10px] font-bold leading-none tabular-nums ${
                      t.badgeTone === 'danger'
                        ? 'border-rose-200 bg-rose-50 text-rose-700'
                        : 'border-indigo-200 bg-white text-indigo-700'
                    }`}
                  >
                    {t.badgeCount}
                  </span>
                )}
              </div>
              <span className="mt-0.5 truncate max-w-full">{t.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
