'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ShieldCheck,
  UserPlus,
  RotateCcw,
  Copy,
  Check,
  Search,
  Trash2,
  SlidersHorizontal,
  Sparkles,
  UserCheck,
  Pencil,
  X,
} from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { MobileAdminNotice } from '@/components/mobile/MobileAdminNotice';
import { OfficeModalDialog } from '@/components/office/OfficeModalDialog';
import { ToastSnackbar, type ToastTone } from '@/components/ToastSnackbar';
import {
  formatInitialCredentialsForCopy,
  LOGIN_NAME_RULE_HINT,
  MAX_LOGIN_NAME_LENGTH,
  normalizeLoginName,
} from '@/lib/employee-code';
import type { SessionUser } from '@/lib/jwt';
import {
  canManageUsers,
  getEffectivePortalLevel,
  getEffectiveShiftLevel,
  isSuperAdmin as checkIsSuperAdmin,
  resolveDefaultLandingPath,
  validatePermissionAssignment,
} from '@/lib/permissions/engine';
import {
  PermissionPresetKey,
  PORTAL_LEVEL_META,
  PORTAL_LEVEL_RANK,
  PORTAL_LEVELS,
  PortalPermissionLevel,
  SHIFT_LEVEL_META,
  SHIFT_LEVEL_RANK,
  SHIFT_LEVELS,
  ShiftPermissionLevel,
  SYSTEM_ROLE_META,
  SYSTEM_ROLES,
  SystemRole,
  USER_PERMISSION_PRESETS,
  UserModulePermissionsMap,
} from '@/lib/permissions/registry';

interface UserRecord {
  id: string;
  loginId: string;
  loginName: string | null;
  name: string;
  systemRole: SystemRole;
  isShiftManager: boolean;
  permissions: UserModulePermissionsMap;
  presetKey: PermissionPresetKey | null;
  summaryBadge: {
    label: string;
    shortLabel: string;
    badgeClass: string;
  };
  canManage: boolean;
  showInOfficeSchedule: boolean;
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

type ScopeFilterKey =
  | 'ALL'
  | 'OFFICE_ACCOUNTS'
  | 'PORTAL_ONLY'
  | 'SHIFT_EDITORS'
  | 'SHIFT_MANAGERS'
  | 'EMPLOYEES'
  | PermissionPresetKey;

export default function UsersPage() {
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilterKey>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<ToastTone>('success');

  // Create Account Modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [nextLoginId, setNextLoginId] = useState('S00001');
  const [newName, setNewName] = useState('');
  const [newLoginName, setNewLoginName] = useState('');
  const [editingLoginNameUserId, setEditingLoginNameUserId] = useState<
    string | null
  >(null);
  const [editingLoginNameVal, setEditingLoginNameVal] = useState('');
  const [editingLoginNameError, setEditingLoginNameError] = useState('');
  const [savingLoginName, setSavingLoginName] = useState(false);
  const [selectedPresetKey, setSelectedPresetKey] = useState<
    PermissionPresetKey | 'CUSTOM'
  >('OFFICE_ONLY');
  const [newSystemRole, setNewSystemRole] = useState<SystemRole>('USER');
  const [newPortalLevel, setNewPortalLevel] =
    useState<PortalPermissionLevel>('ALL');
  const [newShiftLevel, setNewShiftLevel] =
    useState<ShiftPermissionLevel>('NONE');
  const [newIsShiftManager, setNewIsShiftManager] = useState(false);
  const [newShowInPortalRow, setNewShowInPortalRow] = useState(true);
  const [showAdvancedCreate, setShowAdvancedCreate] = useState(false);
  const [creatingUser, setCreatingUser] = useState(false);
  const [formError, setFormError] = useState('');

  // Delete confirmation dialog
  const [deleteTarget, setDeleteTarget] = useState<UserRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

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
      const [meRes, uRes] = await Promise.all([
        fetch('/api/auth/me'),
        fetch('/api/users'),
      ]);
      const meData = await meRes.json();
      if (!meRes.ok || !meData.user) {
        window.location.replace('/login');
        return;
      }
      if (!canManageUsers(meData.user)) {
        window.location.replace(resolveDefaultLandingPath(meData.user));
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

  const isSuper = checkIsSuperAdmin(currentUser);
  const actorMaxShiftRank = SHIFT_LEVEL_RANK[getEffectiveShiftLevel(currentUser)];
  const actorMaxPortalRank =
    PORTAL_LEVEL_RANK[getEffectivePortalLevel(currentUser)];
  const actorCanSetShiftManager =
    isSuper ||
    actorMaxShiftRank >= SHIFT_LEVEL_RANK.EDIT ||
    Boolean(currentUser?.isShiftManager);

  const assignableSystemRoles = useMemo<SystemRole[]>(
    () => (isSuper ? SYSTEM_ROLES : ['USER']),
    [isSuper]
  );

  const assignableShiftLevels = useMemo<ShiftPermissionLevel[]>(
    () =>
      isSuper
        ? SHIFT_LEVELS
        : SHIFT_LEVELS.filter((lv) => SHIFT_LEVEL_RANK[lv] <= actorMaxShiftRank),
    [isSuper, actorMaxShiftRank]
  );

  const assignablePortalLevels = useMemo<PortalPermissionLevel[]>(
    () =>
      isSuper
        ? PORTAL_LEVELS
        : PORTAL_LEVELS.filter(
            (lv) => PORTAL_LEVEL_RANK[lv] <= actorMaxPortalRank
          ),
    [isSuper, actorMaxPortalRank]
  );

  const allowedPresets = useMemo(
    () =>
      USER_PERMISSION_PRESETS.filter(
        (preset) =>
          validatePermissionAssignment(currentUser, {
            systemRole: preset.systemRole,
            shift: preset.shift,
            portal: preset.portal,
            isShiftManager: preset.isShiftManager,
          }) === null
      ),
    [currentUser]
  );

  const applyPresetToForm = (key: PermissionPresetKey) => {
    const found = USER_PERMISSION_PRESETS.find((p) => p.key === key);
    if (!found) return;
    setSelectedPresetKey(found.key);
    setNewSystemRole(found.systemRole);
    setNewPortalLevel(found.portal);
    setNewShiftLevel(found.shift);
    setNewIsShiftManager(found.isShiftManager);
    setNewShowInPortalRow(found.showInOfficeSchedule);
  };

  const openCreateModal = () => {
    setFormError('');
    setNewName('');
    setNewLoginName('');
    setShowAdvancedCreate(false);
    const defaultPreset = allowedPresets[0] || USER_PERMISSION_PRESETS[0];
    if (allowedPresets.length > 0) {
      applyPresetToForm(defaultPreset.key);
    } else {
      setSelectedPresetKey('CUSTOM');
      setNewSystemRole('USER');
      setNewPortalLevel(
        assignablePortalLevels[assignablePortalLevels.length - 1] || 'NONE'
      );
      setNewShiftLevel(assignableShiftLevels[0] || 'NONE');
      setNewIsShiftManager(false);
      setNewShowInPortalRow(true);
    }
    setShowCreateModal(true);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!newName.trim()) {
      setFormError('氏名・表示名を入力してください。');
      return;
    }
    const parsedLoginName = normalizeLoginName(newLoginName);
    if (parsedLoginName.error) {
      setFormError(parsedLoginName.error);
      return;
    }
    setCreatingUser(true);
    try {
      const effectivePortal =
        newSystemRole === 'SUPER_ADMIN' ? 'MANAGE' : newPortalLevel;
      const effectiveShift =
        newSystemRole === 'SUPER_ADMIN' ? 'MANAGE' : newShiftLevel;

      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName,
          loginName: parsedLoginName.loginName || undefined,
          systemRole: newSystemRole,
          portalLevel: effectivePortal,
          shiftLevel: effectiveShift,
          isShiftManager: newIsShiftManager,
          showInOfficeSchedule: newShowInPortalRow,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || 'アカウント作成に失敗しました。');
        return;
      }

      setShowCreateModal(false);
      setNewName('');
      setNewLoginName('');
      if (typeof data.nextLoginId === 'string' && data.nextLoginId) {
        setNextLoginId(data.nextLoginId);
      }
      showToast(
        `「${data.user.name}（ID: ${data.user.loginId} ／ ${data.user.summaryBadge?.label || ''}）」を作成しました。初期PW: ${data.user.initialPassword}`
      );
      loadData();
    } finally {
      setCreatingUser(false);
    }
  };

  const patchUser = async (
    u: UserRecord,
    payload: Record<string, unknown>,
    successMsg: string
  ) => {
    const res = await fetch('/api/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: u.id, ...payload }),
    });
    const data = await res.json();
    if (res.ok) {
      showToast(successMsg);
      loadData();
    } else {
      showToast(data.error || 'アカウント権限の更新に失敗しました。', 'error');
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
      showToast(data.error || 'パスワード再発行に失敗しました。', 'error');
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteTarget) return;
    setDeleteError('');
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/users?id=${encodeURIComponent(deleteTarget.id)}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) {
        setDeleteError(data.error || 'アカウントの削除に失敗しました。');
        return;
      }
      showToast(`アカウント「${deleteTarget.name}」を削除しました。`);
      setDeleteTarget(null);
      setDeleteError('');
      loadData();
    } finally {
      setDeleting(false);
    }
  };

  const handleSaveInlineLoginName = async (u: UserRecord) => {
    setEditingLoginNameError('');
    const trimmed = editingLoginNameVal.trim();
    const parsed = normalizeLoginName(trimmed, {
      allowNumericLoginId: u.employeeId ? u.loginId : null,
    });
    if (parsed.error) {
      setEditingLoginNameError(parsed.error);
      showToast(parsed.error, 'error');
      return;
    }
    setSavingLoginName(true);
    try {
      const res = await fetch('/api/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: u.id,
          loginName: trimmed,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const errMsg = data.error || 'ログイン名の更新に失敗しました。';
        setEditingLoginNameError(errMsg);
        showToast(errMsg, 'error');
        return;
      }
      const savedName: string | null = data.user?.loginName ?? null;
      setEditingLoginNameUserId(null);
      setEditingLoginNameError('');
      showToast(
        u.employeeId && !trimmed
          ? `${u.name} のログイン名を初期値（${u.loginId}）に戻しました。`
          : savedName
            ? `${u.name} のログイン名を「${savedName}」に設定しました。`
            : `${u.name} のログイン名を解除しました。`
      );
      loadData();
    } finally {
      setSavingLoginName(false);
    }
  };

  const copyCredentials = (u: UserRecord) => {
    const text = formatInitialCredentialsForCopy({
      loginId: u.loginId,
      loginName: u.loginName,
      initialPassword: u.initialPassword,
    });
    navigator.clipboard.writeText(text);
    setCopiedId(u.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (scopeFilter === 'OFFICE_ACCOUNTS') {
        if (u.employeeId) return false;
      } else if (scopeFilter === 'PORTAL_ONLY') {
        if (u.permissions.shift !== 'NONE' || u.permissions.portal === 'NONE') {
          return false;
        }
      } else if (scopeFilter === 'SHIFT_EDITORS') {
        if (
          u.permissions.shift !== 'EDIT' &&
          u.permissions.shift !== 'MANAGE'
        ) {
          return false;
        }
      } else if (scopeFilter === 'SHIFT_MANAGERS') {
        if (!u.isShiftManager) return false;
      } else if (scopeFilter === 'EMPLOYEES') {
        if (!u.employeeId) return false;
      } else if (scopeFilter !== 'ALL') {
        if (u.presetKey !== scopeFilter) return false;
      }

      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          u.loginId.toLowerCase().includes(q) ||
          (u.loginName || '').toLowerCase().includes(q) ||
          u.name.toLowerCase().includes(q) ||
          u.summaryBadge.label.toLowerCase().includes(q) ||
          (u.employee?.managerName || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [users, scopeFilter, search]);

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

      <main className="mx-auto max-w-[1840px] px-5 py-6">
        <MobileAdminNotice />

        {/* Page Header */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2.5 text-xl font-bold text-slate-700">
              <ShieldCheck className="h-6 w-6 text-indigo-500" aria-hidden="true" />
              <span>アカウント・モジュール別権限管理</span>
            </h1>
            <p className="mt-1 text-xs font-medium text-slate-500">
              {isSuper
                ? '最高管理者として、「社内ポータル」「シフト管理」「アカウント管理」の各権限を機能モジュール単位で独立設定できます。'
                : '部門管理者として、ご自身が保有する権限の範囲内で一般ユーザーアカウントの発行・モジュール権限設定が可能です。'}
            </p>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/90 px-4 py-2.5 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 transition-colors whitespace-nowrap"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            <span>＋ アカウント新規作成</span>
          </button>
        </div>

        {/* 6 Standard Business Presets Summary Cards (Click to filter) */}
        <div className="mb-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          {USER_PERMISSION_PRESETS.map((preset) => {
            const count = users.filter((u) => u.presetKey === preset.key).length;
            const active = scopeFilter === preset.key;
            return (
              <button
                key={preset.key}
                type="button"
                onClick={() =>
                  setScopeFilter((prev) =>
                    prev === preset.key ? 'ALL' : preset.key
                  )
                }
                className={`rounded-2xl border p-3 text-left transition-all ${
                  active
                    ? 'border-indigo-300 bg-[#F4F7FF] shadow-xs ring-1 ring-indigo-200'
                    : 'border-slate-200/80 bg-white hover:border-slate-300 hover:bg-[#FAFBFD]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-xs font-bold whitespace-nowrap ${preset.badgeClass}`}
                  >
                    {preset.shortLabel}
                  </span>
                  <span className="text-xs font-bold text-slate-600 tabular-nums">
                    {count}名
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1 text-[11px] font-semibold">
                  <span className="rounded border border-slate-200 bg-[#F9FBFE] px-1.5 py-0.5 text-slate-600">
                    ポータル: {PORTAL_LEVEL_META[preset.portal].shortLabel}
                  </span>
                  <span className="rounded border border-slate-200 bg-[#F9FBFE] px-1.5 py-0.5 text-slate-600">
                    シフト: {SHIFT_LEVEL_META[preset.shift].shortLabel}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Search & Quick Scope Tabs */}
        <search
          aria-label="アカウント検索・区分絞り込み"
          className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.02)]"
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
              placeholder="ログインID・ログイン名・氏名・役割・マネージャーで検索..."
              aria-label="ログインID・ログイン名・氏名・役割・マネージャーで検索"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className="w-full rounded-xl border border-slate-200 bg-[#F9FBFE] py-2 pl-10 pr-3 text-sm text-slate-700 focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm">
            {(
              [
                { key: 'ALL', label: `すべて（${users.length}）` },
                {
                  key: 'OFFICE_ACCOUNTS',
                  label: '社内・管理アカウント',
                },
                {
                  key: 'PORTAL_ONLY',
                  label: 'ポータル専用（シフト非表示）',
                },
                {
                  key: 'SHIFT_EDITORS',
                  label: 'シフト調整・管理可',
                },
                {
                  key: 'SHIFT_MANAGERS',
                  label: '現場マネージャー',
                },
                {
                  key: 'EMPLOYEES',
                  label: '実習生・特定技能',
                },
              ] as Array<{ key: ScopeFilterKey; label: string }>
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setScopeFilter(tab.key)}
                className={`rounded-xl border px-3 py-2 font-bold transition-colors whitespace-nowrap tabular-nums ${
                  scopeFilter === tab.key
                    ? 'border-indigo-200/90 bg-indigo-50 text-indigo-700 shadow-2xs'
                    : 'border-slate-200/80 bg-[#F8FAFC] text-slate-600 hover:bg-slate-100/80 hover:text-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </search>

        {/* Modular RBAC Data Table */}
        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.02)]">
          <div
            role="region"
            aria-label="アカウント・モジュール別権限一覧"
            tabIndex={0}
            className="overflow-x-auto focus:outline-none"
          >
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200/80 bg-[#F9FBFE] text-slate-600">
                  <th className="px-4 py-3.5 font-bold whitespace-nowrap">
                    ログインID / ログイン名
                  </th>
                  <th className="px-4 py-3.5 font-bold whitespace-nowrap">
                    氏名・区分
                  </th>
                  <th className="px-4 py-3.5 font-bold whitespace-nowrap">
                    社内ポータル権限
                  </th>
                  <th className="px-4 py-3.5 font-bold whitespace-nowrap">
                    シフト管理権限
                  </th>
                  <th className="px-4 py-3.5 font-bold whitespace-nowrap">
                    現場マネージャー
                  </th>
                  <th className="px-4 py-3.5 font-bold whitespace-nowrap">
                    アカウント管理
                  </th>
                  <th className="px-4 py-3.5 font-bold whitespace-nowrap">
                    初期PW
                  </th>
                  <th className="px-4 py-3.5 font-bold whitespace-nowrap">
                    状態
                  </th>
                  <th className="px-4 py-3.5 text-right font-bold whitespace-nowrap">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/65">
                {loading ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 py-10 text-center text-slate-400"
                    >
                      読み込み中...
                    </td>
                  </tr>
                ) : filteredUsers.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 py-10 text-center text-slate-400"
                    >
                      該当するアカウントがありません。
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const editableByMe = u.canManage;
                    const isRowSuper = u.systemRole === 'SUPER_ADMIN';
                    const portalMeta = PORTAL_LEVEL_META[u.permissions.portal];
                    const shiftMeta = SHIFT_LEVEL_META[u.permissions.shift];
                    const sysMeta = SYSTEM_ROLE_META[u.systemRole];

                    return (
                      <tr
                        key={u.id}
                        className="hover:bg-[#F7FAFF] transition-colors"
                      >
                        {/* 1. Login ID & Free-form Login Name */}
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <div className="font-mono font-bold text-slate-700 tabular-nums">
                            {u.loginId}
                          </div>
                          {editingLoginNameUserId === u.id ? (
                            <div className="mt-1 space-y-1">
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  maxLength={MAX_LOGIN_NAME_LENGTH}
                                  autoFocus
                                  disabled={savingLoginName}
                                  aria-invalid={Boolean(editingLoginNameError)}
                                  value={editingLoginNameVal}
                                  onChange={(e) => {
                                    setEditingLoginNameVal(e.target.value);
                                    if (editingLoginNameError) {
                                      setEditingLoginNameError('');
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (
                                      e.key === 'Enter' &&
                                      !e.nativeEvent.isComposing
                                    ) {
                                      e.preventDefault();
                                      handleSaveInlineLoginName(u);
                                    } else if (e.key === 'Escape') {
                                      setEditingLoginNameUserId(null);
                                      setEditingLoginNameError('');
                                    }
                                  }}
                                  title={LOGIN_NAME_RULE_HINT}
                                  placeholder={
                                    u.employeeId
                                      ? '空欄で社員番号に戻す'
                                      : '半角英数字 . _ -'
                                  }
                                  aria-label={`${u.name}のログイン名`}
                                  className={`w-36 rounded-lg border bg-white px-2 py-1 text-xs font-medium text-slate-700 focus:outline-none ${
                                    editingLoginNameError
                                      ? 'border-rose-400 bg-rose-50/30 focus:border-rose-500'
                                      : 'border-indigo-300 focus:border-indigo-500'
                                  }`}
                                />
                                <button
                                  type="button"
                                  disabled={savingLoginName}
                                  onClick={() => handleSaveInlineLoginName(u)}
                                  aria-label="ログイン名を保存"
                                  className="inline-flex h-7 items-center rounded-lg border border-indigo-200 bg-indigo-50 px-2 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
                                >
                                  保存
                                </button>
                                <button
                                  type="button"
                                  disabled={savingLoginName}
                                  onClick={() => {
                                    setEditingLoginNameUserId(null);
                                    setEditingLoginNameError('');
                                  }}
                                  aria-label="キャンセル"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              {editingLoginNameError && (
                                <p
                                  role="alert"
                                  className="max-w-[230px] whitespace-normal text-[11px] font-semibold leading-snug text-rose-600"
                                >
                                  {editingLoginNameError}
                                </p>
                              )}
                            </div>
                          ) : (
                            <div className="mt-1 flex items-center gap-1.5">
                              {u.loginName && u.loginName !== u.loginId ? (
                                <span className="rounded border border-indigo-200/80 bg-indigo-50/70 px-1.5 py-0.5 text-xs font-semibold text-indigo-700">
                                  {u.loginName}
                                </span>
                              ) : u.loginName && u.loginName === u.loginId ? (
                                <span
                                  title="初期値（ログインIDと同一）"
                                  className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs font-medium text-slate-600 tabular-nums"
                                >
                                  {u.loginName}
                                </span>
                              ) : (
                                <span className="text-[11px] font-medium text-slate-400">
                                  ログイン名未設定
                                </span>
                              )}
                              {editableByMe && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingLoginNameUserId(u.id);
                                    setEditingLoginNameVal(u.loginName || '');
                                    setEditingLoginNameError('');
                                  }}
                                  title="ログイン名を設定・変更"
                                  aria-label={`${u.name}のログイン名を設定・変更`}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-200/80 bg-white text-slate-400 hover:border-indigo-200 hover:bg-indigo-50/70 hover:text-indigo-700"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>

                        {/* 2. Name & Affiliation / Summary Badge */}
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <div className="text-[15px] font-bold text-slate-700">
                            {u.name}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            {u.employee ? (
                              <>
                                <span
                                  className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                                    u.employee.category === 'TOKUTEI'
                                      ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                                      : 'border-teal-200 bg-teal-50 text-teal-700'
                                  }`}
                                >
                                  {u.employee.category === 'TOKUTEI'
                                    ? '特定技能'
                                    : '技能実習生'}
                                </span>
                                {u.employee.managerName && (
                                  <span className="text-[11px] font-medium text-slate-500">
                                    担当MG: {u.employee.managerName}
                                  </span>
                                )}
                              </>
                            ) : (
                              <span
                                className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${u.summaryBadge.badgeClass}`}
                              >
                                {u.summaryBadge.label}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* 3. Module: 社内ポータル (FIRST!) */}
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            {isRowSuper ? (
                              <span className="inline-flex items-center rounded-xl border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs font-bold text-violet-800">
                                ポータル管理者（常時）
                              </span>
                            ) : editableByMe ? (
                              <select
                                aria-label={`${u.name}の社内ポータル権限`}
                                value={u.permissions.portal}
                                onChange={(e) => {
                                  const lv = e.target
                                    .value as PortalPermissionLevel;
                                  patchUser(
                                    u,
                                    { portalLevel: lv },
                                    `${u.name} の社内ポータル権限を「${PORTAL_LEVEL_META[lv].label}」に更新しました。`
                                  );
                                }}
                                className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold focus:border-indigo-500 focus:outline-none ${portalMeta.badgeClass}`}
                              >
                                {assignablePortalLevels.map((lv) => (
                                  <option key={lv} value={lv}>
                                    {PORTAL_LEVEL_META[lv].label}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span
                                className={`inline-flex items-center rounded-xl border px-2.5 py-1 text-xs font-bold ${portalMeta.badgeClass}`}
                              >
                                {portalMeta.label}
                              </span>
                            )}

                            {u.permissions.portal !== 'NONE' && editableByMe && (
                              <button
                                type="button"
                                onClick={() =>
                                  patchUser(
                                    u,
                                    {
                                      showInOfficeSchedule:
                                        !u.showInOfficeSchedule,
                                    },
                                    `${u.name} のスケジュール行表示を「${!u.showInOfficeSchedule ? '表示' : '非表示'}」に変更しました。`
                                  )
                                }
                                className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition-colors ${
                                  u.showInOfficeSchedule
                                    ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100/80'
                                    : 'border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200/70'
                                }`}
                                title="社内スケジュール表（週表示）にこのユーザーの行を表示するかどうかを切り替えます"
                              >
                                {u.showInOfficeSchedule ? '行表示ON' : '行非表示'}
                              </button>
                            )}
                          </div>
                        </td>

                        {/* 4. Module: シフト管理 */}
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          {isRowSuper ? (
                            <span className="inline-flex items-center rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700">
                              シフト管理者（常時）
                            </span>
                          ) : editableByMe ? (
                            <select
                              aria-label={`${u.name}のシフト管理権限`}
                              value={u.permissions.shift}
                              onChange={(e) => {
                                const lv = e.target
                                  .value as ShiftPermissionLevel;
                                patchUser(
                                  u,
                                  { shiftLevel: lv },
                                  `${u.name} のシフト管理権限を「${SHIFT_LEVEL_META[lv].label}」に更新しました。`
                                );
                              }}
                              className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold focus:border-indigo-500 focus:outline-none ${shiftMeta.badgeClass}`}
                            >
                              {assignableShiftLevels.map((lv) => (
                                <option key={lv} value={lv}>
                                  {SHIFT_LEVEL_META[lv].label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span
                              className={`inline-flex items-center rounded-xl border px-2.5 py-1 text-xs font-bold ${shiftMeta.badgeClass}`}
                            >
                              {shiftMeta.label}
                            </span>
                          )}
                        </td>

                        {/* 5. Operational Flag: 現場マネージャー対象 */}
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          {editableByMe &&
                          !isRowSuper &&
                          actorCanSetShiftManager ? (
                            <button
                              type="button"
                              onClick={() =>
                                patchUser(
                                  u,
                                  { isShiftManager: !u.isShiftManager },
                                  `${u.name} の現場マネージャー指定を「${!u.isShiftManager ? '対象（ON）' : '対象外（OFF）'}」に変更しました。`
                                )
                              }
                              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-bold transition-colors ${
                                u.isShiftManager
                                  ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100/80'
                                  : 'border-slate-200 bg-[#F9FBFE] text-slate-500 hover:bg-slate-100'
                              }`}
                              title="ONにすると「スタッフ管理」画面のマネージャー選択肢に表示されます"
                            >
                              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {u.isShiftManager ? '対象（ON）' : 'OFF'}
                              </span>
                            </button>
                          ) : (
                            <span
                              className={`inline-flex items-center rounded-xl border px-2.5 py-1 text-xs font-semibold ${
                                u.isShiftManager
                                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                                  : 'border-slate-200/70 bg-[#F9FBFE] text-slate-400'
                              }`}
                            >
                              {u.isShiftManager ? '対象（ON）' : '—'}
                            </span>
                          )}
                        </td>

                        {/* 6. Platform Account Management Role (`systemRole`) */}
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          {isSuper && u.id !== currentUser.id ? (
                            <select
                              aria-label={`${u.name}のアカウント管理権限`}
                              value={u.systemRole}
                              onChange={(e) => {
                                const nextSys = e.target.value as SystemRole;
                                patchUser(
                                  u,
                                  { systemRole: nextSys },
                                  `${u.name} のアカウント管理区分を「${SYSTEM_ROLE_META[nextSys].shortLabel}」に更新しました。`
                                );
                              }}
                              className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold focus:border-indigo-500 focus:outline-none ${sysMeta.badgeClass}`}
                            >
                              {assignableSystemRoles.map((sr) => (
                                <option key={sr} value={sr}>
                                  {SYSTEM_ROLE_META[sr].shortLabel}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span
                              className={`inline-flex items-center rounded-xl border px-2.5 py-1 text-xs font-bold ${sysMeta.badgeClass}`}
                            >
                              {sysMeta.shortLabel}
                            </span>
                          )}
                        </td>

                        {/* 7. Initial Password */}
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          {u.mustChangePassword && u.initialPassword ? (
                            <div className="flex items-center gap-1.5">
                              <span className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-xs font-bold text-amber-900 tabular-nums">
                                {u.initialPassword}
                              </span>
                              <button
                                type="button"
                                onClick={() => copyCredentials(u)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-600 hover:bg-slate-50"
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

                        {/* 8. Active Status */}
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={!editableByMe || u.id === currentUser.id}
                            onClick={() =>
                              patchUser(
                                u,
                                { isActive: !u.isActive },
                                `${u.name} を「${!u.isActive ? '有効' : '停止'}」に変更しました。`
                              )
                            }
                            className={`rounded-lg px-2.5 py-1 text-xs font-bold disabled:opacity-60 ${
                              u.isActive
                                ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border border-rose-200 bg-rose-50 text-rose-700'
                            }`}
                          >
                            {u.isActive ? '有効' : '停止'}
                          </button>
                        </td>

                        {/* 9. Actions */}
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
                                  onClick={() => {
                                    setDeleteError('');
                                    setDeleteTarget(u);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50"
                                  title="アカウント削除"
                                  aria-label={`${u.name}のアカウントを削除`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs font-medium text-slate-400">
                              変更不可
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

      {/* Create User Modal with 1-Click Presets + Independent Module Overrides */}
      <OfficeModalDialog
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        title="アカウント新規作成"
        subtitle="業務プリセットを選ぶだけで適切なモジュール権限が自動設定されます（個別カスタマイズも可）"
        maxWidthClass="w-[min(94vw,42rem)]"
      >
        {formError && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700"
          >
            {formError}
          </div>
        )}

        <form onSubmit={handleCreateUser} noValidate className="space-y-4">
          {/* Login ID + Name + Free-form Login Name */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-[150px_1fr_1fr]">
            <div>
              <label
                htmlFor="create-user-login-id"
                className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700"
              >
                <span>ログインID</span>
                <span className="rounded border border-indigo-200/80 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                  自動採番
                </span>
              </label>
              <input
                id="create-user-login-id"
                name="loginId"
                type="text"
                readOnly
                value={nextLoginId}
                className="w-full cursor-default rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 font-mono text-sm font-bold text-indigo-700 tabular-nums focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="create-user-login-name"
                className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700"
              >
                <span>ログイン名</span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                  任意
                </span>
              </label>
              <input
                id="create-user-login-name"
                name="loginName"
                type="text"
                maxLength={MAX_LOGIN_NAME_LENGTH}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={newLoginName}
                onChange={(e) => {
                  setNewLoginName(e.target.value);
                  if (formError) setFormError('');
                }}
                placeholder="例：sato.taro / yamamoto"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              <p className="mt-1 text-[11px] font-medium text-slate-500">
                ※{LOGIN_NAME_RULE_HINT}（大文字は自動で小文字になります）。
              </p>
            </div>

            <div>
              <label
                htmlFor="create-user-name"
                className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700"
              >
                <span>氏名・表示名</span>
                <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700">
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
                placeholder="例：佐藤（フロント担当）"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          {/* Step 1: One-Click Business Preset Selector */}
          {allowedPresets.length > 0 && (
            <div className="rounded-2xl border border-slate-200/85 bg-[#F9FBFE] p-3.5">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <Sparkles className="h-4 w-4 text-indigo-500" />
                  <span>業務プリセットを選択（ワンクリック設定）</span>
                  <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700">
                    必須
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedCreate((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>
                    {showAdvancedCreate
                      ? '詳細設定を閉じる'
                      : 'モジュール別に微調整'}
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {allowedPresets.map((preset) => {
                  const selected = selectedPresetKey === preset.key;
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() => applyPresetToForm(preset.key)}
                      className={`rounded-xl border p-3 text-left transition-all ${
                        selected
                          ? 'border-indigo-300 bg-white shadow-xs ring-2 ring-indigo-500/20'
                          : 'border-slate-200/80 bg-white/75 hover:border-slate-300 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded border px-2 py-0.5 text-xs font-bold ${preset.badgeClass}`}
                        >
                          {preset.label}
                        </span>
                      </div>
                      <p className="mt-1.5 text-[11px] font-medium leading-snug text-slate-500">
                        {preset.targetAudience}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Step 2: Module-by-Module Preview / Fine-Tuning */}
          {(showAdvancedCreate || allowedPresets.length === 0) && (
            <div className="space-y-3.5 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-bold text-slate-600">
                モジュール別権限の個別設定
              </div>

              {/* Module 1: 社内ポータル */}
              <div>
                <label
                  htmlFor="create-portal-level"
                  className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700"
                >
                  <span>1. 社内ポータル（掲示板・スケジュール）</span>
                  <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                    必須
                  </span>
                </label>
                <select
                  id="create-portal-level"
                  disabled={newSystemRole === 'SUPER_ADMIN'}
                  value={
                    newSystemRole === 'SUPER_ADMIN' ? 'MANAGE' : newPortalLevel
                  }
                  onChange={(e) => {
                    setSelectedPresetKey('CUSTOM');
                    setNewPortalLevel(e.target.value as PortalPermissionLevel);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 focus:border-indigo-500 focus:outline-none"
                >
                  {assignablePortalLevels.map((lv) => (
                    <option key={lv} value={lv}>
                      {PORTAL_LEVEL_META[lv].label} —{' '}
                      {PORTAL_LEVEL_META[lv].desc}
                    </option>
                  ))}
                </select>
              </div>

              {/* Module 2: シフト管理 */}
              <div>
                <label
                  htmlFor="create-shift-level"
                  className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700"
                >
                  <span>2. シフト管理（実習生・特定技能シフト）</span>
                  <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                    必須
                  </span>
                </label>
                <select
                  id="create-shift-level"
                  disabled={newSystemRole === 'SUPER_ADMIN'}
                  value={
                    newSystemRole === 'SUPER_ADMIN' ? 'MANAGE' : newShiftLevel
                  }
                  onChange={(e) => {
                    setSelectedPresetKey('CUSTOM');
                    setNewShiftLevel(e.target.value as ShiftPermissionLevel);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 focus:border-indigo-500 focus:outline-none"
                >
                  {assignableShiftLevels.map((lv) => (
                    <option key={lv} value={lv}>
                      {SHIFT_LEVEL_META[lv].label} — {SHIFT_LEVEL_META[lv].desc}
                    </option>
                  ))}
                </select>
              </div>

              {/* Operational Flag & Platform Role */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {actorCanSetShiftManager && (
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-[#F9FBFE] p-3 text-xs">
                    <input
                      type="checkbox"
                      checked={newIsShiftManager}
                      onChange={(e) => {
                        setSelectedPresetKey('CUSTOM');
                        setNewIsShiftManager(e.target.checked);
                      }}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-indigo-600"
                    />
                    <div>
                      <div className="font-bold text-slate-700">
                        現場マネージャーとして登録
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        スタッフ管理の「マネージャー」選択欄に表示します
                      </div>
                    </div>
                  </label>
                )}

                {isSuper && (
                  <div>
                    <label
                      htmlFor="create-system-role"
                      className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700"
                    >
                      <span>アカウント管理区分</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        任意
                      </span>
                    </label>
                    <select
                      id="create-system-role"
                      value={newSystemRole}
                      onChange={(e) => {
                        setSelectedPresetKey('CUSTOM');
                        setNewSystemRole(e.target.value as SystemRole);
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 focus:border-indigo-500 focus:outline-none"
                    >
                      {assignableSystemRoles.map((sr) => (
                        <option key={sr} value={sr}>
                          {SYSTEM_ROLE_META[sr].label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Compact Live Summary of Applied Permissions */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-100 bg-[#F6F9FF] px-3.5 py-2.5 text-xs">
            <span className="font-bold text-slate-600">適用される権限：</span>
            <span
              className={`rounded border px-2 py-0.5 font-bold ${
                PORTAL_LEVEL_META[
                  newSystemRole === 'SUPER_ADMIN' ? 'MANAGE' : newPortalLevel
                ].badgeClass
              }`}
            >
              社内ポータル：
              {
                PORTAL_LEVEL_META[
                  newSystemRole === 'SUPER_ADMIN' ? 'MANAGE' : newPortalLevel
                ].shortLabel
              }
            </span>
            <span
              className={`rounded border px-2 py-0.5 font-bold ${
                SHIFT_LEVEL_META[
                  newSystemRole === 'SUPER_ADMIN' ? 'MANAGE' : newShiftLevel
                ].badgeClass
              }`}
            >
              シフト管理：
              {
                SHIFT_LEVEL_META[
                  newSystemRole === 'SUPER_ADMIN' ? 'MANAGE' : newShiftLevel
                ].shortLabel
              }
            </span>
            {newIsShiftManager && (
              <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-bold text-amber-800">
                現場マネージャー対象
              </span>
            )}
            {newSystemRole !== 'USER' && (
              <span
                className={`rounded border px-2 py-0.5 font-bold ${SYSTEM_ROLE_META[newSystemRole].badgeClass}`}
              >
                {SYSTEM_ROLE_META[newSystemRole].shortLabel}
              </span>
            )}
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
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
              className="rounded-xl border border-indigo-200 bg-indigo-50/90 px-5 py-2.5 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 disabled:opacity-50 transition-colors"
            >
              {creatingUser ? '作成中...' : '作成する'}
            </button>
          </div>
        </form>
      </OfficeModalDialog>

      {/* Confirm Delete Account Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteError('');
        }}
        title="アカウントの削除確認"
        tone="danger"
        icon={<Trash2 className="h-5 w-5" />}
        footer={
          <>
            <button
              type="button"
              autoFocus
              disabled={deleting}
              onClick={() => {
                setDeleteTarget(null);
                setDeleteError('');
              }}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={handleConfirmDeleteUser}
              className="rounded-xl border border-rose-200 bg-rose-50/90 px-4 py-2 text-sm font-bold text-rose-700 shadow-2xs hover:border-rose-300 hover:bg-rose-100/80 transition-colors"
            >
              削除する
            </button>
          </>
        }
      >
        {deleteTarget && (
          <div className="space-y-3">
            {deleteError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-semibold text-rose-700"
              >
                {deleteError}
              </div>
            )}
            <p className="text-sm font-medium text-slate-700">
              アカウント「
              <strong className="font-bold text-slate-800">
                {deleteTarget.name}（ID: {deleteTarget.loginId}）
              </strong>
              」を完全に削除しますか？この操作は取り消せません。
            </p>
          </div>
        )}
      </ConfirmDialog>

      <ToastSnackbar
        message={toastMsg}
        tone={toastTone}
        onClose={() => setToastMsg(null)}
      />
    </div>
  );
}
