// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ArcadePanel from './ArcadePanel';
import type { ThemePalette } from './canvasGraphTypes';

const TC = new Proxy({}, { get: () => '#888' }) as ThemePalette;
const t = (k: string) => k;
const view = {
  on: true, ship: 'dart' as const, camera: 'top' as const, muted: false, volume: 1, level: 'normal' as const, lobby: false,
  best: { dart: 12, saucer: 0, hornet: 0 },
};

describe('ArcadePanel', () => {
  it('a click leaves no focus on its button (Space is the fire key)', () => {
    const onToggle = vi.fn();
    render(<ArcadePanel arcade={view} onToggle={onToggle} onMuted={vi.fn()} TC={TC} t={t} />);
    const quit = screen.getByText('neural.arcadeQuit');
    quit.focus();
    fireEvent.click(quit);
    expect(onToggle).toHaveBeenCalledWith(false);
    expect(document.activeElement).not.toBe(quit);
  });

  it('switches the sound off and says it', () => {
    const onMuted = vi.fn();
    const { rerender } = render(<ArcadePanel arcade={view} onToggle={vi.fn()} onMuted={onMuted} TC={TC} t={t} />);
    fireEvent.click(screen.getByText('neural.arcadeSoundOn'));
    expect(onMuted).toHaveBeenCalledWith(true);
    rerender(<ArcadePanel arcade={{ ...view, muted: true }} onToggle={vi.fn()} onMuted={onMuted} TC={TC} t={t} />);
    expect(screen.getByText('neural.arcadeSoundOff')).toBeTruthy();
  });

  it('says the destruction is pretend, and shows the ship\'s record', () => {
    render(<ArcadePanel arcade={view} onToggle={vi.fn()} onMuted={vi.fn()} TC={TC} t={t} />);
    expect(screen.getByText('neural.arcadeFictional')).toBeTruthy();
    expect(screen.getByTestId('arcade-best').textContent).toContain('12');
  });
});

describe('ArcadePanel — on the insert-coin screen', () => {
  it('keeps only the way out: the choices belong to the lobby', () => {
    render(<ArcadePanel arcade={{ ...view, lobby: true }} onToggle={vi.fn()} onMuted={vi.fn()} TC={TC} t={t} />);
    expect(screen.getByText('neural.arcadeQuit')).toBeTruthy();
    expect(screen.queryByText('neural.arcadeSoundOn')).toBeNull();
    expect(screen.queryByTestId('arcade-best')).toBeNull();
    expect(screen.queryByTestId('arcade-ship-dart')).toBeNull();
  });
});
