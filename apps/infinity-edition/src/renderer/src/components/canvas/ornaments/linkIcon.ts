// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useLinkIcon — the pixels behind a shortcut's badge.
 *
 * Same channel as every image ornament (`stickers.imageData`): any drive, images
 * only, CSP-safe because it answers a data: URL where `file://` is forbidden.
 * Only the PATH is ever stored — this is where it becomes something to draw.
 *
 * Its own module, not a helper inside LinkOrnament.tsx: a file that exports both
 * a component and a value is the pair React Fast Refresh refuses.
 *
 * 🎭 FOUR states, and the fourth is the one that matters. `none` is "this chip
 * has no icon, and that is a complete answer" — the monogram is what it wears,
 * not a fallback. `error` is "it HAS one and we could not read it" (the file
 * moved, the drive is gone). The chip draws the monogram in both cases because
 * a badge-sized hole is unreadable, but it must be able to TELL them apart, or a
 * broken icon looks exactly like a deliberate one and nobody ever fixes it.
 */
import { useState, useEffect } from 'react';

/** Renderer-side safety net over the IPC round-trip (rule 9), as ImageOrnament. */
const READ_IPC_TIMEOUT_MS = 15_000;

export type LinkIconView =
  | { kind: 'none' }
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ok'; url: string };

/**
 * The same reader, but through main's THUMBNAIL cache (keyed on path+mtime+size).
 *
 * For a grid: full bytes of a 12 MP photo, twelve times over, is not a grid. The
 * honesty contract is identical — `none` is a complete answer, `error` is a file
 * we could not read.
 */
export function useLinkThumb(path: string | null): LinkIconView {
  return useImageChannel(path, p => window.mnemo.stickers.fileThumb(p), 'thumb');
}

/**
 * The badge's own reader: full bytes, because a chip's icon is drawn at its
 * stored size and a thumbnail would be resampled twice.
 */
export function useLinkIcon(path: string | null): LinkIconView {
  return useImageChannel(path, p => window.mnemo.stickers.imageData(p), 'icon');
}

function useImageChannel(
  path: string | null,
  read: (p: string) => Promise<{ success: boolean; error?: string; data?: string }>,
  label: string,
): LinkIconView {
  const [view, setView] = useState<LinkIconView>(path ? { kind: 'loading' } : { kind: 'none' });

  useEffect(() => {
    if (!path) { setView({ kind: 'none' }); return; }
    let cancelled = false;
    setView({ kind: 'loading' });
    // 🪤 Held so the deadline is DISARMED when the read answers. A racing
    // timer nobody cancels is harmless to the result and still wrong: one per
    // read, and a board of twenty chips re-reading on a desktop switch parks
    // twenty callbacks for fifteen seconds each.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const res = await Promise.race([
          read(path),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('IPC_TIMEOUT')), READ_IPC_TIMEOUT_MS);
          }),
        ]);
        if (cancelled) return;
        if (res?.success && res.data) setView({ kind: 'ok', url: res.data });
        else setView({ kind: 'error' });
      } catch (err) {
        if (cancelled) return;
        // Not silent (rule 7): a shortcut whose icon vanished is a real thing to
        // debug, and the chip alone has nowhere to print a path.
        console.warn(`[LinkOrnament] ${label} read failed:`, path, err);
        setView({ kind: 'error' });
      } finally {
        clearTimeout(timer);
      }
    };
    void load();
    return () => { cancelled = true; clearTimeout(timer); };
    // `read` is a literal arrow at each call site and would re-run this on every
    // render; the CHANNEL never changes for a given hook, so the path is the
    // only real dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  return view;
}
