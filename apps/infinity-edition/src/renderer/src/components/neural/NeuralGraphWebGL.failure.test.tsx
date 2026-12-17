// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralGraphWebGL — a renderer that cannot start is REPORTED, not left as an
 * empty widget.
 *
 * `new THREE.WebGLRenderer()` throws when the GPU refuses a context, and the
 * probe can say yes to a context three then cannot get. Before the net, that
 * throw escaped the mount effect and the map was simply gone.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';

vi.mock('./neuralGraphWebGLUtils', () => ({
  initializeThreeScene: () => { throw new Error('Error creating WebGL context.'); },
}));

import NeuralGraphWebGL from './NeuralGraphWebGL';
import { getWebGLVerdict, resetWebGLVerdictForTests } from './webglSupport';

afterEach(() => { cleanup(); resetWebGLVerdictForTests(undefined); });

describe('NeuralGraphWebGL — the renderer throws at creation', () => {
  it('reports the failure (the map then drops to 2D) and does not throw out of the mount', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    resetWebGLVerdictForTests({ ok: true });
    expect(() => render(
      <NeuralGraphWebGL
        nodes={[]} links={[]} isDark threshold={0.7}
        groupByType={false} groupByVault={false} interVaultOnly={false}
        hiddenSpines={new Set()} hiddenVaults={new Set()} vaultColors={{}} legendLens="spine"
        vaultWeights={{}} autoOrbit={false} autoOrbitSpeed={1} infiniteDepth={false}
        isFocused={false} cometSpeed={1} pulseRate={1} topology="cylindrical"
        primeSeed={1} primeFamily="twin" disablePrimes
      />,
    )).not.toThrow();
    expect(getWebGLVerdict()).toEqual({ ok: false, reason: 'error' });
    err.mockRestore();
  });
});
