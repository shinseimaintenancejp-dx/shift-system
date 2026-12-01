'use client';

import React, { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal, Save, CheckCircle2, ShieldAlert } from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import { MobileAdminNotice } from '@/components/mobile/MobileAdminNotice';
import { ToastSnackbar, type ToastTone } from '@/components/ToastSnackbar';
import type { SessionUser } from '@/lib/jwt';
import {
  isSuperAdmin,
  resolveDefaultLandingPath,
} from '@/lib/permissions/engine';
import { DEFAULT_OVERTIME_RULES, OvertimeConfig } from '@/lib/overtime-engine';

export default function SettingsPage() {
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [config, setConfig] = useState<OvertimeConfig>(DEFAULT_OVERTIME_RULES);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<ToastTone>('success');
  const savedToastTimerRef = useRef<number | null>(null);

  const showToast = (msg: string, tone: ToastTone = 'success') => {
    setToastTone(tone);
    setToastMsg(msg);
    if (savedToastTimerRef.current) {
      window.clearTimeout(savedToastTimerRef.current);
    }
    savedToastTimerRef.current = window.setTimeout(
      () => setToastMsg(null),
      9000
    );
  };

  useEffect(() => {
    Promise.all([fetch('/api/auth/me'), fetch('/api/settings')])
      .then(async ([meRes, cfgRes]) => {
        const meData = await meRes.json();
        if (!meRes.ok || !meData.user) {
          window.location.replace('/login');
          return;
        }
        if (!isSuperAdmin(meData.user)) {
          window.location.replace(resolveDefaultLandingPath(meData.user));
          return;
        }
        setCurrentUser(meData.user);
        if (cfgRes.ok) {
          const cfgData = await cfgRes.json();
          if (cfgData.config) setConfig(cfgData.config);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !Number.isFinite(config.staleEditorDays) ||
      config.staleEditorDays < 1 ||
      config.staleEditorDays > 30
    ) {
      showToast(
        '「放置」判定までの日数は1〜30日の範囲で入力してください。',
        'error'
      );
      return;
    }
    if (
      !Number.isFinite(config.autoRemoveEditorDays) ||
      config.autoRemoveEditorDays < 1 ||
      config.autoRemoveEditorDays > 90
    ) {
      showToast(
        '自動解除までの日数は1〜90日の範囲で入力してください。',
        'error'
      );
      return;
    }

    setSaving(true);
    setToastMsg(null);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      });
      if (res.ok) {
        const data = await res.json();
        setConfig(data.config);
        showToast('設定を保存しました。', 'success');
      } else {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || '設定の保存に失敗しました。', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  if (!currentUser || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-base text-slate-500">
        読み込み中...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FCFDFF]">
      <AppHeader user={currentUser} />

      <main className="mx-auto max-w-4xl px-5 py-6">
        <MobileAdminNotice />
        <div className="mb-5">
          <h1 className="flex items-center gap-2.5 text-xl font-bold text-slate-700">
            <SlidersHorizontal className="h-6 w-6 text-indigo-400" />
            <span>労務基準・残業アラート設定</span>
          </h1>
        </div>

        <form onSubmit={handleSave} noValidate className="space-y-6">
          {/* Section 1: Weekly Company Rule */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-base font-extrabold text-slate-900">
              1. 週次基準（7h×5日 ＋ 5h×1日 ≦ 週40h）
            </h2>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-4">
              <div>
                <label className="mb-1.5 block text-sm font-bold text-slate-700">
                  週基準時間 (h)
                </label>
                <input
                  type="number"
                  value={config.weeklyStandardHours}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      weeklyStandardHours: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-bold text-slate-700">
                  7h勤務日数 (日)
                </label>
                <input
                  type="number"
                  value={config.standardDays7h}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      standardDays7h: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-bold text-slate-700">
                  5h勤務日数 (日)
                </label>
                <input
                  type="number"
                  value={config.standardDays5h}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      standardDays5h: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-bold text-slate-700">
                  週最大勤務日数
                </label>
                <input
                  type="number"
                  value={config.maxWeeklyWorkDays}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      maxWeeklyWorkDays: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums"
                />
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-6 border-t border-slate-100 pt-4">
              <label className="flex items-center gap-2.5 text-sm font-bold text-slate-700">
                <input
                  type="checkbox"
                  checked={config.strictWeeklyPatternWarning}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      strictWeeklyPatternWarning: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                <span>
                  「7h×{config.standardDays7h}日＋5h×{config.standardDays5h}
                  日」超過アラートを有効化
                </span>
              </label>

              <label className="flex items-center gap-2.5 text-sm font-medium text-slate-600">
                <input
                  type="checkbox"
                  checked={config.daily8hWarningEnabled}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      daily8hWarningEnabled: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                <span>1日8時間超アラートを有効化（任意）</span>
              </label>
            </div>
          </div>

          {/* Section 2: 36協定 Cumulative Overtime Rules */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-rose-600" />
              <h2 className="text-base font-extrabold text-slate-900">
                2. 36協定・累積残業アラート閾値（月間・複数月・年間）
              </h2>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-sm font-bold text-slate-700">
                  週残業・危険閾値 (h)
                </label>
                <input
                  type="number"
                  value={config.weeklyHeavyOvertimeHours}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      weeklyHeavyOvertimeHours: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-bold text-slate-700">
                  月間残業・注意 (h)
                </label>
                <input
                  type="number"
                  value={config.monthlyWarningOvertimeHours}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      monthlyWarningOvertimeHours: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-bold text-rose-700">
                  月間残業・上限 (36協定) (h)
                </label>
                <input
                  type="number"
                  value={config.monthlyLimitOvertimeHours}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      monthlyLimitOvertimeHours: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-rose-200/90 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-700 tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-bold text-rose-700">
                  2〜6ヶ月平均上限 (h)
                </label>
                <input
                  type="number"
                  value={config.multiMonthAvgLimitHours}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      multiMonthAvgLimitHours: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-rose-200/90 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-700 tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-bold text-slate-700">
                  年間残業・注意 (h)
                </label>
                <input
                  type="number"
                  value={config.yearlyWarningOvertimeHours}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      yearlyWarningOvertimeHours: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-bold text-rose-700">
                  年間残業・上限 (36協定) (h)
                </label>
                <input
                  type="number"
                  value={config.yearlyLimitOvertimeHours}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      yearlyLimitOvertimeHours: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-rose-200/90 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-700 tabular-nums"
                />
              </div>
            </div>

            <div className="mt-5 border-t border-slate-100 pt-4">
              <div className="max-w-xs">
                <label className="mb-1.5 block text-sm font-bold text-slate-700">
                  現場間の最小移動時間 (分)
                </label>
                <input
                  type="number"
                  value={config.minTransitMinutes}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      minTransitMinutes: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Section 3: 調整中 participant session rules */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-base font-extrabold text-slate-900">
              3. シフト調整（調整中）の参加者管理
            </h2>
            <p className="mt-1 text-xs font-medium text-slate-500">
              調整に参加したまま操作のない担当者を自動で判定します。変更内容は操作のたびに即時保存されます。
            </p>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="staleEditorDays"
                  className="mb-1.5 block text-sm font-bold text-slate-700"
                >
                  「⚠ 放置」と判定するまでの日数 (日)
                </label>
                <input
                  id="staleEditorDays"
                  type="number"
                  min={1}
                  max={30}
                  value={config.staleEditorDays}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      staleEditorDays: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums"
                />
                <p className="mt-1 text-xs font-medium text-slate-500">
                  最後の操作からこの日数を過ぎた参加者に「⚠ 放置」を表示します（既定：2日）
                </p>
              </div>

              <div>
                <label
                  htmlFor="autoRemoveEditorDays"
                  className="mb-1.5 block text-sm font-bold text-slate-700"
                >
                  自動解除までの日数 (日)
                </label>
                <input
                  id="autoRemoveEditorDays"
                  type="number"
                  min={1}
                  max={90}
                  value={config.autoRemoveEditorDays}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      autoRemoveEditorDays: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold tabular-nums"
                />
                <p className="mt-1 text-xs font-medium text-slate-500">
                  この日数を過ぎると調整から自動で外し、その担当者の未公開の変更を元に戻します（既定：7日）
                </p>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-6 py-3 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 disabled:opacity-50 transition-colors"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? '保存中...' : '設定を保存する'}</span>
            </button>
          </div>
        </form>
      </main>

      <ToastSnackbar
        message={toastMsg}
        tone={toastTone}
        onClose={() => setToastMsg(null)}
      />
    </div>
  );
}
