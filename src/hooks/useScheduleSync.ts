'use client';

import { useEffect, MutableRefObject } from 'react';
import {
  ActiveEditor,
  ParticipantSummaryClient,
  SyncResponse,
} from '@/types/schedule';

const SYNC_INTERVAL_MS = 5000;

interface UseScheduleSyncParams {
  enabled: boolean;
  scheduleId: string | undefined;
  weekStartDate: string | undefined;
  expectedStatus: 'DRAFT' | 'ADJUSTING' | undefined;
  revisionRef: MutableRefObject<number>;
  notifiedRevisionRef: MutableRefObject<number>;
  interactingRef: MutableRefObject<boolean>;
  setActiveEditors: (editors: ActiveEditor[]) => void;
  setLiveParticipants: (
    participants: ParticipantSummaryClient[] | null
  ) => void;
  setPendingRemoteUpdate: (pending: boolean) => void;
  showRemoteToast: (msg: string) => void;
  reloadSchedule: (
    weekStartDate?: string,
    opts?: { silent?: boolean }
  ) => Promise<void>;
}

/**
 * Real-time 5s sync + online presence heartbeat for BOTH 調整中 (participants) and 下書き (creators).
 */
export function useScheduleSync({
  enabled,
  scheduleId,
  weekStartDate,
  expectedStatus,
  revisionRef,
  notifiedRevisionRef,
  interactingRef,
  setActiveEditors,
  setLiveParticipants,
  setPendingRemoteUpdate,
  showRemoteToast,
  reloadSchedule,
}: UseScheduleSyncParams): void {
  useEffect(() => {
    if (!enabled || !scheduleId || !weekStartDate || !expectedStatus) {
      setActiveEditors([]);
      setLiveParticipants(null);
      return;
    }

    let cancelled = false;
    let inFlight = false;

    const isBusy = () =>
      interactingRef.current ||
      document.activeElement instanceof HTMLSelectElement ||
      Boolean(document.querySelector('[data-shift-combobox-open="true"]'));

    const tick = async () => {
      if (cancelled || inFlight || document.hidden) return;
      inFlight = true;
      try {
        const res = await fetch('/api/schedules', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'sync',
            scheduleId,
            sinceRevision: revisionRef.current,
          }),
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as SyncResponse;
        setActiveEditors(data.editors || []);
        if (Array.isArray(data.participants)) {
          setLiveParticipants(data.participants);
        }

        if (data.status === 'DELETED') {
          showRemoteToast(
            `${data.statusChangedByName || '管理者'}さんにより、この週間シフト表は削除されました。`
          );
          await reloadSchedule(undefined, { silent: true });
          return;
        }

        if (data.removedFromSession) {
          showRemoteToast(
            '調整セッションから解除されたため、閲覧モード（公開中）へ戻りました。'
          );
          await reloadSchedule(weekStartDate, { silent: true });
          return;
        }

        if (data.status !== expectedStatus) {
          showRemoteToast(
            data.status === 'PUBLISHED'
              ? `${data.statusChangedByName || '他の担当者'}さんがシフトを公開しました（編集モードを終了しました）。`
              : 'シフト表の状態が変更されました。'
          );
          await reloadSchedule(weekStartDate, { silent: true });
          return;
        }

        if (data.revision > revisionRef.current) {
          if (data.revision > notifiedRevisionRef.current) {
            notifiedRevisionRef.current = data.revision;
            const edits = data.edits || [];
            if (edits.length > 0) {
              const latest = edits[edits.length - 1];
              showRemoteToast(
                `🔄 ${latest.userName}さんが ${latest.employeeName} のシフトを更新しました${
                  edits.length > 1 ? `（ほか${edits.length - 1}件）` : ''
                }`
              );
            }
          }
          if (isBusy()) {
            setPendingRemoteUpdate(true);
          } else {
            await reloadSchedule(weekStartDate, { silent: true });
          }
        }
      } catch {
        // Network hiccup: retry on next tick
      } finally {
        inFlight = false;
      }
    };

    tick();
    const timer = window.setInterval(tick, SYNC_INTERVAL_MS);
    const onVisibility = () => {
      if (!document.hidden) tick();
    };
    const leave = () => {
      navigator.sendBeacon?.(
        '/api/schedules',
        new Blob(
          [JSON.stringify({ action: 'presence_leave', scheduleId })],
          { type: 'application/json' }
        )
      );
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', leave);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, [
    enabled,
    scheduleId,
    weekStartDate,
    expectedStatus,
    revisionRef,
    notifiedRevisionRef,
    interactingRef,
    setActiveEditors,
    setLiveParticipants,
    setPendingRemoteUpdate,
    showRemoteToast,
    reloadSchedule,
  ]);
}
