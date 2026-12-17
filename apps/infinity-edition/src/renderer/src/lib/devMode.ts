// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * devMode — a hidden developer mode, unlocked Android-style by tapping the version
 * number in About {@link DEV_MODE_TAPS} times.
 *
 * When on, demo affordances appear across the app (today: the wallet's "simulate
 * unlicensed" toggle, so apps can be tested with or without an Engramm license).
 * Off by default — real users never see the demo surfaces. Persisted in
 * localStorage; a custom window event lets every mounted component react the moment
 * it flips (the native 'storage' event only fires in OTHER windows, so we dispatch
 * our own for same-window listeners like the wallet widget).
 *
 * @module lib/devMode
 */
import { useEffect, useState } from 'react';

const KEY = 'mnemo:dev_mode';
const EVENT = 'mnemo:devmode-changed';
/** Sent whenever dev mode or a dev flag changes: a reader outside React listens to it. */
export const DEV_MODE_EVENT = EVENT;

/** Number of version taps that unlock dev mode (Android build-number pattern). */
export const DEV_MODE_TAPS = 8;

/** localStorage key for the "simulate an unlicensed wallet" demo toggle. */
export const DEV_FLAG_UNLICENSED = 'mnemo:dev_force_unlicensed';

/**
 * Keep the beta quest HUD on screen whatever its state.
 *
 * The HUD is a one-time surface: it retires at 5/5 and, on an install that was
 * already complete, retires SILENTLY on the first read. Correct for testers, and
 * exactly why nobody working on it can see it — every dev machine is finished.
 * This forces it visible (steps and all, no celebration, no auto-retire) so the
 * panel can be looked at without faking a fresh install.
 */
export const DEV_FLAG_BETA_QUEST = 'mnemo:dev_force_beta_quest';

/**
 * Show the chat's first-run intelligence gate on a machine that is already set up.
 *
 * Same blind spot as the beta quest, one surface further: the gate only appears
 * while an install has never had a working route, and it latches itself off
 * forever the first time one works. Every developer machine crossed that line long
 * ago, so the screen a brand-new user meets first is the one nobody can look at.
 *
 * DISPLAY ONLY, and narrowly so: it forces the 'none' verdict (no key, no credit
 * account, no local model — the case a newcomer actually hits) and re-opens the
 * first-run window. It writes nothing, revokes nothing, and does not touch the
 * real latch: flipping it off restores exactly the previous state. The probes
 * still run underneath so the local-model door shows this machine's REAL memory
 * reading rather than a simulated one.
 */
export const DEV_FLAG_NO_INTELLIGENCE = 'mnemo:dev_force_no_intelligence';

/**
 * Show the far view's introduction on the board (doc 31 §14.14). It appears
 * once, after onboarding, on a fresh install: every machine it is built on
 * crossed that line long ago. Display only: it writes nothing.
 */
export const DEV_FLAG_FAR_VIEW_INTRO = 'mnemo:dev_force_far_view_intro';

/**
 * Keep the feedback nudge on screen whatever its state.
 *
 * Same blind spot as the beta quest, for the same reason: the panel appears
 * once, after three launches and two days, never to a licence holder, and it
 * retires for good the moment it is sent or closed. Every machine it was built
 * on fails at least one of those, so nobody working on it can see it.
 *
 * DISPLAY ONLY. While this is on, the panel ignores what localStorage
 * REMEMBERS (the retirement, the launch count, the licence verdict) and writes
 * nothing: closing it or sending from it hides it for THIS session, and
 * flipping the toggle brings it back. It never overrides what the human just
 * did, which is the trap the beta quest paid for.
 */
export const DEV_FLAG_FEEDBACK_NUDGE = 'mnemo:dev_force_feedback_nudge';

/**
 * Keep the "what's new" modal on screen whatever the disk remembers.
 *
 * The notes of a version show once, then the version is recorded as seen and
 * they never come back on their own — so the machine they were built on saw
 * them zero times (the running version was already "seen" the moment the
 * state file was written). This forces the running version's notes up.
 *
 * DISPLAY ONLY: closing it hides it for THIS session and writes nothing (no
 * "seen", no opt-out — the checkbox is not even drawn), and flipping the
 * toggle off and on brings it back. The real state is read by About as usual.
 */
export const DEV_FLAG_WHATS_NEW = 'mnemo:dev_force_whats_new';

/**
 * Show the early-tester licence offer whatever storage remembers.
 *
 * The offer comes up once, after an update, never to a licence holder, and
 * retires for good when answered or closed: every dev machine fails one of
 * those. DISPLAY ONLY: nothing is written, a close hides it for THIS session,
 * and when the "what's new" preview is also on, it waits for that to close.
 */
export const DEV_FLAG_LICENSE_OFFER = 'mnemo:dev_force_license_offer';

/**
 * How many cartridge security advisories to put on screen (doc 39 §8).
 *
 * A VALUE, not a switch, because the two cases look different and both are
 * worth seeing: one card, and two stacked with a dismissal that must take down
 * only the one it belongs to. Holds `'1'`, `'2'`, or nothing.
 *
 * The blind spot is worse than the other previews here: this surface appears
 * only when a signed catalog says an INSTALLED cartridge is below its
 * `criticalSince`, and no catalog has ever carried that field — so as things
 * stand nobody can see it at all, on any machine.
 *
 * DISPLAY ONLY, and one refusal beyond the others: the previewed advisories
 * carry FABRICATED cartridge names on purpose. A preview naming a real
 * cartridge would put "this app has a security problem" on screen about
 * software that does not — a sentence someone could screenshot. Dismissing one
 * writes NOTHING (no key reaches `hubSecurity:dismiss`, so a preview can never
 * silence a real future advisory for a real app id), and real advisories keep
 * showing alongside: this never overrides what the machine actually reported.
 */
export const DEV_FLAG_HUB_ADVISORY = 'mnemo:dev_hub_advisory';

/**
 * The voice A/B of doc 31 §12: each cloud voice turn is answered twice more in
 * main, with the model's hidden reasoning and without, on the same prompt, and
 * the pair is filed in `~/.mnemosyne/voice-thinking-ab.json`.
 *
 * NOT display-only, unlike the flags above: two extra cloud calls per turn, on
 * the person's own key. The orb speaks exactly as before; the pair is never
 * spoken.
 */
export const DEV_FLAG_VOICE_THINKING_AB = 'mnemo:dev_voice_thinking_ab';

/**
 * Every switch and value above. Turning developer mode off clears them all,
 * wherever it is turned off from (2026-11-14, dev-flags-survive-dev-mode-off):
 * hidden with the page, they used to stay on, read by places that never look
 * at the mode. The voice A/B kept paying two extra cloud calls per turn, with
 * no page left to switch it off. Cleared rather than ignored, so the paid A/B
 * never comes back on by itself when the mode does.
 *
 * A new DEV_FLAG_* goes in this list: DeveloperPage.devModeOff.test.tsx reads
 * every DEV_FLAG_* this module exports and fails on one left on.
 */
export const DEV_SWITCHES: readonly string[] = [
  DEV_FLAG_UNLICENSED, DEV_FLAG_BETA_QUEST, DEV_FLAG_NO_INTELLIGENCE, DEV_FLAG_FAR_VIEW_INTRO,
  DEV_FLAG_FEEDBACK_NUDGE, DEV_FLAG_WHATS_NEW, DEV_FLAG_LICENSE_OFFER, DEV_FLAG_HUB_ADVISORY,
  DEV_FLAG_VOICE_THINKING_AB,
];

export function isDevMode(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch (err) {
    console.warn('[devMode] failed to read dev mode flag:', err);
    return false;
  }
}

/**
 * Turn dev mode on/off and notify every listener in this window. Off clears
 * every {@link DEV_SWITCHES} entry with it.
 */
export function setDevMode(on: boolean): void {
  try {
    if (on) {
      localStorage.setItem(KEY, '1');
    } else {
      const paidAbWasOn = localStorage.getItem(DEV_FLAG_VOICE_THINKING_AB) === '1';
      localStorage.removeItem(KEY);
      for (const key of DEV_SWITCHES) localStorage.removeItem(key);
      if (paidAbWasOn) noteVoiceAbOff();
      turnPersonalInterfaceOff();
    }
  } catch (err) {
    console.warn('[devMode] failed to persist dev mode flag:', err);
  }
  try {
    window.dispatchEvent(new CustomEvent(EVENT));
  } catch (err) {
    console.warn('[devMode] failed to dispatch change event:', err);
  }
}

/**
 * The personal interface (open interface prep, lot 6) is a switch of the
 * Developer page too, but main keeps it, not localStorage. It goes off with
 * the mode like the others: a setting left on behind a hidden page would be
 * one the person can no longer see. Fire-and-forget; a refusal is logged.
 */
function turnPersonalInterfaceOff(): void {
  try {
    const pending = window.mnemo.customInterface?.set?.({ enabled: false });
    void pending?.then(
      (r) => { if (r && !r.success) console.warn('[devMode] the personal interface was not turned off:', r.error); },
      (err: unknown) => { console.warn('[devMode] the personal interface was not turned off:', err); },
    );
  } catch (err) {
    console.warn('[devMode] the personal interface was not turned off:', err);
  }
}

/** The journal says when the paid A/B stopped, as its own toggle does on the Developer page. */
function noteVoiceAbOff(): void {
  try {
    window.mnemo.logs?.note?.('[voice] A/B with and without reasoning switched OFF (developer mode turned off)');
  } catch (err) {
    console.warn('[devMode] the voice A/B stop was not written to the journal:', err);
  }
}

/** Live dev-mode flag: re-renders the caller whenever dev mode is toggled anywhere. */
export function useDevMode(): boolean {
  const [on, setOn] = useState<boolean>(isDevMode);
  useEffect(() => {
    const handler = () => setOn(isDevMode());
    window.addEventListener(EVENT, handler);
    window.addEventListener('storage', handler); // cross-window changes
    return () => {
      window.removeEventListener(EVENT, handler);
      window.removeEventListener('storage', handler);
    };
  }, []);
  return on;
}

// ── Generic dev flags (individual demo toggles, controlled from the Developer
//    settings page and read live elsewhere, e.g. the wallet) ──────────────────

export function getDevFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch (err) {
    console.warn('[devMode] failed to read dev flag:', key, err);
    return false;
  }
}

/** Set a dev flag and notify every listener in this window (same EVENT bus). */
export function setDevFlag(key: string, on: boolean): void {
  try {
    if (on) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch (err) {
    console.warn('[devMode] failed to persist dev flag:', key, err);
  }
  try {
    window.dispatchEvent(new CustomEvent(EVENT));
  } catch (err) {
    console.warn('[devMode] failed to dispatch change event:', err);
  }
}

/** Live dev flag: re-renders the caller whenever the flag (or dev mode) changes. */
export function useDevFlag(key: string): boolean {
  const [on, setOn] = useState<boolean>(() => getDevFlag(key));
  useEffect(() => {
    const handler = () => setOn(getDevFlag(key));
    window.addEventListener(EVENT, handler);
    window.addEventListener('storage', handler);
    return () => {
      window.removeEventListener(EVENT, handler);
      window.removeEventListener('storage', handler);
    };
  }, [key]);
  return on;
}

// ── Dev VALUES (a dev flag that carries a choice rather than a yes/no) ────────
// Same key space, same event bus, same localStorage — a flag is just a value
// that happens to be '1'. Split out because a selector needs to say WHICH.

/** Read a dev value. Absent, unreadable, or empty → `''`. */
export function getDevValue(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch (err) {
    console.warn('[devMode] failed to read dev value:', key, err);
    return '';
  }
}

/** Set a dev value (empty string clears it) and notify this window's listeners. */
export function setDevValue(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch (err) {
    console.warn('[devMode] failed to persist dev value:', key, err);
  }
  try {
    window.dispatchEvent(new CustomEvent(EVENT));
  } catch (err) {
    console.warn('[devMode] failed to dispatch change event:', err);
  }
}

/** Live dev value: re-renders the caller whenever it (or dev mode) changes. */
export function useDevValue(key: string): string {
  const [value, setValue] = useState<string>(() => getDevValue(key));
  useEffect(() => {
    const handler = () => setValue(getDevValue(key));
    window.addEventListener(EVENT, handler);
    window.addEventListener('storage', handler);
    return () => {
      window.removeEventListener(EVENT, handler);
      window.removeEventListener('storage', handler);
    };
  }, [key]);
  return value;
}
