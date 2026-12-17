// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceTurnStatus — what the orb's voice turn is doing NOW, for the title bar.
 *
 * The title bar's red pill only knew which DOOR held the microphone. On a cold
 * first turn it read « À l'écoute · barge-in » for the whole XTTS load (≈ 45 s
 * measured on 15/10): the barge-in monitor had opened the mic before a single
 * sample played, and nothing said the orb was in fact waiting on a model
 * (field, Tony, 2026-10-15).
 *
 * 🚨 « À l'écoute » comes from ONE fact: the conversation listener reports the
 * mic live while the orb is in its listening phase — on the streaming path that
 * is AFTER Whisper's `streamStart` returned, so the words are only ever said
 * when there is something to receive them. A door label never says it.
 *
 * 🎭 A wait names what it waits on and since when, as a clock that keeps moving,
 * never as a bar: nobody measured how long a cold model takes on this machine
 * today. A load that FAILED is said, and stays said until audio proves the turn
 * went on without it.
 *
 * ⚠️ Per renderer, like the microphone registry it sits next to: the pinned
 * orb (doc 156) is another window and does not reach this window's title bar.
 *
 * @module lib/voiceTurnStatus
 */
import { formatClock } from './formatClock';
import { stageKey } from '../components/shell/voice/turnStages';

/** The microphone door the orb listens through (micDevice label). */
export const ORB_LISTEN_MIC = 'assistant';
/** The microphone door of the « talk over me » monitor (micDevice label). */
export const ORB_BARGE_IN_MIC = 'barge-in';

/** Does this microphone belong to the orb, whose pill then speaks for it? */
export function isOrbMic(label: string): boolean {
  return label === ORB_LISTEN_MIC || label === ORB_BARGE_IN_MIC;
}

/** The engines a voice turn waits on to START (each has its own cold load). */
export type WarmEngine = 'stt' | 'tts';

/** What the turn is doing, one thing at a time. */
export type VoiceStep =
  /** Waiting for a model to start before the mic can open. */
  | { kind: 'waking'; engine: WarmEngine; id: string; name: string }
  /** The mic is live AND the transcription engine receives it. */
  | { kind: 'listening' }
  /** The sentence ended: the mic is closed, the final text is being made. */
  | { kind: 'transcribing' }
  /** The answer is being made. `stage` is main's own word for which part. */
  | { kind: 'thinking'; stage?: string; detail?: string }
  /** The voice is being made: nothing plays yet. */
  | { kind: 'voicing'; id: string; name: string }
  /** Audio of the answer is playing. */
  | { kind: 'speaking' }
  | { kind: 'error'; message: string };

/** A model start the renderer asked for and has not heard the end of. */
export interface Warmup {
  engine: WarmEngine;
  id: string;
  name: string;
  since: number;
  state: 'pending' | 'failed';
  error?: string;
}

export interface VoiceStatus {
  step: VoiceStep;
  /** When THIS step began (a new stage restarts it). */
  since: number;
  /** Pending and failed starts, oldest first. */
  warmups: readonly Warmup[];
}

/** The facts the orb already holds, from which its step is derived. */
export interface OrbFacts {
  open: boolean;
  phase: 'greeting' | 'listening' | 'thinking' | 'speaking' | 'idle' | 'loading';
  /** `listen.listening`: the mic is capturing for the transcription engine. */
  listening: boolean;
  /** Set when the sentence ended, cleared when the turn takes the text. */
  transcribing: boolean;
  error: string | null;
  /** `tts.loadingKey` is the orb's: a voice stream exists, no audio yet. */
  voiceLoading: boolean;
  /** `tts.activeKey` is the orb's: its audio has started. */
  voicePlaying: boolean;
  stt: { id: string; name: string };
  tts: { id: string; name: string };
  /**
   * The orb's own voice engine is still starting. The mic waits for it: a
   * blue orb and a green « À l'écoute » over « XTTS-v2 se charge » promised a
   * turn whose answer could not be spoken yet (field, Tony, 2026-10-18).
   */
  ttsWarming: boolean;
}

/**
 * The step the orb is in, from facts it already has.
 *
 * An error outranks everything (it is why the orb stopped). Audio outranks the
 * rest: once the answer plays, that is what the person hears.
 *
 * 🚨 « Listening » needs the orb's own listening phase on top of the flag:
 * that phase is entered only once the listener reports the mic live, and left
 * the instant the sentence ends. 🪤 `listen.listening` stays true through the
 * final transcription (the hook lowers it at cleanup, mic already closed), so
 * the flag alone said « À l'écoute » over the transcription. With the phase,
 * listening and transcription cannot both hold: their order below is reading
 * order, not a rule (mutation-checked: swapping them changes nothing).
 */
export function orbStep(f: OrbFacts): VoiceStep | null {
  if (!f.open) return null;
  if (f.error) return { kind: 'error', message: f.error };
  if (f.voicePlaying) return { kind: 'speaking' };
  if (f.voiceLoading) return { kind: 'voicing', id: f.tts.id, name: f.tts.name };
  if (f.transcribing && f.phase === 'thinking') return { kind: 'transcribing' };
  if (f.listening && f.phase === 'listening') return { kind: 'listening' };
  if (f.phase === 'loading') {
    if (f.ttsWarming) return { kind: 'waking', engine: 'tts', id: f.tts.id, name: f.tts.name };
    return { kind: 'waking', engine: 'stt', id: f.stt.id, name: f.stt.name };
  }
  if (f.phase === 'thinking' || f.phase === 'greeting') return { kind: 'thinking' };
  return null;
}

/** Same step for the clock: a new stage or another engine starts it again. */
function stepKey(s: VoiceStep): string {
  switch (s.kind) {
    case 'waking': return `waking:${s.engine}:${s.id}`;
    case 'thinking': return `thinking:${s.stage ?? ''}`;
    case 'voicing': return `voicing:${s.id}`;
    case 'error': return `error:${s.message}`;
    default: return s.kind;
  }
}

// ── The store ────────────────────────────────────────────────────────────────

interface Session { step: VoiceStep; since: number; seq: number }

const sessions = new Map<string, Session>();
let warmups: Warmup[] = [];
let warmToken = 0;
const warmTokens = new Map<string, number>();
let seq = 0;
let snapshot: VoiceStatus | null = null;
const listeners = new Set<() => void>();

function rebuild(): void {
  let latest: Session | null = null;
  for (const s of sessions.values()) if (!latest || s.seq > latest.seq) latest = s;
  snapshot = latest ? { step: latest.step, since: latest.since, warmups } : null;
  for (const cb of listeners) cb();
}

/** 🪤 The same object until something changes: `useSyncExternalStore` loops otherwise. */
export function voiceStatus(): VoiceStatus | null {
  return snapshot;
}

export function subscribeVoiceStatus(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/**
 * The orb `session` is now at `step` (`null`: it shows nothing — idle, closed).
 *
 * Keyed by session because the overlay orb stays mounted closed while the chat's
 * orb runs: an idle one must not erase the one that talks. The pill shows the
 * session that changed last.
 */
export function publishVoiceStep(session: string, step: VoiceStep | null, now = Date.now()): void {
  const prev = sessions.get(session);
  if (!step) {
    if (!prev) return;
    sessions.delete(session);
    rebuild();
    return;
  }
  if (prev && stepKey(prev.step) === stepKey(step)) return;
  // A stage tick refines « thinking » under the step that derived it: the plain
  // step must not wipe the stage main already reported.
  if (prev && prev.step.kind === 'thinking' && step.kind === 'thinking' && !step.stage) return;
  sessions.set(session, { step, since: now, seq: ++seq });
  rebuild();
}

/**
 * A `model:inferStage` tick. It only refines a session that is THINKING: the
 * rail is per window, so the chat's own answer and the orb's memory lookup
 * during a pause (doc 31 §12.5) tick here too, and must not move a pill that
 * says « listening » or « speaking ».
 */
export function noteVoiceStage(tick: { stage: string; detail?: string }, now = Date.now()): void {
  let changed = false;
  for (const [id, s] of sessions) {
    if (s.step.kind !== 'thinking') continue;
    if (s.step.stage === tick.stage && s.step.detail === tick.detail) continue;
    const sameStage = s.step.stage === tick.stage;
    sessions.set(id, {
      step: { kind: 'thinking', stage: tick.stage, detail: tick.detail },
      since: sameStage ? s.since : now,
      seq: s.seq,
    });
    changed = true;
  }
  if (changed) rebuild();
}

/**
 * A model start the renderer asked for. Pending until it settles; a refusal or
 * a throw stays as FAILED (named by the pill), a success disappears — the
 * engine is ready and has nothing more to say.
 *
 * 🎭 Only what was asked is tracked. An engine nobody warmed is never claimed
 * « loading »: the pill then names the step itself (« Synthèse de la voix »),
 * which is true whether the engine was cold or not.
 */
export function trackWarmup(
  engine: WarmEngine, id: string, name: string,
  promise: Promise<unknown> | undefined, now = Date.now(),
): void {
  // A bridge without the door answers undefined (an older preload, a test stub):
  // nothing was asked, so nothing is claimed.
  if (!promise || typeof promise.then !== 'function') return;
  const key = `${engine}:${id}`;
  const token = ++warmToken;
  warmTokens.set(key, token);
  warmups = [...warmups.filter(w => `${w.engine}:${w.id}` !== key), { engine, id, name, since: now, state: 'pending' }];
  rebuild();
  const settle = (failed: string | null) => {
    if (warmTokens.get(key) !== token) return; // a newer start of the same engine owns the entry
    warmTokens.delete(key);
    warmups = failed === null
      ? warmups.filter(w => `${w.engine}:${w.id}` !== key)
      : warmups.map(w => (`${w.engine}:${w.id}` === key ? { ...w, state: 'failed' as const, error: failed } : w));
    rebuild();
  };
  promise.then(
    (r) => {
      const res = r as { success?: boolean; error?: string } | null | undefined;
      settle(res && res.success === false ? (res.error || 'failed') : null);
    },
    (err: unknown) => settle(err instanceof Error ? err.message : String(err)),
  );
}

/** Is this engine's start still running? */
export function isWarming(engine: WarmEngine, id: string): boolean {
  return warmups.some(w => w.engine === engine && w.id === id && w.state === 'pending');
}

/**
 * Resolves once this engine's start is no longer pending (done, failed, or
 * never asked), or after `timeoutMs`. Never rejects: the caller goes on either
 * way, and a failed start is already in the pill's words.
 */
export function waitForWarmup(engine: WarmEngine, id: string, timeoutMs: number): Promise<void> {
  if (!isWarming(engine, id)) return Promise.resolve();
  return new Promise<void>(resolve => {
    let off: () => void = () => {};
    const timer = setTimeout(() => { off(); resolve(); }, timeoutMs);
    off = subscribeVoiceStatus(() => {
      if (isWarming(engine, id)) return;
      clearTimeout(timer);
      off();
      resolve();
    });
  });
}

/** Tests only: forget every session and warm-up. */
export function resetVoiceStatusForTests(): void {
  sessions.clear();
  warmups = [];
  warmTokens.clear();
  seq = 0;
  snapshot = null;
  for (const cb of listeners) cb();
}

// ── The line ─────────────────────────────────────────────────────────────────

type Translate = (key: string, params?: Record<string, string | number>) => string;

export interface IslandLine {
  text: string;
  /** Full detail for the tooltip (a failure's raw reason lives here). */
  title?: string;
  /**
   * `listening`: green, the person's turn to speak. `error`: red, and only
   * there — a red pill read as an error while the orb was merely loading
   * (field, Tony, 2026-10-15). `busy`: a wait, neutral.
   */
  tone: 'listening' | 'busy' | 'error';
  /**
   * One of the orb's microphones is open: the small record dot, nothing more
   * (the mic fact is a dot, never the colour of the whole pill).
   */
  recording: boolean;
  /** The text holds a clock: the caller redraws it every second. */
  ticking: boolean;
}

/**
 * What the pill says. Pure: `now` and `t` come from the caller.
 *
 * @param orbMicOpen One of the orb's own microphones is open right now
 *   (micDevice registry). It draws the record dot, it never chooses the words.
 */
export function voiceIslandLine(s: VoiceStatus, now: number, t: Translate, orbMicOpen: boolean): IslandLine {
  const clock = (since: number) => formatClock((now - since) / 1000);
  const step = s.step;
  const head = stepWords(s, clock, t, orbMicOpen);
  // An error is the whole line.
  if ('tone' in head) return head;
  const { text, named } = head;
  const starts = warmupWords(s, named, clock, t);
  const { extra, reasons, failed } = starts;
  const ticking = head.ticking || starts.ticking;
  return {
    text: extra.length ? `${text} · ${extra.join(' · ')}` : text,
    ...(reasons.length ? { title: reasons.join('\n') } : {}),
    // Green wins: « speak now » is the one thing the person must not miss, and
    // the failed start is still in the words.
    tone: step.kind === 'listening' ? 'listening' : failed ? 'error' : 'busy',
    recording: orbMicOpen,
    ticking,
  };
}

/** The words of the step itself, whether they hold a clock, and the start they already name; the whole line for an error. */
function stepWords(
  s: VoiceStatus, clock: (since: number) => string, t: Translate, orbMicOpen: boolean,
): { text: string; ticking: boolean; named: string | null } | IslandLine {
  const pending = (engine: WarmEngine, id: string) =>
    s.warmups.find(w => w.engine === engine && w.id === id && w.state === 'pending');
  const step = s.step;
  let text: string;
  let ticking = true;
  // The start this step itself waits on: not repeated in the background list.
  let named: string | null = null;

  switch (step.kind) {
    case 'waking': {
      const warm = pending(step.engine, step.id);
      named = `${step.engine}:${step.id}`;
      text = `${t(warm ? 'voiceAgent.island.loading' : 'voiceAgent.island.starting', { name: step.name })} · ${clock(warm?.since ?? s.since)}`;
      break;
    }
    case 'listening':
      text = t('voiceAgent.island.listening');
      ticking = false;
      break;
    case 'transcribing':
      text = `${t('voiceAgent.island.transcribing')} · ${clock(s.since)}`;
      break;
    case 'thinking': {
      const key = step.stage ? stageKey(step.stage) : undefined;
      // 🪤 An unknown stage shows its raw id (turnStages): a step that vanishes
      // is worse than one that reads badly.
      const label = step.stage ? ((key && t(key)) || step.stage) : t('voiceAgent.island.thinking');
      const detail = step.stage === 'model_load' && step.detail ? ` · ${step.detail}` : '';
      text = `${capitalize(label)}${detail} · ${clock(s.since)}`;
      break;
    }
    case 'voicing': {
      const warm = pending('tts', step.id);
      named = `tts:${step.id}`;
      text = warm
        ? `${t('voiceAgent.island.loading', { name: step.name })} · ${clock(warm.since)}`
        : `${t('voiceAgent.island.voicing', { name: step.name })} · ${clock(s.since)}`;
      break;
    }
    case 'speaking':
      text = t(orbMicOpen ? 'voiceAgent.island.speakingMic' : 'voiceAgent.island.speaking');
      ticking = false;
      break;
    case 'error':
      return { text: `⚠ ${step.message}`, title: step.message, tone: 'error', recording: orbMicOpen, ticking: false };
  }
  return { text, ticking, named };
}

/** The starts in the background, after the step's words: pending ones with their clock, failed ones with their reason. */
function warmupWords(
  s: VoiceStatus, named: string | null, clock: (since: number) => string, t: Translate,
): { extra: string[]; reasons: string[]; failed: boolean; ticking: boolean } {
  const step = s.step;
  const extra: string[] = [];
  const reasons: string[] = [];
  let failed = false;
  let ticking = false;
  for (const w of s.warmups) {
    if (w.state === 'pending') {
      if (`${w.engine}:${w.id}` === named) continue; // already the step's own words
      extra.push(`${t('voiceAgent.island.loading', { name: w.name })} ${clock(w.since)}`);
      ticking = true;
    } else if (step.kind !== 'speaking') {
      // Audio playing proves the turn went on without it: no longer worth a word.
      extra.push(t('voiceAgent.island.failed', { name: w.name }));
      if (w.error) reasons.push(`${w.name}: ${w.error}`);
      failed = true;
    }
  }
  return { extra, reasons, failed, ticking };
}

/** The record dot stays visible however tight the bar gets (px). */
export const ISLAND_MIN_PX = 24;
/** Air left between the pill and the activity indicator (px). */
const ISLAND_GAP_PX = 12;

/**
 * How wide the pill may grow before it runs under the centred activity
 * indicator (« Indexation »…), from both boxes' measured edges.
 *
 * 🎭 `null` = no limit: no indicator, or one not laid out yet (zero width). A
 * box nobody measured never becomes a pill of width zero, which would hide the
 * record dot — the one fact about a microphone that must stay on screen.
 */
export function islandRoom(islandLeft: number, activityLeft: number, activityWidth: number): number | null {
  if (!(activityWidth > 0) || !Number.isFinite(activityLeft) || !Number.isFinite(islandLeft)) return null;
  return Math.max(ISLAND_MIN_PX, Math.floor(activityLeft - islandLeft - ISLAND_GAP_PX));
}

/**
 * A catalogue label as the pill says it: without its ★ or its trailing
 * (comment) — « XTTS-v2 (voice cloning) » is « XTTS-v2 » in a 36 px bar.
 */
export function shortModelName(label: string): string {
  return label.replace(/\s*★\s*$/, '').replace(/\s*\([^)]*\)\s*$/, '').trim() || label;
}

function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}
