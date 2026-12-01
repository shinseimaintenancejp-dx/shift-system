'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Megaphone,
  Pin,
  Plus,
  Pencil,
  Trash2,
  ExternalLink,
  Type,
  FileText,
  Search,
  CheckCheck,
  ArrowRight,
  Inbox,
} from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { BULLETIN_CATEGORIES } from '@/lib/office/constants';
import { formatTimestampJst } from '@/lib/office/date-utils';
import {
  BulletinRichDoc,
  parseStoredRichDoc,
  plainTextToRichDoc,
  richDocToPlainText,
} from '@/lib/office/rich-text';
import {
  BulletinRichEditor,
  BulletinRichViewer,
  domToRichDoc,
} from './BulletinRichEditor';
import { OfficeModalDialog } from './OfficeModalDialog';
import { OfficeBulletinItem } from './types';

export function renderSafeLinkedText(text: string): React.ReactNode {
  if (!text) return null;
  const urlRegex = /(https?:\/\/[^\s<>"']+)/g;
  const parts = text.split(urlRegex);
  return parts.map((part, idx) => {
    if (/^https?:\/\//.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-0.5 font-semibold text-indigo-600 underline decoration-indigo-300 underline-offset-2 hover:text-indigo-800 break-all"
        >
          <span>{part}</span>
          <ExternalLink className="inline h-3.5 w-3.5 shrink-0" />
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function formatCompactBulletinDate(isoStr: string): string {
  const formatted = formatTimestampJst(isoStr); // YYYY/MM/DD HH:mm
  const datePart = formatted.slice(0, 10); // YYYY/MM/DD
  const nowYear = String(new Date().getFullYear());
  if (datePart.startsWith(`${nowYear}/`)) {
    return datePart.slice(5); // MM/DD
  }
  return datePart;
}

function getCategoryBadgeClass(cat: string): string {
  return (
    BULLETIN_CATEGORIES.find((c) => c.key === cat)?.badgeClass ||
    'border-slate-200 bg-slate-100 text-slate-700'
  );
}

/**
 * Slim 1-Line Urgent Pinned Bar shown on the `スケジュール` tab ONLY when
 * there is at least one unread pinned bulletin (`isPinned && isUnread`).
 * Once read, 100% of the screen belongs to the schedule grid with zero clutter.
 */
export function SlimPinnedNoticeBar({
  bulletins,
  onOpenBulletin,
}: {
  bulletins: OfficeBulletinItem[];
  onOpenBulletin: (bulletinId: string) => void;
}) {
  const unreadPinned = useMemo(
    () => bulletins.filter((b) => b.isPinned && b.isUnread),
    [bulletins]
  );

  if (unreadPinned.length === 0) {
    return null;
  }

  const top = unreadPinned[0];

  return (
    <div className="mb-3">
      <button
        type="button"
        onClick={() => onOpenBulletin(top.id)}
        className="group flex min-h-[40px] w-full items-center justify-between gap-3 rounded-xl border border-rose-200/80 bg-white px-3.5 py-2 text-left shadow-[0_1px_2px_rgba(15,23,42,0.02)] transition-colors hover:border-rose-300 hover:bg-rose-50/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-xs font-bold text-rose-700 whitespace-nowrap">
            <Pin className="h-3 w-3" aria-hidden="true" />
            <span>固定・未読</span>
          </span>
          <span className="truncate text-sm font-bold text-slate-700 sm:text-[15px]">
            {top.title}
          </span>
          {unreadPinned.length > 1 && (
            <span className="shrink-0 text-xs font-semibold text-slate-500 tabular-nums">
              （他{unreadPinned.length - 1}件）
            </span>
          )}
        </div>

        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-indigo-700 group-hover:translate-x-0.5 transition-transform whitespace-nowrap">
          <span>読む</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </button>
    </div>
  );
}

interface BulletinBoardSectionProps {
  bulletins: OfficeBulletinItem[];
  selectedBulletinId: string | null;
  onSelectBulletinId: (id: string | null) => void;
  currentUserId: string;
  canPostBulletin: boolean;
  isManagement: boolean;
  isMobile: boolean;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onChanged: () => void;
  onToast: (msg: string) => void;
}

export function BulletinBoardSection({
  bulletins,
  selectedBulletinId,
  onSelectBulletinId,
  currentUserId,
  canPostBulletin,
  isManagement,
  isMobile,
  onMarkRead,
  onMarkAllRead,
  onChanged,
  onToast,
}: BulletinBoardSectionProps) {
  const [filterMode, setFilterMode] = useState<'ALL' | 'UNREAD' | string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileSheetItem, setMobileSheetItem] =
    useState<OfficeBulletinItem | null>(null);

  // Create / Edit modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<OfficeBulletinItem | null>(
    null
  );
  const [title, setTitle] = useState('');
  const [contentFormat, setContentFormat] = useState<'RICH' | 'PLAIN'>('RICH');
  const [plainContent, setPlainContent] = useState('');
  const [initialRichDoc, setInitialRichDoc] = useState<BulletinRichDoc>(() =>
    plainTextToRichDoc('')
  );
  const [docSeedKey, setDocSeedKey] = useState('init');
  const richEditorRef = useRef<HTMLDivElement | null>(null);

  const [category, setCategory] = useState('社内連絡');
  const [isPinned, setIsPinned] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<OfficeBulletinItem | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const unreadCount = useMemo(
    () => bulletins.filter((b) => b.isUnread).length,
    [bulletins]
  );

  const filteredBulletins = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bulletins.filter((item) => {
      if (filterMode === 'UNREAD') {
        if (!item.isUnread) return false;
      } else if (filterMode !== 'ALL') {
        if (item.category !== filterMode) return false;
      }
      if (q) {
        return (
          item.title.toLowerCase().includes(q) ||
          item.content.toLowerCase().includes(q) ||
          item.authorName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [bulletins, filterMode, searchQuery]);

  // Active item shown in the right-hand reading pane on PC
  const activePcBulletin = useMemo(() => {
    if (filteredBulletins.length === 0) return null;
    if (selectedBulletinId) {
      const exact = filteredBulletins.find((b) => b.id === selectedBulletinId);
      if (exact) return exact;
    }
    return filteredBulletins[0];
  }, [filteredBulletins, selectedBulletinId]);

  // If caller navigated from SlimPinnedNoticeBar on Mobile, open that item's sheet
  useEffect(() => {
    if (isMobile && selectedBulletinId) {
      const target = bulletins.find((b) => b.id === selectedBulletinId);
      if (target) {
        setMobileSheetItem(target);
        if (target.isUnread) {
          onMarkRead(target.id);
        }
      }
    }
  }, [isMobile, selectedBulletinId, bulletins, onMarkRead]);

  // On PC, automatically mark the currently displayed article read after a brief reading dwell (450ms)
  useEffect(() => {
    if (isMobile || !activePcBulletin || !activePcBulletin.isUnread) return;
    const timer = window.setTimeout(() => {
      onMarkRead(activePcBulletin.id);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [isMobile, activePcBulletin, onMarkRead]);

  const canModifyBulletin = (item: OfficeBulletinItem): boolean => {
    if (isManagement) return true;
    return canPostBulletin && item.authorId === currentUserId;
  };

  const handleSelectRow = (item: OfficeBulletinItem) => {
    onSelectBulletinId(item.id);
    if (item.isUnread) {
      onMarkRead(item.id);
    }
    if (isMobile) {
      setMobileSheetItem(item);
    }
  };

  const openCreate = () => {
    setEditingItem(null);
    setTitle('');
    setContentFormat('RICH');
    setPlainContent('');
    setInitialRichDoc(plainTextToRichDoc(''));
    setDocSeedKey(`create_${Date.now()}`);
    setCategory('社内連絡');
    setIsPinned(false);
    setFormError('');
    setEditorOpen(true);
  };

  const openEdit = (item: OfficeBulletinItem) => {
    setMobileSheetItem(null);
    setEditingItem(item);
    setTitle(item.title);
    const resolvedFmt =
      item.contentFormat === 'RICH' && item.richContentJson
        ? 'RICH'
        : item.contentFormat === 'PLAIN'
          ? 'PLAIN'
          : 'RICH';
    setContentFormat(resolvedFmt);
    setPlainContent(item.content || '');
    setInitialRichDoc(parseStoredRichDoc(item.richContentJson, item.content));
    setDocSeedKey(`edit_${item.id}_${Date.now()}`);
    setCategory(item.category || '社内連絡');
    setIsPinned(item.isPinned);
    setFormError('');
    setEditorOpen(true);
  };

  const handleSwitchFormat = (nextFormat: 'RICH' | 'PLAIN') => {
    if (nextFormat === contentFormat) return;
    if (nextFormat === 'PLAIN') {
      if (richEditorRef.current) {
        const doc = domToRichDoc(richEditorRef.current);
        setPlainContent(richDocToPlainText(doc));
      }
      setContentFormat('PLAIN');
    } else {
      const doc = plainTextToRichDoc(plainContent);
      setInitialRichDoc(doc);
      setDocSeedKey(`switch_rich_${Date.now()}`);
      setContentFormat('RICH');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!title.trim()) {
      setFormError('件名を入力してください。');
      return;
    }

    let richDocPayload: BulletinRichDoc | undefined;
    let contentPayload = plainContent.trim();

    if (contentFormat === 'RICH') {
      if (!richEditorRef.current) {
        setFormError('書式エディタの読み込みに失敗しました。');
        return;
      }
      richDocPayload = domToRichDoc(richEditorRef.current);
      const extractedPlain = richDocToPlainText(richDocPayload);
      const hasHr = richDocPayload.blocks.some((b) => b.type === 'hr');
      if (!extractedPlain && !hasHr) {
        setFormError('本文を入力してください。');
        return;
      }
      contentPayload = extractedPlain;
    } else if (!contentPayload) {
      setFormError('本文を入力してください。');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/office-bulletins', {
        method: editingItem ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(editingItem
            ? {
                id: editingItem.id,
                expectedUpdatedAt: editingItem.updatedAt,
              }
            : {}),
          title: title.trim(),
          contentFormat,
          content: contentPayload,
          ...(contentFormat === 'RICH' ? { richDoc: richDocPayload } : {}),
          category,
          isPinned,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || '掲示の保存に失敗しました。');
        return;
      }
      setEditorOpen(false);
      if (data.bulletin?.id) {
        onSelectBulletinId(data.bulletin.id);
      }
      onToast(
        editingItem
          ? `掲示「${title.trim()}」を更新しました。`
          : `掲示「${title.trim()}」を投稿しました。`
      );
      onChanged();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleteError('');
    setDeleting(true);
    try {
      const res = await fetch(
        `/api/office-bulletins?id=${encodeURIComponent(deleteTarget.id)}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) {
        setDeleteError(data.error || '掲示の削除に失敗しました。');
        return;
      }
      const deletedTitle = deleteTarget.title;
      setDeleteTarget(null);
      setDeleteError('');
      setMobileSheetItem(null);
      if (selectedBulletinId === deleteTarget.id) {
        onSelectBulletinId(null);
      }
      onToast(`掲示「${deletedTitle}」を削除しました。`);
      onChanged();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section
      aria-label="社内掲示板"
      className="overflow-hidden rounded-2xl border border-slate-200/75 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.02)]"
    >
      {/* Top Filter & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/70 bg-[#F9FBFE] px-3.5 py-3 sm:px-5">
        {/* Left: Minimalist Filter Controls */}
        {isMobile ? (
          <div className="flex w-full items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-sm">
              <button
                type="button"
                onClick={() => setFilterMode('ALL')}
                className={`rounded-lg px-3 py-1.5 font-bold transition-colors whitespace-nowrap ${
                  filterMode === 'ALL'
                    ? 'bg-indigo-50 text-indigo-700'
                    : 'text-slate-600'
                }`}
              >
                すべて
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('UNREAD')}
                className={`rounded-lg px-3 py-1.5 font-bold transition-colors whitespace-nowrap tabular-nums ${
                  filterMode === 'UNREAD'
                    ? 'bg-indigo-50 text-indigo-700'
                    : 'text-slate-600'
                }`}
              >
                未読{unreadCount > 0 ? ` (${unreadCount})` : ''}
              </button>
            </div>

            <select
              aria-label="カテゴリ絞り込み"
              value={
                filterMode === 'ALL' || filterMode === 'UNREAD'
                  ? ''
                  : filterMode
              }
              onChange={(e) => setFilterMode(e.target.value || 'ALL')}
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[15px] font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">全カテゴリ</option>
              {BULLETIN_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.key}
                </option>
              ))}
            </select>

            {canPostBulletin && (
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50/90 px-3.5 py-2 text-[15px] font-bold text-indigo-700 shadow-2xs active:bg-indigo-100 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>投稿</span>
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="掲示の絞り込み"
                className="flex flex-wrap items-center gap-1"
              >
                <button
                  type="button"
                  onClick={() => setFilterMode('ALL')}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap tabular-nums ${
                    filterMode === 'ALL'
                      ? 'border-indigo-200 bg-indigo-50 text-indigo-700 shadow-2xs'
                      : 'border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  すべて（{bulletins.length}）
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('UNREAD')}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap tabular-nums ${
                    filterMode === 'UNREAD'
                      ? 'border-indigo-200 bg-indigo-50 text-indigo-700 shadow-2xs'
                      : 'border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      unreadCount > 0 ? 'bg-indigo-500' : 'bg-slate-300'
                    }`}
                    aria-hidden="true"
                  />
                  <span>未読のみ（{unreadCount}）</span>
                </button>

                <span
                  className="mx-1 hidden h-4 w-px bg-slate-200 xl:inline-block"
                  aria-hidden="true"
                />

                {BULLETIN_CATEGORIES.map((cat) => (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() =>
                      setFilterMode((prev) =>
                        prev === cat.key ? 'ALL' : cat.key
                      )
                    }
                    className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                      filterMode === cat.key
                        ? 'border-indigo-200 bg-indigo-50 text-indigo-700 shadow-2xs'
                        : 'border-slate-200/80 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {cat.key}
                  </button>
                ))}
              </div>

              <div className="relative min-w-[210px]">
                <Search
                  className="pointer-events-none absolute left-3 top-2 h-4 w-4 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="件名・本文・投稿者で検索..."
                  aria-label="掲示を検索"
                  className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-9 pr-3 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <CheckCheck className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  <span>すべて既読にする</span>
                </button>
              )}

              {canPostBulletin && (
                <button
                  type="button"
                  onClick={openCreate}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/90 px-4 py-2 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 transition-colors whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>掲示を書き込む</span>
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Main Content Area: Split-View on PC / Clean Minimalist List on Mobile */}
      {isMobile ? (
        <div className="divide-y divide-slate-100">
          {unreadCount > 0 && (
            <div className="flex items-center justify-between bg-[#FAFBFD] px-4 py-2 text-xs text-slate-500">
              <span className="font-semibold tabular-nums">
                未読のお知らせが {unreadCount} 件あります
              </span>
              <button
                type="button"
                onClick={onMarkAllRead}
                className="font-bold text-indigo-600 active:underline"
              >
                すべて既読
              </button>
            </div>
          )}

          {filteredBulletins.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
              <Inbox className="mb-2 h-8 w-8 text-slate-300" aria-hidden="true" />
              <p className="text-[15px] font-semibold text-slate-500">
                該当する掲示はありません。
              </p>
            </div>
          ) : (
            filteredBulletins.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectRow(item)}
                className="flex w-full flex-col gap-1.5 bg-white px-4 py-3.5 text-left active:bg-[#F4F7FF]"
              >
                <div className="flex items-center gap-2">
                  <span className="flex w-2.5 shrink-0 justify-center">
                    {item.isUnread && (
                      <span
                        className="h-2.5 w-2.5 rounded-full bg-indigo-500"
                        aria-label="未読"
                      />
                    )}
                  </span>
                  <span
                    className={`inline-flex w-[4.75rem] shrink-0 justify-center rounded border px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap ${getCategoryBadgeClass(
                      item.category
                    )}`}
                  >
                    {item.category}
                  </span>
                  {item.isPinned && (
                    <Pin
                      className="h-3.5 w-3.5 shrink-0 text-rose-500"
                      aria-label="上部固定"
                    />
                  )}
                  <span className="ml-auto text-xs font-medium text-slate-400 tabular-nums">
                    {formatCompactBulletinDate(item.createdAt)}
                  </span>
                </div>

                <div
                  className={`pl-4.5 text-[16px] leading-snug ${
                    item.isUnread
                      ? 'font-bold text-slate-800'
                      : 'font-medium text-slate-600'
                  }`}
                >
                  {item.title}
                </div>

                <div className="pl-4.5 text-xs font-medium text-slate-400">
                  {item.authorName}
                </div>
              </button>
            ))
          )}
        </div>
      ) : (
        /* PC 2-Column Split-View (`Master-Detail`) */
        <div className="grid min-h-[560px] grid-cols-1 lg:grid-cols-[390px_minmax(0,1fr)] xl:grid-cols-[430px_minmax(0,1fr)]">
          {/* Left Column: Calm, Ruler-Aligned Article List */}
          <div
            role="region"
            aria-label="掲示一覧"
            className="max-h-[calc(100dvh-230px)] min-h-[520px] overflow-y-auto border-b border-slate-200/75 bg-[#FCFDFF] divide-y divide-slate-200/60 lg:border-b-0 lg:border-r"
          >
            {filteredBulletins.length === 0 ? (
              <div className="flex h-full min-h-[320px] flex-col items-center justify-center px-6 text-center">
                <Inbox
                  className="mb-2.5 h-9 w-9 text-slate-300"
                  aria-hidden="true"
                />
                <p className="text-sm font-bold text-slate-500">
                  条件に一致する掲示はありません
                </p>
                {filterMode !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterMode('ALL');
                      setSearchQuery('');
                    }}
                    className="mt-3 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-50/60"
                  >
                    すべての掲示を表示
                  </button>
                )}
              </div>
            ) : (
              filteredBulletins.map((item) => {
                const isSelected = activePcBulletin?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectRow(item)}
                    aria-current={isSelected ? 'true' : undefined}
                    className={`flex w-full flex-col gap-1.5 border-l-[3px] px-4 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500/70 ${
                      isSelected
                        ? 'border-l-indigo-500 bg-[#F3F7FF]'
                        : 'border-l-transparent bg-white hover:bg-[#F8FAFF]'
                    }`}
                  >
                    {/* Row Line 1: Fixed Dot Slot + 1 Category Badge + Quiet Pin Icon + Date */}
                    <div className="flex items-center gap-2">
                      <span className="flex w-2.5 shrink-0 justify-center">
                        {item.isUnread && (
                          <span
                            className="h-2 w-2 rounded-full bg-indigo-500"
                            title="未読"
                          >
                            <span className="sr-only">未読</span>
                          </span>
                        )}
                      </span>

                      <span
                        className={`inline-flex w-[4.75rem] shrink-0 justify-center rounded border px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${getCategoryBadgeClass(
                          item.category
                        )}`}
                      >
                        {item.category}
                      </span>

                      {item.isPinned && (
                        <span
                          title="上部固定"
                          className="inline-flex items-center text-rose-500"
                        >
                          <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="sr-only">上部固定</span>
                        </span>
                      )}

                      <span className="ml-auto text-xs font-medium text-slate-400 tabular-nums">
                        {formatCompactBulletinDate(item.createdAt)}
                      </span>
                    </div>

                    {/* Row Line 2: Clean Title Aligned Under Category */}
                    <div
                      className={`pl-[1.125rem] text-[14.5px] leading-snug line-clamp-2 ${
                        item.isUnread
                          ? 'font-bold text-slate-800'
                          : isSelected
                            ? 'font-bold text-slate-700'
                            : 'font-medium text-slate-600'
                      }`}
                    >
                      {item.title}
                    </div>

                    {/* Row Line 3: Quiet Author Name */}
                    <div className="pl-[1.125rem] text-xs font-medium text-slate-400">
                      {item.authorName}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Right Column: Direct Reading Pane (Zero Popup Needed) */}
          <div
            role="region"
            aria-label="掲示本文"
            className="max-h-[calc(100dvh-230px)] min-h-[520px] overflow-y-auto bg-white p-6 sm:p-8"
          >
            {!activePcBulletin ? (
              <div className="flex h-full min-h-[380px] flex-col items-center justify-center text-center">
                <Megaphone
                  className="mb-3 h-10 w-10 text-slate-200"
                  aria-hidden="true"
                />
                <p className="text-base font-semibold text-slate-400">
                  左の一覧から掲示を選択すると、ここに本文が表示されます。
                </p>
              </div>
            ) : (
              <article className="mx-auto max-w-4xl">
                {/* Article Meta & Management Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-lg border px-2.5 py-0.5 text-xs font-bold ${getCategoryBadgeClass(
                        activePcBulletin.category
                      )}`}
                    >
                      {activePcBulletin.category}
                    </span>

                    {activePcBulletin.isPinned && (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-bold text-rose-700">
                        <Pin className="h-3 w-3" aria-hidden="true" />
                        <span>上部固定</span>
                      </span>
                    )}
                  </div>

                  {canModifyBulletin(activePcBulletin) && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEdit(activePcBulletin)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/90 px-3.5 py-1.5 text-xs font-bold text-indigo-700 hover:border-indigo-300 hover:bg-indigo-100/80 transition-colors"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>編集する</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteError('');
                          setDeleteTarget(activePcBulletin);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/90 px-3.5 py-1.5 text-xs font-bold text-rose-700 hover:border-rose-300 hover:bg-rose-100/80 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>削除</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Article Title */}
                <h2 className="mt-3.5 text-xl font-bold leading-snug text-slate-800 sm:text-[22px]">
                  {activePcBulletin.title}
                </h2>

                {/* Calm Author & Date Bar */}
                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-slate-200/80 pb-4 text-xs font-medium text-slate-500 tabular-nums sm:text-sm">
                  <span>
                    投稿者:{' '}
                    <strong className="font-semibold text-slate-700">
                      {activePcBulletin.authorName}
                    </strong>
                  </span>
                  <span>
                    投稿日時: {formatTimestampJst(activePcBulletin.createdAt)}
                  </span>
                  {activePcBulletin.updatedAt !== activePcBulletin.createdAt && (
                    <span className="text-slate-400">
                      最終更新: {formatTimestampJst(activePcBulletin.updatedAt)}（
                      {activePcBulletin.updatedByName ||
                        activePcBulletin.authorName}
                      ）
                    </span>
                  )}
                </div>

                {/* Generous Body Content */}
                <div className="mt-6 pb-6">
                  {activePcBulletin.contentFormat === 'RICH' &&
                  activePcBulletin.richContentJson ? (
                    <BulletinRichViewer
                      richContentJson={activePcBulletin.richContentJson}
                      fallbackPlain={activePcBulletin.content}
                    />
                  ) : (
                    <div className="text-[15.5px] leading-relaxed text-slate-700 whitespace-pre-wrap break-words">
                      {renderSafeLinkedText(activePcBulletin.content)}
                    </div>
                  )}
                </div>
              </article>
            )}
          </div>
        </div>
      )}

      {/* Mobile Bottom-Sheet Reader */}
      <OfficeModalDialog
        open={Boolean(mobileSheetItem)}
        onClose={() => setMobileSheetItem(null)}
        title={mobileSheetItem?.title || '掲示詳細'}
        subtitle={
          mobileSheetItem
            ? `${mobileSheetItem.authorName} • ${formatTimestampJst(
                mobileSheetItem.createdAt
              )}`
            : undefined
        }
        mobileSheet={true}
        maxWidthClass="w-[min(94vw,48rem)]"
      >
        {mobileSheetItem && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-lg border px-2.5 py-0.5 text-xs font-bold ${getCategoryBadgeClass(
                  mobileSheetItem.category
                )}`}
              >
                {mobileSheetItem.category}
              </span>
              {mobileSheetItem.isPinned && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-bold text-rose-700">
                  <Pin className="h-3 w-3" aria-hidden="true" />
                  <span>上部固定</span>
                </span>
              )}
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-[#FCFDFF] p-4">
              {mobileSheetItem.contentFormat === 'RICH' &&
              mobileSheetItem.richContentJson ? (
                <BulletinRichViewer
                  richContentJson={mobileSheetItem.richContentJson}
                  fallbackPlain={mobileSheetItem.content}
                />
              ) : (
                <div className="text-[16px] leading-relaxed text-slate-700 whitespace-pre-wrap break-words">
                  {renderSafeLinkedText(mobileSheetItem.content)}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              {canModifyBulletin(mobileSheetItem) ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEdit(mobileSheetItem)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/90 px-4 py-2 text-[15px] font-bold text-indigo-700"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    <span>編集</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError('');
                      setDeleteTarget(mobileSheetItem);
                    }}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/90 px-4 py-2 text-[15px] font-bold text-rose-700"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    <span>削除</span>
                  </button>
                </div>
              ) : (
                <div />
              )}

              <button
                type="button"
                onClick={() => setMobileSheetItem(null)}
                className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-5 py-2 text-[15px] font-bold text-slate-700"
              >
                閉じる
              </button>
            </div>
          </div>
        )}
      </OfficeModalDialog>

      {/* Create / Edit Bulletin Modal with 書式編集 */}
      <OfficeModalDialog
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingItem ? '掲示を編集' : '掲示を書き込む（新規投稿）'}
        subtitle="社内ポータルを利用するメンバー全員に表示されます。"
        mobileSheet={isMobile}
        lightDismiss={false}
        maxWidthClass="w-[min(95vw,50rem)]"
      >
        <form onSubmit={handleSave} noValidate className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-semibold text-rose-700"
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="bulletin-category"
                className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700"
              >
                <span>カテゴリ</span>
                <span className="rounded bg-rose-100 px-1.5 py-0.5 text-xs font-semibold text-rose-700">
                  必須
                </span>
              </label>
              <select
                id="bulletin-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none sm:text-[15px]"
              >
                {BULLETIN_CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.key}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end">
              <label className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-[#F9FBFE] px-3.5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={isPinned}
                  onChange={(e) => setIsPinned(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 accent-indigo-600"
                />
                <Pin className="h-4 w-4 text-rose-500" aria-hidden="true" />
                <span>掲示板の最上部に固定表示する</span>
              </label>
            </div>
          </div>

          <div>
            <label
              htmlFor="bulletin-title"
              className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700"
            >
              <span>件名</span>
              <span className="rounded bg-rose-100 px-1.5 py-0.5 text-xs font-semibold text-rose-700">
                必須
              </span>
            </label>
            <input
              id="bulletin-title"
              type="text"
              required
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例: 【重要】年末調整書類の提出期限について"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-700 focus:border-indigo-500 focus:outline-none sm:text-[15px]"
            />
          </div>

          {/* 本文 + 書式編集 / テキスト編集 切替 */}
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-700">
                <span>本文</span>
                <span className="rounded bg-rose-100 px-1.5 py-0.5 text-xs font-semibold text-rose-700">
                  必須
                </span>
              </div>

              <div
                role="group"
                aria-label="本文の入力形式"
                className="inline-flex items-center rounded-xl border border-slate-200/90 bg-[#F9FBFE] p-0.5 text-sm"
              >
                <button
                  type="button"
                  onClick={() => handleSwitchFormat('RICH')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-bold transition-all ${
                    contentFormat === 'RICH'
                      ? 'border border-indigo-200/80 bg-white text-indigo-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-800'
                  }`}
                >
                  <Type className="h-4 w-4" aria-hidden="true" />
                  <span>書式編集</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchFormat('PLAIN')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-bold transition-all ${
                    contentFormat === 'PLAIN'
                      ? 'border border-indigo-200/80 bg-white text-indigo-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-800'
                  }`}
                >
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  <span>テキスト編集</span>
                </button>
              </div>
            </div>

            {contentFormat === 'RICH' ? (
              <BulletinRichEditor
                editorRef={richEditorRef}
                initialDoc={initialRichDoc}
                docSeedKey={docSeedKey}
              />
            ) : (
              <textarea
                id="bulletin-content"
                rows={7}
                maxLength={5000}
                value={plainContent}
                onChange={(e) => setPlainContent(e.target.value)}
                placeholder="お知らせの詳細内容を入力してください（URLを入力すると自動でリンクになります）"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base leading-relaxed text-slate-700 focus:border-indigo-500 focus:outline-none"
              />
            )}
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setEditorOpen(false)}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl border border-indigo-200 bg-indigo-50/90 px-5 py-2.5 text-sm font-bold text-indigo-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-100/80 disabled:opacity-50 transition-colors"
            >
              {saving
                ? '保存中...'
                : editingItem
                  ? '変更を保存'
                  : '投稿する'}
            </button>
          </div>
        </form>
      </OfficeModalDialog>

      {/* Delete Bulletin Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteError('');
        }}
        title="掲示の削除確認"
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
              onClick={handleDelete}
              className="rounded-xl border border-rose-200 bg-rose-50/90 px-4 py-2 text-sm font-bold text-rose-700 shadow-2xs hover:border-rose-300 hover:bg-rose-100/80"
            >
              {deleting ? '削除中...' : '削除する'}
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
            <p className="text-base text-slate-700">
              掲示「
              <strong className="font-bold text-slate-800">
                {deleteTarget.title}
              </strong>
              」を削除しますか？この操作は元に戻せません。
            </p>
          </div>
        )}
      </ConfirmDialog>
    </section>
  );
}
