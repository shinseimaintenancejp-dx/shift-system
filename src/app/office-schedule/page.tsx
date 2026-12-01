'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Building,
  Calendar,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  History,
  Lock,
  MapPin,
  Megaphone,
  Plus,
  Search,
  Tag,
  UserCheck,
  Users,
} from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import { ToastSnackbar } from '@/components/ToastSnackbar';
import { useIsMobileLayout } from '@/hooks/useIsMobileLayout';
import type { SessionUser } from '@/lib/jwt';
import {
  canAccessPortal,
  canEditAllPortal,
  canLookupGenbaInPortal,
  canManagePortal,
} from '@/lib/permissions/engine';
import { getOfficePaletteByKey } from '@/lib/office/constants';
import {
  addDaysYmd,
  buildMonthCalendarGrid,
  buildSevenDays,
  formatShortDateJa,
  formatYearMonthJa,
  getMondayOfYmd,
  getTodayJstYmd,
  getYearMonthFromYmd,
  shiftYearMonth,
} from '@/lib/office/date-utils';
import {
  BulletinBoardSection,
  SlimPinnedNoticeBar,
} from '@/components/office/BulletinBoardSection';
import {
  createInitialEventDraft,
  DetailedEventModal,
  EventDetailModal,
  eventItemToDraft,
  QuickEventModal,
} from '@/components/office/EventRegistrationModals';
import {
  ChangeLogModal,
  FacilityManagerModal,
  LabelManagerModal,
} from '@/components/office/LabelAndFacilityModals';
import { MobileAgendaTimeline } from '@/components/office/MobileAgendaTimeline';
import {
  EventFormDraft,
  OfficeBulletinItem,
  OfficeEventItem,
  OfficeFacilityItem,
  OfficeLabelItem,
  OfficeMember,
} from '@/components/office/types';

const ROLE_BADGE_SHORT: Record<string, { text: string; cls: string }> = {
  SUPER_ADMIN: {
    text: '最高管理',
    cls: 'border-purple-200 bg-purple-50 text-purple-700',
  },
  SCHEDULER: {
    text: 'シフト管理',
    cls: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  },
  TANTOU: {
    text: '現場担当・事務',
    cls: 'border-sky-200 bg-sky-50 text-sky-700',
  },
  LEADER: {
    text: 'マネージャー',
    cls: 'border-teal-200 bg-teal-50 text-teal-700',
  },
  VIEWER: {
    text: 'スタッフ',
    cls: 'border-slate-200 bg-slate-100 text-slate-600',
  },
};

const MONTH_WEEKDAY_HEADERS = [
  { label: '月', isSat: false, isSun: false },
  { label: '火', isSat: false, isSun: false },
  { label: '水', isSat: false, isSun: false },
  { label: '木', isSat: false, isSun: false },
  { label: '金', isSat: false, isSun: false },
  { label: '土', isSat: true, isSun: false },
  { label: '日', isSat: false, isSun: true },
] as const;

export default function OfficeSchedulePage() {
  const isMobile = useIsMobileLayout();
  const [todayJst, setTodayJst] = useState<string>(() => getTodayJstYmd());

  useEffect(() => {
    const syncToday = () => {
      const latest = getTodayJstYmd();
      setTodayJst((prev) => (prev === latest ? prev : latest));
    };
    window.addEventListener('focus', syncToday);
    const timer = window.setInterval(syncToday, 60_000);
    return () => {
      window.removeEventListener('focus', syncToday);
      window.clearInterval(timer);
    };
  }, []);

  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [mobileRefreshKey, setMobileRefreshKey] = useState(0);

  // Top-level Portal Tab: 'SCHEDULE' (default) | 'BULLETIN'
  const [portalTab, setPortalTab] = useState<'SCHEDULE' | 'BULLETIN'>('SCHEDULE');
  const [selectedBulletinId, setSelectedBulletinId] = useState<string | null>(
    null
  );
  const scheduleTabBtnRef = useRef<HTMLButtonElement | null>(null);
  const bulletinTabBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('tab') === 'bulletin') {
      setPortalTab('BULLETIN');
    }
  }, []);

  // PC View Mode: 'WEEK' (Group Week Matrix) or 'MONTH' (Single-User Full Month Calendar)
  const [viewMode, setViewMode] = useState<'WEEK' | 'MONTH'>('WEEK');

  // PC Week view state
  const [startDate, setStartDate] = useState<string>(() =>
    getMondayOfYmd(getTodayJstYmd())
  );

  // PC Month view state (for viewing 1 entire month of any user)
  const [selectedYearMonth, setSelectedYearMonth] = useState<string>(() =>
    getYearMonthFromYmd(getTodayJstYmd())
  );
  const [monthTargetUserId, setMonthTargetUserId] = useState<string>('');

  const [members, setMembers] = useState<OfficeMember[]>([]);
  const [allCandidateUsers, setAllCandidateUsers] = useState<OfficeMember[]>(
    []
  );
  const [labels, setLabels] = useState<OfficeLabelItem[]>([]);
  const [facilities, setFacilities] = useState<OfficeFacilityItem[]>([]);
  const [events, setEvents] = useState<OfficeEventItem[]>([]);
  const [holidays, setHolidays] = useState<Record<string, string>>({});
  const [bulletins, setBulletins] = useState<OfficeBulletinItem[]>([]);

  // Filters (PC Week mode)
  const [memberSearch, setMemberSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('ALL');

  // Modals
  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [detailedModalOpen, setDetailedModalOpen] = useState(false);
  const [activeDraft, setActiveDraft] = useState<EventFormDraft>(() =>
    createInitialEventDraft({
      date: getTodayJstYmd(),
      attendeeUserIds: [],
    })
  );
  const [selectedEventDetail, setSelectedEventDetail] =
    useState<OfficeEventItem | null>(null);
  const [labelModalOpen, setLabelModalOpen] = useState(false);
  const [facilityModalOpen, setFacilityModalOpen] = useState(false);
  const [logModalOpen, setLogModalOpen] = useState(false);

  // Toast
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 9500);
  }, []);

  const sevenDays = useMemo(() => buildSevenDays(startDate), [startDate]);
  const weekEndDate = sevenDays[6].ymd;

  const monthGrid = useMemo(
    () => buildMonthCalendarGrid(selectedYearMonth),
    [selectedYearMonth]
  );

  const queryStartDate =
    viewMode === 'MONTH' ? monthGrid.gridStartYmd : startDate;
  const queryEndDate =
    viewMode === 'MONTH' ? monthGrid.gridEndYmd : weekEndDate;

  const loadAll = useCallback(
    async (opts: { withAuthCheck?: boolean; withBulletins?: boolean } = {}) => {
      const { withAuthCheck = false, withBulletins = false } = opts;
      if (withAuthCheck) setLoading(true);
      try {
        let resolvedUser = currentUser;
        if (withAuthCheck) {
          const meRes = await fetch('/api/auth/me');
          const meData = await meRes.json();
          if (!meRes.ok || !meData.user) {
            window.location.replace('/login');
            return;
          }
          const u = meData.user as SessionUser;
          if (!canAccessPortal(u)) {
            window.location.replace('/');
            return;
          }
          setCurrentUser(u);
          resolvedUser = u;
        }

        const evRes = await fetch(
          `/api/office-events?startDate=${encodeURIComponent(
            queryStartDate
          )}&endDate=${encodeURIComponent(queryEndDate)}${
            withBulletins ? '&includeBulletins=true' : ''
          }`
        );
        if (evRes.status === 401) {
          window.location.replace('/login');
          return;
        }
        if (evRes.status === 403) {
          window.location.replace('/');
          return;
        }
        if (evRes.ok) {
          const d = await evRes.json();
          const fetchedMembers = (d.members || []) as OfficeMember[];
          const fetchedCandidates = (d.allCandidateUsers ||
            []) as OfficeMember[];
          setMembers(fetchedMembers);
          setAllCandidateUsers(fetchedCandidates);
          setLabels(d.labels || []);
          setFacilities(d.facilities || []);
          setEvents(d.events || []);
          setHolidays(d.holidays || {});
          if (Array.isArray(d.bulletins)) {
            setBulletins(d.bulletins);
          }

          setMonthTargetUserId((prev) => {
            if (prev && fetchedCandidates.some((u) => u.id === prev)) {
              return prev;
            }
            if (
              resolvedUser &&
              fetchedMembers.some((m) => m.id === resolvedUser.id)
            ) {
              return resolvedUser.id;
            }
            if (fetchedMembers[0]) return fetchedMembers[0].id;
            if (resolvedUser) return resolvedUser.id;
            return fetchedCandidates[0]?.id || '';
          });
        }
      } finally {
        if (withAuthCheck) setLoading(false);
      }
    },
    [queryStartDate, queryEndDate, currentUser]
  );

  useEffect(() => {
    const isInitial = currentUser === null;
    loadAll({ withAuthCheck: isInitial, withBulletins: isInitial });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryStartDate, queryEndDate]);

  const notifyScheduleChanged = useCallback(() => {
    loadAll();
    setMobileRefreshKey((k) => k + 1);
  }, [loadAll]);

  const unreadBulletinCount = useMemo(
    () => bulletins.filter((b) => b.isUnread).length,
    [bulletins]
  );

  const handleMarkBulletinRead = useCallback((id: string) => {
    setBulletins((prev) =>
      prev.map((b) => (b.id === id && b.isUnread ? { ...b, isUnread: false } : b))
    );
    fetch('/api/office-bulletins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'mark_read', id }),
    }).catch(() => {});
  }, []);

  const handleMarkAllBulletinsRead = useCallback(() => {
    setBulletins((prev) =>
      prev.map((b) => (b.isUnread ? { ...b, isUnread: false } : b))
    );
    showToast('すべての掲示を既読にしました。');
    fetch('/api/office-bulletins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'mark_all_read' }),
    }).catch(() => {});
  }, [showToast]);

  const switchPortalTab = useCallback(
    (nextTab: 'SCHEDULE' | 'BULLETIN', focusBtn = false) => {
      setPortalTab(nextTab);
      if (nextTab === 'BULLETIN') {
        loadAll({ withBulletins: true });
      }
      if (focusBtn) {
        requestAnimationFrame(() => {
          if (nextTab === 'SCHEDULE') {
            scheduleTabBtnRef.current?.focus();
          } else {
            bulletinTabBtnRef.current?.focus();
          }
        });
      }
    },
    [loadAll]
  );

  const handleOpenBulletinFromSlimBar = useCallback(
    (bulletinId: string) => {
      setSelectedBulletinId(bulletinId);
      handleMarkBulletinRead(bulletinId);
      setPortalTab('BULLETIN');
    },
    [handleMarkBulletinRead]
  );

  const handleTabListKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = portalTab === 'SCHEDULE' ? 'BULLETIN' : 'SCHEDULE';
      switchPortalTab(next, true);
    } else if (e.key === 'Home') {
      e.preventDefault();
      switchPortalTab('SCHEDULE', true);
    } else if (e.key === 'End') {
      e.preventDefault();
      switchPortalTab('BULLETIN', true);
    }
  };

  const canEditAll = canEditAllPortal(currentUser);
  const canPortalAdmin = canManagePortal(currentUser);
  const canGenbaLookup = canLookupGenbaInPortal(currentUser);

  const monthSelectableUsers = useMemo(() => {
    return allCandidateUsers.length > 0 ? allCandidateUsers : members;
  }, [allCandidateUsers, members]);

  const selectedMonthUser = useMemo(() => {
    return (
      monthSelectableUsers.find((u) => u.id === monthTargetUserId) ||
      monthSelectableUsers[0] ||
      null
    );
  }, [monthSelectableUsers, monthTargetUserId]);

  const openUserMonthView = (userId: string, baseYmd?: string) => {
    setMonthTargetUserId(userId);
    const ym = getYearMonthFromYmd(baseYmd || startDate || todayJst);
    setSelectedYearMonth(ym);
    setViewMode('MONTH');
  };

  const filteredMembers = useMemo(() => {
    return members.filter((m) => {
      if (groupFilter === 'SELF_ONLY') {
        return m.id === currentUser?.id;
      }
      if (groupFilter !== 'ALL') {
        if (m.id !== currentUser?.id) {
          if (groupFilter === 'OFFICE_STAFF') {
            if (m.employeeCategory || m.isShiftManager) return false;
          } else if (groupFilter === 'PORTAL_MANAGE') {
            if (
              m.systemRole !== 'SUPER_ADMIN' &&
              m.systemRole !== 'ADMIN' &&
              m.officeScheduleLevel !== 'MANAGE'
            ) {
              return false;
            }
          } else if (groupFilter === 'SHIFT_MANAGER') {
            if (!m.isShiftManager) return false;
          } else if (groupFilter === 'EMPLOYEE') {
            if (!m.employeeCategory) return false;
          }
        }
      }
      if (memberSearch.trim()) {
        const q = memberSearch.trim().toLowerCase();
        return (
          m.name.toLowerCase().includes(q) ||
          m.loginId.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [members, groupFilter, memberSearch, currentUser?.id]);

  const visibleDayStrings = useMemo(() => {
    if (viewMode === 'MONTH') {
      return monthGrid.weeks.flat().map((c) => c.ymd);
    }
    return sevenDays.map((d) => d.ymd);
  }, [viewMode, monthGrid, sevenDays]);

  const eventsByUserDay = useMemo(() => {
    const map = new Map<string, OfficeEventItem[]>();
    for (const ev of events) {
      for (const att of ev.attendees) {
        for (const ymd of visibleDayStrings) {
          if (ev.date <= ymd && ev.endDate >= ymd) {
            const key = `${att.userId}__${ymd}`;
            const arr = map.get(key);
            if (arr) {
              arr.push(ev);
            } else {
              map.set(key, [ev]);
            }
          }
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
  }, [events, visibleDayStrings]);

  const openQuickAddForCell = (targetUserId: string, ymd: string) => {
    const draft = createInitialEventDraft({
      date: ymd,
      attendeeUserIds: [targetUserId],
    });
    setActiveDraft(draft);
    setQuickModalOpen(true);
  };

  const openNewDetailedModal = (
    targetDate?: string,
    explicitUserId?: string
  ) => {
    if (!currentUser) return;
    const defaultAttendeeId =
      explicitUserId ||
      (viewMode === 'MONTH' &&
      selectedMonthUser &&
      (canEditAll || selectedMonthUser.id === currentUser.id)
        ? selectedMonthUser.id
        : currentUser.id);

    const draft = createInitialEventDraft({
      date: targetDate || todayJst,
      attendeeUserIds: [defaultAttendeeId],
    });
    setActiveDraft(draft);
    setDetailedModalOpen(true);
  };

  const handleSwitchQuickToDetailed = (draftFromQuick: EventFormDraft) => {
    setQuickModalOpen(false);
    setActiveDraft(draftFromQuick);
    setDetailedModalOpen(true);
  };

  const handleOpenEditFromDetail = (ev: OfficeEventItem) => {
    setSelectedEventDetail(null);
    setActiveDraft(eventItemToDraft(ev));
    setDetailedModalOpen(true);
  };

  const renderEventChip = (ev: OfficeEventItem) => {
    if (ev.isRedacted) {
      return (
        <div
          key={ev.id}
          title="非公開予定のため詳細は表示されません"
          className="rounded-lg border border-slate-200/90 bg-slate-100/80 px-2.5 py-1.5 text-left text-sm text-slate-500"
        >
          <div className="flex items-center gap-1.5 font-semibold tabular-nums">
            <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            {ev.startTime && (
              <span>
                {ev.startTime}
                {ev.endTime ? `〜${ev.endTime}` : '〜'}
              </span>
            )}
            <span>予定あり</span>
          </div>
        </div>
      );
    }

    const pal = getOfficePaletteByKey(ev.labelColorKey);
    const isSpan = ev.endDate > ev.date;

    return (
      <button
        key={ev.id}
        type="button"
        onClick={() => setSelectedEventDetail(ev)}
        className={`group w-full rounded-xl border border-slate-200/80 border-l-[3.5px] ${pal.cardBorderClass} ${
          isSpan ? pal.cardBgClass : 'bg-white'
        } px-2.5 py-2 text-left shadow-[0_1px_2px_rgba(15,23,42,0.02)] transition-colors hover:border-indigo-300 hover:bg-[#F7FAFF]`}
      >
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          {isSpan && (
            <span className="rounded border border-slate-200/80 bg-white px-1.5 py-0.5 text-xs font-bold text-slate-600">
              {ev.date.slice(5).replace('-', '/')}〜
              {ev.endDate.slice(5).replace('-', '/')}
            </span>
          )}
          {ev.startTime && (
            <span className="text-[13px] font-bold text-slate-700">
              {ev.startTime}
              {ev.endTime ? `〜${ev.endTime}` : '〜'}
            </span>
          )}
          {!ev.isPublic && (
            <Lock
              className="h-3.5 w-3.5 text-slate-400"
              aria-label="非公開予定"
            />
          )}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-1.5 leading-snug">
          {ev.labelName && (
            <span
              className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-xs font-bold whitespace-nowrap ${pal.badgeClass}`}
            >
              {ev.labelName}
            </span>
          )}
          <span className="text-[15px] font-bold text-slate-700 whitespace-normal break-words [overflow-wrap:anywhere]">
            {ev.title || (!ev.labelName ? '（予定）' : '')}
          </span>
        </div>

        {(ev.companyInfo ||
          ev.facilities.length > 0 ||
          ev.attendees.length > 1) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            {ev.companyInfo && (
              <span className="inline-flex max-w-full items-center gap-1 truncate rounded-md bg-slate-100/90 px-2 py-0.5">
                <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                <span className="truncate">{ev.companyInfo}</span>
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
            {ev.attendees.length > 1 && (
              <span className="inline-flex items-center gap-0.5 rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-600 tabular-nums">
                <Users className="h-3 w-3" />
                <span>{ev.attendees.length}名</span>
              </span>
            )}
          </div>
        )}
      </button>
    );
  };

  if (loading || !currentUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FCFDFF] text-base text-slate-500">
        読み込み中...
      </div>
    );
  }

  const canAddForMonthUser = Boolean(
    selectedMonthUser &&
      (canEditAll || selectedMonthUser.id === currentUser.id)
  );

  return (
    <div className="min-h-screen bg-[#FCFDFF]">
      <AppHeader user={currentUser} />

      <main className="mx-auto max-w-[2560px] px-3 py-3 sm:px-5 sm:py-4">
        {/* Top Accessible Tab Switcher: スケジュール | 掲示板 */}
        <div
          role="tablist"
          aria-label="社内ポータル機能切替"
          onKeyDown={handleTabListKeyDown}
          className="mb-3.5 flex items-center gap-1 overflow-x-auto border-b border-slate-200/80"
        >
          <button
            ref={scheduleTabBtnRef}
            id="portal-tab-schedule"
            type="button"
            role="tab"
            aria-selected={portalTab === 'SCHEDULE'}
            tabIndex={portalTab === 'SCHEDULE' ? 0 : -1}
            onClick={() => switchPortalTab('SCHEDULE')}
            className="relative inline-flex min-h-[42px] shrink-0 items-center gap-2 px-4 py-2.5 text-[15px] font-bold text-slate-500 transition-colors hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 aria-selected:text-indigo-700 aria-selected:after:absolute aria-selected:after:inset-x-0 aria-selected:after:bottom-0 aria-selected:after:border-b-[2.5px] aria-selected:after:border-indigo-600 whitespace-nowrap"
          >
            <ClipboardList className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>スケジュール</span>
          </button>

          <button
            ref={bulletinTabBtnRef}
            id="portal-tab-bulletin"
            type="button"
            role="tab"
            aria-selected={portalTab === 'BULLETIN'}
            tabIndex={portalTab === 'BULLETIN' ? 0 : -1}
            onClick={() => switchPortalTab('BULLETIN')}
            className="relative inline-flex min-h-[42px] shrink-0 items-center gap-2 px-4 py-2.5 text-[15px] font-bold text-slate-500 transition-colors hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 aria-selected:text-indigo-700 aria-selected:after:absolute aria-selected:after:inset-x-0 aria-selected:after:bottom-0 aria-selected:after:border-b-[2.5px] aria-selected:after:border-indigo-600 whitespace-nowrap"
          >
            <Megaphone className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>掲示板</span>
            {unreadBulletinCount > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-700 tabular-nums">
                <span
                  className="h-1.5 w-1.5 rounded-full bg-indigo-500"
                  aria-hidden="true"
                />
                <span>未読 {unreadBulletinCount}</span>
              </span>
            ) : (
              bulletins.length > 0 && (
                <span className="rounded-full border border-slate-200 bg-[#F8FAFC] px-2 py-0.5 text-xs font-semibold text-slate-500 tabular-nums">
                  {bulletins.length}
                </span>
              )
            )}
          </button>
        </div>

        {/* Tab Panel 1: スケジュール (Default — Full Screen Space + 1-Line Unread Pinned Notice) */}
        <div
          role="tabpanel"
          aria-labelledby="portal-tab-schedule"
          hidden={portalTab !== 'SCHEDULE'}
        >
          {portalTab === 'SCHEDULE' && (
            <div>
              <SlimPinnedNoticeBar
                bulletins={bulletins}
                onOpenBulletin={handleOpenBulletinFromSlimBar}
              />

              {isMobile ? (
                <MobileAgendaTimeline
                  currentUserId={currentUser.id}
                  todayJst={todayJst}
                  canEditAll={canEditAll}
                  canManagePortal={canPortalAdmin}
                  members={members}
                  allCandidateUsers={allCandidateUsers}
                  refreshKey={mobileRefreshKey}
                  onQuickAdd={openQuickAddForCell}
                  onOpenNewDetailed={(ymd, targetUid) =>
                    openNewDetailedModal(ymd, targetUid)
                  }
                  onSelectEvent={setSelectedEventDetail}
                  onOpenLabels={() => setLabelModalOpen(true)}
                  onOpenFacilities={() => setFacilityModalOpen(true)}
                  onOpenLogs={() => setLogModalOpen(true)}
                />
              ) : (
                <section
                  aria-label="スケジュール"
                  className="rounded-2xl border border-slate-200/75 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.02)]"
                >
            {/* Top Title, View Switcher & Action Buttons */}
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-indigo-200/80 bg-indigo-50 text-indigo-600">
                    <ClipboardList className="h-5 w-5" />
                  </div>
                  <div className="flex items-center gap-2.5">
                    <h1 className="text-xl font-bold text-slate-700">
                      スケジュール
                    </h1>
                    {viewMode === 'WEEK' ? (
                      <span className="rounded-lg border border-slate-200 bg-[#F9FBFE] px-2.5 py-0.5 text-sm font-semibold text-slate-600 tabular-nums">
                        {filteredMembers.length}名
                      </span>
                    ) : (
                      selectedMonthUser && (
                        <span className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-0.5 text-sm font-bold text-indigo-700">
                          {selectedMonthUser.name}（
                          {formatYearMonthJa(selectedYearMonth)}）
                        </span>
                      )
                    )}
                  </div>
                </div>

                {/* View Mode Switcher: 週表示（全員） / 月表示（個人） */}
                <div
                  role="group"
                  aria-label="スケジュール表示形式"
                  className="inline-flex items-center rounded-xl border border-slate-200/90 bg-[#F9FBFE] p-0.5 text-sm"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('WEEK')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-bold transition-all whitespace-nowrap ${
                      viewMode === 'WEEK'
                        ? 'border border-indigo-200/80 bg-white text-indigo-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-800'
                    }`}
                  >
                    <Users className="h-4 w-4" />
                    <span>週表示（全員）</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('MONTH')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-bold transition-all whitespace-nowrap ${
                      viewMode === 'MONTH'
                        ? 'border border-indigo-200/80 bg-white text-indigo-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-800'
                    }`}
                  >
                    <CalendarDays className="h-4 w-4" />
                    <span>月表示（個人）</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    openNewDetailedModal(
                      viewMode === 'MONTH'
                        ? todayJst.startsWith(selectedYearMonth)
                          ? todayJst
                          : `${selectedYearMonth}-01`
                        : todayJst
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/90 px-4 py-2 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 transition-colors whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" />
                  <span>予定を登録</span>
                </button>

                {canPortalAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={() => setLabelModalOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-[#F9FBFE] px-3.5 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100/80 transition-colors whitespace-nowrap"
                    >
                      <Tag className="h-4 w-4 text-indigo-500" />
                      <span>ラベル設定</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setFacilityModalOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-[#F9FBFE] px-3.5 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100/80 transition-colors whitespace-nowrap"
                    >
                      <Building className="h-4 w-4 text-sky-600" />
                      <span>施設設定</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setLogModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-[#F9FBFE] px-3.5 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100/80 transition-colors whitespace-nowrap"
                >
                  <History className="h-4 w-4 text-slate-500" />
                  <span>変更履歴</span>
                </button>
              </div>
            </div>

            {/* Toolbar: Adapts to WEEK vs MONTH mode */}
            {viewMode === 'WEEK' ? (
              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/70 bg-[#F9FBFE] px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                  <button
                    type="button"
                    onClick={() => setStartDate((d) => addDaysYmd(d, -7))}
                    className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>前週</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStartDate((d) => addDaysYmd(d, -1))}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                  >
                    ◀ 前日
                  </button>
                  <button
                    type="button"
                    onClick={() => setStartDate(getMondayOfYmd(todayJst))}
                    className="rounded-xl border border-indigo-200 bg-indigo-50/90 px-3.5 py-1.5 text-sm font-bold text-indigo-700 hover:bg-indigo-100/80 whitespace-nowrap"
                  >
                    今日
                  </button>
                  <button
                    type="button"
                    onClick={() => setStartDate((d) => addDaysYmd(d, 1))}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                  >
                    翌日 ▶
                  </button>
                  <button
                    type="button"
                    onClick={() => setStartDate((d) => addDaysYmd(d, 7))}
                    className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <span>次週</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>

                  <div className="ml-1 flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold text-slate-700">
                    <CalendarRange className="h-4 w-4 text-indigo-500" />
                    <input
                      type="date"
                      aria-label="表示開始日を選択"
                      value={startDate}
                      onChange={(e) => {
                        if (e.target.value) {
                          setStartDate(getMondayOfYmd(e.target.value));
                        }
                      }}
                      className="bg-transparent text-sm font-bold text-slate-700 focus:outline-none"
                    />
                    <span className="text-slate-400">
                      〜 {formatShortDateJa(weekEndDate)}
                    </span>
                  </div>
                </div>

                {/* Search & Group Filter */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[200px]">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input
                      type="search"
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder="氏名・IDで絞り込み..."
                      className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-9 pr-3 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <select
                    aria-label="表示グループ絞り込み"
                    value={groupFilter}
                    onChange={(e) => setGroupFilter(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold text-slate-700 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="ALL">（全員を表示）</option>
                    <option value="SELF_ONLY">自分のみ表示</option>
                    <option value="OFFICE_STAFF">社内スタッフ（事務・管理）</option>
                    <option value="PORTAL_MANAGE">部門長・管理者</option>
                    <option value="SHIFT_MANAGER">現場マネージャー</option>
                    <option value="EMPLOYEE">実習生・特定技能</option>
                  </select>
                </div>
              </div>
            ) : (
              /* MONTH VIEW TOOLBAR: Month Navigation + Any User Selector */
              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/70 bg-[#F9FBFE] px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                  <button
                    type="button"
                    onClick={() => setViewMode('WEEK')}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    <span>週表示へ戻る</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setSelectedYearMonth((ym) => shiftYearMonth(ym, -1))
                    }
                    className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>前月</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedYearMonth(getYearMonthFromYmd(todayJst))
                    }
                    className="rounded-xl border border-indigo-200 bg-indigo-50/90 px-3.5 py-1.5 text-sm font-bold text-indigo-700 hover:bg-indigo-100/80 whitespace-nowrap"
                  >
                    今月
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedYearMonth((ym) => shiftYearMonth(ym, 1))
                    }
                    className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <span>翌月</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>

                  <div className="ml-1 flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold text-slate-700">
                    <Calendar className="h-4 w-4 text-indigo-500" />
                    <input
                      type="month"
                      aria-label="対象月を選択"
                      value={selectedYearMonth}
                      onChange={(e) => {
                        if (e.target.value) {
                          setSelectedYearMonth(e.target.value);
                        }
                      }}
                      className="bg-transparent text-sm font-bold text-slate-700 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Select ANY User to inspect their full month schedule */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-sm font-bold text-slate-600 whitespace-nowrap">
                    <UserCheck className="h-4 w-4 text-indigo-500" />
                    <span>表示対象スタッフ:</span>
                  </span>
                  <select
                    aria-label="月間予定を表示するスタッフを選択"
                    value={selectedMonthUser?.id || ''}
                    onChange={(e) => setMonthTargetUserId(e.target.value)}
                    className="rounded-xl border border-indigo-200 bg-white px-3.5 py-1.5 text-sm font-bold text-slate-700 focus:border-indigo-500 focus:outline-none"
                  >
                    {monthSelectableUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}（{u.loginId}）
                        {u.id === currentUser.id ? ' — 自分' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* VIEW MODE 1 (PC): SINGLE-USER FULL MONTH CALENDAR */}
            {viewMode === 'MONTH' ? (
              !selectedMonthUser ? (
                <div className="py-12 text-center text-base text-slate-400">
                  表示対象のユーザーがいません。
                </div>
              ) : (
                <div className="schedule-scroll-container overflow-x-auto rounded-xl border border-slate-200/75">
                  <table className="w-full min-w-[1180px] table-fixed border-collapse text-left">
                    <thead>
                      <tr className="border-b border-slate-200/80">
                        {MONTH_WEEKDAY_HEADERS.map((h) => (
                          <th
                            key={h.label}
                            className={`border-r border-slate-200/60 px-3 py-2.5 text-center text-[15px] font-bold last:border-r-0 ${
                              h.isSun
                                ? 'bg-[#FFF6F7] text-rose-700'
                                : h.isSat
                                  ? 'bg-[#F4FAFF] text-sky-700'
                                  : 'bg-[#F9FBFE] text-slate-600'
                            }`}
                          >
                            {h.label}曜日
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/65">
                      {monthGrid.weeks.map((week, wIdx) => (
                        <tr key={wIdx} className="align-top">
                          {week.map((day) => {
                            const isHoliday = Boolean(holidays[day.ymd]);
                            const isSunOrHol = day.dowIndex === 0 || isHoliday;
                            const isSat = !isSunOrHol && day.dowIndex === 6;
                            const isToday = day.ymd === todayJst;

                            const dayEvents =
                              eventsByUserDay.get(
                                `${selectedMonthUser.id}__${day.ymd}`
                              ) || [];

                            const cellBg = !day.inCurrentMonth
                              ? 'bg-slate-50/60 text-slate-400'
                              : isToday
                                ? 'bg-[#F3F6FF]/65'
                                : isSunOrHol
                                  ? 'bg-[#FFF6F7]/45'
                                  : isSat
                                    ? 'bg-[#F4FAFF]/45'
                                    : 'bg-white';

                            return (
                              <td
                                key={day.ymd}
                                className={`border-r border-slate-200/60 p-2.5 last:border-r-0 ${cellBg}`}
                              >
                                <div className="flex min-h-[120px] flex-col justify-between gap-1.5">
                                  <div>
                                    <div className="mb-2 flex items-center justify-between gap-1 tabular-nums">
                                      <div className="flex items-center gap-1.5">
                                        <span
                                          className={`text-sm font-bold ${
                                            !day.inCurrentMonth
                                              ? 'text-slate-400'
                                              : isSunOrHol
                                                ? 'text-rose-700'
                                                : isSat
                                                  ? 'text-sky-700'
                                                  : 'text-slate-700'
                                          }`}
                                        >
                                          {day.dayNum === 1
                                            ? day.monthDay
                                            : day.dayNum}
                                        </span>
                                        {isHoliday && (
                                          <span className="rounded border border-rose-200/90 bg-white/95 px-1.5 py-px text-xs font-bold text-rose-600">
                                            祝
                                          </span>
                                        )}
                                        {isToday && (
                                          <span className="rounded border border-indigo-200 bg-white px-1.5 py-px text-xs font-bold text-indigo-700">
                                            今日
                                          </span>
                                        )}
                                      </div>

                                      {canAddForMonthUser && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            openQuickAddForCell(
                                              selectedMonthUser.id,
                                              day.ymd
                                            )
                                          }
                                          aria-label={`${selectedMonthUser.name}の${day.monthDay}に予定を追加`}
                                          title="予定を追加（簡易登録）"
                                          className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-transparent text-slate-400 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                                        >
                                          <Plus className="h-4 w-4" />
                                        </button>
                                      )}
                                    </div>

                                    <div className="space-y-1.5">
                                      {dayEvents.map((ev) =>
                                        renderEventChip(ev)
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : (
              /* VIEW MODE 2 (PC): 7-DAY GROUPWARE MATRIX */
              <div className="schedule-scroll-container overflow-x-auto rounded-xl border border-slate-200/75">
                <table className="w-full min-w-[1520px] table-fixed border-collapse text-left">
                  <colgroup>
                    <col className="w-[240px]" />
                    <col />
                    <col />
                    <col />
                    <col />
                    <col />
                    <col />
                    <col />
                  </colgroup>

                  <thead>
                    <tr className="sticky top-0 z-30 border-b border-slate-200/80 sticky-header-shadow">
                      <th className="sticky left-0 z-30 border-r border-slate-200/80 bg-[#F9FBFE] px-4 py-3 text-sm font-bold text-slate-600 sticky-col-shadow whitespace-nowrap">
                        スタッフ
                      </th>

                      {sevenDays.map((day) => {
                        const isHoliday = Boolean(holidays[day.ymd]);
                        const isSunOrHol = day.dowIndex === 0 || isHoliday;
                        const isSat = !isSunOrHol && day.dowIndex === 6;
                        const isToday = day.ymd === todayJst;

                        const headerClass = isSunOrHol
                          ? 'bg-[#FFF6F7] text-rose-700'
                          : isSat
                            ? 'bg-[#F4FAFF] text-sky-700'
                            : isToday
                              ? 'bg-[#F3F6FF] text-indigo-700'
                              : 'bg-[#F9FBFE] text-slate-600';

                        return (
                          <th
                            key={day.ymd}
                            className={`border-r border-slate-200/60 px-3 py-3 text-sm font-bold last:border-r-0 ${headerClass}`}
                          >
                            <div className="flex items-center justify-between gap-1 whitespace-nowrap tabular-nums">
                              <span className="text-[15px] font-bold">
                                {day.weekdayJa}曜（{day.monthDay}）
                              </span>
                              <div className="flex items-center gap-1">
                                {isHoliday && (
                                  <span className="rounded border border-rose-200/90 bg-white/95 px-1.5 py-0.5 text-xs font-bold text-rose-600">
                                    祝
                                  </span>
                                )}
                                {isToday && (
                                  <span className="rounded border border-indigo-200 bg-white px-1.5 py-0.5 text-xs font-bold text-indigo-700">
                                    今日
                                  </span>
                                )}
                              </div>
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-200/65">
                    {filteredMembers.length === 0 ? (
                      <tr>
                        <td
                          colSpan={8}
                          className="px-4 py-12 text-center text-base text-slate-400"
                        >
                          条件に一致するメンバーがいません。
                        </td>
                      </tr>
                    ) : (
                      filteredMembers.map((member) => {
                        const isSelf = member.id === currentUser.id;
                        const canAddCell = canEditAll || isSelf;
                        const fallbackBadge =
                          ROLE_BADGE_SHORT[member.role] ||
                          ROLE_BADGE_SHORT.VIEWER;
                        const badgeText =
                          member.employeeCategory === 'TRAINEE'
                            ? '技能実習生'
                            : member.employeeCategory === 'TOKUTEI'
                              ? '特定技能'
                              : member.summaryBadge?.shortLabel || fallbackBadge.text;
                        const badgeCls =
                          member.employeeCategory
                            ? fallbackBadge.cls
                            : member.summaryBadge?.badgeClass || fallbackBadge.cls;

                        return (
                          <tr
                            key={member.id}
                            className="group/row align-top transition-colors hover:bg-[#F7FAFF]"
                          >
                            {/* Sticky Left User Info Cell */}
                            <td
                              className={`sticky left-0 z-20 border-r border-slate-200/75 px-4 py-3.5 sticky-col-shadow ${
                                isSelf
                                  ? 'border-l-4 border-l-indigo-400 bg-[#F8FAFF]'
                                  : 'bg-white group-hover/row:bg-[#F7FAFF]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  {isSelf && (
                                    <span className="shrink-0 rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-700 whitespace-nowrap">
                                      自分
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => openUserMonthView(member.id)}
                                    title={`${member.name}の1ヶ月カレンダーを表示`}
                                    className="text-left text-base font-bold text-slate-700 hover:text-indigo-700 hover:underline break-words"
                                  >
                                    {member.name}
                                  </button>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => openUserMonthView(member.id)}
                                  title={`${member.name}の月表示を開く`}
                                  className="shrink-0 rounded-lg border border-slate-200/90 bg-white px-2 py-0.5 text-xs font-bold text-slate-600 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 whitespace-nowrap"
                                >
                                  月表示
                                </button>
                              </div>
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[13px] font-semibold text-slate-500 tabular-nums">
                                  {member.loginId}
                                </span>
                                <span
                                  className={`rounded border px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${badgeCls}`}
                                >
                                  {badgeText}
                                </span>
                              </div>
                            </td>

                            {/* 7 Day Cells */}
                            {sevenDays.map((day) => {
                              const isHoliday = Boolean(holidays[day.ymd]);
                              const isSunOrHol = day.dowIndex === 0 || isHoliday;
                              const isSat = !isSunOrHol && day.dowIndex === 6;
                              const isToday = day.ymd === todayJst;

                              const cellEvents =
                                eventsByUserDay.get(
                                  `${member.id}__${day.ymd}`
                                ) || [];

                              const cellTint = isSunOrHol
                                ? 'bg-rose-50/15'
                                : isSat
                                  ? 'bg-sky-50/15'
                                  : isToday
                                    ? 'bg-indigo-50/15'
                                    : isSelf
                                      ? 'bg-[#FAFCFF]'
                                      : '';

                              return (
                                <td
                                  key={day.ymd}
                                  className={`min-h-[104px] border-r border-slate-200/60 p-2.5 last:border-r-0 ${cellTint}`}
                                >
                                  <div className="flex min-h-[84px] flex-col justify-between gap-1.5">
                                    <div className="space-y-2">
                                      {cellEvents.map((ev) =>
                                        renderEventChip(ev)
                                      )}
                                    </div>

                                    {canAddCell && (
                                      <div className="flex justify-end pt-1">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            openQuickAddForCell(
                                              member.id,
                                              day.ymd
                                            )
                                          }
                                          aria-label={`${member.name}の${day.monthDay}に予定を追加`}
                                          title="予定を追加（簡易登録）"
                                          className="inline-flex items-center gap-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-xs font-bold text-slate-400 opacity-80 transition-all hover:border-indigo-200 hover:bg-indigo-50/80 hover:text-indigo-700 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70"
                                        >
                                          <Plus className="h-3.5 w-3.5" />
                                          <span>追加</span>
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>
              )}
            </div>
          )}
        </div>

        {/* Tab Panel 2: 掲示板 (Dedicated Split-View Workspace on PC / Minimalist List on Mobile) */}
        <div
          role="tabpanel"
          aria-labelledby="portal-tab-bulletin"
          hidden={portalTab !== 'BULLETIN'}
        >
          {portalTab === 'BULLETIN' && (
            <BulletinBoardSection
              bulletins={bulletins}
              selectedBulletinId={selectedBulletinId}
              onSelectBulletinId={setSelectedBulletinId}
              currentUserId={currentUser.id}
              canPostBulletin={canEditAll}
              isManagement={canPortalAdmin}
              isMobile={isMobile}
              onMarkRead={handleMarkBulletinRead}
              onMarkAllRead={handleMarkAllBulletinsRead}
              onChanged={() => loadAll({ withBulletins: true })}
              onToast={showToast}
            />
          )}
        </div>
      </main>

      {/* Modals */}
      <QuickEventModal
        open={quickModalOpen}
        onClose={() => setQuickModalOpen(false)}
        initialDraft={activeDraft}
        allUsers={allCandidateUsers}
        labels={labels}
        isMobile={isMobile}
        onSwitchToDetailed={handleSwitchQuickToDetailed}
        onSaved={(msg) => {
          showToast(msg);
          notifyScheduleChanged();
        }}
      />

      <DetailedEventModal
        open={detailedModalOpen}
        onClose={() => setDetailedModalOpen(false)}
        initialDraft={activeDraft}
        currentUserName={currentUser.name}
        canEditAll={canEditAll}
        canUseGenbaLookup={canGenbaLookup}
        allUsers={allCandidateUsers}
        labels={labels}
        facilities={facilities}
        isMobile={isMobile}
        onSaved={(msg) => {
          showToast(msg);
          notifyScheduleChanged();
        }}
      />

      <EventDetailModal
        event={selectedEventDetail}
        onClose={() => setSelectedEventDetail(null)}
        isMobile={isMobile}
        onEdit={handleOpenEditFromDetail}
        onDeletedOrLeft={(msg) => {
          showToast(msg);
          notifyScheduleChanged();
        }}
      />

      {canPortalAdmin && (
        <>
          <LabelManagerModal
            open={labelModalOpen}
            onClose={() => setLabelModalOpen(false)}
            labels={labels}
            canManage={canPortalAdmin}
            isMobile={isMobile}
            onChanged={notifyScheduleChanged}
            onToast={showToast}
          />

          <FacilityManagerModal
            open={facilityModalOpen}
            onClose={() => setFacilityModalOpen(false)}
            facilities={facilities}
            canManage={canPortalAdmin}
            isMobile={isMobile}
            onChanged={notifyScheduleChanged}
            onToast={showToast}
          />
        </>
      )}

      <ChangeLogModal
        open={logModalOpen}
        onClose={() => setLogModalOpen(false)}
        isMobile={isMobile}
      />

      <ToastSnackbar message={toastMsg} onClose={() => setToastMsg(null)} />
    </div>
  );
}
