// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * recorderCss.ts — the Recorder's stylesheet (doc 112 §14), out of the widget
 * so the widget stays a component file (Fast Refresh refuses a module that
 * exports both).
 *
 * House style (skill `style-cartouche`): liquid glass on every control, green
 * for what is chosen, icons for view settings, no paragraph of explanation.
 * Every colour is a theme variable; the glass tokens are DERIVED from the
 * text colour, so they hold in both themes and stay readable when perf mode
 * strips every `backdrop-filter` (a 7 % fill still reads, a transparent one
 * would not).
 */

export const RECORDER_CSS = `
.rec-root {
  --rec-fill: color-mix(in srgb, var(--text-primary) 6%, transparent);
  --rec-fill-hover: color-mix(in srgb, var(--text-primary) 10%, transparent);
  --rec-edge: color-mix(in srgb, var(--text-primary) 14%, transparent);
  --rec-shine: color-mix(in srgb, var(--text-primary) 12%, transparent);
  --rec-chosen: var(--accent-success-text);
  --rec-danger: var(--accent-danger);
  --rec-work: var(--accent);
  display: flex; flex-direction: column; height: 100%; min-height: 0; gap: 12px; padding: 12px;
  color: var(--text-primary); font-size: 12px;
  /* The window's own width decides the layout, not a fullscreen flag: a wide
     window gets the two columns too (doc 112 §17). */
  container-type: inline-size; position: relative;
}

/* ── Glass ─────────────────────────────────────────────────────────────── */
.rec-glass {
  background: var(--rec-fill); border: 1px solid var(--rec-edge); color: var(--text-primary);
  border-radius: 10px; backdrop-filter: blur(14px) saturate(160%); -webkit-backdrop-filter: blur(14px) saturate(160%);
  box-shadow: inset 0 1px 0 var(--rec-shine), 0 6px 18px -12px color-mix(in srgb, var(--bg-panel) 70%, transparent);
}
button.rec-glass {
  display: inline-flex; align-items: center; gap: 6px; padding: 6px 11px; font: inherit; font-size: 12px;
  cursor: pointer; transition: background .15s, border-color .15s, transform .1s;
}
button.rec-glass:hover:not(:disabled) { background: var(--rec-fill-hover); }
button.rec-glass:active:not(:disabled) { transform: translateY(1px); }
button.rec-glass:disabled { opacity: .45; cursor: default; }
button.rec-glass:focus-visible { outline: 2px solid var(--rec-work); outline-offset: 1px; }
.rec-primary { background: color-mix(in srgb, var(--rec-chosen) 22%, var(--rec-fill)); border-color: color-mix(in srgb, var(--rec-chosen) 55%, transparent); }
.rec-danger { background: color-mix(in srgb, var(--rec-danger) 20%, var(--rec-fill)); border-color: color-mix(in srgb, var(--rec-danger) 55%, transparent); }
.rec-danger-text { color: var(--accent-danger-text); }
.rec-icon-btn { width: 30px; height: 30px; padding: 0 !important; justify-content: center; }
.rec-chosen { background: color-mix(in srgb, var(--rec-chosen) 18%, var(--rec-fill)) !important; border: 1.5px solid var(--rec-chosen) !important;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--rec-chosen) 18%, transparent), inset 0 1px 0 var(--rec-shine); }

/* ── Capture card ──────────────────────────────────────────────────────── */
.rec-card { padding: 12px; border-radius: 14px; display: flex; flex-direction: column; gap: 10px; }
/* The two modes (doc 249 §6), two tiles side by side. The chosen one carries
   the app's accent and a tick (style-cartouche §2): theme variables only. */
.rec-modes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
button.rec-mode { position: relative; justify-content: center; padding: 9px 10px; font-size: 12.5px; font-weight: 600; min-width: 0; }
.rec-mode span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rec-mode-chosen { background: var(--accent-soft) !important; border-color: color-mix(in srgb, var(--accent) 55%, transparent) !important; }
.rec-mode-chosen::after { content: '✓'; position: absolute; top: -7px; right: -7px; width: 17px; height: 17px; border-radius: 50%;
  display: grid; place-items: center; background: var(--accent); color: var(--text-on-accent); font-size: 10px; font-weight: 700; }
/* A music take's row: nothing to open, so its text is not a button. */
.rec-take-main { flex: 1; min-width: 0; }
.rec-takes { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.rec-capture-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rec-record { padding: 9px 16px !important; font-weight: 600; font-size: 13px !important; gap: 9px !important; }
.rec-record-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--rec-danger); flex-shrink: 0;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--rec-danger) 22%, transparent); }
.rec-recording .rec-record-dot { animation: rec-pulse 1.4s ease-in-out infinite; }
@keyframes rec-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
.rec-clock { font-family: var(--font-mono); font-size: 18px; font-variant-numeric: tabular-nums; }
.rec-spacer { flex: 1; }
.rec-meters { display: grid; grid-template-columns: auto 1fr; gap: 6px 10px; align-items: center; }
.rec-meter-label { font-size: 11px; color: var(--text-muted); }
.rec-meter { height: 6px; border-radius: 3px; overflow: hidden; background: var(--rec-fill); border: 1px solid var(--rec-edge); }
.rec-meter-fill { height: 100%; background: var(--rec-chosen); transition: width 100ms linear; }
.rec-line { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--text-muted); line-height: 1.4; }
.rec-line-warn { color: var(--accent-danger-text); }

/* ── Menus (row actions, import) ───────────────────────────────────────── */
.rec-menu-anchor { position: relative; }
.rec-menu { position: absolute; right: 0; top: calc(100% + 4px); z-index: 20; min-width: 200px; padding: 4px;
  display: flex; flex-direction: column; border-radius: 12px; background: var(--bg-panel); }
.rec-menu-item { display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 10px; border: none;
  border-radius: 8px; background: none; color: var(--text-primary); font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
.rec-menu-item:hover:not(:disabled) { background: var(--rec-fill-hover); }
.rec-menu-item:disabled { opacity: .45; cursor: default; }
.rec-menu-item.rec-danger-text { color: var(--accent-danger-text); }
.rec-menu-sep { height: 1px; margin: 4px 6px; background: var(--rec-edge); }
.rec-menu-hint { margin-left: auto; font-size: 10px; color: var(--text-muted); }

/* ── Library ───────────────────────────────────────────────────────────── */
.rec-library { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.rec-lib-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rec-lib-title { font-size: 13px; font-weight: 600; }
.rec-lib-meta { font-size: 11px; color: var(--text-muted); }
.rec-toolbar { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.rec-search { flex: 1 1 160px; min-width: 120px; display: flex; align-items: center; gap: 6px; padding: 0 10px; height: 30px; }
.rec-search input { flex: 1; min-width: 0; border: none; background: none; outline: none; color: var(--text-primary); font: inherit; font-size: 12px; }
.rec-chips { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
.rec-chip { padding: 5px 10px !important; font-size: 11px !important; white-space: nowrap; }
.rec-chip-count { color: var(--text-muted); font-variant-numeric: tabular-nums; }
.rec-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding: 2px 2px 8px;
  container-type: inline-size; }
/* A narrow list keeps the title readable: the row player drops its wave and
   keeps its button and clock (doc 112 §14.3 measured 39 px of title once). */
@container (max-width: 420px) { .rec-player-compact .rec-player-wave { display: none; } }

/* ── A row ─────────────────────────────────────────────────────────────── */
.rec-row { position: relative; display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-radius: 12px;
  background: var(--rec-fill); border: 1px solid var(--rec-edge); transition: background .15s, border-color .15s; }
.rec-row:hover { background: var(--rec-fill-hover); }
.rec-row.rec-selected { border-color: var(--rec-chosen); background: color-mix(in srgb, var(--rec-chosen) 10%, var(--rec-fill)); }
.rec-row-icon { width: 30px; height: 30px; border-radius: 9px; display: flex; align-items: center; justify-content: center; flex-shrink: 0;
  background: color-mix(in srgb, var(--rec-work) 14%, transparent); color: var(--rec-work); }
.rec-row-main { flex: 1; min-width: 0; text-align: left; background: none; border: none; padding: 0; font: inherit; color: inherit; cursor: pointer; }
.rec-row-main:disabled { cursor: default; }
/* The open button reaches the whole row or tile: a press anywhere that is not
   another control opens it. The controls sit above that surface. */
.rec-row-main::after { content: ''; position: absolute; inset: 0; border-radius: inherit; }
.rec-row-actions, .rec-check, .rec-tile-go { position: relative; z-index: 1; }
/* An open menu lifts its row above the next one, whose controls would cover it. */
.rec-row-menu-open { z-index: 30; }
.rec-row-title { font-size: 13px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rec-row-meta { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; font-size: 11px; color: var(--text-muted); margin-top: 2px; }
.rec-row-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
.rec-check { width: 18px; height: 18px; border-radius: 6px; border: 1.5px solid var(--rec-edge); flex-shrink: 0;
  display: flex; align-items: center; justify-content: center; background: none; cursor: pointer; color: var(--bg-panel); padding: 0; }
.rec-check.rec-on { background: var(--rec-chosen); border-color: var(--rec-chosen); }
.rec-row-note { font-size: 11px; margin-top: 3px; color: var(--accent-danger-text); overflow-wrap: anywhere; }

/* ── Folders, the drag, the wide grid (doc 112 §18) ────────────────────── */
/* The target under a dragged recording, the same green as what is chosen. */
.rec-drop-over { outline: 2px dashed var(--rec-chosen) !important; outline-offset: -2px;
  background: color-mix(in srgb, var(--rec-chosen) 10%, var(--rec-fill)) !important; }
.rec-dragging { opacity: .45; }
.rec-row[draggable="true"] { cursor: grab; }
.rec-tiles { flex: 1; min-height: 0; display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 14px; }
.rec-side { display: flex; flex-direction: column; gap: 2px; padding: 8px; border-radius: 14px; overflow-y: auto; min-height: 0; }
.rec-side-label { font-size: 10.5px; text-transform: uppercase; letter-spacing: .06em; color: var(--text-muted); padding: 10px 8px 4px; }
.rec-side-item { display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 9px; border: 1px solid transparent;
  border-radius: 9px; background: none; color: var(--text-primary); font: inherit; font-size: 12.5px; text-align: left; cursor: pointer;
  transition: background .15s, border-color .15s; }
.rec-side-item:hover { background: var(--rec-fill-hover); }
.rec-side-item:focus-visible { outline: 2px solid var(--rec-work); outline-offset: 1px; }
.rec-side-item svg { flex-shrink: 0; color: var(--text-secondary); }
.rec-side-chosen { background: color-mix(in srgb, var(--rec-chosen) 16%, var(--rec-fill)); border-color: color-mix(in srgb, var(--rec-chosen) 55%, transparent); }
.rec-side-chosen svg { color: var(--rec-chosen); }
.rec-side-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rec-side-count { font-size: 11px; color: var(--text-muted); font-variant-numeric: tabular-nums; }
.rec-side-new { color: var(--text-secondary); margin-top: 6px; }
.rec-side-create { padding: 4px 2px; }
.rec-pane { min-width: 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; padding: 2px 4px 12px 2px; }
.rec-pane-section { display: flex; flex-direction: column; gap: 8px; }
.rec-pane-title { margin: 0; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--text-muted); }
.rec-pane-folder { display: flex; flex-direction: column; gap: 12px; }
.rec-tile-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 10px; }
/* A tile is the row laid out as a card: icon and actions on top, the words
   under them. Same elements, so the menu and the player are the row's own. */
.rec-tile { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; grid-template-rows: auto 1fr auto;
  grid-template-areas: "icon . actions" "main main main" "go go go"; align-items: start; gap: 8px 10px;
  padding: 14px; min-height: 150px; border-radius: 16px; }
.rec-tile .rec-row-icon { grid-area: icon; width: 34px; height: 34px; border-radius: 11px; }
.rec-tile .rec-check { grid-area: icon; align-self: center; }
.rec-tile .rec-check ~ .rec-row-icon { display: none; }
.rec-tile .rec-row-actions { grid-area: actions; }
.rec-tile .rec-row-main, .rec-tile .rec-row-rename { grid-area: main; align-self: start; display: flex; flex-direction: column; gap: 6px; }
.rec-tile .rec-row-title { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
  font-size: 14px; font-weight: 600; line-height: 1.3; }
.rec-tile .rec-row-meta { margin-top: 0; }
/* Facts in a row read as one line: « 2 · 33:00 · 60.4 MB », never « 2 33:00 60.4 MB ». */
.rec-facts { font-variant-numeric: tabular-nums; }
.rec-facts > span + span::before { content: '·'; margin-right: 6px; color: var(--text-muted); }
.rec-tile-go { grid-area: go; align-self: end; justify-content: center; width: 100%; padding: 9px 12px !important; font-weight: 600; }
/* The tile's player is a single round button: no pill around the circle. */
.rec-tile .rec-player-compact { background: none; border-color: transparent; box-shadow: none; padding: 0; backdrop-filter: none; }
.rec-tile .rec-player-compact .rec-player-wave { display: none; }
/* The clock only while it plays: at rest it says nothing the facts line does not. */
.rec-tile .rec-player-compact:not(.rec-player-on) .rec-player-time { display: none; }
.rec-tile .rec-player-btn { width: 30px; height: 30px; }
button.rec-folder-tile { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 14px; min-height: 128px;
  border-radius: 14px; font-size: 12px; text-align: left; }
.rec-folder-icon { width: 42px; height: 42px; border-radius: 12px; display: flex; align-items: center; justify-content: center;
  background: color-mix(in srgb, var(--rec-chosen) 14%, transparent); color: var(--rec-chosen); }
.rec-folder-name { margin-top: auto; max-width: 100%; font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ── Pills and badges ──────────────────────────────────────────────────── */
.rec-pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 10.5px;
  font-weight: 500; white-space: nowrap; border: 1px solid var(--rec-edge); color: var(--text-secondary); }
.rec-pill-ok { color: var(--rec-chosen); border-color: color-mix(in srgb, var(--rec-chosen) 45%, transparent);
  background: color-mix(in srgb, var(--rec-chosen) 10%, transparent); }
.rec-pill-work { color: var(--rec-work); border-color: color-mix(in srgb, var(--rec-work) 45%, transparent);
  background: color-mix(in srgb, var(--rec-work) 10%, transparent); }
.rec-pill-warn { color: var(--accent-danger-text); border-color: color-mix(in srgb, var(--rec-danger) 45%, transparent);
  background: color-mix(in srgb, var(--rec-danger) 10%, transparent); }
.rec-badge { display: inline-flex; align-items: center; gap: 3px; font-size: 10.5px; color: var(--text-muted); }

/* ── Progress, loading ─────────────────────────────────────────────────── */
.rec-progress { height: 4px; border-radius: 2px; overflow: hidden; background: var(--rec-fill); }
.rec-progress-fill { height: 100%; background: var(--rec-work); transition: width .3s ease; }
.rec-progress-indeterminate .rec-progress-fill { width: 35%; animation: rec-slide 1.2s ease-in-out infinite; }
@keyframes rec-slide { 0% { transform: translateX(-100%); } 100% { transform: translateX(300%); } }
.rec-skeleton { height: 50px; border-radius: 12px; background: linear-gradient(90deg, var(--rec-fill) 25%, var(--rec-fill-hover) 50%, var(--rec-fill) 75%);
  background-size: 200% 100%; animation: rec-shimmer 1.4s linear infinite; }
@keyframes rec-shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }
.rec-status-card { padding: 10px 12px; border-radius: 12px; display: flex; flex-direction: column; gap: 6px; }
.rec-status-row { display: flex; align-items: center; gap: 8px; }
.rec-status-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ── Empty state, drop overlay, bulk bar ───────────────────────────────── */
.rec-empty { flex: 1; min-height: 160px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  border: 1.5px dashed var(--rec-edge); border-radius: 14px; padding: 20px; text-align: center; color: var(--text-muted); }
.rec-empty-icon { width: 44px; height: 44px; border-radius: 14px; display: flex; align-items: center; justify-content: center;
  background: var(--rec-fill); color: var(--text-secondary); }
.rec-drop { position: absolute; inset: 0; z-index: 30; border-radius: 14px; display: flex; flex-direction: column; align-items: center;
  justify-content: center; gap: 8px; font-size: 13px; font-weight: 600; color: var(--rec-chosen); pointer-events: none;
  border: 2px dashed var(--rec-chosen); background: color-mix(in srgb, var(--rec-chosen) 10%, var(--bg-panel)); }
.rec-bulk { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 8px; border-radius: 12px; }
.rec-bulk-count { font-weight: 600; margin-right: auto; }

/* ── The player and its voice wave ─────────────────────────────────────── */
.rec-player { padding: 8px 10px; border-radius: 12px; display: flex; flex-direction: column; gap: 6px;
  transition: border-color .25s, box-shadow .25s; }
.rec-player-on { border-color: color-mix(in srgb, var(--rec-work) 55%, transparent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--rec-work) 14%, transparent), 0 0 22px -6px color-mix(in srgb, var(--rec-work) 60%, transparent),
    inset 0 1px 0 var(--rec-shine); }
.rec-player-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
.rec-player-btn { flex-shrink: 0; border-radius: 50% !important; }
.rec-player-wave { flex: 1; min-width: 0; height: 34px; }
.rec-player-time { font-family: var(--font-mono); font-size: 11px; color: var(--text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.rec-player-compact { padding: 3px 6px; border-radius: 999px; gap: 0; }
.rec-player-compact .rec-player-row { gap: 6px; }
.rec-player-compact .rec-player-btn { width: 24px; height: 24px; }
.rec-player-compact .rec-player-wave { height: 22px; width: 90px; flex: 0 1 90px; }
.rec-player-seek { width: 100%; height: 14px; margin: 0; accent-color: var(--rec-work); cursor: pointer; background: none; }
.rec-wave { display: block; overflow: visible; }
.rec-wave path { fill: none; stroke-linecap: round; stroke-linejoin: round; transition: stroke-opacity .3s; }
.rec-wave-a { stroke: var(--rec-work); stroke-width: 2; stroke-opacity: .55; }
.rec-wave-b { stroke: var(--rec-chosen); stroke-width: 1.5; stroke-opacity: .35; }
.rec-wave-c { stroke: var(--text-primary); stroke-width: 1; stroke-opacity: .18; }
.rec-wave-on .rec-wave-a { stroke-opacity: .95; filter: drop-shadow(0 0 4px color-mix(in srgb, var(--rec-work) 70%, transparent)); }
.rec-wave-on .rec-wave-b { stroke-opacity: .7; }
.rec-wave-on .rec-wave-c { stroke-opacity: .35; }
.rec-spin { animation: rec-spin 0.9s linear infinite; }
@keyframes rec-spin { to { transform: rotate(360deg); } }

/* ── Recording: the launch, and the live voice ─────────────────────────── */
/* One ring that leaves the card when the recording starts, then nothing:
   the movement answers the press, it does not keep asking for attention. */
.rec-card.rec-recording { animation: rec-launch 1.1s ease-out 1; border-color: color-mix(in srgb, var(--rec-danger) 45%, transparent); }
@keyframes rec-launch {
  0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--rec-danger) 55%, transparent), inset 0 1px 0 var(--rec-shine); }
  100% { box-shadow: 0 0 0 22px transparent, inset 0 1px 0 var(--rec-shine); }
}
.rec-live-stage { position: relative; height: 56px; border-radius: 12px; overflow: hidden;
  background: radial-gradient(120% 90% at 50% 50%, color-mix(in srgb, var(--rec-work) 16%, transparent), transparent 70%);
  border: 1px solid color-mix(in srgb, var(--rec-work) 22%, transparent); animation: rec-stage-in .45s ease-out 1; }
.rec-live-stage::after { content: ''; position: absolute; top: 0; bottom: 0; width: 30%; pointer-events: none;
  background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--rec-work) 18%, transparent), transparent);
  animation: rec-scan 3.2s ease-in-out infinite; }
@keyframes rec-scan { 0% { left: -30%; } 100% { left: 100%; } }
@keyframes rec-stage-in { from { opacity: 0; transform: scaleY(.4); } to { opacity: 1; transform: none; } }
.rec-live-wave { width: 100%; height: 100%; }

/* ── Transcription: the ring, the wave, the lines arriving ──────────────── */
.rec-hud-band { border-radius: 12px; border-color: color-mix(in srgb, var(--rec-work) 40%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--rec-work) 10%, transparent), 0 0 26px -10px color-mix(in srgb, var(--rec-work) 70%, transparent),
    inset 0 1px 0 var(--rec-shine); animation: rec-stage-in .45s ease-out 1; }
.rec-hud { position: relative; display: flex; align-items: center; gap: 12px; }
.rec-hud-ring { width: 64px; height: 64px; flex-shrink: 0; overflow: visible; }
.rec-hud-ring circle { fill: none; }
.rec-hud-orbit { stroke: var(--rec-work); stroke-opacity: .35; stroke-width: 1; stroke-dasharray: 2 5;
  transform-origin: 32px 32px; animation: rec-spin 14s linear infinite; }
.rec-hud-inner { stroke: var(--rec-chosen); stroke-opacity: .3; stroke-width: 1; stroke-dasharray: 22 10;
  transform-origin: 32px 32px; animation: rec-spin 7s linear infinite reverse; }
.rec-hud-track { stroke: var(--rec-edge); stroke-width: 3; }
.rec-hud-arc { stroke: var(--rec-work); stroke-width: 3; stroke-linecap: round; transition: stroke-dasharray .4s ease;
  filter: drop-shadow(0 0 4px color-mix(in srgb, var(--rec-work) 80%, transparent)); }
.rec-hud-arc-free { transform-origin: 32px 32px; animation: rec-spin 1.6s linear infinite; }
.rec-hud-pct { position: absolute; left: 0; width: 64px; text-align: center; font-family: var(--font-mono);
  font-size: 12px; font-weight: 600; color: var(--text-primary); font-variant-numeric: tabular-nums; pointer-events: none; }
.rec-hud-stage { flex: 1; min-width: 0; height: 56px; border-radius: 12px; position: relative; overflow: hidden;
  background: radial-gradient(120% 90% at 50% 50%, color-mix(in srgb, var(--rec-work) 14%, transparent), transparent 70%); }
.rec-hud-stage::after { content: ''; position: absolute; top: 0; bottom: 0; width: 30%; pointer-events: none;
  background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--rec-work) 16%, transparent), transparent);
  animation: rec-scan 2.6s ease-in-out infinite; }
.rec-tail-line { animation: rec-line-in .55s ease-out 1; }
@keyframes rec-line-in {
  0% { opacity: 0; transform: translateY(6px); text-shadow: 0 0 10px color-mix(in srgb, var(--rec-work) 90%, transparent); }
  60% { opacity: 1; transform: none; }
  100% { text-shadow: none; }
}

/* ── The line being heard ──────────────────────────────────────────────── */
.rec-turn { border-radius: 10px; transition: background .3s, box-shadow .3s; }
.rec-turn-live { background: color-mix(in srgb, var(--rec-work) 10%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--rec-work) 40%, transparent), 0 0 18px -8px color-mix(in srgb, var(--rec-work) 80%, transparent); }
.rec-timecode { background: none; border: none; padding: 0; font: inherit; font-family: var(--font-mono); color: var(--text-muted);
  cursor: pointer; border-radius: 4px; }
.rec-timecode:hover { color: var(--rec-work); text-decoration: underline; }
.rec-timecode:focus-visible { outline: 2px solid var(--rec-work); outline-offset: 1px; }

/* ── A wide window: two columns, the thread scrolls alone ──────────────────
   The player, the transcription, the search and the tools stay in a left
   column; the conversation takes the rest and is the only thing that scrolls.
   Each turn puts who and when in a gutter beside the words: one line less per
   turn, which is most of the length on a long recording. Only when there IS a
   thread (the :has rule), else the right column would be an empty half-screen. The
   panel and the turns carry inline display/gap, hence !important here. */
@container (min-width: 1000px) {
  .rec-tp:has(> .rec-tp-thread) { display: grid !important; grid-template-columns: minmax(340px, 32%) minmax(0, 1fr);
    grid-template-rows: repeat(16, auto) 1fr; column-gap: 28px !important; align-content: stretch; overflow-y: auto; }
  .rec-tp:has(> .rec-tp-thread) > * { grid-column: 1; min-width: 0; }
  .rec-tp > .rec-tp-thread { grid-column: 2; grid-row: 1 / -1; padding: 2px 10px 12px 2px; }
  .rec-tp-thread .rec-turn { display: grid !important; grid-template-columns: 168px minmax(0, 1fr); column-gap: 16px; align-items: start; padding: 6px 8px; }
  .rec-tp-thread .rec-turn-meta { flex-wrap: wrap; row-gap: 2px; padding-top: 3px; }
  .rec-tp-thread .rec-turn-text { font-size: 13px !important; }
}

/* ── From across the board (doc 112 §17) ───────────────────────────────── */
/* Drawn over the body, sized by its own box (container units), one focal
   point per state. A press anywhere on the face brings the camera; the stop
   button of a running transcription sits over the face, bottom right: in a
   small square window the column fills the box, and there the corner only
   covers the end of the wave, never the kicker or the time left.
   The body stays mounted under it, so the ground is --widget-panel-solid
   (resolved on <html>, opaque in every theme): in Glass, --bg-panel inside a
   window is a 4% wash and the session list read through the far face. */
.rec-far { position: absolute; inset: 0; z-index: 40; overflow: hidden; container-type: size;
  color: var(--text-primary);
  background: radial-gradient(circle at 50% 42%, color-mix(in srgb, var(--rec-work) 16%, var(--widget-panel-solid)), var(--widget-panel-solid) 72%); }
.rec-far[data-state="recording"] {
  background: radial-gradient(circle at 50% 42%, color-mix(in srgb, var(--rec-danger) 16%, var(--widget-panel-solid)), var(--widget-panel-solid) 72%); }
.rec-far-face { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center;
  justify-content: center; gap: 3cqmin; padding: 6cqmin; margin: 0; border: none; background: none; cursor: pointer;
  text-align: center; font: inherit; color: inherit; overflow: hidden; }
.rec-far-face:focus-visible { outline: 3px solid var(--rec-work); outline-offset: -3px; }
.rec-far-stop { position: absolute; bottom: 4cqmin; right: 4cqmin; z-index: 1; display: inline-flex; align-items: center;
  gap: 1.5cqmin; padding: 1.6cqmin 3cqmin; border-radius: 999px; font: inherit; font-size: 4.6cqmin; font-weight: 600;
  cursor: pointer; color: var(--accent-danger-text);
  background: color-mix(in srgb, var(--rec-danger) 14%, var(--bg-panel));
  border: 1px solid color-mix(in srgb, var(--rec-danger) 50%, transparent); }
.rec-far-stop svg { width: 4cqmin; height: 4cqmin; }
.rec-far-stop:hover { background: color-mix(in srgb, var(--rec-danger) 26%, var(--bg-panel)); }
.rec-far-stop:focus-visible { outline: 2px solid var(--rec-danger); outline-offset: 2px; }
.rec-far-kicker { display: inline-flex; align-items: center; gap: 2cqmin; font-size: 6cqmin; letter-spacing: .08em;
  text-transform: uppercase; color: var(--text-muted); }
.rec-far-rec { color: var(--accent-danger-text); }
.rec-far-dot { width: 5cqmin; height: 5cqmin; border-radius: 50%; background: var(--rec-danger);
  box-shadow: 0 0 0 1.5cqmin color-mix(in srgb, var(--rec-danger) 25%, transparent); animation: rec-pulse 1.4s ease-in-out infinite; }
.rec-far-big { font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-size: 22cqmin; line-height: 1; font-weight: 600; }
/* When the column is taller than the box, the RING gives way (the svg keeps
   its proportions as it shrinks) and the words keep their height: an
   overflow-hidden title otherwise shrinks to nothing, and from afar the
   recording lost its name in every wide window. */
.rec-far-ring { width: 54cqmin; height: 54cqmin; min-height: 0; overflow: visible; flex-shrink: 1; }
.rec-far-kicker, .rec-far-title, .rec-far-sub { flex-shrink: 0; }
.rec-far-ring circle { fill: none; }
.rec-far-ring .rec-hud-orbit, .rec-far-ring .rec-hud-inner, .rec-far-ring .rec-hud-arc-free { transform-origin: 50px 50px; }
.rec-far-pct { font-family: var(--font-mono); font-size: 18px; font-weight: 600; fill: var(--text-primary); }
.rec-far-title { max-width: 100%; font-size: 7cqmin; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rec-far-sub { font-size: 5cqmin; color: var(--text-secondary); }
.rec-far-mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
.rec-far-wave { width: 100%; height: 22cqmin; flex-shrink: 0; }
.rec-far-wave-low { height: 16cqmin; }
.rec-far-wave path { vector-effect: non-scaling-stroke; }
.rec-far-wave .rec-wave-a { stroke-width: 3; }
.rec-far-wave .rec-wave-b { stroke-width: 2; }
/* At rest, the newest recordings under the count (doc 112 §17.2). The box
   becomes a column: the face keeps the top (a press there still brings the
   camera), the rows sit under it, never inside it. Every size is in cqmin, so
   whether the rows fit depends on the box's SHAPE only, never its size.
   Measured on this stylesheet (2026-11-10): five rows leave 7 px at a width/
   height of 0.79 and touch at 0.8, four leave 3 px at 0.89. So five up to
   3/4, four up to 0.85, three beyond: nine boxes from 210 × 310 to 760 × 420
   then kept at least 9 px between the count and the rows. */
.rec-far-has-recent { display: flex; flex-direction: column; }
.rec-far-has-recent .rec-far-face { position: relative; inset: auto; flex: 1 1 auto; min-height: 0; padding-bottom: 2cqmin; }
.rec-far-has-recent .rec-far-big { font-size: 16cqmin; }
.rec-far-recent { flex: 0 0 auto; list-style: none; margin: 0; padding: 0 5cqmin 5cqmin;
  display: flex; flex-direction: column; gap: 1.6cqmin; }
.rec-far-recent-footed { padding-bottom: 2cqmin; }
/* The year's line: a baseline under the rows, smaller and quieter than them. */
.rec-far-foot { flex: 0 0 auto; padding: 0 5cqmin 3.4cqmin; font-size: 3.6cqmin; line-height: 1.2;
  letter-spacing: .02em; color: var(--text-muted); text-align: center; cursor: pointer;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rec-far-row { display: flex; align-items: center; gap: 2cqmin; padding: 1.4cqmin 1.4cqmin 1.4cqmin 3cqmin;
  border-radius: 2.4cqmin; cursor: pointer; min-width: 0;
  background: color-mix(in srgb, var(--text-primary) 5%, transparent);
  border: 1px solid var(--border-subtle); }
.rec-far-row:hover { border-color: color-mix(in srgb, var(--rec-work) 60%, transparent); }
.rec-far-row-name { flex: 1 1 auto; min-width: 0; font-size: 5.2cqmin; font-weight: 600; text-align: left;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rec-far-row-pending .rec-far-row-name { color: var(--text-muted); }
.rec-far-row-len { flex-shrink: 0; font-family: var(--font-mono); font-variant-numeric: tabular-nums;
  font-size: 4.2cqmin; color: var(--text-muted); }
.rec-far-row-tag { flex-shrink: 0; font-size: 4cqmin; color: var(--text-muted); padding: 2.5cqmin 1.6cqmin; }
.rec-far-row-doors { flex-shrink: 0; display: inline-flex; gap: 1.4cqmin; }
.rec-far-door { display: inline-flex; align-items: center; justify-content: center; width: 9cqmin; height: 9cqmin;
  padding: 0; border-radius: 2cqmin; cursor: pointer; color: var(--text-secondary); background: none;
  border: 1px solid var(--border-subtle); }
.rec-far-door svg { width: 5cqmin; height: 5cqmin; }
.rec-far-door:hover { color: var(--text-primary); border-color: var(--rec-work);
  background: color-mix(in srgb, var(--rec-work) 18%, transparent); }
.rec-far-door:focus-visible { outline: 2px solid var(--rec-work); outline-offset: 1px; }
@container (min-aspect-ratio: 3 / 4) { .rec-far-row:nth-child(n+5) { display: none; } }
@container (min-aspect-ratio: 17 / 20) { .rec-far-row:nth-child(n+4) { display: none; } }

@media (prefers-reduced-motion: reduce) {
  /* .rec-spin keeps turning: a loading mark that stands still reads as a dead control. */
  .rec-recording .rec-record-dot, .rec-skeleton, .rec-progress-indeterminate .rec-progress-fill,
  .rec-card.rec-recording, .rec-live-stage, .rec-live-stage::after,
  .rec-hud-band, .rec-hud-orbit, .rec-hud-inner, .rec-hud-arc-free, .rec-hud-stage::after, .rec-tail-line, .rec-far-dot { animation: none; }
}
`;
