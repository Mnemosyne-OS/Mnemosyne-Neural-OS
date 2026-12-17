// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useFavorites — MnemoHub's local-only favorite apps (localStorage-backed).
 *
 * Favorites have no backend yet (doc 38 §10.4); they persist to
 * `mnemohub.favorites`. Extracted from MnemohubWidget.
 *
 * @module mnemohub/useFavorites
 */
import { useState, useEffect, useCallback } from 'react';
import type { AppItem } from './appCatalog';

export function useFavorites(): { favorites: Set<string>; toggleFavorite: (app: AppItem) => void } {
  const [favorites, setFavorites] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('mnemohub.favorites');
      return new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set<string>();
    }
  });

  // Persist favorites whenever they change.
  useEffect(() => {
    try {
      localStorage.setItem('mnemohub.favorites', JSON.stringify([...favorites]));
    } catch (err) {
      console.error('[MnemoHub] Could not persist favorites:', err);
    }
  }, [favorites]);

  const toggleFavorite = useCallback((app: AppItem) => {
    setFavorites(prev => {
      const next = new Set(prev);
      if (next.has(app.id)) next.delete(app.id); else next.add(app.id);
      return next;
    });
  }, []);

  return { favorites, toggleFavorite };
}
