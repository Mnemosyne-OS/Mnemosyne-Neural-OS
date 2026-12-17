// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * webglSupport — can this machine draw the WebGL views, and if not, why not.
 *
 * The 3D view created its three.js renderer with no net: on a machine whose
 * GPU is refused (an old driver on Chromium's blocklist, a virtual machine, a
 * remote desktop) `new THREE.WebGLRenderer()` throws inside an effect and the
 * map is simply gone. The answer is asked ONCE per session, before anything
 * mounts, and a view that needs WebGL falls back to the canvas one instead.
 *
 * Three refusals, three sentences — they send a person to different places:
 *  - `none`: no WebGL2 at all (three.js 0.184 needs WebGL2, a WebGL1-only GPU
 *    is a `none` too);
 *  - `software`: WebGL2 exists only through a software rasteriser
 *    (`failIfMajorPerformanceCaveat` refused it). It would draw, at a few
 *    frames a second on a view built for tens of thousands of nodes, which
 *    reads as a frozen app — so it counts as a refusal;
 *  - `error`: asking threw, or the renderer threw when it was created anyway.
 *
 * 🚨 A refusal never overwrites the human's CHOICE of view: the stored view
 * stays `3d`, only the rendered one drops (see `resolveView`). A machine that
 * gets its GPU back gets its view back.
 */

export type WebGLRefusal = 'none' | 'software' | 'error';
export type WebGLVerdict = { ok: true } | { ok: false; reason: WebGLRefusal };

const OK: WebGLVerdict = { ok: true };

/** Anything that can make a canvas — `document` in the app, a stub in tests. */
export interface CanvasMaker {
  createElement(tag: 'canvas'): HTMLCanvasElement;
}

/** Hands a probe context back at once: a browser keeps only ~16 alive. */
function release(gl: WebGL2RenderingContext): void {
  try {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch (err) {
    // Releasing is a courtesy; the probe's answer stands without it.
    console.warn('[webgl] could not release the probe context:', err);
  }
}

/** Asks the runtime, without caching. */
export function probeWebGL(maker: CanvasMaker): WebGLVerdict {
  try {
    const fast = maker.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    if (fast && typeof (fast as WebGL2RenderingContext).getParameter === 'function') {
      release(fast as WebGL2RenderingContext);
      return OK;
    }
    const any = maker.createElement('canvas').getContext('webgl2');
    if (any && typeof (any as WebGL2RenderingContext).getParameter === 'function') {
      release(any as WebGL2RenderingContext);
      return { ok: false, reason: 'software' };
    }
    return { ok: false, reason: 'none' };
  } catch (err) {
    console.warn('[webgl] probing WebGL2 threw:', err);
    return { ok: false, reason: 'error' };
  }
}

let verdict: WebGLVerdict | undefined;
const listeners = new Set<() => void>();

/**
 * The session's answer, probed on first ask and then kept (stable identity, so
 * it can feed `useSyncExternalStore`). Outside a DOM it is `ok`: nothing will
 * mount a renderer there, and a refusal would be an answer nobody measured.
 */
export function getWebGLVerdict(): WebGLVerdict {
  if (verdict === undefined) {
    verdict = typeof document === 'undefined' ? OK : probeWebGL(document);
    if (!verdict.ok) console.warn(`[webgl] WebGL views unavailable: ${verdict.reason}`);
  }
  return verdict;
}

/**
 * A renderer that threw although the probe said yes. Final for the session:
 * trying again on every view switch would throw again, one error per click.
 */
export function reportWebGLFailure(err: unknown): void {
  console.error('[webgl] the WebGL renderer could not start:', err);
  if (verdict && !verdict.ok) return;
  verdict = { ok: false, reason: 'error' };
  for (const l of listeners) l();
}

/**
 * Reports a WebGL context the GPU takes away LATER (a driver reset, a GPU
 * process crash) as a failure of the session, like a renderer that could not
 * start. Returns the unsubscribe.
 *
 * 🚨 Unsubscribe BEFORE handing a context back on purpose (`forceContextLoss`,
 * `WEBGL_lose_context`): that also fires `webglcontextlost`, and a normal
 * teardown would then be read as a GPU failure and grey the 3D view out for the
 * session. The 3D view had no listener at all before (verification pass,
 * 2026-09-29): a driver that dropped its context left a black view, no fallback.
 */
export function watchContextLoss(canvas: HTMLCanvasElement, what: string): () => void {
  const onLost = (e: Event) => {
    e.preventDefault();
    reportWebGLFailure(new Error(`${what} lost its WebGL context`));
  };
  canvas.addEventListener('webglcontextlost', onLost);
  return () => canvas.removeEventListener('webglcontextlost', onLost);
}

export function subscribeWebGLVerdict(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Tests only: forget the session's answer. */
export function resetWebGLVerdictForTests(next?: WebGLVerdict): void {
  verdict = next;
  for (const l of listeners) l();
}
