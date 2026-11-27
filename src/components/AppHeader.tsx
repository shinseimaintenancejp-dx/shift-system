'use client';

import React, { useEffect, useRef, useState } from 'react';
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
  MoreVertical,
} from 'lucide-react';
import { SessionUser } from '@/lib/auth';
import { useIsMobileLayout } from '@/hooks/useIsMobileLayout';

interface AppHeaderProps {
  user: SessionUser;
}

export function AppHeader({ user }: AppHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const isMobile = useIsMobileLayout();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const isManager =
    user.role === 'SUPER_ADMIN' || user.role === 'SCHEDULER';

  const handleLogout = async () => {
    setMenuOpen(false);
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  };

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (
        menuRef.current &&
        e.target instanceof Node &&
        !menuRef.current.contains(e.target)
      ) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, {
      passive: true,
    });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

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

  const mobileRoleBadgeShort =
    user.role === 'SUPER_ADMIN'
      ? '最高管理'
      : user.role === 'SCHEDULER'
        ? 'シフト管理'
        : user.role === 'TANTOU'
          ? '現場担当'
          : user.role === 'LEADER'
            ? 'マネージャー'
            : 'スタッフ';

  const roleBadgeClass =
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
            : 'border-slate-200/70 bg-white text-slate-600';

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

  const visibleNavItems = navItems.filter((item) => item.visible);

  if (isMobile) {
    return (
      <header className="no-print sticky top-0 z-40 h-14 border-b border-slate-200/70 bg-white/95 backdrop-blur-xs">
        <div className="flex h-full items-center justify-between gap-2 px-3">
          <Link href="/" className="flex shrink-0 items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-indigo-100 bg-indigo-50/75 text-indigo-600">
              <CalendarDays className="h-4 w-4" />
            </div>
            <span className="text-[15px] font-bold tracking-tight text-slate-700 whitespace-nowrap">
              シフト管理
            </span>
          </Link>

          <div
            className="flex min-w-0 flex-1 items-center justify-end gap-1.5"
            ref={menuRef}
          >
            <div className="flex min-w-0 items-center gap-1 rounded-xl border border-slate-200/65 bg-[#F9FBFE] px-2 py-1 text-xs">
              <span className="max-w-[76px] truncate font-semibold text-slate-700 sm:max-w-[120px]">
                {user.name}
              </span>
              <span
                className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${roleBadgeClass}`}
              >
                {mobileRoleBadgeShort}
              </span>
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                aria-label="メニューを開く"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200/80 bg-white text-slate-600 hover:bg-[#F8FAFC] active:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70"
              >
                <MoreVertical className="h-4 w-4" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-11 z-50 w-56 overflow-hidden rounded-2xl border border-slate-200/90 bg-white py-1.5 shadow-xl ring-1 ring-slate-900/5"
                >
                  <div className="border-b border-slate-100 px-3.5 py-2">
                    <div className="truncate text-sm font-bold text-slate-700">
                      {user.name}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-slate-500 tabular-nums">
                      ID: {user.loginId} • {roleBadgeLabel}
                    </div>
                  </div>

                  {visibleNavItems.length > 1 && (
                    <div className="border-b border-slate-100 py-1">
                      {visibleNavItems.map((item) => {
                        const Icon = item.icon;
                        const active = pathname === item.href;
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            role="menuitem"
                            onClick={() => setMenuOpen(false)}
                            className={`flex min-h-[42px] items-center gap-2.5 px-3.5 py-2 text-sm font-semibold transition-colors ${
                              active
                                ? 'bg-indigo-50/80 text-indigo-700'
                                : 'text-slate-600 hover:bg-[#F8FAFC]'
                            }`}
                          >
                            <Icon className="h-4 w-4 shrink-0" />
                            <span>{item.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  )}

                  <div className="py-1">
                    <Link
                      href="/change-password"
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                      className="flex min-h-[42px] items-center gap-2.5 px-3.5 py-2 text-sm font-semibold text-slate-600 hover:bg-[#F8FAFC]"
                    >
                      <KeyRound className="h-4 w-4 shrink-0 text-slate-400" />
                      <span>パスワード変更</span>
                    </Link>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleLogout}
                      className="flex min-h-[42px] w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm font-semibold text-rose-700 hover:bg-rose-50/70"
                    >
                      <LogOut className="h-4 w-4 shrink-0 text-rose-500" />
                      <span>ログアウト</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>
    );
  }

  // PC Layout: 100% preserved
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
            {visibleNavItems.map((item) => {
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
              className={`rounded-md border px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${roleBadgeClass}`}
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
