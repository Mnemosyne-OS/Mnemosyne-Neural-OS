// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dub/dubModel.ts — what the dubbing window shows, computed without React (doc 215 lot 3).
 *
 * Pure: the phase steps, the error sentence key, the badge of a line, the
 * times. Kept apart from the component so Fast Refresh keeps working (a file
 * that exports a component exports nothing else).
 *
 * @module components/widgets/dub/dubModel
 */
import type { DubJobState, DubLineState, DubPhase } from '../../../../../shared/types/dub/dubJob';

/** The steps in the order a dub runs them; `shorten` shows only when it ran. */
export const STEPS: readonly DubPhase[] = ['audio', 'transcribe', 'translate', 'shorten', 'voice', 'review', 'mix', 'done'];

/** Where each step stands for a dub: done, current, or to come. */
export function stepStates(job: Pick<DubJobState, 'phase' | 'lines' | 'output'>): Array<{ step: DubPhase; state: 'done' | 'current' | 'todo' }> {
  const at = STEPS.indexOf(job.phase === 'failed' || job.phase === 'cancelled' ? 'audio' : job.phase);
  return STEPS.filter((s) => s !== 'shorten' || job.phase === 'shorten' || (job.lines ?? []).some((l) => l.shortened))
    .map((step) => {
      const i = STEPS.indexOf(step);
      if (job.phase === 'done') return { step, state: 'done' as const };
      if (job.phase === 'failed' || job.phase === 'cancelled') return { step, state: 'todo' as const };
      return { step, state: i < at ? ('done' as const) : i === at ? ('current' as const) : ('todo' as const) };
    });
}

/** The locale key and its params for an error code from main (`BUSY:<id>`, `UNSUPPORTED_LANGUAGE:xx`…). */
export function errorKey(code: string | null | undefined): { key: string; params: Record<string, string> } {
  const raw = String(code ?? '');
  const [head = '', ...rest] = raw.split(':');
  const detail = rest.join(':').trim();
  const known = [
    'CONSENT_REQUIRED', 'NO_VOICE_SAMPLE', 'UNKNOWN_CLONE', 'FFMPEG_UNAVAILABLE', 'VIDEO_NOT_FOUND', 'VIDEO_NOT_PICKED',
    'UNSUPPORTED_LANGUAGE', 'UNSUPPORTED_VIDEO', 'BUSY', 'NO_AUDIO_TRACK', 'NO_SPEECH_FOUND', 'TRANSLATION_FAILED',
    'NO_LOCAL_MODEL', 'INTERRUPTED', 'DUB_RUNNING', 'EMPTY_LINE', 'NO_WHISPER_MODEL', 'NO_VIDEO_TRACK', 'DUB_WINDOWS_ONLY',
  ];
  if (known.includes(head)) return { key: `dub.err.${head}`, params: { detail } };
  if (head === 'ENGINE_NOT_INSTALLED') return { key: 'dub.err.ENGINE_NOT_INSTALLED', params: { detail } };
  if (head === 'FFMPEG_FAILED') return { key: 'dub.err.FFMPEG_FAILED', params: { detail } };
  return { key: 'dub.err.other', params: { detail: raw } };
}

/** `m:ss.s` for a time in seconds. */
export function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

/** The badge of a line's clip: none yet, as is, faster (with its tempo), too long. */
export function lineBadge(l: Pick<DubLineState, 'clip' | 'fit' | 'tempo' | 'translation'>): { key: string; params: Record<string, string> } {
  if (!l.translation) return { key: 'dub.line.untranslated', params: {} };
  if (!l.clip || !l.fit) return { key: 'dub.line.unspoken', params: {} };
  if (l.fit === 'fits') return { key: 'dub.line.fits', params: {} };
  if (l.fit === 'faster') return { key: 'dub.line.faster', params: { tempo: (l.tempo ?? 1).toFixed(2) } };
  if (l.fit === 'too-long') return { key: 'dub.line.tooLong', params: {} };
  return { key: 'dub.line.unspoken', params: {} };
}

/** The progress line of a phase: lines for translate/shorten/voice, seconds of audio for transcribe. */
export function progressText(job: Pick<DubJobState, 'phase' | 'progress'>): { key: string; params: Record<string, string> } | null {
  const p = job.progress;
  if (!p) return null;
  if (job.phase === 'transcribe') {
    return p.total != null
      ? { key: 'dub.progress.seconds', params: { done: clock(p.done), total: clock(p.total) } }
      : { key: 'dub.progress.secondsOnly', params: { done: clock(p.done) } };
  }
  return { key: 'dub.progress.lines', params: { done: String(p.done), total: p.total != null ? String(p.total) : '—' } };
}

/** The 16 kHz copy of the source, played from a line's start to its end. */
export function sourceSegment(dir: string, l: Pick<DubLineState, 'start' | 'end'>): { path: string; fragment: string } {
  const sep = dir.includes('\\') ? '\\' : '/';
  return { path: `${dir}${sep}source-16k.wav`, fragment: `#t=${l.start.toFixed(2)},${l.end.toFixed(2)}` };
}
