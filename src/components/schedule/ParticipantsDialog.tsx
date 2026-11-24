'use client';

import React, { useState } from 'react';
import { AlertTriangle, UserMinus, Users } from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import {
  formatDateTimeShortJa,
  formatRelativeJa,
  ParticipantSummaryClient,
} from '@/types/schedule';

interface ParticipantsDialogProps {
  open: boolean;
  onClose: () => void;
  participants: ParticipantSummaryClient[];
  currentUserId: string;
  canManageParticipants: boolean;
  staleEditorDays: number;
  autoRemoveEditorDays: number;
  onRemoveParticipant: (targetUserId: string) => Promise<void>;
}

export function ParticipantsDialog({
  open,
  onClose,
  participants,
  currentUserId,
  canManageParticipants,
  staleEditorDays,
  autoRemoveEditorDays,
  onRemoveParticipant,
}: ParticipantsDialogProps) {
  const [confirmingUserId, setConfirmingUserId] = useState<string | null>(null);
  const [removingUserId, setRemovingUserId] = useState<string | null>(null);

  const handleClose = () => {
    setConfirmingUserId(null);
    onClose();
  };

  const handleExecuteRemove = async (targetUserId: string) => {
    setRemovingUserId(targetUserId);
    try {
      await onRemoveParticipant(targetUserId);
      setConfirmingUserId(null);
    } finally {
      setRemovingUserId(null);
    }
  };

  return (
    <ConfirmDialog
      open={open}
      onClose={handleClose}
      title={`シフト調整の参加者一覧（${participants.length}名）`}
      tone="info"
      icon={<Users className="h-5 w-5" />}
      maxWidthClass="w-[min(95vw,46rem)]"
      footer={
        <button
          type="button"
          autoFocus
          onClick={handleClose}
          className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70"
        >
          閉じる
        </button>
      }
    >
      <div className="space-y-3">
        <p className="text-xs font-medium leading-relaxed text-slate-600">
          この週間シフト表は共通の調整データで編集されています。「公開確定」を押すと全員の変更がスタッフへ反映されます。
        </p>

        {participants.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 py-8 text-center text-sm font-medium text-slate-500">
            現在、調整中の参加者はいません。
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFC] text-slate-700">
                  <th className="px-3 py-2.5 font-extrabold whitespace-nowrap">
                    担当者
                  </th>
                  <th className="px-3 py-2.5 font-extrabold whitespace-nowrap">
                    状態
                  </th>
                  <th className="px-3 py-2.5 font-extrabold whitespace-nowrap">
                    調整開始
                  </th>
                  <th className="px-3 py-2.5 font-extrabold whitespace-nowrap">
                    最終操作
                  </th>
                  <th className="px-3 py-2.5 text-right font-extrabold whitespace-nowrap">
                    未公開の変更
                  </th>
                  {canManageParticipants && (
                    <th className="px-3 py-2.5 text-right font-extrabold whitespace-nowrap">
                      操作
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {participants.map((p) => {
                  const isMe = p.userId === currentUserId;
                  const isConfirming = confirmingUserId === p.userId;
                  const isRemoving = removingUserId === p.userId;

                  return (
                    <tr
                      key={p.userId}
                      className={p.isStale ? 'bg-amber-50/60' : 'hover:bg-slate-50'}
                    >
                      <td className="px-3 py-2.5 font-bold text-slate-900 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span>{p.userName}</span>
                          {isMe && (
                            <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[11px] font-extrabold text-indigo-800">
                              あなた
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {p.isOnline ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">
                              <span className="h-2 w-2 rounded-full bg-emerald-500" />
                              <span>オンライン</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                              <span className="h-2 w-2 rounded-full bg-slate-400" />
                              <span>オフライン</span>
                            </span>
                          )}
                          {p.isStale && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-extrabold text-amber-900">
                              <AlertTriangle className="h-3 w-3 text-amber-700" />
                              <span>放置</span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDateTimeShortJa(p.joinedAt)}
                      </td>
                      <td
                        className={`px-3 py-2.5 tabular-nums whitespace-nowrap ${
                          p.isStale
                            ? 'font-extrabold text-amber-800'
                            : 'font-medium text-slate-700'
                        }`}
                      >
                        {formatRelativeJa(p.lastActivityAt)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-extrabold text-indigo-700 tabular-nums whitespace-nowrap">
                        {p.changeCount}件
                      </td>
                      {canManageParticipants && (
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          {isMe ? (
                            <span className="text-xs text-slate-400">—</span>
                          ) : isConfirming ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isRemoving}
                                onClick={() => setConfirmingUserId(null)}
                                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                              >
                                キャンセル
                              </button>
                              <button
                                type="button"
                                disabled={isRemoving}
                                onClick={() => handleExecuteRemove(p.userId)}
                                className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 hover:border-rose-300 hover:bg-rose-100/80 disabled:opacity-50 transition-colors"
                              >
                                {isRemoving ? '解除中…' : '解除して戻す'}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmingUserId(p.userId)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-100 transition-colors"
                              title="この担当者を調整セッションから外し、この担当者のみの変更分を公開前の状態へ戻します"
                            >
                              <UserMinus className="h-3.5 w-3.5" />
                              <span>解除（変更を戻す）</span>
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-slate-600 tabular-nums">
          ※最終操作から <strong>{staleEditorDays}日以上</strong> 経過すると「放置」と表示され、
          <strong>{autoRemoveEditorDays}日以上</strong> 経過すると自動的にセッションから解除（その担当者の変更分のみ元に戻す）されます。
        </div>
      </div>
    </ConfirmDialog>
  );
}
