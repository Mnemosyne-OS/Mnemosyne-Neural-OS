// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useKitThumbs — the thumbnails of a kit's chosen pictures, read from disk.
 *
 * Shared by the strip under the prompt and the kit panel (doc 92 §30): both
 * show the same picks, and two readers of the same files drift into two
 * answers about which one is missing.
 * @module studio/useKitThumbs
 */
import { useEffect, useState } from 'react';

export interface KitThumb {
  filePath: string;
  name: string;
  /** Null when there is no thumbnail; `missing` says whether that is a failure. */
  thumb: string | null;
  /** The file could not be read: it will stop a generation later, so it is SAID. */
  missing: boolean;
}

export function useKitThumbs(picks: ReadonlyArray<{ filePath: string; name: string }> | null): KitThumb[] {
  const [tiles, setTiles] = useState<KitThumb[]>([]);
  // The picks by path: the identity of the content, so a rename or a reorder
  // reloads and a re-render of the parent does not.
  const key = picks ? picks.map(p => p.filePath).join('|') : '';

  useEffect(() => {
    if (!picks || picks.length === 0) { setTiles([]); return undefined; }
    let alive = true;
    void (async () => {
      const read = await Promise.all(picks.map(async p => {
        try {
          const res = await window.mnemo.stickers.fileThumb(p.filePath);
          return {
            filePath: p.filePath,
            name: p.name,
            thumb: res?.success && res.data ? res.data : null,
            missing: !res?.success,
          };
        } catch (err) {
          console.warn('[STUDIO] kit reference unreadable:', p.filePath, err);
          return { filePath: p.filePath, name: p.name, thumb: null, missing: true };
        }
      }));
      if (alive) setTiles(read);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return tiles;
}
