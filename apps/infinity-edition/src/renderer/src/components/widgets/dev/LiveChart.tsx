// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LiveChart — four percentage series on one axis, drawn as inline SVG.
 *
 * Split out of DevDiagnosticsContent, which had grown to 515 lines by holding
 * the sampling, five card layouts, a chart renderer and a stylesheet at once.
 *
 * No charting library on purpose: the payload is four polylines, and a
 * dependency for that would cost bundle weight and a CSP exception in a panel
 * that already ships. The geometry lives in lib/sparkline.ts, tested on its own,
 * because a wrong chart renders exactly like a right one.
 */
import { toPolylinePoints } from '../../../lib/sparkline';

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
}

/** Drawing box. Stretched to the card width by the viewBox. */
const W = 300;
const H = 70;

export default function LiveChart({ series, emptyLabel }: { series: ChartSeries[]; emptyLabel: string }) {
  const samples = Math.max(...series.map((s) => s.values.length), 0);

  // One point is not a trend — say so rather than drawing a dot and implying one.
  if (samples < 2) {
    return (
      <div style={{ height: H, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10.5px', color: 'var(--text-muted)' }}>
        {emptyLabel}
      </div>
    );
  }

  return (
    <>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        style={{ width: '100%', height: H, display: 'block', overflow: 'visible' }}
        role="img"
        aria-label={series.map((s) => `${s.label} ${Math.round(s.values[s.values.length - 1] ?? 0)}%`).join(', ')}
      >
        {/* 25 / 50 / 75 guides: without them a line has no scale to be read against */}
        {[0.25, 0.5, 0.75].map((f) => (
          <line
            key={f} x1={0} x2={W} y1={H * f} y2={H * f}
            stroke="var(--border-subtle)" strokeWidth={0.5} strokeDasharray="2 3" vectorEffect="non-scaling-stroke"
          />
        ))}
        {series.map((s) => (
          <polyline
            key={s.key}
            points={toPolylinePoints(s.values, W, H)}
            fill="none"
            stroke={s.color}
            strokeWidth={1.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            // The viewBox is stretched horizontally, so a plain stroke would be
            // drawn thicker on one axis than the other.
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '8px' }}>
        {series.map((s) => (
          <span key={s.key} style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '10px', color: 'var(--text-muted)' }}>
            <span style={{ width: '8px', height: '2px', background: s.color, borderRadius: '1px' }} />
            {s.label}
            <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
              {Math.round(s.values[s.values.length - 1] ?? 0)}%
            </span>
          </span>
        ))}
      </div>
    </>
  );
}
