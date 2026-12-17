// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalEnginePanel.styles — the static CSS shapes `LocalEnginePanel` draws in.
 *
 * Split out of the component file, which was carrying these past the
 * repo's 600-line ceiling on top of its own logic. None of this reads
 * `this` or closes over the component's state — every value here is a
 * constant object, so the move is byte-identical to what was inline.
 *
 * @module studio/LocalEnginePanel.styles
 */

/**
 * The share of the studio this panel may ever occupy.
 *
 * A share, not a pixel count: the widget is resizable, and 300px is a third of
 * a tall studio and all of a short one. The cap rides the PANEL rather than its
 * body, because the panel is the flex item whose parent has a real height —
 * a percentage against an auto-height box resolves to nothing.
 */
const FOLD_MAX_SHARE = '40%';

/** No frame of its own: this is a section BODY, and the page (or the studio)
 *  already draws the box around it. Two nested boxes is what made it read as a
 *  foreign block dropped into the settings page. */
export const panelStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0, minWidth: 0,
};

/** The fold line. Reads like the palette's module headers, because it is one. */
export const foldHeaderStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, width: '100%', flexShrink: 0,
  padding: '6px 8px', borderRadius: 8,
  fontSize: 10.5, letterSpacing: '0.06em', textTransform: 'uppercase',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)',
};

export const foldToggleStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 0,
  padding: 0, font: 'inherit', letterSpacing: 'inherit', textTransform: 'inherit',
  cursor: 'pointer', textAlign: 'left',
  background: 'transparent', border: 'none', color: 'inherit',
};

/** What is parked in RAM. Loud enough to notice, quiet enough to ignore. */
export const memChipStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0,
  padding: '1px 6px', borderRadius: 999,
  fontSize: 9.5, letterSpacing: 0, textTransform: 'none',
  border: '1px solid var(--accent-warning-text, #e0a030)',
  color: 'var(--accent-warning-text, #e0a030)',
};

export const releaseBtnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0,
  padding: '2px 8px', borderRadius: 7,
  fontSize: 10, letterSpacing: 0, textTransform: 'none', cursor: 'pointer',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)',
};

/**
 * 🚨 The ceiling, and why the studio needed one.
 *
 * `rootStyle` is a column of height 100% with NO overflow, so a child taller
 * than its share does not scroll — it pushes. Sixteen model rows pushed the
 * board to zero height and the prompt bar clean off the bottom edge, with no
 * scrollbar and no way back: picking "on this machine" read as the panel having
 * REPLACED the board (field 2026-08-28). The panel now owns a share of the
 * studio and scrolls inside it; everything below keeps its room.
 */
export const cappedStyle: React.CSSProperties = {
  maxHeight: FOLD_MAX_SHARE, minHeight: 0,
};

export const foldBodyStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 6,
  minHeight: 0, overflowY: 'auto', overflowX: 'hidden',
};

/** The page's own status shape, for the wait and for the failure. */
export const statusRowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8, padding: '14px 16px', borderRadius: 12,
  fontSize: 12.5, background: 'var(--bg-surface)', border: '1.5px solid var(--border-subtle)',
  color: 'var(--text-muted)',
};

export const retryBtnStyle: React.CSSProperties = {
  padding: '5px 12px', borderRadius: 7, fontSize: 11.5, cursor: 'pointer',
  background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)',
};

export const rowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8, minWidth: 0,
  padding: '10px 13px', borderRadius: 10,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
};

export const btnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, padding: '4px 8px', borderRadius: 7,
  cursor: 'pointer', fontSize: 10.5,
  background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};
