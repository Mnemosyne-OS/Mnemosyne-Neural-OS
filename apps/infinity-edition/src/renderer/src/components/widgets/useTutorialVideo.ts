// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useTutorialVideo — the « how it works » video a cartridge declares in its
 * manifest (`tutorialVideo`, shared/plugins/cartridgeTutorialVideo), for the
 * ▶ button of its window (CartridgeTutorialVideo).
 *
 * @module components/widgets/useTutorialVideo
 */
import { useEffect, useState } from 'react';
import { withDeadline } from '../../../../shared/lib/withDeadline';
import { tutorialVideoFromManifest, type TutorialVideo } from '../../../../shared/plugins/cartridgeTutorialVideo';

const MANIFEST_MS = 15_000;
/** Windows opened together on a board load share one read of the installed apps. */
const SHARED_READ_MS = 5_000;
let sharedRead: { at: number; manifests: Promise<Record<string, unknown>> } | null = null;

function installedManifests(): Promise<Record<string, unknown>> {
  const now = Date.now();
  if (sharedRead && now - sharedRead.at < SHARED_READ_MS) return sharedRead.manifests;
  const manifests = withDeadline('plugins.getInstalled', MANIFEST_MS, window.mnemo.plugins.getInstalled())
    .then((res) => {
      if (!res?.success || !res.plugins) throw new Error(res?.error ?? 'no installed list');
      return Object.fromEntries(res.plugins.map((p) => [p.id, p.manifest as unknown]));
    });
  sharedRead = { at: now, manifests };
  return manifests;
}

/** Test seam: forget the shared read. */
export function __resetTutorialVideoReadForTests(): void { sharedRead = null; }

/**
 * The video `pluginId` declares in the person's language (else English, else
 * the first), read again when `revision` changes (an update brings a new
 * manifest). Null while reading, on a failed read, and when none is declared.
 */
export function useTutorialVideo(pluginId: string, lang: string, revision: number): TutorialVideo | null {
  const [video, setVideo] = useState<TutorialVideo | null>(null);
  useEffect(() => {
    let alive = true;
    installedManifests()
      .then((manifests) => { if (alive) setVideo(tutorialVideoFromManifest(manifests[pluginId], lang)); })
      .catch((err: unknown) => {
        // No button is the honest answer when the manifest cannot be read.
        console.warn('[tutorial-video] installed apps unreadable, no « how it works » button:', err instanceof Error ? err.message : String(err));
        if (alive) setVideo(null);
      });
    return () => { alive = false; };
  }, [pluginId, lang, revision]);
  return video;
}
