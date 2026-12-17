// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCopyFeedback — copies a text and says, for a moment, WHICH copy landed.
 *
 * The Log viewer's copy buttons said nothing after the click: someone copied
 * the errors, pasted, and found the text of ten minutes before. The mark is
 * the button's own key, held for COPIED_MS, so a screen with several copy
 * buttons (one per level, one per problem card) lights the one that was used.
 *
 * It is set only when the text reached the clipboard: `copyToClipboard` says
 * whether it did, and a copy that failed must not be told as one that worked.
 *
 * @module components/widgets/dev/logTower/useCopyFeedback
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { copyToClipboard } from '../../../../utils/clipboard';

/** How long a button says « copied ». The house length (the Studio's prompt copy). */
export const COPIED_MS = 1600;

export interface CopyFeedback {
  /** The key of the copy that just landed, or null. */
  copied: string | null;
  /** Copies `text`; on success `copied` is `key` for COPIED_MS. */
  copy: (key: string, text: string) => void;
}

export function useCopyFeedback(): CopyFeedback {
  // A new object per copy: the same button used twice starts its moment again.
  const [mark, setMark] = useState<{ key: string } | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    if (mark === null) return;
    const timer = setTimeout(() => setMark(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [mark]);

  const copy = useCallback((key: string, text: string) => {
    void copyToClipboard(text).then(ok => {
      // The reason of a failure is in the console already (copyToClipboard).
      if (ok && alive.current) setMark({ key });
    });
  }, []);

  return { copied: mark?.key ?? null, copy };
}
