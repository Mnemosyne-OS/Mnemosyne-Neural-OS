// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GiftHost — the watcher and the celebration, wired together, mounted once.
 *
 * Its own component so the shell mounts one thing, and so the hook is not
 * called from a file that also renders half the app.
 *
 * @module components/gifts/GiftHost
 */
import { Suspense } from 'react';
import { useGiftWatch } from './useGiftWatch';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { ErrorBoundary } from '../ui/ErrorBoundary';

/**
 * The celebration is confetti for something that happens once, if ever, and it
 * was in the first paint of every window until 2026-09-06. The WATCHER has to
 * be there from the start — that is this host's whole reason to exist, since
 * the wallet is the window most people never open. The animation does not.
 */
const GiftCelebration = lazyWithRetry(() => import('./GiftCelebration'), { name: 'GiftCelebration' });

export default function GiftHost(): React.JSX.Element | null {
  const { current, dismiss } = useGiftWatch();
  if (!current) return null;
  return (
    <Suspense fallback={null}>
      {/* A celebration that cannot load is a celebration nobody sees. It must
          not be a shell that nobody sees. */}
      <ErrorBoundary fallbackLabel="GiftCelebration" surface="shell:gift" wrapFallback={() => null}>
      <GiftCelebration event={current} onClose={dismiss} />
    </ErrorBoundary>
    </Suspense>
  );
}
