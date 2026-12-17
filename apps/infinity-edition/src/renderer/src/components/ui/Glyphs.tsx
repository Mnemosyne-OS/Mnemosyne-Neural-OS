// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Glyphs — shared 12-grid line-art glyphs for shell chrome (doc 59 §3.1).
 *
 * The chrome-wide half of the glyph kit: drawings used outside the chat widget
 * (Settings pages, badges, banners) live here; chat-only glyphs stay in
 * chat/ChatGlyphs.tsx, which re-exports the shared ones so chat imports stay
 * local (same promotion pattern as HairlineToggle).
 */
import type { CSSProperties } from 'react';

const glyph: CSSProperties = { flexShrink: 0, display: 'block' };

interface GlyphProps { size?: number }

/** Focused vault / secured — minimal padlock. */
export function GlyphLock({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <rect x="2.2" y="5.2" width="7.6" height="5.2" rx="1.2" stroke="currentColor" strokeWidth="1.2" />
      <path d="M4 5V3.8a2 2 0 0 1 4 0V5" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

/** Web / cloud scope — meridian globe. */
export function GlyphGlobe({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <circle cx="6" cy="6" r="4.6" stroke="currentColor" strokeWidth="1.2" />
      <path d="M1.4 6h9.2M6 1.4c1.7 1.2 1.7 8 0 9.2M6 1.4c-1.7 1.2-1.7 8 0 9.2" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

/** Notes — a note sheet with a folded corner. */
export function GlyphNote({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M2.2 1.6h5.6l2 2v6.8H2.2z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M7.8 1.6v2h2M4 5.4h4M4 7.6h2.6" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}

/** Hybrid / fast path — lightning bolt. */
export function GlyphBolt({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M6.8 1.2L2.6 6.8h2.8L5.2 10.8 9.4 5.2H6.6z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
    </svg>
  );
}

/** Warning — triangle with an exclamation mark. */
export function GlyphWarning({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M6 1.6L11 10.2H1z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M6 4.6v2.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="6" cy="8.7" r="0.7" fill="currentColor" />
    </svg>
  );
}

/** Local compute — a chip with pins. */
export function GlyphChip({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <rect x="3" y="3" width="6" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.1" />
      <path d="M4.4 3V1.2M7.6 3V1.2M4.4 10.8V9M7.6 10.8V9M3 4.4H1.2M3 7.6H1.2M10.8 4.4H9M10.8 7.6H9" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}

/** Cloud — outline cloud. */
export function GlyphCloud({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M3.4 9.4a2.3 2.3 0 0 1-.3-4.6 3 3 0 0 1 5.8-.7 2.7 2.7 0 0 1-.4 5.3z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
    </svg>
  );
}

/** Ideas — a bulb with filament. */
export function GlyphBulb({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M6 1.4a3.4 3.4 0 0 1 2 6.1c-.5.4-.7.8-.7 1.3H4.7c0-.5-.2-.9-.7-1.3a3.4 3.4 0 0 1 2-6.1z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M4.8 10.5h2.4" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

/** Dream / nocturnal — crescent moon. */
export function GlyphMoon({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M9.8 7.6A4.4 4.4 0 0 1 4.4 2.2a4.4 4.4 0 1 0 5.4 5.4z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
    </svg>
  );
}

/** Paused — two bars. */
export function GlyphPause({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M4.2 2.6v6.8M7.8 2.6v6.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** Search / inspect — magnifier. */
export function GlyphSeek({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <circle cx="5.2" cy="5.2" r="3.4" stroke="currentColor" strokeWidth="1.2" />
      <path d="M7.8 7.8l2.8 2.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

/** Code — angle brackets. */
export function GlyphCode({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M4 3.4L1.6 6 4 8.6M8 3.4L10.4 6 8 8.6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Folder — tabbed folder outline. */
export function GlyphFolder({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M1.6 3.2a1 1 0 0 1 1-1h2.2l1.2 1.4h3.4a1 1 0 0 1 1 1v4.2a1 1 0 0 1-1 1H2.6a1 1 0 0 1-1-1z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
    </svg>
  );
}

/** Reveal/hide secret — eye, slashed when hidden. */
export function GlyphEye({ open = true, size = 11 }: GlyphProps & { open?: boolean }): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M1.2 6C2.4 3.8 4.1 2.7 6 2.7S9.6 3.8 10.8 6C9.6 8.2 7.9 9.3 6 9.3S2.4 8.2 1.2 6z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
      <circle cx="6" cy="6" r="1.4" stroke="currentColor" strokeWidth="1.1" />
      {!open && <path d="M2 10L10 2" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />}
    </svg>
  );
}

/** Change — a pencil. */
export function GlyphPencil({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M2 10l.5-2.3 5.8-5.8a1.1 1.1 0 0 1 1.6 0l.2.2a1.1 1.1 0 0 1 0 1.6L4.3 9.5 2 10z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M7.4 2.8l1.8 1.8" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

/** Delete — a bin; the caller colours it red. */
export function GlyphTrash({ size = 11 }: GlyphProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" style={glyph} aria-hidden="true">
      <path d="M1.8 3.2h8.4M4.6 3.2V2h2.8v1.2M3 3.2l.6 7.2h4.8l.6-7.2" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 5.2v3.4M7 5.2v3.4" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}
