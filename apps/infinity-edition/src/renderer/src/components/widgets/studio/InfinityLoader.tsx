// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * InfinityLoader — what a long image job looks like while it runs.
 *
 * An ∞ that draws itself in a loop, and a clock. The clock is the part that
 * proves something: a spinner says "I am working", a counter that moves says
 * how long, which is what makes 40 seconds read as work and not as a hang
 * (doc 92 §16.3, field report "c'est vraiment long"). ⛔ Never a percentage:
 * nothing measures how far a cloud model is.
 *
 * @module studio/InfinityLoader
 */
import { useEffect, useState } from 'react';

export interface InfinityLoaderProps {
  /** When the job started (ms since epoch). The clock counts from here. */
  startedAt: number;
  /** What is running, in words. */
  label: string;
  /** A second, quieter line: which model, which door. Optional. */
  detail?: string;
  /** Drawn smaller, for a plane on the board. */
  compact?: boolean;
}

export default function InfinityLoader({ startedAt, label, detail, compact = false }: InfinityLoaderProps) {
  const [now, setNow] = useState(() => Date.now());
  // One tick a second, and only while mounted (rule 10).
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const secs = Math.max(0, Math.floor((now - startedAt) / 1000));
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  const size = compact ? 40 : 56;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="infinity-loader"
      style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: compact ? 4 : 6, padding: compact ? 4 : 8 }}
    >
      <svg width={size} height={size / 2} viewBox="0 0 100 50" aria-hidden="true">
        {/* The track, faint, so the eye reads the shape before the stroke. */}
        <path d={LEMNISCATE} fill="none" stroke="var(--border-subtle)" strokeWidth={5} strokeLinecap="round" />
        <path
          className="mnemo-infinity-draw"
          d={LEMNISCATE}
          fill="none"
          stroke="var(--accent-violet, #7c4dff)"
          strokeWidth={5}
          strokeLinecap="round"
          strokeDasharray="70 170"
        />
      </svg>
      <span style={{ fontSize: compact ? 10.5 : 11.5, color: 'var(--text-primary)', textAlign: 'center' }}>{label}</span>
      <span data-testid="infinity-clock" style={{ fontSize: compact ? 10 : 11, color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
        {clock}
      </span>
      {detail && (
        <span style={{ fontSize: 9.5, color: 'var(--text-muted)', textAlign: 'center' }}>{detail}</span>
      )}
    </div>
  );
}

/** A figure-eight drawn as one closed path, about 240 units long. */
const LEMNISCATE =
  'M50 25 C 62 8, 90 8, 90 25 C 90 42, 62 42, 50 25 C 38 8, 10 8, 10 25 C 10 42, 38 42, 50 25 Z';
