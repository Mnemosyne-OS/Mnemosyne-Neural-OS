// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useListenRecorder.test.tsx — the player tells main what was listened to
 * (doc 199), through the REAL bar: its one `<audio>`, its events, its
 * subtitle line.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ExplorerPlayer from './ExplorerPlayer';
import { moveTo, startQueue, type QueueState, type Track } from './musicQueue';

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key}:${JSON.stringify(params)}` : key);
const tr = (n: number): Track => ({ path: `C:\\Music\\${n}.mp3`, name: `${n}.mp3` });
const queue = (): QueueState =>
  startQueue('C:\\Music', [tr(1), tr(2)], tr(1).path, { shuffle: false, repeat: 'off', token: 0 }, Math.random)!;
const RULE = { minTrackS: 30, fraction: 0.5, capS: 240 };
const identity = { title: '1', artist: null, album: null, source: 'filename' as const };

let media: { t: number; paused: boolean; duration: number };
beforeEach(() => {
  media = { t: 0, paused: false, duration: 200 };
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'currentTime', 'get').mockImplementation(() => media.t);
  vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(() => media.paused);
  vi.spyOn(HTMLMediaElement.prototype, 'duration', 'get').mockImplementation(() => media.duration);
  vi.mocked(window.mnemo.music.track).mockResolvedValue({ success: true, data: { identity, count: { count: 4, lastAt: null }, rule: RULE } });
  vi.mocked(window.mnemo.music.listen).mockResolvedValue({
    success: true, data: { counted: true, count: { count: 5, lastAt: '2026-11-03T21:00:00.000Z' }, identity, vaultCreated: false, rule: RULE },
  });
});
afterEach(() => vi.restoreAllMocks());

const mount = (q: QueueState) => {
  const props = {
    queue: q, mediaKey: 'k', fetching: false, cutAt: null, view: 'bar' as const, pauseToken: 0, t,
    onNext: vi.fn(), onPrev: vi.fn(), onShuffle: vi.fn(), onRepeat: vi.fn(), onClose: vi.fn(), onJump: vi.fn(),
  };
  return { ...render(<ExplorerPlayer {...props} />), props, audio: document.body.querySelector('audio')! };
};
/** Plays from `from` to `to` in 0.25 s steps of `timeupdate`. */
const playThrough = (audio: HTMLAudioElement, from: number, to: number) => {
  for (let x = from; x <= to + 1e-9; x += 0.25) { media.t = x; fireEvent.timeUpdate(audio); }
};

describe('useListenRecorder', () => {
  it('shows the count main gives for the track, with the rule in its title', async () => {
    mount(queue());
    const span = await screen.findByTestId('explorer-listens');
    expect(span).toHaveTextContent('explorer.player.listens:{"count":4}');
    expect(span.getAttribute('title')).toBe('explorer.player.listensRule:{"min":30,"cap":4}');
    expect(window.mnemo.music.track).toHaveBeenCalledWith({ path: tr(1).path });
  });

  it('🚨 reports ONCE, at half the track, with the seconds really played', async () => {
    const { audio } = mount(queue());
    await screen.findByTestId('explorer-listens');
    playThrough(audio, 0, 99.75);
    expect(window.mnemo.music.listen).not.toHaveBeenCalled();
    playThrough(audio, 100, 180);
    expect(window.mnemo.music.listen).toHaveBeenCalledTimes(1);
    expect(window.mnemo.music.listen).toHaveBeenCalledWith({ path: tr(1).path, durationS: 200, playedS: 100 });
    await waitFor(() => expect(screen.getByTestId('explorer-listens')).toHaveTextContent('{"count":5}'));
  });

  it('🚨 a seek to the end is not a listen', async () => {
    const { audio } = mount(queue());
    await screen.findByTestId('explorer-listens');
    playThrough(audio, 0, 5);
    fireEvent.seeking(audio);
    playThrough(audio, 190, 200);
    expect(window.mnemo.music.listen).not.toHaveBeenCalled();
  });

  it('🚨 short seeks forward, each under 2 s, are not listening either (the seek event forgets the base)', async () => {
    const { audio } = mount(queue());
    await screen.findByTestId('explorer-listens');
    media.t = 0; fireEvent.timeUpdate(audio);
    for (let k = 0; k < 60; k++) {
      fireEvent.seeking(audio);
      media.t += 1.9;
      fireEvent.timeUpdate(audio);
    }
    expect(window.mnemo.music.listen).not.toHaveBeenCalled();
  });

  it('time ticking while paused is not listening', async () => {
    const { audio } = mount(queue());
    await screen.findByTestId('explorer-listens');
    media.paused = true;
    playThrough(audio, 0, 150);
    expect(window.mnemo.music.listen).not.toHaveBeenCalled();
  });

  it('a new start gets a new clock: the next track reports on its own', async () => {
    const q = queue();
    const { audio, rerender, props } = mount(q);
    await screen.findByTestId('explorer-listens');
    playThrough(audio, 0, 100);
    expect(window.mnemo.music.listen).toHaveBeenCalledTimes(1);
    rerender(<ExplorerPlayer {...props} queue={moveTo(q, 1)} />);
    await waitFor(() => expect(window.mnemo.music.track).toHaveBeenCalledWith({ path: tr(2).path }));
    playThrough(audio, 0, 60);
    expect(window.mnemo.music.listen).toHaveBeenCalledTimes(1);
    playThrough(audio, 60.25, 100);
    expect(window.mnemo.music.listen).toHaveBeenCalledTimes(2);
    expect(vi.mocked(window.mnemo.music.listen).mock.calls[1]![0].path).toBe(tr(2).path);
  });

  it('a refused read shows no count at all (never a 0 standing in)', async () => {
    vi.mocked(window.mnemo.music.track).mockResolvedValue({ success: false, error: 'OUTSIDE_PLACES' });
    mount(queue());
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId('explorer-listens')).toBeNull();
  });
});
