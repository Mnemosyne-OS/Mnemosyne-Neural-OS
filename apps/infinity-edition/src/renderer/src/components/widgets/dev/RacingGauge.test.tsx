// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import RacingGauge from './RacingGauge';

describe('RacingGauge', () => {
  it('renders an SVG dial for a mid-range value', () => {
    const { container } = render(<RacingGauge pct={41} />);
    expect(container.querySelector('svg')).toBeTruthy();
    // Track + 3 zones + needle line = at least 5 paths/lines with a stroke.
    expect(container.querySelectorAll('path').length).toBeGreaterThanOrEqual(4);
  });

  it('clamps an out-of-range percentage instead of throwing', () => {
    expect(() => render(<RacingGauge pct={140} />)).not.toThrow();
    expect(() => render(<RacingGauge pct={-5} />)).not.toThrow();
  });

  it('is decorative — hidden from the accessibility tree since the numeric read-out lives in the header above it', () => {
    const { container } = render(<RacingGauge pct={50} />);
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  describe('showValue', () => {
    it('draws the rounded percentage and the label as visible text inside the dial', () => {
      const { getByText } = render(<RacingGauge pct={41.6} showValue label="CPU" />);
      expect(getByText('42%')).toBeTruthy();
      expect(getByText('CPU')).toBeTruthy();
    });

    it('exposes an accessible name once the dial is the only place the value appears', () => {
      const { container } = render(<RacingGauge pct={41.6} showValue label="CPU" />);
      const svg = container.querySelector('svg');
      expect(svg?.hasAttribute('aria-hidden')).toBe(false);
      expect(svg?.getAttribute('aria-label')).toBe('CPU 42%');
    });

    it('falls back to the bare percentage when no label is given', () => {
      const { container } = render(<RacingGauge pct={10} showValue />);
      expect(container.querySelector('svg')?.getAttribute('aria-label')).toBe('10%');
    });
  });
});
