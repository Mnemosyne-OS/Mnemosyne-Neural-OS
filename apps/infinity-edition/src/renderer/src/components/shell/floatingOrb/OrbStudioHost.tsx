// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbStudioHost — the orb studio, opened from an orb's gear (doc 31 §14.14).
 *
 * Tony, 2026-10-16: « accès rapide roue crantée pour personnaliser l'orbe ». The
 * gear on the called orb and on the orb fixed on the screen sends
 * ORB_STUDIO_OPEN_EVENT; this one host on the board opens the same studio that
 * Settings › Voice opens, over the board, without a trip to Settings. Its chunk
 * loads only once a gear asks, and a chunk that fails takes the studio down,
 * never the board.
 *
 * Default export only: SpatialCanvas loads it with lazyWithRetry.
 */
import { Suspense, useEffect, useState } from 'react';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { useI18n } from '../../../i18n/useI18n';
import { ORB_STUDIO_OPEN_EVENT } from './orbRingToolsModel';

const OrbFaceStudio = lazyWithRetry(
  () => import('../../settings/pages/voice/OrbFaceStudio').then(m => ({ default: m.OrbFaceStudio })),
  { name: 'OrbFaceStudio' },
);

/** Listens for an orb's gear and shows the studio until it is closed. */
export default function OrbStudioHost() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(ORB_STUDIO_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(ORB_STUDIO_OPEN_EVENT, onOpen);
  }, []);

  if (!open) return null;
  return (
    <ErrorBoundary fallbackLabel="OrbFaceStudio" surface="voice:orb-studio" wrapFallback={() => null}>
      <Suspense fallback={null}>
        <OrbFaceStudio open onClose={() => setOpen(false)} t={t} />
      </Suspense>
    </ErrorBoundary>
  );
}
