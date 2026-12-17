// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WakeWordSection.test.tsx — the switch of a microphone open all day (doc 165 §6).
 *
 * The section reads the state from main and never assumes it: reading, then
 * the engine to install (with its size said), then the switch. The answer of
 * `wake:set` is the state in force, shown even when the save failed, and a
 * refusal is a sentence, not a code.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { WakeWordSection } from './WakeWordSection';
import { mockMnemo } from '../../../../../../test/setup';
import { setWakeListenerState } from '../../../../lib/wake/wakeStateStore';

const t = (k: string, vars?: Record<string, string | number>) => (vars ? `${k} ${JSON.stringify(vars)}` : k);

const status = (over: Partial<WakeStatusDTO> = {}): WakeStatusDTO => ({
  settings: { enabled: false, spokenAs: '' }, installed: true, installing: false, running: false,
  configured: null, name: 'Irina', locked: false, held: null, lastError: null,
  today: { day: '2026-10-22', wakes: 3, confirmed: 2, falseWakes: 1 },
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  setWakeListenerState(null);
});
afterEach(() => { cleanup(); setWakeListenerState(null); });

async function mount() {
  await act(async () => { render(<WakeWordSection t={t} />); });
}

describe('WakeWordSection', () => {
  it('says it is reading before main answers, and an unreadable state as such', async () => {
    mockMnemo.wake.get.mockReturnValueOnce(new Promise(() => {}));
    await mount();
    expect(screen.getByText('voice.wake.reading')).toBeTruthy();
    cleanup();
    mockMnemo.wake.get.mockResolvedValueOnce({ success: false, error: 'BOOM' });
    await mount();
    expect(screen.getByRole('alert').textContent).toContain('BOOM');
  });

  it('not installed: the size is said and the install is one press', async () => {
    mockMnemo.wake.get.mockResolvedValue({ success: true, data: status({ installed: false }) });
    mockMnemo.wake.install.mockResolvedValue({ success: true, data: status() });
    await mount();
    expect(screen.getByText('voice.wake.notInstalled')).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByTestId('wake-install')); });
    expect(mockMnemo.wake.install).toHaveBeenCalledTimes(1);
  });

  it('installed and off: the switch, and no live panel', async () => {
    mockMnemo.wake.get.mockResolvedValue({ success: true, data: status() });
    await mount();
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByTestId('wake-live')).toBeNull();
  });

  it('🎭 a failed save shows the state IN FORCE that main sent back, and the reason', async () => {
    mockMnemo.wake.get.mockResolvedValue({ success: true, data: status() });
    mockMnemo.wake.set.mockResolvedValueOnce({ success: false, error: 'EPERM', data: status() });
    await mount();
    await act(async () => { fireEvent.click(screen.getByRole('switch')); });
    expect(mockMnemo.wake.set).toHaveBeenCalledWith({ enabled: true, spokenAs: '' });
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('alert').textContent).toBe('EPERM');
  });

  it('on: the live panel says what the listener does, and today’s counts', async () => {
    mockMnemo.wake.get.mockResolvedValue({ success: true, data: status({ settings: { enabled: true, spokenAs: '' } }) });
    await mount();
    act(() => setWakeListenerState({ phase: 'listening', block: null, error: null, speech: true, names: ['irina'], missing: [], lastWake: null }));
    expect(screen.getByText(/voice\.wake\.listening/)).toBeTruthy();
    expect(screen.getByText('voice.wake.speechOn')).toBeTruthy();
    expect(screen.getByText(/voice\.wake\.today .*"wakes":3/)).toBeTruthy();
  });

  it('🎭 no listener in this window: it says so, and draws no speech light', async () => {
    mockMnemo.wake.get.mockResolvedValue({ success: true, data: status({ settings: { enabled: true, spokenAs: '' } }) });
    await mount();
    expect(screen.getByText('voice.wake.noListenerHere')).toBeTruthy();
    expect(screen.queryByText('voice.wake.speechOn')).toBeNull();
    expect(screen.queryByText('voice.wake.speechOff')).toBeNull();
  });

  it('a failure is a sentence, with a way to try again', async () => {
    mockMnemo.wake.get.mockResolvedValue({ success: true, data: status({ settings: { enabled: true, spokenAs: '' } }) });
    await mount();
    act(() => setWakeListenerState({ phase: 'failed', block: null, error: 'MIC_REFUSED', speech: false, names: null, missing: [], lastWake: null }));
    expect(screen.getByRole('alert').textContent).toBe('voice.wake.err.MIC_REFUSED');
    expect(screen.getByText('voice.wake.retry')).toBeTruthy();
  });

  it('🚨 the listener finds the name unknown AFTER the page read main: the field still opens', async () => {
    mockMnemo.wake.get.mockResolvedValue({ success: true, data: status({ name: 'Mnemosyne', settings: { enabled: true, spokenAs: '' } }) });
    await mount();
    expect(screen.queryByRole('textbox')).toBeNull();
    // No word reported missing (a name the engine could not split into words): the block alone opens it.
    act(() => setWakeListenerState({ phase: 'idle', block: 'noName', error: null, speech: false, names: [], missing: [], lastWake: null }));
    expect(screen.getByRole('textbox')).toBeTruthy();
  });

  it('a name the engine lacks opens the spelling field, saved when the typing ends', async () => {
    mockMnemo.wake.get.mockResolvedValue({ success: true, data: status({
      name: 'Mnemosyne', settings: { enabled: true, spokenAs: '' }, configured: { names: [], missing: ['mnemosyne'] },
    }) });
    mockMnemo.wake.set.mockResolvedValue({ success: true, data: status({ name: 'Mnemosyne', settings: { enabled: true, spokenAs: 'némo zine' } }) });
    await mount();
    const field = screen.getByRole('textbox');
    fireEvent.change(field, { target: { value: 'némo zine' } });
    expect(mockMnemo.wake.set).not.toHaveBeenCalled();
    await act(async () => { fireEvent.blur(field); });
    expect(mockMnemo.wake.set).toHaveBeenCalledWith({ enabled: true, spokenAs: 'némo zine' });
  });
});
