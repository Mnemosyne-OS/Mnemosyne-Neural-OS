// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbPassThrough — the bare orb's window lets the clicks on its transparent
 * margin through to the app behind (doc 156 §6).
 *
 * « Orb only » gives her window the size of her light (480 px, so it is not cut
 * square), and a transparent window still takes every click on its transparent
 * pixels: without this, a square of YouTube around her would stop answering.
 * Main ignores the mouse with `forward`, so the page keeps getting the moves;
 * this follows them and asks main to take the clicks again whenever the
 * pointer is on the orb or her ring (`orbHitsAt`), and to let them through
 * everywhere else.
 *
 *  - It starts CLICKABLE: a pointer resting on the orb that has not moved yet
 *    must find a live orb. A move always comes before a press, so the switch
 *    lands before the click.
 *  - A button held keeps the window (`orbHitsAt`): a drag that let go of its
 *    window would send its release to the app below and never end.
 *  - Her ring row's icons sit above the ring, outside its disc: the pointer on
 *    one keeps the clicks too (doc 31 §14.14), found in the page under it.
 *  - Only a change is sent. Linux answers `supported: false` (no forward
 *    there): it stops asking, and the window keeps every click.
 *  - Stopping takes the clicks back, so leaving « orb only » or growing for
 *    words never leaves a window that ignores the mouse.
 *
 * @module shell/floatingOrb/orbPassThrough
 */
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { orbHitsAt } from '../../../../../shared/windows/floatingOrbModel';

type PassThroughReply = { success: boolean; error?: string; data?: { supported: boolean; ignoring: boolean } };

/** Is the pointer on one of her ring row's icons (or the choices one opened)? */
function onRingTool(x: number, y: number): boolean {
  const el = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(x, y) : null;
  return el instanceof Element && el.closest('[data-orb-tool]') !== null;
}

/** Follows the pointer over the bare window and lets the clicks through off the orb. Returns the stop. */
export function startOrbPassThrough(
  send: (ignore: boolean) => Promise<PassThroughReply> = ignore => window.mnemo.orbFloat.passThrough(ignore),
): () => void {
  let ignoring = false;
  let unsupported = false;

  const ask = (ignore: boolean): void => {
    if (unsupported || ignore === ignoring) return;
    ignoring = ignore;
    withDeadlineCode(send(ignore), 'ORB_TIMEOUT')
      .then(r => {
        if (!r.success) { console.warn('[orb] click-through refused:', r.error); return; }
        // Linux: a window that ignored the mouse would never get the pointer back.
        if (r.data?.supported === false) { unsupported = true; ignoring = false; }
      })
      .catch((err: unknown) => console.warn('[orb] click-through failed:', err instanceof Error ? err.message : err));
  };

  const onMove = (e: MouseEvent): void => {
    ask(!orbHitsAt(e.clientX, e.clientY, window.innerWidth, window.innerHeight, e.buttons) && !onRingTool(e.clientX, e.clientY));
  };
  // A quick flick out of the window may skip the margin: out is never on the orb.
  const onLeave = (e: MouseEvent): void => { if (e.buttons === 0) ask(true); };

  document.addEventListener('mousemove', onMove);
  document.documentElement.addEventListener('mouseleave', onLeave);
  return () => {
    document.removeEventListener('mousemove', onMove);
    document.documentElement.removeEventListener('mouseleave', onLeave);
    ask(false);
  };
}
