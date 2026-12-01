'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import dynamic from 'next/dynamic';
import {
  AlertTriangle,
  ArrowRightLeft,
  Building2,
  CalendarDays,
  CalendarOff,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  History,
  LayoutGrid,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Smartphone,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import { ToastSnackbar } from '@/components/ToastSnackbar';
import { DeletedWeeksDialog } from '@/components/schedule/DeletedWeeksDialog';
import { ParticipantsDialog } from '@/components/schedule/ParticipantsDialog';
import { SaveStatusIndicator } from '@/components/schedule/SaveStatusIndicator';
import { ShiftSlotCombobox } from '@/components/schedule/ShiftSlotCombobox';
import {
  GenbaRosterView,
  HeadcountMatrixView,
  MobileCardView,
  PrintScheduleView,
} from '@/components/schedule/ScheduleAltViews';
import {
  DeleteHandoverSlotTargetState,
  HandoverTargetState,
  ScheduleDialogs,
} from '@/components/schedule/ScheduleDialogs';
import { useIsMobileLayout, isMobileViewportNow } from '@/hooks/useIsMobileLayout';
import { useScheduleSync } from '@/hooks/useScheduleSync';
import { useWriteTracker } from '@/hooks/useWriteTracker';
import type { SessionUser } from '@/lib/jwt';
import {
  canAccessShift,
  canEditShift,
  canManageShift,
  canViewAllShiftHours as checkCanViewAllShiftHours,
  getEffectiveShiftLevel,
  resolveDefaultLandingPath,
} from '@/lib/permissions/engine';
import {
  AvailabilityEvaluationResult,
  EmployeeOvertimeEvaluation,
  evaluateEmployeeAvailability,
  OvertimeConfig,
} from '@/lib/overtime-engine';
import {
  ActiveEditor,
  addDays,
  AssignmentRecord,
  ConflictPayloadClient,
  CurrentSchedule,
  DeletedScheduleSummary,
  EmployeeRecord,
  formatShortMonthDay,
  formatWeekdayWithDate,
  GenbaRecord,
  getMondayOfDateStr,
  getTodayJstDateStr,
  HOLIDAY_BADGE_LABEL,
  isPastScheduleWeek,
  ParticipantSummaryClient,
  PublishSummaryRow,
  ScheduleSummary,
  ShiftRecord,
  SUNDAY_HEADER_CLASS,
  WEEKDAYS,
} from '@/types/schedule';

const MobileScheduleWorkspace = dynamic(
  () => import('@/components/mobile/MobileScheduleWorkspace')
);

export default function ScheduleHomePage() {
  const isMobileLayout = useIsMobileLayout();
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [schedules, setSchedules] = useState<ScheduleSummary[]>([]);
  const [deletedSchedules, setDeletedSchedules] = useState<
    DeletedScheduleSummary[]
  >([]);
  const [currentSchedule, setCurrentSchedule] =
    useState<CurrentSchedule | null>(null);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [genbas, setGenbas] = useState<GenbaRecord[]>([]);
  const [evaluations, setEvaluations] = useState<
    Record<string, EmployeeOvertimeEvaluation>
  >({});
  const [genbaExperienceMap, setGenbaExperienceMap] = useState<
    Record<string, Record<string, number>>
  >({});
  const [holidays, setHolidays] = useState<Record<string, string>>({});
  const [config, setConfig] = useState<OvertimeConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // View Modes: GRID (シフト表) | HEADCOUNT (現場定員) | ROSTER (現場別メンバー) | MOBILE (カード表示)
  const [viewMode, setViewMode] = useState<
    'GRID' | 'HEADCOUNT' | 'ROSTER' | 'MOBILE'
  >('GRID');
  const [selectedRosterGenbaId, setSelectedRosterGenbaId] =
    useState<string>('ALL');

  // Filters
  const [search, setSearch] = useState('');
  const [managerFilter, setManagerFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [sortMode, setSortMode] = useState<'PRIORITY' | 'DEFAULT'>('DEFAULT');
  const [quickFilter, setQuickFilter] = useState<
    'ALL' | 'CHANGED_ONLY' | 'ALERT_ONLY' | 'AVAILABLE_ONLY'
  >('ALL');

  // Quick Availability Search by Date & Time Range
  const [showAdvancedSearch, setShowAdvancedSearch] = useState(false);
  const [availDayOfWeek, setAvailDayOfWeek] = useState<number | null>(null);
  const [availDateInput, setAvailDateInput] = useState<string>('');
  const [availStartTime, setAvailStartTime] = useState<string>('');
  const [availEndTime, setAvailEndTime] = useState<string>('');

  // Extra dynamic slots opened per cell key `${employeeId}_${dayOfWeek}` -> maxSlotCount
  const [extraSlotCounts, setExtraSlotCounts] = useState<
    Record<string, number>
  >({});

  // Horizontal scroll & Today column auto-focus refs
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const stickyStaffHeaderRef = useRef<HTMLTableCellElement | null>(null);
  const dayHeaderRefs = useRef<Record<number, HTMLTableCellElement | null>>({});
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);
  const hasAutoScrolledRef = useRef(false);

  const [serverTodayJst, setServerTodayJst] = useState<string>(() =>
    getTodayJstDateStr()
  );
  const currentWeekMondayJst = useMemo(
    () => getMondayOfDateStr(serverTodayJst),
    [serverTodayJst]
  );
  const todayDayOfWeek = useMemo(() => {
    const [y, m, d] = serverTodayJst.split('-').map(Number);
    const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return utcDay === 0 ? 7 : utcDay;
  }, [serverTodayJst]);

  // Modals & Dialogs
  const [showNewWeekModal, setShowNewWeekModal] = useState(false);
  const [newWeekMonday, setNewWeekMonday] = useState('2026-11-23');
  const [newWeekError, setNewWeekError] = useState('');
  const [newWeekMode, setNewWeekMode] = useState<'COPY_PREVIOUS' | 'BLANK'>(
    'COPY_PREVIOUS'
  );
  const [creatingWeek, setCreatingWeek] = useState(false);
  const [showDeleteWeekConfirm, setShowDeleteWeekConfirm] = useState(false);
  const [deletingWeek, setDeletingWeek] = useState(false);
  const [showDeletedWeeksDialog, setShowDeletedWeeksDialog] = useState(false);
  const [showParticipantsDialog, setShowParticipantsDialog] = useState(false);
  const [showChangeLogModal, setShowChangeLogModal] = useState(false);

  // Shift Handover / Sudden Absence Modal
  const [handoverTarget, setHandoverTarget] =
    useState<HandoverTargetState | null>(null);
  const [handoverTransfers, setHandoverTransfers] = useState<
    Record<string, string>
  >({});
  const [handoverReason, setHandoverReason] = useState(
    '急遽欠勤のため日程調整'
  );
  const [submittingHandover, setSubmittingHandover] = useState(false);

  // Quick Confirmation Modal when clicking ✕ on a handed-over shift
  const [deleteHandoverSlotTarget, setDeleteHandoverSlotTarget] =
    useState<DeleteHandoverSlotTargetState | null>(null);
  const [processingDeleteHandover, setProcessingDeleteHandover] =
    useState(false);

  // Concurrency control & real write-status tracking
  const writeTracker = useWriteTracker();
  const { resetTracker } = writeTracker;
  const revisionRef = useRef(0);
  const notifiedRevisionRef = useRef(0);
  const interactingRef = useRef(false);
  const dialogOpenRef = useRef(false);
  const remoteToastTimerRef = useRef<number | null>(null);
  const currentUserIdRef = useRef<string | null>(null);
  const loadedScheduleIdRef = useRef<string | null>(null);

  const [activeEditors, setActiveEditors] = useState<ActiveEditor[]>([]);
  const [liveParticipants, setLiveParticipants] = useState<
    ParticipantSummaryClient[] | null
  >(null);
  const [pendingRemoteUpdate, setPendingRemoteUpdate] = useState(false);
  const [remoteToast, setRemoteToast] = useState<string | null>(null);
  const [conflictDialog, setConflictDialog] = useState<{
    payload: ConflictPayloadClient;
    onConfirm?: () => Promise<void>;
  } | null>(null);
  const [processingConflict, setProcessingConflict] = useState(false);
  const [publishConfirm, setPublishConfirm] = useState<{
    summary: PublishSummaryRow[];
    currentRevision: number;
  } | null>(null);
  const [processingPublish, setProcessingPublish] = useState(false);
  const [showCancelAdjustConfirm, setShowCancelAdjustConfirm] = useState(false);
  const [processingCancelAdjust, setProcessingCancelAdjust] = useState(false);

  const showRemoteToast = useCallback((msg: string) => {
    if (dialogOpenRef.current) return;
    setRemoteToast(msg);
    if (remoteToastTimerRef.current) {
      window.clearTimeout(remoteToastTimerRef.current);
    }
    remoteToastTimerRef.current = window.setTimeout(
      () => setRemoteToast(null),
      9000
    );
  }, []);

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 9500);
  }, []);

  const loadScheduleData = useCallback(
    async (weekStartDate?: string, options?: { silent?: boolean }) => {
      const isSilent = Boolean(options?.silent);
      const prevWinScrollY =
        typeof window !== 'undefined' ? window.scrollY : 0;
      const prevContainerTop = scrollContainerRef.current?.scrollTop ?? 0;
      const prevContainerLeft = scrollContainerRef.current?.scrollLeft ?? 0;

      if (!isSilent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        if (!isSilent || !currentUserIdRef.current) {
          const meRes = await fetch('/api/auth/me');
          const meData = await meRes.json();
          if (!meRes.ok || !meData.user) {
            window.location.replace('/login');
            return;
          }
          if (!canAccessShift(meData.user)) {
            const targetPath = resolveDefaultLandingPath(meData.user);
            if (targetPath !== '/') {
              window.location.replace(targetPath);
              return;
            }
          }
          setCurrentUser(meData.user);
          currentUserIdRef.current = meData.user.id;
        }

        const params = new URLSearchParams();
        if (weekStartDate) {
          params.set('weekStartDate', weekStartDate);
        }
        if (isMobileViewportNow()) {
          params.set('view', 'mobile');
        }
        const qs = params.toString();
        const url = qs ? `/api/schedules?${qs}` : '/api/schedules';
        const res = await fetch(url);
        if (res.ok) {
          const data = await res.json();
          const effectiveToday: string = data.todayJst || getTodayJstDateStr();
          setServerTodayJst(effectiveToday);
          const minMonday = getMondayOfDateStr(effectiveToday);

          setSchedules(data.schedules || []);
          setDeletedSchedules(data.deletedSchedules || []);

          const nextSchedule = (data.currentSchedule ||
            null) as CurrentSchedule | null;
          if (nextSchedule?.id !== loadedScheduleIdRef.current) {
            loadedScheduleIdRef.current = nextSchedule?.id ?? null;
            resetTracker();
          }
          setCurrentSchedule(nextSchedule);
          setLiveParticipants(nextSchedule?.participants ?? null);
          if (nextSchedule?.draftEditors) {
            setActiveEditors(nextSchedule.draftEditors);
          }

          revisionRef.current = nextSchedule?.revision ?? 0;
          if (notifiedRevisionRef.current < revisionRef.current) {
            notifiedRevisionRef.current = revisionRef.current;
          }
          setPendingRemoteUpdate(false);
          setEmployees(data.employees || []);
          setGenbas(data.genbas || []);
          setEvaluations(data.evaluations || {});
          setGenbaExperienceMap(data.genbaExperienceMap || {});
          setHolidays(data.holidays || {});
          setConfig(data.config || null);

          if (nextSchedule?.weekStartDate) {
            const suggested = addDays(nextSchedule.weekStartDate, 7);
            setNewWeekMonday(suggested < minMonday ? minMonday : suggested);
          } else {
            setNewWeekMonday(minMonday);
          }

          if (isSilent && typeof window !== 'undefined') {
            requestAnimationFrame(() => {
              if (scrollContainerRef.current) {
                scrollContainerRef.current.scrollTop = prevContainerTop;
                scrollContainerRef.current.scrollLeft = prevContainerLeft;
              }
              window.scrollTo({
                top: prevWinScrollY,
                behavior: 'instant' as ScrollBehavior,
              });
            });
          }
        } else if (!isSilent) {
          setLoadError('データの読み込みに失敗しました。通信状況をご確認のうえ再読み込みしてください。');
        }
      } catch {
        if (!isSilent) {
          setLoadError('通信エラーが発生しました。ネットワーク接続をご確認のうえ再読み込みしてください。');
        }
      } finally {
        if (!isSilent) {
          setLoading(false);
        }
      }
    },
    [resetTracker]
  );

  const prevIsMobileRef = useRef<boolean>(isMobileLayout);

  useEffect(() => {
    const initialWeek =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('w') || undefined
        : undefined;
    void loadScheduleData(initialWeek);
  }, [loadScheduleData]);

  // If viewport transitions from mobile -> PC, reload full PC payload (genbaExperienceMap, full genbas)
  useEffect(() => {
    if (prevIsMobileRef.current && !isMobileLayout) {
      void loadScheduleData(currentSchedule?.weekStartDate, { silent: true });
    }
    prevIsMobileRef.current = isMobileLayout;
  }, [isMobileLayout, currentSchedule?.weekStartDate, loadScheduleData]);

  const scrollToDayColumn = useCallback((day: number, smooth = true) => {
    const container = scrollContainerRef.current;
    const targetTh = dayHeaderRefs.current[day];
    if (!container || !targetTh) return;

    const stickyWidth = stickyStaffHeaderRef.current?.offsetWidth || 220;
    const targetLeft = Math.max(0, targetTh.offsetLeft - stickyWidth);

    container.scrollTo({
      left: targetLeft,
      behavior: smooth ? 'smooth' : 'auto',
    });
  }, []);

  const updateScrollIndicators = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const { scrollLeft, scrollWidth, clientWidth } = container;
    setCanScrollLeft(scrollLeft > 12);
    setCanScrollRight(scrollLeft + clientWidth < scrollWidth - 12);
  }, []);

  // Normal staff: VIEW_SELF without isShiftManager
  const isNormalStaff = Boolean(
    currentUser &&
      getEffectiveShiftLevel(currentUser) === 'VIEW_SELF' &&
      !currentUser.isShiftManager
  );
  const effectiveViewMode =
    isNormalStaff && viewMode === 'HEADCOUNT' ? 'GRID' : viewMode;

  useEffect(() => {
    if (
      !isMobileLayout &&
      !loading &&
      currentSchedule &&
      effectiveViewMode === 'GRID'
    ) {
      const isViewingCurrentWeek =
        currentSchedule.weekStartDate <= serverTodayJst &&
        currentSchedule.weekEndDate >= serverTodayJst;
      const timer = setTimeout(() => {
        if (!hasAutoScrolledRef.current && isViewingCurrentWeek) {
          scrollToDayColumn(todayDayOfWeek, false);
          hasAutoScrolledRef.current = true;
        }
        updateScrollIndicators();
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [
    loading,
    isMobileLayout,
    currentSchedule,
    effectiveViewMode,
    todayDayOfWeek,
    serverTodayJst,
    scrollToDayColumn,
    updateScrollIndicators,
  ]);

  const scrollHorizontalBy = (delta: number) => {
    const container = scrollContainerRef.current;
    if (!container) return;
    container.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const myEmployeeId = useMemo(() => {
    if (!currentUser) return null;
    if (currentUser.employeeId) return currentUser.employeeId;
    return (
      employees.find((e) => e.employeeCode === currentUser.loginId)?.id || null
    );
  }, [currentUser, employees]);

  const rosterGenbas = useMemo(() => {
    if (!isNormalStaff) return genbas;
    if (!currentSchedule || !myEmployeeId) return [];
    const myGenbaIds = new Set(
      currentSchedule.assignments
        .filter((a) => a.employeeId === myEmployeeId)
        .map((a) => a.genbaShift.genbaId)
    );
    return genbas.filter((g) => myGenbaIds.has(g.id));
  }, [isNormalStaff, genbas, currentSchedule, myEmployeeId]);

  useEffect(() => {
    if (
      selectedRosterGenbaId !== 'ALL' &&
      !rosterGenbas.some((g) => g.id === selectedRosterGenbaId)
    ) {
      setSelectedRosterGenbaId('ALL');
    }
  }, [rosterGenbas, selectedRosterGenbaId]);

  // Schedule Creator (shift = MANAGE or SUPER_ADMIN)
  const isScheduleCreator = canManageShift(currentUser);

  // Authorized Editor (shift = EDIT / MANAGE or SUPER_ADMIN)
  const hasEditPermission = canEditShift(currentUser);

  // Full working-hour visibility (shift >= VIEW_ALL or SUPER_ADMIN)
  const canViewAllShiftHours = checkCanViewAllShiftHours(currentUser);

  // Past weeks (weekEndDate < today in JST) are strictly view-only for every role
  const isPastCurrentSchedule = Boolean(
    currentSchedule &&
      (currentSchedule.isPastWeek ||
        isPastScheduleWeek(currentSchedule.weekEndDate, serverTodayJst))
  );

  const canEdit = Boolean(
    currentSchedule &&
      !isPastCurrentSchedule &&
      (currentSchedule.status === 'DRAFT'
        ? isScheduleCreator
        : currentSchedule.status === 'ADJUSTING'
          ? hasEditPermission
          : false)
  );

  const canShowAddSlotButton = canEdit;

  const canShowAdjustButton = Boolean(
    currentSchedule &&
      !isPastCurrentSchedule &&
      currentSchedule.status === 'ADJUSTING' &&
      hasEditPermission
  );

  dialogOpenRef.current = Boolean(
    conflictDialog ||
      publishConfirm ||
      showDeleteWeekConfirm ||
      showCancelAdjustConfirm ||
      showParticipantsDialog ||
      showDeletedWeeksDialog
  );
  interactingRef.current = Boolean(
    handoverTarget ||
      deleteHandoverSlotTarget ||
      conflictDialog ||
      publishConfirm ||
      showDeleteWeekConfirm ||
      showCancelAdjustConfirm ||
      showParticipantsDialog ||
      showDeletedWeeksDialog ||
      showNewWeekModal ||
      showChangeLogModal
  );

  // Real-time 5s sync + presence for BOTH 調整中 (participants) and 下書き (creators)
  const syncExpectedStatus: 'DRAFT' | 'ADJUSTING' | undefined =
    isPastCurrentSchedule
      ? undefined
      : currentSchedule?.status === 'ADJUSTING' && hasEditPermission
        ? 'ADJUSTING'
        : currentSchedule?.status === 'DRAFT' && isScheduleCreator
          ? 'DRAFT'
          : undefined;

  useScheduleSync({
    enabled: !isMobileLayout && Boolean(syncExpectedStatus),
    scheduleId: currentSchedule?.id,
    weekStartDate: currentSchedule?.weekStartDate,
    expectedStatus: syncExpectedStatus,
    revisionRef,
    notifiedRevisionRef,
    interactingRef,
    setActiveEditors,
    setLiveParticipants,
    setPendingRemoteUpdate,
    showRemoteToast,
    reloadSchedule: loadScheduleData,
  });

  const effectiveParticipants = useMemo<ParticipantSummaryClient[]>(
    () => liveParticipants ?? currentSchedule?.participants ?? [],
    [liveParticipants, currentSchedule?.participants]
  );

  const hasStaleParticipants = useMemo(
    () => effectiveParticipants.some((p) => p.isStale),
    [effectiveParticipants]
  );

  const allShifts = useMemo(() => {
    const list: (ShiftRecord & { genbaName: string })[] = [];
    for (const g of genbas) {
      for (const s of g.shifts) {
        list.push({ ...s, genbaName: g.name });
      }
    }
    return list;
  }, [genbas]);

  const changedEmployeeIds = useMemo(() => {
    const set = new Set<string>();
    if (!currentSchedule) return set;
    for (const a of currentSchedule.assignments) {
      if (a.replacedFromEmployeeName || a.updatedByUserName) {
        set.add(a.employeeId);
      }
      if (a.replacedFromEmployeeId) {
        set.add(a.replacedFromEmployeeId);
      }
    }
    for (const log of currentSchedule.changeLogs) {
      if (log.fromEmployeeId) set.add(log.fromEmployeeId);
      if (log.toEmployeeId) set.add(log.toEmployeeId);
    }
    return set;
  }, [currentSchedule]);

  const shortageSlotCount = useMemo(() => {
    if (!currentSchedule) return 0;
    let count = 0;
    for (const shift of allShifts) {
      let dailyMap: Record<string, unknown> = {};
      try {
        dailyMap = JSON.parse(shift.dailyHeadcountJson || '{}');
      } catch {
        dailyMap = {};
      }
      const activeSet = new Set(shift.activeDays.split(','));
      for (let d = 1; d <= 7; d++) {
        const isOn = activeSet.has(String(d));
        const req =
          dailyMap[String(d)] !== undefined
            ? Number(dailyMap[String(d)])
            : isOn
              ? shift.defaultHeadcount
              : 0;
        if (req <= 0) continue;
        const assigned = currentSchedule.assignments.filter(
          (a) => a.genbaShiftId === shift.id && a.dayOfWeek === d
        ).length;
        if (assigned < req) count++;
      }
    }
    return count;
  }, [currentSchedule, allShifts]);

  const managers = useMemo(
    () =>
      Array.from(
        new Set(employees.map((e) => e.managerName).filter(Boolean))
      ),
    [employees]
  );

  const availabilityByEmployee = useMemo(() => {
    const map: Record<string, AvailabilityEvaluationResult> = {};
    if (!currentSchedule || availDayOfWeek === null) return map;

    const targetDate = addDays(
      currentSchedule.weekStartDate,
      availDayOfWeek - 1
    );

    for (const emp of employees) {
      const hasActiveLeaveOnDay = emp.leaves.some(
        (lv) => lv.startDate <= targetDate && lv.endDate >= targetDate
      );
      const isOnLeave =
        emp.status === 'ON_LEAVE' ||
        emp.status === 'RESIGNED' ||
        hasActiveLeaveOnDay;

      const daySlots = currentSchedule.assignments
        .filter(
          (a) => a.employeeId === emp.id && a.dayOfWeek === availDayOfWeek
        )
        .map((a) => ({
          codeName: a.genbaShift.codeName,
          genbaName: a.genbaShift.genba.name,
          startTime: a.genbaShift.startTime,
          endTime: a.genbaShift.endTime,
          paidHours: a.paidHours ?? 0,
        }));

      map[emp.id] = evaluateEmployeeAvailability({
        daySlots,
        searchStartTime: availStartTime || null,
        searchEndTime: availEndTime || null,
        isOnLeave,
        totalWeeklyHours: evaluations[emp.id]?.totalWeeklyHours || 0,
        weeklyStandardHours: config?.weeklyStandardHours || 40,
      });
    }
    return map;
  }, [
    currentSchedule,
    availDayOfWeek,
    availStartTime,
    availEndTime,
    employees,
    evaluations,
    config,
  ]);

  const handlePickAvailDate = async (dateVal: string) => {
    setAvailDateInput(dateVal);
    if (!dateVal) {
      setAvailDayOfWeek(null);
      setSortMode('DEFAULT');
      return;
    }

    const [y, m, d] = dateVal.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const utcDay = dt.getUTCDay();
    const dayOfWeek = utcDay === 0 ? 7 : utcDay;

    const mondayDt = new Date(Date.UTC(y, m - 1, d - (dayOfWeek - 1)));
    const my = mondayDt.getUTCFullYear();
    const mm = String(mondayDt.getUTCMonth() + 1).padStart(2, '0');
    const md = String(mondayDt.getUTCDate()).padStart(2, '0');
    const mondayStr = `${my}-${mm}-${md}`;

    if (currentSchedule && currentSchedule.weekStartDate !== mondayStr) {
      await loadScheduleData(mondayStr, { silent: true });
    }
    setAvailDayOfWeek(dayOfWeek);
    setSortMode('PRIORITY');
    setTimeout(() => scrollToDayColumn(dayOfWeek, true), 80);
  };

  const filteredEmployees = useMemo(() => {
    const stdHours = config?.weeklyStandardHours || 40;

    const list = employees.filter((emp) => {
      if (emp.status === 'RESIGNED') return false;
      if (categoryFilter !== 'ALL' && emp.category !== categoryFilter)
        return false;
      if (managerFilter !== 'ALL' && emp.managerName !== managerFilter)
        return false;

      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const match =
          emp.employeeCode.toLowerCase().includes(q) ||
          emp.fullName.toLowerCase().includes(q) ||
          (emp.furigana || '').toLowerCase().includes(q) ||
          emp.managerName.toLowerCase().includes(q);
        if (!match) return false;
      }

      if (availDayOfWeek !== null) {
        const avail = availabilityByEmployee[emp.id];
        if (!avail || !avail.isMatch) return false;
      }

      const ev = evaluations[emp.id];
      if (quickFilter === 'CHANGED_ONLY') {
        return changedEmployeeIds.has(emp.id);
      }
      if (quickFilter === 'ALERT_ONLY') {
        if (!ev) return false;
        return (
          ev.weeklySeverity !== 'NONE' ||
          ev.dayConflicts.length > 0 ||
          ev.cumulativeAlerts.length > 0
        );
      }
      if (quickFilter === 'AVAILABLE_ONLY') {
        if (!ev) return true;
        return ev.totalWeeklyHours < stdHours;
      }

      return true;
    });

    if (sortMode === 'PRIORITY') {
      return [...list].sort((a, b) => {
        const aOnLeave =
          a.status === 'ON_LEAVE' ||
          Boolean(
            currentSchedule &&
              a.leaves.some(
                (lv) =>
                  lv.startDate <= currentSchedule.weekEndDate &&
                  lv.endDate >= currentSchedule.weekStartDate
              )
          );
        const bOnLeave =
          b.status === 'ON_LEAVE' ||
          Boolean(
            currentSchedule &&
              b.leaves.some(
                (lv) =>
                  lv.startDate <= currentSchedule.weekEndDate &&
                  lv.endDate >= currentSchedule.weekStartDate
              )
          );
        if (aOnLeave !== bOnLeave) {
          return aOnLeave ? 1 : -1;
        }

        const evA = evaluations[a.id];
        const evB = evaluations[b.id];

        const remA = evA ? evA.remainingStandardHours : stdHours;
        const remB = evB ? evB.remainingStandardHours : stdHours;
        if (remB !== remA) return remB - remA;

        const otA = evA ? evA.weeklyOvertimeHours : 0;
        const otB = evB ? evB.weeklyOvertimeHours : 0;
        if (otA !== otB) return otA - otB;

        if (availDayOfWeek !== null) {
          const stA =
            availabilityByEmployee[a.id]?.status === 'NEEDS_TIME_CONFIRM'
              ? 1
              : 0;
          const stB =
            availabilityByEmployee[b.id]?.status === 'NEEDS_TIME_CONFIRM'
              ? 1
              : 0;
          if (stA !== stB) return stA - stB;
        }

        return a.employeeCode.localeCompare(b.employeeCode, undefined, {
          numeric: true,
        });
      });
    }

    return list;
  }, [
    employees,
    categoryFilter,
    managerFilter,
    search,
    availDayOfWeek,
    availabilityByEmployee,
    quickFilter,
    evaluations,
    changedEmployeeIds,
    config,
    sortMode,
    currentSchedule,
  ]);

  const presentConflict = async (
    payload: ConflictPayloadClient,
    onConfirm?: () => Promise<void>
  ) => {
    if (currentSchedule) {
      await loadScheduleData(currentSchedule.weekStartDate, { silent: true });
    }
    const canProceed =
      payload.hardBlocks.length === 0 && payload.confirms.length > 0;
    setConflictDialog({
      payload,
      onConfirm: canProceed ? onConfirm : undefined,
    });
  };

  const handleInitNewWeek = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewWeekError('');
    if (!newWeekMonday) {
      setNewWeekError('開始日（月曜日）を選択してください。');
      return;
    }
    if (newWeekMonday < currentWeekMondayJst) {
      setNewWeekError(
        `今週（${currentWeekMondayJst.replace(/-/g, '/')}〜）以降の日付を指定してください（過去の週は作成できません）。`
      );
      return;
    }
    setCreatingWeek(true);
    try {
      const res = await fetch('/api/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'init_week',
          weekStartDate: newWeekMonday,
          mode: newWeekMode,
          sourceWeekStartDate: currentSchedule?.weekStartDate,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNewWeekError(data.error || '週間シフトの作成に失敗しました。');
        return;
      }

      setShowNewWeekModal(false);
      setNewWeekError('');
      if (data.copyResult?.message) {
        showToast(data.copyResult.message);
      }
      await loadScheduleData(newWeekMonday);
    } finally {
      setCreatingWeek(false);
    }
  };

  const executeDeleteWeek = async (confirmAdjustingDelete: boolean) => {
    if (!currentSchedule) return;
    setDeletingWeek(true);
    try {
      const targetRange = `${currentSchedule.weekStartDate}〜${currentSchedule.weekEndDate}`;
      const res = await fetch('/api/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'delete_week',
          scheduleId: currentSchedule.id,
          confirmAdjustingDelete,
        }),
      });
      const data = await res.json();
      if (res.status === 409 && data.conflict) {
        setShowDeleteWeekConfirm(false);
        await presentConflict(
          data.conflict as ConflictPayloadClient,
          async () => {
            await executeDeleteWeek(true);
          }
        );
        return;
      }
      if (!res.ok) {
        showToast(`⚠️ ${data.error || '週間シフトの削除に失敗しました。'}`);
        return;
      }
      setShowDeleteWeekConfirm(false);
      resetTracker();
      showToast(
        `週間シフト表（${targetRange}）を削除済みへ移動しました（上部の「削除済み」から復元可能です）。`
      );
      await loadScheduleData();
    } finally {
      setDeletingWeek(false);
    }
  };

  const handleDeleteCurrentWeek = async () => {
    if (!currentSchedule) return;
    const isAdjustingOrHasUnpublished = Boolean(
      currentSchedule.status === 'ADJUSTING' ||
        currentSchedule.hasUnpublishedAdjustments
    );
    await executeDeleteWeek(isAdjustingOrHasUnpublished);
  };

  const handleRestoreDeletedWeek = async (
    scheduleId: string,
    weekStartDate: string
  ) => {
    const res = await fetch('/api/schedules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'restore_week',
        scheduleId,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(`⚠️ ${data.error || '週間シフトの復元に失敗しました。'}`);
      return;
    }
    setShowDeletedWeeksDialog(false);
    showToast(`週間シフト表（${weekStartDate}〜）を復元しました。`);
    await loadScheduleData(weekStartDate);
  };

  const handlePurgeDeletedWeek = async (
    scheduleId: string,
    weekStartDate: string
  ) => {
    const res = await fetch('/api/schedules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'purge_deleted_week',
        scheduleId,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(`⚠️ ${data.error || '完全削除に失敗しました。'}`);
      return;
    }
    showToast(`削除済みの週間シフト表（${weekStartDate}〜）を完全に消去しました。`);
    await loadScheduleData(currentSchedule?.weekStartDate, { silent: true });
  };

  const handleSlotChange = async (
    employeeId: string,
    dayOfWeek: number,
    slotIndex: number,
    genbaShiftId: string,
    assignmentId: string | null,
    deleteMode?: 'DELETE_COMPLETELY' | 'RESTORE_TO_ORIGINAL',
    override?: { baseRevision: number; expectedAssignmentId: string | null }
  ): Promise<boolean> => {
    if (!currentSchedule) return false;

    const cellKey = `${employeeId}_${dayOfWeek}`;
    const retryThisChange = async () => {
      await handleSlotChange(
        employeeId,
        dayOfWeek,
        slotIndex,
        genbaShiftId,
        assignmentId,
        deleteMode,
        override
      );
    };

    writeTracker.beginWrite();
    try {
      const res = await fetch('/api/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert_slot',
          scheduleId: currentSchedule.id,
          employeeId,
          dayOfWeek,
          slotIndex,
          genbaShiftId: genbaShiftId || null,
          deleteMode,
          baseRevision: override ? override.baseRevision : revisionRef.current,
          expectedAssignmentId: override
            ? override.expectedAssignmentId
            : assignmentId,
        }),
      });
      const data = await res.json();

      if (res.status === 409 && data.conflict) {
        writeTracker.markWriteSaved();
        const payload = data.conflict as ConflictPayloadClient;
        await presentConflict(payload, async () => {
          const ok = await handleSlotChange(
            employeeId,
            dayOfWeek,
            slotIndex,
            genbaShiftId,
            assignmentId,
            deleteMode,
            {
              baseRevision: payload.currentRevision,
              expectedAssignmentId:
                payload.resolvedAssignmentId !== undefined
                  ? payload.resolvedAssignmentId
                  : assignmentId,
            }
          );
          if (ok) {
            showToast('最新の状態を確認のうえ、変更を反映しました。');
          }
        });
        return false;
      }

      if (!res.ok) {
        const msg = data.error || 'シフトの保存に失敗しました。';
        if (data.code === 'PAST_WEEK_READONLY') {
          resetTracker();
          showToast(`🔒 ${msg}`);
          await loadScheduleData(currentSchedule.weekStartDate, {
            silent: true,
          });
          return false;
        }
        writeTracker.markWriteError(msg, retryThisChange);
        showToast(`⚠️ ${msg}`);
        return false;
      }

      writeTracker.markWriteSaved();

      if (typeof data.revision === 'number') {
        revisionRef.current = Math.max(revisionRef.current, data.revision);
      }

      setExtraSlotCounts((prev) => {
        const next = { ...prev };
        delete next[cellKey];
        return next;
      });

      await loadScheduleData(currentSchedule.weekStartDate, { silent: true });
      return true;
    } catch {
      const msg =
        '通信エラーのため変更を保存できませんでした。右上の「再試行」を押してください。';
      writeTracker.markWriteError(msg, retryThisChange);
      showToast(`⚠️ ${msg}`);
      return false;
    }
  };

  const handleConfirmDeleteHandoverSlot = async (
    mode: 'DELETE_COMPLETELY' | 'RESTORE_TO_ORIGINAL'
  ) => {
    if (!deleteHandoverSlotTarget) return;
    const target = deleteHandoverSlotTarget;
    setProcessingDeleteHandover(true);
    try {
      const ok = await handleSlotChange(
        target.employeeId,
        target.dayOfWeek,
        target.slotIndex,
        '',
        target.assignmentId,
        mode
      );
      if (ok) {
        showToast(
          mode === 'RESTORE_TO_ORIGINAL'
            ? `「${target.shiftCodeName}」を元担当者（${target.replacedFromEmployeeName}）へ戻しました。`
            : `「${target.shiftCodeName}」を完全に削除しました。`
        );
      }
      setDeleteHandoverSlotTarget(null);
    } finally {
      setProcessingDeleteHandover(false);
    }
  };

  const handleToggleStatus = async (
    newStatus: 'DRAFT' | 'PUBLISHED' | 'ADJUSTING',
    opts?: { confirmPublish?: boolean; expectedRevision?: number }
  ) => {
    if (!currentSchedule) return;
    const prevStatus = currentSchedule.status;
    const res = await fetch('/api/schedules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update_status',
        scheduleId: currentSchedule.id,
        status: newStatus,
        confirmPublish: opts?.confirmPublish,
        expectedRevision: opts?.expectedRevision,
      }),
    });
    const data = await res.json();

    if (res.status === 409 && data.publishSummary && data.conflict) {
      setPublishConfirm({
        summary: data.publishSummary as PublishSummaryRow[],
        currentRevision: (data.conflict as ConflictPayloadClient)
          .currentRevision,
      });
      return;
    }

    if (res.status === 409 && data.conflict) {
      await presentConflict(data.conflict as ConflictPayloadClient);
      return;
    }

    if (!res.ok) {
      showToast(`⚠️ ${data.error || 'ステータスの変更に失敗しました。'}`);
      return;
    }

    setPublishConfirm(null);
    if (newStatus === 'PUBLISHED') {
      resetTracker();
    }

    if (data.alreadyAdjusting) {
      showToast(
        '他の担当者もこのシフト表を調整中です。共通の調整セッションに参加しました。'
      );
    } else if (data.alreadyPublished) {
      showToast('このシフト表は既に他の担当者によって公開されています。');
    } else {
      showToast(
        newStatus === 'PUBLISHED'
          ? prevStatus === 'ADJUSTING'
            ? '調整内容を確定し、シフト表を公開しました。'
            : 'シフト表を公開しました。'
          : newStatus === 'ADJUSTING'
            ? 'シフト表を「調整中」に切り替えました（公開確定するまで一般スタッフには反映されません）。'
            : 'シフト表を下書きに戻しました。'
      );
    }
    await loadScheduleData(currentSchedule.weekStartDate, { silent: true });
  };

  const handleConfirmPublish = async () => {
    if (!publishConfirm) return;
    setProcessingPublish(true);
    try {
      await handleToggleStatus('PUBLISHED', {
        confirmPublish: true,
        expectedRevision: publishConfirm.currentRevision,
      });
    } finally {
      setProcessingPublish(false);
    }
  };

  const handleSaveAndExitAdjustments = async () => {
    setProcessingCancelAdjust(true);
    try {
      setShowCancelAdjustConfirm(false);
      await handleToggleStatus('PUBLISHED');
    } finally {
      setProcessingCancelAdjust(false);
    }
  };

  const handleDiscardAdjustments = async () => {
    if (!currentSchedule) return;
    setProcessingCancelAdjust(true);
    try {
      const res = await fetch('/api/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'discard_adjustments',
          scheduleId: currentSchedule.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(`⚠️ ${data.error || '調整モードの終了に失敗しました。'}`);
        return;
      }
      setShowCancelAdjustConfirm(false);
      resetTracker();

      const keptCells = (data.keptCells || []) as {
        employeeName: string;
        dayLabel: string;
      }[];
      if (keptCells.length > 0) {
        const preview = keptCells
          .slice(0, 3)
          .map((c) => `${c.employeeName}（${c.dayLabel}）`)
          .join('、');
        const suffix = keptCells.length > 3 ? `ほか${keptCells.length - 3}件` : '';
        showToast(
          `自分の変更を元に戻して終了しました（※${keptCells.length}件は他の担当者も変更しているため保持されました：${preview}${suffix}）。`
        );
      } else if (data.closedSession) {
        showToast('変更内容を破棄し、シフト調整モードを終了しました。');
      } else {
        showToast(
          'あなたの変更分のみ元に戻し、調整モードを終了しました（他の担当者は調整を継続中です）。'
        );
      }
      await loadScheduleData(currentSchedule.weekStartDate, { silent: true });
    } finally {
      setProcessingCancelAdjust(false);
    }
  };

  const handleRemoveParticipant = async (targetUserId: string) => {
    if (!currentSchedule) return;
    const res = await fetch('/api/schedules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'remove_participant',
        scheduleId: currentSchedule.id,
        targetUserId,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(`⚠️ ${data.error || '参加者の解除に失敗しました。'}`);
      return;
    }

    const name = data.removedUserName || '対象担当者';
    const keptCells = (data.keptCells || []) as {
      employeeName: string;
      dayLabel: string;
    }[];
    if (data.closedSession) {
      setShowParticipantsDialog(false);
      showToast(
        `「${name}」さんを解除し、未公開の変更を元に戻して公開中へ戻しました。`
      );
    } else if (keptCells.length > 0) {
      showToast(
        `「${name}」さんを解除し変更を戻しました（※他者と共通の${keptCells.length}枠は保持されました）。`
      );
    } else {
      showToast(`「${name}」さんを調整セッションから解除し、変更分を元に戻しました。`);
    }
    await loadScheduleData(currentSchedule.weekStartDate, { silent: true });
  };

  const handleProceedConflict = async () => {
    if (!conflictDialog?.onConfirm) return;
    const proceed = conflictDialog.onConfirm;
    setProcessingConflict(true);
    try {
      setConflictDialog(null);
      await proceed();
    } finally {
      setProcessingConflict(false);
    }
  };

  const openHandoverModal = (
    employee: EmployeeRecord,
    dayOfWeek: number,
    dayAssignments: AssignmentRecord[]
  ) => {
    const initMap: Record<string, string> = {};
    for (const a of dayAssignments) {
      initMap[a.id] = '';
    }
    setHandoverTransfers(initMap);
    setHandoverReason(`${employee.fullName} 急遽欠勤のため日程調整`);
    setHandoverTarget({ employee, dayOfWeek, dayAssignments });
  };

  const submitHandover = async (override?: { baseRevision: number }) => {
    if (!currentSchedule || !handoverTarget) return;
    const target = handoverTarget;

    const transfers = target.dayAssignments.map((a) => ({
      assignmentId: a.id,
      toEmployeeId: handoverTransfers[a.id] || null,
    }));

    const retryHandover = async () => {
      await submitHandover(override);
    };

    writeTracker.beginWrite();
    try {
      const res = await fetch('/api/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'handover_shifts',
          scheduleId: currentSchedule.id,
          fromEmployeeId: target.employee.id,
          dayOfWeek: target.dayOfWeek,
          reason: handoverReason,
          transfers,
          baseRevision: override ? override.baseRevision : revisionRef.current,
        }),
      });
      const data = await res.json();

      if (res.status === 409 && data.conflict) {
        writeTracker.markWriteSaved();
        const payload = data.conflict as ConflictPayloadClient;
        const formOutdated = payload.hardBlocks.some(
          (h) =>
            h.code === 'SLOT_ALREADY_DELETED' ||
            h.code === 'SCHEDULE_ALREADY_PUBLISHED' ||
            h.code === 'NOT_PARTICIPANT'
        );
        if (formOutdated) {
          setHandoverTarget(null);
        }
        await presentConflict(payload, async () => {
          await submitHandover({ baseRevision: payload.currentRevision });
        });
        return;
      }

      if (!res.ok) {
        const msg = data.error || '日程調整処理に失敗しました。';
        if (data.code === 'PAST_WEEK_READONLY') {
          resetTracker();
          setHandoverTarget(null);
          showToast(`🔒 ${msg}`);
          await loadScheduleData(currentSchedule.weekStartDate, {
            silent: true,
          });
          return;
        }
        writeTracker.markWriteError(msg, retryHandover);
        showToast(`⚠️ ${msg}`);
        return;
      }

      writeTracker.markWriteSaved();

      if (typeof data.revision === 'number') {
        revisionRef.current = Math.max(revisionRef.current, data.revision);
      }
      setHandoverTarget(null);
      showToast(`${target.employee.fullName} の日程調整を完了しました。`);
      await loadScheduleData(currentSchedule.weekStartDate, { silent: true });
    } catch {
      const msg =
        '通信エラーのため日程調整を保存できませんでした。「再試行」を押してください。';
      writeTracker.markWriteError(msg, retryHandover);
      showToast(`⚠️ ${msg}`);
    }
  };

  const handleExecuteHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSchedule || !handoverTarget) return;

    setSubmittingHandover(true);
    try {
      await submitHandover();
    } finally {
      setSubmittingHandover(false);
    }
  };

  const handlePrintA4Landscape = () => {
    window.print();
  };

  if (loadError && !currentUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FCFDFF] px-4">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200/80 bg-white p-6 text-center shadow-xs">
          <AlertTriangle className="mx-auto h-9 w-9 text-amber-500" />
          <p className="mt-3 text-sm font-bold text-slate-700">{loadError}</p>
          <button
            type="button"
            onClick={() => void loadScheduleData()}
            className="mt-4 inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/90 px-4 py-2 text-sm font-bold text-indigo-700 hover:bg-indigo-100/80"
          >
            <RefreshCw className="h-4 w-4" />
            <span>再読み込み</span>
          </button>
        </div>
      </div>
    );
  }

  if (!currentUser || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-base font-medium text-slate-500">
        読み込み中...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FCFDFF]">
      <AppHeader user={currentUser} />

      {isMobileLayout ? (
        <MobileScheduleWorkspace
          currentUser={currentUser}
          schedules={schedules}
          currentSchedule={currentSchedule}
          employees={employees}
          genbas={genbas}
          evaluations={evaluations}
          holidays={holidays}
          config={config}
          todayJst={serverTodayJst}
          todayDayOfWeek={todayDayOfWeek}
          myEmployeeId={myEmployeeId}
          canViewAllShiftHours={canViewAllShiftHours}
          shortageSlotCount={shortageSlotCount}
          onSelectWeek={(w) => loadScheduleData(w)}
          onSilentReload={(w) => loadScheduleData(w, { silent: true })}
        />
      ) : (
        <>
          <main className="print-container mx-auto w-full max-w-[2560px] px-4 py-5 sm:px-6">
        {!isNormalStaff && currentSchedule && (
          <PrintScheduleView
            currentSchedule={currentSchedule}
            employees={employees}
            currentUserName={currentUser.name}
            holidays={holidays}
          />
        )}

        {/* Top Bar: Week Picker + Unified Mode Switcher + View Switcher + Actions */}
        <div className="no-print mb-3.5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/65 bg-white px-4 py-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
          {/* Left: Week Selector & Unified Status/Mode Control */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Cluster 1: Week Picker + Week Create / Soft-Delete / Restore */}
            <div className="flex items-center gap-1.5">
              <div className="relative flex items-center">
                <CalendarDays className="pointer-events-none absolute left-3 h-4 w-4 text-indigo-400" />
                <select
                  value={currentSchedule?.weekStartDate || ''}
                  onChange={(e) => loadScheduleData(e.target.value)}
                  className="w-[330px] shrink-0 rounded-xl border border-slate-200/90 bg-[#FCFDFF] py-2 pl-9 pr-8 text-sm font-semibold text-slate-700 tabular-nums hover:border-indigo-200 focus:border-indigo-400 focus:bg-white focus:outline-none transition-colors"
                >
                  {schedules.map((s) => {
                    const past =
                      s.isPastWeek ||
                      isPastScheduleWeek(s.weekEndDate, serverTodayJst);
                    return (
                      <option key={s.id} value={s.weekStartDate}>
                        {s.weekStartDate.replace(/-/g, '/')} 〜{' '}
                        {s.weekEndDate.replace(/-/g, '/')}
                        {past
                          ? '（過去）'
                          : s.status === 'DRAFT'
                            ? '（下書き）'
                            : s.status === 'ADJUSTING'
                              ? '（調整中）'
                              : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              {isScheduleCreator && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setNewWeekError('');
                      setShowNewWeekModal(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:border-indigo-200 hover:bg-indigo-50/60 hover:text-indigo-700 transition-colors whitespace-nowrap"
                    title="新しい週のシフト表を作成"
                  >
                    <Plus className="h-4 w-4 text-indigo-600" />
                    <span>週作成</span>
                  </button>
                  {currentSchedule && !isPastCurrentSchedule && (
                    <button
                      type="button"
                      onClick={() => setShowDeleteWeekConfirm(true)}
                      className="inline-flex items-center justify-center rounded-xl border border-transparent p-2 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                      title="現在表示中の週間シフト表を削除（復元可能）"
                      aria-label="現在表示中の週間シフト表を削除"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                  {deletedSchedules.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowDeletedWeeksDialog(true)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-bold text-slate-600 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 transition-colors whitespace-nowrap tabular-nums"
                      title="削除済みの週間シフト表を確認・復元します"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>削除済み ({deletedSchedules.length})</span>
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Cluster 2: Distinct Action Button (hidden for past weeks) */}
            {currentSchedule &&
              !isPastCurrentSchedule &&
              (hasEditPermission || isScheduleCreator) && (
              <>
                <div
                  className="hidden h-6 w-px bg-slate-200 sm:block"
                  aria-hidden="true"
                />

                {currentSchedule.status === 'DRAFT' && isScheduleCreator && (
                  <button
                    type="button"
                    onClick={() => handleToggleStatus('PUBLISHED')}
                    className="inline-flex min-w-[128px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-bold text-emerald-700 shadow-2xs hover:border-emerald-300 hover:bg-emerald-100/80 active:scale-[0.99] transition-all whitespace-nowrap"
                    title="下書きのシフト表を全員へ公開します"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>公開する</span>
                  </button>
                )}

                {currentSchedule.status === 'PUBLISHED' &&
                  hasEditPermission && (
                    <button
                      type="button"
                      onClick={() => handleToggleStatus('ADJUSTING')}
                      className="inline-flex min-w-[128px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 active:scale-[0.99] transition-all whitespace-nowrap"
                      title={
                        currentSchedule.hasUnpublishedAdjustments
                          ? '他の担当者が調整中のシフト表へ一緒に参加して編集します'
                          : '閲覧者の表示を保ったままシフトの調整・変更を開始します'
                      }
                    >
                      <ArrowRightLeft className="h-4 w-4" />
                      <span>
                        {currentSchedule.hasUnpublishedAdjustments
                          ? '調整に参加'
                          : 'シフト調整'}
                      </span>
                    </button>
                  )}

                {currentSchedule.status === 'ADJUSTING' &&
                  hasEditPermission && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleStatus('PUBLISHED')}
                        className="inline-flex min-w-[128px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-bold text-emerald-700 shadow-2xs hover:border-emerald-300 hover:bg-emerald-100/80 active:scale-[0.99] transition-all whitespace-nowrap"
                        title="調整内容を確定し、全員へ公開します"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        <span>公開確定</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowCancelAdjustConfirm(true)}
                        className="inline-flex min-w-[116px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2 text-sm font-bold text-slate-700 shadow-2xs hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 active:scale-[0.99] transition-all whitespace-nowrap"
                        title="シフト調整モードを終了します（公開確定するか自分の変更を戻すかを選択できます）"
                      >
                        <X className="h-4 w-4" />
                        <span>キャンセル</span>
                      </button>
                    </div>
                  )}
              </>
            )}
          </div>

          {/* Right: View Switcher & Tools */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center rounded-xl border border-slate-200/65 bg-[#F9FBFE] p-1 text-sm">
              <button
                type="button"
                onClick={() => setViewMode('GRID')}
                className={`flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 font-semibold transition-all whitespace-nowrap ${
                  effectiveViewMode === 'GRID'
                    ? 'border-indigo-200/70 bg-white text-indigo-700 shadow-2xs'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
                <span>シフト表</span>
              </button>
              {!isNormalStaff && (
                <button
                  type="button"
                  onClick={() => setViewMode('HEADCOUNT')}
                  className={`flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 font-semibold transition-all whitespace-nowrap ${
                    effectiveViewMode === 'HEADCOUNT'
                      ? 'border-indigo-200/70 bg-white text-indigo-700 shadow-2xs'
                      : 'border-transparent text-slate-500 hover:text-slate-700'
                  }`}
                >
                  <Users className="h-4 w-4" />
                  <span>現場定員</span>
                  {shortageSlotCount > 0 && (
                    <span className="rounded-full border border-rose-200 bg-rose-50 px-1.5 py-0.2 text-xs font-bold text-rose-600 tabular-nums">
                      {shortageSlotCount}
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewMode('ROSTER')}
                className={`flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 font-semibold transition-all whitespace-nowrap ${
                  effectiveViewMode === 'ROSTER'
                    ? 'border-indigo-200/70 bg-white text-indigo-700 shadow-2xs'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                <Building2 className="h-4 w-4" />
                <span>現場別メンバー</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('MOBILE')}
                className={`flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 font-semibold transition-all whitespace-nowrap ${
                  effectiveViewMode === 'MOBILE'
                    ? 'border-indigo-200/70 bg-white text-indigo-700 shadow-2xs'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                <Smartphone className="h-4 w-4" />
                <span>カード表示</span>
              </button>
            </div>

            {!isNormalStaff && (
              <>
                <button
                  type="button"
                  onClick={() => setShowChangeLogModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200/75 bg-sky-50/60 px-3.5 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-50 whitespace-nowrap tabular-nums"
                >
                  <History className="h-4 w-4" />
                  <span>履歴 ({currentSchedule?.changeLogs.length || 0})</span>
                </button>

                <button
                  type="button"
                  onClick={handlePrintA4Landscape}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2 text-sm font-semibold text-slate-600 hover:bg-[#F8FAFC] hover:text-slate-700 whitespace-nowrap"
                >
                  <Printer className="h-4 w-4 text-indigo-400" />
                  <span>印刷 / PDF</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Filter Bar */}
        <div className="no-print mb-3.5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/65 bg-white px-4 py-3 shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="氏名・社員番号で検索..."
                className="w-full rounded-xl border border-slate-200/90 bg-[#FCFDFF] py-1.5 pl-9 pr-3 text-sm text-slate-700 focus:border-indigo-400 focus:bg-white focus:outline-none"
              />
            </div>

            <select
              value={managerFilter}
              onChange={(e) => setManagerFilter(e.target.value)}
              className="rounded-xl border border-slate-200/90 bg-[#FCFDFF] px-3 py-1.5 text-sm font-medium text-slate-700"
            >
              <option value="ALL">マネージャー：全員</option>
              {managers.map((m) => (
                <option key={m} value={m}>
                  マネージャー：{m}
                </option>
              ))}
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-xl border border-slate-200/90 bg-[#FCFDFF] px-3 py-1.5 text-sm font-medium text-slate-700"
            >
              <option value="ALL">区分：すべて</option>
              <option value="TOKUTEI">特定技能のみ</option>
              <option value="TRAINEE">技能実習生のみ</option>
            </select>

            {!isNormalStaff && (
              <button
                type="button"
                onClick={() => setShowAdvancedSearch((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap ${
                  showAdvancedSearch || availDayOfWeek !== null
                    ? 'border-indigo-200 bg-indigo-50/80 text-indigo-700'
                    : 'border-slate-200/90 bg-white text-indigo-600 hover:bg-indigo-50/50'
                }`}
              >
                <Clock className="h-4 w-4" />
                <span>空きスタッフ検索（詳細）</span>
                {availDayOfWeek !== null && (
                  <span className="rounded-full border border-indigo-200 bg-white px-1.5 py-0.2 text-[11px] font-bold text-indigo-600 tabular-nums">
                    検索中
                  </span>
                )}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-sm">
            {[
              { key: 'ALL', label: `全員 (${employees.length})`, show: true },
              {
                key: 'CHANGED_ONLY',
                label: `🔄 引継・変更 (${changedEmployeeIds.size})`,
                show: true,
              },
              {
                key: 'ALERT_ONLY',
                label: '⚠️ 残業・注意',
                show: canViewAllShiftHours,
              },
              {
                key: 'AVAILABLE_ONLY',
                label: '空きあり (<40h)',
                show: canViewAllShiftHours,
              },
            ]
              .filter((f) => f.show)
              .map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() =>
                    setQuickFilter(
                      f.key as
                        | 'ALL'
                        | 'CHANGED_ONLY'
                        | 'ALERT_ONLY'
                        | 'AVAILABLE_ONLY'
                    )
                  }
                  className={`rounded-xl border px-3 py-1.5 text-sm font-semibold transition-colors whitespace-nowrap tabular-nums ${
                    quickFilter === f.key
                      ? 'border-indigo-200/80 bg-indigo-50/80 text-indigo-700'
                      : 'border-slate-200/70 bg-[#F9FBFE] text-slate-500 hover:bg-slate-100/60 hover:text-slate-700'
                  }`}
                >
                  {f.label}
                </button>
              ))}
          </div>
        </div>

        {/* Quick Availability Search Bar */}
        {!isNormalStaff &&
          currentSchedule &&
          (showAdvancedSearch || availDayOfWeek !== null) && (
          <div className="no-print mb-3 rounded-2xl border border-indigo-200/70 bg-white px-4 py-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5 text-sm font-extrabold text-indigo-800 whitespace-nowrap">
                  <Clock className="h-4 w-4 text-indigo-500" />
                  <span>空きスタッフ検索：</span>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-500 whitespace-nowrap">
                    対象日：
                  </span>
                  <input
                    type="date"
                    value={availDateInput}
                    onChange={(e) => handlePickAvailDate(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-[#FAFCFF] px-3 py-1.5 text-sm font-bold text-slate-800 tabular-nums focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                  {availDayOfWeek !== null && (
                    <span
                      className={`rounded-lg border px-2.5 py-1 text-xs font-extrabold tabular-nums whitespace-nowrap ${
                        availDayOfWeek === 7 ||
                        Boolean(availDateInput && holidays[availDateInput])
                          ? 'border-rose-200 bg-rose-50 text-rose-700'
                          : availDayOfWeek === 6
                            ? 'border-sky-200 bg-sky-50 text-sky-700'
                            : 'border-indigo-200 bg-indigo-50 text-indigo-700'
                      }`}
                    >
                      {availDateInput
                        ? formatWeekdayWithDate(
                            WEEKDAYS.find((w) => w.day === availDayOfWeek)
                              ?.label || '',
                            availDateInput
                          )
                        : `${WEEKDAYS.find((w) => w.day === availDayOfWeek)?.label}曜`}
                      {availDateInput && holidays[availDateInput]
                        ? `・${HOLIDAY_BADGE_LABEL}`
                        : ''}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-500 whitespace-nowrap">
                    時間帯：
                  </span>
                  <input
                    type="time"
                    value={availStartTime}
                    onChange={(e) => setAvailStartTime(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-[#FAFCFF] px-2.5 py-1.5 text-sm font-bold text-slate-800 tabular-nums focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                  <span className="font-bold text-slate-400">〜</span>
                  <input
                    type="time"
                    value={availEndTime}
                    onChange={(e) => setAvailEndTime(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-[#FAFCFF] px-2.5 py-1.5 text-sm font-bold text-slate-800 tabular-nums focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setAvailStartTime('');
                      setAvailEndTime('');
                    }}
                    className={`rounded-lg border px-2.5 py-1 font-bold transition-colors ${
                      !availStartTime && !availEndTime
                        ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200/80 bg-[#F8FAFC] text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    終日
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAvailStartTime('06:00');
                      setAvailEndTime('12:00');
                    }}
                    className={`rounded-lg border px-2.5 py-1 font-bold transition-colors ${
                      availStartTime === '06:00' && availEndTime === '12:00'
                        ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200/80 bg-[#F8FAFC] text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    午前 (6〜12時)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAvailStartTime('13:00');
                      setAvailEndTime('18:00');
                    }}
                    className={`rounded-lg border px-2.5 py-1 font-bold transition-colors ${
                      availStartTime === '13:00' && availEndTime === '18:00'
                        ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200/80 bg-[#F8FAFC] text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    午後 (13〜18時)
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {availDayOfWeek !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setAvailDayOfWeek(null);
                      setAvailDateInput('');
                      setAvailStartTime('');
                      setAvailEndTime('');
                      setSortMode('DEFAULT');
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 whitespace-nowrap"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>検索解除</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowAdvancedSearch(false)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-200 whitespace-nowrap"
                >
                  <span>閉じる</span>
                </button>
              </div>
            </div>

            {availDayOfWeek !== null && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-extrabold text-slate-800 tabular-nums">
                    🔍 検索結果（{filteredEmployees.length}名）：
                  </span>
                  <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-bold text-emerald-800 tabular-nums">
                    🟢 終日空き：
                    {
                      filteredEmployees.filter(
                        (e) =>
                          availabilityByEmployee[e.id]?.status ===
                          'FREE_ALL_DAY'
                      ).length
                    }
                    名
                  </span>
                  {availStartTime && availEndTime && (
                    <span className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 font-bold text-sky-800 tabular-nums">
                      🔵 時間帯空き（{availStartTime}〜{availEndTime}）：
                      {
                        filteredEmployees.filter(
                          (e) =>
                            availabilityByEmployee[e.id]?.status ===
                            'FREE_TIME_RANGE'
                        ).length
                      }
                      名
                    </span>
                  )}
                  <span className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 font-bold text-amber-900 tabular-nums">
                    🟡 要時間確認（時間未設定の現場あり）：
                    {
                      filteredEmployees.filter(
                        (e) =>
                          availabilityByEmployee[e.id]?.status ===
                          'NEEDS_TIME_CONFIRM'
                      ).length
                    }
                    名
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="no-print">
          {!currentSchedule ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-14 text-center shadow-xs">
              <CalendarDays className="mx-auto h-12 w-12 text-slate-300" />
              <h2 className="mt-4 text-lg font-bold text-slate-800">
                シフト表がまだありません
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                {isScheduleCreator
                  ? '上の「＋ 週作成」ボタンから新しい週のシフト表を作成してください。'
                  : '管理者がシフト表を公開するまでお待ちください。'}
              </p>
            </div>
          ) : effectiveViewMode === 'GRID' ? (
            <div className="relative overflow-hidden rounded-2xl border border-slate-200/65 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
              {/* Subbar: Left = 並び順, Center = 状態ラベル + 参加中チップ + 保存状態, Right = 横スクロール */}
              <div className="no-print relative flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/60 bg-[#F9FBFE] px-4 py-2.5">
                {!isNormalStaff ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">
                      並び順：
                    </span>
                    <select
                      value={sortMode}
                      onChange={(e) =>
                        setSortMode(e.target.value as 'PRIORITY' | 'DEFAULT')
                      }
                      className="rounded-lg border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 focus:border-indigo-400 focus:outline-none"
                    >
                      <option value="DEFAULT">社員番号・標準順</option>
                      {canViewAllShiftHours && (
                        <option value="PRIORITY">
                          空き時間（多→少）・残業時間（少→多）
                        </option>
                      )}
                    </select>
                  </div>
                ) : (
                  <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">
                    週間シフト一覧
                  </span>
                )}

                {/* Centered Status Area (過去のシフト / 公開中 / 公開中（未公開の調整あり） / 調整中 / 下書き) */}
                {currentSchedule && (hasEditPermission || isScheduleCreator) && (
                  <div className="flex flex-wrap items-center justify-center gap-2 lg:absolute lg:left-1/2 lg:-translate-x-1/2">
                    {isPastCurrentSchedule ? (
                      <span
                        className="inline-flex min-w-[92px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1 text-xs font-extrabold text-slate-600 shadow-2xs whitespace-nowrap"
                        title="過去の週間シフト表は閲覧・印刷のみ可能です（編集・変更はできません）"
                      >
                        <Lock
                          className="h-3.5 w-3.5 text-slate-500"
                          aria-hidden="true"
                        />
                        <span>過去のシフト（閲覧専用）</span>
                      </span>
                    ) : (
                      <>
                        {currentSchedule.status === 'PUBLISHED' && (
                          <>
                            <span className="inline-flex min-w-[92px] items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3.5 py-1 text-xs font-extrabold text-emerald-700 shadow-2xs whitespace-nowrap">
                              <span className="h-2 w-2 rounded-full bg-emerald-500" />
                              <span>
                                {currentSchedule.hasUnpublishedAdjustments
                                  ? '公開中（未公開の調整あり）'
                                  : '公開中'}
                              </span>
                            </span>

                            {currentSchedule.hasUnpublishedAdjustments &&
                              effectiveParticipants.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setShowParticipantsDialog(true)}
                                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-extrabold shadow-2xs transition-colors whitespace-nowrap tabular-nums ${
                                    hasStaleParticipants
                                      ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                      : 'border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100'
                                  }`}
                                  title="クリックして調整中の担当者一覧・最終操作を確認します"
                                >
                                  <Users className="h-3.5 w-3.5" />
                                  <span>
                                    参加中 {effectiveParticipants.length}名
                                  </span>
                                  {hasStaleParticipants && (
                                    <span className="rounded bg-amber-200/80 px-1 text-[10px] font-extrabold text-amber-950">
                                      ⚠放置あり
                                    </span>
                                  )}
                                </button>
                              )}
                          </>
                        )}

                        {currentSchedule.status === 'ADJUSTING' && (
                          <>
                            <span
                              className="inline-flex min-w-[92px] items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-white px-3.5 py-1 text-xs font-extrabold text-sky-700 shadow-2xs whitespace-nowrap"
                              title="公開確定するまで一般スタッフの画面には反映されません"
                            >
                              <span className="h-2 w-2 animate-pulse rounded-full bg-sky-500" />
                              <span>調整中</span>
                            </span>

                            <button
                              type="button"
                              onClick={() => setShowParticipantsDialog(true)}
                              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-extrabold shadow-2xs transition-colors whitespace-nowrap tabular-nums ${
                                hasStaleParticipants
                                  ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                  : 'border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100'
                              }`}
                              title="クリックして調整セッションの参加者・最終操作・変更件数を確認します"
                            >
                              <Users className="h-3.5 w-3.5" />
                              <span>
                                参加中{' '}
                                {Math.max(1, effectiveParticipants.length)}名
                              </span>
                              {hasStaleParticipants && (
                                <span className="rounded bg-amber-200/80 px-1 text-[10px] font-extrabold text-amber-950">
                                  ⚠放置あり
                                </span>
                              )}
                            </button>

                            <SaveStatusIndicator
                              status={writeTracker.status}
                              lastSavedAt={writeTracker.lastSavedAt}
                              errorMessage={writeTracker.errorMessage}
                              canRetry={writeTracker.canRetry}
                              onRetry={writeTracker.retryLastFailed}
                            />
                          </>
                        )}

                        {currentSchedule.status === 'DRAFT' && (
                          <>
                            <span className="inline-flex min-w-[92px] items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-white px-3.5 py-1 text-xs font-extrabold text-amber-700 shadow-2xs whitespace-nowrap">
                              <span className="h-2 w-2 rounded-full bg-amber-500" />
                              <span>下書き</span>
                            </span>

                            {activeEditors.length > 0 && (
                              <span
                                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-900 whitespace-nowrap tabular-nums"
                                title={`現在画面を開いて編集中：${activeEditors
                                  .map((e) =>
                                    e.userId === currentUser.id
                                      ? `${e.userName}（自分）`
                                      : e.userName
                                  )
                                  .join('、')}`}
                              >
                                <Users className="h-3.5 w-3.5" />
                                <span>編集中 {activeEditors.length}名</span>
                              </span>
                            )}

                            {isScheduleCreator && (
                              <SaveStatusIndicator
                                status={writeTracker.status}
                                lastSavedAt={writeTracker.lastSavedAt}
                                errorMessage={writeTracker.errorMessage}
                                canRetry={writeTracker.canRetry}
                                onRetry={writeTracker.retryLastFailed}
                              />
                            )}
                          </>
                        )}
                      </>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-500">
                    横スクロール：
                  </span>
                  <button
                    type="button"
                    disabled={!canScrollLeft}
                    onClick={() => scrollHorizontalBy(-490)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 disabled:opacity-40 transition-colors"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>左へ</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canScrollRight}
                    onClick={() => scrollHorizontalBy(490)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 disabled:opacity-40 transition-colors"
                  >
                    <span>右へ</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Scrollable Schedule Table */}
              <div
                ref={scrollContainerRef}
                tabIndex={0}
                role="region"
                aria-label="週間シフト表"
                onScroll={updateScrollIndicators}
                className="schedule-scroll-container max-h-[calc(100vh-16px)] overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
              >
                <table
                  className={`w-full table-fixed border-separate border-spacing-0 text-left text-sm ${
                    canViewAllShiftHours ? 'min-w-[2115px]' : 'min-w-[1950px]'
                  }`}
                >
                  <colgroup>
                    <col className="w-[235px]" />
                    {WEEKDAYS.map((w) => (
                      <col key={w.day} />
                    ))}
                    {canViewAllShiftHours && <col className="w-[165px]" />}
                  </colgroup>
                  <thead>
                    <tr className="text-slate-600">
                      <th
                        ref={stickyStaffHeaderRef}
                        className="sticky left-0 top-0 z-40 w-[235px] border-b border-r border-slate-200/65 bg-[#F9FBFE] px-4 py-3.5 font-bold sticky-col-shadow sticky-header-shadow whitespace-nowrap"
                      >
                        スタッフ
                      </th>

                      {WEEKDAYS.map((w) => {
                        const dateStr = addDays(
                          currentSchedule.weekStartDate,
                          w.day - 1
                        );
                        const holidayName = holidays[dateStr] || null;
                        const isRedDay = w.day === 7 || Boolean(holidayName);
                        const isToday = dateStr === serverTodayJst;
                        const isSearchedDay = w.day === availDayOfWeek;
                        return (
                          <th
                            key={w.day}
                            ref={(el) => {
                              dayHeaderRefs.current[w.day] = el;
                            }}
                            className={`sticky top-0 z-30 border-b border-r border-slate-200/65 px-3 py-3 text-center font-bold sticky-header-shadow ${
                              isSearchedDay
                                ? 'bg-[#F2FCF7] text-emerald-700'
                                : isRedDay
                                  ? SUNDAY_HEADER_CLASS
                                  : isToday
                                    ? 'bg-[#F3F6FF] text-indigo-700'
                                    : w.headerClass
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-center gap-1.5 tabular-nums">
                              <span className="text-[15px] font-bold whitespace-nowrap">
                                {formatWeekdayWithDate(w.label, dateStr)}
                              </span>
                              {holidayName && (
                                <span className="rounded-full border border-rose-200/90 bg-white/95 px-2 py-0.5 text-[11px] font-bold text-rose-600 whitespace-nowrap">
                                  {HOLIDAY_BADGE_LABEL}
                                </span>
                              )}
                              {isToday && (
                                <span className="rounded-full border border-indigo-200/80 bg-white px-2 py-0.5 text-[11px] font-bold text-indigo-600 whitespace-nowrap">
                                  今日
                                </span>
                              )}
                              {isSearchedDay && (
                                <span className="rounded-full border border-emerald-200/80 bg-white px-2 py-0.5 text-[11px] font-bold text-emerald-600 whitespace-nowrap">
                                  空き検索中
                                </span>
                              )}
                            </div>
                          </th>
                        );
                      })}

                      {canViewAllShiftHours && (
                        <th className="sticky top-0 z-30 w-[165px] border-b border-slate-200/65 bg-[#F9FBFE] px-4 py-3.5 text-left font-bold sticky-header-shadow whitespace-nowrap">
                          週合計 / 状態
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEmployees.map((emp, empIdx) => {
                      const empAssignments = currentSchedule.assignments.filter(
                        (a) => a.employeeId === emp.id
                      );
                      const ev = evaluations[emp.id];
                      const canSeeEmpShiftHours =
                        canViewAllShiftHours ||
                        (Boolean(myEmployeeId) && emp.id === myEmployeeId);

                      const activeLeave = emp.leaves.find(
                        (lv) =>
                          lv.startDate <= currentSchedule.weekEndDate &&
                          lv.endDate >= currentSchedule.weekStartDate
                      );
                      const isOnLeaveThisWeek =
                        emp.status === 'ON_LEAVE' || Boolean(activeLeave);

                      const absentLogsThisWeek =
                        currentSchedule.changeLogs.filter(
                          (lg) =>
                            lg.fromEmployeeId === emp.id &&
                            lg.actionType !== 'REMOVE_SHIFT' &&
                            Boolean(lg.toEmployeeName)
                        );

                      const isEvenRow = empIdx % 2 === 0;
                      const solidRowBg = isOnLeaveThisWeek
                        ? 'bg-[#F8FAFC]'
                        : canViewAllShiftHours &&
                            (ev?.weeklySeverity === 'DANGER' ||
                              (ev?.cumulativeAlerts.some(
                                (c) => c.level === 'DANGER'
                              ) ??
                                false))
                          ? 'bg-[#FFFBFB]'
                          : isEvenRow
                            ? 'bg-white'
                            : 'bg-[#FCFDFF]';

                      const hoverRowBg = isOnLeaveThisWeek
                        ? 'hover:bg-[#F8FAFC]'
                        : 'hover:bg-[#F7FAFF]';

                      const hoverStickyBg = isOnLeaveThisWeek
                        ? 'group-hover:bg-[#F8FAFC]'
                        : 'group-hover:bg-[#F7FAFF]';

                      return (
                        <tr
                          key={emp.id}
                          className={`group ${solidRowBg} align-top ${hoverRowBg} transition-colors`}
                        >
                          <td
                            className={`sticky left-0 z-20 w-[235px] border-b border-r border-slate-200/65 ${solidRowBg} ${hoverStickyBg} px-4 py-3.5 sticky-col-shadow transition-colors`}
                          >
                            <div className="flex min-w-0 flex-col gap-1.5">
                              <div className="flex items-start justify-between gap-2">
                                <span className="min-w-0 flex-1 break-words text-[15px] font-bold leading-snug text-slate-700">
                                  {emp.fullName}
                                </span>
                                <span
                                  className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${
                                    emp.category === 'TOKUTEI'
                                      ? 'border border-indigo-100 bg-indigo-50/60 text-indigo-600'
                                      : 'border border-teal-100 bg-teal-50/60 text-teal-700'
                                  }`}
                                >
                                  {emp.category === 'TOKUTEI' ? '特定' : '実習'}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-slate-400 tabular-nums">
                                <span>#{emp.employeeCode}</span>
                                {emp.managerName && (
                                  <>
                                    <span>•</span>
                                    <span>マネージャー: {emp.managerName}</span>
                                  </>
                                )}
                              </div>

                              {isOnLeaveThisWeek && (
                                <div className="mt-0.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1 text-xs font-semibold text-slate-500">
                                  <CalendarOff className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                  <span className="tabular-nums">
                                    休職中
                                    {activeLeave
                                      ? ` (${formatShortMonthDay(activeLeave.startDate)}〜${formatShortMonthDay(activeLeave.endDate)})`
                                      : ''}
                                  </span>
                                </div>
                              )}

                              {availDayOfWeek !== null &&
                                availabilityByEmployee[emp.id] && (
                                  <div className="mt-1 flex flex-col gap-1">
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-extrabold ${
                                        availabilityByEmployee[emp.id]
                                          .status === 'FREE_ALL_DAY'
                                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                          : availabilityByEmployee[emp.id]
                                                .status === 'FREE_TIME_RANGE'
                                            ? 'border-sky-300 bg-sky-50 text-sky-800'
                                            : 'border-amber-300 bg-amber-50 text-amber-950'
                                      }`}
                                    >
                                      {availabilityByEmployee[emp.id].status ===
                                      'FREE_ALL_DAY'
                                        ? '🟢 終日空き'
                                        : availabilityByEmployee[emp.id]
                                              .status === 'FREE_TIME_RANGE'
                                          ? `🔵 ${availabilityByEmployee[emp.id].badgeLabel}`
                                          : `🟡 ${availabilityByEmployee[emp.id].badgeLabel}`}
                                    </span>

                                    {availabilityByEmployee[emp.id]
                                      .over40hWarning && (
                                      <span className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-0.5 text-xs font-extrabold text-rose-800 tabular-nums">
                                        ⚠️{' '}
                                        {
                                          availabilityByEmployee[emp.id]
                                            .over40hWarning
                                        }
                                      </span>
                                    )}
                                  </div>
                                )}
                            </div>
                          </td>

                          {WEEKDAYS.map((w) => {
                            const daySlots = empAssignments
                              .filter((a) => a.dayOfWeek === w.day)
                              .sort((a, b) => a.slotIndex - b.slotIndex);

                            const cellKey = `${emp.id}_${w.day}`;
                            const hasExtraEmptySlot =
                              (extraSlotCounts[cellKey] || 0) > daySlots.length;

                            const nextSlotIndex =
                              daySlots.length > 0
                                ? Math.max(...daySlots.map((s) => s.slotIndex)) +
                                  1
                                : 1;

                            const renderItems: {
                              slotIndex: number;
                              assignment: AssignmentRecord | null;
                            }[] =
                              daySlots.length === 0
                                ? [{ slotIndex: 1, assignment: null }]
                                : [
                                    ...daySlots.map((s) => ({
                                      slotIndex: s.slotIndex,
                                      assignment: s,
                                    })),
                                    ...(hasExtraEmptySlot
                                      ? [
                                          {
                                            slotIndex: nextSlotIndex,
                                            assignment: null,
                                          },
                                        ]
                                      : []),
                                  ];

                            const assignedShiftIdsToday = new Set(
                              daySlots.map((s) => s.genbaShiftId)
                            );

                            const dayConflictWarnings =
                              ev?.dayConflicts.filter(
                                (c) => c.dayOfWeek === w.day
                              ) || [];

                            const dayAbsentLogs = absentLogsThisWeek.filter(
                              (lg) => lg.dayOfWeek === w.day
                            );

                            const dayDateStr = addDays(
                              currentSchedule.weekStartDate,
                              w.day - 1
                            );
                            const isRedDay =
                              w.day === 7 || Boolean(holidays[dayDateStr]);
                            const isToday = dayDateStr === serverTodayJst;
                            const isSearchedDay = w.day === availDayOfWeek;
                            const dayAvailInfo = isSearchedDay
                              ? availabilityByEmployee[emp.id]
                              : null;

                            return (
                              <td
                                key={w.day}
                                className={`border-b border-r border-slate-200/60 p-2.5 align-top ${
                                  isOnLeaveThisWeek
                                    ? 'bg-[#F8FAFC]'
                                    : isSearchedDay
                                      ? 'bg-emerald-50/20'
                                      : isRedDay
                                        ? 'bg-rose-50/15'
                                        : isToday
                                          ? 'bg-indigo-50/15'
                                          : w.day === 6
                                            ? 'bg-sky-50/15'
                                            : ''
                                }`}
                              >
                                <div className="flex min-w-0 w-full flex-col gap-2">
                                  {dayAvailInfo?.status ===
                                    'NEEDS_TIME_CONFIRM' && (
                                    <div className="rounded-xl border border-amber-200/80 bg-amber-50/80 px-2.5 py-1.5 text-xs font-semibold text-amber-800 break-words [overflow-wrap:anywhere]">
                                      ⚠️ 予定あり（
                                      {dayAvailInfo.untimedShiftNames.join(
                                        '・'
                                      )}
                                      ）※時間未設定のため要時間確認
                                    </div>
                                  )}
                                  {renderItems.map((item) => {
                                    const slotIdx = item.slotIndex;
                                    const currentSlot = item.assignment;

                                    const availableShifts = allShifts.filter(
                                      (sh) =>
                                        sh.id === currentSlot?.genbaShiftId ||
                                        !assignedShiftIdsToday.has(sh.id)
                                    );

                                    if (!currentSlot && !canEdit) {
                                      return daySlots.length === 0 ? (
                                        <div
                                          key={slotIdx}
                                          className="py-2 text-center text-sm text-slate-200"
                                        >
                                          —
                                        </div>
                                      ) : null;
                                    }

                                    return (
                                      <div
                                        key={
                                          currentSlot?.id || `empty_${slotIdx}`
                                        }
                                        className={`rounded-xl border transition-all ${
                                          currentSlot?.replacedFromEmployeeName
                                            ? 'border-sky-200/75 bg-sky-50/50 px-2.5 py-2'
                                            : currentSlot
                                              ? 'border-slate-200/75 bg-white px-2.5 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.02)] hover:border-indigo-200/80'
                                              : isOnLeaveThisWeek
                                                ? 'border-transparent bg-transparent p-1 hover:border-slate-200/80 hover:bg-white'
                                                : 'border-transparent bg-transparent p-1 hover:border-slate-200/80 hover:bg-[#F9FBFE]'
                                        }`}
                                      >
                                        <div className="flex items-start gap-1.5">
                                          {canEdit ? (
                                            <ShiftSlotCombobox
                                              selectedShiftId={
                                                currentSlot?.genbaShiftId || ''
                                              }
                                              selectedShiftLabel={
                                                currentSlot?.genbaShift.codeName
                                              }
                                              selectedGenbaName={
                                                currentSlot?.genbaShift.genba
                                                  .name
                                              }
                                              availableShifts={availableShifts}
                                              showShiftHours={
                                                canSeeEmpShiftHours
                                              }
                                              onSelectShift={(nextShiftId) =>
                                                handleSlotChange(
                                                  emp.id,
                                                  w.day,
                                                  slotIdx,
                                                  nextShiftId,
                                                  currentSlot?.id ?? null
                                                )
                                              }
                                            />
                                          ) : (
                                            <span
                                              title={
                                                currentSlot
                                                  ? `現場：${currentSlot.genbaShift.genba.name}\nシフト：${currentSlot.genbaShift.codeName}`
                                                  : undefined
                                              }
                                              className="min-w-0 flex-1 whitespace-normal break-words [overflow-wrap:anywhere] px-1.5 py-0.5 text-sm font-semibold leading-snug text-slate-700"
                                            >
                                              {currentSlot?.genbaShift.codeName}
                                            </span>
                                          )}

                                          {currentSlot &&
                                            canSeeEmpShiftHours &&
                                            currentSlot.paidHours !== null && (
                                              <span className="mt-0.5 shrink-0 rounded-md border border-slate-200/80 bg-[#F8FAFC] px-1.5 py-0.5 text-xs font-semibold text-slate-600 tabular-nums">
                                                {currentSlot.paidHours}h
                                              </span>
                                            )}

                                          {canEdit &&
                                            (currentSlot ||
                                              (hasExtraEmptySlot &&
                                                !currentSlot)) && (
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  if (currentSlot) {
                                                    if (
                                                      currentSlot.replacedFromEmployeeName
                                                    ) {
                                                      setDeleteHandoverSlotTarget(
                                                        {
                                                          assignmentId:
                                                            currentSlot.id,
                                                          employeeId: emp.id,
                                                          employeeName:
                                                            emp.fullName,
                                                          dayOfWeek: w.day,
                                                          slotIndex: slotIdx,
                                                          shiftCodeName:
                                                            currentSlot
                                                              .genbaShift
                                                              .codeName,
                                                          paidHours:
                                                            currentSlot.paidHours,
                                                          replacedFromEmployeeName:
                                                            currentSlot.replacedFromEmployeeName,
                                                        }
                                                      );
                                                    } else {
                                                      handleSlotChange(
                                                        emp.id,
                                                        w.day,
                                                        slotIdx,
                                                        '',
                                                        currentSlot.id
                                                      );
                                                    }
                                                  } else {
                                                    setExtraSlotCounts(
                                                      (prev) => {
                                                        const next = {
                                                          ...prev,
                                                        };
                                                        delete next[cellKey];
                                                        return next;
                                                      }
                                                    );
                                                  }
                                                }}
                                                className="no-print mt-0.5 shrink-0 rounded-md p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                                title="削除"
                                              >
                                                <X className="h-3.5 w-3.5" />
                                              </button>
                                            )}
                                        </div>

                                        {currentSlot?.replacedFromEmployeeName && (
                                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 rounded-lg border border-sky-200/70 bg-white/90 px-2 py-1 text-xs font-bold text-sky-800 break-words [overflow-wrap:anywhere]">
                                            <span>
                                              🔄{' '}
                                              {
                                                currentSlot.replacedFromEmployeeName
                                              }
                                              より引継
                                            </span>
                                            {currentSlot.updatedByUserName && (
                                              <span className="text-[11px] font-medium text-sky-700">
                                                ({currentSlot.updatedByUserName}
                                                )
                                              </span>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}

                                  {dayAbsentLogs.length > 0 && (
                                    <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-2.5 py-1.5 text-xs font-bold text-amber-800 break-words [overflow-wrap:anywhere]">
                                      ⚠️ 日程調整：
                                      {dayAbsentLogs.map((lg, i) => (
                                        <span
                                          key={lg.id || i}
                                          className="block"
                                        >
                                          {lg.genbaShiftName} →{' '}
                                          {lg.toEmployeeName}
                                        </span>
                                      ))}
                                    </div>
                                  )}

                                  {canEdit &&
                                    dayConflictWarnings.map((warn, wIdx) => (
                                      <div
                                        key={wIdx}
                                        className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold ${
                                          warn.severity === 'DANGER'
                                            ? 'border-rose-200 bg-rose-50 text-rose-700'
                                            : 'border-amber-200 bg-amber-50 text-amber-800'
                                        }`}
                                      >
                                        ⚠️ {warn.message}
                                      </div>
                                    ))}

                                  {(canShowAddSlotButton ||
                                    canShowAdjustButton) &&
                                    daySlots.length > 0 && (
                                      <div className="no-print flex items-center justify-between pt-0.5">
                                        {canShowAddSlotButton ? (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setExtraSlotCounts((prev) => ({
                                                ...prev,
                                                [cellKey]: daySlots.length + 1,
                                              }))
                                            }
                                            className="rounded-lg px-2 py-1 text-xs font-bold text-indigo-600 hover:bg-indigo-50"
                                          >
                                            ＋枠追加
                                          </button>
                                        ) : (
                                          <span />
                                        )}

                                        {canShowAdjustButton && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              openHandoverModal(
                                                emp,
                                                w.day,
                                                daySlots
                                              )
                                            }
                                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200/90 bg-amber-50/80 px-2 py-1 text-xs font-bold text-amber-800 hover:bg-amber-100/80"
                                          >
                                            <ArrowRightLeft className="h-3 w-3" />
                                            <span>調整</span>
                                          </button>
                                        )}
                                      </div>
                                    )}
                                </div>
                              </td>
                            );
                          })}

                          {canViewAllShiftHours && (
                            <td className="border-b border-slate-200/60 px-4 py-3.5 text-left align-top">
                              {ev && (
                                <div className="flex flex-col items-start gap-1.5">
                                  <div className="text-lg font-bold text-slate-700 tabular-nums">
                                    {ev.totalWeeklyHours}
                                    <span className="ml-0.5 text-xs font-semibold text-slate-400">
                                      h
                                    </span>
                                  </div>

                                  {ev.weeklyOvertimeHours > 0 ? (
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold tabular-nums ${
                                        ev.weeklySeverity === 'DANGER'
                                          ? 'border border-rose-200/80 bg-rose-50/80 text-rose-700'
                                          : 'border border-amber-200/80 bg-amber-50/80 text-amber-800'
                                      }`}
                                    >
                                      <AlertTriangle className="h-3.5 w-3.5" />
                                      <span>
                                        残業 +{ev.weeklyOvertimeHours}h
                                      </span>
                                    </span>
                                  ) : ev.totalWeeklyHours ===
                                    (config?.weeklyStandardHours || 40) ? (
                                    <span className="rounded-lg border border-emerald-200/80 bg-emerald-50/75 px-2.5 py-1 text-xs font-semibold text-emerald-700 tabular-nums">
                                      適正 (40h)
                                    </span>
                                  ) : (
                                    <span className="rounded-lg border border-slate-200/70 bg-[#F9FBFE] px-2.5 py-1 text-xs font-medium text-slate-500 tabular-nums">
                                      空き {ev.remainingStandardHours}h
                                    </span>
                                  )}

                                  {ev.weeklyPatternExceeded &&
                                    ev.weeklyOvertimeHours === 0 && (
                                      <span className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-800">
                                        ⚠️ 週基準超過
                                      </span>
                                    )}

                                  {ev.monthlyOvertimeHours > 0 && (
                                    <span className="text-xs font-medium text-slate-500 tabular-nums">
                                      月残業: {ev.monthlyOvertimeHours}h
                                    </span>
                                  )}

                                  {ev.cumulativeAlerts.map((al) => (
                                    <span
                                      key={al.code}
                                      className={`rounded-lg border px-2 py-1 text-xs font-bold ${
                                        al.level === 'DANGER'
                                          ? 'border-rose-200 bg-rose-50 text-rose-700'
                                          : 'border-amber-200 bg-amber-50 text-amber-800'
                                      }`}
                                    >
                                      🚨 {al.label}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : effectiveViewMode === 'HEADCOUNT' ? (
            <HeadcountMatrixView
              currentSchedule={currentSchedule}
              genbas={genbas}
              allShifts={allShifts}
              selectedGenbaId={selectedRosterGenbaId}
              onSelectGenbaId={setSelectedRosterGenbaId}
              holidays={holidays}
              canViewAllShiftHours={canViewAllShiftHours}
            />
          ) : effectiveViewMode === 'ROSTER' ? (
            <GenbaRosterView
              currentSchedule={currentSchedule}
              genbas={rosterGenbas}
              employees={employees}
              selectedRosterGenbaId={selectedRosterGenbaId}
              onSelectRosterGenbaId={setSelectedRosterGenbaId}
              holidays={holidays}
              isViewerScoped={isNormalStaff}
              currentEmployeeId={myEmployeeId}
            />
          ) : (
            <MobileCardView
              currentSchedule={currentSchedule}
              filteredEmployees={filteredEmployees}
              evaluations={evaluations}
              canEdit={canEdit}
              holidays={holidays}
              canViewAllShiftHours={canViewAllShiftHours}
              currentEmployeeId={myEmployeeId}
            />
          )}
        </div>
      </main>

      <ScheduleDialogs
        currentSchedule={currentSchedule}
        employees={employees}
        evaluations={evaluations}
        genbaExperienceMap={genbaExperienceMap}
        participants={effectiveParticipants}
        canViewAllShiftHours={canViewAllShiftHours}
        currentEmployeeId={myEmployeeId}
        showNewWeekModal={showNewWeekModal}
        onCloseNewWeekModal={() => {
          setShowNewWeekModal(false);
          setNewWeekError('');
        }}
        newWeekMonday={newWeekMonday}
        minWeekMonday={currentWeekMondayJst}
        newWeekError={newWeekError}
        onChangeNewWeekMonday={(v) => {
          setNewWeekMonday(v);
          if (newWeekError) setNewWeekError('');
        }}
        newWeekMode={newWeekMode}
        onChangeNewWeekMode={setNewWeekMode}
        creatingWeek={creatingWeek}
        onSubmitInitNewWeek={handleInitNewWeek}
        handoverTarget={handoverTarget}
        onCloseHandoverModal={() => setHandoverTarget(null)}
        handoverTransfers={handoverTransfers}
        onChangeHandoverTransfers={setHandoverTransfers}
        handoverReason={handoverReason}
        onChangeHandoverReason={setHandoverReason}
        submittingHandover={submittingHandover}
        onSubmitHandover={handleExecuteHandover}
        showChangeLogModal={!isNormalStaff && showChangeLogModal}
        onCloseChangeLogModal={() => setShowChangeLogModal(false)}
        deleteHandoverSlotTarget={deleteHandoverSlotTarget}
        onCloseDeleteHandoverSlotModal={() =>
          setDeleteHandoverSlotTarget(null)
        }
        processingDeleteHandover={processingDeleteHandover}
        onConfirmDeleteHandoverSlot={handleConfirmDeleteHandoverSlot}
        conflictDialog={conflictDialog}
        onCloseConflictDialog={() => setConflictDialog(null)}
        processingConflict={processingConflict}
        onProceedConflict={handleProceedConflict}
        publishConfirm={publishConfirm}
        onClosePublishConfirm={() => setPublishConfirm(null)}
        processingPublish={processingPublish}
        onConfirmPublish={handleConfirmPublish}
        showCancelAdjustConfirm={showCancelAdjustConfirm}
        onCloseCancelAdjustConfirm={() => setShowCancelAdjustConfirm(false)}
        processingCancelAdjust={processingCancelAdjust}
        onDiscardAdjustments={handleDiscardAdjustments}
        onSaveAndExitAdjustments={handleSaveAndExitAdjustments}
        showDeleteWeekConfirm={showDeleteWeekConfirm}
        onCloseDeleteWeekConfirm={() => setShowDeleteWeekConfirm(false)}
        deletingWeek={deletingWeek}
        onConfirmDeleteWeek={handleDeleteCurrentWeek}
      />

      <ParticipantsDialog
        open={showParticipantsDialog}
        onClose={() => setShowParticipantsDialog(false)}
        participants={effectiveParticipants}
        currentUserId={currentUser.id}
        canManageParticipants={isScheduleCreator}
        staleEditorDays={config?.staleEditorDays ?? 2}
        autoRemoveEditorDays={config?.autoRemoveEditorDays ?? 7}
        onRemoveParticipant={handleRemoveParticipant}
      />

      <DeletedWeeksDialog
        open={showDeletedWeeksDialog}
        onClose={() => setShowDeletedWeeksDialog(false)}
        deletedSchedules={deletedSchedules}
        onRestoreWeek={handleRestoreDeletedWeek}
        onPurgeWeek={handlePurgeDeletedWeek}
      />
        </>
      )}

      <ToastSnackbar
        message={
          toastMsg ? toastMsg.replace(/^⚠️\s*/, '') : null
        }
        tone={toastMsg?.startsWith('⚠️') ? 'error' : 'success'}
        onClose={() => setToastMsg(null)}
      >
        {pendingRemoteUpdate && currentSchedule && (
          <div className="toast-slide-down pointer-events-auto flex items-center justify-between gap-3 rounded-2xl border border-sky-200/80 bg-white/95 px-4 py-3 text-sm font-semibold text-sky-800 shadow-[0_8px_24px_-6px_rgba(15,23,42,0.08)] ring-1 ring-sky-500/10 backdrop-blur-md">
            <div className="flex items-center gap-2">
              <RefreshCw
                className="h-4 w-4 shrink-0 text-sky-500"
                aria-hidden="true"
              />
              <span>他の担当者による最新の変更があります</span>
            </div>
            <button
              type="button"
              onClick={() =>
                loadScheduleData(currentSchedule.weekStartDate, {
                  silent: true,
                })
              }
              className="shrink-0 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-700 hover:bg-sky-100/80 transition-colors"
            >
              今すぐ反映
            </button>
          </div>
        )}
        {remoteToast && (
          <div
            key={remoteToast}
            className="toast-slide-down pointer-events-auto flex items-start gap-3 rounded-2xl border border-sky-200/80 bg-white/95 px-4 py-3 text-sm font-semibold text-sky-800 shadow-[0_8px_24px_-6px_rgba(15,23,42,0.08)] ring-1 ring-sky-500/10 backdrop-blur-md"
          >
            <span className="flex-1 leading-relaxed">{remoteToast}</span>
            <button
              type="button"
              onClick={() => setRemoteToast(null)}
              className="shrink-0 rounded-md px-1.5 text-xs font-bold text-sky-700 hover:bg-sky-50 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/70"
            >
              閉じる
            </button>
          </div>
        )}
      </ToastSnackbar>
    </div>
  );
}
