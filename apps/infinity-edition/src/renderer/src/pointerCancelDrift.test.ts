// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * pointerCancelDrift.test.ts — a window `pointerup` never travels alone.
 *
 * 🚨 `pointercancel` fires when the BROWSER takes the pointer back: a touch
 * promoted into a scroll, the window losing system focus, a `touch-action`
 * giving way, a stylus leaving range. When it fires, **no `pointerup` follows,
 * ever**. A gesture machine that only listens for `pointerup` therefore never
 * learns the gesture ended: its `pointermove` stays on `window` and keeps
 * moving the thing it was dragging for the rest of the session.
 *
 * On 2026-09-04 the census found it handled in exactly ONE file of twelve —
 * `ShellCardStack` — and missing from the drag and the resize of every window,
 * both canvas ornaments, the plane's own pan, the agenda's range selection, the
 * chat sidebar, the graph's node panels and the 3D spine view.
 *
 * ## Why a guard and not just the fix
 *
 * The same reason `dismissEventDrift` exists next door: this defect is
 * invisible on a mouse that behaves, every new gesture is copied from an
 * existing one, and eleven of the twelve had already been copied from the one
 * that got it right. A fix without a guard is a fix with an expiry date.
 *
 * ## What this does NOT check
 *
 * That the cancel handler does the RIGHT thing — and that is the harder half.
 * A cancelled gesture is not a finished one: `pointerup` commits (a position, a
 * size, a selection, a persisted width), and `pointercancel` must not. Aliasing
 * the two is a real bug wearing the shape of a fix, and only a behavioural test
 * catches it — see `widgetShellInteraction.slot.test.ts`, where the naive alias
 * kills eleven assertions. Three files here alias deliberately and say why in
 * their own comments; this file only asserts that the event is not ignored.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = __dirname;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(name) && !name.includes('.test.')) out.push(full);
  }
  return out;
}

/** `window.addEventListener('pointerup', …)` — the registration that binds. */
const ADDS_UP = /window\.addEventListener\(\s*['"]pointerup['"]/;
const ADDS_CANCEL = /window\.addEventListener\(\s*['"]pointercancel['"]/;

describe('every window pointerup has a pointercancel beside it', () => {
  const files = walk(ROOT);

  it('finds the renderer sources at all', () => {
    // 🪤 Without this, a broken walk turns the guard below into a green no-op
    // that asserts nothing about zero files.
    expect(files.length).toBeGreaterThan(300);
  });

  it('no file listens for pointerup on window without also listening for pointercancel', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, 'utf-8');
      if (!ADDS_UP.test(src)) continue;
      if (!ADDS_CANCEL.test(src)) offenders.push(relative(ROOT, file).replace(/\\/g, '/'));
    }
    expect(
      offenders,
      'these take a pointer gesture and never learn the browser cancelled it — '
      + 'the drag keeps running on every mouse move for the rest of the session',
    ).toEqual([]);
  });

  it('removes the cancel listener wherever it removes the up listener', () => {
    // Half a fix leaks: a cancel handler left on `window` still runs its
    // restore path, so a LATER cancelled gesture anywhere snaps this thing back
    // to a position it left long ago.
    const offenders: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, 'utf-8');
      const removesUp = (src.match(/window\.removeEventListener\(\s*['"]pointerup['"]/g) ?? []).length;
      const removesCancel = (src.match(/window\.removeEventListener\(\s*['"]pointercancel['"]/g) ?? []).length;
      if (removesUp > 0 && removesCancel < removesUp) {
        offenders.push(`${relative(ROOT, file).replace(/\\/g, '/')} (${removesUp} up, ${removesCancel} cancel)`);
      }
    }
    expect(offenders, 'a cancel listener that outlives its gesture').toEqual([]);
  });
});
