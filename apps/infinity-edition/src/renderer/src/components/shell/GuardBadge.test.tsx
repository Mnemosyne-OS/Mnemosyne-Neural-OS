// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import GuardBadge from './GuardBadge';
import en from '../../i18n/locales/en.json';
import { registerGuardEngine, resetGuardStateForTests } from '../../lib/guard/guardState';

/** A channel that talks to nobody: BroadcastChannel crosses vitest's worker
 *  threads, so a real one would hear the disarms other test files post. */
class SilentChannel {
  onmessage: ((e: MessageEvent) => void) | null = null;
  postMessage(): void {}
  close(): void {}
}


const base: GuardState = {
  phase: 'disarmed', rehearsal: false, since: null, exitEndsAt: null,
  telegram: 'ready', cameraAllowed: false, lastSend: null, incidents: 0, appAudible: false,
  locked: false, earless: false, unlockBlockedUntil: null,
};

let push: ((s: GuardState) => void) | null = null;

beforeEach(() => {
  vi.stubGlobal('BroadcastChannel', SilentChannel);
  resetGuardStateForTests();
  // The badge's lever lives in the primary window, where the engine is registered.
  registerGuardEngine(async () => {}, cause => `disarmed (${cause})`);
  const api = window.mnemo.guard;
  vi.mocked(api.onStateChanged).mockImplementation(cb => { push = cb; return () => {}; });
  vi.mocked(api.getState).mockResolvedValue({ success: true, data: base });
  vi.mocked(api.disarm).mockResolvedValue({ success: true, data: base });
});
afterEach(() => {
  resetGuardStateForTests();
  vi.unstubAllGlobals();
  push = null;
});

describe('GuardBadge', () => {
  it('renders nothing while disarmed', async () => {
    const { container } = render(<GuardBadge />);
    await act(async () => {});
    expect(container.innerHTML).toBe('');
  });

  it('says armed since when, and one click disarms with the cause "click"', async () => {
    render(<GuardBadge />);
    await act(async () => {});
    // 22:14 in the test machine's own zone, so the assertion holds in any zone.
    act(() => push?.({ ...base, phase: 'armed', since: new Date(2026, 9, 13, 22, 14).toISOString() }));
    const badge = screen.getByTestId('guard-badge');
    expect(badge.textContent).toMatch(/22:14|10:14/);
    fireEvent.click(badge);
    await act(async () => {});
    expect(window.mnemo.guard.disarm).toHaveBeenCalledWith(expect.objectContaining({ cause: 'click' }));
  });

  it('counts the exit delay down', async () => {
    render(<GuardBadge />);
    await act(async () => {});
    act(() => push?.({ ...base, phase: 'exit', since: new Date().toISOString(), exitEndsAt: new Date(Date.now() + 41_500).toISOString() }));
    expect(screen.getByTestId('guard-badge').textContent).toMatch(/4[12]/);
  });

  it('compact: a shield, the sentence and the disarm in the tooltip, and the click still disarms', async () => {
    render(<GuardBadge compact />);
    await act(async () => {});
    act(() => push?.({ ...base, phase: 'armed', since: new Date(2026, 9, 13, 22, 14).toISOString() }));
    const badge = screen.getByTestId('guard-badge');
    expect(screen.getByTestId('guard-badge-icon')).toBeInTheDocument();
    expect(badge.textContent).toBe('');
    expect(badge.getAttribute('title')).toMatch(/22:14|10:14/);
    expect(badge.getAttribute('title')).toContain(en.guard.badge.disarm);
    fireEvent.click(badge);
    await act(async () => {});
    expect(window.mnemo.guard.disarm).toHaveBeenCalledWith(expect.objectContaining({ cause: 'click' }));
  });
});
