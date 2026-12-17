// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * hubStyles — the MnemoHub widget's scoped micro-animation CSS.
 *
 * Extracted verbatim from MnemohubWidget's inline <style> block. Rendered once as
 * `<style>{HUB_STYLES}</style>`; the class names (hub-dev-tile, hub-app-card,
 * hub-category-pill, hub-action-btn) are used across the store grid + cards.
 *
 * @module mnemohub/hubStyles
 */
import type { CSSProperties } from 'react';

export const HUB_STYLES = `
  /* "Dev Dashboard" entry tile — flat like every other app card, with a
     soft blue glow (synapse-cyan, the app's existing accent) so it stands
     out from the grid without shouting. A blurred radial wash + matching
     box-shadow, both low-opacity and static — no moving gradient fill. */
  .hub-dev-tile {
    position: relative;
    background:
      radial-gradient(140% 160% at 10% -10%, color-mix(in srgb, var(--hub-sky) 14%, transparent), transparent 55%),
      var(--bg-surface);
    border: 1px solid color-mix(in srgb, var(--hub-sky) 24%, transparent);
    box-shadow: 0 0 26px -10px color-mix(in srgb, var(--hub-sky) 35%, transparent);
    transition: border-color 200ms ease, box-shadow 200ms ease, transform 200ms ease;
  }
  .hub-dev-tile:hover {
    border-color: color-mix(in srgb, var(--hub-sky) 45%, transparent);
    box-shadow: 0 0 32px -8px color-mix(in srgb, var(--hub-sky) 45%, transparent);
    transform: translateY(-2px);
  }
  .hub-dev-inf {
    color: var(--hub-sky);
    font-weight: 700;
  }
  .hub-category-pill {
    transition: all 180ms cubic-bezier(0.4, 0, 0.2, 1);
  }
  .hub-category-pill:hover {
    color: var(--text-primary);
    background: var(--bg-surface-hover);
  }
  .hub-app-card {
    transition: all 250ms cubic-bezier(0.4, 0, 0.2, 1);
    background: var(--bg-surface);
    border: 1px solid var(--border-subtle);
  }
  .hub-app-card:hover {
    transform: translateY(-2px);
    background: var(--bg-surface-hover);
    border-color: var(--border-focus);
    box-shadow: 0 4px 20px rgba(255, 255, 255, 0.02);
  }
  /* A hovered card rises above its neighbours, so an unfolded description
     is not painted under the next row. */
  .hub-app-card:hover {
    z-index: 2;
  }
  .hub-card-name:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .hub-card-desc-wrap {
    position: relative;
    height: 2.9em;
    margin: 0 0 14px 0;
    font-size: 0.8rem;
    line-height: 1.45;
  }
  .hub-card-desc {
    margin: 0;
    color: var(--text-secondary);
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }
  .hub-card-desc-wrap:hover .hub-card-desc {
    position: absolute;
    /* Grows UPWARD over the header: growing down would cover the action
       row, and the pointer could not reach a button without closing it. */
    bottom: -8px; left: -8px; right: -8px;
    padding: 8px;
    -webkit-line-clamp: unset;
    max-height: 220px;
    overflow-y: auto;
    /* The raised ground, not --bg-panel: inside a Glass window --bg-panel is
       a 4 % wash, and the unfolded text printed over the card's title. */
    background: var(--widget-raised-bg);
    border: 1px solid var(--border-subtle);
    border-radius: 8px;
    box-shadow: 0 8px 24px color-mix(in srgb, var(--bg-primary, #000) 45%, transparent);
    color: var(--text-primary);
    z-index: 5;
  }
  .hub-action-btn {
    transition: all 150ms ease;
  }
  .hub-action-btn:hover {
    transform: scale(1.02);
  }
  .hub-action-btn:active {
    transform: scale(0.98);
  }
  @keyframes spin {
    to { transform: rotate(360deg); }
  }

  /* Elastic icons (2026-12-04). Motion only on a gesture (style-cartouche §7):
     the pointer over a category or a card, a category chosen, a heart ticked.
     Transform only, so nothing is repainted. The curve overshoots past 1 and
     settles back: that is the « elastic ». */
  .hub-rail-icon,
  .hub-card-icon {
    transition: transform 460ms cubic-bezier(0.34, 1.85, 0.5, 1);
    will-change: transform;
  }
  .hub-category-rail-item:hover .hub-rail-icon { transform: scale(1.25) rotate(-8deg); }
  .hub-category-rail-item:active .hub-rail-icon { transform: scale(0.82); transition-duration: 90ms; }
  .hub-app-card:hover .hub-card-icon { transform: scale(1.07) rotate(-4deg); }
  /* Chosen: one bounce when it becomes the category in force (the selector
     starts to match, so the animation plays once). */
  .hub-category-rail-item[aria-pressed="true"] .hub-rail-icon { animation: hub-icon-pop 560ms cubic-bezier(0.3, 1.6, 0.5, 1) both; }
  .hub-fav-btn { display: inline-block; transition: transform 460ms cubic-bezier(0.34, 1.85, 0.5, 1); }
  .hub-fav-btn:hover { transform: scale(1.25); }
  .hub-fav-btn[aria-pressed="true"] { animation: hub-icon-pop 560ms cubic-bezier(0.3, 1.6, 0.5, 1) both; }
  @keyframes hub-icon-pop {
    0%   { transform: scale(1) rotate(0); }
    30%  { transform: scale(1.38) rotate(-10deg); }
    55%  { transform: scale(0.9) rotate(6deg); }
    75%  { transform: scale(1.08) rotate(-2deg); }
    100% { transform: scale(1) rotate(0); }
  }
  /* « Most launched »: an icon that unfolds into name, category and line
     under the pointer or the keyboard (2026-12-04). The width grows, the
     neighbours slide; the text fades in once there is room for it. */
  .hub-launch-tile {
    position: relative; flex: 0 0 auto; display: flex; align-items: center; gap: 10px;
    width: 52px; height: 52px; padding: 0 11px; overflow: hidden;
    border-radius: 14px; cursor: pointer; outline: none; text-align: left;
    background: var(--bg-surface); border: 1px solid var(--border-subtle); color: var(--text-primary);
    transition: width 320ms cubic-bezier(0.34, 1.4, 0.5, 1), background 150ms ease, border-color 150ms ease;
  }
  .hub-launch-tile:hover, .hub-launch-tile:focus-visible {
    width: 280px; background: var(--bg-hover, var(--bg-surface));
    border-color: color-mix(in srgb, var(--accent) 45%, transparent);
  }
  .hub-launch-tile:active { transform: scale(0.98); }
  .hub-launch-icon {
    position: relative; flex: 0 0 30px; width: 30px; height: 30px;
    display: flex; align-items: center; justify-content: center; font-size: 1.4rem;
  }
  .hub-launch-running {
    position: absolute; right: -6px; bottom: -6px; width: 10px; height: 10px; border-radius: 50%;
    background: var(--hub-green); box-shadow: 0 0 0 2px var(--bg-panel);
  }
  .hub-launch-info {
    display: flex; flex-direction: column; min-width: 0; opacity: 0;
    transition: opacity 120ms ease;
  }
  .hub-launch-tile:hover .hub-launch-info, .hub-launch-tile:focus-visible .hub-launch-info {
    opacity: 1; transition-delay: 120ms;
  }
  .hub-launch-name { font-size: 0.85rem; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .hub-launch-meta { font-size: 0.72rem; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .hub-launch-cat { color: var(--accent); }
  @media (prefers-reduced-motion: reduce) {
    .hub-rail-icon, .hub-card-icon, .hub-fav-btn, .hub-launch-tile, .hub-launch-info { transition: none; animation: none !important; }
    .hub-category-rail-item:hover .hub-rail-icon,
    .hub-category-rail-item:active .hub-rail-icon,
    .hub-app-card:hover .hub-card-icon,
    .hub-fav-btn:hover { transform: none; }
  }

  /* The external door's two choices — liquid glass. The pane sits on two soft
     color pools (.hub-glass-stage) so the blur has something to bend; on its
     own a frosted panel over a flat panel is just grey. Each door carries its
     tint in --glass-tint. Perf "light" mode strips the blur app-wide
     (globals.css); the tinted gradient still reads as a card without it. */
  .hub-glass-stage {
    position: relative;
    isolation: isolate;
  }
  .hub-glass-stage::before {
    content: '';
    position: absolute;
    inset: -10px -6px;
    z-index: -1;
    pointer-events: none;
    background:
      radial-gradient(40% 70% at 18% 40%, color-mix(in srgb, var(--hub-accent) 26%, transparent), transparent 70%),
      radial-gradient(40% 70% at 82% 60%, color-mix(in srgb, var(--accent-violet) 26%, transparent), transparent 70%);
    filter: blur(18px);
  }
  .hub-glass-door {
    position: relative;
    overflow: hidden;
    min-width: 0;
    min-height: 200px;
    padding: 22px 20px 20px;
    border-radius: 22px;
    text-align: left;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 8px;
    color: var(--text-primary);
    background: linear-gradient(150deg,
      color-mix(in srgb, var(--text-primary) 10%, transparent) 0%,
      color-mix(in srgb, var(--glass-tint, var(--hub-accent)) 8%, transparent) 55%,
      color-mix(in srgb, var(--text-primary) 3%, transparent) 100%);
    border: 1px solid color-mix(in srgb, var(--text-primary) 16%, transparent);
    backdrop-filter: blur(22px) saturate(170%);
    -webkit-backdrop-filter: blur(22px) saturate(170%);
    box-shadow:
      inset 0 1px 0 color-mix(in srgb, var(--text-primary) 28%, transparent),
      inset 0 -1px 0 color-mix(in srgb, var(--text-primary) 6%, transparent),
      0 10px 34px -12px color-mix(in srgb, var(--bg-void) 80%, transparent);
    transition: transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1), border-color 220ms ease, box-shadow 220ms ease;
  }
  /* The specular sheen across the top, like light on a curved pane. */
  .hub-glass-door::before {
    content: '';
    position: absolute;
    inset: 0 0 52% 0;
    pointer-events: none;
    border-radius: 22px 22px 60% 60% / 22px 22px 26px 26px;
    background: linear-gradient(180deg, color-mix(in srgb, var(--text-primary) 14%, transparent), transparent);
    opacity: 0.7;
  }
  .hub-glass-door:hover,
  .hub-glass-door:focus-visible {
    transform: translateY(-3px);
    outline: none;
    border-color: color-mix(in srgb, var(--glass-tint, var(--hub-accent)) 55%, transparent);
    box-shadow:
      inset 0 1px 0 color-mix(in srgb, var(--text-primary) 34%, transparent),
      inset 0 -1px 0 color-mix(in srgb, var(--text-primary) 6%, transparent),
      0 16px 40px -14px color-mix(in srgb, var(--glass-tint, var(--hub-accent)) 45%, transparent);
  }
  .hub-glass-door:active { transform: translateY(-1px) scale(0.99); }
  .hub-glass-icon {
    width: 48px;
    height: 48px;
    border-radius: 15px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 1.45rem;
    margin-bottom: 6px;
    background: color-mix(in srgb, var(--glass-tint, var(--hub-accent)) 16%, transparent);
    border: 1px solid color-mix(in srgb, var(--glass-tint, var(--hub-accent)) 34%, transparent);
    box-shadow: inset 0 1px 0 color-mix(in srgb, var(--text-primary) 22%, transparent),
      0 0 24px -6px color-mix(in srgb, var(--glass-tint, var(--hub-accent)) 50%, transparent);
  }
  /* The door's action, drawn as a button so the card says where to press. */
  .hub-glass-go {
    margin-top: auto;
    align-self: flex-start;
    padding: 6px 14px;
    border-radius: 999px;
    font-size: 0.76rem;
    font-weight: 700;
    color: var(--text-primary);
    background: color-mix(in srgb, var(--glass-tint, var(--hub-accent)) 22%, transparent);
    border: 1px solid color-mix(in srgb, var(--glass-tint, var(--hub-accent)) 50%, transparent);
    transition: transform 220ms ease, background 220ms ease;
  }
  .hub-glass-door:hover .hub-glass-go { transform: translateX(3px); background: color-mix(in srgb, var(--glass-tint, var(--hub-accent)) 34%, transparent); }
  @media (prefers-reduced-motion: reduce) {
    .hub-glass-door, .hub-glass-go { transition: none; }
    .hub-glass-door:hover, .hub-glass-door:focus-visible { transform: none; }
  }
`;

/** The neutral hairline button of the creator dashboard's rows (« Voir le repo »…). */
export const HUB_ACTION_BTN: CSSProperties = {
  background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: '6px',
  color: 'var(--text-secondary)', fontSize: '0.72rem', padding: '4px 10px', cursor: 'pointer', outline: 'none',
};

/** The store grid: one column when compact, else as many 320 px cards as fit. */
export function hubGridStyle(compact: boolean): CSSProperties {
  return {
    display: 'grid',
    gridTemplateColumns: compact ? '1fr' : 'repeat(auto-fill, minmax(320px, 1fr))',
    gap: compact ? '6px' : '16px',
  };
}

/** A filter pill of the store toolbar (class `hub-category-pill` adds hover). */
export function hubPillStyle(active: boolean): CSSProperties {
  return {
    background: active ? 'var(--active-bg)' : 'transparent',
    border: '1px solid ' + (active ? 'var(--active-border)' : 'transparent'),
    borderRadius: '20px',
    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
    fontSize: '0.75rem',
    fontWeight: 500,
    padding: '4px 10px',
    cursor: 'pointer',
    outline: 'none',
  };
}

/** The store's call-to-action fill (Update all, Get, Publish…), defined once. */
export const HUB_CTA: CSSProperties = {
  background: 'linear-gradient(135deg, var(--hub-accent), var(--hub-accent-2))',
  color: 'var(--hub-on-accent)',
};

/** A section's small uppercase title in the store grid (« Built-in », « Widgets »). */
export const HUB_SECTION_TITLE = { margin: '0 0 12px', fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)' } as const;
