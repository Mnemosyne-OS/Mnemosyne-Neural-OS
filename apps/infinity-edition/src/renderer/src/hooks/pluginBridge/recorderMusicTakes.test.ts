// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * recorderMusicTakes.test — what a cartridge is told about the Recorder's
 * music takes (doc 249 §6), and what it is never told.
 *
 * The property worth the file: what this door ANSWERS is music takes only (no
 * conversation, no name of a meeting, no path of a speech track), and never a
 * format nobody measured.
 *
 * ⚠️ What it does not prove: that a cartridge cannot reach a conversation. The
 * paths answered sit under the recordings root, and the `dialog:open` doors
 * read anything under the home folder. That fence is main's, and is not
 * exercised here.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MUSIC_TAKES_MAX, recorderMusicTakes, toCartridgeMusicTakes } from './recorderMusicTakes';
import { actionRegistry } from '../pluginBridgeHandlers';

const take = (over: Partial<RecordingSession> = {}): RecordingSession => ({
  id: 'beat01', kind: 'music', sampleRate: 48_000, channels: 2,
  startedAt: '2026-11-19T10:00:00.000Z', endedAt: '2026-11-19T10:00:30.000Z', systemAudio: true,
  tracks: { mix: { file: 'mix.wav', bytes: 5_760_044, durationMs: 30_000 } },
  dir: 'C:\\Users\\someone\\.mnemosyne\\recordings\\2026-11-19_1000-beat01',
  ...over,
});
const talk = (over: Partial<RecordingSession> = {}): RecordingSession => ({
  id: 'talk01', kind: 'conversation',
  startedAt: '2026-11-19T11:00:00.000Z', endedAt: '2026-11-19T11:30:00.000Z', systemAudio: true,
  tracks: { me: { file: 'me.wav', bytes: 1, durationMs: 1_800_000 }, them: { file: 'them.wav', bytes: 1, durationMs: 1_800_000 } },
  dir: 'C:\\Users\\someone\\.mnemosyne\\recordings\\2026-11-19_1100-talk01', label: 'Board meeting',
  ...over,
});

describe('toCartridgeMusicTakes', () => {
  it('gives exactly the six fields of a take', () => {
    expect(toCartridgeMusicTakes([take()], null)).toEqual([{
      path: 'C:\\Users\\someone\\.mnemosyne\\recordings\\2026-11-19_1000-beat01\\mix.wav',
      name: 'mix.wav',
      seconds: 30,
      sampleRate: 48_000,
      channels: 2,
      startedAt: '2026-11-19T10:00:00.000Z',
    }]);
  });

  it('joins the path with the separator the folder already uses', () => {
    const [posix] = toCartridgeMusicTakes([take({ dir: '/home/someone/.mnemosyne/recordings/2026-11-19_1000-beat01' })], null);
    expect(posix?.path).toBe('/home/someone/.mnemosyne/recordings/2026-11-19_1000-beat01/mix.wav');
  });

  it('names a take by the name the person gave it', () => {
    expect(toCartridgeMusicTakes([take({ label: '  Bass loop ' })], null)[0]?.name).toBe('Bass loop');
  });

  it('says the length in seconds, to the hundredth', () => {
    const [t] = toCartridgeMusicTakes([take({ tracks: { mix: { file: 'mix.wav', bytes: 1, durationMs: 12_345 } } })], null);
    expect(t?.seconds).toBe(12.35);
  });

  it('🚨 never lists a conversation, whatever it looks like', () => {
    const sessions = [
      talk(),
      // No kind at all: a session listed by an older main is a conversation.
      talk({ id: 'old001', kind: undefined }),
      // An imported file.
      talk({ id: 'imp001', tracks: { solo: { file: 'audio.wav', bytes: 1, durationMs: 1000 } }, imported: { name: 'memo.mp3' } }),
    ];
    expect(toCartridgeMusicTakes(sessions, null)).toEqual([]);
    // And beside a take, only the take comes out: no path, no name of a meeting.
    const out = toCartridgeMusicTakes([...sessions, take()], null);
    expect(out).toHaveLength(1);
    expect(JSON.stringify(out)).not.toMatch(/me\.wav|them\.wav|audio\.wav|Board meeting|talk01/);
  });

  it('leaves out the take being recorded: its file is open and its header says zero', () => {
    expect(toCartridgeMusicTakes([take({ id: 'live01' }), take()], 'live01').map(t => t.startedAt)).toHaveLength(1);
    expect(toCartridgeMusicTakes([take({ id: 'live01' })], 'live01')).toEqual([]);
  });

  it('leaves out a take it cannot describe truthfully', () => {
    const bad: RecordingSession[] = [
      take({ id: 'a', broken: true }),
      take({ id: 'b', tracks: {} }),
      take({ id: 'c', tracks: { mix: { file: 'mix.wav', bytes: 1, durationMs: 0 } } }),
      // 🎭 No measured format: a guessed rate would play the take at the wrong speed.
      take({ id: 'd', sampleRate: undefined }),
      take({ id: 'e', channels: undefined }),
      take({ id: 'f', channels: 6 }),
      take({ id: 'g', sampleRate: 48_000.5 }),
      take({ id: 'h', dir: '' }),
    ];
    expect(toCartridgeMusicTakes(bad, null)).toEqual([]);
  });

  it('never builds a path from a file entry that is itself a path', () => {
    // The take's file sits next to its manifest. An entry that climbs out of
    // the folder is not followed.
    for (const file of ['..\\..\\.ssh\\id_rsa.wav', '../../secrets.wav', 'C:\\Windows\\media\\tada.wav', 'sub/mix.wav']) {
      expect(toCartridgeMusicTakes([take({ tracks: { mix: { file, bytes: 1, durationMs: 1000 } } })], null)).toEqual([]);
    }
  });

  it('hands over the one file a take has, and no other name a manifest could be made to say', () => {
    // None of these holds a separator: each was joined and answered before.
    for (const file of ['..', '.', 'me.wav', 'them.wav', 'session.json', 'transcript.json', 'mix.wav:ads', 'C:evil.wav', 'MIX.WAV ']) {
      expect(toCartridgeMusicTakes([take({ tracks: { mix: { file, bytes: 1, durationMs: 1000 } } })], null), file).toEqual([]);
    }
    expect(toCartridgeMusicTakes([take({ tracks: { mix: { file: 'mix.wav', bytes: 1, durationMs: 1000 } } })], null)).toHaveLength(1);
  });

  it('answers the newest first, whatever order the list came in', () => {
    const out = toCartridgeMusicTakes([
      take({ id: 'a', startedAt: '2026-11-17T10:00:00.000Z' }),
      take({ id: 'c', startedAt: '2026-11-19T10:00:00.000Z' }),
      take({ id: 'b', startedAt: '2026-11-18T10:00:00.000Z' }),
      take({ id: 'x', startedAt: 'not a date' }),
    ], null);
    expect(out.map(t => t.startedAt)).toEqual([
      '2026-11-19T10:00:00.000Z', '2026-11-18T10:00:00.000Z', '2026-11-17T10:00:00.000Z', 'not a date',
    ]);
  });

  it(`answers ${MUSIC_TAKES_MAX} at most, the newest ones`, () => {
    expect(MUSIC_TAKES_MAX).toBe(50);
    const many = Array.from({ length: 60 }, (_, i) =>
      take({ id: `t${i}`, startedAt: new Date(Date.UTC(2026, 0, 1 + i)).toISOString() }));
    const out = toCartridgeMusicTakes(many, null);
    expect(out).toHaveLength(50);
    expect(out[0]?.startedAt).toBe(new Date(Date.UTC(2026, 0, 60)).toISOString());
    expect(out[49]?.startedAt).toBe(new Date(Date.UTC(2026, 0, 11)).toISOString());
  });

  it('survives rows a main could not fill', () => {
    const odd = [
      { id: 'x', kind: 'music', startedAt: '', endedAt: null, systemAudio: false, dir: 'C:/r' } as unknown as RecordingSession,
      take(),
    ];
    expect(toCartridgeMusicTakes(odd, null)).toHaveLength(1);
  });
});

describe('the `recorder.musicTakes` action', () => {
  const list = () => vi.mocked(window.mnemo.recorder.list);
  beforeEach(() => { vi.clearAllMocks(); });

  it('is registered behind `dialog:open`, the permission dialog.mediaUrl already asks', () => {
    expect(actionRegistry['recorder.musicTakes']?.permission).toBe('dialog:open');
    expect(actionRegistry['dialog.mediaUrl']?.permission).toBe('dialog:open');
  });

  it('answers the takes of the list, and leaves the one in flight out', async () => {
    list().mockResolvedValue({
      success: true,
      data: {
        sessions: [take(), take({ id: 'live01' }), talk()],
        active: { id: 'live01', dir: 'C:/r', startedAt: '2026-11-19T12:00:00.000Z', systemAudio: true, kind: 'music' },
      },
    } as never);
    const out = await actionRegistry['recorder.musicTakes']!.handler({ pluginId: 'music-loop', payload: undefined }) as { takes: unknown[] };
    expect(out.takes).toHaveLength(1);
    expect(out.takes[0]).toMatchObject({ name: 'mix.wav', seconds: 30, sampleRate: 48_000, channels: 2 });
  });

  it('answers an empty list when there is no take, never an error', async () => {
    list().mockResolvedValue({ success: true, data: { sessions: [talk()], active: null } } as never);
    expect(await recorderMusicTakes()).toEqual({ takes: [] });
  });

  it('throws main\'s own code when the list could not be read', async () => {
    list().mockResolvedValue({ success: false, error: 'EACCES' } as never);
    await expect(recorderMusicTakes()).rejects.toThrow('EACCES');
    list().mockResolvedValue({ success: false } as never);
    await expect(recorderMusicTakes()).rejects.toThrow('LIST_FAILED');
  });

  it('throws TIMEOUT when the recorder never answers (rule 9)', async () => {
    vi.useFakeTimers();
    try {
      list().mockReturnValue(new Promise(() => undefined) as never);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const pending = recorderMusicTakes();
      const settled = expect(pending).rejects.toThrow('TIMEOUT');
      await vi.advanceTimersByTimeAsync(15_100);
      await settled;
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });
});
