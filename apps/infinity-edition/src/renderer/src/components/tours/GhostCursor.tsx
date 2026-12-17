// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GhostCursor — the mouse arrow a tour moves across the real interface
 * (doc 247 §2.3).
 *
 * 🚨 A drawing, never an input device: `pointerEvents: 'none'` at every level.
 * What it "clicks" happens through `mnemo:tour-rail`, handled by the rail
 * itself (doc 247 §3); this component only shows where and how.
 *
 * @module components/tours/GhostCursor
 */

interface Props {
  x: number;
  y: number;
  /** Shown at all: hidden on « À toi » steps and when the target is missing. */
  visible: boolean;
  /** The press marker: a ring that spreads from the tip. */
  pressing: boolean;
  /** A right press: an accent dot on the arrow's right side, so it reads as a right-click. */
  rightButton: boolean;
  /** Glide time to the next point, in ms; 0 jumps (reduced motion). */
  travelMs: number;
}

/** The arrow's tip sits on (x, y): the SVG is drawn with its tip at 0,0. */
export default function GhostCursor({ x, y, visible, pressing, rightButton, travelMs }: Props) {
  return (
    <div
      data-testid="tour-ghost"
      data-pressing={pressing ? '' : undefined}
      aria-hidden
      style={{
        position: 'fixed', left: 0, top: 0,
        transform: `translate(${Math.round(x)}px, ${Math.round(y)}px)`,
        transition: travelMs > 0 ? `transform ${travelMs}ms cubic-bezier(0.45, 0, 0.2, 1), opacity 200ms ease` : 'opacity 200ms ease',
        opacity: visible ? 1 : 0,
        pointerEvents: 'none',
        zIndex: 2147483003,
      }}
    >
      {pressing && (
        <span
          className="tour-ghost-press"
          style={{
            position: 'absolute', left: -14, top: -14, width: 28, height: 28, borderRadius: '50%',
            border: '2px solid var(--accent)',
            background: 'color-mix(in srgb, var(--accent) 22%, transparent)',
          }}
        />
      )}
      <svg width="22" height="28" viewBox="0 0 22 28" style={{ display: 'block', filter: 'drop-shadow(0 2px 4px color-mix(in srgb, var(--bg-void) 60%, transparent))' }}>
        <path
          d="M1 1 L1 22 L6.5 16.8 L10.2 25.6 L13.6 24.2 L9.9 15.6 L17.5 15.6 Z"
          fill="var(--text-primary)"
          stroke="var(--bg-void)"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        {rightButton && pressing && (
          <circle cx="16" cy="6" r="4" fill="var(--accent)" />
        )}
      </svg>
    </div>
  );
}
