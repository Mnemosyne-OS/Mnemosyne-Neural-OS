// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatFar — the orb's ring row under her orb seen from afar (doc 59 §6.11):
 * shown while the pointer is on the far view and 1.5 s after it leaves, never
 * over a spoken session, and talking to her ends the listen her row started.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import type { OrbRingTool } from '../../shell/floatingOrb/orbRingToolsModel';
import { RING_TOOLS_LINGER_MS } from '../../shell/floatingOrb/orbRingToolsModel';
import { LONG_PRESS_MS } from '../../../hooks/useLongPress';
import { HEADER_H } from '../widgetShellInteraction';
import { orbListenState, requestOrbListen, resetOrbListenForTests } from '../../shell/floatingOrb/orbListenStore';

vi.mock('../../shell/voice/VoiceAssistant', () => ({
  VoiceAssistant: () => <div data-testid="voice-session" />,
}));
vi.mock('../../shell/voice/OrbAura', () => ({
  default: () => <canvas data-testid="orb-aura" />,
}));

import ChatFar from './ChatFar';

const base = {
  voiceOpen: false,
  onStartVoice: () => {},
  onCloseVoice: () => {},
  voiceActions: [],
  onVoiceAction: () => {},
  onVoiceTurn: () => {},
  lang: 'fr',
  t: (k: string) => k,
};

const tool = (key: string, over: Partial<OrbRingTool> = {}): OrbRingTool => ({
  key, label: key, icon: <span>{key}</span>, onPress: vi.fn(), ...over,
});

describe('ChatFar — the ring row from afar', () => {
  beforeEach(() => { vi.useFakeTimers(); resetOrbListenForTests(); });
  afterEach(() => { vi.useRealTimers(); resetOrbListenForTests(); });

  it('shows nothing until the pointer is on the far view', () => {
    render(<ChatFar {...base} tools={[tool('new'), tool('scope')]} />);
    expect(screen.queryByTestId('orb-ring-tool-new')).toBeNull();
    fireEvent.pointerEnter(screen.getByTestId('chat-far'));
    expect(screen.getByTestId('orb-ring-tool-new')).toBeTruthy();
    expect(screen.getByTestId('orb-ring-tool-scope')).toBeTruthy();
  });

  it('keeps the row for the orb ring delay after the pointer leaves, then hides it', () => {
    render(<ChatFar {...base} tools={[tool('new')]} />);
    const far = screen.getByTestId('chat-far');
    fireEvent.pointerEnter(far);
    fireEvent.pointerLeave(far);
    act(() => { vi.advanceTimersByTime(RING_TOOLS_LINGER_MS - 1); });
    expect(screen.queryByTestId('orb-ring-tool-new')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.queryByTestId('orb-ring-tool-new')).toBeNull();
  });

  it('a short press on an icon runs it, and does not start a conversation', () => {
    const onStartVoice = vi.fn();
    const t = tool('new');
    render(<ChatFar {...base} onStartVoice={onStartVoice} tools={[t]} />);
    fireEvent.pointerEnter(screen.getByTestId('chat-far'));
    const icon = screen.getByTestId('orb-ring-tool-new');
    fireEvent.pointerDown(icon, { button: 0 });
    fireEvent.pointerUp(icon, { button: 0 });
    expect(t.onPress).toHaveBeenCalledTimes(1);
    expect(onStartVoice).not.toHaveBeenCalled();
  });

  it('a held icon opens its choices at screen size, out of the plane, and a choice runs', () => {
    const onChoose = vi.fn();
    const scope = tool('scope', {
      variants: { items: [{ key: 'all', label: 'all', icon: null }, { key: 'off', label: 'off', icon: null }], chosen: 'all', onChoose },
    });
    render(<ChatFar {...base} tools={[scope]} />);
    fireEvent.pointerEnter(screen.getByTestId('chat-far'));
    fireEvent.pointerDown(screen.getByTestId('orb-ring-tool-scope'), { button: 0 });
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
    const off = screen.getByTestId('orb-ring-variant-off');
    // Portalled to the body, never inside the far view painted on the plane.
    expect(screen.getByTestId('chat-far').contains(off)).toBe(false);
    expect(off.closest('[data-context-menu]')).toBeTruthy();
    // A press inside the portal is not a press outside it: the choice lands.
    fireEvent.pointerDown(off);
    fireEvent.click(off);
    expect(onChoose).toHaveBeenCalledWith('off');
    expect(scope.onPress).not.toHaveBeenCalled();
    expect(screen.queryByTestId('orb-ring-variant-off')).toBeNull();
  });

  it('draws no row over a running spoken session', () => {
    render(<ChatFar {...base} voiceOpen tools={[tool('new')]} />);
    fireEvent.pointerEnter(screen.getByTestId('chat-far'));
    expect(screen.queryByTestId('chat-far-ring')).toBeNull();
    expect(screen.queryByTestId('orb-ring-tool-new')).toBeNull();
  });

  it('draws no row layer at all when the host hands no icon', () => {
    render(<ChatFar {...base} />);
    expect(screen.queryByTestId('chat-far-ring')).toBeNull();
  });

  it("keeps the title bar's height over her when she wears a row (the bar fades in on the same hover)", () => {
    const { unmount } = render(<ChatFar {...base} tools={[tool('new')]} />);
    expect(screen.getByTestId('chat-far').style.paddingTop).toBe(`${14 + HEADER_H}px`);
    unmount();
    render(<ChatFar {...base} />);
    expect(screen.getByTestId('chat-far').style.paddingTop).toBe('14px');
  });

  it('a sticky icon (an open microphone) stays without the pointer', () => {
    render(<ChatFar {...base} tools={[tool('new'), tool('listen', { sticky: true, active: true })]} />);
    expect(screen.queryByTestId('orb-ring-tool-new')).toBeNull();
    expect(screen.getByTestId('orb-ring-tool-listen')).toBeTruthy();
  });

  it('talking to her ends the listen first: one microphone', () => {
    const onStartVoice = vi.fn();
    requestOrbListen();
    expect(orbListenState().phase).not.toBe('off');
    render(<ChatFar {...base} onStartVoice={onStartVoice} tools={[tool('listen')]} />);
    fireEvent.click(screen.getByLabelText('voiceAgent.tapToSpeak'));
    expect(orbListenState().phase).toBe('off');
    expect(onStartVoice).toHaveBeenCalledTimes(1);
  });
});
