'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  CalendarDays,
  Lock,
  User,
  AlertCircle,
  ArrowRight,
} from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!loginId.trim() || !password) {
      setError('ログイン名（またはログインID）とパスワードを入力してください。');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loginId, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'ログインに失敗しました。');
        setLoading(false);
        return;
      }

      if (data.mustChangePassword) {
        router.push('/change-password');
      } else {
        router.push(data.defaultLandingPath || '/');
      }
      router.refresh();
    } catch {
      setError('通信エラーが発生しました。');
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-center bg-[#FCFDFF] px-4 py-12">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-3.5 flex h-14 w-14 items-center justify-center rounded-2xl border border-indigo-100 bg-indigo-50/75 text-indigo-500">
            <CalendarDays className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-bold text-slate-700">
            業務ポータル・シフト管理
          </h1>
          <p className="mt-1 text-sm font-medium text-slate-500">
            社内ポータル ／ 技能実習生・特定技能 週間シフト管理
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-7 shadow-sm">
          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm font-medium text-rose-700"
            >
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            <div>
              <label
                htmlFor="login-identifier-input"
                className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-700"
              >
                <span>ログイン名 または ログインID</span>
                <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                  必須
                </span>
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-3 h-5 w-5 text-slate-400" />
                <input
                  id="login-identifier-input"
                  type="text"
                  required
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="例：sato / 01013 / S00001"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-11 pr-4 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
              <p className="mt-1.5 text-xs font-medium text-slate-500">
                設定済みのログイン名、社員番号、またはS番号でログインできます。
              </p>
            </div>

            <div>
              <label className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-700">
                <span>パスワード</span>
                <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                  必須
                </span>
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-3 h-5 w-5 text-slate-400" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="パスワードを入力"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-11 pr-4 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/90 px-5 py-3 text-base font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:opacity-50 transition-colors"
            >
              <span>{loading ? '認証中...' : 'ログイン'}</span>
              <ArrowRight className="h-5 w-5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
