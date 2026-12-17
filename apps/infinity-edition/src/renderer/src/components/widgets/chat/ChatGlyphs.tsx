// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatGlyphs — line-art glyphs for the chat chrome (header, toolbox, quick rail).
 *
 * The always-visible chrome used emoji pictograms (🧰 ✨ 🌐 🧠 🔊 🧩): platform-
 * styled stickers that clash with the shell's hairline aesthetic and read as
 * template output. These are 12-grid stroke glyphs on currentColor, so they
 * inherit each button's text color/hover exactly like the scope pills' icons.
 */
import type { CSSProperties } from 'react';

const glyph: CSSProperties = { flexShrink: 0, display: 'block' };

interface GlyphProps { size?: number }

/** New conversation — a spark-plus (fresh thread). */
export function GlyphNewChat({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M6 1.5v9M1.5 6h9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M9.8 1.2l.4 1 .1-.1 1-.4-1-.4-.4-1-.4 1-1 .4z" fill="currentColor" opacity="0.75" />
    </svg>
  );
}

/**
 * Scope AUTO — a spark over the globe.
 *
 * Deliberately built ON the federated glyph: AUTO is the whole memory with a
 * choice made inside it, and it falls back to exactly that glyph's behaviour
 * whenever the router cannot answer. A separate symbol would suggest a
 * different place to look.
 */
export function GlyphSpark({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <circle cx="5.4" cy="6.4" r="4.1" stroke="currentColor" strokeWidth="1.2" />
      <path d="M1.5 6.4h7.8M5.4 2.3c1.2 1.2 1.2 7 0 8.2M5.4 2.3c-1.2 1.2-1.2 7 0 8.2" stroke="currentColor" strokeWidth="1" opacity="0.7" />
      <path d="M10 .8l.45 1.15L11.6 2.4l-1.15.45L10 4l-.45-1.15L8.4 2.4l1.15-.45z" fill="currentColor" />
    </svg>
  );
}

/** New chat window — overlapping frames. */
export function GlyphNewWindow({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <rect x="1.5" y="3.5" width="7" height="7" rx="1.4" stroke="currentColor" strokeWidth="1.2" />
      <path d="M4 1.5h5.1A1.4 1.4 0 0 1 10.5 2.9V8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

/** Conversation history — stacked entries. */
export function GlyphHistory({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M4 2.8h6.5M4 6h6.5M4 9.2h6.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M1.5 2.8h.01M1.5 6h.01M1.5 9.2h.01" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Toolbox trigger — tune sliders. */
export function GlyphTools({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M1.5 3.8h9M1.5 8.2h9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="4.4" cy="3.8" r="1.5" stroke="currentColor" strokeWidth="1.2" fill="var(--bg-panel, #16161a)" />
      <circle cx="7.6" cy="8.2" r="1.5" stroke="currentColor" strokeWidth="1.2" fill="var(--bg-panel, #16161a)" />
    </svg>
  );
}

/**
 * Settings — the cog.
 *
 * Replaces GlyphTools on the toolbox trigger now that the chat has ONE control
 * column: sliders read as "a few knobs", and this button opens everything.
 */
export function GlyphGear({ size = 11 }: GlyphProps): JSX.Element {
  // A 24-unit box, unlike its 12-unit siblings: eight teeth need the extra
  // resolution to stay crisp. A first attempt drew spokes radiating from a hub
  // with no rim — which reads as a sun, not a cog. The rim is what makes it one.
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={glyph} aria-hidden="true">
      <circle cx="12" cy="12" r="6.4" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="12" cy="12" r="2.5" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M18.4 12h2.9M16.53 7.47l2.05-2.05M12 5.6V2.7M7.47 7.47L5.42 5.42M5.6 12H2.7M7.47 16.53l-2.05 2.05M12 18.4v2.9M16.53 16.53l2.05 2.05"
        stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"
      />
    </svg>
  );
}

/** Thinking mode — one glyph per mode (rigorous / balanced / visionary). */
export function GlyphMode({ id, size = 11 }: GlyphProps & { id: string }): JSX.Element {
  if (id === 'rigorous') {
    // Crosshair — precision.
    return (
      <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
        <circle cx="6" cy="6" r="3.4" stroke="currentColor" strokeWidth="1.2" />
        <path d="M6 0.9v2M6 9.1v2M0.9 6h2M9.1 6h2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (id === 'balanced') {
    // Scales — pivot and two pans.
    return (
      <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
        <path d="M6 1.6v8.2M2.6 10h6.8M1.4 3.4h9.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        <path d="M2.6 3.6L1.4 6.4a1.5 1.2 0 0 0 2.4 0zM9.4 3.6L8.2 6.4a1.5 1.2 0 0 0 2.4 0z" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" />
      </svg>
    );
  }
  // visionary — four-point spark.
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M6 1.2L7.1 4.9 10.8 6 7.1 7.1 6 10.8 4.9 7.1 1.2 6 4.9 4.9z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
    </svg>
  );
}

/** Open mind — a neural node (center + radiating synapses). */
export function GlyphMind({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <circle cx="6" cy="6" r="1.6" stroke="currentColor" strokeWidth="1.2" />
      <path d="M6 4.4V1.6M7.4 6.9l2.4 1.5M4.6 6.9L2.2 8.4" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
      <circle cx="6" cy="1.4" r="0.9" fill="currentColor" />
      <circle cx="10" cy="8.7" r="0.9" fill="currentColor" />
      <circle cx="2" cy="8.7" r="0.9" fill="currentColor" />
    </svg>
  );
}

/** Verified answers (doc 129) — a shield with a check. */
export function GlyphVerify({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M6 1.2L10 2.7V5.9C10 8.3 8.3 10.1 6 10.8C3.7 10.1 2 8.3 2 5.9V2.7L6 1.2Z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M4.2 6L5.5 7.3L7.9 4.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Voice mode — speaker with a sound arc. */
export function GlyphVoice({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M1.6 4.4v3.2h2l2.8 2.4V2L3.6 4.4z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M8.6 3.8a3.1 3.1 0 0 1 0 4.4M10 2.4a5.1 5.1 0 0 1 0 7.2" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

// Lock/globe/note are shared shell chrome now (Settings uses them too) — they
// live in components/ui/Glyphs and are re-exported below with the toggle.

/** RAG off — slashed circle (same drawing as the scope pill). */
export function GlyphOff({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <circle cx="6" cy="6" r="4.6" stroke="currentColor" strokeWidth="1.2" />
      <path d="M2.8 2.8l6.4 6.4" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

// The toggle is shared shell chrome (Settings uses it too) — it lives in
// components/ui and is re-exported here so chat chrome imports stay local.
export { HairlineToggle } from '../../ui/HairlineToggle';
export { GlyphLock, GlyphGlobe, GlyphNote, GlyphFolder } from '../../ui/Glyphs';

/** Skills — puzzle piece. */
export function GlyphGallery({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <rect x="1.8" y="2.4" width="8.4" height="7.2" rx="1" stroke="currentColor" strokeWidth="1.05" />
      <circle cx="4.4" cy="5" r="0.85" stroke="currentColor" strokeWidth="0.9" />
      <path d="M2.6 8.7l2.2-2 1.6 1.4 1.9-1.8 1.5 1.4" stroke="currentColor" strokeWidth="1.05" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function GlyphSkills({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path
        d="M4.6 1.8h2.2v1.3a1.1 1.1 0 1 0 2.2 0V1.8h1.2v3.4H8.9a1.1 1.1 0 1 0 0 2.2h1.3v3.4H6.8V9.5a1.1 1.1 0 1 0-2.2 0v1.3H1.8V7.4h1.3a1.1 1.1 0 1 0 0-2.2H1.8V1.8z"
        stroke="currentColor" strokeWidth="1.05" strokeLinejoin="round"
      />
    </svg>
  );
}
