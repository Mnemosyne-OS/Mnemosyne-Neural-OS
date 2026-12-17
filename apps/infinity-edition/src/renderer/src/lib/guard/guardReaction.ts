// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/guard/guardReaction.ts — what the Sentinel screen does when the ears or
 * the eyes catch something (doc 152 §21.4, §21.7).
 *
 * The engine of the PRIMARY window publishes a reaction; every window that
 * shows the Sentinel screen plays it: the primary one, a board copy on a second
 * display, and the light Sentinel windows of the other displays. Windows talk
 * over their own channel ({@link REACTION_CHANNEL}), never the disarm relay's:
 * a reaction must never be read as a disarm.
 *
 * The gaze (where the avatar looks, from the motion the camera saw) is a
 * continuous value, sent at most {@link LOOK_EVERY_MS}.
 *
 * Pure helpers at the top, the window bus below; the channel is injected so a
 * test never talks to another vitest thread (the trap of §20).
 *
 * @module lib/guard/guardReaction
 */
import type { MoveId } from '@mnemosyne_os/avatar/faceAnimator';
import { avatarForDesktop, type Avatar, type AvatarBook } from '../../theme/useAvatars';

export type ReactionSource = 'sound' | 'motion' | 'touch' | 'test';
export type GuardEffectName = GuardSettings['effect'];
export type GuardExpressionName = GuardSettings['expression'];

/** Where the avatar looks: -1..1 each, x towards the screen's right, y up. */
export interface GuardLook { x: number; y: number }

export interface GuardReaction {
  /** Grows with each reaction: the same reaction twice plays twice. */
  n: number;
  /** `open` = an incident opened; `again` = a later trigger of the same incident. */
  kind: 'open' | 'again';
  source: ReactionSource;
  effect: GuardEffectName;
  expression: GuardExpressionName;
  /** Where the source is, when the camera saw it. */
  look: GuardLook | null;
  /** The alert the screen shows as its banner (armed for real only), or null. */
  alert: { title: string; text: string } | null;
  /** Epoch ms. */
  at: number;
}

// ── Pure ────────────────────────────────────────────────────────────────────

/** A later trigger replays the avatar's move at most this often. */
export const REPLAY_GAP_MS = 4_000;
/** How long the screen's effect lasts after a reaction. */
export const EFFECT_MS = 5_000;
/** Each display plays the wave this much after its left neighbour (§21.7). */
export const WAVE_STEP_MS = 140;
/** The gaze crosses windows at most this often. */
export const LOOK_EVERY_MS = 200;

/** The avatar's move for the chosen expression; null = none. Every id exists in faceAnimator. */
export function moveForExpression(e: GuardExpressionName): MoveId | null {
  switch (e) {
    case 'anger': return 'anger';
    case 'surprise': return 'surprise';
    case 'fear': return 'fear';
    case 'amused': return 'amused';
    default: return null;
  }
}

/** Whether a reaction plays its move now, given when the last one did. An opening always does. */
export function shouldPlayMove(r: Pick<GuardReaction, 'kind' | 'at'>, lastPlayedAt: number | null): boolean {
  if (r.kind === 'open' || lastPlayedAt === null) return true;
  return r.at - lastPlayedAt >= REPLAY_GAP_MS;
}

/**
 * The delay of this window in the wave, from the strip of displays main sends
 * (left to right) and the centre of this window: the display that holds the
 * centre gives the rank. No strip, or a centre on no display: at once.
 */
export function waveDelayFor(strip: readonly { x: number; width: number }[] | undefined, centreX: number, step = WAVE_STEP_MS): number {
  if (!strip || strip.length === 0) return 0;
  const sorted = [...strip].sort((a, b) => a.x - b.x);
  const rank = sorted.findIndex(d => centreX >= d.x && centreX < d.x + d.width);
  return rank < 0 ? 0 : rank * step;
}

/**
 * The avatar that watches: the one chosen in Settings › Sentinel, the one the
 * active desktop wears when none was chosen, and the desktop's again when the
 * chosen one was deleted since (the same fallback as a desktop's, doc 181 §1).
 */
export function sentinelAvatar(book: AvatarBook, avatarId: string | null, desktopId: string | null): Avatar {
  const chosen = avatarId ? book.avatars.find(a => a.id === avatarId) : undefined;
  return chosen ?? avatarForDesktop(book, desktopId);
}

/** A gaze value the screen can use, or null: finite, clamped to -1..1. */
export function cleanLook(raw: unknown): GuardLook | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.x !== 'number' || typeof r.y !== 'number' || !Number.isFinite(r.x) || !Number.isFinite(r.y)) return null;
  const c = (v: number) => Math.max(-1, Math.min(1, v));
  return { x: c(r.x), y: c(r.y) };
}

const EFFECTS: readonly GuardEffectName[] = ['none', 'pulse', 'alarm', 'scan'];
const EXPRESSIONS: readonly GuardExpressionName[] = ['none', 'anger', 'surprise', 'fear', 'amused'];
const SOURCES: readonly ReactionSource[] = ['sound', 'motion', 'touch', 'test'];

/** A reaction from another window, checked field by field; null when it is not one. */
export function parseReaction(raw: unknown): GuardReaction | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.n !== 'number' || !Number.isFinite(r.n)) return null;
  if (r.kind !== 'open' && r.kind !== 'again') return null;
  if (!SOURCES.includes(r.source as ReactionSource)) return null;
  if (!EFFECTS.includes(r.effect as GuardEffectName) || !EXPRESSIONS.includes(r.expression as GuardExpressionName)) return null;
  if (typeof r.at !== 'number' || !Number.isFinite(r.at)) return null;
  const a = r.alert as Record<string, unknown> | null | undefined;
  const alert = a && typeof a.title === 'string' && typeof a.text === 'string'
    ? { title: a.title.slice(0, 120), text: a.text.slice(0, 400) } : null;
  return {
    n: r.n, kind: r.kind, source: r.source as ReactionSource,
    effect: r.effect as GuardEffectName, expression: r.expression as GuardExpressionName,
    look: cleanLook(r.look), alert, at: r.at,
  };
}

// ── The window bus ──────────────────────────────────────────────────────────

/** Windows of the app share reactions over this channel. */
export const REACTION_CHANNEL = 'mnemo-guard-react';

type Msg =
  | { type: 'reaction'; reaction: GuardReaction }
  | { type: 'look'; look: GuardLook | null }
  | { type: 'trigger'; source: ExternalSource }
  | { type: 'video'; video: GuardVideoStatus };

/** What Sentinel's eyes are doing, for every screen's HUD (§21.5). */
export interface GuardVideoStatus {
  state: 'off' | 'on' | 'refused' | 'failed';
  /** Share of the last frame that moved, 0..1 (on only). */
  share: number;
}

/** A trigger that is not the microphone's: a hand on the locked screen, a movement. */
export type ExternalSource = 'touch' | 'motion';

interface Channel {
  postMessage(m: Msg): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  close(): void;
}

let makeChannel: () => Channel | null = () => (
  typeof BroadcastChannel === 'function' ? (new BroadcastChannel(REACTION_CHANNEL) as unknown as Channel) : null
);
let ch: Channel | null = null;
let reaction: GuardReaction | null = null;
let look: GuardLook | null = null;
let counter = 0;
let triggerSink: ((source: ExternalSource) => void) | null = null;
let video: GuardVideoStatus = { state: 'off', share: 0 };
const videoListeners = new Set<() => void>();
const reactionListeners = new Set<() => void>();
const lookListeners = new Set<() => void>();

function notify(set: Set<() => void>): void {
  for (const fn of set) {
    try { fn(); } catch (err) { console.error('[guard] reaction listener failed:', err); }
  }
}

/** Opened on first use; it hears the other windows from then on. */
function bus(): Channel | null {
  if (ch) return ch;
  ch = makeChannel();
  if (ch) {
    ch.onmessage = e => {
      const d = e.data as { type?: unknown; reaction?: unknown; look?: unknown } | null;
      if (d?.type === 'reaction') {
        const r = parseReaction(d.reaction);
        if (r) { reaction = r; notify(reactionListeners); }
      } else if (d?.type === 'look') {
        look = cleanLook(d.look);
        notify(lookListeners);
      } else if (d?.type === 'video') {
        const v = (d as { video?: { state?: unknown; share?: unknown } }).video;
        if (v && (v.state === 'off' || v.state === 'on' || v.state === 'refused' || v.state === 'failed') && typeof v.share === 'number' && Number.isFinite(v.share)) {
          video = { state: v.state, share: Math.max(0, Math.min(1, v.share)) };
          notify(videoListeners);
        }
      } else if (d?.type === 'trigger' && ((d as { source?: unknown }).source === 'touch' || (d as { source?: unknown }).source === 'motion')) {
        triggerSink?.((d as { source: ExternalSource }).source);
      }
    };
  }
  return ch;
}

/**
 * Plays a reaction here and, unless `local`, in every other window. The test
 * of the Settings page is local: a window that shows a real armed screen must
 * never play a test.
 */
export function publishReaction(r: Omit<GuardReaction, 'n'>, opts: { local?: boolean } = {}): GuardReaction {
  counter = Math.max(counter, reaction?.n ?? 0) + 1;
  const full: GuardReaction = { ...r, n: counter };
  reaction = full;
  notify(reactionListeners);
  if (opts.local) return full;
  try {
    bus()?.postMessage({ type: 'reaction', reaction: full });
  } catch (err) {
    console.warn('[guard] the reaction could not reach the other windows:', err);
  }
  return full;
}

let lastLookSent = 0;
/** Where the avatar looks; sent to the other windows at most every {@link LOOK_EVERY_MS}. */
export function publishLook(next: GuardLook | null, now = Date.now()): void {
  look = next;
  notify(lookListeners);
  if (next !== null && now - lastLookSent < LOOK_EVERY_MS) return;
  lastLookSent = now;
  try {
    bus()?.postMessage({ type: 'look', look: next });
  } catch (err) {
    console.warn('[guard] the gaze could not reach the other windows:', err);
  }
}

export function reactionSnapshot(): GuardReaction | null {
  return reaction;
}

export function lookSnapshot(): GuardLook | null {
  return look;
}

export function subscribeReaction(cb: () => void): () => void {
  bus();
  reactionListeners.add(cb);
  return () => { reactionListeners.delete(cb); };
}

export function subscribeLook(cb: () => void): () => void {
  bus();
  lookListeners.add(cb);
  return () => { lookListeners.delete(cb); };
}

// ── The eyes' status (§21.5) ────────────────────────────────────────────────

let lastVideoSent = 0;
/** The video watch's state, to every screen; the moving share at most twice a second. */
export function publishVideoStatus(next: GuardVideoStatus, now = Date.now()): void {
  const changed = next.state !== video.state;
  video = next;
  notify(videoListeners);
  if (!changed && now - lastVideoSent < 500) return;
  lastVideoSent = now;
  try {
    bus()?.postMessage({ type: 'video', video: next });
  } catch (err) {
    console.warn('[guard] the camera status could not reach the other windows:', err);
  }
}

export function videoSnapshot(): GuardVideoStatus {
  return video;
}

export function subscribeVideo(cb: () => void): () => void {
  bus();
  videoListeners.add(cb);
  return () => { videoListeners.delete(cb); };
}

// ── Triggers from any window (§21.6) ────────────────────────────────────────

/**
 * The engine of the primary window takes the triggers a screen saw (a hand on
 * the locked screen, the window left): only it holds the microphone session
 * that turns a trigger into an incident.
 */
export function registerTriggerSink(fn: (source: ExternalSource) => void): () => void {
  triggerSink = fn;
  bus();
  return () => { if (triggerSink === fn) triggerSink = null; };
}

/** A trigger seen here: to this window's engine, or relayed to the primary window's. */
export function requestTrigger(source: ExternalSource): void {
  if (triggerSink) {
    triggerSink(source);
    return;
  }
  try {
    bus()?.postMessage({ type: 'trigger', source });
  } catch (err) {
    console.warn('[guard] the trigger could not reach the primary window:', err);
  }
}

// ── The preview (the test button of Settings › Sentinel › Avatar) ───────────

/** How long the test shows the screen. */
export const PREVIEW_MS = 6_000;
/** When the test reaction plays, after the screen opened (its points gather first). */
export const PREVIEW_REACT_MS = 1_800;

let previewUntil = 0;
const previewListeners = new Set<() => void>();

/** Shows the Sentinel screen in THIS window for a test: no arming, no microphone, no send. */
export function startPreview(now = Date.now()): void {
  previewUntil = now + PREVIEW_MS;
  notify(previewListeners);
  setTimeout(() => { if (Date.now() >= previewUntil) notify(previewListeners); }, PREVIEW_MS + 50);
}

export function stopPreview(): void {
  previewUntil = 0;
  notify(previewListeners);
}

/** The end of the test, epoch ms (0 = none): a stable snapshot for useSyncExternalStore. */
export function previewSnapshot(): number {
  return previewUntil;
}

export function subscribePreview(cb: () => void): () => void {
  previewListeners.add(cb);
  return () => { previewListeners.delete(cb); };
}

/** Tests only: a channel of the test's own, and a clean slate. */
export function resetGuardReactionForTests(channel: (() => Channel | null) | null = () => null): void {
  ch?.close();
  ch = null;
  if (channel) makeChannel = channel;
  reaction = null;
  look = null;
  counter = 0;
  triggerSink = null;
  video = { state: 'off', share: 0 };
  lastVideoSent = 0;
  videoListeners.clear();
  lastLookSent = 0;
  previewUntil = 0;
  reactionListeners.clear();
  lookListeners.clear();
  previewListeners.clear();
}
