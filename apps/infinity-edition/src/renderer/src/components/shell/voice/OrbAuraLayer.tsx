// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbAuraLayer — the light behind an orb, wherever an orb is drawn.
 *
 * Three places show her orb and all want the light behind it: the voice session
 * (fullscreen and inline, VoiceAssistant), the chat window seen from across the
 * board at rest (ChatFar), and the pinned orb, out of Mnemosyne or on its screen
 * (PinnedOrbView, doc 156). This is the one place that reads the chosen look,
 * refuses to mount anything for 'none', and puts the canvas behind its own
 * ErrorBoundary: a chunk that fails to load takes down the light, never the
 * orb or the conversation.
 *
 * A child component on purpose: it brings the `useOrbFace` hook with it, so no
 * host gains a hook (they are mounted in the running app while it is edited,
 * and a hook added to a mounted component breaks the hot reload).
 *
 * The parent must be positioned and must hold the orb's `data-orb-anchor`.
 * `rest` marks an orb at rest outside a conversation: that light is an option,
 * off by default (it read as strange on the board, field 2026-10-14), and it
 * paints at REST_AURA_FPS unless the host asks otherwise.
 */
import { Suspense } from 'react';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { useOrbFace } from './orbFaceConfig';
import type { AuraPhase } from './aura/auraKit';

/** Fetched the first time an orb with a light is shown. */
const OrbAura = lazyWithRetry(() => import('./OrbAura'), { name: 'OrbAura' });

/** The light at rest moves slowly: half the frames cost half as much. */
const REST_AURA_FPS = 30;

/**
 * The chosen light behind an orb, or nothing; at rest only when the person asked for it.
 * `around` = the orb sits at the parent's middle and has this side; `listenStore` = runs as
 * « listening » while the orb's continuous listen hears (see OrbAura).
 */
export function OrbAuraLayer({ phase, color, maxFps, rest = false, around, listenStore }: { phase: AuraPhase; color: string; maxFps?: number; rest?: boolean; around?: number; listenStore?: boolean }) {
  const { face } = useOrbFace();
  if (face.aura === 'none' || (rest && !face.auraAtRest)) return null;
  return (
    <ErrorBoundary fallbackLabel="OrbAura" surface="voice:orb-aura" wrapFallback={() => null}>
      <Suspense fallback={null}>
        <OrbAura skin={face.aura} phase={phase} color={color} maxFps={maxFps ?? (rest ? REST_AURA_FPS : undefined)} around={around} listenStore={listenStore} />
      </Suspense>
    </ErrorBoundary>
  );
}
