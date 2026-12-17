// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb's voice as the briefing gets it (doc 154 lot 3): a request is
 * « spoken » only once the pipeline PLAYS that key, « silent » when it never
 * starts, « unavailable » when there is no voice. The card's status line is
 * built from this answer, so a voice that never started must never read as
 * « lu à voix haute ».
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';
import type { BriefingVoice } from './useMorningBriefing';

const tts = { available: true, activeKey: null as string | null, speak: vi.fn() };
let captured: BriefingVoice | null = null;
let capturedQuiet: (() => boolean) | undefined;
const quietArgs: Array<{ enabled: boolean }> = [];

vi.mock('../chat/useTextToSpeech', () => ({ useTextToSpeech: () => tts }));
vi.mock('./useMorningBriefing', () => ({
  useMorningBriefing: (opts: { voice: BriefingVoice; quiet?: () => boolean }) => { captured = opts.voice; capturedQuiet = opts.quiet; },
}));
vi.mock('./useQuietMode', () => ({ useQuietMode: (o: { enabled: boolean }) => { quietArgs.push(o); return null; } }));

import DailyAssistantCanvas from './DailyAssistantCanvas';
import { setQuietUntil } from '../../../lib/notificationPrefs';

beforeEach(() => {
  tts.available = true;
  tts.activeKey = null;
  tts.speak.mockReset();
  captured = null;
});

describe('DailyAssistantCanvas — the voice', () => {
  it('« spoken » only once the pipeline plays THIS key', async () => {
    const view = render(<DailyAssistantCanvas enabled />);
    let outcome: string | null = null;
    void captured!.speak('briefing:2026-10-14', 'texte').then((o) => { outcome = o; });
    expect(tts.speak).toHaveBeenCalledWith('briefing:2026-10-14', 'texte', expect.any(String));
    // Another key playing is not ours.
    tts.activeKey = 'msg-1';
    view.rerender(<DailyAssistantCanvas enabled />);
    await act(async () => { await Promise.resolve(); });
    expect(outcome).toBeNull();
    tts.activeKey = 'briefing:2026-10-14';
    view.rerender(<DailyAssistantCanvas enabled />);
    await act(async () => { await Promise.resolve(); });
    expect(outcome).toBe('spoken');
    view.unmount();
  });

  it('« silent » when the voice never starts', async () => {
    vi.useFakeTimers();
    try {
      const view = render(<DailyAssistantCanvas enabled />);
      const p = captured!.speak('briefing:2026-10-14', 'texte');
      await act(async () => { vi.advanceTimersByTime(46_000); });
      expect(await p).toBe('silent');
      view.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('« unavailable » without a voice, and nothing asked of the pipeline', async () => {
    tts.available = false;
    const view = render(<DailyAssistantCanvas enabled />);
    expect(await captured!.speak('k', 't')).toBe('unavailable');
    expect(tts.speak).not.toHaveBeenCalled();
    view.unmount();
  });
});

describe('DailyAssistantCanvas — the wiring', () => {
  it('X9: the briefing reads the quiet window of the app', () => {
    const view = render(<DailyAssistantCanvas enabled />);
    expect(capturedQuiet?.()).toBe(false);
    setQuietUntil(Date.now() + 60_000);
    try {
      expect(capturedQuiet?.()).toBe(true);
    } finally {
      setQuietUntil(null);
    }
    view.unmount();
  });

  it('X10: the « do not disturb » engine runs on the primary canvas', () => {
    quietArgs.length = 0;
    const view = render(<DailyAssistantCanvas enabled />);
    expect(quietArgs.at(-1)).toEqual({ enabled: true });
    view.unmount();
  });
});
