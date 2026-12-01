'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  History,
  Loader2,
  Lock,
  MapPin,
  Plus,
  Settings2,
  Tag,
  Users,
} from 'lucide-react';
import { getOfficePaletteByKey } from '@/lib/office/constants';
import {
  addDaysYmd,
  buildDateRangeList,
  formatYearMonthJa,
  getLastDayOfYearMonth,
  getYearMonthFromYmd,
  shiftYearMonth,
} from '@/lib/office/date-utils';
import { OfficeEventItem, OfficeMember } from './types';

interface MobileAgendaTimelineProps {
  currentUserId: string;
  todayJst: string;
  canEditAll: boolean;
  canManagePortal: boolean;
  members: OfficeMember[];
  allCandidateUsers: OfficeMember[];
  refreshKey: number;
  onQuickAdd: (targetUserId: string, ymd: string) => void;
  onOpenNewDetailed: (ymd: string, targetUserId: string) => void;
  onSelectEvent: (ev: OfficeEventItem) => void;
  onOpenLabels: () => void;
  onOpenFacilities: () => void;
  onOpenLogs: () => void;
}

/**
 * Minimalist Smartphone Continuous-Scroll Schedule Stream (`スマホ用連続スクロール表示`):
 * - Starts cleanly at `todayJst` -> `+20 days` so today & upcoming schedules appear immediately.
 * - Scrolling down automatically loads +14 days via IntersectionObserver.
 * - Tapping "前の期間を表示" prepends -14 days without scroll jump.
 * - Simple 1-tap scope selector: `全員` / `自分` / individual staff dropdown, plus `予定ありのみ` filter.
 * - Large, high-legibility Japanese typography (15px-16px titles, 14px times, >=42px touch targets).
 */
export function MobileAgendaTimeline({
  currentUserId,
  todayJst,
  canEditAll,
  canManagePortal,
  members,
  allCandidateUsers,
  refreshKey,
  onQuickAdd,
  onOpenNewDetailed,
  onSelectEvent,
  onOpenLabels,
  onOpenFacilities,
  onOpenLogs,
}: MobileAgendaTimelineProps) {
  // Selected user ID on Mobile (defaults to logged-in user `currentUserId`)
  const [selectedUserId, setSelectedUserId] = useState<string>(
    () => currentUserId
  );
  const [onlyWithEvents, setOnlyWithEvents] = useState(false);
  const [adminMenuOpen, setAdminMenuOpen] = useState(false);

  // Continuous date range [rangeStart .. rangeEnd]
  const [rangeStart, setRangeStart] = useState<string>(() => todayJst);
  const [rangeEnd, setRangeEnd] = useState<string>(() =>
    addDaysYmd(todayJst, 20)
  );

  const [eventsMap, setEventsMap] = useState<Map<string, OfficeEventItem>>(
    () => new Map()
  );
  const [holidays, setHolidays] = useState<Record<string, string>>({});
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadingFuture, setLoadingFuture] = useState(false);
  const [loadingPast, setLoadingPast] = useState(false);

  const bottomSentinelRef = useRef<HTMLDivElement | null>(null);
  const loadingFutureRef = useRef(false);
  const rangeEndRef = useRef(rangeEnd);
  rangeEndRef.current = rangeEnd;

  const selectableUsers = useMemo(() => {
    const raw = allCandidateUsers.length > 0 ? allCandidateUsers : members;
    const filtered = raw.filter(
      (u) => u.showInOfficeSchedule || u.id === currentUserId
    );
    return [...filtered].sort((a, b) => {
      if (a.id === currentUserId) return -1;
      if (b.id === currentUserId) return 1;
      return a.loginId.localeCompare(b.loginId, 'en');
    });
  }, [allCandidateUsers, members, currentUserId]);

  useEffect(() => {
    if (
      selectableUsers.length > 0 &&
      !selectableUsers.some((u) => u.id === selectedUserId)
    ) {
      setSelectedUserId(currentUserId);
    }
  }, [selectableUsers, selectedUserId, currentUserId]);

  const fetchWindow = useCallback(
    async (
      sDate: string,
      eDate: string,
      mode: 'REPLACE' | 'MERGE'
    ): Promise<void> => {
      const res = await fetch(
        `/api/office-events?startDate=${encodeURIComponent(
          sDate
        )}&endDate=${encodeURIComponent(eDate)}`
      );
      if (!res.ok) return;
      const d = await res.json();
      const incoming = (d.events || []) as OfficeEventItem[];
      const incHolidays = (d.holidays || {}) as Record<string, string>;

      setEventsMap((prev) => {
        const next = mode === 'REPLACE' ? new Map<string, OfficeEventItem>() : new Map(prev);
        for (const ev of incoming) {
          next.set(ev.id, ev);
        }
        return next;
      });
      setHolidays((prev) =>
        mode === 'REPLACE' ? incHolidays : { ...prev, ...incHolidays }
      );
    },
    []
  );

  // Initial load & refresh after CRUD mutations
  useEffect(() => {
    let active = true;
    if (eventsMap.size === 0) setInitialLoading(true);
    fetchWindow(rangeStart, rangeEnd, 'REPLACE').finally(() => {
      if (active) setInitialLoading(false);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const handleLoadMoreFuture = useCallback(async () => {
    if (loadingFutureRef.current) return;
    loadingFutureRef.current = true;
    setLoadingFuture(true);
    try {
      const curEnd = rangeEndRef.current;
      const nextStart = addDaysYmd(curEnd, 1);
      const nextEnd = addDaysYmd(curEnd, 14);
      await fetchWindow(nextStart, nextEnd, 'MERGE');
      setRangeEnd(nextEnd);
    } finally {
      loadingFutureRef.current = false;
      setLoadingFuture(false);
    }
  }, [fetchWindow]);

  // IntersectionObserver for auto-loading future days on scroll down
  useEffect(() => {
    const sentinel = bottomSentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !initialLoading) {
          handleLoadMoreFuture();
        }
      },
      { rootMargin: '320px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [handleLoadMoreFuture, initialLoading]);

  const handleLoadEarlier = async () => {
    if (loadingPast) return;
    setLoadingPast(true);
    try {
      const prevEnd = addDaysYmd(rangeStart, -1);
      const prevStart = addDaysYmd(rangeStart, -14);
      await fetchWindow(prevStart, prevEnd, 'MERGE');
      setRangeStart(prevStart);
    } finally {
      setLoadingPast(false);
    }
  };

  const jumpToToday = async () => {
    const s = todayJst;
    const e = addDaysYmd(todayJst, 20);
    setInitialLoading(true);
    setRangeStart(s);
    setRangeEnd(e);
    await fetchWindow(s, e, 'REPLACE');
    setInitialLoading(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const jumpToYearMonth = async (ym: string) => {
    if (!/^\d{4}-\d{2}$/.test(ym)) return;
    const s = `${ym}-01`;
    const e = getLastDayOfYearMonth(ym);
    setInitialLoading(true);
    setRangeStart(s);
    setRangeEnd(e);
    await fetchWindow(s, e, 'REPLACE');
    setInitialLoading(false);
  };

  const activeYearMonth = useMemo(
    () => getYearMonthFromYmd(rangeStart),
    [rangeStart]
  );

  const daysList = useMemo(
    () => buildDateRangeList(rangeStart, rangeEnd),
    [rangeStart, rangeEnd]
  );

  // Filter & group events by day for the single selected user (`selectedUserId`)
  const eventsByDay = useMemo(() => {
    const map = new Map<string, OfficeEventItem[]>();
    const allEvents = Array.from(eventsMap.values());

    for (const ev of allEvents) {
      const matchesUser = ev.attendees.some(
        (a) => a.userId === selectedUserId
      );
      if (!matchesUser) continue;

      for (const day of daysList) {
        if (ev.date <= day.ymd && ev.endDate >= day.ymd) {
          const arr = map.get(day.ymd);
          if (arr) arr.push(ev);
          else map.set(day.ymd, [ev]);
        }
      }
    }

    for (const arr of map.values()) {
      arr.sort((a, b) => {
        const aSpan = a.endDate > a.date ? 0 : 1;
        const bSpan = b.endDate > b.date ? 0 : 1;
        if (aSpan !== bSpan) return aSpan - bSpan;
        if (!a.startTime && b.startTime) return -1;
        if (a.startTime && !b.startTime) return 1;
        if (a.startTime && b.startTime && a.startTime !== b.startTime) {
          return a.startTime.localeCompare(b.startTime);
        }
        return a.id.localeCompare(b.id);
      });
    }
    return map;
  }, [eventsMap, daysList, selectedUserId]);

  const displayedDays = useMemo(() => {
    if (!onlyWithEvents) return daysList;
    return daysList.filter(
      (d) => d.ymd === todayJst || (eventsByDay.get(d.ymd)?.length ?? 0) > 0
    );
  }, [daysList, onlyWithEvents, eventsByDay, todayJst]);

  const isViewingSelf = selectedUserId === currentUserId;
  const defaultAddUserId = selectedUserId;
  const canAddInCurrentScope = canEditAll || isViewingSelf;

  return (
    <div className="space-y-3 pb-20">
      {/* Minimalist Sticky Mobile Control Bar */}
      <div className="sticky top-14 z-30 -mx-3 border-b border-slate-200/80 bg-white/95 px-3 py-2.5 shadow-[0_2px_8px_-3px_rgba(15,23,42,0.05)] backdrop-blur-xs">
        {/* Row 1: `自分` Button + User Combobox + `今日` */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedUserId(currentUserId)}
              className={`min-h-[40px] shrink-0 rounded-xl border px-3.5 text-sm font-bold transition-colors ${
                isViewingSelf
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700 shadow-2xs'
                  : 'border-slate-200 bg-[#F9FBFE] text-slate-600'
              }`}
            >
              自分
            </button>

            <select
              aria-label="表示するスタッフを選択"
              value={selectedUserId}
              onChange={(e) => {
                if (e.target.value) setSelectedUserId(e.target.value);
              }}
              className="min-h-[40px] min-w-0 flex-1 truncate rounded-xl border border-slate-300 bg-white px-3 text-base font-bold text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              {selectableUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}（{u.loginId}）
                  {u.id === currentUserId ? ' — 自分' : ''}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={jumpToToday}
            className="min-h-[40px] shrink-0 rounded-xl border border-indigo-200 bg-indigo-50/90 px-3.5 text-sm font-bold text-indigo-700"
          >
            今日
          </button>
        </div>

        {/* Row 2: Month Jump + Only-Events Filter + Settings Menu */}
        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 tabular-nums">
            <button
              type="button"
              onClick={() => jumpToYearMonth(shiftYearMonth(activeYearMonth, -1))}
              aria-label="前月へ移動"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 active:bg-slate-100"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <label className="relative flex h-9 items-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700">
              <span>{formatYearMonthJa(activeYearMonth)}</span>
              <input
                type="month"
                aria-label="年月を選択して移動"
                value={activeYearMonth}
                onChange={(e) => {
                  if (e.target.value) jumpToYearMonth(e.target.value);
                }}
                className="absolute inset-0 opacity-0"
              />
            </label>
            <button
              type="button"
              onClick={() => jumpToYearMonth(shiftYearMonth(activeYearMonth, 1))}
              aria-label="翌月へ移動"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 active:bg-slate-100"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setOnlyWithEvents((p) => !p)}
              className={`h-9 rounded-xl border px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                onlyWithEvents
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-[#F9FBFE] text-slate-600'
              }`}
            >
              {onlyWithEvents ? '予定ありのみ表示中' : '予定ありのみ'}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setAdminMenuOpen((p) => !p)}
                aria-label="その他メニュー"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600"
              >
                <Settings2 className="h-4 w-4" />
              </button>
              {adminMenuOpen && (
                <div className="absolute right-0 top-10 z-40 w-44 overflow-hidden rounded-2xl border border-slate-200 bg-white py-1 shadow-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setAdminMenuOpen(false);
                      onOpenLogs();
                    }}
                    className="flex min-h-[42px] w-full items-center gap-2 px-3.5 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <History className="h-4 w-4 text-slate-400" />
                    <span>変更履歴</span>
                  </button>
                  {canManagePortal && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setAdminMenuOpen(false);
                          onOpenLabels();
                        }}
                        className="flex min-h-[42px] w-full items-center gap-2 px-3.5 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Tag className="h-4 w-4 text-indigo-500" />
                        <span>ラベル設定</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAdminMenuOpen(false);
                          onOpenFacilities();
                        }}
                        className="flex min-h-[42px] w-full items-center gap-2 px-3.5 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Building className="h-4 w-4 text-sky-600" />
                        <span>施設設定</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Load Earlier Button */}
      <button
        type="button"
        disabled={loadingPast}
        onClick={handleLoadEarlier}
        className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200/80 bg-[#F9FBFE] px-4 py-2 text-sm font-bold text-slate-600 active:bg-slate-100"
      >
        {loadingPast ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>読み込み中...</span>
          </>
        ) : (
          <>
            <ChevronUp className="h-4 w-4" />
            <span>前の2週間を表示</span>
          </>
        )}
      </button>

      {/* Continuous Scroll Day Stream */}
      {initialLoading ? (
        <div className="py-12 text-center text-base text-slate-400">
          予定を読み込み中...
        </div>
      ) : displayedDays.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-10 text-center">
          <p className="text-base font-bold text-slate-600">
            この期間に登録されている予定はありません。
          </p>
          <p className="mt-1 text-sm text-slate-400">
            下にスクロールすると次の期間を自動で読み込みます。
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {displayedDays.map((day, idx) => {
            const prevDay = idx > 0 ? displayedDays[idx - 1] : null;
            const showMonthDivider =
              !prevDay || prevDay.yearMonth !== day.yearMonth;

            const isHoliday = Boolean(holidays[day.ymd]);
            const isSunOrHol = day.dowIndex === 0 || isHoliday;
            const isSat = !isSunOrHol && day.dowIndex === 6;
            const isToday = day.ymd === todayJst;
            const dayEvents = eventsByDay.get(day.ymd) || [];
            const isEmptyDay = dayEvents.length === 0;

            const headerTone = isSunOrHol
              ? 'bg-[#FFF6F7] text-rose-700 border-rose-200/70'
              : isSat
                ? 'bg-[#F4FAFF] text-sky-700 border-sky-200/70'
                : isToday
                  ? 'bg-[#F3F6FF] text-indigo-800 border-indigo-200'
                  : 'bg-[#F9FBFE] text-slate-700 border-slate-200/70';

            return (
              <React.Fragment key={day.ymd}>
                {showMonthDivider && (
                  <div className="pt-2 pb-0.5 text-base font-bold text-slate-700 tabular-nums">
                    {formatYearMonthJa(day.yearMonth)}
                  </div>
                )}

                {isEmptyDay ? (
                  /* Ultra-compact 1-line row for days with 0 events */
                  <div
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2 ${
                      isToday
                        ? 'border-indigo-300 bg-[#F8FAFF]'
                        : 'border-slate-200/70 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2 tabular-nums">
                      <span
                        className={`text-[15px] font-bold ${
                          isSunOrHol
                            ? 'text-rose-700'
                            : isSat
                              ? 'text-sky-700'
                              : 'text-slate-700'
                        }`}
                      >
                        {day.monthDay}（{day.weekdayJa}）
                      </span>
                      {isHoliday && (
                        <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-xs font-bold text-rose-600">
                          祝
                        </span>
                      )}
                      {isToday && (
                        <span className="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-700">
                          今日
                        </span>
                      )}
                      <span className="text-sm text-slate-400">予定なし</span>
                    </div>

                    {canAddInCurrentScope && (
                      <button
                        type="button"
                        onClick={() => onQuickAdd(defaultAddUserId, day.ymd)}
                        aria-label={`${day.monthDay}に予定を追加`}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200/90 bg-[#F9FBFE] px-2.5 py-1 text-xs font-bold text-slate-600 active:bg-indigo-50 active:text-indigo-700"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>追加</span>
                      </button>
                    )}
                  </div>
                ) : (
                  /* Expanded Day Card with Large Readable Event Items */
                  <div
                    className={`overflow-hidden rounded-2xl border bg-white shadow-[0_1px_2px_rgba(15,23,42,0.02)] ${
                      isToday ? 'border-indigo-300 ring-1 ring-indigo-200/60' : 'border-slate-200/85'
                    }`}
                  >
                    <div
                      className={`flex items-center justify-between border-b px-3.5 py-2 ${headerTone}`}
                    >
                      <div className="flex items-center gap-2 tabular-nums">
                        <span className="text-base font-bold">
                          {day.monthNum}月{day.dayNum}日（{day.weekdayJa}）
                        </span>
                        {isHoliday && (
                          <span className="rounded border border-rose-200/90 bg-white px-1.5 py-0.5 text-xs font-bold text-rose-600">
                            祝
                          </span>
                        )}
                        {isToday && (
                          <span className="rounded border border-indigo-200 bg-white px-2 py-0.5 text-xs font-bold text-indigo-700">
                            今日
                          </span>
                        )}
                      </div>

                      {canAddInCurrentScope && (
                        <button
                          type="button"
                          onClick={() => onQuickAdd(defaultAddUserId, day.ymd)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-xs font-bold text-indigo-700"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>追加</span>
                        </button>
                      )}
                    </div>

                    <div className="divide-y divide-slate-100 p-2.5 space-y-2">
                      {dayEvents.map((ev) => {
                        if (ev.isRedacted) {
                          return (
                            <div
                              key={ev.id}
                              className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-500"
                            >
                              <div className="flex flex-wrap items-center gap-2 font-semibold tabular-nums">
                                <Lock className="h-3.5 w-3.5 text-slate-400" />
                                <span className="truncate text-xs text-slate-400">
                                  {ev.startTime && (
                                    <span>
                                      {ev.startTime}
                                      {ev.endTime ? `〜${ev.endTime}` : '〜'} •{' '}
                                    </span>
                                  )}
                                  <span>予定あり（非公開）</span>
                                </span>
                              </div>
                            </div>
                          );
                        }

                        const pal = getOfficePaletteByKey(ev.labelColorKey);
                        const isSpan = ev.endDate > ev.date;
                        const involvesMe = ev.attendees.some(
                          (a) => a.userId === currentUserId
                        );

                        return (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => onSelectEvent(ev)}
                            className={`block w-full rounded-xl border border-slate-200/85 border-l-4 ${pal.cardBorderClass} ${
                              isSpan ? pal.cardBgClass : 'bg-white'
                            } px-3.5 py-2.5 text-left active:bg-[#F7FAFF]`}
                          >
                            {/* Top Row: Time + Attendees */}
                            <div className="flex flex-wrap items-center justify-between gap-1.5 tabular-nums">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {isSpan && (
                                  <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs font-bold text-slate-600">
                                    {ev.date.slice(5).replace('-', '/')}〜
                                    {ev.endDate.slice(5).replace('-', '/')}
                                  </span>
                                )}
                                <span className="text-sm font-bold text-slate-700">
                                  {ev.startTime
                                    ? `${ev.startTime}${
                                        ev.endTime ? `〜${ev.endTime}` : '〜'
                                      }`
                                    : '終日'}
                                </span>
                                {!ev.isPublic && (
                                  <Lock className="h-3.5 w-3.5 text-slate-400" />
                                )}
                              </div>

                              {/* Co-attendees badge only when shared with multiple people */}
                              {ev.attendees.length > 1 && (
                                <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-[#F9FBFE] px-2 py-0.5 text-xs font-bold text-slate-600 tabular-nums">
                                  <Users className="h-3 w-3 text-slate-400" />
                                  <span>{ev.attendees.length}名参加</span>
                                </span>
                              )}
                            </div>

                            {/* Middle Row: Label Badge + Large Title */}
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 leading-snug">
                              {ev.labelName && (
                                <span
                                  className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-xs font-bold ${pal.badgeClass}`}
                                >
                                  {ev.labelName}
                                </span>
                              )}
                              <span
                                className={`text-base font-bold break-words ${
                                  involvesMe ? 'text-slate-800' : 'text-slate-700'
                                }`}
                              >
                                {ev.title || (!ev.labelName ? '（予定）' : '')}
                              </span>
                            </div>

                            {/* Optional Location / Facility */}
                            {(ev.companyInfo || ev.facilities.length > 0) && (
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                                {ev.companyInfo && (
                                  <span className="inline-flex max-w-full items-center gap-1 truncate rounded-md bg-slate-100/90 px-2 py-0.5">
                                    <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                                    <span className="truncate">
                                      {ev.companyInfo}
                                    </span>
                                  </span>
                                )}
                                {ev.facilities.map((f) => (
                                  <span
                                    key={f.facilityId}
                                    className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 font-semibold text-sky-700"
                                  >
                                    <Building className="h-3 w-3 shrink-0 text-sky-500" />
                                    <span>{f.name}</span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      )}

      {/* Auto-Load Future Days Sentinel */}
      <div
        ref={bottomSentinelRef}
        className="flex items-center justify-center py-4 text-sm font-semibold text-slate-400"
      >
        {loadingFuture ? (
          <span className="inline-flex items-center gap-1.5">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
            <span>次の期間を読み込み中...</span>
          </span>
        ) : (
          <span>下にスクロールしてさらに表示</span>
        )}
      </div>

      {/* Floating Bottom-Right Add Button (FAB) */}
      {canAddInCurrentScope && (
        <button
          type="button"
          onClick={() => onOpenNewDetailed(todayJst, defaultAddUserId)}
          className="fixed bottom-5 right-4 z-30 inline-flex min-h-[50px] items-center gap-2 rounded-full border border-indigo-300 bg-indigo-50/95 px-5 py-3 text-base font-bold text-indigo-700 shadow-[0_8px_24px_-4px_rgba(79,70,229,0.22)] backdrop-blur-xs active:scale-95 transition-transform"
        >
          <Plus className="h-5 w-5" />
          <span>予定を登録</span>
        </button>
      )}
    </div>
  );
}
