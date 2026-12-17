// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevSpaceTab — the fixes from the cold verification (doc 131 §8):
 * a board that refuses the Dev desktop is SAID, a JSON file snippet warns
 * against pasting a second document root, and the Ariadne launcher ends its
 * busy state on its own when the launcher never answers.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { DevSpaceTab } from './DevSpaceTab';
import { OPEN_DEV_DESKTOP_EVENT, OPEN_DEV_WINDOW_EVENT, type DevOutcomeDetail } from '../../../lib/hubDeepLink';
import { launchAppById } from '../launchApp';

vi.mock('../launchApp', () => ({ launchAppById: vi.fn().mockResolvedValue({ success: true }) }));

const t = (key: string, vars?: Record<string, string | number>) =>
  vars ? `${key} ${Object.entries(vars).map(([k, v]) => `${k}=${v}`).join(' ')}` : key;

function mount() {
  return render(<DevSpaceTab t={t} compact={false} onOpenDashboard={() => {}} onOpenCreatorFlow={() => {}} />);
}

/** Stands in for the board: answers every Dev desktop request with `outcome`. */
function boardAnswers(outcome: string) {
  const on = (e: Event) => { const d = (e as CustomEvent<DevOutcomeDetail<string>>).detail; if (d) d.outcome = outcome; };
  window.addEventListener(OPEN_DEV_DESKTOP_EVENT, on);
  window.addEventListener(OPEN_DEV_WINDOW_EVENT, on);
  return () => { window.removeEventListener(OPEN_DEV_DESKTOP_EVENT, on); window.removeEventListener(OPEN_DEV_WINDOW_EVENT, on); };
}

beforeEach(() => {
  (window.mnemo.sdkApps.list as unknown as ReturnType<typeof vi.fn>).mockReset().mockResolvedValue({ success: true, data: [] });
  (launchAppById as unknown as ReturnType<typeof vi.fn>).mockReset().mockResolvedValue({ success: true });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('the Dev desktop tile says what the board did', () => {
  it.each([
    ['ambiguous', 'nav.devDesktopAmbiguous'],
    ['full', 'nav.devDesktopFull'],
  ])('🚨 a board that answers « %s » is said, never a press with no effect', (outcome, key) => {
    const off = boardAnswers(outcome);
    try {
      mount();
      fireEvent.click(screen.getByText('hub.devSpace.tool.desktop'));
      expect(screen.getByRole('alert').textContent).toBe(key);
    } finally { off(); }
  });

  it('🎭 no board listening is « did not answer », never a silent success', () => {
    mount();
    fireEvent.click(screen.getByText('hub.devSpace.tool.desktop'));
    expect(screen.getByRole('alert').textContent).toBe('hub.devSpace.tool.unheard');
  });

  it('🚨 a board refused for want of a license says nothing here: the license wall speaks (doc 95 §12)', () => {
    const off = boardAnswers('license');
    try {
      mount();
      fireEvent.click(screen.getByText('hub.devSpace.tool.desktop'));
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByText('nav.devDesktopFull')).toBeNull();
    } finally { off(); }
  });

  it('an opened desktop says nothing', () => {
    const off = boardAnswers('opened');
    try {
      mount();
      fireEvent.click(screen.getByText('hub.devSpace.tool.desktop'));
      expect(screen.queryByText('hub.devSpace.tool.unheard')).toBeNull();
      fireEvent.click(screen.getByText('hub.devSpace.tool.logs'));
      expect(screen.queryByText('hub.devSpace.tool.unheard')).toBeNull();
    } finally { off(); }
  });
});

describe('the paste warning', () => {
  it('🚨 a JSON file snippet warns against pasting a whole document; the Codex TOML does not', () => {
    mount();
    expect(screen.getByText(/hub\.devSpace\.mergeWarn/)).toBeTruthy();
    fireEvent.click(screen.getByText('Codex'));
    expect(screen.queryByText(/hub\.devSpace\.mergeWarn/)).toBeNull();
  });
});

describe('the Ariadne launcher', () => {
  it('rule 9: a launcher that never answers ends its busy state at 15 s and says why', async () => {
    vi.useFakeTimers();
    (launchAppById as unknown as ReturnType<typeof vi.fn>).mockReturnValue(new Promise(() => {}));
    mount();
    const tile = screen.getByText('hub.devSpace.tool.ariadne').closest('button') as HTMLButtonElement;
    fireEvent.click(tile);
    expect(tile.disabled).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(15_001); });
    expect(tile.disabled).toBe(false);
    expect(screen.getByRole('alert').textContent).toContain('LAUNCH_TIMEOUT');
  });
});
