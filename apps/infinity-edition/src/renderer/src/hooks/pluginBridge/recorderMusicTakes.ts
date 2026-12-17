// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * recorderMusicTakes — a cartridge lists the music takes of the Recorder
 * (doc 249 §6).
 *
 * Why a cartridge needs it: a cartridge is refused the system audio by
 * decision (doc 112 §4), so the sound a person plays is captured by the host,
 * in the Recorder's music mode. A loop studio then has to find the take. This
 * action is that hand-over: the takes, newest first, each with the path of its
 * one WAV file.
 *
 * ## What it gives, and what it does not
 *
 * - 🚨 Music takes ONLY in what it ANSWERS. No conversation, no name of a
 *   meeting and no path of a speech track is ever in the list.
 * - Read-only. Nothing is renamed, moved or deleted through it.
 * - The `path` opens nothing by itself. A cartridge turns it into something it
 *   can play with `dialog.mediaUrl`, which runs its own fence (home folder,
 *   credential files, films and sounds only) on every call. This module adds
 *   no way around that fence and widens nothing.
 * - Gated by `dialog:open`, the permission `dialog.mediaUrl` already asks: a
 *   cartridge that can list the takes is one that could already read them.
 *
 * ⚠️ What this does NOT promise. Each path sits two folders under the
 * recordings root, next to the folders of the recorded conversations. The
 * `dialog:open` doors (`dialog.readDir`, `dialog.readFile`, `dialog.mediaUrl`)
 * accept any path under the home folder, so a cartridge holding that
 * permission can list the root and read a sibling's `transcript.json` or
 * `me.wav`. That reach belongs to `dialog:open` and was there before this
 * action (the root is `~/.mnemosyne/recordings`, a fixed place under a home a
 * cartridge learns from the first file somebody picks). This action hands the
 * location over without a pick; it does not create the reach. Narrowing it is
 * a decision about the fence of `dialog:open`, not about this list.
 *
 * No new IPC channel: the list is the one `recorder.list()` already answers,
 * mapped by a pure function. ⚠️ That call is the Recorder's own, with its
 * costs: it repairs the header of a recording a crash left open (a write) and
 * probes the transcription engine, on every call.
 *
 * @module hooks/pluginBridge/recorderMusicTakes
 */
import { withIpcTimeout } from '../../lib/ipcTimeout';

/** The most takes one call answers. A cartridge shows a list, not an archive. */
export const MUSIC_TAKES_MAX = 50;

const LABEL = 'recorder.musicTakes';

/** The file main writes a music take into (`main/recorder/recorderSession.ts`). */
export const MUSIC_TAKE_FILE = 'mix.wav';

/** One music take, as a cartridge sees it. */
export interface CartridgeMusicTake {
  /** Absolute path of the take's WAV file: what `dialog.mediaUrl` takes. */
  path: string;
  /** The name the person gave it, else its file name (`mix.wav`). */
  name: string;
  /** Its length in seconds, from the file's measured duration. */
  seconds: number;
  /** Frames per second, measured on the stream it was captured from. */
  sampleRate: number;
  /** 1 or 2. */
  channels: number;
  /** ISO 8601, from the machine's clock when the take started. */
  startedAt: string;
}

/** Epoch ms of a start date; an unreadable one sorts after every readable one. */
function startedMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Number.NEGATIVE_INFINITY;
}

/** A session directory and a file name, joined with the separator the directory already uses. */
function joinPath(dir: string, file: string): string {
  const sep = dir.includes('\\') ? '\\' : '/';
  return dir.endsWith(sep) ? `${dir}${file}` : `${dir}${sep}${file}`;
}

/**
 * The music takes among `sessions`, as a cartridge may see them. Pure.
 *
 * Left out, each for its own reason:
 *  - anything that is not a music take;
 *  - a take whose manifest could not be read (`broken`);
 *  - the take being recorded right now (`activeId`): its file is open and its
 *    header still says zero bytes;
 *  - 🎭 a take with no file, no measured length or no measured format. A
 *    cartridge handed a guessed rate would play the take at the wrong speed.
 *
 * @returns newest first, at most `MUSIC_TAKES_MAX`.
 */
export function toCartridgeMusicTakes(
  sessions: readonly RecordingSession[],
  activeId: string | null,
): CartridgeMusicTake[] {
  const out: CartridgeMusicTake[] = [];
  for (const s of sessions) {
    if (s.kind !== 'music' || s.broken || s.id === activeId) continue;
    const mix = s.tracks?.mix;
    if (!mix || typeof mix.file !== 'string' || !mix.file) continue;
    // 🚨 The ONE name a take's file has. Refusing separators was not enough: a
    // manifest edited by hand could say `..` (the recordings root), `me.wav`
    // or `transcript.json`, and each was joined and handed over (cold review of
    // 2026-11-19). Main writes a take as `mix.wav` and nothing else.
    if (mix.file !== MUSIC_TAKE_FILE) continue;
    if (typeof mix.durationMs !== 'number' || !Number.isFinite(mix.durationMs) || mix.durationMs <= 0) continue;
    const { sampleRate, channels } = s;
    if (typeof sampleRate !== 'number' || !Number.isInteger(sampleRate) || sampleRate <= 0) continue;
    if (channels !== 1 && channels !== 2) continue;
    if (typeof s.dir !== 'string' || !s.dir) continue;
    out.push({
      path: joinPath(s.dir, mix.file),
      name: s.label?.trim() || mix.file,
      seconds: Math.round(mix.durationMs / 10) / 100,
      sampleRate,
      channels,
      startedAt: s.startedAt,
    });
  }
  return out
    .sort((a, b) => (startedMs(b.startedAt) - startedMs(a.startedAt)) || 0)
    .slice(0, MUSIC_TAKES_MAX);
}

/**
 * The bridge action. Throws a CODE on refusal, like every other bridge action:
 * 'TIMEOUT' when the Recorder did not answer, else main's own code.
 */
export async function recorderMusicTakes(): Promise<{ takes: CartridgeMusicTake[] }> {
  // Rule 9: a list that never answers must not hold the cartridge's promise.
  const res = await withIpcTimeout(window.mnemo.recorder.list(), LABEL).catch((err: unknown) => {
    if (err instanceof Error && err.message === `${LABEL} timed out`) {
      console.warn('[recorderMusicTakes] the recorder did not answer in time');
      throw new Error('TIMEOUT');
    }
    throw err;
  });
  if (!res?.success || !res.data) throw new Error(res?.error || 'LIST_FAILED');
  return { takes: toCartridgeMusicTakes(res.data.sessions, res.data.active?.id ?? null) };
}
