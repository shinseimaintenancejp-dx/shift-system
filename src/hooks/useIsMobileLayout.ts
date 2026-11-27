'use client';

import { useSyncExternalStore } from 'react';

/**
 * Matches smartphones in both portrait (<= 767px) and landscape
 * (coarse touch pointer with short height <= 500px, e.g. iPhone 844x390 / 932x430),
 * while keeping laptops, desktops, and large tablets on the PC layout.
 */
export const MOBILE_LAYOUT_MEDIA_QUERY =
  '(max-width: 767px), (pointer: coarse) and (max-height: 500px)';

function subscribeMobileMedia(callback: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mql = window.matchMedia(MOBILE_LAYOUT_MEDIA_QUERY);
  mql.addEventListener('change', callback);
  return () => {
    mql.removeEventListener('change', callback);
  };
}

function getMobileMediaSnapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(MOBILE_LAYOUT_MEDIA_QUERY).matches;
}

function getServerSnapshot(): boolean {
  return false;
}

export function isMobileViewportNow(): boolean {
  return getMobileMediaSnapshot();
}

export function useIsMobileLayout(): boolean {
  return useSyncExternalStore(
    subscribeMobileMedia,
    getMobileMediaSnapshot,
    getServerSnapshot
  );
}
