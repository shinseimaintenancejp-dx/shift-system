'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  Plus,
  Clock,
  Upload,
  Download,
  Trophy,
  Search,
  AlertTriangle,
  Edit3,
  Trash2,
} from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import { MobileAdminNotice } from '@/components/mobile/MobileAdminNotice';
import { SearchableGenbaSelect } from '@/components/SearchableGenbaSelect';
import { ToastSnackbar, type ToastTone } from '@/components/ToastSnackbar';
import type { SessionUser } from '@/lib/jwt';
import {
  canAccessGenbaPage,
  canManageShift,
  canViewAllShiftHours as checkCanViewAllShiftHours,
  resolveDefaultLandingPath,
} from '@/lib/permissions/engine';
import {
  buildSuggestedShiftCodeName,
  countChars,
  MAX_GENBA_NAME_LENGTH,
  MAX_SHIFT_CODE_NAME_LENGTH,
} from '@/lib/genba-constants';

interface ShiftRecord {
  id: string;
  genbaId: string;
  codeName: string;
  startTime: string | null;
  endTime: string | null;
  breakHours: number;
  paidHours: number | null;
  activeDays: string;
  defaultHeadcount: number;
  dailyHeadcountJson: string;
  isActive: boolean;
}

interface GenbaRecord {
  id: string;
  genbaCode: string;
  name: string;
  address: string;
  tel: string;
  managerNote: string;
  isActive: boolean;
  shifts: ShiftRecord[];
}

interface RankingItem {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  category: string;
  managerName: string;
  status: string;
  shiftCount: number;
  totalHours: number | null;
  lastWorkedDate: string;
  shiftBreakdown: Record<string, number>;
}

const WEEKDAY_LABELS = [
  { day: 1, label: '月', color: 'text-slate-700 bg-slate-100' },
  { day: 2, label: '火', color: 'text-slate-700 bg-slate-100' },
  { day: 3, label: '水', color: 'text-slate-700 bg-slate-100' },
  { day: 4, label: '木', color: 'text-slate-700 bg-slate-100' },
  { day: 5, label: '金', color: 'text-slate-700 bg-slate-100' },
  { day: 6, label: '土', color: 'text-sky-700 bg-sky-50 border-sky-200' },
  { day: 7, label: '日', color: 'text-rose-700 bg-rose-50 border-rose-200' },
];

export default function GenbasPage() {
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [activeTab, setActiveTab] = useState<'MASTER' | 'RANKING'>('MASTER');
  const [genbas, setGenbas] = useState<GenbaRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<ToastTone>('success');

  // Ranking state
  const [selectedHistoryGenbaId, setSelectedHistoryGenbaId] =
    useState<string>('ALL');
  const [ranking, setRanking] = useState<RankingItem[]>([]);
  const [rankingSearch, setRankingSearch] = useState('');
  const [loadingRanking, setLoadingRanking] = useState(false);

  // Genba Modal
  const [showGenbaModal, setShowGenbaModal] = useState(false);
  const [editingGenba, setEditingGenba] = useState<GenbaRecord | null>(null);
  const [genbaCode, setGenbaCode] = useState('');
  const [genbaName, setGenbaName] = useState('');
  const [genbaAddress, setGenbaAddress] = useState('');
  const [genbaTel, setGenbaTel] = useState('');
  const [genbaNote, setGenbaNote] = useState('');
  const [genbaError, setGenbaError] = useState('');

  // Shift Modal
  const [showShiftModal, setShowShiftModal] = useState(false);
  const [editingShift, setEditingShift] = useState<ShiftRecord | null>(null);
  const [targetGenba, setTargetGenba] = useState<GenbaRecord | null>(null);
  const [codeName, setCodeName] = useState('');
  const [paidHours, setPaidHours] = useState('7');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [breakHours, setBreakHours] = useState('1');
  const [activeDays, setActiveDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [defaultHeadcount, setDefaultHeadcount] = useState('1');
  const [dailyCounts, setDailyCounts] = useState<Record<string, number>>({
    '1': 1,
    '2': 1,
    '3': 1,
    '4': 1,
    '5': 1,
    '6': 1,
    '7': 0,
  });
  const [headcountMemo, setHeadcountMemo] = useState('');
  const [duplicateHoursWarning, setDuplicateHoursWarning] = useState<
    string | null
  >(null);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [shiftError, setShiftError] = useState('');

  // CSV Modal
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvError, setCsvError] = useState('');

  const toastTimerRef = useRef<number | null>(null);
  const showToast = (msg: string, tone: ToastTone = 'success') => {
    setToastTone(tone);
    setToastMsg(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 10000);
  };

  const isManager = canManageShift(currentUser);
  const canViewAllShiftHours = checkCanViewAllShiftHours(currentUser);

  const loadMasterData = async () => {
    setLoading(true);
    try {
      const [meRes, gRes] = await Promise.all([
        fetch('/api/auth/me'),
        fetch('/api/genbas'),
      ]);
      const meData = await meRes.json();
      if (!meRes.ok || !meData.user) {
        window.location.replace('/login');
        return;
      }
      if (!canAccessGenbaPage(meData.user)) {
        window.location.replace(resolveDefaultLandingPath(meData.user));
        return;
      }
      setCurrentUser(meData.user);

      if (gRes.ok) {
        const gData = await gRes.json();
        setGenbas(gData.genbas || []);
      }
    } finally {
      setLoading(false);
    }
  };

  const loadRankingData = async (genbaId: string) => {
    setLoadingRanking(true);
    try {
      const res = await fetch(
        `/api/genbas?historyGenbaId=${encodeURIComponent(genbaId)}`
      );
      if (res.ok) {
        const data = await res.json();
        setRanking(data.ranking || []);
      }
    } finally {
      setLoadingRanking(false);
    }
  };

  useEffect(() => {
    loadMasterData();
  }, []);

  useEffect(() => {
    if (activeTab === 'RANKING') {
      loadRankingData(selectedHistoryGenbaId);
    }
  }, [activeTab, selectedHistoryGenbaId]);

  useEffect(() => {
    if (!targetGenba || !showShiftModal) {
      setDuplicateHoursWarning(null);
      return;
    }
    const numH = parseFloat(paidHours);
    if (isNaN(numH) || numH <= 0) {
      setDuplicateHoursWarning(null);
      return;
    }
    const matches = targetGenba.shifts.filter(
      (s) => s.paidHours === numH && s.id !== editingShift?.id
    );
    if (matches.length > 0) {
      setDuplicateHoursWarning(
        `同一現場「${targetGenba.name}」内に同じ実働時間（${numH}h）のシフト「${matches.map((m) => m.codeName).join('・')}」が既に登録されています。`
      );
    } else {
      setDuplicateHoursWarning(null);
      setConfirmDuplicate(false);
    }
  }, [paidHours, targetGenba, editingShift, showShiftModal]);

  const openCreateGenba = () => {
    setEditingGenba(null);
    setGenbaCode('');
    setGenbaName('');
    setGenbaAddress('');
    setGenbaTel('');
    setGenbaNote('');
    setGenbaError('');
    setShowGenbaModal(true);
  };

  const openEditGenba = (g: GenbaRecord) => {
    setEditingGenba(g);
    setGenbaCode(g.genbaCode || '');
    setGenbaName(g.name);
    setGenbaAddress(g.address);
    setGenbaTel(g.tel || '');
    setGenbaNote(g.managerNote);
    setGenbaError('');
    setShowGenbaModal(true);
  };

  const handleSaveGenba = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenbaError('');
    const trimmedName = genbaName.trim();
    if (!trimmedName) {
      setGenbaError('現場名を入力してください。');
      return;
    }
    if (countChars(trimmedName) > MAX_GENBA_NAME_LENGTH) {
      setGenbaError(
        `現場名は${MAX_GENBA_NAME_LENGTH}文字以内で入力してください（現在${countChars(trimmedName)}文字）。`
      );
      return;
    }

    if (editingGenba) {
      const res = await fetch('/api/genbas', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetType: 'genba',
          id: editingGenba.id,
          genbaCode,
          name: trimmedName,
          address: genbaAddress,
          tel: genbaTel,
          managerNote: genbaNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setGenbaError(data.error || '現場の更新に失敗しました。');
        return;
      }
      setShowGenbaModal(false);
      showToast(`現場「${trimmedName}」を更新しました。`);
      loadMasterData();
    } else {
      const res = await fetch('/api/genbas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_genba',
          genbaCode,
          name: trimmedName,
          address: genbaAddress,
          tel: genbaTel,
          managerNote: genbaNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setGenbaError(data.error || '現場登録に失敗しました。');
        return;
      }
      setShowGenbaModal(false);
      showToast(`現場「${trimmedName}」を登録しました。`);
      loadMasterData();
    }
  };

  const openCreateShift = (g: GenbaRecord) => {
    setTargetGenba(g);
    setEditingShift(null);
    setCodeName(buildSuggestedShiftCodeName(g.name));
    setPaidHours('7');
    setStartTime('');
    setEndTime('');
    setBreakHours('1');
    setActiveDays([1, 2, 3, 4, 5, 6]);
    setDefaultHeadcount('1');
    setDailyCounts({
      '1': 1,
      '2': 1,
      '3': 1,
      '4': 1,
      '5': 1,
      '6': 1,
      '7': 0,
    });
    setHeadcountMemo('');
    setConfirmDuplicate(false);
    setShiftError('');
    setShowShiftModal(true);
  };

  const openEditShift = (g: GenbaRecord, s: ShiftRecord) => {
    setTargetGenba(g);
    setEditingShift(s);
    setCodeName(s.codeName);
    setPaidHours(String(s.paidHours ?? 7));
    setStartTime(s.startTime || '');
    setEndTime(s.endTime || '');
    setBreakHours(String(s.breakHours));
    const days = s.activeDays
      .split(',')
      .map(Number)
      .filter((n) => n >= 1 && n <= 7);
    setActiveDays(days);
    setDefaultHeadcount(String(s.defaultHeadcount));

    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(s.dailyHeadcountJson || '{}');
    } catch {
      parsed = {};
    }

    const dc: Record<string, number> = {};
    for (let d = 1; d <= 7; d++) {
      dc[String(d)] =
        parsed[String(d)] !== undefined
          ? Number(parsed[String(d)])
          : days.includes(d)
            ? s.defaultHeadcount
            : 0;
    }
    setDailyCounts(dc);
    setHeadcountMemo(typeof parsed.memo === 'string' ? parsed.memo : '');
    setConfirmDuplicate(false);
    setShiftError('');
    setShowShiftModal(true);
  };

  const toggleActiveDay = (day: number) => {
    const defHc = parseInt(defaultHeadcount, 10) || 1;
    if (activeDays.includes(day)) {
      setActiveDays(activeDays.filter((d) => d !== day));
      setDailyCounts({ ...dailyCounts, [String(day)]: 0 });
    } else {
      setActiveDays([...activeDays, day].sort());
      setDailyCounts({ ...dailyCounts, [String(day)]: defHc });
    }
  };

  const handleSaveShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setShiftError('');
    if (!targetGenba) return;

    const trimmedCode = codeName.trim();
    if (!trimmedCode) {
      setShiftError('シフト表示名を入力してください。');
      return;
    }
    if (countChars(trimmedCode) > MAX_SHIFT_CODE_NAME_LENGTH) {
      setShiftError(
        `シフト表示名は${MAX_SHIFT_CODE_NAME_LENGTH}文字以内で入力してください（現在${countChars(trimmedCode)}文字）。シフト表で見やすい短縮名を指定してください。`
      );
      return;
    }

    const parsedPaidHours = parseFloat(paidHours);
    if (
      !Number.isFinite(parsedPaidHours) ||
      parsedPaidHours < 0.25 ||
      parsedPaidHours > 24
    ) {
      setShiftError('実働時間は0.25〜24時間の範囲で入力してください。');
      return;
    }

    const parsedBreakHours = breakHours.trim() ? parseFloat(breakHours) : 0;
    if (!Number.isFinite(parsedBreakHours) || parsedBreakHours < 0) {
      setShiftError('休憩時間は0時間以上で入力してください。');
      return;
    }

    for (const d of activeDays) {
      const cnt = dailyCounts[String(d)] ?? 0;
      if (!Number.isFinite(cnt) || cnt < 0 || cnt > 99) {
        setShiftError('各曜日の必要人数は0〜99名の範囲で入力してください。');
        return;
      }
    }

    if (duplicateHoursWarning && !confirmDuplicate) {
      setShiftError(
        '同じ実働時間のシフトが既に存在します。確認チェックボックスにチェックを入れてください。'
      );
      return;
    }

    const dailyPayload = {
      ...dailyCounts,
      memo: headcountMemo.trim(),
    };

    if (editingShift) {
      const res = await fetch('/api/genbas', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetType: 'shift',
          id: editingShift.id,
          codeName,
          paidHours: parseFloat(paidHours),
          startTime: startTime.trim() || null,
          endTime: endTime.trim() || null,
          breakHours: parseFloat(breakHours) || 0,
          activeDays: activeDays.join(','),
          defaultHeadcount: parseInt(defaultHeadcount, 10) || 1,
          dailyHeadcountJson: JSON.stringify(dailyPayload),
          confirmDuplicateHours: confirmDuplicate,
        }),
      });
      const data = await res.json();
      if (data.duplicateWarning) {
        setDuplicateHoursWarning(data.message);
        setShiftError(data.message);
        return;
      }
      if (!res.ok) {
        setShiftError(data.error || 'シフト更新に失敗しました。');
        return;
      }
      setShowShiftModal(false);
      showToast(`シフト「${codeName}」を更新しました。`);
      loadMasterData();
    } else {
      const res = await fetch('/api/genbas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_shift',
          genbaId: targetGenba.id,
          codeName,
          paidHours: parseFloat(paidHours),
          startTime: startTime.trim() || null,
          endTime: endTime.trim() || null,
          breakHours: parseFloat(breakHours) || 0,
          activeDays: activeDays.join(','),
          defaultHeadcount: parseInt(defaultHeadcount, 10) || 1,
          dailyHeadcountJson: JSON.stringify(dailyPayload),
          confirmDuplicateHours: confirmDuplicate,
        }),
      });
      const data = await res.json();
      if (data.duplicateWarning) {
        setDuplicateHoursWarning(data.message);
        setShiftError(data.message);
        return;
      }
      if (!res.ok) {
        setShiftError(data.error || 'シフト作成に失敗しました。');
        return;
      }
      setShowShiftModal(false);
      showToast(`シフト枠「${codeName}」を追加しました。`);
      loadMasterData();
    }
  };

  const handleDeleteShift = async (s: ShiftRecord) => {
    const res = await fetch(`/api/genbas?id=${s.id}&type=shift`, {
      method: 'DELETE',
    });
    if (res.ok) {
      showToast(`シフト枠「${s.codeName}」を削除しました。`);
      loadMasterData();
    } else {
      const data = await res.json().catch(() => ({}));
      showToast(data.error || 'シフト枠の削除に失敗しました。', 'error');
    }
  };

  const handleDeleteGenba = async (g: GenbaRecord) => {
    const res = await fetch(`/api/genbas?id=${g.id}&type=genba`, {
      method: 'DELETE',
    });
    if (res.ok) {
      showToast(`現場「${g.name}」を削除しました。`);
      loadMasterData();
    } else {
      const data = await res.json().catch(() => ({}));
      showToast(data.error || '現場の削除に失敗しました。', 'error');
    }
  };

  const downloadSampleCsv = () => {
    const sample =
      '\uFEFF現場名,シフト表示名,実働時間,開始時間,終了時間,休憩時間,稼働曜日,標準必要人数,所在地,備考\nユニバーサル,ユニバーサル 7H,7,08:00,16:00,1,月火水木金土日,4,大阪市此花区,通年現場\nオリックス,オリックス 3H,3,06:00,09:00,0,土,1,大阪市西区,土曜のみ\n';
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'genba_shifts_sample.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      setCsvText(String(ev.target?.result || ''));
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    setCsvError('');
    if (!csvText.trim()) {
      setCsvError('CSVファイルを選択するか、CSVデータを貼り付けてください。');
      return;
    }
    const res = await fetch('/api/genbas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'import_csv',
        csvText,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setCsvError(data.error || 'CSV取込に失敗しました。');
      return;
    }

    setShowCsvModal(false);
    showToast(
      `CSV取込完了：現場 ${data.importedGenbas} 件、シフト ${data.importedShifts} 件`
    );
    loadMasterData();
  };

  const filteredGenbas = genbas.filter((g) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      (g.genbaCode || '').toLowerCase().includes(q) ||
      g.name.toLowerCase().includes(q) ||
      g.address.toLowerCase().includes(q) ||
      (g.tel || '').toLowerCase().includes(q) ||
      g.shifts.some((s) => s.codeName.toLowerCase().includes(q))
    );
  });

  const filteredRanking = ranking.filter((r) => {
    if (!rankingSearch.trim()) return true;
    const q = rankingSearch.trim().toLowerCase();
    return (
      r.employeeCode.toLowerCase().includes(q) ||
      r.fullName.toLowerCase().includes(q) ||
      r.managerName.toLowerCase().includes(q)
    );
  });

  if (!currentUser) {
    return (
      <div className="flex min-h-screen items-center justify-center text-base text-slate-500">
        読み込み中...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FCFDFF]">
      <AppHeader user={currentUser} />

      <main className="mx-auto max-w-[1640px] px-5 py-6">
        <MobileAdminNotice />
        {/* Header & Mode Switcher */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <h1 className="flex items-center gap-2.5 text-xl font-bold text-slate-700">
            <Building2 className="h-6 w-6 text-indigo-400" />
            <span>現場・シフト枠 ＆ 出勤実績ランキング</span>
          </h1>

          <div className="flex items-center gap-1.5 rounded-xl border border-slate-200/65 bg-[#F9FBFE] p-1">
            <button
              type="button"
              onClick={() => setActiveTab('MASTER')}
              className={`flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${
                activeTab === 'MASTER'
                  ? 'border-indigo-200/75 bg-white text-indigo-700 shadow-2xs'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              <Building2 className="h-4 w-4" />
              <span>現場・シフト一覧</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('RANKING')}
              className={`flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${
                activeTab === 'RANKING'
                  ? 'border-indigo-200/75 bg-white text-indigo-700 shadow-2xs'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              <Trophy className="h-4 w-4" />
              <span>出勤回数ランキング</span>
            </button>
          </div>
        </div>

        {activeTab === 'MASTER' ? (
          <>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/65 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
              <div className="relative min-w-[260px] flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="現場ID・現場名・住所・シフト名で検索..."
                  className="w-full rounded-xl border border-slate-200/90 bg-[#FCFDFF] py-2 pl-10 pr-3 text-sm text-slate-700 focus:border-indigo-400 focus:bg-white focus:outline-none"
                />
              </div>

              {isManager && (
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={downloadSampleCsv}
                    className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-600 hover:bg-[#F8FAFC] hover:text-slate-700"
                  >
                    <Download className="h-4 w-4" />
                    <span>サンプルCSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCsvText('');
                      setCsvError('');
                      setShowCsvModal(true);
                    }}
                    className="flex items-center gap-1.5 rounded-xl border border-sky-200/80 bg-sky-50/70 px-3.5 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-100/70"
                  >
                    <Upload className="h-4 w-4" />
                    <span>CSV取込</span>
                  </button>
                  <button
                    type="button"
                    onClick={openCreateGenba}
                    className="flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/90 px-4 py-2 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 transition-colors"
                  >
                    <Plus className="h-4 w-4" />
                    <span>＋ 現場を追加</span>
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-5">
              {loading ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
                  読み込み中...
                </div>
              ) : filteredGenbas.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
                  該当する現場が見つかりません。
                </div>
              ) : (
                filteredGenbas.map((genba) => (
                  <div
                    key={genba.id}
                    className="overflow-hidden rounded-2xl border border-slate-200/65 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.02)]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/65 bg-[#F9FBFE] px-5 py-3.5">
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
                        {genba.genbaCode && (
                          <span className="rounded-lg border border-slate-200/80 bg-white px-2 py-0.5 font-mono text-xs font-bold text-slate-500 tabular-nums">
                            {genba.genbaCode}
                          </span>
                        )}
                        <span className="break-words text-base font-bold text-slate-700">
                          {genba.name}
                        </span>
                        {genba.address && (
                          <span className="text-sm text-slate-500">
                            📍 {genba.address}
                          </span>
                        )}
                        {genba.tel && (
                          <span className="text-xs font-medium text-slate-500 tabular-nums">
                            📞 {genba.tel}
                          </span>
                        )}
                        {genba.managerNote && (
                          <span className="rounded-lg border border-amber-200/80 bg-amber-50/80 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                            {genba.managerNote}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedHistoryGenbaId(genba.id);
                            setActiveTab('RANKING');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-indigo-200 hover:bg-indigo-50/50 hover:text-indigo-700 transition-colors"
                        >
                          <Trophy className="h-3.5 w-3.5 text-amber-500" />
                          <span>実績ランキング</span>
                        </button>
                        {isManager && (
                          <>
                            <button
                              type="button"
                              onClick={() => openCreateShift(genba)}
                              className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50/85 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:border-indigo-300 hover:bg-indigo-100/80 transition-colors"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>シフト追加</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditGenba(genba)}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              <span>編集</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteGenba(genba)}
                              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 bg-white text-slate-600">
                            <th className="px-5 py-3 font-extrabold whitespace-nowrap">
                              シフト名
                            </th>
                            {canViewAllShiftHours && (
                              <>
                                <th className="px-5 py-3 font-extrabold whitespace-nowrap">
                                  時間帯
                                </th>
                                <th className="px-5 py-3 font-extrabold whitespace-nowrap">
                                  休憩
                                </th>
                                <th className="px-5 py-3 font-extrabold whitespace-nowrap">
                                  実働時間
                                </th>
                              </>
                            )}
                            <th className="px-5 py-3 font-extrabold whitespace-nowrap">
                              曜日別必要人数（月〜日）
                            </th>
                            {isManager && (
                              <th className="px-5 py-3 text-right font-extrabold whitespace-nowrap">
                                操作
                              </th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {genba.shifts.length === 0 ? (
                            <tr>
                              <td
                                colSpan={6}
                                className="px-5 py-6 text-center text-slate-400"
                              >
                                シフト枠がまだ登録されていません。
                              </td>
                            </tr>
                          ) : (
                            genba.shifts.map((shift) => {
                              let dailyMap: Record<string, unknown> = {};
                              try {
                                dailyMap = JSON.parse(
                                  shift.dailyHeadcountJson || '{}'
                                );
                              } catch {
                                dailyMap = {};
                              }
                              const activeSet = new Set(
                                shift.activeDays.split(',')
                              );

                              return (
                                <tr
                                  key={shift.id}
                                  className="hover:bg-slate-50/80"
                                >
                                  <td className="max-w-[240px] whitespace-normal break-words [overflow-wrap:anywhere] px-5 py-3.5 font-extrabold leading-snug text-slate-900">
                                    {shift.codeName}
                                  </td>
                                  {canViewAllShiftHours && (
                                    <>
                                      <td className="px-5 py-3.5 text-slate-700 tabular-nums whitespace-nowrap">
                                        {shift.startTime || shift.endTime ? (
                                          <span className="inline-flex items-center gap-1.5 font-semibold">
                                            <Clock className="h-4 w-4 text-slate-400" />
                                            <span>
                                              {shift.startTime || '—'} 〜{' '}
                                              {shift.endTime || '—'}
                                            </span>
                                          </span>
                                        ) : (
                                          <span className="text-slate-400">
                                            指定なし
                                          </span>
                                        )}
                                      </td>
                                      <td className="px-5 py-3.5 text-slate-600 tabular-nums whitespace-nowrap">
                                        {shift.breakHours}h
                                      </td>
                                      <td className="px-5 py-3.5 whitespace-nowrap">
                                        {shift.paidHours !== null && (
                                          <span className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1 font-extrabold text-indigo-700 tabular-nums">
                                            {shift.paidHours}h
                                          </span>
                                        )}
                                      </td>
                                    </>
                                  )}
                                  <td className="px-5 py-3.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {WEEKDAY_LABELS.map((w) => {
                                        const isOn = activeSet.has(
                                          String(w.day)
                                        );
                                        const reqCount =
                                          dailyMap[String(w.day)] !== undefined
                                            ? Number(dailyMap[String(w.day)])
                                            : isOn
                                              ? shift.defaultHeadcount
                                              : 0;
                                        return (
                                          <span
                                            key={w.day}
                                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-bold tabular-nums ${
                                              isOn && reqCount > 0
                                                ? w.day === 6
                                                  ? 'border-sky-200 bg-sky-50 text-sky-700'
                                                  : w.day === 7
                                                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                                                    : 'border-slate-200 bg-slate-100 text-slate-800'
                                                : 'border-slate-100 bg-slate-50 text-slate-300'
                                            }`}
                                          >
                                            <span>{w.label}</span>
                                            <span>
                                              {isOn && reqCount > 0
                                                ? `${reqCount}人`
                                                : '休'}
                                            </span>
                                          </span>
                                        );
                                      })}
                                    </div>
                                  </td>
                                  {isManager && (
                                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                                      <div className="inline-flex items-center gap-2">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            openEditShift(genba, shift)
                                          }
                                          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                                        >
                                          編集
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleDeleteShift(shift)
                                          }
                                          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                                        >
                                          削除
                                        </button>
                                      </div>
                                    </td>
                                  )}
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        ) : (
          /* TAB 2: All-Time Genba Attendance History Ranking */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex flex-wrap items-center gap-2.5 text-sm">
                <span className="font-bold text-slate-700 whitespace-nowrap">
                  現場を選択：
                </span>
                <SearchableGenbaSelect
                  genbas={genbas.map((g) => ({
                    id: g.id,
                    genbaCode: g.genbaCode,
                    name: g.name,
                    address: g.address,
                    tel: g.tel,
                    shiftCount: g.shifts.length,
                  }))}
                  value={selectedHistoryGenbaId}
                  onChange={setSelectedHistoryGenbaId}
                  allLabel="すべての現場（全社合計）"
                  placeholder="現場名・所在地で素早く検索..."
                />
              </div>

              <div className="relative min-w-[240px] flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={rankingSearch}
                  onChange={(e) => setRankingSearch(e.target.value)}
                  placeholder="社員番号・氏名・マネージャーで検索..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-10 pr-3 text-sm text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                      <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                        順位
                      </th>
                      <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                        社員番号
                      </th>
                      <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                        氏名
                      </th>
                      <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                        区分
                      </th>
                      <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                        マネージャー
                      </th>
                      <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                        累計出勤回数
                      </th>
                      {canViewAllShiftHours && (
                        <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                          累計実働時間
                        </th>
                      )}
                      <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                        最終勤務日
                      </th>
                      <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                        シフト内訳
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {loadingRanking ? (
                      <tr>
                        <td
                          colSpan={9}
                          className="px-4 py-10 text-center text-slate-400"
                        >
                          集計中...
                        </td>
                      </tr>
                    ) : filteredRanking.length === 0 ? (
                      <tr>
                        <td
                          colSpan={9}
                          className="px-4 py-10 text-center text-slate-400"
                        >
                          勤務実績があるスタッフはまだいません。
                        </td>
                      </tr>
                    ) : (
                      filteredRanking.map((item, idx) => (
                        <tr key={item.employeeId} className="hover:bg-slate-50">
                          <td className="px-4 py-3.5 font-bold tabular-nums whitespace-nowrap">
                            {idx === 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-extrabold text-amber-800 border border-amber-300">
                                🥇 1位
                              </span>
                            ) : idx === 1 ? (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-slate-200 px-2.5 py-1 text-xs font-extrabold text-slate-800">
                                🥈 2位
                              </span>
                            ) : idx === 2 ? (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-orange-100 px-2.5 py-1 text-xs font-extrabold text-orange-800">
                                🥉 3位
                              </span>
                            ) : (
                              <span className="text-slate-600">{idx + 1}位</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            #{item.employeeCode}
                          </td>
                          <td className="px-4 py-3.5 text-base font-extrabold text-slate-900 whitespace-nowrap">
                            {item.fullName}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <span
                              className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                                item.category === 'TOKUTEI'
                                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                  : 'bg-teal-50 text-teal-700 border border-teal-200'
                              }`}
                            >
                              {item.category === 'TOKUTEI'
                                ? '特定技能'
                                : '技能実習生'}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-slate-700 whitespace-nowrap">
                            {item.managerName || '—'}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <span className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1 text-sm font-extrabold text-indigo-700 tabular-nums">
                              {item.shiftCount} 回
                            </span>
                          </td>
                          {canViewAllShiftHours && (
                            <td className="px-4 py-3.5 font-bold text-slate-800 tabular-nums whitespace-nowrap">
                              {item.totalHours !== null
                                ? `${item.totalHours}h`
                                : '—'}
                            </td>
                          )}
                          <td className="px-4 py-3.5 text-slate-600 tabular-nums whitespace-nowrap">
                            {item.lastWorkedDate}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex flex-wrap gap-1.5">
                              {Object.entries(item.shiftBreakdown).map(
                                ([sName, cnt]) => (
                                  <span
                                    key={sName}
                                    className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 border border-slate-200 tabular-nums"
                                  >
                                    {sName}: {cnt}回
                                  </span>
                                )
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Genba Modal */}
      {showGenbaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/12 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-extrabold text-slate-900">
              {editingGenba ? '現場の編集' : '新規現場の登録'}
            </h2>

            {genbaError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700"
              >
                {genbaError}
              </div>
            )}

            <form onSubmit={handleSaveGenba} noValidate className="mt-5 space-y-4">
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="genba-name-input"
                    className="flex items-center gap-2 text-sm font-bold text-slate-700"
                  >
                    <span>現場名</span>
                    <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                      必須
                    </span>
                  </label>
                  <span
                    className={`text-xs font-bold tabular-nums ${
                      countChars(genbaName) > MAX_GENBA_NAME_LENGTH
                        ? 'text-rose-600'
                        : 'text-slate-400'
                    }`}
                  >
                    {countChars(genbaName)} / {MAX_GENBA_NAME_LENGTH}文字
                  </span>
                </div>
                <input
                  id="genba-name-input"
                  type="text"
                  required
                  maxLength={MAX_GENBA_NAME_LENGTH}
                  aria-describedby="genba-name-help"
                  value={genbaName}
                  onChange={(e) => {
                    setGenbaName(e.target.value);
                    if (genbaError) setGenbaError('');
                  }}
                  placeholder="例: 大和ハウス工業 関西物流センター尼崎第3倉庫"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
                <p
                  id="genba-name-help"
                  className="mt-1 text-xs font-medium text-slate-500"
                >
                  ※正式名称・ビル名などの長い現場名もそのまま登録できます（最大{MAX_GENBA_NAME_LENGTH}文字）。
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                    <span>現場ID</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      任意
                    </span>
                  </label>
                  <input
                    type="text"
                    value={genbaCode}
                    onChange={(e) => setGenbaCode(e.target.value)}
                    placeholder="例: GB00001"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 font-mono text-sm tabular-nums"
                  />
                </div>

                <div>
                  <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                    <span>電話番号</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      任意
                    </span>
                  </label>
                  <input
                    type="tel"
                    value={genbaTel}
                    onChange={(e) => setGenbaTel(e.target.value)}
                    placeholder="例: 06-1234-5678"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                  <span>所在地</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                    任意
                  </span>
                </label>
                <input
                  type="text"
                  value={genbaAddress}
                  onChange={(e) => setGenbaAddress(e.target.value)}
                  placeholder="例: 大阪府大阪市..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                  <span>備考</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                    任意
                  </span>
                </label>
                <input
                  type="text"
                  value={genbaNote}
                  onChange={(e) => setGenbaNote(e.target.value)}
                  placeholder="メモなど"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-3">
                <button
                  type="button"
                  onClick={() => setShowGenbaModal(false)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  className="rounded-xl border border-indigo-200 bg-indigo-50 px-5 py-2.5 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 transition-colors"
                >
                  保存する
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Shift Modal */}
      {showShiftModal && targetGenba && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/12 p-4 backdrop-blur-xs">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-extrabold text-slate-900">
              {editingShift ? 'シフト枠の編集' : 'シフト枠の追加'}
            </h2>
            <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 break-words">
              対象現場：{targetGenba.name}
            </div>

            {shiftError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700"
              >
                {shiftError}
              </div>
            )}

            {duplicateHoursWarning && (
              <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900">
                <div className="flex items-start gap-2 font-bold">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>同じ実働時間のシフトが既に存在します</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed break-words">
                  {duplicateHoursWarning}
                </p>
                <label className="mt-2.5 flex items-center gap-2 text-xs font-bold text-amber-950">
                  <input
                    type="checkbox"
                    checked={confirmDuplicate}
                    onChange={(e) => setConfirmDuplicate(e.target.checked)}
                    className="h-4 w-4 rounded border-amber-400 text-amber-600"
                  />
                  <span>確認の上、このまま保存する</span>
                </label>
              </div>
            )}

            <form onSubmit={handleSaveShift} noValidate className="mt-5 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor="shift-codename-input"
                      className="flex items-center gap-1.5 text-sm font-bold text-slate-700"
                    >
                      <span>シフト表示名（短縮名）</span>
                      <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                        必須
                      </span>
                    </label>
                    <span
                      className={`text-xs font-extrabold tabular-nums ${
                        countChars(codeName.trim()) > MAX_SHIFT_CODE_NAME_LENGTH
                          ? 'text-rose-600'
                          : countChars(codeName.trim()) >=
                              MAX_SHIFT_CODE_NAME_LENGTH - 3
                            ? 'text-amber-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {countChars(codeName.trim())} / {MAX_SHIFT_CODE_NAME_LENGTH}
                      文字
                    </span>
                  </div>
                  <input
                    id="shift-codename-input"
                    type="text"
                    required
                    maxLength={MAX_SHIFT_CODE_NAME_LENGTH}
                    aria-describedby="shift-codename-help"
                    aria-invalid={
                      countChars(codeName.trim()) > MAX_SHIFT_CODE_NAME_LENGTH
                    }
                    value={codeName}
                    onChange={(e) => {
                      setCodeName(e.target.value);
                      if (shiftError) setShiftError('');
                    }}
                    placeholder="例: 城東区社協 7H"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-slate-900"
                  />
                  <p
                    id="shift-codename-help"
                    className="mt-1 text-[11px] font-medium leading-relaxed text-slate-500"
                  >
                    ※週間シフト表・PDF枠内に収まるよう、最大{MAX_SHIFT_CODE_NAME_LENGTH}文字以内で入力してください。
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="shift-paidhours-input"
                    className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-slate-700"
                  >
                    <span>実働時間 (h)</span>
                    <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                      必須
                    </span>
                  </label>
                  <input
                    id="shift-paidhours-input"
                    type="number"
                    step="0.25"
                    min="0.25"
                    max="24"
                    required
                    value={paidHours}
                    onChange={(e) => setPaidHours(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-slate-700">
                    <span>開始時間</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      任意
                    </span>
                  </label>
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm tabular-nums"
                  />
                </div>

                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-slate-700">
                    <span>終了時間</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      任意
                    </span>
                  </label>
                  <input
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm tabular-nums"
                  />
                </div>

                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-slate-700">
                    <span>休憩 (h)</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      任意
                    </span>
                  </label>
                  <input
                    type="number"
                    step="0.25"
                    min="0"
                    value={breakHours}
                    onChange={(e) => setBreakHours(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="mb-2 block text-sm font-bold text-slate-700">
                  稼働曜日・必要人数（月〜日）
                </label>
                <div className="grid grid-cols-7 gap-2">
                  {WEEKDAY_LABELS.map((w) => {
                    const isOn = activeDays.includes(w.day);
                    return (
                      <div
                        key={w.day}
                        className={`flex flex-col items-center rounded-xl border p-2 ${
                          isOn
                            ? w.day === 6
                              ? 'border-sky-300 bg-sky-50/70'
                              : w.day === 7
                                ? 'border-rose-300 bg-rose-50/70'
                                : 'border-indigo-200 bg-indigo-50/40'
                            : 'border-slate-200 bg-slate-50 opacity-60'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleActiveDay(w.day)}
                          className={`mb-1.5 w-full rounded-lg border py-1 text-xs font-bold transition-colors ${
                            isOn
                              ? w.day === 6
                                ? 'border-sky-200 bg-sky-50 text-sky-700'
                                : w.day === 7
                                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                                  : 'border-indigo-200 bg-indigo-50 text-indigo-700'
                              : 'border-slate-200 bg-white text-slate-400'
                          }`}
                        >
                          {w.label}
                        </button>
                        <input
                          type="number"
                          min="0"
                          max="99"
                          disabled={!isOn}
                          value={isOn ? dailyCounts[String(w.day)] ?? 1 : 0}
                          onChange={(e) =>
                            setDailyCounts({
                              ...dailyCounts,
                              [String(w.day)]: parseInt(e.target.value, 10) || 0,
                            })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-1 py-1 text-center text-sm font-bold tabular-nums disabled:bg-slate-100"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-3">
                <button
                  type="button"
                  onClick={() => setShowShiftModal(false)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  className="rounded-xl border border-indigo-200 bg-indigo-50 px-5 py-2.5 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 transition-colors"
                >
                  保存する
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      {showCsvModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/12 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-extrabold text-slate-900">
              現場・シフトCSV取込
            </h2>
            <p className="mt-1.5 text-xs font-medium leading-relaxed text-slate-600">
              ※1列目「現場名」は長い正式名称も登録可能（最大{MAX_GENBA_NAME_LENGTH}文字）ですが、2列目「シフト表示名」は{MAX_SHIFT_CODE_NAME_LENGTH}文字以内の短縮名を指定してください。
            </p>

            {csvError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700"
              >
                {csvError}
              </div>
            )}

            <form onSubmit={handleImportCsv} noValidate className="mt-4 space-y-4">
              <div>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleCsvFileUpload}
                  className="mb-3 block w-full text-sm text-slate-600 file:mr-3 file:rounded-xl file:border-0 file:bg-indigo-50 file:px-4 file:py-2 file:text-sm file:font-bold file:text-indigo-700"
                />
                <textarea
                  rows={6}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder={`現場名,シフト表示名,実働時間,開始時間,終了時間,休憩時間,稼働曜日,標準必要人数,所在地,備考\nユニバーサル,ユニバーサル 7H,7,08:00,16:00,1,月火水木金土日,4,大阪市此花区,通年`}
                  className="w-full rounded-xl border border-slate-300 p-3 font-mono text-sm"
                />
              </div>

              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowCsvModal(false)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
                >
                  閉じる
                </button>
                <button
                  type="submit"
                  className="rounded-xl border border-indigo-200 bg-indigo-50 px-5 py-2.5 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 transition-colors"
                >
                  インポート実行
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ToastSnackbar
        message={toastMsg}
        tone={toastTone}
        onClose={() => setToastMsg(null)}
      />
    </div>
  );
}
