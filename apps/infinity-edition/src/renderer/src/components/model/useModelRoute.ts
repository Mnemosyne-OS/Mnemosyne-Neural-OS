// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useModelRoute — the route the next model call takes, and whether it sees
 * images, read once when the surface mounts (doc 154 lots 7-8).
 *
 * `null` while reading, `'unread'` when it could not be read: three states,
 * never a guess.
 *
 * @module model/useModelRoute
 */
import { useEffect, useState } from 'react';
import type { LookRouteInfo } from '../screen/screenLookModel';
import { readRoute } from './modelCost';

/** The route, read once. */
export function useModelRoute(): LookRouteInfo | null | 'unread' {
  const [route, setRoute] = useState<LookRouteInfo | null | 'unread'>(null);
  useEffect(() => {
    let alive = true;
    readRoute().then((r) => { if (alive) setRoute(r); }).catch((err) => {
      console.warn('[useModelRoute] model route unreadable:', err instanceof Error ? err.message : err);
      if (alive) setRoute('unread');
    });
    return () => { alive = false; };
  }, []);
  return route;
}
