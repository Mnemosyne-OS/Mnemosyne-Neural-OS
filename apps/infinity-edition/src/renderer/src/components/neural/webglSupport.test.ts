// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * webglSupport — the answer to "can this machine draw the WebGL views", and
 * the three ways it says no.
 *
 * None of this can be seen on a development machine: every GPU here says yes.
 * The runtime is replaced by a canvas maker whose contexts answer what a
 * blocklisted driver, a VM or a software rasteriser would answer.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  probeWebGL, getWebGLVerdict, reportWebGLFailure, subscribeWebGLVerdict, watchContextLoss,
  resetWebGLVerdictForTests, type CanvasMaker,
} from './webglSupport';

type Answer = 'context' | null | 'throw';

/** A canvas maker: the first getContext answers `fast`, the second `any`. */
function maker(fast: Answer, any: Answer) {
  const asked: { type: string; attrs?: WebGLContextAttributes }[] = [];
  const lost = vi.fn();
  const answers = [fast, any];
  const m: CanvasMaker = {
    createElement: () => ({
      getContext: (type: string, attrs?: WebGLContextAttributes) => {
        asked.push({ type, attrs });
        const a = answers[asked.length - 1];
        if (a === 'throw') throw new Error('GPU process crashed');
        if (a === null || a === undefined) return null;
        return { getParameter: () => 0, getExtension: () => ({ loseContext: lost }) };
      },
    }) as unknown as HTMLCanvasElement,
  };
  return { m, asked, lost };
}

describe('probeWebGL', () => {
  it('says yes to a hardware WebGL2 context, and gives it back at once', () => {
    const { m, lost } = maker('context', null);
    expect(probeWebGL(m)).toEqual({ ok: true });
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it('asks for WebGL2 and refuses the software rasteriser in the same breath', () => {
    const { m, asked } = maker('context', null);
    probeWebGL(m);
    expect(asked[0]).toEqual({ type: 'webgl2', attrs: { failIfMajorPerformanceCaveat: true } });
  });

  it('calls a context that exists only without the performance caveat "software"', () => {
    const { m, lost } = maker(null, 'context');
    expect(probeWebGL(m)).toEqual({ ok: false, reason: 'software' });
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it('calls no WebGL2 at all "none" — a WebGL1-only GPU is one, three 0.184 needs 2', () => {
    const { m, asked } = maker(null, null);
    expect(probeWebGL(m)).toEqual({ ok: false, reason: 'none' });
    expect(asked.every((a) => a.type === 'webgl2')).toBe(true);
  });

  it('calls a probe that throws "error", never "ok"', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { m } = maker('throw', null);
    expect(probeWebGL(m)).toEqual({ ok: false, reason: 'error' });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('does not take a 2D context for WebGL (an object without getParameter)', () => {
    const m: CanvasMaker = {
      createElement: () => ({ getContext: () => ({ fillRect: () => {} }) }) as unknown as HTMLCanvasElement,
    };
    expect(probeWebGL(m)).toEqual({ ok: false, reason: 'none' });
  });
});

describe('the session verdict', () => {
  afterEach(() => resetWebGLVerdictForTests(undefined));

  it('keeps one answer for the session, with a stable identity', () => {
    resetWebGLVerdictForTests({ ok: true });
    expect(getWebGLVerdict()).toBe(getWebGLVerdict());
  });

  it('turns a renderer that threw into a refusal, and tells every subscriber', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    resetWebGLVerdictForTests({ ok: true });
    const listener = vi.fn();
    const off = subscribeWebGLVerdict(listener);
    reportWebGLFailure(new Error('Error creating WebGL context.'));
    expect(getWebGLVerdict()).toEqual({ ok: false, reason: 'error' });
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    err.mockRestore();
  });

  it('keeps the first refusal: a later failure does not rewrite "software" into "error"', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    resetWebGLVerdictForTests({ ok: false, reason: 'software' });
    const listener = vi.fn();
    const off = subscribeWebGLVerdict(listener);
    reportWebGLFailure(new Error('again'));
    expect(getWebGLVerdict()).toEqual({ ok: false, reason: 'software' });
    expect(listener).not.toHaveBeenCalled();
    off();
    err.mockRestore();
  });

  it('stops telling a subscriber that left', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    resetWebGLVerdictForTests({ ok: true });
    const listener = vi.fn();
    subscribeWebGLVerdict(listener)();
    reportWebGLFailure(new Error('x'));
    expect(listener).not.toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('watchContextLoss', () => {
  afterEach(() => resetWebGLVerdictForTests(undefined));

  it('turns a context the GPU takes away later into a refusal for the session', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    resetWebGLVerdictForTests({ ok: true });
    const canvas = document.createElement('canvas');
    watchContextLoss(canvas, 'the 3D map');
    const lost = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lost);
    expect(getWebGLVerdict()).toEqual({ ok: false, reason: 'error' });
    expect(lost.defaultPrevented).toBe(true);
    err.mockRestore();
  });

  it('says nothing once unsubscribed: a context handed back on purpose is not a failure', () => {
    resetWebGLVerdictForTests({ ok: true });
    const canvas = document.createElement('canvas');
    watchContextLoss(canvas, 'the 3D map')();
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    expect(getWebGLVerdict()).toEqual({ ok: true });
  });

  it('the 3D view watches its canvas, and lets go BEFORE handing the context back', () => {
    const src = readFileSync(join(__dirname, 'NeuralGraphWebGL.tsx'), 'utf8');
    expect(src).toMatch(/watchContextLoss\(canvas, 'the 3D map'\)/);
    expect(src.indexOf('unwatch();')).toBeGreaterThan(-1);
    expect(src.indexOf('unwatch();')).toBeLessThan(src.indexOf('setup.cleanup();'));
  });
});
