// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FileDropZone — the one drop target this app draws.
 *
 * Field ask (Tony, 2026-09-16): *« tu peux pas me faire une vraie belle zone de
 * drop avec une jolie icône comme tous les sites pro »*, then *« les autres
 * zones change-les aussi »*.
 *
 * Before this there were three drop targets, each drawn by hand: the gallery's
 * overlay, the shortcut dialog's icon field, and the recorder's line. They had
 * drifted into three dashed borders of different widths, two different accents
 * and three sizes — the same gesture, looking like three features.
 *
 * ## Two shapes, one grammar
 *
 * 🚨 `panel` is the big centred target people expect from a web upload, and
 * `inline` is a single row. They are two SIZES of one idea, never two designs:
 * the dashed edge, the accent it takes while a file is over it, the tinted
 * fill, the icon and the spinner are shared. A row is what a field inside a
 * modal has room for, and growing it to a panel would push the dialog's own
 * buttons off screen — which is why the variant exists at all.
 *
 * ## What it refuses to draw
 *
 * 🎭 No progress BAR while something is being read: nothing on this path
 * measures a total, and a bar is a very convincing way of showing a number
 * nobody has. A clock is offered instead, and the spinner actually turns —
 * a frozen ring is exactly what a dead control looks like, which is how a
 * working-but-slow save got reported as a blockage (doc 119 §14).
 *
 * The drop itself is NOT here: `useGalleryDropZone` owns that, with the native
 * listener and the element-in-state the canvas forces on anyone who wants a
 * drop to arrive at all. This is the appearance, and the appearance only.
 *
 * @module components/ui/FileDropZone
 */
import { type ReactNode, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { DROP_ACCENT, DROP_TINT } from './dropZoneStyle';


export interface FileDropZoneProps {
  /** Big centred target, or a single row for a field inside a modal. */
  variant?: 'panel' | 'inline';
  /** True while a file is over the zone — from `useGalleryDropZone`. */
  over: boolean;
  /** Attach to the element: the hook needs it in state, not a ref. */
  zoneRef: (el: HTMLElement | null) => void;
  /** The icon at rest. Replaced by a turning spinner while busy. */
  icon: ReactNode;
  /** The sentence that names the gesture. */
  title: ReactNode;
  /** What the zone takes, in words. Absent is fine; empty prose is not. */
  hint?: ReactNode;
  /** Shown instead of `title` while something is being read. */
  busyLabel?: string | null;
  /** When the current work began, for the clock. Null = no clock. */
  busySince?: number | null;
  /** Called on a click anywhere in the zone — the picker, usually. */
  onActivate?: () => void;
  /** Read out instead of the visible text, when the caller has a fuller line. */
  ariaLabel?: string;
  /** Fills the width of a row it shares with a button. */
  grow?: boolean;
  'data-testid'?: string;
}

/** `m:ss` since a start, ticking every second while something is running. */
function useElapsed(since: number | null | undefined): string | null {
  const [now, setNow] = useState(() => Date.now());
  // Keyed on WHETHER something is running rather than on the timestamp.
  //
  // ⚠️ Honest note: `since` is a NUMBER a caller sets once, so the two keyings
  // behave identically today — a mutation to `[since]` survives, and that is
  // correct rather than a missing test. The form is kept because the same
  // effect keyed on an OBJECT is what froze the transcription clock for as
  // long as it mattered (doc 112 §7.5b), and because a caller who starts a
  // second job without passing through null would otherwise lose a tick.
  const running = since != null;
  useEffect(() => {
    if (!running) return;
    const h = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(h);
  }, [running]);
  if (since == null) return null;
  const total = Math.max(0, Math.floor((now - since) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export default function FileDropZone({
  variant = 'panel',
  over,
  zoneRef,
  icon,
  title,
  hint,
  busyLabel = null,
  busySince = null,
  onActivate,
  ariaLabel,
  grow = false,
  'data-testid': testId,
}: FileDropZoneProps) {
  const elapsed = useElapsed(busySince);
  const busy = busyLabel !== null;
  const panel = variant === 'panel';

  return (
    <div
      ref={zoneRef}
      data-testid={testId}
      data-over={over ? 'yes' : 'no'}
      data-busy={busy ? 'yes' : 'no'}
      onClick={busy ? undefined : onActivate}
      role={onActivate ? 'button' : undefined}
      tabIndex={onActivate ? 0 : undefined}
      aria-busy={busy}
      aria-label={ariaLabel}
      onKeyDown={onActivate ? (e) => {
        // A zone that can be clicked can be reached by keyboard, or the picker
        // is unreachable without a mouse.
        if (!busy && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onActivate(); }
      } : undefined}
      style={{
        display: 'flex',
        flexDirection: panel ? 'column' : 'row',
        alignItems: 'center',
        justifyContent: panel ? 'center' : 'flex-start',
        gap: panel ? 6 : 10,
        ...(grow ? { flex: 1, minWidth: 0 } : {}),
        padding: panel ? '18px 14px' : '9px 10px',
        borderRadius: panel ? 12 : 9,
        textAlign: panel ? 'center' : 'left',
        border: `1px dashed ${over ? DROP_ACCENT : 'var(--border-subtle)'}`,
        background: over ? DROP_TINT : 'transparent',
        color: 'var(--text-muted)',
        cursor: busy ? 'progress' : onActivate ? 'pointer' : 'default',
        transition: 'border-color 120ms ease, background 120ms ease',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          width: panel ? 38 : 32, height: panel ? 38 : 32,
          borderRadius: panel ? 10 : 8, flexShrink: 0, overflow: 'hidden',
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface)',
          // The icon is what carries the state at a glance, before the words.
          color: over ? DROP_ACCENT : 'var(--text-muted)',
        }}
      >
        {/* 🪤 It has to TURN. `mnemo-spin` is the house animation; a frozen
            ring reads as a control that died. */}
        {busy ? <Loader2 className="mnemo-spin" size={panel ? 18 : 14} strokeWidth={1.8} /> : icon}
      </span>

      <span style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: panel ? 12.5 : 11.5, color: busy ? 'var(--text-secondary)' : 'inherit' }}>
          {busy ? busyLabel : title}
        </span>
        {/* 🎭 A clock, never a bar: nothing here measures a total, and the
            clock is also the only thing that proves the work is still moving. */}
        {busy && elapsed && (
          <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)' }} data-testid="drop-elapsed">
            {elapsed}
          </span>
        )}
        {!busy && hint && <span style={{ fontSize: 10, opacity: 0.8 }}>{hint}</span>}
      </span>
    </div>
  );
}
