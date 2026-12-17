// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mujocoRuntime — loads the MuJoCo physics engine (WebAssembly) once, offline.
 *
 * `@mujoco/mujoco` is Google DeepMind's own build (Apache-2.0). The .wasm is
 * resolved through a `?url` import, the same mechanism every other asset of
 * this renderer uses (see gesture/mediapipeAssets.ts): Vite rewrites it to the
 * dev-server URL or to the packaged file, so nothing is ever fetched from the
 * network.
 *
 * Only the single-threaded build: the multi-threaded one needs
 * SharedArrayBuffer, which needs cross-origin isolation headers this renderer
 * does not send.
 *
 * @module components/canvas/physics/mujocoRuntime
 */
import loadMujoco from '@mujoco/mujoco';
import wasmUrl from '@mujoco/mujoco/mujoco.wasm?url';
import { withDeadline } from '../../../../../shared/lib/withDeadline';

export type MujocoModule = Awaited<ReturnType<typeof loadMujoco>>;

/** Measured at 66 ms in Node; the bound is for a disk or a GPU process that
 *  never answers, not for a slow machine. */
const LOAD_MS = 15_000;

let pending: Promise<MujocoModule> | null = null;

/**
 * The engine, compiled once per renderer. A failed load is NOT cached: the
 * next call tries again (a chunk that failed once must stay retryable).
 */
export function getMujoco(): Promise<MujocoModule> {
  if (!pending) {
    const t0 = performance.now();
    pending = withDeadline(
      'MuJoCo load',
      LOAD_MS,
      loadMujoco({ locateFile: (path: string) => (path.endsWith('.wasm') ? wasmUrl : path) }),
    ).then(mod => {
      console.info(`[PHYSICS] MuJoCo loaded in ${Math.round(performance.now() - t0)} ms`);
      return mod;
    }).catch((err: unknown) => {
      pending = null;
      throw err;
    });
  }
  return pending;
}
