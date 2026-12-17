// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useReleaseMedia — a `<video>` or `<audio>` that leaves the screen lets go of
 * its file (doc 174 §6).
 *
 * Unmounting an element does not always stop its fetch at once: Chromium can
 * keep the range stream on a 2.8 GB file open until the element is collected.
 * Pausing, dropping the source and calling `load()` ends it now, the way the
 * spec says an element is emptied.
 *
 * 🚨 Only an element that LEFT the document is emptied. The cleanup also runs
 * while the element stays on screen: StrictMode's double effect in dev, a
 * Fast Refresh pass, a change of `src`. React still believes `src` is set and
 * never writes it back, so emptying a live element left a player with no file
 * whose play button did nothing, without a single error (2026-11-04).
 *
 * @module components/widgets/explorer/useReleaseMedia
 */
import { useEffect, type RefObject } from 'react';

export function useReleaseMedia(ref: RefObject<HTMLMediaElement | null>, src: string | null): void {
  useEffect(() => {
    const el = ref.current;
    return () => {
      // Still in the document: it is the one on screen, not one to release.
      if (!el || el.isConnected) return;
      try {
        el.pause();
        el.removeAttribute('src');
        el.load();
      } catch (err) {
        // jsdom has no media pipeline; a real element never throws here.
        console.warn('[Explorer] media element not released:', err);
      }
    };
  }, [ref, src]);
}
