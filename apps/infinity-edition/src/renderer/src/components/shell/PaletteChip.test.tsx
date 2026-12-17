// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The command palette chip in the title bar: shows the person's own combo,
 * follows a rebinding, and a click asks the canvas for the palette exactly as
 * the keys do. A cartridge window (no `palette`) shows no chip.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react';
import PaletteChip from './PaletteChip';
import TitleBar from './TitleBar';
import { DEFAULT_KEYBINDINGS, VOICE_ACTION_EVENT, saveKeybindings, voiceActionFromEvent } from '../../lib/keybindings';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('PaletteChip', () => {
  it('shows the default combo as a keycap', () => {
    render(<PaletteChip />);
    expect(screen.getByTestId('titlebar-palette').textContent).toContain('Ctrl K');
  });

  it('a click asks the canvas for the palette', () => {
    const heard: string[] = [];
    const onAction = (e: Event) => { const a = voiceActionFromEvent(e); if (a) heard.push(a.actionId); };
    window.addEventListener(VOICE_ACTION_EVENT, onAction);
    try {
      render(<PaletteChip />);
      fireEvent.click(screen.getByTestId('titlebar-palette'));
      expect(heard).toEqual(['cmd.palette']);
    } finally {
      window.removeEventListener(VOICE_ACTION_EVENT, onAction);
    }
  });

  it('follows a rebinding made in Settings', async () => {
    render(<PaletteChip />);
    await act(async () => { saveKeybindings({ ...DEFAULT_KEYBINDINGS, 'cmd.palette': 'Ctrl+Shift+P' }); });
    expect(screen.getByTestId('titlebar-palette').textContent).toContain('Ctrl Shift P');
  });

  it('only the board window shows it', async () => {
    await act(async () => { render(<TitleBar />); });
    expect(screen.queryByTestId('titlebar-palette')).not.toBeInTheDocument();
    cleanup();
    await act(async () => { render(<TitleBar palette />); });
    expect(screen.getByTestId('titlebar-palette')).toBeInTheDocument();
  });
});
