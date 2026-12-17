// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbIsland — a pill that grows out of the bare orb and names what loads.
 *
 * It opens like a capsule widening from the orb, holds the line of
 * `orbIslandLine` (engine, « cold start », a running clock), and closes back
 * into her when the wait ends. Inert to clicks: a tap meant for the orb never
 * lands on it.
 *
 * @module components/shell/voice/OrbIsland
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { subscribeVoiceStatus, voiceStatus } from '../../../lib/voiceTurnStatus';
import { orbIslandLine, type OrbIslandLine } from './orbIslandLine';

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** How long the pill takes to fold back into the orb once the wait ends (ms). */
export const ORB_ISLAND_CLOSE_MS = 240;
/** A wait must last this long before the pill opens (ms). */
export const ORB_ISLAND_OPEN_DELAY_MS = 400;

interface Props {
  t: Translate;
  /** The orb's drawn size: the pill sits just under it. */
  orbPx: number;
}

export function OrbIsland({ t, orbPx }: Props) {
  const status = useSyncExternalStore(subscribeVoiceStatus, voiceStatus, voiceStatus);
  const [now, setNow] = useState(() => Date.now());
  const waiting = orbIslandLine(status, now, t);

  // A wait shorter than the delay never opens the pill: a warm engine answers
  // in a few hundred ms, and a capsule that pops and folds at once reads as a glitch.
  // Once open, it follows every next step of the same wait without a new delay.
  const lastRef = useRef<OrbIslandLine | null>(null);
  const waitStartRef = useRef<number | null>(null);
  if (!waiting) waitStartRef.current = null;
  else if (waitStartRef.current === null) waitStartRef.current = Date.now();
  const waitedMs = waitStartRef.current === null ? 0 : Date.now() - waitStartRef.current;
  const line = waiting && (lastRef.current || waitedMs >= ORB_ISLAND_OPEN_DELAY_MS) ? waiting : null;
  const delaying = !!waiting && !line;
  const [, bump] = useState(0);
  useEffect(() => {
    if (!delaying) return;
    const id = window.setTimeout(() => bump(n => n + 1), Math.max(0, ORB_ISLAND_OPEN_DELAY_MS - waitedMs));
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-armed only when the delay starts
  }, [delaying]);
  const ticking = !!line?.ticking;

  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, [ticking, status]);

  // The last line stays on screen while the pill folds back, then goes.
  // 🪤 Folding is derived DURING render from the last line kept: set from an
  // effect, the render where the line turns null would return null first, and
  // the pill would vanish for a frame before coming back to fold.
  if (line) lastRef.current = line;
  const [, setGone] = useState(0);
  const open = !!line;
  useEffect(() => {
    if (open || !lastRef.current) return;
    const id = window.setTimeout(() => { lastRef.current = null; setGone(n => n + 1); }, ORB_ISLAND_CLOSE_MS);
    return () => window.clearTimeout(id);
  }, [open]);

  const folding = !line && !!lastRef.current;
  const visible = line ?? (folding ? lastRef.current : null);
  if (!visible) return null;
  const error = visible.tone === 'error';
  return (
    <div
      data-testid="orb-island"
      data-cold={visible.cold ? 'true' : 'false'}
      data-closing={folding ? 'true' : 'false'}
      role="status"
      title={[visible.text, visible.title].filter(Boolean).join('\n')}
      className={folding ? 'orb-island orb-island--closing' : 'orb-island'}
      style={{
        position: 'absolute', left: '50%', top: `calc(50% + ${Math.round(orbPx / 2) + 8}px)`,
        pointerEvents: 'none', zIndex: 2,
        display: 'flex', alignItems: 'center', gap: 6,
        maxWidth: 320, padding: '4px 12px', borderRadius: 999,
        background: 'var(--bg-panel)',
        border: `1px solid ${error ? 'var(--accent-danger)' : 'var(--border-subtle)'}`,
        color: error ? 'var(--accent-danger)' : 'var(--text-secondary)',
        fontSize: 11, lineHeight: 1.3, whiteSpace: 'nowrap',
      }}
    >
      {!error && <span aria-hidden className="orb-island__dot" />}
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{visible.text}</span>
    </div>
  );
}
