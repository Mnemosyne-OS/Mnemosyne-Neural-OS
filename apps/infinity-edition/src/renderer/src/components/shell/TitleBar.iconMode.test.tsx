// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The title bar in icons mode (titleBarMode): the wordmark goes, the activity
 * line keeps its glyph and moves its sentence to the tooltip; in text mode
 * nothing changes.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import TitleBar from './TitleBar';
import { mockMnemo } from '../../../../test/setup';
import { TITLE_BAR_MODE_KEY, reloadTitleBarMode, setTitleBarMode } from './titleBarMode';

const LABEL = 'Indexing DevVault — 42/380';

async function renderWithActivity(): Promise<void> {
  let captured: ((ev: unknown) => void) | null = null;
  mockMnemo.activity.on.mockImplementation((cb: (ev: unknown) => void) => {
    captured = cb;
    return () => { captured = null; };
  });
  await act(async () => { render(<TitleBar />); });
  const cb = captured as ((ev: unknown) => void) | null;
  if (!cb) throw new Error('activity.on was never subscribed');
  await act(async () => { cb({ type: 'embed', label: LABEL, stage: 'DevVault', done: false }); });
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  reloadTitleBarMode();
});

afterEach(() => {
  cleanup();
});

describe('TitleBar icons mode', () => {
  it('icons: no wordmark, the activity sentence only in the tooltip', async () => {
    setTitleBarMode('icons');
    await renderWithActivity();
    const bar = document.querySelector('.titlebar-drag-region') as HTMLElement;
    expect(bar.dataset.compact).toBe('true');
    expect(screen.queryByText(/mnemosyne os/i)).not.toBeInTheDocument();
    const activity = screen.getByTestId('titlebar-activity');
    // In the right-hand flow, where it cannot sit on top of the other pills.
    expect(activity.dataset.inFlow).toBe('true');
    expect(activity.style.position).toBe('relative');
    expect(activity.textContent).not.toContain(LABEL);
    expect(activity.getAttribute('title')).toContain(LABEL);
    expect(activity.getAttribute('title')).toContain('DevVault');
  });

  it('auto in a DOM without layout keeps the words', async () => {
    await renderWithActivity();
    const bar = document.querySelector('.titlebar-drag-region') as HTMLElement;
    expect(bar.dataset.compact).toBe('false');
    expect(screen.getByText(/mnemosyne os/i)).toBeInTheDocument();
    expect(screen.getByTestId('titlebar-activity').textContent).toContain(LABEL);
    expect(screen.getByTestId('titlebar-activity').dataset.inFlow).toBe('false');
  });

  it('follows another window writing the choice (a real storage event)', async () => {
    setTitleBarMode('text');
    await renderWithActivity();
    expect(screen.getByText(/mnemosyne os/i)).toBeInTheDocument();
    await act(async () => {
      localStorage.setItem(TITLE_BAR_MODE_KEY, 'icons');
      window.dispatchEvent(new StorageEvent('storage', { key: TITLE_BAR_MODE_KEY, newValue: 'icons' }));
    });
    expect((document.querySelector('.titlebar-drag-region') as HTMLElement).dataset.compact).toBe('true');
  });

  it('switches live when the setting changes', async () => {
    setTitleBarMode('text');
    await renderWithActivity();
    expect(screen.getByText(/mnemosyne os/i)).toBeInTheDocument();
    await act(async () => { setTitleBarMode('icons'); });
    expect(screen.queryByText(/mnemosyne os/i)).not.toBeInTheDocument();
  });
});
