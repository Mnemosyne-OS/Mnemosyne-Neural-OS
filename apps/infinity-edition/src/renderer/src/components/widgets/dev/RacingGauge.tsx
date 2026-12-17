// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RacingGauge — a car-dashboard dial, drawn as inline SVG.
 *
 * The alternative skin for the CPU/memory meters (devDiagnosticsSkinPrefs.ts):
 * three fixed colour zones matching the same ok/warn/hot thresholds the bar
 * skin already uses (loadLevel), tick marks, and a needle. Each zone is drawn
 * twice — a soft wide halo plus a thin bright core — for the neon-tube look
 * an arcade dashboard actually has, instead of a flat progress ring; the
 * needle and its hub carry the same glow so the dial reads as ONE lit
 * instrument rather than a decoration next to a number.
 *
 * `showValue` bakes the percentage (and an optional caption) into the dial
 * itself, LCD-style — the far view's whole point (2026-09-03: "fait péter
 * l'arcade") is that the gauge IS the read-out, not a decoration standing
 * next to a giant headline number. The detailed panel leaves this off: its
 * own header above the dial already prints the number, and a screen reader
 * never has to parse a purely decorative dial there (Meter, in
 * DevDiagnosticsContent).
 *
 * No charting library, same reasoning as LiveChart: the whole drawing is a
 * handful of SVG primitives, and the trigonometry lives in
 * lib/gaugeGeometry.ts where it is tested without mounting React — a flipped
 * sweep-flag still LOOKS like a dial.
 */
import { angleForPct, pointOnDial, dialArcPath, dialTicks } from '../../../lib/gaugeGeometry';
import { loadLevel, LOAD_COLOR } from '../../../lib/diagnosticsFormat';

const W = 160;
const H = 92;
/** Extra canvas below the pivot for the LCD read-out — only spent when `showValue` is on. */
const VALUE_BAND = 34;
const CX = 80;
const CY = 72;
const R = 48;
const TRACK_WIDTH = 10;

export interface RacingGaugeProps {
  pct: number;
  /**
   * Fixed pixel size, for a compact placement (e.g. next to a big number in
   * the far view) instead of the default "fill the card" behaviour. Omit
   * both to keep the original block-width sizing the detailed panel uses.
   */
  width?: number;
  height?: number;
  /** Draws "42%" (and `label`, if given) inside the dial as a glowing LCD read-out. */
  showValue?: boolean;
  /** Short caption under the value ("CPU"), only ever drawn alongside `showValue`. */
  label?: string;
}

export default function RacingGauge({ pct, width, height, showValue = false, label }: RacingGaugeProps) {
  const clamped = Math.min(100, Math.max(0, pct));
  const needleTip = pointOnDial(CX, CY, R - 14, angleForPct(clamped));
  const ticks = dialTicks(CX, CY, R + 6, R - 4);
  const level = loadLevel(clamped);
  const glow = LOAD_COLOR[level];
  const boxH = showValue ? H + VALUE_BAND : H;
  const cssHeight = height ?? boxH;
  // preserveAspectRatio's default ("meet") already fits the dial inside
  // whatever box is given without distorting it — a fixed pixel width/height
  // is enough, no separate aspect-ratio math needed here.
  const style: React.CSSProperties = width != null
    ? { width, height: cssHeight, display: 'block', flexShrink: 0 }
    : { width: '100%', height: cssHeight, display: 'block' };

  // Decorative when a sibling already prints the number in plain text
  // (the detailed panel's own header) — hidden from the a11y tree there.
  // Once the dial IS the only place the value appears (showValue), it needs
  // a real accessible name instead.
  const a11yProps = showValue
    ? { 'aria-label': [label, `${Math.round(clamped)}%`].filter(Boolean).join(' ') }
    : { 'aria-hidden': true as const };

  return (
    <svg
      viewBox={`0 0 ${W} ${boxH}`}
      style={style}
      role="img"
      data-testid="racing-gauge"
      {...a11yProps}
    >
      {/* Track */}
      <path d={dialArcPath(CX, CY, R, 0, 100)} fill="none" stroke="rgba(255, 255, 255, 0.1)" strokeWidth={TRACK_WIDTH} strokeLinecap="round" />
      {/* Colour zones, each a soft halo + a bright core — the neon-tube look,
          not a flat ring. Breakpoints match loadLevel, so the dial and the
          digital read-out never disagree about where "hot" starts. */}
      {([['ok', 0, 50], ['warn', 50, 80], ['hot', 80, 100]] as const).map(([tier, from, to]) => (
        <g key={tier}>
          <path d={dialArcPath(CX, CY, R, from, to)} fill="none" stroke={LOAD_COLOR[tier]} strokeOpacity={0.22} strokeWidth={TRACK_WIDTH} />
          <path d={dialArcPath(CX, CY, R, from, to)} fill="none" stroke={LOAD_COLOR[tier]} strokeOpacity={0.95} strokeWidth={2.5} />
        </g>
      ))}
      {/* Ticks every 10%, bolder at 0/50/100 */}
      {ticks.map(([inner, outer], i) => (
        <line
          key={i} x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y}
          stroke="var(--text-secondary)" strokeOpacity={i % 5 === 0 ? 0.75 : 0.4} strokeWidth={i % 5 === 0 ? 1.6 : 1}
        />
      ))}
      {/* Needle, lit from within */}
      <line
        x1={CX} y1={CY} x2={needleTip.x} y2={needleTip.y}
        stroke={glow} strokeWidth={3.5} strokeLinecap="round"
        style={{ filter: `drop-shadow(0 0 4px ${glow})` }}
      />
      <circle cx={CX} cy={CY} r={6} fill={glow} style={{ filter: `drop-shadow(0 0 5px ${glow})` }} />
      <circle cx={CX} cy={CY} r={2.5} fill="var(--bg-surface)" />
      {showValue && (
        <>
          <text
            x={CX} y={CY + 26} textAnchor="middle"
            fontSize={22} fontWeight={800} fontFamily="var(--font-mono, ui-monospace, monospace)"
            fill={glow} style={{ filter: `drop-shadow(0 0 5px ${glow})` }}
          >
            {Math.round(clamped)}%
          </text>
          {label && (
            <text
              x={CX} y={CY + 41} textAnchor="middle"
              fontSize={10} fontWeight={700} letterSpacing={2}
              fill="var(--text-muted)"
              // CSS transform, not a mutated string: the DOM text content (and
              // the accessible name built from it) keeps the label's own
              // casing — only the paint is uppercase.
              style={{ textTransform: 'uppercase' }}
            >
              {label}
            </text>
          )}
        </>
      )}
    </svg>
  );
}
