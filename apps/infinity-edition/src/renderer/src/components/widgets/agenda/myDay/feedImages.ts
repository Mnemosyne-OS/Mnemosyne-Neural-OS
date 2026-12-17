// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * feedImages — the pictures of the My Day articles (doc 282 §19), asked of
 * main only for the rows on screen, at most 8 per call, one call at a time,
 * and kept for the session so reopening the screen asks nothing again.
 *
 * The window cannot load a remote image (the app's CSP): main fetches the
 * bytes and answers data URLs (`myDay:feedImages`). A picture that did not
 * come is remembered as missing and its box disappears; it is not asked again
 * before the app restarts.
 *
 * @module widgets/agenda/myDay/feedImages
 */
import { useEffect, useState } from 'react';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';

/** Per call, as main's bound (REMOTE_IMAGES_PER_CALL). */
const PER_CALL = 8;
/** Pictures kept in memory; the oldest leave first. */
const CACHE_MAX = 300;

/** url → data URL, or null when it did not come. */
const cache = new Map<string, string | null>();
const waiting = new Set<string>();
const listeners = new Map<string, Set<() => void>>();
let running = false;

function remember(url: string, value: string | null): void {
  cache.delete(url);
  cache.set(url, value);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
  for (const fn of listeners.get(url) ?? []) fn();
}

async function drain(): Promise<void> {
  if (running) return;
  running = true;
  try {
    while (waiting.size > 0) {
      const batch = [...waiting].slice(0, PER_CALL);
      for (const u of batch) waiting.delete(u);
      try {
        const res = await withIpcTimeout(window.mnemo.myDay.feedImages(batch), 'myDay.feedImages');
        const images = res?.success ? res.data?.images ?? {} : {};
        if (!res?.success) console.warn('[MY-DAY] pictures not read:', res?.error ?? 'NO_ANSWER');
        for (const u of batch) remember(u, images[u] ?? null);
      } catch (err) {
        console.warn('[MY-DAY] pictures not read:', err instanceof Error ? err.message : err);
        for (const u of batch) remember(u, null);
      }
    }
  } finally {
    running = false;
  }
}

/** The picture of an article: undefined while it comes, null when it did not, else a data URL. */
export function useFeedImage(url: string | undefined): string | null | undefined {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!url) return undefined;
    const fn = () => bump((n) => n + 1);
    const known = listeners.get(url);
    const set = known ?? new Set<() => void>();
    if (!known) listeners.set(url, set);
    set.add(fn);
    // Started after this commit's other rows have asked too, so the first call carries up to 8.
    if (!cache.has(url) && !waiting.has(url)) { waiting.add(url); queueMicrotask(() => { void drain(); }); }
    return () => {
      set.delete(fn);
      if (set.size === 0) listeners.delete(url);
    };
  }, [url]);
  if (!url) return null;
  // The cache never stores undefined: a missing entry reads as « still coming ».
  return cache.get(url);
}

export function resetFeedImagesForTests(): void {
  cache.clear();
  waiting.clear();
  listeners.clear();
  running = false;
}
