'use client';

import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Check, Sparkles, Building, History } from 'lucide-react';
import {
  FACILITY_CATEGORIES,
  getOfficePaletteByKey,
  OFFICE_LABEL_PALETTE,
  pickNextAutoLabelColorKey,
} from '@/lib/office/constants';
import { formatTimestampJst } from '@/lib/office/date-utils';
import { OfficeModalDialog } from './OfficeModalDialog';
import {
  OfficeChangeLogItem,
  OfficeFacilityItem,
  OfficeLabelItem,
} from './types';

interface LabelManagerModalProps {
  open: boolean;
  onClose: () => void;
  labels: OfficeLabelItem[];
  canManage: boolean;
  isMobile: boolean;
  onChanged: () => void;
  onToast: (msg: string) => void;
}

export function LabelManagerModal({
  open,
  onClose,
  labels,
  canManage,
  isMobile,
  onChanged,
  onToast,
}: LabelManagerModalProps) {
  const [newName, setNewName] = useState('');
  const [useAutoColor, setUseAutoColor] = useState(true);
  const [manualColorKey, setManualColorKey] = useState('sky');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColorKey, setEditColorKey] = useState('sky');
  const [inUseWarning, setInUseWarning] = useState<{
    id: string;
    name: string;
    message: string;
  } | null>(null);

  const autoColorKey = pickNextAutoLabelColorKey(
    labels.map((l) => l.colorKey)
  );
  const effectiveNewColorKey = useAutoColor ? autoColorKey : manualColorKey;
  const previewPalette = getOfficePaletteByKey(effectiveNewColorKey);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!newName.trim()) {
      setError('ラベル名を入力してください。');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/office-labels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName.trim(),
          colorKey: useAutoColor ? undefined : manualColorKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'ラベルの追加に失敗しました。');
        return;
      }
      const createdName = newName.trim();
      setNewName('');
      setUseAutoColor(true);
      onToast(`予定ラベル「${createdName}」を追加しました（自動カラー割当）。`);
      onChanged();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (id: string) => {
    setError('');
    if (!editName.trim()) {
      setError('ラベル名を入力してください。');
      return;
    }
    const res = await fetch('/api/office-labels', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id,
        name: editName.trim(),
        colorKey: editColorKey,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'ラベルの更新に失敗しました。');
      return;
    }
    setEditingId(null);
    onToast(`予定ラベル「${editName.trim()}」を更新しました。`);
    onChanged();
  };

  const handleDelete = async (l: OfficeLabelItem, confirmInUse = false) => {
    setError('');
    const res = await fetch(
      `/api/office-labels?id=${encodeURIComponent(l.id)}${
        confirmInUse ? '&confirmInUse=true' : ''
      }`,
      { method: 'DELETE' }
    );
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'ラベルの削除に失敗しました。');
      return;
    }
    if (data.warning) {
      setInUseWarning({
        id: l.id,
        name: l.name,
        message: data.message,
      });
      return;
    }
    setInUseWarning(null);
    onToast(`予定ラベル「${l.name}」を削除しました。`);
    onChanged();
  };

  return (
    <OfficeModalDialog
      open={open}
      onClose={onClose}
      title="予定ラベル（予定メニュー）設定"
      subtitle="予定の先頭に表示する分類ラベルを追加・編集・削除できます。新規追加時は未使用のカラーが自動的に割り当てられます。"
      mobileSheet={isMobile}
      maxWidthClass="w-[min(94vw,40rem)]"
    >
      <div className="space-y-5">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700"
          >
            {error}
          </div>
        )}

        {inUseWarning && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <p className="font-bold">{inUseWarning.message}</p>
            <div className="mt-2.5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setInUseWarning(null)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-bold text-slate-700"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={() =>
                  handleDelete(
                    {
                      id: inUseWarning.id,
                      name: inUseWarning.name,
                      colorKey: 'slate',
                      displayOrder: 0,
                    },
                    true
                  )
                }
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 font-bold text-rose-700 hover:bg-rose-100"
              >
                削除を確定する
              </button>
            </div>
          </div>
        )}

        {/* Add New Label Form */}
        {canManage && (
          <form
            onSubmit={handleAdd}
            noValidate
            className="space-y-3 rounded-2xl border border-slate-200/80 bg-[#F9FBFE] p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="new-office-label-name"
                className="flex items-center gap-2 text-xs font-bold text-slate-700"
              >
                <span>新しいラベルを追加</span>
                <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700">
                  必須
                </span>
              </label>

              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-slate-500">プレビュー:</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-bold ${previewPalette.badgeClass}`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${previewPalette.dotClass}`}
                  />
                  <span>{newName.trim() || '新規ラベル'}</span>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                id="new-office-label-name"
                type="text"
                maxLength={20}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="例: 出張 / 研修 / 面接 / 訪問..."
                className="min-w-[180px] flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/90 px-4 py-2 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>追加</span>
              </button>
            </div>

            <div className="space-y-2 pt-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-600">
                <input
                  type="checkbox"
                  checked={useAutoColor}
                  onChange={(e) => setUseAutoColor(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 accent-indigo-600"
                />
                <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                <span>
                  自動カラー割当（次色: {previewPalette.labelJa}）を使用する
                </span>
              </label>

              {!useAutoColor && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {OFFICE_LABEL_PALETTE.map((pal) => (
                    <button
                      key={pal.key}
                      type="button"
                      onClick={() => setManualColorKey(pal.key)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-bold transition-all ${
                        pal.badgeClass
                      } ${
                        manualColorKey === pal.key
                          ? 'ring-2 ring-indigo-500 ring-offset-1'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                    >
                      <span className={`h-2 w-2 rounded-full ${pal.dotClass}`} />
                      <span>{pal.labelJa}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </form>
        )}

        {/* Existing Labels List */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-slate-600">
            登録済みラベル一覧（{labels.length}件）
          </div>
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {labels.map((l) => {
              const pal = getOfficePaletteByKey(l.colorKey);
              const isEditing = editingId === l.id;

              return (
                <div
                  key={l.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                >
                  {isEditing ? (
                    <div className="w-full space-y-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          maxLength={20}
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          aria-label="ラベル名編集"
                          className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-sm font-bold text-slate-700 focus:border-indigo-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(l.id)}
                          className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>保存</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600"
                        >
                          取消
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {OFFICE_LABEL_PALETTE.map((p) => (
                          <button
                            key={p.key}
                            type="button"
                            onClick={() => setEditColorKey(p.key)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                              p.badgeClass
                            } ${
                              editColorKey === p.key
                                ? 'ring-2 ring-indigo-500 ring-offset-1'
                                : 'opacity-75 hover:opacity-100'
                            }`}
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${p.dotClass}`}
                            />
                            <span>{p.labelJa}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-bold ${pal.badgeClass}`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${pal.dotClass}`}
                          />
                          <span>{l.name}</span>
                        </span>
                        <span className="text-xs text-slate-400">
                          {pal.labelJa}
                        </span>
                      </div>

                      {canManage && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(l.id);
                              setEditName(l.name);
                              setEditColorKey(l.colorKey);
                            }}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                          >
                            編集
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(l, false)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                            title="ラベル削除"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </OfficeModalDialog>
  );
}

interface FacilityManagerModalProps {
  open: boolean;
  onClose: () => void;
  facilities: OfficeFacilityItem[];
  canManage: boolean;
  isMobile: boolean;
  onChanged: () => void;
  onToast: (msg: string) => void;
}

export function FacilityManagerModal({
  open,
  onClose,
  facilities,
  canManage,
  isMobile,
  onChanged,
  onToast,
}: FacilityManagerModalProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>('会議室');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('施設名を入力してください。');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/office-facilities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), category }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '施設の追加に失敗しました。');
        return;
      }
      const added = name.trim();
      setName('');
      onToast(`施設「${added}」を追加しました。`);
      onChanged();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (f: OfficeFacilityItem) => {
    const res = await fetch(
      `/api/office-facilities?id=${encodeURIComponent(f.id)}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      onToast(`施設「${f.name}」を削除しました。`);
      onChanged();
    }
  };

  return (
    <OfficeModalDialog
      open={open}
      onClose={onClose}
      title="施設・設備マスタ管理"
      subtitle="詳細予定登録で予約・空き時間確認できる会議室・応接室・社用車などを管理します。"
      mobileSheet={isMobile}
      maxWidthClass="w-[min(94vw,38rem)]"
    >
      <div className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700"
          >
            {error}
          </div>
        )}

        {canManage && (
          <form
            onSubmit={handleAdd}
            noValidate
            className="flex flex-wrap items-end gap-2 rounded-2xl border border-slate-200/80 bg-[#F9FBFE] p-3.5"
          >
            <div className="w-32">
              <label
                htmlFor="new-fac-cat"
                className="mb-1 block text-xs font-bold text-slate-700"
              >
                種別
              </label>
              <select
                id="new-fac-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-700"
              >
                {FACILITY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-[180px] flex-1">
              <label
                htmlFor="new-fac-name"
                className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700"
              >
                <span>施設・車両名</span>
                <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                  必須
                </span>
              </label>
              <input
                id="new-fac-name"
                type="text"
                maxLength={40}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例: 第2会議室 / 社用車（プリウス）"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50/90 px-4 py-2 text-sm font-bold text-indigo-700 hover:bg-indigo-100/80"
            >
              <Plus className="h-4 w-4" />
              <span>追加</span>
            </button>
          </form>
        )}

        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {facilities.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-400">
              登録されている施設はありません。
            </div>
          ) : (
            facilities.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between gap-2 px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2">
                  <Building className="h-4 w-4 text-slate-400" />
                  <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                    {f.category}
                  </span>
                  <span className="text-sm font-bold text-slate-700">
                    {f.name}
                  </span>
                </div>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => handleDelete(f)}
                    className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                    title="削除"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </OfficeModalDialog>
  );
}

interface ChangeLogModalProps {
  open: boolean;
  onClose: () => void;
  isMobile: boolean;
}

export function ChangeLogModal({
  open,
  onClose,
  isMobile,
}: ChangeLogModalProps) {
  const [logs, setLogs] = useState<OfficeChangeLogItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    fetch('/api/office-events?mode=logs')
      .then((r) => r.json())
      .then((d) => {
        if (active) setLogs(d.logs || []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  const actionMeta: Record<string, { label: string; cls: string }> = {
    CREATE: {
      label: '新規登録',
      cls: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    },
    UPDATE: {
      label: '内容更新',
      cls: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    },
    DELETE: {
      label: '削除',
      cls: 'border-rose-200 bg-rose-50 text-rose-700',
    },
    LEAVE: {
      label: '参加解除',
      cls: 'border-amber-200 bg-amber-50 text-amber-800',
    },
  };

  return (
    <OfficeModalDialog
      open={open}
      onClose={onClose}
      title="社内予定の変更履歴"
      subtitle="直近60件の予定登録・編集・削除の履歴を確認できます。"
      mobileSheet={isMobile}
      maxWidthClass="w-[min(94vw,46rem)]"
    >
      {loading ? (
        <div className="py-10 text-center text-sm text-slate-400">
          読み込み中...
        </div>
      ) : logs.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 text-center text-slate-400">
          <History className="mb-2 h-7 w-7 text-slate-300" />
          <p className="text-sm font-medium">まだ変更履歴はありません。</p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {logs.map((log) => {
            const meta = actionMeta[log.actionType] || {
              label: log.actionType,
              cls: 'border-slate-200 bg-slate-100 text-slate-600',
            };
            return (
              <div
                key={log.id}
                className="flex flex-col gap-1 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded border px-2 py-0.5 text-[11px] font-bold ${meta.cls}`}
                    >
                      {meta.label}
                    </span>
                    <span className="font-bold text-slate-700 tabular-nums">
                      {log.eventDateSummary}
                    </span>
                    <span className="font-semibold text-slate-700">
                      {log.eventTitle}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    参加者: {log.attendeeNames || '—'}
                    {log.detailNote ? ` • ${log.detailNote}` : ''}
                  </div>
                </div>
                <div className="shrink-0 text-right text-[11px] text-slate-500 tabular-nums">
                  <div className="font-semibold text-slate-600">
                    操作: {log.changedByName}
                  </div>
                  <div>{formatTimestampJst(log.createdAt)}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </OfficeModalDialog>
  );
}
