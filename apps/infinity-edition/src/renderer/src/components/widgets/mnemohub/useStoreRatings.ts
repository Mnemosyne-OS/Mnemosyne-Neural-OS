// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useStoreRatings — the store's averages read from the gate (doc 70).
 *
 * Keyed by catalog id. An app absent from the map has no vote, and its card
 * prints no stars at all, never a zero. Extracted from MnemohubWidget.
 *
 * @module mnemohub/useStoreRatings
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppItem } from './appCatalog';

type Rating = { avg: number; count: number };

export function useStoreRatings(): {
  /** The card's view of an app: the gate's average, or no stars at all. */
  withRating: (app: AppItem) => AppItem;
  /** Lay a fresh vote's aggregate over the map (the dialog's answer). */
  setRating: (id: string, rating: Rating) => void;
} {
  const [ratings, setRatings] = useState<Record<string, Rating>>({});
  const alive = useRef(true);

  const loadRatings = useCallback(async () => {
    try {
      const res = await window.mnemo.feedback.appRatings();
      if (!alive.current) return;
      if (res.success && res.data) setRatings(res.data.ratings);
      else console.warn('[MnemoHub] ratings unavailable, cards show none:', res.error);
    } catch (err) {
      console.warn('[MnemoHub] ratings request failed, cards show none:', err);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void loadRatings();
    return () => { alive.current = false; };
  }, [loadRatings]);

  /**
   * The catalog may still carry an old seed `rating`, which nobody voted for,
   * so it is stripped rather than shown.
   */
  const withRating = useCallback((app: AppItem): AppItem => {
    const r = ratings[app.id];
    if (r) return { ...app, rating: r.avg, ratingCount: r.count };
    if (app.rating === undefined && app.ratingCount === undefined) return app;
    const { rating: _seed, ratingCount: _seedCount, ...rest } = app;
    return rest;
  }, [ratings]);

  const setRating = useCallback((id: string, rating: Rating) => {
    setRatings(prev => ({ ...prev, [id]: rating }));
  }, []);

  return { withRating, setRating };
}
