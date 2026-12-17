// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LiveChart.test.tsx — the diagnostics sparkline never implies a trend it does
 * not have.
 *
 * `lib/sparkline.ts` owns the point-mapping geometry and is tested on its own;
 * this file is about what LiveChart decides to draw with it — in particular
 * the "one sample is not a trend" rule, which lives in this component, not
 * the geometry helper.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import LiveChart, { type ChartSeries } from './LiveChart';

const series = (values: number[]): ChartSeries[] => [
  { key: 'cpu', label: 'CPU', color: '#00ff88', values },
];

describe('LiveChart', () => {
  it('shows the waiting label instead of a chart when fewer than 2 samples exist', () => {
    render(<LiveChart series={series([])} emptyLabel="Collecting samples…" />);
    expect(screen.getByText('Collecting samples…')).toBeTruthy();
    expect(document.querySelector('svg')).toBeNull();
  });

  it('still refuses to draw a line for a single sample — one point is not a trend', () => {
    render(<LiveChart series={series([42])} emptyLabel="Collecting samples…" />);
    expect(screen.getByText('Collecting samples…')).toBeTruthy();
    expect(document.querySelector('svg')).toBeNull();
  });

  it('draws one polyline per series once there are at least 2 samples', () => {
    const multi: ChartSeries[] = [
      { key: 'cpu', label: 'CPU', color: '#00ff88', values: [10, 20, 30] },
      { key: 'mem', label: 'Memory', color: '#f59e0b', values: [50, 55] },
    ];
    render(<LiveChart series={multi} emptyLabel="Collecting samples…" />);
    expect(screen.queryByText('Collecting samples…')).toBeNull();
    expect(document.querySelectorAll('svg polyline').length).toBe(2);
  });

  it('labels the chart with the LATEST value of each series, not the first', () => {
    render(<LiveChart series={series([10, 20, 30])} emptyLabel="—" />);
    const svg = document.querySelector('svg');
    expect(svg?.getAttribute('aria-label')).toBe('CPU 30%');
  });

  it('shows the current value in the legend, matching the last sample', () => {
    render(<LiveChart series={series([10, 20, 73])} emptyLabel="—" />);
    expect(screen.getByText('73%')).toBeTruthy();
  });
});
