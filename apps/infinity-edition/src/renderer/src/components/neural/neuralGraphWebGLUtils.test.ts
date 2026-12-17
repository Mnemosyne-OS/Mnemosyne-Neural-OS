// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * initializeThreeScene — what teardown actually gives back.
 *
 * The scene is built and destroyed every time the WebGL switch is flipped, the
 * graph widget is closed, or a desktop carrying a graph backdrop is left. So the
 * question is not whether cleanup runs, it is whether it returns the one
 * resource the browser rations: the GL context.
 *
 * `renderer.dispose()` reads like it does. It does not — in three 0.184 its body
 * removes the canvas listeners and frees the CPU-side caches, and the context
 * stays alive until the canvas is collected. Chromium keeps roughly sixteen and
 * drops the OLDEST when a new one is asked for, so the symptom of the leak is
 * not a crash, it is an earlier graph quietly going black.
 *
 * The renderer is the only part of three replaced here — everything else (scene
 * graph, camera, geometries) is plain math and runs fine outside a browser.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as THREE from 'three';

const disposed = vi.fn();
const contextLost = vi.fn();
/** Call order across BOTH spies, so the sequence itself can be asserted. */
const calls: string[] = [];

vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>();
  class FakeRenderer {
    domElement = document.createElement('canvas');
    setSize = vi.fn();
    setPixelRatio = vi.fn();
    // Every real WebGLRenderer has it; the mount sets checkShaderErrors.
    debug = { checkShaderErrors: true };
    render = vi.fn();
    dispose = (): void => { calls.push('dispose'); disposed(); };
    forceContextLoss = (): void => { calls.push('forceContextLoss'); contextLost(); };
  }
  return { ...actual, WebGLRenderer: FakeRenderer };
});

// Imported after the mock is declared so the module under test picks it up.
const { initializeThreeScene } = await import('./neuralGraphWebGLUtils');

function container(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return el;
}

describe('initializeThreeScene cleanup', () => {
  beforeEach(() => {
    calls.length = 0;
    disposed.mockClear();
    contextLost.mockClear();
    document.body.innerHTML = '';
  });

  it('gives the GL context back, not only the CPU-side caches', () => {
    const setup = initializeThreeScene(container(), true, false, () => {});

    setup.cleanup();

    expect(disposed).toHaveBeenCalledTimes(1);
    expect(contextLost, 'dispose() alone leaves the GL context alive').toHaveBeenCalledTimes(1);
  });

  it('drops the context AFTER dispose, so nothing is listening for the loss', () => {
    // dispose() removes the `webglcontextlost` listener. Losing the context
    // first would fire that handler, which preventDefaults and logs a lost
    // context for a renderer we are deliberately throwing away.
    const setup = initializeThreeScene(container(), true, false, () => {});

    setup.cleanup();

    expect(calls).toEqual(['dispose', 'forceContextLoss']);
  });

  it('takes its canvas back out of the DOM', () => {
    const el = container();
    const setup = initializeThreeScene(el, true, false, () => {});
    expect(el.querySelector('canvas')).not.toBeNull();

    setup.cleanup();

    expect(el.querySelector('canvas')).toBeNull();
  });

  it('hands the caller a scene it can tear down (the mount context is published)', () => {
    // The teardown in NeuralGraphWebGL walks `mountRef.current`; if the scene
    // never reached the caller, that whole traversal would silently do nothing.
    let published: unknown = null;
    initializeThreeScene(container(), true, false, ctx => { published = ctx; });

    expect(published).not.toBeNull();
    expect((published as { scene: THREE.Scene }).scene).toBeInstanceOf(THREE.Scene);
  });
});
