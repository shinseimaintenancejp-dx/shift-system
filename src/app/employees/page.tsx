'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Users,
  UserPlus,
  Upload,
  Download,
  CalendarOff,
  Search,
  Edit3,
  Trash2,
  Copy,
  Check,
  KeyRound,
  X,
} from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import { MobileAdminNotice } from '@/components/mobile/MobileAdminNotice';
import { ToastSnackbar, type ToastTone } from '@/components/ToastSnackbar';
import type { SessionUser } from '@/lib/jwt';
import {
  canManageShift,
  resolveDefaultLandingPath,
} from '@/lib/permissions/engine';
import {
  EMPLOYEE_CODE_LENGTH,
  formatInitialCredentialsForCopy,
  LOGIN_NAME_RULE_HINT,
  MAX_LOGIN_NAME_LENGTH,
  normalizeEmployeeCode,
  normalizeLoginName,
  toHalfWidthDigits,
} from '@/lib/employee-code';

interface LeaveRecord {
  id: string;
  startDate: string;
  endDate: string;
  reason: string;
  createdBy: string;
}

interface EmployeeRecord {
  id: string;
  employeeCode: string;
  fullName: string;
  furigana: string;
  gender: string;
  birthDate: string;
  postalCode: string;
  address: string;
  phone: string;
  mobilePhone: string;
  category: 'TOKUTEI' | 'TRAINEE';
  managerUserId?: string | null;
  managerName: string;
  status: 'ACTIVE' | 'ON_LEAVE' | 'RESIGNED';
  hireDate: string;
  notes: string;
  user: {
    id: string;
    loginId: string;
    loginName?: string | null;
    role?: string;
    isShiftManager?: boolean;
    shiftLevel?: string;
    initialPassword: string | null;
    mustChangePassword: boolean;
    canEditSchedule: boolean;
    isActive: boolean;
  } | null;
  leaves: LeaveRecord[];
}

interface ManagerUserOption {
  id: string;
  loginId: string;
  name: string;
}

export default function EmployeesPage() {
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [managerUsers, setManagerUsers] = useState<ManagerUserOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [managerFilter, setManagerFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<ToastTone>('success');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Create / Edit Employee Modal
  const [showEmpModal, setShowEmpModal] = useState(false);
  const [editingEmp, setEditingEmp] = useState<EmployeeRecord | null>(null);
  const [employeeCode, setEmployeeCode] = useState('');
  const [loginName, setLoginName] = useState('');
  const [fullName, setFullName] = useState('');
  const [furigana, setFurigana] = useState('');
  const [gender, setGender] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [mobilePhone, setMobilePhone] = useState('');
  const [category, setCategory] = useState<'TOKUTEI' | 'TRAINEE'>('TOKUTEI');
  const [managerUserId, setManagerUserId] = useState('');
  const [managerName, setManagerName] = useState('');
  const [status, setStatus] = useState<'ACTIVE' | 'ON_LEAVE' | 'RESIGNED'>(
    'ACTIVE'
  );
  const [hireDate, setHireDate] = useState('');
  const [notes, setNotes] = useState('');
  const [accountRole, setAccountRole] = useState<'VIEWER' | 'LEADER'>('VIEWER');
  const [leaderCanEdit, setLeaderCanEdit] = useState(false);
  const [formError, setFormError] = useState('');
  const [codeFieldError, setCodeFieldError] = useState('');
  const codeInputRef = useRef<HTMLInputElement | null>(null);

  // Leave Modal
  const [leaveTargetEmp, setLeaveTargetEmp] = useState<EmployeeRecord | null>(
    null
  );
  const [leaveStartDate, setLeaveStartDate] = useState('2026-11-16');
  const [leaveEndDate, setLeaveEndDate] = useState('2026-11-30');
  const [leaveReason, setLeaveReason] = useState('一時帰国');
  const [leaveError, setLeaveError] = useState('');

  // CSV Modal
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvError, setCsvError] = useState('');
  const [csvImportedAccounts, setCsvImportedAccounts] = useState<
    {
      employeeCode: string;
      loginName?: string;
      fullName: string;
      initialPassword: string;
    }[]
  >([]);

  const toastTimerRef = useRef<number | null>(null);
  const showToast = (msg: string, tone: ToastTone = 'success') => {
    setToastTone(tone);
    setToastMsg(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 10000);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [meRes, empRes] = await Promise.all([
        fetch('/api/auth/me'),
        fetch('/api/employees'),
      ]);
      const meData = await meRes.json();
      if (!meRes.ok || !meData.user) {
        window.location.replace('/login');
        return;
      }
      if (!canManageShift(meData.user)) {
        window.location.replace(resolveDefaultLandingPath(meData.user));
        return;
      }
      setCurrentUser(meData.user);

      if (empRes.ok) {
        const empData = await empRes.json();
        setEmployees(empData.employees || []);
        setManagerUsers(empData.managerUsers || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreateModal = () => {
    setEditingEmp(null);
    setEmployeeCode('');
    setLoginName('');
    setFullName('');
    setFurigana('');
    setGender('');
    setBirthDate('');
    setPostalCode('');
    setAddress('');
    setPhone('');
    setMobilePhone('');
    setCategory('TOKUTEI');
    setManagerUserId('');
    setManagerName('');
    setStatus('ACTIVE');
    setHireDate('');
    setNotes('');
    setAccountRole('VIEWER');
    setLeaderCanEdit(false);
    setFormError('');
    setCodeFieldError('');
    setShowEmpModal(true);
  };

  const openEditModal = (emp: EmployeeRecord) => {
    setEditingEmp(emp);
    setEmployeeCode(emp.employeeCode);
    setLoginName(emp.user?.loginName || emp.employeeCode);
    setFullName(emp.fullName);
    setFurigana(emp.furigana || '');
    setGender(emp.gender || '');
    setBirthDate(emp.birthDate || '');
    setPostalCode(emp.postalCode || '');
    setAddress(emp.address || '');
    setPhone(emp.phone || '');
    setMobilePhone(emp.mobilePhone || '');
    setCategory(emp.category);
    const matchedManager =
      (emp.managerUserId
        ? managerUsers.find((u) => u.id === emp.managerUserId)
        : undefined) ||
      managerUsers.find((u) => u.name === emp.managerName);
    setManagerUserId(matchedManager ? matchedManager.id : '');
    setManagerName(matchedManager ? matchedManager.name : '');
    setStatus(emp.status);
    setHireDate(emp.hireDate || '');
    setNotes(emp.notes || '');
    const isLeader =
      typeof emp.user?.isShiftManager === 'boolean'
        ? emp.user.isShiftManager
        : emp.user?.role === 'LEADER' || Boolean(emp.user?.canEditSchedule);
    setAccountRole(isLeader ? 'LEADER' : 'VIEWER');
    setLeaderCanEdit(Boolean(emp.user?.canEditSchedule));
    setFormError('');
    setCodeFieldError('');
    setShowEmpModal(true);
  };

  const handleEmployeeCodeBlur = () => {
    if (editingEmp) return;
    const raw = employeeCode.trim();
    if (!raw) return;
    const normalized = normalizeEmployeeCode(raw);
    if (normalized) {
      setEmployeeCode(normalized);
      setCodeFieldError('');
    } else {
      setCodeFieldError(
        `社員番号は${EMPLOYEE_CODE_LENGTH}桁以内の数字で入力してください（5桁未満は先頭に0が自動補完されます）。`
      );
    }
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (editingEmp) {
      if (!fullName.trim()) {
        setFormError('氏名を入力してください。');
        return;
      }
      const parsedLoginName = normalizeLoginName(loginName, {
        allowNumericLoginId: editingEmp.employeeCode,
      });
      if (parsedLoginName.error) {
        setFormError(parsedLoginName.error);
        return;
      }

      const res = await fetch('/api/employees', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingEmp.id,
          fullName,
          furigana,
          gender,
          birthDate,
          postalCode,
          address,
          phone,
          mobilePhone,
          category,
          managerUserId: managerUserId || null,
          managerName,
          status,
          hireDate,
          notes,
          accountRole,
          canEditSchedule: accountRole === 'LEADER' ? leaderCanEdit : false,
          loginName: loginName.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || '更新に失敗しました。');
        return;
      }
      setShowEmpModal(false);
      showToast(`「${fullName}」を更新しました。`);
      loadData();
    } else {
      const normalizedCode = normalizeEmployeeCode(employeeCode);
      if (!normalizedCode) {
        const msg = `社員番号は${EMPLOYEE_CODE_LENGTH}桁以内の数字で入力してください（5桁未満の場合は先頭に0が自動補完されます。例：25 → 00025）。`;
        setCodeFieldError(msg);
        setFormError(msg);
        codeInputRef.current?.focus();
        return;
      }
      setEmployeeCode(normalizedCode);
      setCodeFieldError('');

      if (!fullName.trim()) {
        setFormError('氏名を入力してください。');
        return;
      }

      const parsedLoginName = normalizeLoginName(loginName, {
        allowNumericLoginId: normalizedCode,
      });
      if (parsedLoginName.error) {
        setFormError(parsedLoginName.error);
        return;
      }

      const res = await fetch('/api/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          employeeCode: normalizedCode,
          fullName,
          furigana,
          gender,
          birthDate,
          postalCode,
          address,
          phone,
          mobilePhone,
          category,
          managerUserId: managerUserId || null,
          managerName,
          status,
          hireDate,
          notes,
          accountRole,
          canEditSchedule: accountRole === 'LEADER' ? leaderCanEdit : false,
          loginName: loginName.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || '登録に失敗しました。');
        return;
      }
      setShowEmpModal(false);
      showToast(
        `「${fullName}（ID: ${normalizedCode}）」を登録しました（初期PW: ${data.generatedCredentials?.initialPassword}）`
      );
      loadData();
    }
  };

  const handleDeleteEmployee = async (emp: EmployeeRecord) => {
    const res = await fetch(`/api/employees?id=${emp.id}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      showToast(`「${emp.fullName}」を削除しました。`);
      loadData();
    } else {
      const data = await res.json().catch(() => ({}));
      showToast(data.error || 'スタッフの削除に失敗しました。', 'error');
    }
  };

  const handleAddLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leaveTargetEmp) return;
    setLeaveError('');

    if (!leaveStartDate || !leaveEndDate) {
      setLeaveError('開始日と終了日を選択してください。');
      return;
    }
    if (leaveEndDate < leaveStartDate) {
      setLeaveError('終了日は開始日以降の日付を指定してください。');
      return;
    }

    const res = await fetch('/api/employees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'add_leave',
        employeeId: leaveTargetEmp.id,
        startDate: leaveStartDate,
        endDate: leaveEndDate,
        reason: leaveReason,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setLeaveError(data.error || '休職期間の登録に失敗しました。');
      return;
    }

    showToast(
      `${leaveTargetEmp.fullName} の休職期間（${leaveStartDate}〜${leaveEndDate}）を登録しました。`
    );
    loadData();
    setLeaveTargetEmp(null);
    setLeaveError('');
  };

  const handleDeleteLeave = async (leaveId: string) => {
    setLeaveError('');
    const res = await fetch('/api/employees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'delete_leave',
        leaveId,
      }),
    });
    if (res.ok) {
      showToast('休職期間を削除しました。');
      loadData();
      setLeaveTargetEmp(null);
      setLeaveError('');
    } else {
      const data = await res.json().catch(() => ({}));
      setLeaveError(data.error || '休職期間の削除に失敗しました。');
    }
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      setCsvText(String(ev.target?.result || ''));
      setCsvError('');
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
    const res = await fetch('/api/employees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'import_csv',
        csvText,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setCsvError(data.error || 'CSVインポートに失敗しました。');
      return;
    }

    setCsvImportedAccounts(data.createdAccounts || []);
    showToast(
      `CSV取込完了：新規 ${data.importedCount} 名、更新 ${data.updatedCount} 名`
    );
    loadData();
  };

  const downloadSampleCsv = () => {
    const sampleManager = managerUsers[0]?.name || '';
    const sample = `\uFEFF社員番号,氏名,区分,マネージャー,ステータス,備考\n01020,グエン ヴァン A,特定技能,${sampleManager},在籍中,大阪エリア担当\n21,チャン ティ B,技能実習生,${sampleManager},在籍中,5桁未満は00021に自動補完\n`;
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'employees_sample.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const managers = Array.from(
    new Set([
      ...managerUsers.map((u) => u.name),
      ...employees.map((e) => e.managerName).filter(Boolean),
    ])
  );

  const filteredEmployees = employees.filter((e) => {
    if (categoryFilter !== 'ALL' && e.category !== categoryFilter) return false;
    if (managerFilter !== 'ALL' && e.managerName !== managerFilter)
      return false;
    if (statusFilter !== 'ALL' && e.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        e.employeeCode.toLowerCase().includes(q) ||
        (e.user?.loginName || '').toLowerCase().includes(q) ||
        e.fullName.toLowerCase().includes(q) ||
        (e.furigana || '').toLowerCase().includes(q) ||
        (e.address || '').toLowerCase().includes(q) ||
        (e.phone || '').toLowerCase().includes(q) ||
        (e.mobilePhone || '').toLowerCase().includes(q) ||
        e.managerName.toLowerCase().includes(q)
      );
    }
    return true;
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
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <h1 className="flex items-center gap-2.5 text-xl font-bold text-slate-700">
            <Users className="h-6 w-6 text-indigo-400" />
            <span>スタッフ管理</span>
          </h1>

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
                setCsvImportedAccounts([]);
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
              onClick={openCreateModal}
              className="flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/90 px-4 py-2 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 transition-colors"
            >
              <UserPlus className="h-4 w-4" />
              <span>＋ スタッフ追加</span>
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="社員番号・ログイン名・氏名・フリガナ・マネージャーで検索..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-10 pr-9 text-sm text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="検索語をクリア"
                  className="absolute right-2.5 top-2 flex h-5 w-5 items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-sm">
              {[
                { key: 'ALL', label: 'すべて' },
                { key: 'TOKUTEI', label: '特定技能' },
                { key: 'TRAINEE', label: '技能実習生' },
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setCategoryFilter(item.key)}
                  className={`rounded-xl border px-3.5 py-2 font-bold transition-colors whitespace-nowrap ${
                    categoryFilter === item.key
                      ? 'border-indigo-200/90 bg-indigo-50 text-indigo-700 shadow-2xs'
                      : 'border-slate-200/80 bg-[#F8FAFC] text-slate-600 hover:bg-slate-100/80 hover:text-slate-800'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <select
              value={managerFilter}
              onChange={(e) => setManagerFilter(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-700"
            >
              <option value="ALL">マネージャー：全員</option>
              {managers.map((m) => (
                <option key={m} value={m}>
                  マネージャー：{m}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-700"
            >
              <option value="ALL">状態：すべて</option>
              <option value="ACTIVE">在籍中</option>
              <option value="ON_LEAVE">一時休職</option>
              <option value="RESIGNED">退職済</option>
            </select>
          </div>

          {/* Search & Filter Result Count Bar */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs tabular-nums">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200/80 bg-indigo-50/75 px-3 py-1 text-sm font-bold text-indigo-700">
                <span>該当スタッフ：</span>
                <span className="text-base font-extrabold">
                  {filteredEmployees.length}
                </span>
                <span>名</span>
                {(search.trim() !== '' ||
                  categoryFilter !== 'ALL' ||
                  managerFilter !== 'ALL' ||
                  statusFilter !== 'ALL') && (
                  <span className="ml-0.5 text-xs font-semibold text-indigo-500">
                    （全{employees.length}名中）
                  </span>
                )}
              </span>

              <span className="rounded-lg border border-slate-200/80 bg-[#F9FBFE] px-2.5 py-1 font-semibold text-slate-600">
                特定技能{' '}
                <strong className="text-indigo-700">
                  {
                    filteredEmployees.filter((e) => e.category === 'TOKUTEI')
                      .length
                  }
                </strong>
                名
              </span>

              <span className="rounded-lg border border-slate-200/80 bg-[#F9FBFE] px-2.5 py-1 font-semibold text-slate-600">
                技能実習生{' '}
                <strong className="text-teal-700">
                  {
                    filteredEmployees.filter((e) => e.category === 'TRAINEE')
                      .length
                  }
                </strong>
                名
              </span>

              <span className="rounded-lg border border-slate-200/80 bg-[#F9FBFE] px-2.5 py-1 font-semibold text-slate-600">
                在籍中{' '}
                <strong className="text-emerald-700">
                  {
                    filteredEmployees.filter((e) => e.status === 'ACTIVE')
                      .length
                  }
                </strong>
                名
              </span>
            </div>

            {(search.trim() !== '' ||
              categoryFilter !== 'ALL' ||
              managerFilter !== 'ALL' ||
              statusFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setCategoryFilter('ALL');
                  setManagerFilter('ALL');
                  setStatusFilter('ALL');
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200/80 bg-rose-50/80 px-2.5 py-1 font-bold text-rose-700 hover:bg-rose-100/80 transition-colors"
              >
                <X className="h-3.5 w-3.5" />
                <span>検索条件をクリア</span>
              </button>
            )}
          </div>
        </div>

        {/* Table */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                  <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                    社員番号
                  </th>
                  <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                    氏名・フリガナ
                  </th>
                  <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                    区分・属性
                  </th>
                  <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                    連絡先・住所
                  </th>
                  <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                    入社日
                  </th>
                  <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                    マネージャー
                  </th>
                  <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                    状態 / 休職期間
                  </th>
                  <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                    初期パスワード
                  </th>
                  <th className="px-4 py-3.5 text-right font-extrabold whitespace-nowrap">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loading ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 py-10 text-center text-slate-400"
                    >
                      読み込み中...
                    </td>
                  </tr>
                ) : filteredEmployees.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 py-10 text-center text-slate-400"
                    >
                      該当するスタッフがいません。
                    </td>
                  </tr>
                ) : (
                  filteredEmployees.map((emp) => (
                    <tr
                      key={emp.id}
                      className="hover:bg-slate-50 transition-colors"
                    >
                      <td className="px-4 py-3.5 font-extrabold text-slate-800 tabular-nums whitespace-nowrap">
                        <div>#{emp.employeeCode}</div>
                        {emp.user?.loginName && (
                          <div className="mt-1">
                            {emp.user.loginName !== emp.employeeCode ? (
                              <span className="rounded border border-indigo-200/80 bg-indigo-50/70 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                                {emp.user.loginName}
                              </span>
                            ) : (
                              <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums">
                                ログイン名: {emp.user.loginName}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {emp.furigana && (
                          <div className="text-[11px] font-medium text-slate-400">
                            {emp.furigana}
                          </div>
                        )}
                        <div className="text-[15px] font-bold text-slate-800">
                          {emp.fullName}
                        </div>
                        {emp.notes && (
                          <div className="mt-0.5 text-xs text-slate-500">
                            {emp.notes}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-lg px-2.5 py-0.5 text-xs font-bold ${
                              emp.category === 'TOKUTEI'
                                ? 'border border-indigo-200 bg-indigo-50 text-indigo-700'
                                : 'border border-teal-200 bg-teal-50 text-teal-700'
                            }`}
                          >
                            {emp.category === 'TOKUTEI'
                              ? '特定技能'
                              : '技能実習生'}
                          </span>
                          {emp.gender && (
                            <span className="rounded-md border border-slate-200/80 bg-[#F8FAFC] px-2 py-0.5 text-xs font-semibold text-slate-600">
                              {emp.gender}
                            </span>
                          )}
                        </div>
                        {emp.birthDate && (
                          <div className="mt-1 text-xs font-medium text-slate-500 tabular-nums">
                            生年月日: {emp.birthDate}
                          </div>
                        )}
                      </td>
                      <td className="max-w-[260px] px-4 py-3.5 text-xs text-slate-600">
                        {(emp.mobilePhone || emp.phone) && (
                          <div className="font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                            📞 {emp.mobilePhone || emp.phone}
                            {emp.mobilePhone &&
                            emp.phone &&
                            emp.mobilePhone !== emp.phone
                              ? ` / ${emp.phone}`
                              : ''}
                          </div>
                        )}
                        {(emp.postalCode || emp.address) && (
                          <div className="mt-0.5 break-words leading-snug text-slate-500 tabular-nums">
                            {emp.postalCode ? `〒${emp.postalCode} ` : ''}
                            {emp.address}
                          </div>
                        )}
                        {!emp.mobilePhone &&
                          !emp.phone &&
                          !emp.postalCode &&
                          !emp.address && (
                            <span className="text-slate-400">—</span>
                          )}
                      </td>
                      <td className="px-4 py-3.5 text-xs font-semibold text-slate-600 tabular-nums whitespace-nowrap">
                        {emp.hireDate || '—'}
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-slate-700 whitespace-nowrap">
                        {emp.managerName || '—'}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-block rounded-lg px-2.5 py-1 text-xs font-bold whitespace-nowrap ${
                              emp.status === 'ACTIVE'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : emp.status === 'ON_LEAVE'
                                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                  : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {emp.status === 'ACTIVE'
                              ? '在籍中'
                              : emp.status === 'ON_LEAVE'
                                ? '一時休職'
                                : '退職済'}
                          </span>
                          {emp.leaves.map((lv) => (
                            <span
                              key={lv.id}
                              className="inline-flex items-center rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 border border-amber-200 tabular-nums"
                            >
                              {lv.startDate}〜{lv.endDate}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {emp.user?.mustChangePassword &&
                        emp.user?.initialPassword ? (
                          <div className="flex items-center gap-2">
                            <KeyRound className="h-4 w-4 text-amber-600" />
                            <span className="rounded-lg bg-amber-50 px-2.5 py-1 font-mono text-sm font-bold text-amber-900 border border-amber-200 tabular-nums">
                              {emp.user.initialPassword}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(
                                  formatInitialCredentialsForCopy({
                                    loginId: emp.employeeCode,
                                    loginName: emp.user?.loginName,
                                    initialPassword: emp.user?.initialPassword,
                                  })
                                );
                                setCopiedCode(emp.employeeCode);
                                setTimeout(() => setCopiedCode(null), 2000);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-50"
                            >
                              {copiedCode === emp.employeeCode ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              <span>コピー</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs font-medium text-slate-400">
                            変更済
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setLeaveError('');
                              setLeaveTargetEmp(emp);
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
                          >
                            <CalendarOff className="h-3.5 w-3.5" />
                            <span>休職設定</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(emp)}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>編集</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteEmployee(emp)}
                            className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>

      {/* Create / Edit Employee Modal */}
      {showEmpModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/12 p-4 backdrop-blur-xs">
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-extrabold text-slate-900">
              {editingEmp ? 'スタッフ編集' : 'スタッフ新規登録'}
            </h2>

            {formError && (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700">
                {formError}
              </div>
            )}

            <form onSubmit={handleSaveEmployee} noValidate className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="emp-code-input"
                  className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700"
                >
                  <span>社員番号（ログインID・5桁数字）</span>
                  <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                    必須
                  </span>
                </label>
                <input
                  ref={codeInputRef}
                  id="emp-code-input"
                  name="employeeCode"
                  type="text"
                  inputMode="numeric"
                  maxLength={EMPLOYEE_CODE_LENGTH}
                  required
                  disabled={Boolean(editingEmp)}
                  aria-describedby="emp-code-help"
                  aria-invalid={Boolean(codeFieldError)}
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={employeeCode}
                  onChange={(e) => {
                    setEmployeeCode(toHalfWidthDigits(e.target.value));
                    if (codeFieldError) setCodeFieldError('');
                    if (formError) setFormError('');
                  }}
                  onBlur={handleEmployeeCodeBlur}
                  placeholder="例: 01025（25と入力すると00025）"
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm text-slate-800 disabled:bg-slate-100 tabular-nums ${
                    codeFieldError ? 'border-rose-400 bg-rose-50/30' : 'border-slate-300'
                  }`}
                />
                <p
                  id="emp-code-help"
                  className={`mt-1 text-xs font-medium ${
                    codeFieldError ? 'text-rose-600' : 'text-slate-500'
                  }`}
                >
                  {codeFieldError ||
                    '※5桁の数字が必須です（5桁未満で入力すると先頭に「0」が自動補完されます）。'}
                </p>
              </div>

              <div>
                <label
                  htmlFor="emp-login-name-input"
                  className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700"
                >
                  <span>ログイン名</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                    任意
                  </span>
                </label>
                <input
                  id="emp-login-name-input"
                  name="loginName"
                  type="text"
                  maxLength={MAX_LOGIN_NAME_LENGTH}
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={loginName}
                  onChange={(e) => {
                    setLoginName(e.target.value);
                    if (formError) setFormError('');
                  }}
                  placeholder="例: nguyen.hoa（空欄時は社員番号と同一）"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none"
                />
                <p className="mt-1 text-xs font-medium text-slate-500">
                  ※空欄の場合、デフォルトで社員番号（ログインID）と同じログイン名が設定されます。変更する場合は{LOGIN_NAME_RULE_HINT}。
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                    <span>氏名</span>
                    <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                      必須
                    </span>
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="例: グエン ホア"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
                  />
                </div>

                <div>
                  <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                    <span>フリガナ</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      任意
                    </span>
                  </label>
                  <input
                    type="text"
                    value={furigana}
                    onChange={(e) => setFurigana(e.target.value)}
                    placeholder="例: グエン ティ ホア"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                    <span>性別</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      任意
                    </span>
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900"
                  >
                    <option value="">— 未設定 —</option>
                    <option value="女性">女性</option>
                    <option value="男性">男性</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                    <span>生年月日</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      任意
                    </span>
                  </label>
                  <input
                    type="date"
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 tabular-nums"
                  />
                </div>

                <div>
                  <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                    <span>入社年月日</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      任意
                    </span>
                  </label>
                  <input
                    type="date"
                    value={hireDate}
                    onChange={(e) => setHireDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900 tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                    <span>郵便番号</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      任意
                    </span>
                  </label>
                  <input
                    type="text"
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="例: 550-0025"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 tabular-nums"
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
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="例: 06-6582-3911"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 tabular-nums"
                  />
                </div>

                <div>
                  <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                    <span>携帯番号</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      任意
                    </span>
                  </label>
                  <input
                    type="tel"
                    value={mobilePhone}
                    onChange={(e) => setMobilePhone(e.target.value)}
                    placeholder="例: 080-1234-5678"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                  <span>住所</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                    任意
                  </span>
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="例: 大阪市西区九条南..."
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                    <span>区分</span>
                    <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                      必須
                    </span>
                  </label>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as 'TOKUTEI' | 'TRAINEE')
                    }
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
                  >
                    <option value="TOKUTEI">特定技能</option>
                    <option value="TRAINEE">技能実習生</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="emp-manager-select"
                    className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700"
                  >
                    <span>マネージャー</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                      任意
                    </span>
                  </label>
                  <select
                    id="emp-manager-select"
                    name="managerUserId"
                    value={managerUserId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setManagerUserId(nextId);
                      const found = managerUsers.find((u) => u.id === nextId);
                      setManagerName(found ? found.name : '');
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">— 未選択 —</option>
                    {managerUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}（ID: {u.loginId}）
                      </option>
                    ))}
                  </select>
                  {managerUsers.length === 0 && (
                    <p className="mt-1 text-[11px] font-medium text-slate-500">
                      ※「アカウント」画面で「マネージャー」権限のユーザーを作成すると選択できます。
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                  <span>在籍状態</span>
                  <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                    必須
                  </span>
                </label>
                <select
                  value={status}
                  onChange={(e) =>
                    setStatus(
                      e.target.value as 'ACTIVE' | 'ON_LEAVE' | 'RESIGNED'
                    )
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
                >
                  <option value="ACTIVE">在籍中</option>
                  <option value="ON_LEAVE">一時休職中</option>
                  <option value="RESIGNED">退職済</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                  <span>アカウント権限区分</span>
                  <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                    必須
                  </span>
                </label>
                <select
                  value={accountRole}
                  onChange={(e) =>
                    setAccountRole(e.target.value as 'VIEWER' | 'LEADER')
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-slate-900"
                >
                  <option value="VIEWER">
                    スタッフ（一般）— シフト閲覧のみ（編集不可）
                  </option>
                  <option value="LEADER">
                    マネージャー — 許可時にシフト調整可
                  </option>
                </select>
              </div>

              {accountRole === 'LEADER' && (
                <label className="flex items-start gap-2.5 rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-sm font-bold text-teal-950">
                  <input
                    type="checkbox"
                    checked={leaderCanEdit}
                    onChange={(e) => setLeaderCanEdit(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  <div>
                    <div>シフト表の編集（調整）を許可する</div>
                    <p className="mt-0.5 text-xs font-medium text-teal-800">
                      未チェックの場合は「閲覧のみ（既定）」となります。
                    </p>
                  </div>
                </label>
              )}

              <div>
                <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                  <span>備考</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                    任意
                  </span>
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="メモなど"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-3">
                <button
                  type="button"
                  onClick={() => setShowEmpModal(false)}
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

      {/* Leave Period Modal */}
      {leaveTargetEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/12 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-extrabold text-slate-900">
              休職期間の設定（{leaveTargetEmp.fullName}）
            </h2>

            {leaveTargetEmp.leaves.length > 0 && (
              <div className="mt-4 space-y-2">
                {leaveTargetEmp.leaves.map((lv) => (
                  <div
                    key={lv.id}
                    className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-sm text-amber-900"
                  >
                    <span className="font-bold tabular-nums">
                      {lv.startDate} 〜 {lv.endDate}（{lv.reason || '休職'}）
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteLeave(lv.id)}
                      className="text-rose-600 hover:underline font-bold"
                    >
                      削除
                    </button>
                  </div>
                ))}
              </div>
            )}

            {leaveError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700"
              >
                {leaveError}
              </div>
            )}

            <form onSubmit={handleAddLeave} noValidate className="mt-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-slate-700">
                    <span>開始日</span>
                    <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                      必須
                    </span>
                  </label>
                  <input
                    type="date"
                    required
                    value={leaveStartDate}
                    onChange={(e) => setLeaveStartDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-slate-700">
                    <span>終了日</span>
                    <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                      必須
                    </span>
                  </label>
                  <input
                    type="date"
                    required
                    value={leaveEndDate}
                    onChange={(e) => setLeaveEndDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-slate-700">
                  <span>理由</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                    任意
                  </span>
                </label>
                <input
                  type="text"
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  placeholder="例: 一時帰国"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setLeaveTargetEmp(null);
                    setLeaveError('');
                  }}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
                >
                  閉じる
                </button>
                <button
                  type="submit"
                  className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-2.5 text-sm font-bold text-amber-800 shadow-2xs hover:border-amber-300 hover:bg-amber-100/80 transition-colors"
                >
                  ＋ 期間を追加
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
              スタッフCSV取込
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              形式：社員番号（5桁数字・5桁未満は先頭0自動補完）,氏名,区分,マネージャー,ステータス,備考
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
                  className="mb-3 block w-full text-sm text-slate-600 file:mr-3 file:rounded-xl file:border-0 file:bg-indigo-50 file:px-4 file:py-2 file:text-sm file:font-bold file:text-indigo-700 hover:file:bg-indigo-100"
                />
                <textarea
                  rows={6}
                  value={csvText}
                  onChange={(e) => {
                    setCsvText(e.target.value);
                    if (csvError) setCsvError('');
                  }}
                  placeholder={`社員番号,氏名,区分,マネージャー,ステータス,備考\n01020,グエン ヴァン A,特定技能,${managerUsers[0]?.name || ''},在籍中,大阪エリア\n21,チャン ティ B,技能実習生,,在籍中,※00021へ自動補完`}
                  className="w-full rounded-xl border border-slate-300 p-3 font-mono text-sm text-slate-900"
                />
              </div>

              {csvImportedAccounts.length > 0 && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm">
                  <p className="font-bold text-emerald-900">
                    新規発行アカウント（{csvImportedAccounts.length}名）：
                  </p>
                  <div className="mt-2 max-h-36 overflow-y-auto space-y-1 font-mono text-xs">
                    {csvImportedAccounts.map((acc) => (
                      <div
                        key={acc.employeeCode}
                        className="flex items-center justify-between gap-2 border-b border-emerald-200/60 pb-1 text-emerald-800"
                      >
                        <span>
                          {acc.fullName} (ID: {acc.employeeCode})
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-bold">
                            PW: {acc.initialPassword}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(
                                formatInitialCredentialsForCopy({
                                  loginId: acc.employeeCode,
                                  loginName: acc.loginName ?? acc.employeeCode,
                                  initialPassword: acc.initialPassword,
                                })
                              );
                              setCopiedCode(acc.employeeCode);
                              setTimeout(() => setCopiedCode(null), 2000);
                            }}
                            className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-50"
                          >
                            {copiedCode === acc.employeeCode ? (
                              <Check className="h-3 w-3 text-emerald-600" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>コピー</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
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
