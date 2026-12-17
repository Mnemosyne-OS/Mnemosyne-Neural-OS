// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useExcerptPlayer — play the few seconds a transcript line was taken from.
 *
 * A transcript nobody can check is a transcript you have to believe, and
 * Whisper mishears exactly the parts of a meeting people come back for: names,
 * numbers, anything said over somebody else. One click plays the audio behind
 * a line.
 *
 * The audio never streams: main returns a bounded WAV slice (60 s cap, see
 * recorder/excerpt) and this plays it as a blob. An hour-long track is 115 MB
 * and has no business crossing the bridge to play eight seconds of it.
 *
 * 🚨 Nothing survives the component (rule 10): the element is paused, its
 * source revoked, and the in-flight request's result dropped. A player left
 * running by a closed widget is audio from somebody's meeting playing out of a
 * window that no longer exists.
 *
 * @module widgets/recorder/useExcerptPlayer
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/** Rule 9. Reading a local file slice is fast or it is broken. */
const EXCERPT_TIMEOUT_MS = 15_000;

/** A second of room after the line, so the last word is not clipped mid-vowel. */
const TAIL_MS = 800;

/** The ceiling is cleared when the race is decided: `Promise.race` never
 *  cancels the loser, so a fast answer left a 15 s timer armed per click. */
function withTimeout<T>(p: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label}_TIMEOUT`)), EXCERPT_TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(timer));
}

export interface ExcerptPlayer {
  /** `startMs` of the line being played, or null. Identity, not a boolean:
   *  two lines can share a timecode only if they are the same line. */
  playingAt: number | null;
  /** The line whose audio is being fetched — a click must feel answered. */
  loadingAt: number | null;
  /** Why the last attempt produced no sound. Null once anything plays. */
  error: string | null;
  play: (track: 'me' | 'them' | 'solo', startMs: number, endMs: number) => void;
  stop: () => void;
}

export function useExcerptPlayer(sessionId: string | null): ExcerptPlayer {
  const [playingAt, setPlayingAt] = useState<number | null>(null);
  const [loadingAt, setLoadingAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const alive = useRef(true);
  /** The request whose answer is still wanted. A second click while the first
   *  slice is loading must not be overtaken by it. */
  const wanted = useRef(0);

  const release = useCallback(() => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.onended = null;
      el.onerror = null;
      // Detached before the URL dies: an element still pointing at a revoked
      // blob fires an error event, which would be reported as a failure to
      // play something the person had just stopped on purpose.
      el.src = '';
      audioRef.current = null;
    }
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // 🪤 Re-armed above rather than only cleared here: React runs a cleanup
      // when it hides a subtree and runs the effect again when it shows it,
      // and under StrictMode it does both twice. Cleared once, this ref stays
      // false for a component that is on screen, and every click after that
      // would load audio and silently drop it.
      wanted.current += 1;
      release();
    };
  }, [release]);

  /** A session change invalidates anything queued for the previous one. */
  useEffect(() => {
    wanted.current += 1;
    release();
    setPlayingAt(null);
    setLoadingAt(null);
  }, [sessionId, release]);

  const stop = useCallback(() => {
    wanted.current += 1;
    release();
    setPlayingAt(null);
    setLoadingAt(null);
  }, [release]);

  const play = useCallback((track: 'me' | 'them' | 'solo', startMs: number, endMs: number) => {
    if (!sessionId) return;
    wanted.current += 1;
    const ticket = wanted.current;
    release();
    setPlayingAt(null);
    setError(null);
    setLoadingAt(startMs);
    void (async () => {
      try {
        const res = await withTimeout(
          window.mnemo.recorder.excerpt(sessionId, track, startMs, Math.max(0, endMs - startMs) + TAIL_MS),
          'EXCERPT',
        );
        if (!alive.current || wanted.current !== ticket) return;
        if (!res.success || !res.data) throw new Error(res.error ?? 'EXCERPT_FAILED');
        // 🎭 A header with no samples is a real answer, not a failure: the
        // track is shorter than the transcript says. Saying "nothing to play"
        // is true; playing a zero-length blob would look like a dead button.
        if (res.data.wav.byteLength <= 44) throw new Error('EXCERPT_EMPTY');
        const url = URL.createObjectURL(new Blob([res.data.wav], { type: 'audio/wav' }));
        const el = new Audio(url);
        urlRef.current = url;
        audioRef.current = el;
        el.onended = () => { if (alive.current && wanted.current === ticket) stop(); };
        el.onerror = () => {
          if (!alive.current || wanted.current !== ticket) return;
          setError('EXCERPT_UNPLAYABLE');
          stop();
        };
        setLoadingAt(null);
        setPlayingAt(startMs);
        // 🪤 `play()` does not return a promise on every engine, so `.catch`
        // on it is a TypeError thrown into the branch it was meant to guard.
        try { await el.play(); } catch {
          if (!alive.current || wanted.current !== ticket) return;
          setError('EXCERPT_BLOCKED');
          stop();
        }
      } catch (err) {
        if (!alive.current || wanted.current !== ticket) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoadingAt(null);
        setPlayingAt(null);
      }
    })();
  }, [sessionId, release, stop]);

  return { playingAt, loadingAt, error, play, stop };
}
