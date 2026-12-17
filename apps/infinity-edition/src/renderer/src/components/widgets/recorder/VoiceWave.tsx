// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceWave — three sine lines that swell with a voice.
 *
 * The level comes from whoever owns the sound: the player's analyser while a
 * recording plays, the microphone meters while one records. The wave only
 * draws what it is given; a level of 0 is a calm, still-living line.
 *
 * SVG and not canvas: the strokes are theme variables (rule 12) and survive
 * the perf mode that strips filters. The paths are written straight to the
 * DOM each frame, never through React state, so a playing wave costs no
 * re-render.
 *
 * 🚨 The frame loop runs only while `active`, draws only while the page is
 * visible, and is cancelled on cleanup (rule 13). Under
 * `prefers-reduced-motion` the wave is drawn once, calm, and stays still.
 *
 * @module widgets/recorder/VoiceWave
 */
import { useEffect, useRef } from 'react';
import { wavePath } from './sessionPlayerModel';

interface Props {
  /** Read once per frame while active. 0..1. */
  getLevel: () => number;
  active: boolean;
  width?: number;
  height?: number;
  className?: string;
  testId?: string;
}

/** Each line: its crests across the width, its speed, its share of the level. */
const LINES = [
  { cycles: 1.5, speed: 2.1, gain: 1, cls: 'rec-wave-a' },
  { cycles: 2.2, speed: -2.9, gain: 0.7, cls: 'rec-wave-b' },
  { cycles: 3.1, speed: 3.7, gain: 0.45, cls: 'rec-wave-c' },
] as const;

function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

export default function VoiceWave({
  getLevel, active, width = 220, height = 36, className, testId,
}: Props) {
  const paths = useRef<(SVGPathElement | null)[]>([]);
  /** The latest getter, so a new function each render does not restart the loop. */
  const levelOf = useRef(getLevel);
  levelOf.current = getLevel;

  useEffect(() => {
    let raf = 0;
    let smooth = 0;
    let last = performance.now();
    let phase = 0;

    const draw = (level: number) => {
      LINES.forEach((line, i) => {
        const el = paths.current[i];
        if (!el) return;
        el.setAttribute('d', wavePath({
          width, height, level: level * line.gain, phase: phase * line.speed, cycles: line.cycles,
        }));
      });
    };

    // Still: a calm line, never a level nobody measured.
    if (!active || reducedMotion()) {
      draw(0);
      return undefined;
    }

    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      phase += dt;
      if (document.visibilityState === 'visible') {
        // Fast up, slow down: a syllable lands at once, the tail fades.
        const target = Math.min(1, Math.max(0, levelOf.current()));
        smooth += (target - smooth) * (target > smooth ? 0.5 : 0.12);
        draw(smooth);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [active, width, height]);

  return (
    <svg
      className={`rec-wave${active ? ' rec-wave-on' : ''}${className ? ` ${className}` : ''}`}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden
      data-testid={testId}
    >
      {LINES.map((line, i) => (
        <path
          key={line.cls}
          ref={(el) => { paths.current[i] = el; }}
          className={line.cls}
          d={wavePath({ width, height, level: 0, phase: 0, cycles: line.cycles })}
        />
      ))}
    </svg>
  );
}
