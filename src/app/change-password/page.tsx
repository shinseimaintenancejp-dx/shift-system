'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  KeyRound,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';
import { SessionUser } from '@/lib/auth';

export default function ChangePasswordPage() {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch('/api/auth/me')
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok || !d.user) {
          window.location.replace('/login');
          return;
        }
        setUser(d.user);
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!newPassword) {
      setError('新しいパスワードを入力してください。');
      return;
    }
    if (newPassword.length < 6) {
      setError('パスワードは6文字以上で入力してください。');
      return;
    }
    if (!confirmPassword) {
      setError('確認用パスワードを入力してください。');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('確認用パスワードが一致しません。');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'パスワード変更に失敗しました。');
        setLoading(false);
        return;
      }

      setSuccess(true);
      const destination =
        data.defaultLandingPath || user?.defaultLandingPath || '/';
      setTimeout(() => {
        router.push(destination);
        router.refresh();
      }, 900);
    } catch {
      setError('通信エラーが発生しました。');
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-[#FCFDFF] px-4 py-12">
      <div className="mx-auto w-full max-w-md rounded-2xl border border-slate-200/70 bg-white p-7 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.04)]">
        <div className="mb-5 flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-200">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-slate-900">
              パスワード変更
            </h1>
            {user && (
              <p className="text-sm text-slate-500 tabular-nums">
                {user.name}（
                {user.loginName && user.loginName !== user.loginId
                  ? `ログイン名: ${user.loginName} ／ ログインID: ${user.loginId}`
                  : `ログインID（ログイン名）: ${user.loginId}`}
                ）
              </p>
            )}
          </div>
        </div>

        {user?.mustChangePassword && (
          <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
            <div className="flex items-center gap-2 font-bold">
              <ShieldCheck className="h-5 w-5 text-amber-700" />
              <span>初回ログインのため新しいパスワードを設定してください</span>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm font-medium text-rose-700"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="mb-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm font-bold text-emerald-700">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <span>パスワードを更新しました。移動します...</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <div>
            <label className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-700">
              <span>新しいパスワード（6文字以上）</span>
              <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                必須
              </span>
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="新しいパスワードを入力"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-700">
              <span>新しいパスワード（確認）</span>
              <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                必須
              </span>
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="もう一度入力してください"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="flex items-center gap-3 pt-2">
            {!user?.mustChangePassword && (
              <button
                type="button"
                onClick={() => router.push(user?.defaultLandingPath || '/')}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50"
              >
                キャンセル
              </button>
            )}
            <button
              type="submit"
              disabled={loading || success}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/90 px-5 py-3 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 disabled:opacity-50 transition-colors"
            >
              <span>{loading ? '更新中...' : '保存する'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
