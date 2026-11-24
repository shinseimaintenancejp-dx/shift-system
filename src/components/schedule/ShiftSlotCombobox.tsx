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
import { Check, ChevronDown, Search } from 'lucide-react';
import { ShiftRecord } from '@/types/schedule';

export type ShiftWithGenba = ShiftRecord & { genbaName: string };

interface ShiftSlotComboboxProps {
  selectedShiftId: string;
  selectedShiftLabel?: string;
  selectedGenbaName?: string;
  availableShifts: ShiftWithGenba[];
  showShiftHours?: boolean;
  onSelectShift: (genbaShiftId: string) => void;
}

/**
 * Searchable shift & Genba selector inside each cell of the 7-day Schedule Grid.
 * Scales cleanly to hundreds of Genbas:
 *  - Zero popover DOM mounted until the user opens this cell
 *  - Instant filtering by full Genba name (even long names), shift display name, hours, or time
 *  - Grouped by Genba with viewport-aware top/bottom flipping
 */
export function ShiftSlotCombobox({
  selectedShiftId,
  selectedShiftLabel,
  selectedGenbaName,
  availableShifts,
  showShiftHours = true,
  onSelectShift,
}: ShiftSlotComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [panelStyle, setPanelStyle] = useState<React.CSSProperties>({});

  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const filteredShifts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return availableShifts;
    return availableShifts.filter((sh) => {
      const hoursStr =
        showShiftHours && sh.paidHours !== null ? `${sh.paidHours}h` : '';
      const timeStr =
        showShiftHours && sh.startTime && sh.endTime
          ? `${sh.startTime}〜${sh.endTime}`
          : '';
      return (
        sh.genbaName.toLowerCase().includes(q) ||
        sh.codeName.toLowerCase().includes(q) ||
        (Boolean(hoursStr) && hoursStr.includes(q)) ||
        (showShiftHours &&
          sh.paidHours !== null &&
          String(sh.paidHours) === q) ||
        (Boolean(timeStr) && timeStr.includes(q))
      );
    });
  }, [availableShifts, query, showShiftHours]);

  // Group filtered shifts by Genba while keeping flat index for keyboard navigation
  const groupedShifts = useMemo(() => {
    const map = new Map<
      string,
      {
        genbaId: string;
        genbaName: string;
        items: { shift: ShiftWithGenba; flatIndex: number }[];
      }
    >();
    let idx = 0;
    for (const sh of filteredShifts) {
      let group = map.get(sh.genbaId);
      if (!group) {
        group = { genbaId: sh.genbaId, genbaName: sh.genbaName, items: [] };
        map.set(sh.genbaId, group);
      }
      group.items.push({ shift: sh, flatIndex: idx });
      idx += 1;
    }
    return Array.from(map.values());
  }, [filteredShifts]);

  const computePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger || typeof window === 'undefined') return;
    const rect = trigger.getBoundingClientRect();
    const panelWidth = Math.min(330, window.innerWidth - 16);
    const left = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - panelWidth - 8)
    );
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const flipAbove = spaceBelow < 270 && spaceAbove > spaceBelow;

    if (flipAbove) {
      setPanelStyle({
        position: 'fixed',
        left,
        bottom: window.innerHeight - rect.top + 4,
        width: panelWidth,
        maxHeight: Math.min(340, spaceAbove),
        zIndex: 70,
      });
    } else {
      setPanelStyle({
        position: 'fixed',
        left,
        top: rect.bottom + 4,
        width: panelWidth,
        maxHeight: Math.min(340, Math.max(190, spaceBelow)),
        zIndex: 70,
      });
    }
  }, []);

  const openDropdown = () => {
    setQuery('');
    const currentIdx = availableShifts.findIndex(
      (s) => s.id === selectedShiftId
    );
    setActiveIndex(currentIdx >= 0 ? currentIdx : 0);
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

  const commitSelection = (shiftId: string) => {
    closeDropdown(true);
    if (shiftId !== selectedShiftId) {
      onSelectShift(shiftId);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      closeDropdown(true);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredShifts.length > 0) {
        const next = (activeIndex + 1) % filteredShifts.length;
        setActiveIndex(next);
        listRef.current
          ?.querySelector<HTMLElement>(`[data-sidx="${next}"]`)
          ?.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredShifts.length > 0) {
        const prev =
          (activeIndex - 1 + filteredShifts.length) % filteredShifts.length;
        setActiveIndex(prev);
        listRef.current
          ?.querySelector<HTMLElement>(`[data-sidx="${prev}"]`)
          ?.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const picked = filteredShifts[activeIndex];
      if (picked) {
        commitSelection(picked.id);
      }
    }
  };

  const tooltipText = selectedShiftId
    ? selectedGenbaName && selectedGenbaName !== selectedShiftLabel
      ? `現場：${selectedGenbaName}\nシフト：${selectedShiftLabel}`
      : selectedShiftLabel
    : 'クリックして現場・シフトを検索して選択';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => (open ? closeDropdown(false) : openDropdown())}
        title={tooltipText}
        className={`flex min-w-0 flex-1 items-start justify-between gap-1 rounded-lg px-1.5 py-0.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60 ${
          selectedShiftId
            ? 'font-semibold text-slate-700'
            : 'font-normal text-slate-400/90 hover:text-indigo-600'
        }`}
      >
        <span
          className={
            selectedShiftId
              ? 'min-w-0 flex-1 whitespace-normal break-words [overflow-wrap:anywhere] leading-snug'
              : 'whitespace-nowrap'
          }
        >
          {selectedShiftLabel || '＋ シフト選択'}
        </span>
        <ChevronDown
          className={`mt-0.5 h-3.5 w-3.5 shrink-0 transition-transform ${
            open
              ? 'rotate-180 text-indigo-500'
              : selectedShiftId
                ? 'text-slate-400'
                : 'text-slate-300'
          }`}
          aria-hidden="true"
        />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panelRef}
            id={panelId}
            data-shift-combobox-open="true"
            style={panelStyle}
            onKeyDown={handleKeyDown}
            className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_12px_32px_-8px_rgba(15,23,42,0.1)] ring-1 ring-slate-900/5"
          >
            <search className="border-b border-slate-200/65 bg-[#F9FBFE] p-2">
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400"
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
                  placeholder={
                    showShiftHours
                      ? '現場名・シフト名・時間(7h)で検索...'
                      : '現場名・シフト名で検索...'
                  }
                  aria-label="現場名・シフト名・時間で検索"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="w-full rounded-xl border border-slate-200/90 bg-white py-1.5 pl-8 pr-12 text-xs font-medium text-slate-700 focus:border-indigo-400 focus:outline-none"
                />
                <span className="pointer-events-none absolute right-2 rounded bg-slate-100/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 tabular-nums">
                  {filteredShifts.length}件
                </span>
              </div>
            </search>

            <div
              ref={listRef}
              className="flex-1 overflow-y-auto p-1.5"
            >
              {groupedShifts.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs font-medium text-slate-400">
                  該当する現場・シフトが見つかりません。
                </div>
              ) : (
                groupedShifts.map((group) => (
                  <div key={group.genbaId} className="mb-1.5 last:mb-0">
                    <div
                      title={group.genbaName}
                      className="sticky top-0 z-10 whitespace-normal break-words [overflow-wrap:anywhere] rounded-md bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-bold leading-snug text-slate-500"
                    >
                      現場：{group.genbaName}
                    </div>
                    <div className="mt-0.5 space-y-0.5">
                      {group.items.map(({ shift: sh, flatIndex }) => {
                        const isSelected = sh.id === selectedShiftId;
                        const isActive = flatIndex === activeIndex;
                        return (
                          <button
                            key={sh.id}
                            type="button"
                            data-sidx={flatIndex}
                            onMouseEnter={() => setActiveIndex(flatIndex)}
                            onClick={() => commitSelection(sh.id)}
                            className={`flex w-full items-start justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors ${
                              isActive
                                ? 'bg-indigo-50/80 text-indigo-800'
                                : isSelected
                                  ? 'bg-indigo-50/40 text-indigo-700'
                                  : 'text-slate-700 hover:bg-[#F8FAFC]'
                            }`}
                          >
                            <span className="min-w-0 flex-1 whitespace-normal break-words [overflow-wrap:anywhere] font-semibold leading-snug">
                              {sh.codeName}
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
                              {showShiftHours && (
                                <span className="text-[11px] font-medium text-slate-400">
                                  {sh.startTime && sh.endTime
                                    ? `${sh.startTime}〜${sh.endTime}`
                                    : '時間自由'}
                                </span>
                              )}
                              {showShiftHours && sh.paidHours !== null && (
                                <span className="rounded border border-slate-200/80 bg-[#F8FAFC] px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
                                  {sh.paidHours}h
                                </span>
                              )}
                              {isSelected && (
                                <Check
                                  className="h-3.5 w-3.5 text-indigo-500"
                                  aria-hidden="true"
                                />
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
