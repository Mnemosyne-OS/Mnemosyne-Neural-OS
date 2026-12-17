// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useMusicTap.test.tsx — the explorer's music, heard by the face (doc 180 §39):
 * the tap never costs the music (no `crossOrigin` before main said yes), the
 * music is declared as playing with its window, and let go on unmount.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useRef } from 'react';
import { act, render } from '@testing-library/react';

const graph = vi.hoisted(() => ({
  source: vi.fn(),
  ctx: null as unknown as { createMediaElementSource: ReturnType<typeof vi.fn>; createAnalyser: () => unknown; destination: object },
}));
vi.mock('../chat/ttsAudio', () => ({ audioCtx: () => graph.ctx, pinAudioCtx: () => undefined }));

import { probeCors, useMusicTap, __resetMusicTapForTests, type MusicTap } from './useMusicTap';
import { musicPlaying, __resetMusicForTests } from '../../../lib/musicListening';

const analyser = { fftSize: 0, smoothingTimeConstant: 0, connect: vi.fn(), disconnect: vi.fn() };
beforeEach(() => {
  __resetMusicTapForTests();
  __resetMusicForTests();
  analyser.connect.mockClear(); analyser.disconnect.mockClear();
  graph.ctx = {
    createMediaElementSource: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
    createAnalyser: () => analyser,
    destination: {},
  };
});

let tap: MusicTap | null = null;
function Player({ id }: { id: string }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  tap = useMusicTap(ref, id);
  return <audio ref={ref} data-testid="a" />;
}
const audioEl = () => document.querySelector('audio') as HTMLAudioElement;
const playing = (el: HTMLAudioElement) => {
  Object.defineProperty(el, 'paused', { configurable: true, get: () => false });
  el.dispatchEvent(new Event('playing'));
};

describe('probeCors', () => {
  it('yes only for a readable answer that carries the CORS header', async () => {
    const ok = vi.fn(async () => new Response('x', { status: 206, headers: { 'Access-Control-Allow-Origin': '*' } }));
    expect(await probeCors('mnemo-media://f/x', ok as unknown as typeof fetch)).toBe(true);
    expect(ok).toHaveBeenCalledWith('mnemo-media://f/x', expect.objectContaining({ mode: 'cors', headers: { Range: 'bytes=0-0' } }));
    const bare = vi.fn(async () => new Response('x', { status: 206 }));
    expect(await probeCors('u', bare as unknown as typeof fetch)).toBe(false);
    const refused = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    expect(await probeCors('u', refused as unknown as typeof fetch)).toBe(false);
  });
});

describe('useMusicTap', () => {
  it('the first track loads as before; crossOrigin only once main answered with CORS', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('x', { status: 206, headers: { 'Access-Control-Allow-Origin': '*' } }));
    render(<Player id="explorer-1" />);
    act(() => tap!.beforeLoad('mnemo-media://f/one'));
    expect(audioEl().crossOrigin).toBeNull();
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    act(() => tap!.beforeLoad('mnemo-media://f/two'));
    expect(audioEl().crossOrigin).toBe('anonymous');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('main says no: never crossOrigin, the face listens without the rhythm', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('x', { status: 206 }));
    render(<Player id="explorer-1" />);
    act(() => tap!.beforeLoad('mnemo-media://f/one'));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    act(() => tap!.beforeLoad('mnemo-media://f/two'));
    expect(audioEl().crossOrigin).toBeNull();
    act(() => playing(audioEl()));
    expect(graph.ctx.createMediaElementSource).not.toHaveBeenCalled();
    expect(musicPlaying()).toMatchObject({ widgetId: 'explorer-1', analyser: null });
  });

  it('a CORS load is wired once, its analyser declared; unmount lets the music go', () => {
    const { unmount } = render(<Player id="explorer-1" />);
    audioEl().crossOrigin = 'anonymous';
    act(() => playing(audioEl()));
    act(() => playing(audioEl()));
    expect(graph.ctx.createMediaElementSource).toHaveBeenCalledTimes(1);
    expect(musicPlaying()?.analyser).toBe(analyser);
    unmount();
    expect(musicPlaying()).toBeNull();
  });

  it('paused, the music is not playing', () => {
    render(<Player id="explorer-1" />);
    act(() => playing(audioEl()));
    Object.defineProperty(audioEl(), 'paused', { configurable: true, get: () => true });
    expect(musicPlaying()).toBeNull();
  });
});
