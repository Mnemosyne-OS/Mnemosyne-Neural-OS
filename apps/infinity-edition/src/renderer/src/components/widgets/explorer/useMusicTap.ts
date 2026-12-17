// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useMusicTap — the explorer's music, heard by the face on the backdrop
 * (doc 180 §39).
 *
 * Two things, kept apart:
 *  - the music PLAYS (lib/musicListening): declared on every `playing`, with
 *    the window that plays it. That needs nothing from the sound;
 *  - its sound is TAPPED: a Web Audio analyser after the element, so the face
 *    follows the rhythm. That needs the file served with CORS (mnemo-media,
 *    `MEDIA_CORS`), or the analyser hears zeros.
 *
 * 🚨 The tap must never cost the music. `crossOrigin` on an element whose
 * server does not answer CORS stops the file from loading at all. So the
 * first track of a session plays as before while one ranged `fetch` in CORS
 * mode asks main whether it answers; only on a yes are the next tracks loaded
 * with `crossOrigin` (set BEFORE `src`, after it does nothing for that load),
 * and the element is wired into the context once, on its first CORS load.
 * A no is kept for the session: the face listens without the rhythm.
 *
 * Once wired, the sound goes through the shared AudioContext (ttsAudio): it
 * is resumed on every play, a suspended context would be a silent player.
 * Never through `ttsOutput()`: her mouth reads that one, and would sing.
 *
 * @module components/widgets/explorer/useMusicTap
 */
import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { audioCtx, pinAudioCtx } from '../chat/ttsAudio';
import { clearMusicSource, setMusicSource, type MusicSource } from '../../../lib/musicListening';

const PROBE_TIMEOUT_MS = 15_000;
/** 1024 bins over 22 kHz: ~21 Hz each, enough to keep the kick apart from the bass line. */
export const MUSIC_FFT = 2048;

/** Whether main serves this session's media with CORS: unknown, asked, or the answer. */
let verdict: boolean | null = null;
let asking: Promise<boolean> | null = null;

/** One ranged read in CORS mode: a readable 2xx answer means the tap can hear. */
export async function probeCors(url: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetcher(url, { mode: 'cors', headers: { Range: 'bytes=0-0' }, signal: ctl.signal });
    void res.body?.cancel().catch((err: unknown) => console.warn('[Explorer] probe body not cancelled:', err));
    return res.ok && res.headers.get('Access-Control-Allow-Origin') !== null;
  } catch (err) {
    console.warn('[Explorer] media CORS probe refused, the face listens without the rhythm:', err);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Tests only: the session has not asked yet. */
export function __resetMusicTapForTests(): void {
  verdict = null;
  asking = null;
}

export interface MusicTap {
  /** Call right before giving the element a new `src`: sets `crossOrigin` once main said yes. */
  beforeLoad: (url: string) => void;
}

export function useMusicTap(ref: RefObject<HTMLAudioElement | null>, widgetId: string | null): MusicTap {
  const wired = useRef<{ node: MediaElementAudioSourceNode; analyser: AnalyserNode } | null>(null);
  const declared = useRef<MusicSource | null>(null);
  const idRef = useRef(widgetId);
  idRef.current = widgetId;

  const beforeLoad = useCallback((url: string) => {
    const el = ref.current;
    if (!el) return;
    if (verdict === true) { el.crossOrigin = 'anonymous'; return; }
    if (verdict === null && !asking) {
      asking = probeCors(url).then(ok => { verdict = ok; return ok; });
    }
  }, [ref]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onPlaying = () => {
      // Wired once, and only on a load main answered with CORS (else it would hear zeros).
      if (!wired.current && el.crossOrigin === 'anonymous') {
        try {
          const ctx = audioCtx();
          const node = ctx.createMediaElementSource(el);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = MUSIC_FFT;
          analyser.smoothingTimeConstant = 0.2;
          node.connect(analyser);
          analyser.connect(ctx.destination);
          wired.current = { node, analyser };
          pinAudioCtx(); // the element lives in this context now: it must never be closed
        } catch (err) {
          console.warn('[Explorer] music not tapped, the face listens without the rhythm:', err);
        }
      }
      // A wired element plays through the context: it must run.
      if (wired.current) audioCtx();
      const next: MusicSource = { playing: () => !el.paused && !el.ended, widgetId: idRef.current, analyser: wired.current?.analyser ?? null };
      declared.current = next;
      setMusicSource(next);
    };
    el.addEventListener('playing', onPlaying);
    return () => {
      el.removeEventListener('playing', onPlaying);
      if (declared.current) clearMusicSource(declared.current);
      declared.current = null;
      const w = wired.current;
      wired.current = null;
      if (w) {
        try { w.node.disconnect(); w.analyser.disconnect(); } catch (err) { console.warn('[Explorer] music tap not released:', err); }
      }
    };
  }, [ref]);

  return { beforeLoad };
}
