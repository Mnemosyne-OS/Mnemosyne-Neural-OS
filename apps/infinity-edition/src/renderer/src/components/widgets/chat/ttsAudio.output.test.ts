// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ttsAudio.output.test — the voice follows a new default output (field
 * 2026-12-11: a Bluetooth speaker connected while the app ran played the voice
 * chopped until Ctrl+R rebuilt the audio context).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { freshAudioCtx, audioCtx, pinAudioCtx, __resetAudioCtxForTests } from './ttsAudio';

class FakeCtx {
  state: AudioContextState = 'running';
  close = vi.fn(async () => { this.state = 'closed'; });
  resume = vi.fn(async () => undefined);
}

let output = 'Default - Speakers (Realtek)';
let onChange: (() => void) | null = null;
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(() => {
  __resetAudioCtxForTests();
  output = 'Default - Speakers (Realtek)';
  onChange = null;
  vi.stubGlobal('AudioContext', FakeCtx);
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      enumerateDevices: async () => [{ kind: 'audiooutput', deviceId: 'default', label: output }],
      addEventListener: (_: string, cb: () => void) => { onChange = cb; },
    },
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

/** The default output becomes `label`, as Windows announces it. */
async function switchOutput(label: string): Promise<void> {
  output = label;
  onChange?.();
  await flush();
}

describe('the voice and the default output', () => {
  it('🚨 a new turn after the default output changed gets a new context, and the old one is closed', async () => {
    const first = freshAudioCtx() as unknown as FakeCtx;
    await flush();
    await switchOutput('Default - Haut-parleurs (JBL)');
    const second = freshAudioCtx() as unknown as FakeCtx;
    expect(second).not.toBe(first);
    expect(first.close).toHaveBeenCalled();
  });

  it('mid-turn reads (audioCtx) never swap the context under a playing turn', async () => {
    const first = freshAudioCtx();
    await flush();
    await switchOutput('Default - Haut-parleurs (JBL)');
    expect(audioCtx()).toBe(first);
  });

  it('a device event that leaves the default output as it was keeps the context', async () => {
    const first = freshAudioCtx();
    await flush();
    await switchOutput('Default - Speakers (Realtek)');
    expect(freshAudioCtx()).toBe(first);
  });

  it('a context a music element is wired to is never closed', async () => {
    const first = freshAudioCtx() as unknown as FakeCtx;
    pinAudioCtx();
    await flush();
    await switchOutput('Default - Haut-parleurs (JBL)');
    expect(freshAudioCtx()).toBe(first);
    expect(first.close).not.toHaveBeenCalled();
  });
});
