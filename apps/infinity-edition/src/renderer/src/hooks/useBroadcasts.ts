// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useBroadcasts — the founder's announcements as main keeps them, verified
 * (doc 101 §15). Reads the file once, then follows main's pushes; never asks
 * the gate itself.
 *
 * @module hooks/useBroadcasts
 */
import { useEffect, useState } from 'react';

/** How long the first read may take before saying it could not read. */
const READ_TIMEOUT_MS = 15_000;

/** The announcements, followed live. `view === null` = not read yet. */
export function useBroadcasts(): { view: FounderBroadcastsView | null; error: string | null } {
  const [view, setView] = useState<FounderBroadcastsView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => { if (alive) setError((prev) => prev ?? 'IPC_TIMEOUT'); }, READ_TIMEOUT_MS);
    window.mnemo.feedback.broadcasts()
      .then((res) => {
        if (!alive) return;
        clearTimeout(timer);
        if (res.success && res.data) { setView(res.data); setError(null); }
        else setError(res.error ?? 'READ_FAILED');
      })
      .catch((err: unknown) => {
        if (!alive) return;
        clearTimeout(timer);
        console.warn('[useBroadcasts] read failed:', err);
        setError(err instanceof Error ? err.message : String(err));
      });
    const stop = window.mnemo.feedback.onBroadcastsChanged((next) => {
      if (!alive) return;
      setView(next);
      setError(null);
    });
    return () => { alive = false; clearTimeout(timer); stop(); };
  }, []);

  return { view, error };
}

/**
 * One plain line out of an announcement written in Markdown, for the card:
 * the first paragraph that is not a heading, with the markup taken off.
 */
export function plainOf(markdown: string): string {
  const blocks = markdown.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const body = blocks.find((b) => !b.startsWith('#')) ?? blocks[0] ?? '';
  return body
    .replace(/^[-*>]\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The heading of an announcement, when it starts with one. */
export function titleOf(markdown: string): string | null {
  const m = /^#{1,3}\s+(.+)$/m.exec(markdown.trim().split('\n')[0] ?? '');
  return m ? (m[1] ?? '').replace(/[*_`]/g, '').trim() : null;
}

/**
 * The text of an announcement in the reader's language, or English, and
 * whether it fell back (the screen says so: a French reader seeing English
 * must know it is not a translation bug).
 */
export function broadcastText(b: FounderBroadcast, lang: string): { text: string; fallback: boolean } {
  const key = lang.slice(0, 2).toLowerCase() as keyof FounderBroadcast['text'];
  const own = b.text[key];
  if (typeof own === 'string' && own !== '') return { text: own, fallback: false };
  return { text: b.text.en, fallback: key !== 'en' };
}
