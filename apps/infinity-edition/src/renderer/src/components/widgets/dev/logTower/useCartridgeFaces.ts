// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCartridgeFaces — the installed cartridges, as the Log viewer needs them:
 * a name and an icon to draw, and the ids and names that let a journal line be
 * given to one of them.
 *
 * Read once when the viewer opens. A failed read leaves the map empty: a
 * cartridge is then shown under the last segment of its id with the 🧩 glyph,
 * which is less, and still true.
 *
 * @module components/widgets/dev/logTower/useCartridgeFaces
 */
import { useEffect, useMemo, useState } from 'react';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
// The ONE rule for what a cartridge is called (displayName, then its last
// segment). Imported from its own module, not through intentCatalogue: that
// file drags the seven languages of search vocabulary behind it.
import { cartridgeName } from '../../../../../../shared/plugins/cartridgeName';
import type { AttributionContext } from '../../../../lib/logTower/logSource';
import type { CartridgeFace } from '../../../../lib/logTower/sourceFace';

/** One row of `plugins.getInstalled()`, narrowed to what is read here. */
interface InstalledRow {
  id?: unknown;
  name?: unknown;
  manifest?: Record<string, unknown>;
  /** Resolved by main from the manifest: the only icon the renderer may draw. */
  iconUrl?: unknown;
}

interface CartridgeIndex {
  faces: ReadonlyMap<string, CartridgeFace>;
  ctx: AttributionContext;
}

export interface CartridgeFaces extends CartridgeIndex {
  /**
   * The read is over, with a list or without one. The journal's hook holds the
   * lines it attributed before the list landed until this says there is nothing
   * more to wait for (useLogTower).
   */
  settled: boolean;
}

const EMPTY: CartridgeIndex = { faces: new Map(), ctx: {} };

/** Every name a window of this cartridge may be labelled with (an error boundary's label). */
function namesOf(row: InstalledRow, label: string): string[] {
  const names = [label];
  if (typeof row.name === 'string') names.push(row.name);
  const widgets = row.manifest?.widgets;
  if (Array.isArray(widgets)) {
    for (const w of widgets as Array<Record<string, unknown>>) {
      for (const field of [w?.name, w?.title, w?.id]) if (typeof field === 'string') names.push(field);
    }
  }
  return names;
}

function indexRows(rows: readonly InstalledRow[]): CartridgeIndex {
  const faces = new Map<string, CartridgeFace>();
  const cartridgeNames = new Map<string, string>();
  for (const row of rows) {
    const id = typeof row?.id === 'string' ? row.id : '';
    if (!id) continue;
    const name = cartridgeName(row.manifest, id);
    const iconUrl = typeof row.iconUrl === 'string' && row.iconUrl.startsWith('data:image/') ? row.iconUrl : undefined;
    faces.set(id, { name, ...(iconUrl ? { iconUrl } : {}) });
    for (const n of namesOf(row, name)) {
      const key = n.trim().toLowerCase();
      // First cartridge wins: two that share a window name cannot be told apart by it.
      if (key && !cartridgeNames.has(key)) cartridgeNames.set(key, id);
    }
  }
  return { faces, ctx: { cartridgeIds: new Set(faces.keys()), cartridgeNames } };
}

export function useCartridgeFaces(): CartridgeFaces {
  const [rows, setRows] = useState<readonly InstalledRow[] | null>(null);
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    let alive = true;
    withIpcTimeout(window.mnemo.plugins.getInstalled(), 'plugins.getInstalled')
      .then(res => {
        if (!alive) return;
        if (!res?.success) {
          console.warn('[DevLogs] installed cartridges unreadable:', res?.error ?? 'no reason given');
          return;
        }
        setRows((res.plugins ?? []) as InstalledRow[]);
      })
      .catch(err => {
        console.warn('[DevLogs] installed cartridges not read:', err);
      })
      // Read, refused or timed out: either way there is no list left to wait for.
      .finally(() => { if (alive) setSettled(true); });
    return () => { alive = false; };
  }, []);

  // Two memos on purpose: `ctx` keeps its identity when only `settled` flips,
  // and that identity is what tells the journal's hook the list has changed.
  const index = useMemo(() => (rows ? indexRows(rows) : EMPTY), [rows]);
  return useMemo(() => ({ ...index, settled }), [index, settled]);
}
