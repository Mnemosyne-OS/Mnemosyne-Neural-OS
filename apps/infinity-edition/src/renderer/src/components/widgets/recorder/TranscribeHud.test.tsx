// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

let getLevel: (() => number) | null = null;
vi.mock('./VoiceWave', () => ({
  default: (p: { getLevel: () => number }) => { getLevel = p.getLevel; return null; },
}));

import TranscribeHud from './TranscribeHud';

afterEach(() => { cleanup(); getLevel = null; vi.restoreAllMocks(); });

describe('TranscribeHud', () => {
  it('draws the measured share as an arc and says it', () => {
    render(<TranscribeHud fraction={0.4} lastLine="me:3000" />);
    expect(screen.getByTestId('transcribe-hud-pct').textContent).toBe('40%');
    expect(screen.getByTestId('transcribe-hud-arc')).toBeTruthy();
  });

  it('🎭 no measured total: no arc and no percentage, only the turning rings', () => {
    render(<TranscribeHud fraction={null} lastLine={null} />);
    expect(screen.queryByTestId('transcribe-hud-pct')).toBeNull();
    expect(screen.queryByTestId('transcribe-hud-arc')).toBeNull();
    expect(screen.getByTestId('transcribe-hud')).toBeTruthy();
  });

  it('never says more than 100 %', () => {
    render(<TranscribeHud fraction={1.4} lastLine={null} />);
    expect(screen.getByTestId('transcribe-hud-pct').textContent).toBe('100%');
  });

  it('🚨 the wave still pulses when a 13th line arrives into a tail capped at twelve', () => {
    let now = 10_000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { rerender } = render(<TranscribeHud fraction={null} lastLine="me:11000" />);
    now += 3_000;
    expect(getLevel!()).toBeLessThan(0.01);
    // Same length of tail, a new last line.
    rerender(<TranscribeHud fraction={null} lastLine="me:12000" />);
    expect(getLevel!()).toBeGreaterThan(0.9);
  });
});

