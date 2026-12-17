// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * lib/guard/guardState.ts — the Guard state as every surface of a window sees it.
 *
 * Main holds the state (doc 152 §10); this is the window's copy: read once,
 * then replaced by each `guard:stateChanged` push. The badge, the engine and
 * the Settings page read the SAME snapshot, so they can never disagree on
 * whether the Guard is armed.
 *
 * It also holds the one disarm lever ({@link requestDisarm}): the engine
 * registers a flush, so a disarm while an incident is still being captured
 * reports that incident FIRST (§3.3), then disarms.
 *
 * @module lib/guard/guardState
 */

/** Rule 9: one IPC call to the Guard never waits longer than this. */
export const GUARD_IPC_MS = 15_000;

let snapshot: GuardState | null = null;
let started = false;
let unsubscribe: (() => void) | null = null;
const listeners = new Set<() => void>();

function publish(next: GuardState | null): void {
  snapshot = next;
  for (const cb of listeners) cb();
}

/** Races one IPC call against {@link GUARD_IPC_MS}, or a longer deadline (a Windows Hello box waits for a person). */
export async function withGuardDeadline<T>(label: string, p: Promise<T>, ms: number = GUARD_IPC_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

function start(): void {
  if (started) return;
  started = true;
  const api = typeof window === 'undefined' ? undefined : window.mnemo?.guard;
  if (!api) return;
  unsubscribe = api.onStateChanged(s => publish(s));
  withGuardDeadline('guard:getState', api.getState())
    .then(res => {
      // A push that arrived first is newer than this read: keep it.
      if (res.success && res.data && snapshot === null) publish(res.data);
      if (!res.success) console.warn('[guard] state unreadable:', res.error);
    })
    .catch(err => console.warn('[guard] state unreadable:', err));
}

/** 🪤 The same object until something changes (`useSyncExternalStore`). */
export function guardSnapshot(): GuardState | null {
  return snapshot;
}

export function subscribeGuard(cb: () => void): () => void {
  start();
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Replace the snapshot with an answer main just gave (arm / disarm). */
export function acceptGuardState(next: GuardState | undefined): void {
  if (next) publish(next);
}

/** Seconds left before `iso` (the end of the exit delay), never negative; null when unreadable. */
export function secondsLeft(iso: string | null, now: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.ceil((t - now) / 1000));
}

// ── The arming gesture, from any surface (Settings, palette, voice) ──────────

export type ArmOutcome = { ok: true } | { ok: false; error: string };

/**
 * Arm, for real or in rehearsal. `ceilingText` is the localized line main
 * sends when the hourly limit is reached (main has no locale).
 */
export async function requestArm(rehearsal: boolean, ceilingText: string): Promise<ArmOutcome> {
  const api = typeof window === 'undefined' ? undefined : window.mnemo?.guard;
  if (!api) return { ok: false, error: 'NO_BRIDGE' };
  try {
    const res = await withGuardDeadline('guard:arm', api.arm({ rehearsal, texts: { ceiling: ceilingText } }));
    acceptGuardState(res.data);
    return res.success ? { ok: true } : { ok: false, error: res.error ?? 'ARM_FAILED' };
  } catch (err) {
    console.error('[guard] arm failed:', err);
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// ── The camera light: when Sentinel last took a photo (doc 152 §3.2) ─────────

let photoAt: number | null = null;
const photoListeners = new Set<() => void>();

export function notePhotoTaken(at: number = Date.now()): void {
  photoAt = at;
  for (const cb of photoListeners) cb();
}

export function lastPhotoAt(): number | null {
  return photoAt;
}

export function subscribePhoto(cb: () => void): () => void {
  photoListeners.add(cb);
  return () => {
    photoListeners.delete(cb);
  };
}

// ── The live level (same window only: the engine and the Settings page) ─────

/** What the engine measures while armed; null when nothing listens here. */
export interface GuardLiveLevel {
  db: number;
  maxDb: number;
  maxAboveMs: number;
  thresholdDb: number;
}

let level: GuardLiveLevel | null = null;
const levelListeners = new Set<() => void>();

export function publishGuardLevel(next: GuardLiveLevel | null): void {
  level = next;
  for (const cb of levelListeners) cb();
}

export function guardLevelSnapshot(): GuardLiveLevel | null {
  return level;
}

export function subscribeGuardLevel(cb: () => void): () => void {
  levelListeners.add(cb);
  return () => {
    levelListeners.delete(cb);
  };
}

// ── What the engine could not do (the page says it) ─────────────────────────

let engineError: string | null = null;
const engineErrorListeners = new Set<() => void>();

/** The engine failed to listen (microphone refused, missing…) and disarmed; null clears it. */
export function publishGuardEngineError(code: string | null): void {
  engineError = code;
  for (const cb of engineErrorListeners) cb();
}

export function guardEngineErrorSnapshot(): string | null {
  return engineError;
}

export function subscribeGuardEngineError(cb: () => void): () => void {
  engineErrorListeners.add(cb);
  return () => {
    engineErrorListeners.delete(cb);
  };
}

// ── The settings in force, shared with the engine of the same window ────────

let liveSettings: GuardSettings | null = null;
const settingsListeners = new Set<() => void>();

/** The Settings page saved: the engine reads the new words and switches at once. */
export function publishGuardSettings(s: GuardSettings): void {
  liveSettings = s;
  for (const cb of settingsListeners) cb();
}

export function guardSettingsSnapshot(): GuardSettings | null {
  return liveSettings;
}

export function subscribeGuardSettings(cb: () => void): () => void {
  settingsListeners.add(cb);
  return () => {
    settingsListeners.delete(cb);
  };
}

// ── The disarm lever ────────────────────────────────────────────────────────

type Cause = 'click' | 'voice' | 'mic';
type Flush = () => Promise<void>;
let flush: Flush | null = null;
let disarmText: ((cause: Cause) => string) | null = null;

/**
 * Windows of the app talk over this channel: a disarm asked in a window with
 * no engine (a second display, its orb or its palette) is RELAYED to the
 * primary one, whose engine reports the incident still capturing first.
 */
export const GUARD_CHANNEL = 'mnemo-guard';
/** A relayed disarm not seen done in this long is done here, directly. */
export const RELAY_MS = 3_000;

function channel(): BroadcastChannel | null {
  return typeof BroadcastChannel === 'function' ? new BroadcastChannel(GUARD_CHANNEL) : null;
}

/** The engine registers how to report a pending incident, and the localized disarm line. */
export function registerGuardEngine(f: Flush, text: (cause: Cause) => string): () => void {
  flush = f;
  disarmText = text;
  const ch = channel();
  if (ch) {
    ch.onmessage = (e: MessageEvent) => {
      const d = e.data as { type?: unknown; cause?: unknown } | null;
      if (d?.type === 'disarm' && (d.cause === 'click' || d.cause === 'voice' || d.cause === 'mic')) {
        void requestDisarm(d.cause);
      }
    };
  }
  return () => {
    ch?.close();
    if (flush === f) {
      flush = null;
      disarmText = null;
    }
  };
}

/** Waits until the shared state says disarmed, or `ms` pass. */
function disarmedWithin(ms: number): Promise<boolean> {
  return new Promise(resolve => {
    if (guardSnapshot()?.phase === 'disarmed') { resolve(true); return; }
    const off = subscribeGuard(() => {
      if (guardSnapshot()?.phase === 'disarmed') { clearTimeout(timer); off(); resolve(true); }
    });
    const timer = setTimeout(() => { off(); resolve(false); }, ms);
  });
}

/**
 * Disarm, from any surface. The pending incident (if any) is reported first,
 * then main is told — and main tells Telegram when the Guard was armed. A
 * window with no engine relays to the one that has it; when nobody answers
 * in {@link RELAY_MS}, it disarms directly with `fallbackText`.
 */
export async function requestDisarm(cause: Cause, fallbackText?: string): Promise<boolean> {
  const api = window.mnemo?.guard;
  if (!api) return false;
  // 🚨 Locked, main refuses every disarm but the microphone's (doc 152 §21.6). The engine's
  // flush cancels the photos to come and ends the clip: done for a refusal, it would cost the
  // incident its last seconds while nothing is disarmed. Main is asked straight away, says no,
  // and journals the attempt.
  const refusedAnyway = guardSnapshot()?.locked === true && cause !== 'mic';
  if (refusedAnyway) {
    try {
      const res = await withGuardDeadline('guard:disarm', api.disarm({ cause }));
      acceptGuardState(res.data);
      if (!res.success) console.warn(`[guard] ${cause} disarm refused while locked: ${res.error ?? '—'}`);
      return res.success;
    } catch (err) {
      console.error('[guard] disarm failed:', err);
      return false;
    }
  }
  if (!flush) {
    const ch = channel();
    if (ch) {
      ch.postMessage({ type: 'disarm', cause });
      ch.close();
      if (await disarmedWithin(RELAY_MS)) return true;
      console.warn('[guard] no window answered the relayed disarm: disarming here');
    }
  }
  if (flush) {
    try {
      await flush();
    } catch (err) {
      console.error('[guard] could not report the pending incident before disarming:', err);
    }
  }
  const text = disarmText ? disarmText(cause) : fallbackText;
  try {
    const res = await withGuardDeadline('guard:disarm', api.disarm({ cause, ...(text ? { text } : {}) }));
    acceptGuardState(res.data);
    if (!res.success) console.error('[guard] disarm refused:', res.error);
    return res.success;
  } catch (err) {
    console.error('[guard] disarm failed:', err);
    return false;
  }
}

/** Tests only: forget everything. */
export function resetGuardStateForTests(): void {
  unsubscribe?.();
  unsubscribe = null;
  started = false;
  snapshot = null;
  flush = null;
  disarmText = null;
  listeners.clear();
  level = null;
  levelListeners.clear();
  photoAt = null;
  photoListeners.clear();
  engineError = null;
  engineErrorListeners.clear();
  liveSettings = null;
  settingsListeners.clear();
}
