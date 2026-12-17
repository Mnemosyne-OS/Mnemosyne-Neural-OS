// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * notesLayout.test — what the Notes window gives up as it narrows.
 *
 * The case that produced the report is the first one: at the widget's own
 * minimum width the three fixed blocks asked for more room than the window has,
 * and a panel that cannot shrink pushes its neighbours OUT — which is why the
 * editor's toolbar buttons were cut in half by the right edge.
 */
import { describe, it, expect } from 'vitest';
import {
  EDITOR_MIN, INSPECTOR_W, RIBBON_W, SIDEBAR_MIN, layoutForWidth,
} from './notesLayout';

const want = (width: number, preferredSidebar = 240, wantsSidebar = true) =>
  layoutForWidth({ width, preferredSidebar, wantsSidebar });

describe('an unmeasured box', () => {
  it('takes NOTHING away — it has no number to take it away on', () => {
    for (const w of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const l = want(w);
      expect(l.measured).toBe(false);
      expect(l.sidebarMode).toBe('column');
      expect(l.inspectorAllowed).toBe(true);
      expect(l.splitAllowed).toBe(true);
      // The width the human dragged to, not a computed cap: capping an
      // unmeasured box fabricates a number.
      expect(l.sidebarWidth).toBe(240);
    }
  });

  it('says nothing about a box smaller than its own ribbon', () => {
    expect(want(RIBBON_W - 1).measured).toBe(false);
  });
});

describe('a window with room', () => {
  it('keeps everything and the full margins', () => {
    const l = want(1600);
    expect(l).toMatchObject({
      sidebarMode: 'column', sidebarWidth: 240,
      inspectorAllowed: true, editorPad: 40, splitAllowed: true, measured: true,
    });
  });

  it('never lets the tree take more than its share, however wide it was dragged', () => {
    // 560 on a wide window is an intention; the same 560 on a 700px window is
    // the same number somewhere it means something else.
    expect(want(1600, 560).sidebarWidth).toBe(560);
    expect(want(900, 560).sidebarWidth).toBe(Math.floor((900 - RIBBON_W) * 0.4));
  });
});

describe('as it narrows, in order', () => {
  it('drops the inspector before the tree', () => {
    // 48 + 240 + 280 + 320 = 888 is the last width that holds everything.
    expect(want(888).inspectorAllowed).toBe(true);
    const tight = want(887);
    expect(tight.inspectorAllowed).toBe(false);
    expect(tight.sidebarMode).toBe('column');
  });

  it('drops the inspector WHOLE — a squeezed one is an unreadable one', () => {
    const l = want(700);
    expect(l.inspectorAllowed).toBe(false);
    // There is no half-width inspector in the model at all.
    expect(INSPECTOR_W).toBe(280);
  });

  it('tightens the margins only once the column is genuinely narrow', () => {
    // Width 1600 → a 1032px writing column once the tree and inspector are out.
    expect(want(1600).editorPad).toBe(40);
    // 1100 − 48 − 200 − 280 = 572.
    expect(want(1100, 200).editorPad).toBe(24);
    // 900 − 48 − 200 − 280 = 372: every pixel of margin is a pixel of text.
    expect(want(900, 200).editorPad).toBe(12);
  });

  it('floats the tree over the editor rather than deleting it', () => {
    // 48 + 200 + 320 = 568: below that a column leaves no writing room.
    expect(want(568, 200).sidebarMode).toBe('column');
    const narrow = want(560, 200);
    expect(narrow.sidebarMode).toBe('overlay');
    // 🚨 Still a width, and still open: the ribbon's chevron must keep meaning
    // something. A control that opens nothing is a dead control.
    expect(narrow.sidebarWidth).toBeGreaterThanOrEqual(SIDEBAR_MIN);
  });

  it('leaves the writing column its full width under an overlay', () => {
    // An overlay is out of the flow: the editor does not also pay for it.
    const l = want(560, 200);
    expect(l.sidebarMode).toBe('overlay');
    expect(l.editorPad).toBe(12);
    expect(l.inspectorAllowed).toBe(false);
  });

  it('holds a real editor at the widget’s own minimum width', () => {
    // The promise `minW: 400` makes. 48 + 320 = 368 ≤ 400.
    const l = want(400);
    expect(l.sidebarMode).toBe('overlay');
    expect(l.inspectorAllowed).toBe(false);
    expect(400 - RIBBON_W).toBeGreaterThanOrEqual(EDITOR_MIN);
  });
});

describe('the split', () => {
  it('needs two writing columns’ worth of room', () => {
    expect(want(1600).splitAllowed).toBe(true);
    // 48 + 240 + 640 = 928 is the last width that holds two columns.
    expect(want(928).splitAllowed).toBe(true);
    expect(want(927).splitAllowed).toBe(false);
  });
});

describe('what the human asked for', () => {
  it('is never overwritten — a collapsed tree stays collapsed at any width', () => {
    expect(want(1600, 240, false).sidebarMode).toBe('hidden');
    expect(want(400, 240, false).sidebarMode).toBe('hidden');
  });

  it('comes back untouched when the room does', () => {
    // The narrow layout is a presentation answer, not a setting change: the
    // same input at a wide width gives the full layout again.
    const narrow = want(500, 320);
    const wide = want(1600, 320);
    expect(narrow.inspectorAllowed).toBe(false);
    expect(wide.inspectorAllowed).toBe(true);
    expect(wide.sidebarWidth).toBe(320);
  });
});
