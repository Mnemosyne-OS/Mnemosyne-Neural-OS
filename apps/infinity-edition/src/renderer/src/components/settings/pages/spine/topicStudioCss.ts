// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * topicStudioCss.ts — the topic studio's stylesheet (doc 161), out of the
 * panel so the panel stays a component file. Liquid glass, green for what is
 * chosen (house style); every colour is a CSS variable, the topic colours are
 * taxonomy data passed in as `--ts-topic`.
 *
 * 2026-11-14 (audit SPINE-10): the studio's key gestures (accept, dismiss,
 * remove, a tag to make a rule) and the reason of a proposal were 11 px, the
 * remove crosses 11 px glyphs. Nothing that acts or informs is under 12 px now.
 */

// ── Styles: liquid glass, green for what is chosen (house style) ────────────

export const TOPIC_STUDIO_CSS = `
.ts-root {
  --ts-fill: color-mix(in srgb, var(--text-primary) 7%, transparent);
  --ts-fill-hover: color-mix(in srgb, var(--text-primary) 11%, transparent);
  --ts-edge: color-mix(in srgb, var(--text-primary) 16%, transparent);
  --ts-shine: color-mix(in srgb, var(--text-primary) 14%, transparent);
  --ts-chosen: var(--accent-success-text);
  color: var(--text-primary);
}
.ts-glass {
  background: var(--ts-fill); border: 1px solid var(--ts-edge); color: var(--text-primary);
  border-radius: 10px; padding: 6px 12px; font-size: 12px;
  backdrop-filter: blur(16px) saturate(170%); -webkit-backdrop-filter: blur(16px) saturate(170%);
  box-shadow: inset 0 1px 0 var(--ts-shine), 0 6px 18px -10px color-mix(in srgb, var(--bg-panel) 60%, transparent);
}
button.ts-glass { cursor: pointer; transition: background .15s, border-color .15s, transform .15s; }
button.ts-glass:hover:not(:disabled) { background: var(--ts-fill-hover); }
button.ts-glass:disabled { opacity: .45; cursor: default; }
.ts-primary { background: color-mix(in srgb, var(--ts-chosen) 24%, var(--ts-fill)); border-color: color-mix(in srgb, var(--ts-chosen) 60%, transparent); }
.ts-chosen { background: color-mix(in srgb, var(--ts-chosen) 18%, var(--ts-fill)) !important; border: 2px solid var(--ts-chosen) !important;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ts-chosen) 22%, transparent), inset 0 1px 0 var(--ts-shine); }
.ts-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
.ts-segmented { display: flex; gap: 4px; margin-left: auto; }
.ts-muted { color: var(--text-muted); font-size: 12px; }
.ts-error { color: var(--accent-danger-text); font-size: 12px; margin-top: 8px; }
.ts-notice { color: var(--accent-success-text); font-size: 12px; margin-top: 8px; }
.ts-doors { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 12px; }
.ts-door { display: flex; align-items: center; gap: 12px; padding: 22px 18px; font-size: 15px; text-align: left; }
.ts-door-icon { font-size: 22px; color: var(--ts-chosen); }
.ts-door-body { display: flex; flex-direction: column; gap: 12px; }
.ts-subhead { font-size: 12px; color: var(--text-secondary); }
.ts-tiles { display: flex; flex-wrap: wrap; gap: 8px; }
.ts-tile { position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 120px; }
.ts-tile-label { font-size: 13px; }
.ts-badge { position: absolute; top: -7px; right: -7px; width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center;
  font-size: 12px; color: var(--bg-panel); background: var(--ts-chosen); }
.ts-row { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
.ts-topics { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; align-items: center; }
.ts-topic { display: flex; align-items: center; gap: 6px; border-left: 3px solid var(--ts-topic); transition: transform .15s, box-shadow .15s; }
.ts-topic.ts-drop { transform: scale(1.06); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ts-topic) 40%, transparent); }
.ts-count { color: var(--text-muted); font-variant-numeric: tabular-nums; }
.ts-new { display: flex; gap: 4px; }
.ts-new input { min-width: 0; width: 160px; }
.ts-rule { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; }
.ts-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr)); gap: 10px; transition: opacity .2s; }
.ts-refreshing { opacity: .75; }
.ts-card { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 12px; min-width: 0;
  animation: ts-in .32s ease-out both; }
.ts-card[draggable="true"] { cursor: grab; }
.ts-card-head { display: flex; align-items: center; gap: 6px; }
.ts-card-title { font-weight: 500; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
.ts-check { width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center; font-size: 12px; background: var(--ts-chosen); color: var(--bg-panel); }
.ts-excerpt { margin: 0; font-size: 12px; color: var(--text-secondary); line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.ts-card-topic { display: flex; align-items: center; gap: 6px; font-size: 12px; flex-wrap: wrap; }
.ts-why { color: var(--text-secondary); font-size: 12px; }
.ts-dot { width: 9px; height: 9px; border-radius: 3px; background: var(--ts-topic); flex-shrink: 0; display: inline-block; }
.ts-mini { padding: 4px 10px; font-size: 13px; margin-left: auto; border-radius: 8px; }
.ts-rename { width: 140px; min-width: 0; font-size: 12px; padding: 2px 6px; border-radius: 6px; background: var(--ts-fill); border: 1px solid var(--ts-edge); color: var(--text-primary); }
.ts-picker input { width: 100%; box-sizing: border-box; }
.ts-picker-list { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.ts-link { background: none; border: none; color: var(--text-secondary); text-decoration: underline; cursor: pointer; font-size: 12px; padding: 0; }
.ts-dash { display: flex; flex-direction: column; gap: 10px; }
.ts-archive { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 12px 14px; border-color: color-mix(in srgb, var(--accent-warning-text) 55%, transparent); }
.ts-archive-text { flex: 1; min-width: min(100%, 220px); display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
.ts-archive-list { width: 100%; display: flex; flex-wrap: wrap; gap: 4px; max-height: 180px; overflow: auto; }
.ts-vhead, .ts-vline { display: grid; grid-template-columns: minmax(0, 1fr) 64px 64px 72px; gap: 8px; align-items: center; }
.ts-vhead { padding: 0 12px; font-size: 12px; }
.ts-vlines { display: flex; flex-direction: column; gap: 6px; }
.ts-vline { text-align: left; width: 100%; padding: 8px 12px; font-size: 13px; }
.ts-vname { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.ts-vname > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ts-vbar { height: 5px; border-radius: 3px; background: var(--ts-fill); overflow: hidden; }
.ts-vbar > span { display: block; height: 100%; background: var(--ts-chosen); }
.ts-num { text-align: right; font-variant-numeric: tabular-nums; }
.ts-warn { color: var(--accent-warning-text); }
.ts-vfold { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; }
.ts-vault { display: flex; flex-direction: column; gap: 8px; padding: 14px; border-radius: 14px; }
.ts-vault-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.ts-vault-title { font-size: 14px; font-weight: 500; }
.ts-decisions { display: flex; flex-direction: column; gap: 6px; }
.ts-decision { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; font-size: 13px; }
.ts-decision-icon { width: 18px; text-align: center; color: var(--text-muted); }
.ts-decision-text { flex: 1; min-width: min(100%, 200px); }
.ts-hint { border: 1px dashed var(--ts-edge); border-radius: 10px; padding: 8px 12px; font-size: 12px; color: var(--text-secondary); }
.ts-vault .ts-glass, .ts-archive .ts-glass { backdrop-filter: none; -webkit-backdrop-filter: none; }
.ts-chip { display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; font-size: 12px; white-space: nowrap; }
.ts-signals { display: flex; flex-wrap: wrap; gap: 4px; }
.ts-note-topic { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.ts-signal { background: none; border: 1px dashed var(--ts-edge); color: var(--text-secondary); border-radius: 8px; padding: 2px 8px; font-size: 12px; cursor: pointer; }
.ts-signal:disabled { cursor: default; opacity: .5; }
.ts-x { background: none; border: none; color: var(--text-secondary); cursor: pointer; padding: 0 0 0 6px; font-size: 12px; text-decoration: underline; }
.ts-x:disabled { cursor: default; opacity: .5; }
.ts-k-declared { border: 1px solid var(--ts-topic); }
.ts-k-draft { border: 2px solid var(--ts-chosen); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ts-chosen) 18%, transparent), inset 0 1px 0 var(--ts-shine); }
.ts-k-model { border: 1px dashed var(--ts-topic); }
.ts-k-agent { border: 3px double color-mix(in srgb, var(--ts-topic) 75%, transparent); }
.ts-agent { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 10px 12px; margin-bottom: 12px; border-style: dashed; }
.ts-agent-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; width: 100%; }
.ts-agent-all { margin-left: auto; }
.ts-agent-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12px; }
.ts-agent-why { margin: 0; font-size: 12px; color: var(--text-secondary); font-style: italic; overflow-wrap: anywhere; }
.ts-agent .ts-glass { backdrop-filter: none; -webkit-backdrop-filter: none; box-shadow: none; }
.ts-k-strong { border: 1px solid color-mix(in srgb, var(--ts-topic) 70%, transparent); }
.ts-k-weak { border: 1px dotted color-mix(in srgb, var(--ts-topic) 55%, transparent); }
.ts-k-none, .ts-k-model-none { opacity: .85; }
.ts-run { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 6px 10px; }
.ts-run > button { margin-left: auto; }
.ts-run-rules { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.ts-pager { display: flex; justify-content: center; align-items: center; gap: 10px; margin-top: 12px; }
.ts-rules { margin-top: 14px; font-size: 12px; color: var(--text-secondary); }
.ts-rules summary { cursor: pointer; margin-bottom: 8px; }
.ts-bar .ts-glass, .ts-rule .ts-glass, .ts-card .ts-glass { backdrop-filter: none; -webkit-backdrop-filter: none; box-shadow: none; }
.ts-bar .ts-chosen, .ts-card .ts-chosen { box-shadow: 0 0 0 2px color-mix(in srgb, var(--ts-chosen) 22%, transparent) !important; }
.ts-bar { position: sticky; bottom: 8px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 14px; padding: 8px; border-radius: 14px; z-index: 1; }
@keyframes ts-in { from { opacity: 0; transform: translateY(8px) scale(.98); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .ts-card { animation: none; }
  .ts-topic, button.ts-glass, .ts-grid { transition: none; }
}
`;
