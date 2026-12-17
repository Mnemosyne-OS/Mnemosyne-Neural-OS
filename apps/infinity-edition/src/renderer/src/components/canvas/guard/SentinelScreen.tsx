// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SentinelScreen — whether this window shows the Sentinel screen (doc 152
 * §21.2), mounted on the canvas of EVERY board window, the primary one and a
 * copy on a second display alike.
 *
 * Light on purpose: it follows the shared state and the settings, and loads
 * the screen itself (the avatar's WebGL scene) only when it is shown. Shown:
 *  - from the arming gesture to the disarm, when Settings › Sentinel keeps the
 *    screen on and this window did not fold it ("Back to the board");
 *  - during the test of the Settings page, in the window that asked for it.
 *
 * The settings are read from main when the Guard leaves the disarmed state (a
 * second display has no Settings page publishing them), then followed live
 * when this window's page saves.
 *
 * @module components/canvas/guard/SentinelScreen
 */
import { Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import {
  guardSettingsSnapshot, guardSnapshot, subscribeGuard, subscribeGuardSettings, withGuardDeadline,
} from '../../../lib/guard/guardState';
import { previewSnapshot, stopPreview, subscribePreview } from '../../../lib/guard/guardReaction';
import { DEFAULT_GUARD_SETTINGS } from '../../../../../shared/guard/guardModel';
import { screenShown } from '../../../lib/guard/guardScreenRule';

const SentinelOverlay = lazyWithRetry(() => import('./SentinelOverlay'), { name: 'SentinelOverlay' });

/** The gate of the Sentinel screen in one window: follows the state, loads the screen when shown. */
export default function SentinelScreen() {
  const state = useSyncExternalStore(subscribeGuard, guardSnapshot, guardSnapshot);
  const previewUntil = useSyncExternalStore(subscribePreview, previewSnapshot, previewSnapshot);
  const live = useSyncExternalStore(subscribeGuardSettings, guardSettingsSnapshot, guardSettingsSnapshot);
  const [read, setRead] = useState<GuardSettings | null>(null);
  const [folded, setFolded] = useState(false);
  const phase = state?.phase ?? null;
  const locked = state?.locked === true;
  // Locked after a lost microphone, the phase is disarmed: the settings are still needed.
  const on = phase === 'exit' || phase === 'armed' || locked;
  // 🚨 Locked, the screen shows even when the settings could not be read: the defaults draw it.
  const settings = live ?? read ?? (locked ? (DEFAULT_GUARD_SETTINGS as GuardSettings) : null);

  // The settings in force at the arming gesture, read once per armed period.
  useEffect(() => {
    if (!on) { setFolded(false); return; }
    const api = window.mnemo?.guard;
    if (!api) return;
    let cancelled = false;
    void withGuardDeadline('guard:getSettings', api.getSettings())
      .then(res => {
        if (cancelled) return;
        if (res.success && res.data) setRead(res.data);
        else console.warn('[guard] the Sentinel screen could not read its settings:', res.error);
      })
      .catch(err => { if (!cancelled) console.warn('[guard] the Sentinel screen could not read its settings:', err); });
    return () => { cancelled = true; };
  }, [on]);

  // The test also needs the settings: the page that started it published them.
  const shown = screenShown({ phase, locked, settings, folded, previewUntil, now: Date.now() });
  if (!shown || !settings) return null;
  const preview = Date.now() < previewUntil;
  // A scene that fails to load or to build takes down the screen, never the board.
  return (
    <Suspense fallback={null}>
      <ErrorBoundary fallbackLabel="sentinel-screen" surface="canvas-layer:sentinel-screen" wrapFallback={() => null}>
        <SentinelOverlay
          state={state}
          settings={settings}
          preview={preview && !on}
          onFold={() => setFolded(true)}
          onClosePreview={stopPreview}
        />
      </ErrorBoundary>
    </Suspense>
  );
}
