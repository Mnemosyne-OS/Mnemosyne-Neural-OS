// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notificationPrefs — the one home for "which alert channels are on".
 *
 * These switches were scattered or absent: the agent-arrival sound lived in its
 * own key next to the card that read it, and the reminder's OS toast and
 * taskbar flash had no switch at all — they fired for everyone, always, with no
 * way to say no short of turning the reminder off.
 *
 * 🚨 WHAT IS DELIBERATELY NOT HERE: the on-screen alert itself. Doc 96 settles
 * it — the four reminder channels are UNEQUAL. The visual alert on the canvas
 * may not fail and may not be switched off; the chime, the OS toast and the
 * taskbar flash may each be missing, and none of them may ever be the only one.
 * Making the visual optional would let someone build a reminder that cannot
 * remind, which is worse than having no reminder. So the page has three
 * switches, not four, and it says why.
 *
 * 🎭 A VALUE IT CANNOT TRUST IS THE DEFAULT, AND EVERY DEFAULT IS ON. This is
 * localStorage: another build, another window, or a person with devtools open
 * can have written anything into it. Falling back to OFF would silently remove
 * a channel nobody asked to remove — the failure mode that makes an alert
 * system untrustworthy.
 *
 * ⚠️ PER MACHINE, not per vault. It rides in localStorage like the ring
 * defaults and the pin offer, so a second machine starts at the defaults rather
 * than inheriting a choice made elsewhere.
 *
 * @module lib/notificationPrefs
 */
import { useSyncExternalStore } from 'react';
import { DEFAULT_RING, isRingId, type RingId } from '../components/widgets/todo/todoShared';

export interface NotificationPrefs {
  /** The short figure played when an agent files tasks into the backlog. */
  agentArrivalSound: boolean;
  /**
   * WHICH figure. One of the five the reminders already use — an arrival with
   * its own private palette would be a second set of sounds to maintain and a
   * second set of names to translate.
   */
  agentArrivalRing: RingId;
  /** The desktop toast a due reminder raises. */
  alarmOsToast: boolean;
  /** The taskbar/dock flash while a reminder is ringing. */
  alarmTaskbarFlash: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  agentArrivalSound: true,
  agentArrivalRing:  DEFAULT_RING,
  alarmOsToast:      true,
  alarmTaskbarFlash: true,
};

const KEY = 'mnemo_notification_prefs';

/** Announced so a mounted alarm engine obeys a switch flipped in Settings
 *  without a reload — the same shape as the other `mnemo:*-changed` events. */
export const NOTIFICATION_PREFS_EVENT = 'mnemo:notification-prefs-changed';

/**
 * The snapshot React reads.
 *
 * 🚨 It is CACHED on purpose. `useSyncExternalStore` compares snapshots by
 * reference, so parsing localStorage on every call would hand it a new object
 * every render and spin forever.
 */
let cached: NotificationPrefs | null = null;

/** Reads one boolean field, treating anything that is not `false` as on. */
function flag(raw: Record<string, unknown>, key: keyof NotificationPrefs): boolean {
  return raw[key] === false ? false : true;
}

export function readNotificationPrefs(): NotificationPrefs {
  if (cached) return cached;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) { cached = DEFAULT_NOTIFICATION_PREFS; return cached; }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') { cached = DEFAULT_NOTIFICATION_PREFS; return cached; }
    const o = parsed as Record<string, unknown>;
    cached = {
      agentArrivalSound: flag(o, 'agentArrivalSound'),
      // 🎭 A ring id nobody ships is not a sound: an unknown value becomes the
      // default rather than being handed to the player, which would either
      // fall back silently or say nothing at all.
      agentArrivalRing:  isRingId(o['agentArrivalRing']) ? o['agentArrivalRing'] : DEFAULT_RING,
      alarmOsToast:      flag(o, 'alarmOsToast'),
      alarmTaskbarFlash: flag(o, 'alarmTaskbarFlash'),
    };
    return cached;
  } catch (err) {
    console.warn('[NotificationPrefs] stored preferences unreadable:', err);
    cached = DEFAULT_NOTIFICATION_PREFS;
    return cached;
  }
}

/**
 * Flips one switch and tells everyone.
 *
 * The cache is replaced BEFORE the event fires, so a listener that reads
 * during the notification sees the new value rather than the one it just
 * replaced. Failing to persist costs the choice its memory and nothing else,
 * so it never throws — but the in-memory value still changes, because the
 * human's click has to do something on screen either way.
 */
export function writeNotificationPref<K extends keyof NotificationPrefs>(
  key: K, value: NotificationPrefs[K],
): void {
  const next: NotificationPrefs = { ...readNotificationPrefs(), [key]: value };
  cached = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('[NotificationPrefs] could not store preferences:', err);
  }
  try {
    window.dispatchEvent(new CustomEvent(NOTIFICATION_PREFS_EVENT));
  } catch (err) {
    console.warn('[NotificationPrefs] could not announce the change:', err);
  }
}

function subscribe(fn: () => void): () => void {
  window.addEventListener(NOTIFICATION_PREFS_EVENT, fn);
  return () => { window.removeEventListener(NOTIFICATION_PREFS_EVENT, fn); };
}

/** The live preferences — re-renders when a switch is flipped anywhere. */
export function useNotificationPrefs(): NotificationPrefs {
  return useSyncExternalStore(subscribe, readNotificationPrefs);
}

/** Test seam — drops the cached snapshot between cases. */
export function resetNotificationPrefs(): void {
  cached = null;
}

// ── The desktop's own permission ─────────────────────────────────────────────

/**
 * Whether the desktop will show a toast at all.
 *
 * 🎭 THREE STATES, NOT TWO. `denied` means the OS refuses and our switch cannot
 * help; `default` means nobody has been asked yet; `granted` means it works.
 * Collapsing the last two into "off" would tell someone their notifications are
 * broken when nothing has gone wrong, and `unsupported` is a fourth answer for
 * an environment with no Notification API — never guessed as a refusal.
 */
export type OsNotificationState = 'granted' | 'denied' | 'default' | 'unsupported';

export function readOsNotificationState(): OsNotificationState {
  try {
    if (typeof Notification === 'undefined') return 'unsupported';
    const p = Notification.permission;
    return p === 'granted' || p === 'denied' ? p : 'default';
  } catch (err) {
    console.warn('[NotificationPrefs] could not read the desktop permission:', err);
    return 'unsupported';
  }
}

// ── Who may make a sound on their own right now ──────────────────────────────

/**
 * Whether the orb's conversation is open on the canvas (doc 154 lot 3).
 *
 * Kept here, a module already in the canvas's boot graph, so the canvas can
 * say it without pulling anything new into that graph. Read by whatever wants
 * to speak UNASKED (the morning briefing): it waits for the conversation to
 * close rather than talking over it.
 */
let orbOpen = false;

/** The canvas says whether the orb's conversation is open. */
export function setOrbConversationOpen(open: boolean): void {
  orbOpen = open;
}

/** True while the orb's conversation is open. */
export function orbConversationOpen(): boolean {
  return orbOpen;
}

/**
 * Until when the app keeps quiet (doc 154 lot 4): epoch ms, or null.
 *
 * Set by the « do not disturb » engine on the canvas while an appointment is
 * under way, and read where a SOUND starts (todoChime) and where the app would
 * speak UNASKED (the briefing). Kept here for the same reason as the orb's
 * flag: this module is already in the canvas's boot graph, so the chimes can
 * read it without pulling the engine's chunk into that graph.
 *
 * ⛔ Nothing VISUAL reads it: the alert rail, the cards, the pulse and the
 * taskbar flash stay (doc 96: the visual alert may not fail).
 */
let quietUntilMs: number | null = null;

/** The engine says until when the app keeps quiet (null = it does not). */
export function setQuietUntil(until: number | null): void {
  const next = until !== null && Number.isFinite(until) ? until : null;
  quietUntilMs = next;
}

/** Until when the app keeps quiet, or null. */
export function quietUntil(): number | null {
  return quietUntilMs;
}

/** True while the app keeps quiet. Past its end, it no longer does, even before the engine's next tick. */
export function isQuietNow(now: number = Date.now()): boolean {
  return quietUntilMs !== null && now < quietUntilMs;
}

/**
 * Every window follows the quiet window main holds (doc 154 lot 4).
 *
 * Only the primary window COMPUTES it (the engine on its canvas); main passes
 * it on to every window (`daily:quietChanged`), and a window that opens in the
 * middle of a meeting asks once (`daily:getQuiet`). Without this a To-do on a
 * second display would cheer through the meeting.
 *
 * Started when this module loads — it is in the boot graph of every window
 * that can make a sound, because todoChime reads it — and idempotent.
 */
let followingMain: (() => void) | null = null;

export function followQuietFromMain(): void {
  if (followingMain) return;
  try {
    const daily = (window as unknown as { mnemo?: { daily?: Window['mnemo']['daily'] } }).mnemo?.daily;
    if (!daily?.onQuietChanged) return;
    followingMain = daily.onQuietChanged((state) => setQuietUntil(state?.until ?? null));
    void daily.getQuiet().then(
      (res) => { if (res?.success && res.data) setQuietUntil(res.data.until); },
      (err: unknown) => { console.warn('[NotificationPrefs] quiet window unreadable:', err); },
    );
  } catch (err) {
    console.warn('[NotificationPrefs] cannot follow the quiet window:', err);
  }
}

/** Test seam: stop following, so a test can start again and capture the listener. */
export function resetQuietFollow(): void {
  followingMain?.();
  followingMain = null;
}

followQuietFromMain();
