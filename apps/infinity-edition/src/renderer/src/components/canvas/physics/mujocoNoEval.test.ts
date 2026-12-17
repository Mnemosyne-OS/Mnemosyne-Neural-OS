// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * mujocoNoEval.test.ts — the patch against the REAL glue of the installed
 * package, so a package update that moves either `new Function` fails here
 * before it fails in the build.
 *
 * Run outside vitest on 2026-10-02 (Node, `--disallow-code-generation-from-
 * strings`): the patched glue ran the three scenes with results identical to
 * the unpatched glue to the 1/1000 (double pendulum included, which is
 * chaotic); the unpatched one threw EvalError. Then in Chromium under the
 * renderer's exact CSP: loaded in 143 ms, no external request.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { patchMujocoGlue, isMujocoGlue } from './mujocoNoEval';

const require_ = createRequire(import.meta.url);
const gluePath = require_.resolve('@mujoco/mujoco/mujoco.wasm').replace(/mujoco\.wasm$/, 'mujoco.js');
const glue = readFileSync(gluePath, 'utf8');

describe('mujoco no-eval patch', () => {
  it('the installed glue still has the two sites it replaces', () => {
    expect(glue.split('new Function').length - 1).toBe(2);
  });

  it('🚨 leaves no `new Function` in the glue', () => {
    const out = patchMujocoGlue(glue);
    expect(out).not.toContain('new Function');
    expect(out).toContain('__mnemoInvoker(argTypes');
    expect(out).toContain('__mnemoMethodCaller(kind');
  });

  it('🚨 throws when the glue changed shape, never ships it half-patched', () => {
    expect(() => patchMujocoGlue(glue.replace('new Function(...args, invokerFnBody)', 'x'))).toThrow(/changed shape/);
    expect(() => patchMujocoGlue('// nothing to patch')).toThrow(/changed shape/);
  });

  it('recognises the glue of both builds, and nothing else', () => {
    expect(isMujocoGlue('C:/x/node_modules/@mujoco/mujoco/mujoco.js')).toBe(true);
    expect(isMujocoGlue('/x/node_modules/@mujoco/mujoco/mt/mujoco.js?v=1')).toBe(true);
    expect(isMujocoGlue('/x/node_modules/@mujoco/mujoco/mujoco.wasm')).toBe(false);
    expect(isMujocoGlue('/x/src/mujoco.js')).toBe(false);
  });
});
