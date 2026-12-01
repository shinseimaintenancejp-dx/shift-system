'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import type { SessionUser } from '@/lib/jwt';
import { getEffectiveShiftLevel } from '@/lib/permissions/engine';
import { getCoworkersForGenbaDay } from '@/lib/mobile-schedule-selectors';
import {
  EmployeeOvertimeEvaluation,
  OvertimeConfig,
} from '@/lib/overtime-engine';
import {
  CurrentSchedule,
  EmployeeRecord,
  GenbaRecord,
  ScheduleSummary,
} from '@/types/schedule';
import { CoworkerSheet, CoworkerSheetTarget } from './CoworkerSheet';
import { EmployeeWeekSheet } from './EmployeeWeekSheet';
import {
  MobileBottomTabs,
  MobileTabDef,
  MobileTabKey,
} from './MobileBottomTabs';
import { MobileDayRoster } from './MobileDayRoster';
import { MobileGenbaView } from './MobileGenbaView';
import { MobileMyWeek } from './MobileMyWeek';
import { MobileStaffSearch } from './MobileStaffSearch';
import { MobileWeekDayBar } from './MobileWeekDayBar';

interface MobileScheduleWorkspaceProps {
  currentUser: SessionUser;
  schedules: ScheduleSummary[];
  currentSchedule: CurrentSchedule | null;
  employees: EmployeeRecord[];
  genbas: GenbaRecord[];
  evaluations: Record<string, EmployeeOvertimeEvaluation>;
  holidays: Record<string, string>;
  config: OvertimeConfig | null;
  todayJst: string;
  todayDayOfWeek: number;
  myEmployeeId: string | null;
  canViewAllShiftHours: boolean;
  shortageSlotCount: number;
  onSelectWeek: (weekStartDate: string) => Promise<void>;
  onSilentReload: (weekStartDate?: string) => Promise<void>;
}

export default function MobileScheduleWorkspace({
  currentUser,
  schedules,
  currentSchedule,
  employees,
  genbas,
  evaluations,
  holidays,
  config,
  todayJst,
  todayDayOfWeek,
  myEmployeeId,
  canViewAllShiftHours,
  shortageSlotCount,
  onSelectWeek,
  onSilentReload,
}: MobileScheduleWorkspaceProps) {
  const isLeader = Boolean(currentUser.isShiftManager);
  const isViewer =
    getEffectiveShiftLevel(currentUser) === 'VIEW_SELF' && !isLeader;
  const isFullRosterRole = canViewAllShiftHours; // Roles 3 (TANTOU), 4 (SCHEDULER), 5 (SUPER_ADMIN)

  const employeesById = useMemo(() => {
    const map = new Map<string, EmployeeRecord>();
    for (const e of employees) {
      map.set(e.id, e);
    }
    return map;
  }, [employees]);

  const myEmployee = useMemo(
    () => (myEmployeeId ? employeesById.get(myEmployeeId) || null : null),
    [myEmployeeId, employeesById]
  );

  const managedEmployees = useMemo(() => {
    if (!isLeader) return [];
    return employees.filter(
      (e) =>
        e.status !== 'RESIGNED' &&
        (Boolean(e.isManagedByMe) ||
          (e.managerUserId === currentUser.id) ||
          (!e.managerUserId &&
            Boolean(e.managerName) &&
            e.managerName.trim() === currentUser.name.trim()))
    );
  }, [isLeader, employees, currentUser.id, currentUser.name]);

  const tabs = useMemo<MobileTabDef[]>(() => {
    if (isViewer) {
      return [
        { key: 'me', label: 'マイシフト', iconKind: 'me' },
        { key: 'staff', label: '他スタッフ検索', iconKind: 'search' },
        { key: 'genba', label: '配置現場', iconKind: 'genba' },
      ];
    }
    if (isLeader) {
      const list: MobileTabDef[] = [];
      if (myEmployee) {
        list.push({ key: 'me', label: '自分', iconKind: 'me' });
      }
      list.push({
        key: 'team',
        label: '担当',
        badgeCount: managedEmployees.length,
        badgeTone: 'neutral',
        iconKind: 'team',
      });
      list.push({ key: 'staff', label: '他スタッフ', iconKind: 'search' });
      list.push({ key: 'genba', label: '現場', iconKind: 'genba' });
      return list;
    }
    // Roles 3, 4, 5
    const mgmtTabs: MobileTabDef[] = [];
    if (myEmployee) {
      mgmtTabs.push({ key: 'me', label: '自分', iconKind: 'me' });
    }
    mgmtTabs.push({
      key: 'staff',
      label: '全スタッフ',
      iconKind: 'team',
    });
    mgmtTabs.push({
      key: 'genba',
      label: '現場・定員',
      badgeCount: shortageSlotCount > 0 ? shortageSlotCount : undefined,
      badgeTone: 'danger',
      iconKind: 'genba',
    });
    return mgmtTabs;
  }, [isViewer, isLeader, myEmployee, managedEmployees.length, shortageSlotCount]);

  const defaultTab = useMemo<MobileTabKey>(() => {
    if (isViewer) return 'me';
    if (isLeader) return myEmployee ? 'me' : 'team';
    return 'staff';
  }, [isViewer, isLeader, myEmployee]);

  const [activeTab, setActiveTab] = useState<MobileTabKey>(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const rawTab = sp.get('tab') as MobileTabKey | null;
      if (rawTab && ['me', 'team', 'staff', 'genba'].includes(rawTab)) {
        return rawTab;
      }
    }
    return defaultTab;
  });

  // Ensure activeTab is always valid for the user's current role/tabs
  const effectiveTab: MobileTabKey = tabs.some((t) => t.key === activeTab)
    ? activeTab
    : defaultTab;

  const isCurrentWeek = Boolean(
    currentSchedule &&
      currentSchedule.weekStartDate <= todayJst &&
      currentSchedule.weekEndDate >= todayJst
  );

  const [selectedDay, setSelectedDay] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const rawDay = Number(sp.get('d'));
      if (rawDay >= 1 && rawDay <= 7) {
        return rawDay;
      }
    }
    return isCurrentWeek ? todayDayOfWeek : 1;
  });

  const [refreshing, setRefreshing] = useState(false);
  const [coworkerTarget, setCoworkerTarget] =
    useState<CoworkerSheetTarget | null>(null);
  const [selectedEmployeeForSheet, setSelectedEmployeeForSheet] =
    useState<EmployeeRecord | null>(null);

  const prevScheduleIdRef = useRef<string | null>(currentSchedule?.id ?? null);
  useEffect(() => {
    if (currentSchedule?.id && currentSchedule.id !== prevScheduleIdRef.current) {
      prevScheduleIdRef.current = currentSchedule.id;
      const nowCurrent =
        currentSchedule.weekStartDate <= todayJst &&
        currentSchedule.weekEndDate >= todayJst;
      setSelectedDay(nowCurrent ? todayDayOfWeek : 1);
    }
  }, [
    currentSchedule?.id,
    currentSchedule?.weekStartDate,
    currentSchedule?.weekEndDate,
    todayJst,
    todayDayOfWeek,
  ]);

  // Sync w / tab / d into URL query string cleanly without full page reloads
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    if (currentSchedule?.weekStartDate) {
      sp.set('w', currentSchedule.weekStartDate);
    } else {
      sp.delete('w');
    }
    sp.set('tab', effectiveTab);
    sp.set('d', String(selectedDay));
    const nextUrl = `${window.location.pathname}?${sp.toString()}`;
    window.history.replaceState(window.history.state, '', nextUrl);
  }, [currentSchedule?.weekStartDate, effectiveTab, selectedDay]);

  // Refresh schedule automatically when returning to the mobile browser tab (> 25s idle)
  const lastVisibilityReloadRef = useRef<number>(Date.now());
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastVisibilityReloadRef.current < 25000) return;
      lastVisibilityReloadRef.current = now;
      void onSilentReload(currentSchedule?.weekStartDate);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () =>
      document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [currentSchedule?.weekStartDate, onSilentReload]);

  const handleManualRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      lastVisibilityReloadRef.current = Date.now();
      await onSilentReload(currentSchedule?.weekStartDate);
    } finally {
      setRefreshing(false);
    }
  }, [currentSchedule?.weekStartDate, onSilentReload]);

  const scopedGenbas = useMemo(() => {
    if (isViewer) {
      if (!currentSchedule || !myEmployeeId) return [];
      const myGenbaIds = new Set(
        currentSchedule.assignments
          .filter((a) => a.employeeId === myEmployeeId)
          .map((a) => a.genbaShift.genbaId)
      );
      return genbas.filter((g) => myGenbaIds.has(g.id));
    }
    if (isLeader) {
      if (!currentSchedule) return [];
      const teamIds = new Set(managedEmployees.map((e) => e.id));
      if (myEmployeeId) teamIds.add(myEmployeeId);
      const relevantGenbaIds = new Set(
        currentSchedule.assignments
          .filter((a) => teamIds.has(a.employeeId))
          .map((a) => a.genbaShift.genbaId)
      );
      return genbas.filter((g) => relevantGenbaIds.has(g.id));
    }
    return genbas;
  }, [isViewer, isLeader, currentSchedule, myEmployeeId, managedEmployees, genbas]);

  const showDayChipsInBar =
    effectiveTab === 'team' ||
    effectiveTab === 'genba' ||
    (effectiveTab === 'staff' && isFullRosterRole);

  const coworkersForSheet = useMemo(() => {
    if (!coworkerTarget || !currentSchedule) return [];
    return getCoworkersForGenbaDay({
      assignments: currentSchedule.assignments,
      employeesById,
      genbaId: coworkerTarget.genbaId,
      dayOfWeek: coworkerTarget.dayOfWeek,
      myEmployeeId,
      canViewAllShiftHours,
    });
  }, [
    coworkerTarget,
    currentSchedule,
    employeesById,
    myEmployeeId,
    canViewAllShiftHours,
  ]);

  return (
    <div className="no-print flex min-h-[calc(100dvh-56px)] flex-col bg-[#FCFDFF] pb-24">
      <MobileWeekDayBar
        schedules={schedules}
        currentSchedule={currentSchedule}
        todayJst={todayJst}
        holidays={holidays}
        selectedDay={selectedDay}
        onSelectDay={setSelectedDay}
        onSelectWeek={(w) => void onSelectWeek(w)}
        onRefresh={() => void handleManualRefresh()}
        refreshing={refreshing}
        showDayChips={showDayChipsInBar}
        showStatusBadge={!isViewer}
      />

      <div className="flex-1 px-3 py-3">
        {!currentSchedule ? (
          <div className="rounded-2xl border border-slate-200/75 bg-white p-10 text-center shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
            <CalendarDays className="mx-auto h-11 w-11 text-slate-300" />
            <h2 className="mt-3 text-base font-bold text-slate-700">
              シフト表がまだ公開されていません
            </h2>
            <p className="mt-1 text-xs font-medium leading-relaxed text-slate-500">
              {isFullRosterRole
                ? '新しい週のシフト表作成・公開はPC画面から行ってください。'
                : '管理者がシフト表を公開するまでお待ちください。'}
            </p>
          </div>
        ) : effectiveTab === 'me' ? (
          <MobileMyWeek
            myEmployee={myEmployee}
            schedule={currentSchedule}
            holidays={holidays}
            todayJst={todayJst}
            myEvaluation={
              myEmployeeId ? evaluations[myEmployeeId] : undefined
            }
            onOpenCoworkers={setCoworkerTarget}
            onJumpToOtherTab={() =>
              setActiveTab(isLeader ? 'team' : 'staff')
            }
            jumpTabLabel={isLeader ? '担当スタッフ' : '全スタッフ'}
          />
        ) : effectiveTab === 'team' ? (
          <MobileDayRoster
            mode="MANAGED_TEAM"
            employees={managedEmployees}
            schedule={currentSchedule}
            selectedDay={selectedDay}
            holidays={holidays}
            evaluations={evaluations}
            weeklyStandardHours={config?.weeklyStandardHours || 40}
            canViewAllShiftHours={canViewAllShiftHours}
            myEmployeeId={myEmployeeId}
            onOpenEmployeeWeek={setSelectedEmployeeForSheet}
            onOpenCoworkers={setCoworkerTarget}
          />
        ) : effectiveTab === 'staff' ? (
          isFullRosterRole ? (
            <MobileDayRoster
              mode="ALL_STAFF"
              employees={employees}
              schedule={currentSchedule}
              selectedDay={selectedDay}
              holidays={holidays}
              evaluations={evaluations}
              weeklyStandardHours={config?.weeklyStandardHours || 40}
              canViewAllShiftHours={canViewAllShiftHours}
              myEmployeeId={myEmployeeId}
              onOpenEmployeeWeek={setSelectedEmployeeForSheet}
              onOpenCoworkers={setCoworkerTarget}
            />
          ) : (
            <MobileStaffSearch
              employees={employees}
              schedule={currentSchedule}
              holidays={holidays}
              myEmployeeId={myEmployeeId}
              onSelectEmployee={setSelectedEmployeeForSheet}
            />
          )
        ) : (
          <MobileGenbaView
            genbas={scopedGenbas}
            schedule={currentSchedule}
            employeesById={employeesById}
            selectedDay={selectedDay}
            holidays={holidays}
            myEmployeeId={myEmployeeId}
            canViewAllShiftHours={canViewAllShiftHours}
            showHeadcountCheck={isFullRosterRole}
            isViewerScoped={isViewer}
          />
        )}
      </div>

      {/* Bottom Thumb-Zone Navigation */}
      <MobileBottomTabs
        tabs={tabs}
        activeTab={effectiveTab}
        onSelectTab={(nextTab) => {
          setActiveTab(nextTab);
          if (
            isCurrentWeek &&
            (nextTab === 'team' || nextTab === 'genba' || nextTab === 'staff')
          ) {
            // Keep selectedDay as chosen by user
          }
        }}
      />

      {/* Employee 7-Day Schedule Bottom Sheet */}
      {currentSchedule && (
        <EmployeeWeekSheet
          employee={selectedEmployeeForSheet}
          onClose={() => setSelectedEmployeeForSheet(null)}
          schedule={currentSchedule}
          holidays={holidays}
          todayJst={todayJst}
          evaluation={
            selectedEmployeeForSheet
              ? evaluations[selectedEmployeeForSheet.id]
              : undefined
          }
          canSeeHours={Boolean(
            selectedEmployeeForSheet &&
              (canViewAllShiftHours ||
                (myEmployeeId && selectedEmployeeForSheet.id === myEmployeeId))
          )}
          onOpenCoworkers={setCoworkerTarget}
        />
      )}

      {/* Same-Genba Coworkers Bottom Sheet (opens in top layer above EmployeeWeekSheet too!) */}
      <CoworkerSheet
        target={coworkerTarget}
        onClose={() => setCoworkerTarget(null)}
        coworkers={coworkersForSheet}
        holidayName={
          coworkerTarget ? holidays[coworkerTarget.dateStr] || null : null
        }
      />
    </div>
  );
}
