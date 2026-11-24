'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  CalendarDays,
  Building2,
  Users,
  ShieldCheck,
  SlidersHorizontal,
  LogOut,
  KeyRound,
} from 'lucide-react';
import { SessionUser } from '@/lib/auth';

interface AppHeaderProps {
  user: SessionUser;
}

export function AppHeader({ user }: AppHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();

  const isManager =
    user.role === 'SUPER_ADMIN' || user.role === 'SCHEDULER';

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  };

  const roleBadgeLabel =
    user.role === 'SUPER_ADMIN'
      ? '最高管理者'
      : user.role === 'SCHEDULER'
        ? 'シフト管理者'
        : user.role === 'TANTOU'
          ? '現場担当・事務'
          : user.role === 'LEADER'
            ? user.canEditSchedule
              ? 'マネージャー（編集可）'
              : 'マネージャー'
            : 'スタッフ';

  const navItems = [
    {
      href: '/',
      label: 'シフト表',
      icon: CalendarDays,
      visible: true,
    },
    {
      href: '/genbas',
      label: '現場・実績',
      icon: Building2,
      visible: user.role !== 'VIEWER',
    },
    {
      href: '/employees',
      label: 'スタッフ',
      icon: Users,
      visible: isManager,
    },
    {
      href: '/users',
      label: 'アカウント',
      icon: ShieldCheck,
      visible: isManager,
    },
    {
      href: '/settings',
      label: '労務設定',
      icon: SlidersHorizontal,
      visible: user.role === 'SUPER_ADMIN',
    },
  ];

  return (
    <header className="no-print border-b border-slate-200/60 bg-white/95 backdrop-blur-xs">
      <div className="mx-auto flex max-w-[2560px] flex-wrap items-center justify-between gap-4 px-5 py-3.5">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-indigo-100 bg-indigo-50/70 text-indigo-500">
              <CalendarDays className="h-5 w-5" />
            </div>
            <span className="text-lg font-bold tracking-tight text-slate-700 whitespace-nowrap">
              シフト管理
            </span>
          </Link>

          <nav className="flex flex-wrap items-center gap-1.5">
            {navItems
              .filter((item) => item.visible)
              .map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition-all whitespace-nowrap ${
                      active
                        ? 'border-indigo-200/75 bg-indigo-50/75 text-indigo-700'
                        : 'border-transparent text-slate-500 hover:bg-[#F8FAFC] hover:text-slate-700'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200/60 bg-[#F9FBFE] px-3.5 py-1.5 text-sm">
            <span className="font-semibold text-slate-700 whitespace-nowrap">
              {user.name}
            </span>
            <span
              className={`rounded-md border px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${
                user.role === 'SUPER_ADMIN'
                  ? 'border-purple-200/70 bg-purple-50/80 text-purple-700'
                  : user.role === 'SCHEDULER'
                    ? 'border-indigo-200/70 bg-indigo-50/80 text-indigo-700'
                    : user.role === 'TANTOU'
                      ? 'border-sky-200/70 bg-sky-50/80 text-sky-700'
                      : user.role === 'LEADER'
                        ? user.canEditSchedule
                          ? 'border-emerald-200/70 bg-emerald-50/80 text-emerald-700'
                          : 'border-teal-200/70 bg-teal-50/80 text-teal-700'
                        : 'border-slate-200/70 bg-white text-slate-600'
              }`}
            >
              {roleBadgeLabel}
            </span>
          </div>

          <Link
            href="/change-password"
            className="flex items-center gap-1.5 rounded-xl border border-slate-200/75 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-[#F8FAFC] hover:text-slate-700 whitespace-nowrap"
            title="パスワード変更"
          >
            <KeyRound className="h-4 w-4 text-slate-400" />
            <span className="hidden md:inline">PW変更</span>
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200/75 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-rose-50/70 hover:text-rose-700 hover:border-rose-200/80 transition-colors whitespace-nowrap"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">ログアウト</span>
          </button>
        </div>
      </div>
    </header>
  );
}
