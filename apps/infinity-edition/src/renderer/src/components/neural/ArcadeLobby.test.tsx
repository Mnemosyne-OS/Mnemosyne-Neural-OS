// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ArcadeLobby from './ArcadeLobby';
import { ARCADE_PANEL_ATTR, type ArcadeView } from './useStarPilot';
import type { ThemePalette } from './canvasGraphTypes';

const TC = new Proxy({}, { get: () => '#888' }) as ThemePalette;
const t = (k: string, vars?: Record<string, string | number>) => (vars ? `${k}:${JSON.stringify(vars)}` : k);
const view: ArcadeView = {
  on: true, ship: 'dart', camera: 'chase', muted: false, volume: 1, level: 'normal', lobby: true,
  best: { dart: 12, saucer: 0, hornet: 0 },
};

function mount(over: Partial<ArcadeView> = {}) {
  const fns = { onShip: vi.fn(), onLevel: vi.fn(), onMuted: vi.fn(), onVolume: vi.fn(), onCoin: vi.fn() };
  render(<ArcadeLobby arcade={{ ...view, ...over }} {...fns} TC={TC} t={t} />);
  return fns;
}

describe('ArcadeLobby', () => {
  it('is part of the arcade panel, so Space on its buttons is the coin key', () => {
    mount();
    expect(screen.getByTestId('arcade-lobby').hasAttribute(ARCADE_PANEL_ATTR)).toBe(true);
  });

  it('puts the coin in, and leaves no focus behind', () => {
    const { onCoin } = mount();
    const coin = screen.getByTestId('arcade-insert-coin');
    coin.focus();
    fireEvent.click(coin);
    expect(onCoin).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(coin);
  });

  it('offers the three ships and the four levels, the chosen ones pressed', () => {
    const { onShip, onLevel } = mount();
    expect(screen.getByTestId('arcade-lobby-ship-dart').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('arcade-lobby-level-normal').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('arcade-lobby-ship-hornet'));
    fireEvent.click(screen.getByTestId('arcade-lobby-level-insane'));
    expect(onShip).toHaveBeenCalledWith('hornet');
    expect(onLevel).toHaveBeenCalledWith('insane');
  });

  it('says what the level gives: its life points and its score factor', () => {
    mount({ level: 'hard' });
    expect(screen.getByTestId('arcade-lobby-level-hint').textContent).toBe('neural.arcadeLevelHint:{"lives":3,"factor":1.6}');
  });

  it('sound: off, or one of the volume steps, never both pressed', () => {
    const { onMuted, onVolume } = mount({ muted: true });
    expect(screen.getByTestId('arcade-lobby-mute').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('arcade-lobby-volume-1').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByTestId('arcade-lobby-volume-2'));
    expect(onVolume).toHaveBeenCalledWith(2);
    fireEvent.click(screen.getByTestId('arcade-lobby-mute'));
    expect(onMuted).toHaveBeenCalledWith(false);
  });
});
