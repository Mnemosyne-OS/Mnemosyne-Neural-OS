// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesLayout — what gives way when the Notes window gets narrow, and in what
 * order.
 *
 * ## The bug this replaces
 *
 * The window was three fixed blocks and one elastic one: a 48px ribbon, a
 * sidebar of 200–560px with `flexShrink: 0`, an inspector of exactly 280px with
 * `flexShrink: 0`, and the writing column taking whatever was left. At the
 * widget's own minimum width (400px) that is 568px of chrome for 400px of
 * window — the writing column is not merely small, it is NEGATIVE, and what the
 * eye actually sees is the editor's toolbar pushed past the right edge with its
 * buttons cut in half (field call 2026-08-30: « la partie redimension sur axe X
 * n'est pas assez responsive »).
 *
 * A panel that cannot shrink does not fail politely. It pushes its neighbours
 * out of the window, and the controls that leave are the ones at the end of a
 * row — which is where the close and split buttons live.
 *
 * ## The order of sacrifice
 *
 * Most useful last. The writing column is why the window exists, so it is never
 * the thing that gives:
 *
 *   1. **the inspector** — metadata about the note you are already reading;
 *   2. **the editor's margins** — comfort, not information;
 *   3. **the sidebar as a COLUMN** — it becomes an overlay, not nothing: the
 *      ribbon's chevron still opens it, and a chevron that opens nothing is a
 *      dead button. The tree is how you reach another note; it may cover the
 *      editor for a moment, it may not be deleted from the app;
 *   4. **the split** — two writing columns need two writing columns' worth.
 *
 * ## 🚨 An unmeasured box decides NOTHING
 *
 * Before the first ResizeObserver the width is 0, and every rule below would
 * read that as "narrowest possible" — the window would open fully collapsed and
 * unfold a frame later, which reads as a glitch and, worse, is a layout chosen
 * from a number nobody measured. `layoutForWidth` returns the comfortable
 * layout for any width it cannot trust, and only starts taking things away once
 * a real measurement exists. Same rule as the vault Pad's far view (doc 59
 * §6.7): a cap computed on an unmeasured box FABRICATES a number.
 *
 * 🚨 It also never writes back to the human's own preferences. Auto-hiding the
 * inspector is a *presentation* answer to a transient width; the stored
 * "I want the inspector" survives it and comes back when there is room. An
 * automatic behaviour that overwrites a setting is indistinguishable, next
 * session, from the human having changed their mind.
 *
 * @module widgets/notes/notesLayout
 */

/** The vertical icon rail. Always present — it carries the sidebar's toggle. */
export const RIBBON_W = 48;

/** The inspector's own width. It does not shrink; it leaves or it stays whole. */
export const INSPECTOR_W = 280;

/**
 * The narrowest a writing column may be before something else has to go.
 *
 * Under this a note is a word per line. Chosen so the widget's own minimum
 * (400px) is honest: 48 + 320 = 368 ≤ 400, i.e. at its smallest the window
 * still holds a real editor rather than a promise.
 */
export const EDITOR_MIN = 320;

/** Below this a file tree shows ellipses, not names — it becomes an overlay. */
export const SIDEBAR_MIN = 200;

/**
 * The most of the window the tree may take when it is a column.
 *
 * A human who dragged it to 560px meant it on a wide window; the same 560px on
 * a 700px window is not that intention, it is the same number in a place where
 * it means something else.
 */
export const SIDEBAR_MAX_SHARE = 0.4;

export type SidebarMode = 'column' | 'overlay' | 'hidden';

export interface NotesLayout {
  /** How the file tree is placed. */
  sidebarMode: SidebarMode;
  /** Its width in px — meaningful for 'column' and 'overlay', 0 when hidden. */
  sidebarWidth: number;
  /** Whether the note inspector has room to be shown at all. */
  inspectorAllowed: boolean;
  /** Horizontal padding of the writing column, px per side. */
  editorPad: number;
  /** Whether a second pane can be opened beside the first. */
  splitAllowed: boolean;
  /**
   * True when this layout was computed from a real measurement. False means
   * "nothing has been measured yet, so nothing has been taken away".
   */
  measured: boolean;
}

export interface NotesLayoutInput {
  /** Content width of the whole notes app, in layout px. 0 = not measured. */
  width: number;
  /** The width the human dragged the tree to. */
  preferredSidebar: number;
  /** False when the human collapsed the tree themselves. */
  wantsSidebar: boolean;
}

/** The layout of a window with all the room it wants — and the honest answer
 *  for a box nobody has measured. */
function comfortable(input: NotesLayoutInput): NotesLayout {
  return {
    sidebarMode: input.wantsSidebar ? 'column' : 'hidden',
    sidebarWidth: input.wantsSidebar ? input.preferredSidebar : 0,
    inspectorAllowed: true,
    editorPad: 40,
    splitAllowed: true,
    measured: false,
  };
}

/**
 * @param input - The measured width and what the human asked for
 * @returns What to draw at that width, without changing what they asked for
 */
export function layoutForWidth(input: NotesLayoutInput): NotesLayout {
  const { width, wantsSidebar } = input;
  // Not measured, or a measurement that cannot be true: decide nothing.
  if (!Number.isFinite(width) || width <= 0) return comfortable(input);

  const avail = width - RIBBON_W;
  // A box smaller than its own ribbon is mid-animation, not a layout.
  if (avail <= 0) return comfortable(input);

  // ── The tree ──────────────────────────────────────────────────────────────
  let sidebarMode: SidebarMode = 'hidden';
  let sidebarWidth = 0;
  if (wantsSidebar) {
    const capped = Math.min(input.preferredSidebar, Math.floor(avail * SIDEBAR_MAX_SHARE));
    if (capped >= SIDEBAR_MIN && avail - capped >= EDITOR_MIN) {
      sidebarMode = 'column';
      sidebarWidth = capped;
    } else {
      // Over the editor rather than gone: the ribbon's chevron must keep
      // meaning something. Never wider than the window it floats over.
      sidebarMode = 'overlay';
      sidebarWidth = Math.min(input.preferredSidebar, Math.max(SIDEBAR_MIN, avail));
    }
  }

  // ── What is left to write in ──────────────────────────────────────────────
  // An overlay takes nothing from the flow, so the editor keeps the full width.
  const editorBox = avail - (sidebarMode === 'column' ? sidebarWidth : 0);

  // ── The inspector ─────────────────────────────────────────────────────────
  // It leaves whole or stays whole; a squeezed 280px panel of labels and scores
  // is not a smaller inspector, it is an unreadable one.
  const inspectorAllowed = editorBox - INSPECTOR_W >= EDITOR_MIN;

  // ── Margins ───────────────────────────────────────────────────────────────
  const writing = inspectorAllowed ? editorBox - INSPECTOR_W : editorBox;
  const editorPad = writing >= 720 ? 40 : writing >= 520 ? 24 : 12;

  return {
    sidebarMode,
    sidebarWidth,
    inspectorAllowed,
    editorPad,
    // Two writing columns need two writing columns' worth of room.
    splitAllowed: editorBox >= EDITOR_MIN * 2,
    measured: true,
  };
}
