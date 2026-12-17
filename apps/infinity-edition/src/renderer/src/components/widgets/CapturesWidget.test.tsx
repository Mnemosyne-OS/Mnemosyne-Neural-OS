// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('./WidgetShell', () => ({
  default: ({ children, title }: { children: ReactNode; title: string }) => <div data-testid="shell" data-title={title}>{children}</div>,
}));

import CapturesWidget from './CapturesWidget';

const api = () => window.mnemo.captures as unknown as Record<string, ReturnType<typeof vi.fn>>;
const props = { id: 'captures', x: 0, y: 0, w: 800, h: 600, visible: true, zIndex: 1, onClose: vi.fn() } as unknown as Parameters<typeof CapturesWidget>[0];

function capture(id: string, over: Record<string, unknown> = {}) {
  return {
    id, folder: 'ui', createdAt: Date.now(), updatedAt: Date.now(), title: '', note: '', width: 10, height: 10,
    region: { x: 0, y: 0, w: 10, h: 10, displayId: '1', scaleFactor: 1 },
    marks: [{ n: 1, kind: 'pin', x: 1, y: 1, color: '#ff3b30', comment: 'le bouton est coupé' }],
    forAgent: { sessionId: 's1', harness: 'claude-code', label: 'wt-captures', cwd: 'C:/r' },
    status: 'new', seenBy: [], done: null, hasMarked: true, dir: 'C:/h/.mnemosyne/captures/ui', ...over,
  };
}

describe('CapturesWidget', () => {
  beforeEach(() => {
    api().list!.mockResolvedValue({ success: true, data: [] });
    api().folders!.mockResolvedValue({ success: true, data: [] });
    api().begin!.mockClear();
  });

  it('says how to start when there is no capture', async () => {
    render(<CapturesWidget {...props} />);
    expect(await screen.findByText(/No capture yet\. Press Capture/)).toBeTruthy();
  });

  it('says the captures could not be read, never an empty list', async () => {
    api().list!.mockResolvedValue({ success: false, error: 'EACCES' });
    render(<CapturesWidget {...props} />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('EACCES');
  });

  it('lists the captures with their first comment and agent, and the Capture button opens one', async () => {
    api().list!.mockResolvedValue({ success: true, data: [capture('20261110-143205')] });
    render(<CapturesWidget {...props} />);
    expect(await screen.findByText('le bouton est coupé')).toBeTruthy();
    expect(screen.getByText('→ wt-captures')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Capture$/ }));
    await waitFor(() => expect(api().begin).toHaveBeenCalled());
  });

  it('copies an opened capture to the clipboard by its id', async () => {
    api().list!.mockResolvedValue({ success: true, data: [capture('20261110-143205')] });
    api().copy!.mockClear().mockResolvedValue({ success: true, data: true });
    render(<CapturesWidget {...props} />);
    fireEvent.click(await screen.findByText('le bouton est coupé'));
    fireEvent.click(await screen.findByRole('button', { name: /^Copy$/ }));
    await waitFor(() => expect(api().copy).toHaveBeenCalledWith({ id: '20261110-143205' }));
    expect(await screen.findByText(/Copied with its marks/)).toBeTruthy();
  });

  it('the rewind switch: off at first, on shows the screen kept and the readout, a stop says why', async () => {
    let push: ((s: unknown) => void) | null = null;
    api().onRewindChanged!.mockImplementation((cb: (s: unknown) => void) => { push = cb; return () => {}; });
    api().rewind!.mockResolvedValue({ success: true, data: { on: true, display: { id: '7', label: 'DELL U2720Q' }, stats: null, stopped: null } });
    render(<CapturesWidget {...props} />);
    const button = await screen.findByRole('button', { name: /Rewind: off/ });
    fireEvent.click(button);
    await waitFor(() => expect(api().rewind).toHaveBeenCalledWith({ on: true }));
    expect(await screen.findByRole('button', { name: /Rewind on: DELL U2720Q/ })).toBeTruthy();
    expect(screen.getByTestId('rewind-readout').textContent).toContain('starting');
    await act(async () => {
      (push as ((s: unknown) => void) | null)?.({ on: true, display: { id: '7', label: 'DELL U2720Q' }, stats: { frames: 50, bytes: 31457280, fps: 4.9, msPerFrame: 38, width: 2560, height: 1440, frozen: false }, stopped: null });
    });
    expect(screen.getByTestId('rewind-readout').textContent).toBe('4.9 fps · 38 ms per frame · 30.0 MB · 2560×1440 · 50 frames');
    await act(async () => { (push as ((s: unknown) => void) | null)?.({ on: false, display: null, stats: null, stopped: 'LOCKED' }); });
    expect(screen.getByText('Rewind stopped: the screen locked')).toBeTruthy();
  });

  it('re-reads when a capture changes', async () => {
    let fire: ((e: { id: string | null }) => void) | null = null;
    api().onChanged!.mockImplementation((cb: (e: { id: string | null }) => void) => { fire = cb; return () => {}; });
    api().list!.mockClear();
    render(<CapturesWidget {...props} />);
    await waitFor(() => expect(api().list).toHaveBeenCalledTimes(1));
    (fire as ((e: { id: string | null }) => void) | null)?.({ id: 'x' });
    await waitFor(() => expect(api().list).toHaveBeenCalledTimes(2));
  });
});
