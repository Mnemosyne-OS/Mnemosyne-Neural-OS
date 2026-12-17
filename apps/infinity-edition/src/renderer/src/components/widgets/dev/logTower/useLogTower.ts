// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useLogTower — the journal, read once and then followed, as a TowerState.
 *
 * Seeds from main's ring buffer, then appends what `logs:entry` pushes. Lines
 * are taken in BATCHES: the old viewer set state once per line, and a vault
 * wave writes hundreds of lines a second, each one re-rendering two thousand
 * rows. One render per FLUSH_MS takes them all.
 *
 * @module components/widgets/dev/logTower/useLogTower
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import { clearedBefore, markCleared, onCleared } from '../../../../lib/logTower/clearMark';
import type { AttributionContext } from '../../../../lib/logTower/logSource';
import { emptyTower, ingest, type RawLogEntry, type TowerState } from '../../../../lib/logTower/towerState';

/** How long incoming lines wait for the render that takes them together. */
export const FLUSH_MS = 150;

export interface LogTowerFeed {
  tower: TowerState;
  /**
   * Whether the journal has ANSWERED. Without it an empty state is ambiguous:
   * a session with no line and a read that has not landed look identical, and
   * the distant view would print "0 errors" for the second one.
   */
  loaded: boolean;
  /** Why the first read failed, when it did. Live lines still arrive. */
  loadError: string | null;
  /**
   * Empties the view, the other open views with it, and keeps what was cleared
   * out of a view opened later (clearMark). The journal itself is untouched.
   */
  clear: () => void;
}

const sameLine = (e: RawLogEntry): string => `${e.ts}|${e.text}`;

/**
 * @param ctx        the installed cartridges, as far as they are known
 * @param ctxSettled whether that list has finished loading (or failed to)
 */
export function useLogTower(ctx: AttributionContext, ctxSettled = true): LogTowerFeed {
  const [tower, setTower] = useState<TowerState>(emptyTower);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Read at flush time: the cartridge list lands after the first lines do.
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  // ⚠️ A line is attributed ONCE, and the first batch may be attributed before
  // the installed list has landed: a cartridge outside the two house scopes
  // was then filed under the cartridge ENGINE for the seed and under its own
  // name for every line after it, two tiles for one app. So the raw lines are
  // held until the list settles; if it changes before that, the whole view is
  // read again with it. `null` once there is nothing more to wait for.
  const heldRef = useRef<RawLogEntry[] | null>(ctxSettled ? null : []);
  /** The list the held lines were last attributed with. */
  const readWith = useRef(ctx);
  useEffect(() => {
    const held = heldRef.current;
    if (held !== null && held.length > 0 && ctx !== readWith.current) {
      setTower(ingest(emptyTower(), held, ctx));
    }
    readWith.current = ctx;
    // Settled: every line from here on is attributed with the final list.
    if (ctxSettled) heldRef.current = null;
  }, [ctx, ctxSettled]);

  useEffect(() => {
    let mounted = true;
    let seeded = false;
    let pending: RawLogEntry[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;

    const flush = () => {
      timer = null;
      if (!mounted || pending.length === 0) return;
      // A line that was waiting for this flush when the view was emptied was
      // on its way to the screen that got cleared: it goes with it.
      const cut = clearedBefore();
      const batch = cut === 0 ? pending : pending.filter(e => e.ts > cut);
      pending = [];
      if (batch.length === 0) return;
      heldRef.current?.push(...batch);
      setTower(prev => ingest(prev, batch, ctxRef.current));
      // A live line is an answer too: it flips a failed first read to "known".
      setLoaded(true);
    };
    const schedule = () => {
      if (timer === null) timer = setTimeout(flush, FLUSH_MS);
    };

    withIpcTimeout(window.mnemo.logs.getRecent(), 'logs.getRecent')
      .then(res => {
        if (!mounted) return;
        const ring = res?.success && Array.isArray(res.data) ? (res.data as RawLogEntry[]) : [];
        // What arrived while the read was in flight is in the snapshot too:
        // counted once, from the snapshot.
        const inRing = new Set(ring.slice(-400).map(sameLine));
        // What was cleared stays cleared: main's ring still holds those lines,
        // and a window opened again would bring every cleared error back.
        const cut = clearedBefore();
        const seed = cut === 0 ? ring : ring.filter(e => e.ts > cut);
        const late = pending.filter(e => !inRing.has(sameLine(e)));
        pending = [];
        seeded = true;
        const first = [...seed, ...late];
        heldRef.current?.push(...first);
        setTower(prev => ingest(prev, first, ctxRef.current));
        if (res?.success) {
          // Answered, even empty-handed: the panel may now say "no error".
          setLoaded(true);
        } else {
          // NOT loaded: a refused read must not license a claim of calm.
          setLoadError(res?.error ?? 'logs.getRecent refused');
          if (late.length > 0) setLoaded(true);
        }
      })
      .catch(err => {
        console.error('[DevLogs] getRecent failed:', err);
        if (!mounted) return;
        setLoadError(err instanceof Error ? err.message : String(err));
        seeded = true;
        if (pending.length > 0) schedule();
      });

    const unsubscribe = window.mnemo.logs.onEntry((entry: RawLogEntry) => {
      pending.push(entry);
      // Held until the snapshot lands, or the two would be counted out of order.
      if (seeded) schedule();
    });

    return () => {
      mounted = false;
      if (timer !== null) clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  // Emptied from here or from another view of the same journal: two windows
  // that disagreed on the count would each be wrong for someone.
  useEffect(() => onCleared(() => {
    // What was cleared stays cleared: a list landing late must not bring it back.
    if (heldRef.current !== null) heldRef.current = [];
    setTower(emptyTower());
  }), []);

  const clear = useCallback(() => markCleared(Date.now()), []);

  return { tower, loaded, loadError, clear };
}
