'use client';

import React, {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Building2, Check, ChevronDown, Search, X } from 'lucide-react';

export interface SearchableGenbaOption {
  id: string;
  genbaCode?: string;
  name: string;
  address?: string;
  tel?: string;
  shiftCount?: number;
}

interface SearchableGenbaSelectProps {
  genbas: SearchableGenbaOption[];
  value: string;
  onChange: (genbaId: string) => void;
  allLabel?: string;
  placeholder?: string;
  className?: string;
}

export function SearchableGenbaSelect({
  genbas,
  value,
  onChange,
  allLabel = 'すべての現場を表示',
  placeholder = '現場名・住所で検索...',
  className = '',
}: SearchableGenbaSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [panelStyle, setPanelStyle] = useState<React.CSSProperties>({});

  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const selectedGenba = useMemo(
    () => genbas.find((g) => g.id === value) ?? null,
    [genbas, value]
  );

  const filteredGenbas = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return genbas;
    return genbas.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        (g.genbaCode && g.genbaCode.toLowerCase().includes(q)) ||
        (g.address && g.address.toLowerCase().includes(q)) ||
        (g.tel && g.tel.toLowerCase().includes(q))
    );
  }, [genbas, query]);

  // Index 0 = ALL option (shown when query is empty), followed by filteredGenbas
  const showAllOption = query.trim().length === 0;
  const totalSelectable = (showAllOption ? 1 : 0) + filteredGenbas.length;

  const computePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger || typeof window === 'undefined') return;
    const rect = trigger.getBoundingClientRect();
    const panelWidth = Math.min(
      Math.max(rect.width, 340),
      Math.min(440, window.innerWidth - 16)
    );
    const left = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - panelWidth - 8)
    );
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const flipAbove = spaceBelow < 280 && spaceAbove > spaceBelow;

    if (flipAbove) {
      setPanelStyle({
        position: 'fixed',
        left,
        bottom: window.innerHeight - rect.top + 6,
        width: panelWidth,
        maxHeight: Math.min(360, spaceAbove),
        zIndex: 70,
      });
    } else {
      setPanelStyle({
        position: 'fixed',
        left,
        top: rect.bottom + 6,
        width: panelWidth,
        maxHeight: Math.min(360, Math.max(200, spaceBelow)),
        zIndex: 70,
      });
    }
  }, []);

  const openDropdown = () => {
    setQuery('');
    setActiveIndex(0);
    computePosition();
    setOpen(true);
  };

  const closeDropdown = useCallback((returnFocus = false) => {
    setOpen(false);
    setQuery('');
    if (returnFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (triggerRef.current?.contains(target) ||
          panelRef.current?.contains(target))
      ) {
        return;
      }
      closeDropdown(false);
    };

    const handleScrollOrResize = (e: Event) => {
      if (
        e.type === 'scroll' &&
        e.target instanceof Node &&
        panelRef.current?.contains(e.target)
      ) {
        return;
      }
      computePosition();
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open, closeDropdown, computePosition]);

  const selectByIndex = (idx: number) => {
    if (showAllOption) {
      if (idx === 0) {
        onChange('ALL');
        closeDropdown(true);
        return;
      }
      const item = filteredGenbas[idx - 1];
      if (item) {
        onChange(item.id);
        closeDropdown(true);
      }
    } else {
      const item = filteredGenbas[idx];
      if (item) {
        onChange(item.id);
        closeDropdown(true);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Respect Japanese IME composition so pressing Enter during Kanji conversion does not prematurely select
    if (e.nativeEvent.isComposing) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      closeDropdown(true);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (totalSelectable > 0) {
        const next = (activeIndex + 1) % totalSelectable;
        setActiveIndex(next);
        listRef.current
          ?.querySelector<HTMLElement>(`[data-idx="${next}"]`)
          ?.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (totalSelectable > 0) {
        const prev = (activeIndex - 1 + totalSelectable) % totalSelectable;
        setActiveIndex(prev);
        listRef.current
          ?.querySelector<HTMLElement>(`[data-idx="${prev}"]`)
          ?.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (totalSelectable > 0) {
        selectByIndex(activeIndex);
      }
    }
  };

  const displayLabel = selectedGenba ? selectedGenba.name : allLabel;

  return (
    <div className={`relative inline-flex items-center gap-1 ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => (open ? closeDropdown(false) : openDropdown())}
        title={displayLabel}
        className="inline-flex min-w-[260px] max-w-[380px] items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-left text-sm font-semibold text-indigo-700 shadow-2xs hover:border-indigo-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60 transition-colors"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Building2
            className="h-4 w-4 shrink-0 text-indigo-400"
            aria-hidden="true"
          />
          <span className="truncate">{displayLabel}</span>
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {value !== 'ALL' && (
        <button
          type="button"
          onClick={() => onChange('ALL')}
          aria-label="現場の絞り込みを解除"
          title="すべての現場へ戻す"
          className="rounded-lg border border-slate-200/80 bg-[#F8FAFC] p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60 transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      )}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panelRef}
            id={panelId}
            style={panelStyle}
            onKeyDown={handleKeyDown}
            className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_12px_32px_-8px_rgba(15,23,42,0.1)] ring-1 ring-slate-900/5"
          >
            <search className="border-b border-slate-200/65 bg-[#F9FBFE] p-2.5">
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                  placeholder={placeholder}
                  aria-label={placeholder}
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="w-full rounded-xl border border-slate-200/90 bg-white py-2 pl-9 pr-14 text-sm font-medium text-slate-700 focus:border-indigo-400 focus:outline-none"
                />
                <span className="pointer-events-none absolute right-2.5 rounded bg-slate-100/80 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500 tabular-nums">
                  {filteredGenbas.length}件
                </span>
              </div>
            </search>

            <div
              ref={listRef}
              className="flex-1 overflow-y-auto p-1.5"
            >
              {showAllOption && (
                <button
                  type="button"
                  data-idx={0}
                  onMouseEnter={() => setActiveIndex(0)}
                  onClick={() => selectByIndex(0)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm font-bold transition-colors ${
                    activeIndex === 0
                      ? 'bg-indigo-50 text-indigo-900'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>{allLabel}</span>
                  <span className="flex items-center gap-1.5">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-600 tabular-nums">
                      全{genbas.length}現場
                    </span>
                    {value === 'ALL' && (
                      <Check
                        className="h-4 w-4 text-indigo-600"
                        aria-hidden="true"
                      />
                    )}
                  </span>
                </button>
              )}

              {filteredGenbas.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs font-medium text-slate-400">
                  該当する現場が見つかりません。
                </div>
              ) : (
                filteredGenbas.map((g, i) => {
                  const itemIdx = (showAllOption ? 1 : 0) + i;
                  const isSelected = value === g.id;
                  const isActive = activeIndex === itemIdx;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      data-idx={itemIdx}
                      onMouseEnter={() => setActiveIndex(itemIdx)}
                      onClick={() => selectByIndex(itemIdx)}
                      className={`flex w-full items-start justify-between gap-2 rounded-xl px-3 py-2 text-left transition-colors ${
                        isActive
                          ? 'bg-indigo-50 text-indigo-950'
                          : isSelected
                            ? 'bg-indigo-50/50 text-indigo-900'
                            : 'text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 break-words text-sm font-bold leading-snug">
                          {g.genbaCode && (
                            <span className="shrink-0 rounded border border-slate-200/80 bg-[#F8FAFC] px-1.5 py-0.2 font-mono text-[11px] font-semibold text-slate-500 tabular-nums">
                              {g.genbaCode}
                            </span>
                          )}
                          <span>{g.name}</span>
                        </div>
                        {g.address && (
                          <div className="mt-0.5 truncate text-xs text-slate-500">
                            📍 {g.address}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                        {typeof g.shiftCount === 'number' && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-600 tabular-nums">
                            {g.shiftCount}枠
                          </span>
                        )}
                        {isSelected && (
                          <Check
                            className="h-4 w-4 text-indigo-600"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
