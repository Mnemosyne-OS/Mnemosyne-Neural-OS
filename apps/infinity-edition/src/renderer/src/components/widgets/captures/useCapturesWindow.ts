// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCapturesWindow — the reads of the Captures window (doc 220 §8), one hook
 * per subject, called by CapturesWidget in the order its effects run: the
 * media key and the hotkey, the rewind, the list (and its re-read on
 * `captures:changed`), the agents of the capture opened. Every call has the
 * 15 s deadline of withIpcTimeout.
 *
 * @module widgets/captures/useCapturesWindow
 */
import { useCallback, useEffect, useState } from 'react';
import { mediaKey } from '../review/reviewPanelModel';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import type { CaptureItem } from './capturesModel';
import type { FolderSummary } from '../../../../../shared/types/captures/captureStore';
import type { OfferedAgent } from '../../../../../shared/types/captures/captureAgents';
import type { RewindState as CaptureRewindState } from '../../../../../shared/types/captures/rewindHost';

export type Load<T> = { state: 'reading' } | { state: 'error'; error: string } | { state: 'ready'; data: T };

export const errorOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The media key of the pictures and the state of the capture hotkey, read once. */
export function useKeyAndShortcut() {
  const [mkey, setMkey] = useState<string | null>(null);
  const [shortcut, setShortcut] = useState<{ accelerator: string; registered: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    void mediaKey().then((k) => { if (live) setMkey(k); });
    withIpcTimeout(window.mnemo.captures.shortcut(), 'captures')
      .then((r) => { if (live && r.success && r.data) setShortcut(r.data); })
      .catch((err: unknown) => console.warn('[captures] shortcut state unreadable:', err));
    return () => { live = false; };
  }, []);
  return { mkey, shortcut };
}

/** The rewind (doc 220 §9): off at every launch; main pushes its changes. */
export function useRewindState() {
  const [rewind, setRewind] = useState<CaptureRewindState | null>(null);
  useEffect(() => {
    let live = true;
    withIpcTimeout(window.mnemo.captures.rewindState(), 'captures')
      .then((r) => { if (live && r.success && r.data) setRewind(r.data); })
      .catch((err: unknown) => console.warn('[captures] rewind state unreadable:', err));
    const off = window.mnemo.captures.onRewindChanged((s) => { if (live) setRewind(s); });
    return () => { live = false; off(); };
  }, []);
  return { rewind, setRewind };
}

/** The captures and their folders, re-read when main says one changed. */
export function useCaptureList() {
  const [items, setItems] = useState<Load<CaptureItem[]>>({ state: 'reading' });
  const [folders, setFolders] = useState<FolderSummary[]>([]);
  const read = useCallback(async () => {
    try {
      const [list, fs] = await Promise.all([withIpcTimeout(window.mnemo.captures.list(), 'captures'), withIpcTimeout(window.mnemo.captures.folders(), 'captures')]);
      if (!list.success || !list.data) setItems({ state: 'error', error: list.error ?? 'UNKNOWN' });
      else setItems({ state: 'ready', data: list.data });
      if (fs.success && fs.data) setFolders(fs.data);
    } catch (err) {
      setItems({ state: 'error', error: errorOf(err) });
    }
  }, []);

  useEffect(() => { void read(); }, [read]);
  useEffect(() => window.mnemo.captures.onChanged(() => { void read(); }), [read]);
  return { items, folders };
}

/** The agents offered for the capture opened, read when one opens (they change while one works). */
export function useOfferedAgents(currentId: string | null) {
  const [agents, setAgents] = useState<OfferedAgent[]>([]);
  useEffect(() => {
    if (!currentId) return undefined;
    let live = true;
    withIpcTimeout(window.mnemo.captures.agents(), 'captures')
      .then((r) => { if (live && r.success && r.data) setAgents(r.data); })
      .catch((err: unknown) => console.warn('[captures] agents unreadable:', err));
    return () => { live = false; };
  }, [currentId]);
  return agents;
}
