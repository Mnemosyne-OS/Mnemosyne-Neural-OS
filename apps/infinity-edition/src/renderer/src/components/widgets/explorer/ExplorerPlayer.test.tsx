// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerPlayer.test.tsx — the music bar and the hook that feeds it (doc 174 §14).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import ExplorerPlayer from './ExplorerPlayer';
import { startQueue, moveTo, type QueueState, type Track } from './musicQueue';
import { mediaUrl } from './explorerView';
import { useFolderPlayer } from './useFolderPlayer';

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key}:${JSON.stringify(params)}` : key);
const tr = (n: number): Track => ({ path: `C:\\Music\\${n}.mp3`, name: `${n}.mp3` });
const queue = (n = 3, start = 0): QueueState =>
  startQueue('C:\\Music', Array.from({ length: n }, (_, i) => tr(i + 1)), tr(start + 1).path, { shuffle: false, repeat: 'off', token: 0 }, Math.random)!;

let play: ReturnType<typeof vi.fn>;
beforeEach(() => {
  play = vi.fn(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play as unknown as () => Promise<void>);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const bar = (q: QueueState | null, over: Partial<Parameters<typeof ExplorerPlayer>[0]> = {}) => {
  const handlers = { onNext: vi.fn(), onPrev: vi.fn(), onShuffle: vi.fn(), onRepeat: vi.fn(), onClose: vi.fn(), onJump: vi.fn() };
  const props = { queue: q, mediaKey: 'k', fetching: false, cutAt: null, view: 'bar' as const, pauseToken: 0, t, ...handlers, ...over };
  return { ...render(<ExplorerPlayer {...props} />), handlers, props };
};

describe('ExplorerPlayer', () => {
  it('loads and plays the track of each new token, and only then', () => {
    const q = queue();
    const { rerender, props } = bar(q);
    const audio = document.body.querySelector('audio')!;
    expect(audio.getAttribute('src')).toBe(mediaUrl(tr(1).path, 'k'));
    expect(play).toHaveBeenCalledTimes(1);
    rerender(<ExplorerPlayer {...props} queue={{ ...q, shuffle: true }} />);
    expect(play).toHaveBeenCalledTimes(1);
    rerender(<ExplorerPlayer {...props} queue={moveTo(q, 1)} />);
    expect(audio.getAttribute('src')).toBe(mediaUrl(tr(2).path, 'k'));
    expect(play).toHaveBeenCalledTimes(2);
  });

  it('the end of a track asks for the next one as « ended »', () => {
    const { handlers } = bar(queue());
    fireEvent.ended(document.body.querySelector('audio')!);
    expect(handlers.onNext).toHaveBeenCalledWith('ended');
  });

  it('a track that cannot be read is said and skipped', () => {
    const { handlers } = bar(queue());
    fireEvent.error(document.body.querySelector('audio')!);
    expect(screen.getByRole('status')).toHaveTextContent('explorer.player.skipped');
    expect(handlers.onNext).toHaveBeenCalledWith('user');
  });

  it('stops skipping once every track of the queue failed in a row', () => {
    const { handlers } = bar(queue(2));
    const audio = document.body.querySelector('audio')!;
    fireEvent.error(audio);
    fireEvent.error(audio);
    expect(handlers.onNext).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent('explorer.player.allFailed');
  });

  it('the last track failing with repeat off announces no next sound', () => {
    const { handlers } = bar(queue(3, 2));
    fireEvent.error(document.body.querySelector('audio')!);
    expect(screen.getByRole('status')).toHaveTextContent('explorer.player.failed');
    expect(handlers.onNext).not.toHaveBeenCalled();
  });

  it('the clicked sound failing before the folder is listed skips once the list is there', () => {
    const single = startQueue('C:\\Music', [tr(2)], tr(2).path, { shuffle: false, repeat: 'off', token: 0 }, Math.random)!;
    const { handlers, rerender, props } = bar(single, { fetching: true });
    fireEvent.error(document.body.querySelector('audio')!);
    expect(screen.getByRole('status')).not.toHaveTextContent('explorer.player.allFailed');
    expect(handlers.onNext).not.toHaveBeenCalled();
    const full = startQueue('C:\\Music', [tr(1), tr(2), tr(3)], tr(2).path, { shuffle: false, repeat: 'off', token: 0 }, Math.random)!;
    rerender(<ExplorerPlayer {...props} queue={{ ...full, token: single.token }} fetching={false} />);
    expect(handlers.onNext).toHaveBeenCalledWith('user');
  });

  it('« previous » restarts a track that has played, else goes back', () => {
    const { handlers } = bar(queue(3, 1));
    const audio = document.body.querySelector('audio')!;
    Object.defineProperty(audio, 'currentTime', { configurable: true, writable: true, value: 10 });
    fireEvent.click(screen.getByRole('button', { name: 'explorer.player.prev' }));
    expect(audio.currentTime).toBe(0);
    expect(handlers.onPrev).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.player.prev' }));
    expect(handlers.onPrev).toHaveBeenCalledTimes(1);
  });

  it('hidden (a film plays from afar), the bar is gone and the element stays', () => {
    bar(queue(), { view: 'hidden' });
    expect(screen.queryByRole('region')).toBeNull();
    expect(document.body.querySelector('audio')).not.toBeNull();
  });

  it('from afar the deck draws the whole folder, the playing row marked', () => {
    bar(queue(3, 1), { view: 'far' });
    expect(document.body.querySelector('[data-far-deck]')).not.toBeNull();
    const rows = screen.getByRole('list', { name: 'explorer.far.playlist' }).querySelectorAll('li');
    expect(rows).toHaveLength(3);
    expect(rows[1]!.querySelector('[aria-current="true"]')).not.toBeNull();
    expect(rows[0]!.querySelector('[aria-current]')).toBeNull();
  });

  it('a row of the deck plays that track; the playing row pauses instead', () => {
    const { handlers } = bar(queue(3, 0), { view: 'far' });
    const rows = screen.getByRole('list', { name: 'explorer.far.playlist' }).querySelectorAll('li button');
    fireEvent.click(rows[2]!);
    expect(handlers.onJump).toHaveBeenCalledWith(tr(3));
    fireEvent.click(rows[0]!);
    expect(handlers.onJump).toHaveBeenCalledTimes(1);
  });

  it('with shuffle on, the deck keeps the folder order and marks the track that plays', () => {
    const q = { ...queue(3, 0), order: [2, 0, 1], pos: 0, shuffle: true };
    bar(q, { view: 'far' });
    const rows = screen.getByRole('list', { name: 'explorer.far.playlist' }).querySelectorAll('li');
    expect(rows[0]).toHaveTextContent('1.mp3');
    expect(rows[2]!.querySelector('[aria-current="true"]')).not.toBeNull();
  });

  it('the same element plays from near to far: no new load when the view changes', () => {
    const { rerender, props } = bar(queue());
    const audio = document.body.querySelector('audio')!;
    rerender(<ExplorerPlayer {...props} view="far" />);
    expect(document.body.querySelector('audio')).toBe(audio);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('a new pause token pauses the music; the first one does nothing', () => {
    const pause = vi.mocked(HTMLMediaElement.prototype.pause);
    const { rerender, props } = bar(queue());
    pause.mockClear();
    rerender(<ExplorerPlayer {...props} queue={props.queue} />);
    expect(pause).not.toHaveBeenCalled();
    rerender(<ExplorerPlayer {...props} pauseToken={1} />);
    expect(pause).toHaveBeenCalledTimes(1);
  });

  it('says where it is in the queue and that the folder was cut', () => {
    bar(queue(3, 2), { cutAt: 5000 });
    expect(screen.getByText(/explorer\.player\.position/)).toHaveTextContent('{"at":3,"count":3}');
    expect(screen.getByText(/explorer\.player\.cut/)).toBeInTheDocument();
  });
});

describe('useFolderPlayer', () => {
  const page = (names: number[], total = names.length) => ({
    success: true, data: { files: names.map(n => ({ ...tr(n), kind: 'audio' })), total },
  });

  it('plays the clicked sound at once, then takes the whole folder without a restart', async () => {
    const list = vi.mocked(window.mnemo.explorer.list);
    list.mockResolvedValueOnce(page([1, 2, 3]) as never);
    const { result } = renderHook(() => useFolderPlayer(vi.fn()));
    act(() => result.current.play('C:\\Music', 'name', tr(2)));
    expect(result.current.queue?.tracks).toHaveLength(1);
    const token = result.current.queue?.token;
    await waitFor(() => expect(result.current.queue?.tracks).toHaveLength(3));
    expect(result.current.queue?.token).toBe(token);
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ path: 'C:\\Music', kind: 'audio', sort: 'name' }));
  });

  it('another sound of the same folder moves inside the queue, no new listing', async () => {
    const list = vi.mocked(window.mnemo.explorer.list);
    list.mockResolvedValueOnce(page([1, 2, 3]) as never);
    const { result } = renderHook(() => useFolderPlayer(vi.fn()));
    act(() => result.current.play('C:\\Music', 'name', tr(1)));
    await waitFor(() => expect(result.current.queue?.tracks).toHaveLength(3));
    const calls = list.mock.calls.length;
    act(() => result.current.play('C:\\Music', 'name', tr(3)));
    expect(list.mock.calls.length).toBe(calls);
    expect(result.current.queue?.tracks[result.current.queue.order[result.current.queue.pos]!]?.name).toBe('3.mp3');
  });

  it('a listing that arrives after « close » plays nothing', async () => {
    let resolve: (v: unknown) => void = () => undefined;
    vi.mocked(window.mnemo.explorer.list).mockImplementationOnce(() => new Promise(r => { resolve = r; }) as never);
    const { result } = renderHook(() => useFolderPlayer(vi.fn()));
    act(() => result.current.play('C:\\Music', 'name', null));
    act(() => result.current.close());
    await act(async () => { resolve(page([1, 2])); });
    expect(result.current.queue).toBeNull();
  });

  it('a refused listing is reported', async () => {
    vi.mocked(window.mnemo.explorer.list).mockResolvedValueOnce({ success: false, error: 'OUTSIDE_PLACES' } as never);
    const onError = vi.fn();
    const { result } = renderHook(() => useFolderPlayer(onError));
    act(() => result.current.play('C:\\Music', 'name', null));
    await waitFor(() => expect(onError).toHaveBeenCalledWith('OUTSIDE_PLACES'));
  });
});
