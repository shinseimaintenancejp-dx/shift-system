'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export type WriteStatus = 'IDLE' | 'SAVING' | 'SAVED' | 'ERROR';

export interface WriteTrackerState {
  status: WriteStatus;
  lastSavedAt: Date | null;
  errorMessage: string | null;
  canRetry: boolean;
  retryLastFailed: () => Promise<void>;
  resetTracker: () => void;
  beginWrite: () => void;
  markWriteSaved: () => void;
  markWriteError: (message: string, retryFn?: () => Promise<void>) => void;
}

/**
 * Tracks real DB write operations in 下書き / 調整中:
 *  - Shows genuine save progress & completion time
 *  - Captures network/server failures with one-click retry instead of alert()
 *  - Registers browser `beforeunload` warning ONLY when a write is in-flight or failed
 */
export function useWriteTracker(): WriteTrackerState {
  const [status, setStatus] = useState<WriteStatus>('IDLE');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const inFlightRef = useRef(0);
  const retryFnRef = useRef<(() => Promise<void>) | null>(null);
  const [canRetry, setCanRetry] = useState(false);

  const beginWrite = useCallback(() => {
    inFlightRef.current += 1;
    setErrorMessage(null);
    setStatus('SAVING');
  }, []);

  const markWriteSaved = useCallback(() => {
    inFlightRef.current = Math.max(0, inFlightRef.current - 1);
    retryFnRef.current = null;
    setCanRetry(false);
    setErrorMessage(null);
    setLastSavedAt(new Date());
    setStatus(inFlightRef.current > 0 ? 'SAVING' : 'SAVED');
  }, []);

  const markWriteError = useCallback(
    (message: string, retryFn?: () => Promise<void>) => {
      inFlightRef.current = Math.max(0, inFlightRef.current - 1);
      retryFnRef.current = retryFn ?? null;
      setCanRetry(Boolean(retryFn));
      setErrorMessage(message);
      setStatus('ERROR');
    },
    []
  );

  const retryLastFailed = useCallback(async () => {
    const fn = retryFnRef.current;
    if (!fn) return;
    retryFnRef.current = null;
    setCanRetry(false);
    await fn();
  }, []);

  const resetTracker = useCallback(() => {
    inFlightRef.current = 0;
    retryFnRef.current = null;
    setCanRetry(false);
    setErrorMessage(null);
    setStatus('IDLE');
  }, []);

  // Warn before closing tab ONLY when a request is still in-flight or the last write failed
  useEffect(() => {
    if (status !== 'SAVING' && status !== 'ERROR') return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [status]);

  return {
    status,
    lastSavedAt,
    errorMessage,
    canRetry,
    retryLastFailed,
    resetTracker,
    beginWrite,
    markWriteSaved,
    markWriteError,
  };
}
