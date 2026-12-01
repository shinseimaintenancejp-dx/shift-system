'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Lock,
  LogOut,
  Pencil,
  Search,
  Trash2,
  Users,
  AlertTriangle,
} from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import {
  FACILITY_CATEGORIES,
  getOfficePaletteByKey,
} from '@/lib/office/constants';
import {
  addDaysYmd,
  combineTimeParts,
  formatFullDateJa,
  formatShortDateJa,
  getDayOfWeekUtc,
  getTodayJstYmd,
  HOUR_OPTIONS,
  MINUTE_OPTIONS,
  splitTimeParts,
  WEEKDAY_JA,
} from '@/lib/office/date-utils';
import { renderSafeLinkedText } from './BulletinBoardSection';
import { OfficeModalDialog } from './OfficeModalDialog';
import {
  EventFormDraft,
  OfficeEventItem,
  OfficeFacilityItem,
  OfficeLabelItem,
  OfficeMember,
} from './types';

export function createInitialEventDraft(params: {
  date: string;
  attendeeUserIds: string[];
  defaultLabelId?: string;
}): EventFormDraft {
  return {
    date: params.date,
    endDate: params.date,
    dateMode: 'SINGLE',
    selectedDates: [params.date],
    startHour: '',
    startMinute: '',
    endHour: '',
    endMinute: '',
    labelId: params.defaultLabelId || '',
    title: '',
    companyInfo: '',
    genbaRefId: '',
    memo: '',
    isPublic: true,
    attendeeUserIds: params.attendeeUserIds,
    facilityIds: [],
  };
}

export function eventItemToDraft(ev: OfficeEventItem): EventFormDraft {
  const spStart = splitTimeParts(ev.startTime);
  const spEnd = splitTimeParts(ev.endTime);
  const isSpan = ev.endDate > ev.date;
  return {
    id: ev.id,
    expectedUpdatedAt: ev.updatedAt,
    seriesGroupId: ev.seriesGroupId,
    date: ev.date,
    endDate: ev.endDate,
    dateMode: isSpan ? 'SPAN' : 'SINGLE',
    selectedDates: [ev.date],
    startHour: spStart.hour,
    startMinute: spStart.minute,
    endHour: spEnd.hour,
    endMinute: spEnd.minute,
    labelId: ev.labelId || '',
    title: ev.title,
    companyInfo: ev.companyInfo,
    genbaRefId: ev.genbaRefId,
    memo: ev.memo,
    isPublic: ev.isPublic,
    attendeeUserIds: ev.attendees.map((a) => a.userId),
    facilityIds: ev.facilities.map((f) => f.facilityId),
  };
}

function TimeRangeSelectRow({
  startHour,
  startMinute,
  endHour,
  endMinute,
  onChange,
  showPresets = false,
}: {
  startHour: string;
  startMinute: string;
  endHour: string;
  endMinute: string;
  onChange: (next: {
    startHour: string;
    startMinute: string;
    endHour: string;
    endMinute: string;
  }) => void;
  showPresets?: boolean;
}) {
  const handleStartHour = (h: string) => {
    onChange({
      startHour: h,
      startMinute: h ? startMinute || '00' : '',
      endHour,
      endMinute,
    });
  };
  const handleEndHour = (h: string) => {
    onChange({
      startHour,
      startMinute,
      endHour: h,
      endMinute: h ? endMinute || '00' : '',
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
        <select
          aria-label="開始時"
          value={startHour}
          onChange={(e) => handleStartHour(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">--時</option>
          {HOUR_OPTIONS.map((h) => (
            <option key={h} value={h}>
              {h}時
            </option>
          ))}
        </select>
        <select
          aria-label="開始分"
          value={startMinute}
          disabled={!startHour}
          onChange={(e) =>
            onChange({
              startHour,
              startMinute: e.target.value,
              endHour,
              endMinute,
            })
          }
          className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm font-semibold text-slate-700 disabled:bg-slate-50 disabled:text-slate-400 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">--分</option>
          {MINUTE_OPTIONS.map((m) => (
            <option key={m} value={m}>
              {m}分
            </option>
          ))}
        </select>

        <span className="px-1 text-sm font-bold text-slate-500">〜</span>

        <select
          aria-label="終了時"
          value={endHour}
          onChange={(e) => handleEndHour(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">--時</option>
          {HOUR_OPTIONS.map((h) => (
            <option key={h} value={h}>
              {h}時
            </option>
          ))}
        </select>
        <select
          aria-label="終了分"
          value={endMinute}
          disabled={!endHour}
          onChange={(e) =>
            onChange({
              startHour,
              startMinute,
              endHour,
              endMinute: e.target.value,
            })
          }
          className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm font-semibold text-slate-700 disabled:bg-slate-50 disabled:text-slate-400 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">--分</option>
          {MINUTE_OPTIONS.map((m) => (
            <option key={m} value={m}>
              {m}分
            </option>
          ))}
        </select>
      </div>

      {showPresets && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
          {[
            { label: '09:00〜10:00', sh: '09', sm: '00', eh: '10', em: '00' },
            { label: '10:00〜12:00', sh: '10', sm: '00', eh: '12', em: '00' },
            { label: '13:00〜15:00', sh: '13', sm: '00', eh: '15', em: '00' },
            { label: '15:00〜17:00', sh: '15', sm: '00', eh: '17', em: '00' },
          ].map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() =>
                onChange({
                  startHour: p.sh,
                  startMinute: p.sm,
                  endHour: p.eh,
                  endMinute: p.em,
                })
              }
              className="rounded-lg border border-slate-200/90 bg-[#F9FBFE] px-2 py-1 font-semibold text-slate-600 hover:border-indigo-200 hover:bg-indigo-50/60 hover:text-indigo-700"
            >
              {p.label}
            </button>
          ))}
          {(startHour || endHour) && (
            <button
              type="button"
              onClick={() =>
                onChange({
                  startHour: '',
                  startMinute: '',
                  endHour: '',
                  endMinute: '',
                })
              }
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-500 hover:bg-slate-50"
            >
              時刻クリア（終日）
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 1. Quick Registration Modal (簡易登録 — Reference Image 1)
// ============================================================================
interface QuickEventModalProps {
  open: boolean;
  onClose: () => void;
  initialDraft: EventFormDraft;
  allUsers: OfficeMember[];
  labels: OfficeLabelItem[];
  isMobile: boolean;
  onSwitchToDetailed: (draft: EventFormDraft) => void;
  onSaved: (msg: string) => void;
}

export function QuickEventModal({
  open,
  onClose,
  initialDraft,
  allUsers,
  labels,
  isMobile,
  onSwitchToDetailed,
  onSaved,
}: QuickEventModalProps) {
  const [draft, setDraft] = useState<EventFormDraft>(initialDraft);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setDraft(initialDraft);
      setError('');
    }
  }, [open, initialDraft]);

  const participantNames = useMemo(() => {
    const map = new Map(allUsers.map((u) => [u.id, u.name]));
    return draft.attendeeUserIds
      .map((id) => map.get(id))
      .filter(Boolean)
      .join('、');
  }, [allUsers, draft.attendeeUserIds]);

  const selectedLabel = labels.find((l) => l.id === draft.labelId);
  const selectedPalette = selectedLabel
    ? getOfficePaletteByKey(selectedLabel.colorKey)
    : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const startTime = combineTimeParts(draft.startHour, draft.startMinute);
    const endTime = combineTimeParts(draft.endHour, draft.endMinute);

    if (!startTime && endTime) {
      setError('終了時刻を指定する場合は開始時刻も選択してください。');
      return;
    }
    if (!draft.labelId && !draft.title.trim()) {
      setError('予定ラベルを選択するか、予定タイトルを入力してください。');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/office-events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dateMode: 'SINGLE',
          date: draft.date,
          startTime,
          endTime,
          labelId: draft.labelId || null,
          title: draft.title.trim(),
          memo: draft.memo.trim(),
          isPublic: draft.isPublic,
          attendeeUserIds: draft.attendeeUserIds,
          facilityIds: [],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '予定の登録に失敗しました。');
        return;
      }
      onClose();
      onSaved(
        `${formatShortDateJa(draft.date)} に「${
          selectedLabel ? `[${selectedLabel.name}] ` : ''
        }${draft.title.trim() || '予定'}」を登録しました。`
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <OfficeModalDialog
      open={open}
      onClose={onClose}
      title={formatFullDateJa(draft.date)}
      subtitle="簡易予定登録（詳細項目を設定する場合は右下の「詳細設定へ」を押してください）"
      mobileSheet={isMobile}
      maxWidthClass="w-[min(94vw,35rem)]"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700"
          >
            {error}
          </div>
        )}

        {/* 参加者 */}
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[98px_1fr] sm:items-center">
          <span className="text-sm font-bold text-slate-700">参加者</span>
          <div className="text-base font-bold text-slate-800">
            {participantNames || '—'}
          </div>
        </div>

        {/* 時刻 */}
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[98px_1fr] sm:items-center">
          <div className="flex items-center gap-1.5 text-sm font-bold text-slate-700">
            <span>時刻</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">
              任意
            </span>
          </div>
          <TimeRangeSelectRow
            startHour={draft.startHour}
            startMinute={draft.startMinute}
            endHour={draft.endHour}
            endMinute={draft.endMinute}
            onChange={(next) => setDraft((prev) => ({ ...prev, ...next }))}
          />
        </div>

        {/* 予定（ラベル + タイトル） */}
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[98px_1fr] sm:items-start">
          <div className="flex items-center gap-1.5 pt-2 text-sm font-bold text-slate-700">
            <span>予定</span>
            <span className="rounded bg-rose-100 px-1.5 py-0.5 text-xs font-semibold text-rose-700">
              必須
            </span>
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="予定ラベル"
                value={draft.labelId}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, labelId: e.target.value }))
                }
                className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base font-bold text-slate-700 focus:border-indigo-500 focus:outline-none sm:text-[15px]"
              >
                <option value="">--</option>
                {labels.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                autoFocus
                maxLength={120}
                value={draft.title}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, title: e.target.value }))
                }
                placeholder="予定の件名・訪問先など"
                className="min-w-[180px] flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-700 focus:border-indigo-500 focus:outline-none sm:text-[15px]"
              />
            </div>
            {selectedLabel && selectedPalette && (
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-slate-400">表示ラベル:</span>
                <span
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-bold ${selectedPalette.badgeClass}`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${selectedPalette.dotClass}`}
                  />
                  <span>{selectedLabel.name}</span>
                </span>
              </div>
            )}
          </div>
        </div>

        {/* メモ */}
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[98px_1fr] sm:items-start">
          <div className="flex items-center gap-1.5 pt-2 text-sm font-bold text-slate-700">
            <span>メモ</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">
              任意
            </span>
          </div>
          <textarea
            rows={3}
            maxLength={2000}
            value={draft.memo}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, memo: e.target.value }))
            }
            placeholder="連絡事項・補足メモを入力..."
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-700 focus:border-indigo-500 focus:outline-none sm:text-[15px]"
          />
        </div>

        {/* 予定の公開 */}
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[98px_1fr] sm:items-center">
          <span className="text-sm font-bold text-slate-700">予定の公開</span>
          <div className="flex items-center gap-5">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-base font-semibold text-slate-700 sm:text-[15px]">
              <input
                type="radio"
                name="quick-public"
                checked={draft.isPublic}
                onChange={() =>
                  setDraft((prev) => ({ ...prev, isPublic: true }))
                }
                className="h-4 w-4 accent-indigo-600"
              />
              <span>公開</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-base font-semibold text-slate-700 sm:text-[15px]">
              <input
                type="radio"
                name="quick-public"
                checked={!draft.isPublic}
                onChange={() =>
                  setDraft((prev) => ({ ...prev, isPublic: false }))
                }
                className="h-4 w-4 accent-indigo-600"
              />
              <span>非公開</span>
            </label>
          </div>
        </div>

        {/* Footer Actions (登録する + 詳細設定へ) */}
        <div className="flex flex-wrap items-center justify-center gap-4 border-t border-slate-100 pt-4">
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl border border-indigo-200 bg-indigo-50/90 px-7 py-2.5 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 disabled:opacity-50 transition-colors"
          >
            {saving ? '登録中...' : '登録する'}
          </button>

          <button
            type="button"
            onClick={() => onSwitchToDetailed(draft)}
            className="inline-flex items-center gap-1 text-sm font-bold text-indigo-600 hover:text-indigo-800 hover:underline"
          >
            <span>詳細設定へ</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </form>
    </OfficeModalDialog>
  );
}

// ============================================================================
// 2. Detailed Registration / Edit Modal (詳細登録 — Reference Image 2)
// ============================================================================
interface DetailedEventModalProps {
  open: boolean;
  onClose: () => void;
  initialDraft: EventFormDraft;
  currentUserName: string;
  canEditAll: boolean;
  canUseGenbaLookup: boolean;
  allUsers: OfficeMember[];
  labels: OfficeLabelItem[];
  facilities: OfficeFacilityItem[];
  isMobile: boolean;
  onSaved: (msg: string) => void;
}

interface GenbaLookupItem {
  id: string;
  genbaCode: string;
  name: string;
  address: string;
}

export function DetailedEventModal({
  open,
  onClose,
  initialDraft,
  currentUserName,
  canEditAll,
  canUseGenbaLookup,
  allUsers,
  labels,
  facilities,
  isMobile,
  onSaved,
}: DetailedEventModalProps) {
  const [draft, setDraft] = useState<EventFormDraft>(initialDraft);
  const [multiDateExpanded, setMultiDateExpanded] = useState(false);
  const [multiSubTab, setMultiSubTab] = useState<'RANGE' | 'CALENDAR'>('RANGE');
  const [rangeAsSpan, setRangeAsSpan] = useState(true);
  const [rangeWeekdays, setRangeWeekdays] = useState<number[]>([
    0, 1, 2, 3, 4, 5, 6,
  ]);
  const [calMonthYmd, setCalMonthYmd] = useState(initialDraft.date);

  // Dual-pane Attendee state
  const [userSearch, setUserSearch] = useState('');
  const [userGroupFilter, setUserGroupFilter] = useState('ALL');
  const [leftSelectedUserId, setLeftSelectedUserId] = useState<string>('');
  const [rightSelectedUserId, setRightSelectedUserId] = useState<string>('');

  // Facility state
  const [facilityCatFilter, setFacilityCatFilter] = useState('ALL');

  // Genba lookup state
  const [genbaPickerOpen, setGenbaPickerOpen] = useState(false);
  const [genbaQuery, setGenbaQuery] = useState('');
  const [genbaResults, setGenbaResults] = useState<GenbaLookupItem[]>([]);
  const [loadingGenbas, setLoadingGenbas] = useState(false);

  // Availability check state ("空き時間を確認する")
  const [checkingAvail, setCheckingAvail] = useState(false);
  const [availResult, setAvailResult] = useState<{
    checked: boolean;
    facilityConflicts: Array<{
      facilityName: string;
      dateSummary: string;
      timeRange: string;
      eventTitle: string;
    }>;
    attendeeConflicts: Array<{
      userName: string;
      dateSummary: string;
      timeRange: string;
      eventTitle: string;
    }>;
  } | null>(null);

  // Edit scope when part of seriesGroupId
  const [editScope, setEditScope] = useState<'SINGLE' | 'SERIES'>('SINGLE');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const isEditing = Boolean(draft.id);

  useEffect(() => {
    if (!open) return;
    setDraft(initialDraft);
    const isSpanInit =
      initialDraft.dateMode === 'SPAN' ||
      initialDraft.endDate > initialDraft.date;
    setMultiDateExpanded(
      isSpanInit || initialDraft.dateMode === 'MULTIPLE'
    );
    setMultiSubTab(
      initialDraft.dateMode === 'MULTIPLE' ? 'CALENDAR' : 'RANGE'
    );
    setRangeAsSpan(initialDraft.dateMode !== 'MULTIPLE');
    setRangeWeekdays([0, 1, 2, 3, 4, 5, 6]);
    setCalMonthYmd(initialDraft.date || getTodayJstYmd());
    setAvailResult(null);
    setEditScope('SINGLE');
    setError('');
    setGenbaPickerOpen(false);
  }, [open, initialDraft]);

  // Load Genbas when picker opens or query changes
  useEffect(() => {
    if (!open || !genbaPickerOpen) return;
    let active = true;
    setLoadingGenbas(true);
    const timer = window.setTimeout(() => {
      fetch(
        `/api/office-events?mode=genba_lookup&q=${encodeURIComponent(genbaQuery.trim())}`
      )
        .then((r) => r.json())
        .then((d) => {
          if (active) setGenbaResults(d.genbas || []);
        })
        .finally(() => {
          if (active) setLoadingGenbas(false);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, genbaPickerOpen, genbaQuery]);

  // Compute dates generated when using Range + Weekday filter
  const generatedRangeDates = useMemo(() => {
    if (!draft.date || !draft.endDate || draft.endDate < draft.date) return [];
    const list: string[] = [];
    let cur = draft.date;
    let guard = 0;
    const dowSet = new Set(rangeWeekdays);
    while (cur <= draft.endDate && guard < 63) {
      if (dowSet.has(getDayOfWeekUtc(cur))) {
        list.push(cur);
      }
      cur = addDaysYmd(cur, 1);
      guard++;
    }
    return list;
  }, [draft.date, draft.endDate, rangeWeekdays]);

  // Mini Calendar Grid for MULTIPLE date selection
  const calendarDays = useMemo(() => {
    const base = calMonthYmd || getTodayJstYmd();
    const [y, m] = base.split('-').map(Number);
    const firstYmd = `${y}-${String(m).padStart(2, '0')}-01`;
    const firstDow = getDayOfWeekUtc(firstYmd);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells: Array<{ ymd: string | null; dayNum: number; dow: number }> = [];
    for (let i = 0; i < firstDow; i++) {
      cells.push({ ymd: null, dayNum: 0, dow: i });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const ymd = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ ymd, dayNum: d, dow: getDayOfWeekUtc(ymd) });
    }
    return { year: y, month: m, cells };
  }, [calMonthYmd]);

  const toggleSelectedDate = (ymd: string) => {
    setDraft((prev) => {
      const exists = prev.selectedDates.includes(ymd);
      const next = exists
        ? prev.selectedDates.filter((d) => d !== ymd)
        : [...prev.selectedDates, ymd].sort();
      return {
        ...prev,
        selectedDates: next,
        date: next[0] || prev.date,
      };
    });
  };

  // Attendee dual-pane helpers
  const userById = useMemo(
    () => new Map(allUsers.map((u) => [u.id, u])),
    [allUsers]
  );

  const selectedAttendees = useMemo(
    () =>
      draft.attendeeUserIds
        .map((id) => userById.get(id))
        .filter((u): u is OfficeMember => Boolean(u)),
    [draft.attendeeUserIds, userById]
  );

  const candidateUsers = useMemo(() => {
    const selectedSet = new Set(draft.attendeeUserIds);
    return allUsers.filter((u) => {
      if (selectedSet.has(u.id)) return false;
      if (userGroupFilter !== 'ALL') {
        if (userGroupFilter === 'OFFICE_STAFF') {
          if (u.employeeCategory || u.isShiftManager) return false;
        } else if (userGroupFilter === 'PORTAL_MANAGE') {
          if (
            u.systemRole !== 'SUPER_ADMIN' &&
            u.systemRole !== 'ADMIN' &&
            u.officeScheduleLevel !== 'MANAGE'
          ) {
            return false;
          }
        } else if (userGroupFilter === 'SHIFT_MANAGER') {
          if (!u.isShiftManager) return false;
        } else if (userGroupFilter === 'EMPLOYEE') {
          if (!u.employeeCategory) return false;
        }
      }
      if (userSearch.trim()) {
        const q = userSearch.trim().toLowerCase();
        return (
          u.name.toLowerCase().includes(q) ||
          u.loginId.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allUsers, draft.attendeeUserIds, userGroupFilter, userSearch]);

  const addAttendee = (uid: string) => {
    if (!canEditAll || !uid) return;
    setDraft((prev) =>
      prev.attendeeUserIds.includes(uid)
        ? prev
        : { ...prev, attendeeUserIds: [...prev.attendeeUserIds, uid] }
    );
    setAvailResult(null);
  };

  const removeAttendee = (uid: string) => {
    if (!canEditAll) return;
    setDraft((prev) => ({
      ...prev,
      attendeeUserIds: prev.attendeeUserIds.filter((id) => id !== uid),
    }));
    setAvailResult(null);
  };

  const moveAttendee = (uid: string, dir: -1 | 1) => {
    setDraft((prev) => {
      const idx = prev.attendeeUserIds.indexOf(uid);
      const targetIdx = idx + dir;
      if (idx < 0 || targetIdx < 0 || targetIdx >= prev.attendeeUserIds.length) {
        return prev;
      }
      const next = [...prev.attendeeUserIds];
      const [item] = next.splice(idx, 1);
      next.splice(targetIdx, 0, item);
      return { ...prev, attendeeUserIds: next };
    });
  };

  const filteredFacilities = useMemo(() => {
    if (facilityCatFilter === 'ALL') return facilities;
    return facilities.filter((f) => f.category === facilityCatFilter);
  }, [facilities, facilityCatFilter]);

  const toggleFacility = (fid: string) => {
    setDraft((prev) => {
      const has = prev.facilityIds.includes(fid);
      return {
        ...prev,
        facilityIds: has
          ? prev.facilityIds.filter((x) => x !== fid)
          : [...prev.facilityIds, fid],
      };
    });
    setAvailResult(null);
  };

  const buildSubmissionDatePayload = (): {
    dateMode: 'SINGLE' | 'SPAN' | 'MULTIPLE';
    date: string;
    endDate: string;
    dates?: string[];
  } => {
    if (!multiDateExpanded) {
      return {
        dateMode: 'SINGLE',
        date: draft.date,
        endDate: draft.date,
      };
    }

    if (multiSubTab === 'CALENDAR' && !isEditing) {
      return {
        dateMode: 'MULTIPLE',
        date: draft.selectedDates[0] || draft.date,
        endDate: draft.selectedDates[0] || draft.date,
        dates: draft.selectedDates,
      };
    }

    if (!rangeAsSpan && !isEditing) {
      return {
        dateMode: 'MULTIPLE',
        date: generatedRangeDates[0] || draft.date,
        endDate: generatedRangeDates[0] || draft.date,
        dates: generatedRangeDates,
      };
    }

    return {
      dateMode: draft.endDate > draft.date ? 'SPAN' : 'SINGLE',
      date: draft.date,
      endDate: draft.endDate || draft.date,
    };
  };

  const handleCheckAvailability = async () => {
    setError('');
    const startTime = combineTimeParts(draft.startHour, draft.startMinute);
    const endTime = combineTimeParts(draft.endHour, draft.endMinute);
    const datePayload = buildSubmissionDatePayload();

    setCheckingAvail(true);
    try {
      const res = await fetch('/api/office-events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'check_availability',
          ...datePayload,
          startTime,
          endTime,
          attendeeUserIds: draft.attendeeUserIds,
          facilityIds: draft.facilityIds,
          excludeEventId: draft.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '空き時間の確認に失敗しました。');
        return;
      }
      setAvailResult({
        checked: true,
        facilityConflicts: data.facilityConflicts || [],
        attendeeConflicts: data.attendeeConflicts || [],
      });
    } finally {
      setCheckingAvail(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const startTime = combineTimeParts(draft.startHour, draft.startMinute);
    const endTime = combineTimeParts(draft.endHour, draft.endMinute);

    if (!startTime && endTime) {
      setError('終了時刻を指定する場合は開始時刻も選択してください。');
      return;
    }
    if (!draft.labelId && !draft.title.trim()) {
      setError('予定ラベルを選択するか、予定タイトルを入力してください。');
      return;
    }
    if (draft.attendeeUserIds.length === 0) {
      setError('参加者を1名以上選択してください。');
      return;
    }

    const datePayload = buildSubmissionDatePayload();
    if (
      datePayload.dateMode === 'MULTIPLE' &&
      (!datePayload.dates || datePayload.dates.length === 0)
    ) {
      setError('登録する日付を1日以上選択してください。');
      return;
    }
    if (
      datePayload.dateMode === 'SPAN' &&
      draft.endDate &&
      draft.endDate < draft.date
    ) {
      setError('終了日は開始日以降の日付を指定してください。');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/office-events', {
        method: isEditing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(isEditing
            ? {
                id: draft.id,
                scope: draft.seriesGroupId ? editScope : 'SINGLE',
                expectedUpdatedAt: draft.expectedUpdatedAt,
              }
            : {}),
          ...datePayload,
          startTime,
          endTime,
          labelId: draft.labelId || null,
          title: draft.title.trim(),
          companyInfo: draft.companyInfo.trim(),
          genbaRefId: draft.genbaRefId,
          memo: draft.memo.trim(),
          isPublic: draft.isPublic,
          attendeeUserIds: draft.attendeeUserIds,
          facilityIds: draft.facilityIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '予定の保存に失敗しました。');
        return;
      }
      onClose();
      const selectedLbl = labels.find((l) => l.id === draft.labelId);
      const disp = `${selectedLbl ? `[${selectedLbl.name}] ` : ''}${
        draft.title.trim() || '予定'
      }`;
      onSaved(
        isEditing
          ? `予定「${disp}」を更新しました。`
          : data.createdCount > 1
            ? `予定「${disp}」を ${data.createdCount} 日分一括登録しました。`
            : `予定「${disp}」を登録しました。`
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <OfficeModalDialog
      open={open}
      onClose={onClose}
      title={isEditing ? '予定の編集（詳細）' : '予定の登録（詳細設定）'}
      subtitle="複数日・期間指定、訪問先・現場参照、複数参加者、施設予約に対応しています。"
      mobileSheet={isMobile}
      lightDismiss={false}
      maxWidthClass="w-[min(96vw,54rem)]"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-bold text-rose-700"
          >
            {error}
          </div>
        )}

        {/* Series Scope Selector when editing multi-date group */}
        {isEditing && draft.seriesGroupId && (
          <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-3.5 text-xs">
            <div className="font-bold text-indigo-900">
              複数日付で一括登録された予定の編集範囲
            </div>
            <div className="mt-2 flex flex-wrap gap-4">
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
                <input
                  type="radio"
                  checked={editScope === 'SINGLE'}
                  onChange={() => setEditScope('SINGLE')}
                  className="h-4 w-4 accent-indigo-600"
                />
                <span>この日の予定のみ更新する</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
                <input
                  type="radio"
                  checked={editScope === 'SERIES'}
                  onChange={() => setEditScope('SERIES')}
                  className="h-4 w-4 accent-indigo-600"
                />
                <span>同時登録したすべての日の予定を一括更新する</span>
              </label>
            </div>
          </div>
        )}

        {/* 1. 日付 + 複数の日付を指定する */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[110px_1fr] sm:items-start">
          <div className="flex items-center gap-1.5 pt-2 text-xs font-bold text-slate-700">
            <span>日付</span>
            <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
              必須
            </span>
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={draft.date}
                disabled={isEditing && editScope === 'SERIES'}
                onChange={(e) => {
                  const v = e.target.value;
                  if (!v) return;
                  setDraft((prev) => ({
                    ...prev,
                    date: v,
                    endDate: prev.endDate < v ? v : prev.endDate,
                  }));
                  setAvailResult(null);
                }}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 tabular-nums focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const t = getTodayJstYmd();
                  setDraft((prev) => ({
                    ...prev,
                    date: t,
                    endDate: prev.endDate < t ? t : prev.endDate,
                  }));
                }}
                className="rounded-xl border border-slate-200 bg-[#F9FBFE] px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                今日
              </button>
              <span className="text-xs font-semibold text-slate-500">
                {formatFullDateJa(draft.date)}
              </span>

              <button
                type="button"
                onClick={() => {
                  setMultiDateExpanded((prev) => {
                    const next = !prev;
                    if (next && draft.endDate < draft.date) {
                      setDraft((d) => ({ ...d, endDate: d.date }));
                    }
                    return next;
                  });
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100/70"
              >
                <Calendar className="h-3.5 w-3.5" />
                <span>
                  {multiDateExpanded
                    ? '単日指定に戻す'
                    : isEditing
                      ? '期間指定（開始日〜終了日）を開く'
                      : '複数の日付・期間を指定する'}
                </span>
              </button>
            </div>

            {multiDateExpanded && (
              <div className="rounded-2xl border border-slate-200 bg-[#F9FBFE] p-3.5 space-y-3">
                {!isEditing && (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setMultiSubTab('RANGE')}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                        multiSubTab === 'RANGE'
                          ? 'border-indigo-200 bg-white text-indigo-700 shadow-2xs'
                          : 'border-transparent text-slate-600 hover:bg-white/60'
                      }`}
                    >
                      期間で指定（開始日〜終了日）
                    </button>
                    <button
                      type="button"
                      onClick={() => setMultiSubTab('CALENDAR')}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                        multiSubTab === 'CALENDAR'
                          ? 'border-indigo-200 bg-white text-indigo-700 shadow-2xs'
                          : 'border-transparent text-slate-600 hover:bg-white/60'
                      }`}
                    >
                      個別の日付をカレンダーで選択（{draft.selectedDates.length}
                      日）
                    </button>
                  </div>
                )}

                {multiSubTab === 'RANGE' || isEditing ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                      <span className="font-bold text-slate-600">開始日:</span>
                      <input
                        type="date"
                        value={draft.date}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (!v) return;
                          setDraft((prev) => ({
                            ...prev,
                            date: v,
                            endDate: prev.endDate < v ? v : prev.endDate,
                          }));
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                      />
                      <span className="font-bold text-slate-500">〜</span>
                      <span className="font-bold text-slate-600">終了日:</span>
                      <input
                        type="date"
                        min={draft.date}
                        value={draft.endDate}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (!v) return;
                          setDraft((prev) => ({ ...prev, endDate: v }));
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                      />
                    </div>

                    {!isEditing && (
                      <div className="space-y-2 border-t border-slate-200/70 pt-2.5 text-xs">
                        <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-700">
                          <input
                            type="radio"
                            checked={rangeAsSpan}
                            onChange={() => setRangeAsSpan(true)}
                            className="h-4 w-4 accent-indigo-600"
                          />
                          <span>
                            連続する「期間予定」として1件で登録（例: 出張・長期予定）
                          </span>
                        </label>
                        <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-700">
                          <input
                            type="radio"
                            checked={!rangeAsSpan}
                            onChange={() => setRangeAsSpan(false)}
                            className="h-4 w-4 accent-indigo-600"
                          />
                          <span>
                            期間内の各日に個別の予定として一括作成（計{' '}
                            {generatedRangeDates.length} 日分）
                          </span>
                        </label>

                        {!rangeAsSpan && (
                          <div className="flex flex-wrap items-center gap-2 pl-6 pt-1">
                            <span className="text-slate-500">対象曜日:</span>
                            {WEEKDAY_JA.map((w, dow) => {
                              const checked = rangeWeekdays.includes(dow);
                              return (
                                <label
                                  key={w}
                                  className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold ${
                                    checked
                                      ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                                      : 'border-slate-200 bg-white text-slate-400'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setRangeWeekdays((prev) =>
                                        prev.includes(dow)
                                          ? prev.filter((x) => x !== dow)
                                          : [...prev, dow].sort()
                                      )
                                    }
                                    className="sr-only"
                                  />
                                  <span>{w}</span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {/* Mini Calendar for picking individual dates */}
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => {
                          const [y, m] = calMonthYmd.split('-').map(Number);
                          const prev = new Date(Date.UTC(y, m - 2, 1));
                          setCalMonthYmd(
                            `${prev.getUTCFullYear()}-${String(
                              prev.getUTCMonth() + 1
                            ).padStart(2, '0')}-01`
                          );
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-50"
                      >
                        <ChevronLeft className="inline h-3.5 w-3.5" /> 前月
                      </button>
                      <span className="text-xs font-bold text-slate-700 tabular-nums">
                        {calendarDays.year}年{calendarDays.month}月（日付をクリックで複数選択）
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const [y, m] = calMonthYmd.split('-').map(Number);
                          const nxt = new Date(Date.UTC(y, m, 1));
                          setCalMonthYmd(
                            `${nxt.getUTCFullYear()}-${String(
                              nxt.getUTCMonth() + 1
                            ).padStart(2, '0')}-01`
                          );
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-50"
                      >
                        翌月 <ChevronRight className="inline h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-7 gap-1 text-center text-xs">
                      {WEEKDAY_JA.map((w, idx) => (
                        <div
                          key={w}
                          className={`py-1 font-bold ${
                            idx === 0
                              ? 'text-rose-600'
                              : idx === 6
                                ? 'text-sky-600'
                                : 'text-slate-500'
                          }`}
                        >
                          {w}
                        </div>
                      ))}
                      {calendarDays.cells.map((cell, idx) => {
                        if (!cell.ymd) {
                          return <div key={`empty-${idx}`} />;
                        }
                        const selected = draft.selectedDates.includes(cell.ymd);
                        return (
                          <button
                            key={cell.ymd}
                            type="button"
                            onClick={() => toggleSelectedDate(cell.ymd!)}
                            className={`rounded-lg border py-1.5 text-xs font-bold tabular-nums transition-colors ${
                              selected
                                ? 'border-indigo-300 bg-indigo-100 text-indigo-800 shadow-2xs'
                                : cell.dow === 0
                                  ? 'border-slate-200/70 bg-[#FFF6F7] text-rose-700 hover:border-rose-300'
                                  : cell.dow === 6
                                    ? 'border-slate-200/70 bg-[#F4FAFF] text-sky-700 hover:border-sky-300'
                                    : 'border-slate-200/70 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {cell.dayNum}
                          </button>
                        );
                      })}
                    </div>

                    {draft.selectedDates.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-xs font-bold text-slate-600">
                          選択中（{draft.selectedDates.length}日）:
                        </span>
                        {draft.selectedDates.map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => toggleSelectedDate(d)}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2 py-0.5 text-[11px] font-bold text-indigo-700 tabular-nums hover:bg-rose-50 hover:text-rose-700"
                            title="クリックで解除"
                          >
                            <span>{formatShortDateJa(d)}</span>
                            <span>×</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 2. 時刻 */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[110px_1fr] sm:items-start">
          <div className="flex items-center gap-1.5 pt-2 text-xs font-bold text-slate-700">
            <span>時刻</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
              任意
            </span>
          </div>
          <div className="space-y-1">
            <TimeRangeSelectRow
              startHour={draft.startHour}
              startMinute={draft.startMinute}
              endHour={draft.endHour}
              endMinute={draft.endMinute}
              showPresets
              onChange={(next) => {
                setDraft((prev) => ({ ...prev, ...next }));
                setAvailResult(null);
              }}
            />
            <p className="text-[11px] text-slate-400">
              ※開始時刻のみ指定した場合、空き時間確認では60分間として重複判定します。
            </p>
          </div>
        </div>

        {/* 3. 会社情報・現場参照 */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[110px_1fr] sm:items-start">
          <div className="flex items-center gap-1.5 pt-2 text-xs font-bold text-slate-700">
            <span>会社情報</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
              任意
            </span>
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                maxLength={200}
                value={draft.companyInfo}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, companyInfo: e.target.value }))
                }
                placeholder="訪問先企業名・現場名・住所など"
                className="min-w-[220px] flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
              />
              {canUseGenbaLookup && (
                <button
                  type="button"
                  onClick={() => setGenbaPickerOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100/80 whitespace-nowrap"
                >
                  <Building2 className="h-3.5 w-3.5" />
                  <span>← 現場マスタから取り込む</span>
                </button>
              )}
            </div>

            {canUseGenbaLookup && genbaPickerOpen && (
              <div className="rounded-2xl border border-emerald-200/80 bg-[#F9FBFE] p-3 space-y-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={genbaQuery}
                    onChange={(e) => setGenbaQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                      }
                    }}
                    placeholder="現場名・現場コード・住所で検索..."
                    className="w-full rounded-xl border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-700 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                  {loadingGenbas ? (
                    <div className="py-4 text-center text-xs text-slate-400">
                      検索中...
                    </div>
                  ) : genbaResults.length === 0 ? (
                    <div className="py-4 text-center text-xs text-slate-400">
                      該当する現場が見つかりません。
                    </div>
                  ) : (
                    genbaResults.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          const formatted = `${g.name}${
                            g.address ? `（${g.address}）` : ''
                          }`;
                          setDraft((prev) => ({
                            ...prev,
                            companyInfo: formatted,
                            genbaRefId: g.id,
                          }));
                          setGenbaPickerOpen(false);
                        }}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-emerald-50/50"
                      >
                        <div>
                          <span className="font-bold text-slate-700">
                            {g.name}
                          </span>
                          {g.address && (
                            <span className="ml-2 text-slate-500">
                              {g.address}
                            </span>
                          )}
                        </div>
                        {g.genbaCode && (
                          <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                            {g.genbaCode}
                          </span>
                        )}
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 4. 予定（ラベル + タイトル） */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[110px_1fr] sm:items-start">
          <div className="flex items-center gap-1.5 pt-2 text-xs font-bold text-slate-700">
            <span>予定</span>
            <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
              必須
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="予定ラベル選択"
              value={draft.labelId}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, labelId: e.target.value }))
              }
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">--（ラベルなし）</option>
              {labels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              maxLength={120}
              value={draft.title}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, title: e.target.value }))
              }
              placeholder="予定のタイトル・議題・訪問目的を入力"
              className="min-w-[220px] flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        {/* 5. メモ */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[110px_1fr] sm:items-start">
          <div className="flex items-center gap-1.5 pt-2 text-xs font-bold text-slate-700">
            <span>メモ</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
              任意
            </span>
          </div>
          <textarea
            rows={4}
            maxLength={2000}
            value={draft.memo}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, memo: e.target.value }))
            }
            placeholder="持ち物・Web会議URL・詳細メモを入力..."
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm leading-relaxed text-slate-700 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        {/* 6. 参加者（Cybozu 2列選択） */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[110px_1fr] sm:items-start">
          <div className="flex items-center gap-1.5 pt-1 text-xs font-bold text-slate-700">
            <span>参加者</span>
            <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
              必須
            </span>
          </div>

          {!canEditAll ? (
            <div className="rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-2.5 text-xs font-semibold text-teal-900">
              自分の予定のみ編集可能なアカウントのため、参加者は本人に固定されています（
              {selectedAttendees.map((a) => a.name).join('、') || currentUserName}
              ）。
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-200/80 bg-[#F9FBFE] p-3.5 md:grid-cols-[1fr_auto_1.2fr]">
              {/* Left Column: Selected Participants */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-bold text-slate-600">
                  <span>選択中の参加者（{selectedAttendees.length}名）</span>
                  {leftSelectedUserId && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveAttendee(leftSelectedUserId, -1)}
                        className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50"
                        title="上へ移動"
                      >
                        <ChevronUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveAttendee(leftSelectedUserId, 1)}
                        className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50"
                        title="下へ移動"
                      >
                        <ChevronDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
                <div className="h-40 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1">
                  {selectedAttendees.map((u) => (
                    <div
                      key={u.id}
                      onClick={() => setLeftSelectedUserId(u.id)}
                      onDoubleClick={() => removeAttendee(u.id)}
                      className={`flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                        leftSelectedUserId === u.id
                          ? 'bg-indigo-50 text-indigo-800'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>{u.name}</span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {u.loginId}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Center Add / Remove Buttons */}
              <div className="flex items-center justify-center gap-2 md:flex-col">
                <button
                  type="button"
                  onClick={() => {
                    if (rightSelectedUserId) {
                      addAttendee(rightSelectedUserId);
                      setRightSelectedUserId('');
                    }
                  }}
                  className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 whitespace-nowrap"
                >
                  ← 追加
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (leftSelectedUserId) {
                      removeAttendee(leftSelectedUserId);
                      setLeftSelectedUserId('');
                    }
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                >
                  削除 →
                </button>
              </div>

              {/* Right Column: Searchable Candidate Users */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap gap-1.5">
                  <input
                    type="search"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                      }
                    }}
                    placeholder="ユーザー検索（氏名・ID）"
                    className="min-w-[120px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
                  />
                  <select
                    aria-label="グループ絞り込み"
                    value={userGroupFilter}
                    onChange={(e) => setUserGroupFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700"
                  >
                    <option value="ALL">（全員）</option>
                    <option value="OFFICE_STAFF">社内スタッフ（事務・管理）</option>
                    <option value="PORTAL_MANAGE">部門長・管理者</option>
                    <option value="SHIFT_MANAGER">現場マネージャー</option>
                    <option value="EMPLOYEE">実習生・特定技能</option>
                  </select>
                </div>

                <div className="h-[126px] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1">
                  {candidateUsers.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-400">
                      追加可能な候補メンバーがいません
                    </div>
                  ) : (
                    candidateUsers.map((u) => (
                      <div
                        key={u.id}
                        onClick={() => setRightSelectedUserId(u.id)}
                        onDoubleClick={() => addAttendee(u.id)}
                        className={`flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                          rightSelectedUserId === u.id
                            ? 'bg-indigo-50 text-indigo-800'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span>{u.name}</span>
                          <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                            ({u.loginId})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            addAttendee(u.id);
                          }}
                          className="rounded border border-indigo-200/80 bg-indigo-50/70 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100"
                        >
                          ＋追加
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 7. 施設 + 空き時間を確認する */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[110px_1fr] sm:items-start">
          <div className="flex items-center gap-1.5 pt-1 text-xs font-bold text-slate-700">
            <span>施設</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
              任意
            </span>
          </div>

          <div className="space-y-2.5">
            <div className="rounded-2xl border border-slate-200/80 bg-[#F9FBFE] p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-bold text-slate-600">施設種別:</span>
                  <select
                    aria-label="施設種別"
                    value={facilityCatFilter}
                    onChange={(e) => setFacilityCatFilter(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700"
                  >
                    <option value="ALL">すべて</option>
                    {FACILITY_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  disabled={checkingAvail}
                  onClick={handleCheckAvailability}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100/80 transition-colors"
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span>
                    {checkingAvail ? '確認中...' : '空き時間を確認する'}
                  </span>
                </button>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {filteredFacilities.map((f) => {
                  const checked = draft.facilityIds.includes(f.id);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => toggleFacility(f.id)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                        checked
                          ? 'border-indigo-300 bg-indigo-50 text-indigo-800 shadow-2xs'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span className="text-[10px] text-slate-400">
                        [{f.category}]
                      </span>
                      <span>{f.name}</span>
                      {checked && <span>✓</span>}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Availability Check Result Banner */}
            {availResult?.checked && (
              <div className="space-y-2 text-xs">
                {availResult.facilityConflicts.length === 0 &&
                availResult.attendeeConflicts.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 font-bold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>
                      空き時間確認OK：選択した日時で施設・参加者の予定重複はありません。
                    </span>
                  </div>
                ) : (
                  <>
                    {availResult.facilityConflicts.length > 0 && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-800">
                        <div className="flex items-center gap-1.5 font-bold">
                          <AlertTriangle className="h-4 w-4 text-rose-600" />
                          <span>
                            施設の予約重複があります（このままでは登録できません）:
                          </span>
                        </div>
                        <ul className="mt-1.5 list-inside list-disc space-y-0.5">
                          {availResult.facilityConflicts.map((c, idx) => (
                            <li key={idx} className="tabular-nums">
                              {c.facilityName} — {c.dateSummary}（{c.timeRange}）:{' '}
                              {c.eventTitle}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {availResult.attendeeConflicts.length > 0 && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
                        <div className="flex items-center gap-1.5 font-bold">
                          <AlertTriangle className="h-4 w-4 text-amber-600" />
                          <span>
                            参加者の時間帯が重複している予定があります（登録は可能）:
                          </span>
                        </div>
                        <ul className="mt-1.5 list-inside list-disc space-y-0.5">
                          {availResult.attendeeConflicts.map((c, idx) => (
                            <li key={idx} className="tabular-nums">
                              {c.userName} — {c.dateSummary}（{c.timeRange}）:{' '}
                              {c.eventTitle}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 8. 予定の公開 */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[110px_1fr] sm:items-center">
          <span className="text-xs font-bold text-slate-700">予定の公開</span>
          <div className="flex flex-wrap items-center gap-5">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-slate-700">
              <input
                type="radio"
                name="detail-public"
                checked={draft.isPublic}
                onChange={() =>
                  setDraft((prev) => ({ ...prev, isPublic: true }))
                }
                className="h-4 w-4 accent-indigo-600"
              />
              <span>公開（全員に内容を表示）</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-slate-700">
              <input
                type="radio"
                name="detail-public"
                checked={!draft.isPublic}
                onChange={() =>
                  setDraft((prev) => ({ ...prev, isPublic: false }))
                }
                className="h-4 w-4 accent-indigo-600"
              />
              <span>非公開（参加者以外には「予定あり」のみ表示）</span>
            </label>
          </div>
        </div>

        {/* Footer Buttons */}
        <div className="flex justify-end gap-2.5 border-t border-slate-200/70 pt-4">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
          >
            キャンセル
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl border border-indigo-200 bg-indigo-50/90 px-6 py-2.5 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 disabled:opacity-50 transition-colors"
          >
            {saving
              ? '保存中...'
              : isEditing
                ? '変更を保存する'
                : '登録する'}
          </button>
        </div>
      </form>
    </OfficeModalDialog>
  );
}

// ============================================================================
// 3. Event Detail View / Delete / Leave Modal
// ============================================================================
interface EventDetailModalProps {
  event: OfficeEventItem | null;
  onClose: () => void;
  isMobile: boolean;
  onEdit: (event: OfficeEventItem) => void;
  onDeletedOrLeft: (msg: string) => void;
}

export function EventDetailModal({
  event,
  onClose,
  isMobile,
  onEdit,
  onDeletedOrLeft,
}: EventDetailModalProps) {
  const [confirmMode, setConfirmMode] = useState<
    null | 'DELETE_SINGLE' | 'DELETE_SERIES' | 'LEAVE'
  >(null);
  const [processing, setProcessing] = useState(false);
  const [actionError, setActionError] = useState('');

  if (!event) return null;

  const palette = getOfficePaletteByKey(event.labelColorKey);
  const dateDisplay =
    event.endDate > event.date
      ? `${formatFullDateJa(event.date)} 〜 ${formatFullDateJa(event.endDate)}`
      : formatFullDateJa(event.date);

  const timeDisplay = event.startTime
    ? event.endTime
      ? `${event.startTime} 〜 ${event.endTime}`
      : `${event.startTime} 〜`
    : '終日・時刻指定なし';

  const executeAction = async () => {
    if (!confirmMode) return;
    setActionError('');
    setProcessing(true);
    try {
      const scope =
        confirmMode === 'LEAVE'
          ? 'LEAVE'
          : confirmMode === 'DELETE_SERIES'
            ? 'SERIES'
            : 'SINGLE';
      const res = await fetch(
        `/api/office-events?id=${encodeURIComponent(event.id)}&scope=${scope}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || '操作に失敗しました。');
        return;
      }
      setConfirmMode(null);
      setActionError('');
      onClose();
      onDeletedOrLeft(
        scope === 'LEAVE'
          ? `予定「${event.title || event.labelName}」から自分の参加を解除しました。`
          : scope === 'SERIES'
            ? `一括登録グループの予定をすべて削除しました。`
            : `予定「${event.title || event.labelName}」を削除しました。`
      );
    } finally {
      setProcessing(false);
    }
  };

  return (
    <>
      <OfficeModalDialog
        open={Boolean(event)}
        onClose={onClose}
        title="予定の詳細"
        subtitle={dateDisplay}
        mobileSheet={isMobile}
        maxWidthClass="w-[min(94vw,40rem)]"
      >
        <div className="space-y-4">
          {/* Header Badges + Title */}
          <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-[#F9FBFE] p-4">
            <div className="flex flex-wrap items-center gap-2">
              {event.labelName && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-sm font-bold ${palette.badgeClass}`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${palette.dotClass}`}
                  />
                  <span>{event.labelName}</span>
                </span>
              )}
              {!event.isPublic && (
                <span className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                  <Lock className="h-3.5 w-3.5" />
                  <span>非公開</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1 text-sm font-bold text-slate-600 tabular-nums">
                <Clock className="h-4 w-4 text-slate-400" />
                <span>{timeDisplay}</span>
              </span>
            </div>

            <div className="text-lg font-bold text-slate-800 break-words">
              {event.title || event.labelName || '（件名なし）'}
            </div>
          </div>

          {/* Details Table */}
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-[15px]">
            {event.companyInfo && (
              <div className="grid grid-cols-1 gap-1 px-4 py-3 sm:grid-cols-[115px_1fr]">
                <span className="text-sm font-bold text-slate-500">
                  会社・現場情報
                </span>
                <span className="font-semibold text-slate-700 break-words">
                  {event.companyInfo}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-1 px-4 py-3 sm:grid-cols-[115px_1fr]">
              <span className="flex items-center gap-1 text-sm font-bold text-slate-500">
                <Users className="h-4 w-4" />
                <span>参加者（{event.attendees.length}名）</span>
              </span>
              <div className="flex flex-wrap gap-1.5">
                {event.attendees.map((a) => (
                  <span
                    key={a.userId}
                    className="rounded-lg border border-slate-200 bg-[#F9FBFE] px-2.5 py-0.5 text-sm font-semibold text-slate-700"
                  >
                    {a.name}
                  </span>
                ))}
              </div>
            </div>

            {event.facilities.length > 0 && (
              <div className="grid grid-cols-1 gap-1 px-4 py-3 sm:grid-cols-[115px_1fr]">
                <span className="text-sm font-bold text-slate-500">施設</span>
                <div className="flex flex-wrap gap-1.5">
                  {event.facilities.map((f) => (
                    <span
                      key={f.facilityId}
                      className="rounded-lg border border-sky-200 bg-sky-50/70 px-2.5 py-0.5 text-sm font-semibold text-sky-800"
                    >
                      {f.name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {event.memo && (
              <div className="grid grid-cols-1 gap-1 px-4 py-3 sm:grid-cols-[115px_1fr]">
                <span className="text-sm font-bold text-slate-500">メモ</span>
                <div className="text-base leading-relaxed text-slate-700 whitespace-pre-wrap break-words">
                  {renderSafeLinkedText(event.memo)}
                </div>
              </div>
            )}

            {event.createdByName && (
              <div className="grid grid-cols-1 gap-1 px-4 py-2.5 text-xs text-slate-400 sm:grid-cols-[115px_1fr] sm:text-sm">
                <span>登録・更新者</span>
                <span>
                  登録: {event.createdByName}
                  {event.updatedByName &&
                  event.updatedByName !== event.createdByName
                    ? ` / 最終更新: ${event.updatedByName}`
                    : ''}
                </span>
              </div>
            )}
          </div>

          {/* Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              {event.canEdit && (
                <button
                  type="button"
                  onClick={() => onEdit(event)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/90 px-4 py-2.5 text-sm font-bold text-indigo-700 hover:border-indigo-300 hover:bg-indigo-100/80 transition-colors"
                >
                  <Pencil className="h-4 w-4" />
                  <span>変更する</span>
                </button>
              )}

              {event.canLeave && (
                <button
                  type="button"
                  onClick={() => {
                    setActionError('');
                    setConfirmMode('LEAVE');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-2.5 text-sm font-bold text-amber-800 hover:border-amber-300 hover:bg-amber-100/80 transition-colors"
                >
                  <LogOut className="h-4 w-4" />
                  <span>この予定から抜ける</span>
                </button>
              )}

              {event.canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setActionError('');
                    setConfirmMode('DELETE_SINGLE');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/90 px-4 py-2.5 text-sm font-bold text-rose-700 hover:border-rose-300 hover:bg-rose-100/80 transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>削除する</span>
                </button>
              )}

              {event.canEdit && event.seriesGroupId && (
                <button
                  type="button"
                  onClick={() => {
                    setActionError('');
                    setConfirmMode('DELETE_SERIES');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2.5 text-sm font-bold text-rose-700 hover:bg-rose-50 transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>一括登録分すべて削除</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
            >
              閉じる
            </button>
          </div>
        </div>
      </OfficeModalDialog>

      <ConfirmDialog
        open={Boolean(confirmMode)}
        onClose={() => {
          setConfirmMode(null);
          setActionError('');
        }}
        title={
          confirmMode === 'LEAVE'
            ? '予定からの参加解除'
            : confirmMode === 'DELETE_SERIES'
              ? '一括登録したすべての予定を削除'
              : '予定の削除確認'
        }
        tone={confirmMode === 'LEAVE' ? 'warning' : 'danger'}
        icon={
          confirmMode === 'LEAVE' ? (
            <LogOut className="h-5 w-5" />
          ) : (
            <Trash2 className="h-5 w-5" />
          )
        }
        footer={
          <>
            <button
              type="button"
              autoFocus
              disabled={processing}
              onClick={() => {
                setConfirmMode(null);
                setActionError('');
              }}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={processing}
              onClick={executeAction}
              className={`rounded-xl border px-4 py-2 text-sm font-bold shadow-2xs ${
                confirmMode === 'LEAVE'
                  ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                  : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
              }`}
            >
              {processing
                ? '処理中...'
                : confirmMode === 'LEAVE'
                  ? '参加を解除する'
                  : '削除を確定する'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {actionError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-semibold text-rose-700"
            >
              {actionError}
            </div>
          )}
          <p className="text-sm text-slate-700 leading-relaxed">
            {confirmMode === 'LEAVE'
              ? 'この共有予定から自分の名前のみを外します（他の参加者のスケジュールには予定が残ります）。よろしいですか？'
              : confirmMode === 'DELETE_SERIES'
                ? '同時に一括登録された他の日付の予定もすべて削除します。よろしいですか？'
                : `予定「${
                    event.title || event.labelName || '予定'
                  }」を削除しますか？（複数参加者の予定は全員の画面から削除されます）`}
          </p>
        </div>
      </ConfirmDialog>
    </>
  );
}
