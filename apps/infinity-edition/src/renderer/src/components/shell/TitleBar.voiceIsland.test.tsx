// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The title bar's pill while the orb works (field, Tony, 2026-10-15): it read
 * « Listening · barge-in » while the orb was still loading its voice.
 *
 * 🚨 What is pinned: an open orb microphone colours the pill and gives it the
 * lever, but never chooses its words — « Listening » appears only for the
 * listening step. Every other door keeps its own pill.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react';
import TitleBar from './TitleBar';
import { cutAllMics, openMic, openMics } from '../widgets/chat/micDevice';
import {
  publishVoiceStep, resetVoiceStatusForTests, trackWarmup, ORB_BARGE_IN_MIC, ORB_LISTEN_MIC,
} from '../../lib/voiceTurnStatus';
import en from '../../i18n/locales/en.json';

/** A track like Chromium's: `stop()` ends it and fires nothing. */
function fakeStream(): MediaStream {
  const track = { readyState: 'live', stop() { this.readyState = 'ended'; }, addEventListener: () => {} };
  return { getTracks: () => [track] } as unknown as MediaStream;
}

const LISTENING = en.voiceAgent.island.listening;
const island = () => screen.queryByTestId('voice-island');
const micPill = () => screen.queryByTestId('mic-open');

beforeEach(() => {
  cutAllMics();
  resetVoiceStatusForTests();
  Object.defineProperty(globalThis.navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn(async () => fakeStream()) },
  });
});
afterEach(() => {
  cleanup();
  cutAllMics();
  resetVoiceStatusForTests();
  vi.useRealTimers();
});

describe('TitleBar — the orb\'s pill', () => {
  it('🚨 a voice still loading with the barge-in mic open does NOT say « Listening »', async () => {
    trackWarmup('tts', 'xtts', 'XTTS-v2', new Promise(() => {}));
    await act(async () => { await openMic(ORB_BARGE_IN_MIC); });
    await act(async () => { render(<TitleBar />); });
    act(() => { publishVoiceStep('orb', { kind: 'voicing', id: 'xtts', name: 'XTTS-v2' }); });

    const pill = island();
    expect(pill).not.toBeNull();
    expect(pill!.textContent).not.toContain(LISTENING);
    expect(pill!.textContent).toContain('XTTS-v2');
    // The mic is open: the record dot and the lever, but NOT a red pill (it read as an error).
    expect(pill!.getAttribute('data-tone')).toBe('busy');
    expect(screen.queryByTestId('voice-island-rec')).not.toBeNull();
    expect(pill!.tagName).toBe('BUTTON');
    // …and the door's own sentence (« Listening · barge-in ») is gone.
    expect(micPill()).toBeNull();
    expect(document.body.textContent).not.toContain(`${en.titlebar.micOne.split(' · ')[0]} · ${ORB_BARGE_IN_MIC}`);
  });

  it('says « Listening » for the listening step, and its click cuts the mic', async () => {
    await act(async () => { await openMic(ORB_LISTEN_MIC); });
    await act(async () => { render(<TitleBar />); });
    act(() => { publishVoiceStep('orb', { kind: 'listening' }); });
    expect(island()!.textContent).toBe(LISTENING);
    // Green: the person's turn to speak.
    expect(island()!.getAttribute('data-tone')).toBe('listening');
    expect(screen.queryByTestId('voice-island-rec')).not.toBeNull();
    await act(async () => { fireEvent.click(island()!); });
    expect(openMics()).toHaveLength(0);
  });

  it('a load with no mic open is a wait, not a microphone: no red, no lever', async () => {
    await act(async () => { render(<TitleBar />); });
    act(() => { publishVoiceStep('orb', { kind: 'waking', engine: 'stt', id: 'w', name: 'Whisper' }); });
    expect(island()!.tagName).toBe('SPAN');
    expect(island()!.getAttribute('data-tone')).toBe('busy');
    expect(island()!.textContent).toContain('Whisper');
    expect(screen.queryByTestId('voice-island-rec')).toBeNull();
  });

  it('the clock moves while the load runs', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    vi.setSystemTime(new Date('2026-10-15T20:00:00Z'));
    await act(async () => { render(<TitleBar />); });
    act(() => { publishVoiceStep('orb', { kind: 'waking', engine: 'stt', id: 'w', name: 'Whisper' }); });
    expect(island()!.textContent).toContain('00:00');
    await act(async () => { vi.advanceTimersByTime(3_000); });
    expect(island()!.textContent).toContain('00:03');
  });

  it('🚨 another door keeps its own pill next to the orb\'s', async () => {
    await act(async () => { await openMic('recorder'); });
    await act(async () => { render(<TitleBar />); });
    act(() => { publishVoiceStep('orb', { kind: 'thinking' }); });
    // The recorder's mic is not the orb's: the orb's pill stays a wait, not a red light.
    expect(island()!.getAttribute('data-tone')).toBe('busy');
    expect(micPill()!.textContent).toContain('recorder');
  });

  it('without an orb turn, the door pill is unchanged', async () => {
    await act(async () => { await openMic(ORB_BARGE_IN_MIC); });
    await act(async () => { render(<TitleBar />); });
    expect(island()).toBeNull();
    expect(micPill()!.textContent).toContain(ORB_BARGE_IN_MIC);
  });
});
