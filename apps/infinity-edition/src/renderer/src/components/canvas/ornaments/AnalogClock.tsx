// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AnalogClock — the dial face, as pure geometry.
 *
 * It takes hours/minutes/seconds, never a clock source: the canvas clock reads
 * the local time and the world clocks read a zone through Intl, and both hand
 * the same three numbers here. That is also what makes the angles testable
 * without waiting for a minute to pass.
 *
 * Colours are tokens (a dial hardcoded in white is invisible on the paper
 * theme), and the sweep hand is the app accent.
 */

import { handAngles } from './analogClockAngles';
export type { HandAngles } from './analogClockAngles';

export default function AnalogClock({ hours, minutes, seconds, size = 92 }: {
  hours: number;
  minutes: number;
  seconds: number;
  size?: number;
}) {
  const a = handAngles(hours, minutes, seconds);
  const hand = (angle: number, length: number, width: number, color: string, key: string) => (
    <line
      key={key}
      x1="50" y1="50"
      x2="50" y2={50 - length}
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      transform={`rotate(${angle} 50 50)`}
    />
  );

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      role="img"
      aria-label={`${String(Math.floor(hours)).padStart(2, '0')}:${String(Math.floor(minutes)).padStart(2, '0')}`}
      style={{ display: 'block' }}
    >
      <circle cx="50" cy="50" r="47" fill="var(--bg-panel)" stroke="var(--border-subtle)" strokeWidth="1.5" />
      {Array.from({ length: 12 }, (_, i) => (
        <line
          key={i}
          x1="50" y1="7"
          x2="50" y2={i % 3 === 0 ? 15 : 12}
          stroke="var(--text-muted)"
          strokeWidth={i % 3 === 0 ? 2 : 1}
          strokeLinecap="round"
          transform={`rotate(${i * 30} 50 50)`}
        />
      ))}
      {hand(a.hour, 24, 3.4, 'var(--text-primary)', 'h')}
      {hand(a.minute, 34, 2.4, 'var(--text-primary)', 'm')}
      {hand(a.second, 38, 1, 'var(--accent-violet, #7c4dff)', 's')}
      <circle cx="50" cy="50" r="2.6" fill="var(--text-primary)" />
    </svg>
  );
}
