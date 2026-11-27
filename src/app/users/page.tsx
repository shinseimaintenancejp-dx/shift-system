'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ShieldCheck,
  UserPlus,
  RotateCcw,
  Copy,
  Check,
  Search,
  Lock,
  Unlock,
  Trash2,
  ArrowUpRight,
} from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { MobileAdminNotice } from '@/components/mobile/MobileAdminNotice';
import { ToastSnackbar } from '@/components/ToastSnackbar';
import { SessionUser, UserRole } from '@/lib/auth';

interface UserRecord {
  id: string;
  loginId: string;
  name: string;
  role: UserRole;
  canEditSchedule: boolean;
  mustChangePassword: boolean;
  initialPassword: string | null;
  isActive: boolean;
  employeeId: string | null;
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    category: string;
    managerName: string;
    status: string;
  } | null;
}

const ROLE_META: Record<
  UserRole,
  {
    label: string;
    shortDesc: string;
    badgeClass: string;
  }
> = {
  SUPER_ADMIN: {
    label: '最高管理者',
    shortDesc: '全機能の編集・設定・全アカウント管理',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
  },
  SCHEDULER: {
    label: 'シフト管理者',
    shortDesc: 'シフト作成・削除・公開・編集／担当・リーダー・スタッフ管理',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  TANTOU: {
    label: '現場担当・事務',
    shortDesc: 'シフト閲覧・公開後のシフト更新（調整）常時可',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  LEADER: {
    label: 'マネージャー',
    shortDesc: '既定は閲覧のみ・許可時にシフト更新（調整）可',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  VIEWER: {
    label: 'スタッフ（一般）',
    shortDesc: 'シフト閲覧のみ（編集不可）',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

export default function UsersPage() {
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Create Account Modal (主に 現場担当・事務 / リーダー / シフト管理者 などの作成)
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [nextLoginId, setNextLoginId] = useState('S00001');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('TANTOU');
  const [newLeaderCanEdit, setNewLeaderCanEdit] = useState(false);
  const [creatingUser, setCreatingUser] = useState(false);
  const [formError, setFormError] = useState('');

  // Delete confirmation dialog
  const [deleteTarget, setDeleteTarget] = useState<UserRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const toastTimerRef = useRef<number | null>(null);
  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 10000);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [meRes, uRes] = await Promise.all([
        fetch('/api/auth/me'),
        fetch('/api/users'),
      ]);
      const meData = await meRes.json();
      if (!meRes.ok || !meData.user) {
        window.location.replace('/login');
        return;
      }
      setCurrentUser(meData.user);

      if (uRes.ok) {
        const uData = await uRes.json();
        setUsers(uData.users || []);
        if (typeof uData.nextLoginId === 'string' && uData.nextLoginId) {
          setNextLoginId(uData.nextLoginId);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const isSuperAdmin = currentUser?.role === 'SUPER_ADMIN';

  // Actor 5 (SUPER_ADMIN) can manage all roles; Actor 4 (SCHEDULER) can only manage Actors 1, 2, 3
  const canManageRow = (targetRole: UserRole): boolean => {
    if (!currentUser) return false;
    if (currentUser.role === 'SUPER_ADMIN') return true;
    if (currentUser.role === 'SCHEDULER') {
      return (
        targetRole === 'VIEWER' ||
        targetRole === 'LEADER' ||
        targetRole === 'TANTOU'
      );
    }
    return false;
  };

  const assignableRoles: UserRole[] = isSuperAdmin
    ? ['SUPER_ADMIN', 'SCHEDULER', 'TANTOU', 'LEADER', 'VIEWER']
    : ['TANTOU', 'LEADER', 'VIEWER'];

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setCreatingUser(true);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName,
          role: newRole,
          canEditSchedule: newRole === 'LEADER' ? newLeaderCanEdit : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || 'アカウント作成に失敗しました。');
        return;
      }

      setShowCreateModal(false);
      setNewName('');
      setNewRole('TANTOU');
      setNewLeaderCanEdit(false);
      if (typeof data.nextLoginId === 'string' && data.nextLoginId) {
        setNextLoginId(data.nextLoginId);
      }
      showToast(
        `「${data.user.name}（ID: ${data.user.loginId} / ${ROLE_META[data.user.role as UserRole]?.label || data.user.role}）」を作成しました。初期PW: ${data.user.initialPassword}`
      );
      loadData();
    } finally {
      setCreatingUser(false);
    }
  };

  const handleToggleLeaderCanEdit = async (u: UserRecord) => {
    const nextVal = !u.canEditSchedule;
    const res = await fetch('/api/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: u.id,
        role: 'LEADER',
        canEditSchedule: nextVal,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      showToast(
        `${u.name}（マネージャー）のシフト編集権限を「${nextVal ? '編集可（シフト調整可）' : '閲覧のみ（既定）'}」に変更しました。`
      );
      loadData();
    } else {
      alert(data.error || '権限の更新に失敗しました。');
    }
  };

  const handleChangeRole = async (
    u: UserRecord,
    role: UserRole,
    canEditOverride?: boolean
  ) => {
    const res = await fetch('/api/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: u.id,
        role,
        ...(typeof canEditOverride === 'boolean'
          ? { canEditSchedule: canEditOverride }
          : {}),
      }),
    });
    const data = await res.json();
    if (res.ok) {
      showToast(
        `${u.name} のロールを「${ROLE_META[role]?.label || role}」に更新しました。`
      );
      loadData();
    } else {
      alert(data.error || 'ロールの更新に失敗しました。');
    }
  };

  const handleResetPassword = async (u: UserRecord) => {
    const res = await fetch('/api/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: u.id,
        resetPassword: true,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      showToast(
        `${u.name} のパスワードを再発行しました。初期PW: ${data.user.initialPassword}`
      );
      loadData();
    } else {
      alert(data.error || 'パスワード再発行に失敗しました。');
    }
  };

  const handleToggleActive = async (u: UserRecord) => {
    const res = await fetch('/api/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: u.id,
        isActive: !u.isActive,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      showToast(
        `${u.name} を「${!u.isActive ? '有効' : '停止'}」に変更しました。`
      );
      loadData();
    } else {
      alert(data.error || '状態の変更に失敗しました。');
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/users?id=${encodeURIComponent(deleteTarget.id)}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'アカウントの削除に失敗しました。');
        return;
      }
      showToast(`アカウント「${deleteTarget.name}」を削除しました。`);
      setDeleteTarget(null);
      loadData();
    } finally {
      setDeleting(false);
    }
  };

  const copyCredentials = (u: UserRecord) => {
    const text = `ログインID: ${u.loginId} / 初期パスワード: ${u.initialPassword || '（変更済）'}`;
    navigator.clipboard.writeText(text);
    setCopiedId(u.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const filteredUsers = users.filter((u) => {
    if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        u.loginId.toLowerCase().includes(q) ||
        u.name.toLowerCase().includes(q) ||
        (u.employee?.managerName || '').toLowerCase().includes(q)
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

      <main className="mx-auto max-w-[1680px] px-5 py-6">
        <MobileAdminNotice />
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2.5 text-xl font-bold text-slate-700">
              <ShieldCheck className="h-6 w-6 text-indigo-400" />
              <span>アカウント・権限管理（5段階ロール）</span>
            </h1>
            <p className="mt-1 text-xs font-medium text-slate-500">
              {isSuperAdmin
                ? '最高管理者として、すべてのロール（最高管理者・シフト管理者・現場担当/事務・マネージャー・スタッフ）の作成および権限変更が可能です。'
                : 'シフト管理者として、「現場担当・事務」「マネージャー」「スタッフ（一般）」のアカウント作成および権限設定が可能です。'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setFormError('');
              setNewRole('TANTOU');
              setNewLeaderCanEdit(false);
              setShowCreateModal(true);
            }}
            className="flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/90 px-4 py-2.5 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 transition-colors"
          >
            <UserPlus className="h-4 w-4" />
            <span>＋ アカウント新規作成</span>
          </button>
        </div>

        {/* 5-Actor Role Reference Banner */}
        <div className="mb-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          {(
            [
              'VIEWER',
              'LEADER',
              'TANTOU',
              'SCHEDULER',
              'SUPER_ADMIN',
            ] as UserRole[]
          ).map((r, idx) => {
            const meta = ROLE_META[r];
            const count = users.filter((u) => u.role === r).length;
            return (
              <div
                key={r}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-2xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-xs font-extrabold ${meta.badgeClass}`}
                  >
                    {idx + 1}. {meta.label}
                  </span>
                  <span className="text-xs font-extrabold text-slate-600 tabular-nums">
                    {count}名
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] font-medium leading-snug text-slate-500">
                  {meta.shortDesc}
                </p>
              </div>
            );
          })}
        </div>

        {/* Filters */}
        <search
          aria-label="アカウント検索・ロール絞り込み"
          className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
        >
          <div className="relative min-w-[240px] flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="users-search-input"
              name="q"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ログインID・氏名・マネージャーで検索..."
              aria-label="ログインID・氏名・マネージャーで検索"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-10 pr-3 text-sm text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm">
            {[
              { key: 'ALL', label: 'すべて' },
              { key: 'SUPER_ADMIN', label: '最高管理者' },
              { key: 'SCHEDULER', label: 'シフト管理者' },
              { key: 'TANTOU', label: '現場担当・事務' },
              { key: 'LEADER', label: 'マネージャー' },
              { key: 'VIEWER', label: 'スタッフ（一般）' },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setRoleFilter(tab.key)}
                className={`rounded-xl border px-3 py-2 font-bold transition-colors whitespace-nowrap ${
                  roleFilter === tab.key
                    ? 'border-indigo-200/90 bg-indigo-50 text-indigo-700 shadow-2xs'
                    : 'border-slate-200/80 bg-[#F8FAFC] text-slate-600 hover:bg-slate-100/80 hover:text-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </search>

        {/* Table */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                  <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                    ログインID
                  </th>
                  <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                    氏名
                  </th>
                  <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                    アカウント種別 / 所属
                  </th>
                  <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                    権限ロール
                  </th>
                  <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                    シフト編集・操作権限
                  </th>
                  <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                    初期パスワード
                  </th>
                  <th className="px-4 py-3.5 font-extrabold whitespace-nowrap">
                    状態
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
                      colSpan={8}
                      className="px-4 py-10 text-center text-slate-400"
                    >
                      読み込み中...
                    </td>
                  </tr>
                ) : filteredUsers.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-10 text-center text-slate-400"
                    >
                      該当するアカウントがありません。
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const editableByMe = canManageRow(u.role);
                    const roleMeta = ROLE_META[u.role] || ROLE_META.VIEWER;

                    return (
                      <tr
                        key={u.id}
                        className="hover:bg-slate-50 transition-colors"
                      >
                        <td className="px-4 py-3.5 font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                          {u.loginId}
                        </td>
                        <td className="px-4 py-3.5 text-base font-extrabold text-slate-900 whitespace-nowrap">
                          {u.name}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          {u.employee ? (
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded-lg px-2.5 py-0.5 text-xs font-bold ${
                                  u.employee.category === 'TOKUTEI'
                                    ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                    : 'bg-teal-50 text-teal-700 border border-teal-200'
                                }`}
                              >
                                {u.employee.category === 'TOKUTEI'
                                  ? '特定技能'
                                  : '技能実習生'}
                              </span>
                              {u.employee.managerName && (
                                <span className="text-xs font-medium text-slate-500">
                                  マネージャー: {u.employee.managerName}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span
                              className={`rounded-lg border px-2.5 py-0.5 text-xs font-bold ${roleMeta.badgeClass}`}
                            >
                              {u.role === 'TANTOU'
                                ? '現場担当・事務アカウント'
                                : u.role === 'LEADER'
                                  ? 'マネージャーアカウント'
                                  : '管理・運用アカウント'}
                            </span>
                          )}
                        </td>

                        {/* Role Selector */}
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          {editableByMe ? (
                            <select
                              value={u.role}
                              onChange={(e) =>
                                handleChangeRole(
                                  u,
                                  e.target.value as UserRole
                                )
                              }
                              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-slate-800 focus:border-indigo-500 focus:outline-none"
                            >
                              {assignableRoles.map((r) => (
                                <option key={r} value={r}>
                                  {ROLE_META[r].label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span
                              className={`inline-flex items-center rounded-xl border px-3 py-1 text-xs font-extrabold ${roleMeta.badgeClass}`}
                              title="上位または同位権限のため変更できません"
                            >
                              {roleMeta.label}
                            </span>
                          )}
                        </td>

                        {/* Schedule Edit Permission Column */}
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          {u.role === 'SUPER_ADMIN' ||
                          u.role === 'SCHEDULER' ? (
                            <span className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800">
                              <Unlock className="h-3.5 w-3.5" />
                              <span>全権限（作成・削除・公開・編集）</span>
                            </span>
                          ) : u.role === 'TANTOU' ? (
                            <span className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-bold text-sky-800">
                              <Unlock className="h-3.5 w-3.5" />
                              <span>常時編集可（シフト更新）</span>
                            </span>
                          ) : u.role === 'LEADER' ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={!editableByMe}
                                onClick={() => handleToggleLeaderCanEdit(u)}
                                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors disabled:opacity-60 ${
                                  u.canEditSchedule
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/80 shadow-2xs'
                                    : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100/80'
                                }`}
                              >
                                {u.canEditSchedule ? (
                                  <>
                                    <Unlock className="h-3.5 w-3.5" />
                                    <span>編集可（調整ON）</span>
                                  </>
                                ) : (
                                  <>
                                    <Lock className="h-3.5 w-3.5" />
                                    <span>閲覧のみ（既定・クリックで許可）</span>
                                  </>
                                )}
                              </button>
                            </div>
                          ) : (
                            /* Actor 1: VIEWER (strictly view-only unless promoted to LEADER) */
                            <div className="flex items-center gap-2">
                              <span className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">
                                <Lock className="h-3.5 w-3.5" />
                                <span>閲覧のみ（編集不可）</span>
                              </span>
                              {editableByMe && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleChangeRole(u, 'LEADER', true)
                                  }
                                  className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-800 hover:bg-teal-100 transition-colors"
                                  title="マネージャーへ昇格し、シフト調整権限を付与します"
                                >
                                  <ArrowUpRight className="h-3.5 w-3.5" />
                                  <span>マネージャーへ昇格</span>
                                </button>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Initial Password */}
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          {u.mustChangePassword && u.initialPassword ? (
                            <div className="flex items-center gap-2">
                              <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-mono text-sm font-bold text-amber-900 tabular-nums">
                                {u.initialPassword}
                              </span>
                              <button
                                type="button"
                                onClick={() => copyCredentials(u)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-50"
                              >
                                {copiedId === u.id ? (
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

                        {/* Active Status */}
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={!editableByMe || u.id === currentUser.id}
                            onClick={() => handleToggleActive(u)}
                            className={`rounded-lg px-2.5 py-1 text-xs font-bold disabled:opacity-60 ${
                              u.isActive
                                ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border border-rose-200 bg-rose-50 text-rose-700'
                            }`}
                          >
                            {u.isActive ? '有効' : '停止'}
                          </button>
                        </td>

                        {/* Actions */}
                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          {editableByMe ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleResetPassword(u)}
                                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                              >
                                <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
                                <span>PW再発行</span>
                              </button>
                              {!u.employee && u.id !== currentUser.id && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(u)}
                                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50"
                                  title="アカウント削除"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs font-medium text-slate-400">
                              上位権限
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>

      {/* Create User Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/12 p-4 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-user-modal-title"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <h2
              id="create-user-modal-title"
              className="text-lg font-extrabold text-slate-900"
            >
              アカウント新規作成
            </h2>
            <p className="mt-1 text-xs font-medium text-slate-500">
              現場担当・事務、マネージャー、または管理者アカウントを発行します。
            </p>

            {formError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700"
              >
                {formError}
              </div>
            )}

            <form
              onSubmit={handleCreateUser}
              aria-labelledby="create-user-modal-title"
              className="mt-5 space-y-4"
            >
              <div>
                <label
                  htmlFor="create-user-login-id"
                  className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700"
                >
                  <span>ログインID</span>
                  <span className="rounded border border-indigo-200/80 bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                    自動採番
                  </span>
                </label>
                <input
                  id="create-user-login-id"
                  name="loginId"
                  type="text"
                  readOnly
                  value={nextLoginId}
                  aria-describedby="create-user-login-id-help"
                  className="w-full cursor-default rounded-xl border border-slate-200 bg-[#F8FAFC] px-3.5 py-2.5 font-mono text-sm font-extrabold text-indigo-700 tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
                />
                <p
                  id="create-user-login-id-help"
                  className="mt-1 text-xs font-medium text-slate-500 tabular-nums"
                >
                  ※「S＋5桁連番」（例：S00001、S00002…）で自動発行されます。
                </p>
              </div>

              <div>
                <label
                  htmlFor="create-user-name"
                  className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700"
                >
                  <span>氏名・表示名</span>
                  <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                    必須
                  </span>
                </label>
                <input
                  id="create-user-name"
                  name="name"
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    if (formError) setFormError('');
                  }}
                  placeholder="例: 佐藤（現場担当） / 事務課・田中"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30"
                />
              </div>

              <div>
                <label
                  htmlFor="create-user-role"
                  className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700"
                >
                  <span>権限ロール</span>
                  <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                    必須
                  </span>
                </label>
                <select
                  id="create-user-role"
                  name="role"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:border-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30"
                >
                  {assignableRoles.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_META[r].label} — {ROLE_META[r].shortDesc}
                    </option>
                  ))}
                </select>
              </div>

              {newRole === 'LEADER' && (
                <div className="flex items-start gap-2.5 rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-sm font-bold text-teal-950">
                  <input
                    id="create-user-leader-edit"
                    name="canEditSchedule"
                    type="checkbox"
                    checked={newLeaderCanEdit}
                    onChange={(e) => setNewLeaderCanEdit(e.target.checked)}
                    aria-describedby="create-user-leader-edit-help"
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-indigo-600 focus-visible:ring-2 focus-visible:ring-indigo-500/50"
                  />
                  <div>
                    <label
                      htmlFor="create-user-leader-edit"
                      className="cursor-pointer"
                    >
                      シフト表の編集（調整）権限を今すぐ付与する
                    </label>
                    <p
                      id="create-user-leader-edit-help"
                      className="mt-0.5 text-xs font-medium text-teal-800"
                    >
                      未チェックの場合は「閲覧のみ（既定）」で作成され、後からいつでもON/OFFを切り替えられます。
                    </p>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-3">
                <button
                  type="button"
                  disabled={creatingUser}
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={creatingUser}
                  className="rounded-xl border border-indigo-200 bg-indigo-50 px-5 py-2.5 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 disabled:opacity-50 transition-colors"
                >
                  {creatingUser ? '作成中...' : '作成する'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Delete Account Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="アカウントの削除確認"
        tone="danger"
        icon={<Trash2 className="h-5 w-5" />}
        footer={
          <>
            <button
              type="button"
              autoFocus
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={handleConfirmDeleteUser}
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-bold text-rose-700 shadow-2xs hover:border-rose-300 hover:bg-rose-100/80 transition-colors"
            >
              削除する
            </button>
          </>
        }
      >
        {deleteTarget && (
          <p className="text-sm font-medium text-slate-700">
            アカウント「
            <strong className="font-extrabold text-slate-900">
              {deleteTarget.name}（ID: {deleteTarget.loginId}）
            </strong>
            」を完全に削除しますか？この操作は取り消せません。
          </p>
        )}
      </ConfirmDialog>

      <ToastSnackbar message={toastMsg} onClose={() => setToastMsg(null)} />
    </div>
  );
}
