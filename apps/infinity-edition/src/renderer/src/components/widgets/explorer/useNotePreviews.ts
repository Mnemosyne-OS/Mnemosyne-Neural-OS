// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNotePreviews — the first lines of each note card seen from afar
 * (doc 174 §21).
 *
 * Each card is one `explorer:readText`, so the cards are capped (NOTES_MAX)
 * and a read is kept for the session under its path and date: a note that
 * did not change is never read twice (rule 15). The reads for a folder you
 * left are dropped, never drawn under the folder you opened.
 *
 * Three states per card (rule 11): asking, the lines, or the refusal's code.
 *
 * @module components/widgets/explorer/useNotePreviews
 */
import { useEffect, useRef, useState } from 'react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import type { ExplorerFileRow } from './explorerView';
import { noteExcerpt } from './farView';
import { splitNote } from './noteText';

export type NotePreview =
  | { state: 'loading' }
  | { state: 'error'; code: string }
  | { state: 'ok'; lines: string[] };

const cache = new Map<string, string[]>();
const cacheKey = (f: ExplorerFileRow): string => `${f.path}\n${f.mtime ?? 0}`;

/** Test seam: the session cache, emptied. */
export const clearNotePreviewCache = (): void => cache.clear();

export function useNotePreviews(notes: ExplorerFileRow[], enabled: boolean): ReadonlyMap<string, NotePreview> {
  const [previews, setPreviews] = useState<ReadonlyMap<string, NotePreview>>(() => new Map());
  const seq = useRef(0);
  const key = enabled ? notes.map(cacheKey).join('\n\n') : '';

  useEffect(() => {
    const mine = ++seq.current;
    if (!enabled || notes.length === 0) { setPreviews(new Map()); return; }
    const first = new Map<string, NotePreview>();
    for (const f of notes) {
      const hit = cache.get(cacheKey(f));
      first.set(f.path, hit ? { state: 'ok', lines: hit } : { state: 'loading' });
    }
    setPreviews(first);
    const set = (path: string, p: NotePreview) => {
      if (mine !== seq.current) return;
      setPreviews(prev => { const next = new Map(prev); next.set(path, p); return next; });
    };
    for (const f of notes) {
      if (cache.has(cacheKey(f))) continue;
      withIpcTimeout(window.mnemo.explorer.readText({ path: f.path }), 'explorer.readText')
        .then(res => {
          if (!res?.success || !res.data) { set(f.path, { state: 'error', code: res?.error ?? 'READ_FAILED' }); return; }
          const lines = noteExcerpt(splitNote(res.data.content.replace(/\r\n/g, '\n')).body);
          cache.set(cacheKey(f), lines);
          set(f.path, { state: 'ok', lines });
        })
        .catch((err: unknown) => {
          console.warn('[Explorer] note preview failed:', f.path, err);
          set(f.path, { state: 'error', code: err instanceof Error ? err.message : String(err) });
        });
    }
    // The next folder or the return to the near view drops every late answer.
    // seq is a counter, not a DOM node: bumping its live value is the point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => { seq.current++; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- `key` carries the notes and `enabled`

  return previews;
}
