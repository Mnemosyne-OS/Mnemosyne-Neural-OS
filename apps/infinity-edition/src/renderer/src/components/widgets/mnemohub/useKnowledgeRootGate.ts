// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useKnowledgeRootGate — asks where knowledge goes (doc 135 §6.6).
 *
 * Two moments ask, the same question:
 *
 *  - opening the Memory Packs tab (Tony, 06/10: the question comes first,
 *    over the shelf, before anything is installed) — {@link askOnTab};
 *  - installing a Memory-category app from anywhere else (the featured
 *    banner, an app page), as a safety net — {@link beforeInstall}.
 *
 * In both: a root already chosen → nothing is asked. No root, or an
 * unreadable choice → the dialog. 🎭 The question itself failing or timing
 * out is not a refusal: the tab stays usable and an install runs anyway.
 *
 * @module mnemohub/useKnowledgeRootGate
 */
import { useCallback, useState } from 'react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import type { KnowledgeRootReading } from '../../../../../shared/types/knowledge/knowledgeRoot';
import type { AppItem } from './appCatalog';

/** What the dialog needs while it is open. */
export interface KnowledgeRootPending {
  /** The pack waiting to be installed, or null when the tab asked. */
  app: AppItem | null;
  reading: KnowledgeRootReading;
  suggested: string;
}

/** The root status, or null when it could not be read (logged, never a refusal). */
async function readRoot(): Promise<{ reading: KnowledgeRootReading; suggested: string } | null> {
  try {
    const res = await withIpcTimeout(window.mnemo.knowledge.getRoot(), 'knowledge.getRoot');
    if (res.success && res.data) return res.data;
    console.warn('[knowledge] could not read the knowledge root:', res.error);
  } catch (err) {
    console.warn('[knowledge] knowledge root question failed:', err);
  }
  return null;
}

/**
 * The gate's state: what the dialog shows (`pending`), and the three moments
 * that move it. `install` is the Hub's real install, run only once the root is
 * saved or the person goes past an unreadable choice.
 */
export function useKnowledgeRootGate(install: (app: AppItem) => Promise<unknown> | unknown) {
  const [pending, setPending] = useState<KnowledgeRootPending | null>(null);

  const beforeInstall = useCallback(async (app: AppItem): Promise<void> => {
    const root = await readRoot();
    if (root && root.reading.state !== 'set') {
      setPending({ app, ...root });
      return;
    }
    await install(app);
  }, [install]);

  /** The Memory Packs tab opened: ask now if nothing is chosen. */
  const askOnTab = useCallback(async (): Promise<void> => {
    const root = await readRoot();
    if (root && root.reading.state !== 'set') {
      // An install already waiting keeps its app: never replaced by the tab.
      setPending(prev => prev ?? { app: null, ...root });
    }
  }, []);

  /** The root is saved (or skipped past an unreadable one): install if a pack waits. */
  const proceed = useCallback(() => {
    const app = pending?.app;
    setPending(null);
    if (app) void install(app);
  }, [pending, install]);

  /** The person backed out: nothing is installed. */
  const cancel = useCallback(() => setPending(null), []);

  return { pending, beforeInstall, askOnTab, proceed, cancel };
}
