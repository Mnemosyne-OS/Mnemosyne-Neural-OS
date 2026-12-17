// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The spoken session must survive the zoom: zooming in on the chat window turns
 * the session into a row over the written chat, it does not end it. A remount
 * here would run the session's teardown and close the mic mid-sentence.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import { useEffect } from 'react';

const mounts = { count: 0, unmounts: 0, lastProps: null as null | Record<string, unknown> };

vi.mock('../../shell/voice/VoiceAssistant', () => ({
  VoiceAssistant: (props: Record<string, unknown>) => {
    mounts.lastProps = props;
    useEffect(() => {
      mounts.count += 1;
      return () => { mounts.unmounts += 1; };
    }, []);
    return <div data-testid="voice-session" />;
  },
}));

const aura = { props: null as null | Record<string, unknown> };
vi.mock('../../shell/voice/OrbAura', () => ({
  default: (p: Record<string, unknown>) => { aura.props = p; return <canvas data-testid="orb-aura" />; },
}));

import ChatFar from './ChatFar';
import { screen, fireEvent, waitFor } from '@testing-library/react';

const base = {
  voiceOpen: true,
  onStartVoice: () => {},
  onCloseVoice: () => {},
  voiceActions: [],
  onVoiceAction: () => {},
  onVoiceTurn: () => {},
  lang: 'fr',
  t: (k: string) => k,
};

describe('ChatFar — the spoken session across the zoom', () => {
  beforeEach(() => { mounts.count = 0; mounts.unmounts = 0; mounts.lastProps = null; });

  it('keeps the same session when the window goes from far to zoomed in and back', () => {
    const { rerender } = render(<ChatFar {...base} compact={false} />);
    rerender(<ChatFar {...base} compact />);
    rerender(<ChatFar {...base} compact={false} />);
    expect(mounts.count).toBe(1);
    expect(mounts.unmounts).toBe(0);
  });

  it('hands the session the host transcript callback and the compact flag', () => {
    const onVoiceTurn = vi.fn();
    render(<ChatFar {...base} compact onVoiceTurn={onVoiceTurn} />);
    expect(mounts.lastProps?.onTurn).toBe(onVoiceTurn);
    expect(mounts.lastProps?.compact).toBe(true);
  });
});

describe('ChatFar — the light behind her at rest', () => {
  beforeEach(() => { aura.props = null; localStorage.removeItem('mnemo:orb_face'); });

  it('puts nothing behind the resting orb unless « also at rest » is on', async () => {
    localStorage.setItem('mnemo:orb_face', JSON.stringify({ skin: 'aurora', aura: 'vortex' }));
    render(<ChatFar {...base} voiceOpen={false} />);
    await new Promise(r => setTimeout(r, 20));
    expect(screen.queryByTestId('orb-aura')).toBeNull();
  });

  it('puts the chosen light behind the resting orb when asked, at 30 frames a second', async () => {
    localStorage.setItem('mnemo:orb_face', JSON.stringify({ skin: 'aurora', aura: 'vortex', auraAtRest: true }));
    render(<ChatFar {...base} voiceOpen={false} />);
    const canvas = await screen.findByTestId('orb-aura');
    // The light finds the orb it must centre on inside the same box.
    expect(canvas.parentElement?.querySelector('[data-orb-anchor]')).not.toBeNull();
    expect(canvas.parentElement?.style.position).toBe('relative');
    expect(aura.props?.skin).toBe('vortex');
    expect(aura.props?.phase).toBe('idle');
    expect(aura.props?.maxFps).toBe(30);
  });

  it('shows nothing behind her when the light is off', async () => {
    localStorage.setItem('mnemo:orb_face', JSON.stringify({ skin: 'aurora', aura: 'none', auraAtRest: true }));
    render(<ChatFar {...base} voiceOpen={false} />);
    await new Promise(r => setTimeout(r, 20));
    expect(screen.queryByTestId('orb-aura')).toBeNull();
  });
});

describe('ChatFar — taking the orb out of Mnemosyne (doc 156)', () => {
  it('offers it on a right click on the resting orb, once main has said where she is', async () => {
    render(<ChatFar {...base} voiceOpen={false} />);
    fireEvent.contextMenu(document.querySelector('[data-orb-anchor]') as Element, { clientX: 120, clientY: 90 });
    // No window id in this test: two entries, the screen and « above every app ».
    await screen.findAllByRole('menuitem');
    await waitFor(() => expect((screen.getAllByRole('menuitem')[1] as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getAllByRole('menuitem')[1] as Element);
    expect(window.mnemo.orbFloat.set).toHaveBeenCalledWith(true);
    expect(screen.queryByRole('menuitem')).toBeNull();
  });

  it('keeps the choice off until main has said whether she is out', async () => {
    const state = window.mnemo.orbFloat.state as unknown as { mockReturnValueOnce: (v: unknown) => void };
    state.mockReturnValueOnce(new Promise(() => {})); // main never answers
    render(<ChatFar {...base} voiceOpen={false} />);
    fireEvent.contextMenu(document.querySelector('[data-orb-anchor]') as Element, { clientX: 120, clientY: 90 });
    const items = await screen.findAllByRole('menuitem');
    // The two pin entries wait for main; the model's own tone (doc 159 §14) is
    // a switch of this window and needs no answer from anyone.
    const pins = items.filter(item => item.getAttribute('data-testid') !== 'orb-free-tone');
    expect(pins).toHaveLength(2);
    for (const item of pins) expect((item as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('orb-free-tone') as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('ChatFar — switching the model from the orb (doc 31 §14.15)', () => {
  it('a local model picked in the menu opens its loading ritual on the orb, the menu closed', async () => {
    const m = window.mnemo.model as unknown as Record<'getConfig' | 'getInstalled' | 'isReady' | 'warmLocal', ReturnType<typeof vi.fn>>;
    m.getConfig.mockResolvedValueOnce({ mode: 'local', local: { activeModel: 'lfm3-1.7b' } });
    m.getInstalled.mockResolvedValueOnce([{ id: 'lfm3-1.7b', label: 'LFM3 1.7B', task: 'llm' }, { id: 'qwen35-2b', label: 'Qwen3.5 2B', task: 'llm' }]);
    m.isReady.mockResolvedValue(true);
    render(<ChatFar {...base} voiceOpen={false} />);
    fireEvent.contextMenu(document.querySelector('[data-orb-anchor]') as Element, { clientX: 120, clientY: 90 });
    fireEvent.click(await screen.findByTestId('orb-model-qwen35-2b'));
    expect(screen.queryByTestId('orb-model-qwen35-2b')).toBeNull();
    expect((await screen.findAllByText(/Qwen3.5 2B/)).length).toBeGreaterThan(0);
    m.isReady.mockResolvedValue(false);
  });
});
