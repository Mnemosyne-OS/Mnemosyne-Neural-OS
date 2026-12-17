// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * neuralStandbyGate.test — the standby screen must stay reachable.
 *
 * The Neural Map widget starts in STANDBY when it mounts within 8s of the
 * renderer starting (useNeuralGraph: `performance.now() < 8000`), which is
 * always the case when a saved layout restores it at boot. In standby the
 * topology fetch has not started, so `status` is still `'loading'`.
 *
 * The loading overlay is OPAQUE and sits at zIndex 11 — one above the standby
 * screen at zIndex 10. Ungated, it covered the activation button with a spinner
 * that could never finish: the graph appeared to load forever, and the only
 * control that could start it was underneath, unclickable. Measured in the real
 * app: with the gate the button is the element on top; without it,
 * `document.elementFromPoint` over the button returns the overlay.
 *
 * Read as TEXT because there is no render test for this component and the
 * failure has no observable symptom other than "it spins forever" — the same
 * reason customModelStore.test.ts asserts its wiring from source.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SOURCE = readFileSync(resolve(__dirname, 'NeuralGraph.tsx'), 'utf8');

describe('neural standby gate', () => {
  it('the loading overlay never renders while the standby screen is up', () => {
    expect(
      SOURCE,
      'the opaque loading overlay must be gated on !isStandby, or it covers the activation button',
    ).toContain("{!background && !isStandby && status === 'loading' && (");
  });

  it('the standby screen still renders, and below the overlay', () => {
    // If these ever swap, the gate above stops being the thing that matters —
    // so the test states the z-order it depends on.
    expect(SOURCE).toContain('{!background && isStandby && (');
    expect(SOURCE).toMatch(/zIndex: 11[\s\S]{0,400}InfinityLoader/);
  });

  it('the backdrop instance leaves standby on its own (it has no button)', () => {
    // background mode renders no standby screen, so it must never wait for one.
    expect(SOURCE).toContain('if (background) setIsStandby(false);');
  });
});
