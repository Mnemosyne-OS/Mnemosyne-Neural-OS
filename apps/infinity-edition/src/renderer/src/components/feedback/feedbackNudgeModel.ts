// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * feedbackNudgeModel — when the app is allowed to ask what you think of it.
 *
 * Asking is cheap for us and never free for the person asked, so the whole
 * decision lives here, pure, held by tests rather than by a careful reader of a
 * component. Four rules:
 *
 *  1. **Once.** Sent, or closed, and it is gone for good. There is no "remind me
 *     later", because a nudge that comes back is a nag with a schedule.
 *  2. **Never to someone who bought a licence.** They already voted with money,
 *     and the ask retires permanently the moment a licence is seen.
 *  3. **Not to someone who just arrived.** An opinion needs something to be an
 *     opinion about: several launches AND several days.
 *  4. **Never during onboarding**, which is the caller's job (the nudge is only
 *     mounted past it).
 *
 * ⚠️ AN UNKNOWN LICENCE VERDICT DOES NOT HOLD THE NUDGE BACK. `readLicenseVerdict`
 * has three states and the third means "nobody has checked yet", which is the
 * COMMON state: the verdict is only written once the wallet widget has resolved
 * one, and most people never open it. Waiting for a definitive `inactive` would
 * mean the nudge never appears for almost everyone. The cost of the other
 * direction is bounded and small: a licence holder who never opened their wallet
 * sees the ask once, and it retires the moment the verdict lands.
 *
 * @module components/feedback/feedbackNudgeModel
 */

/** Set once the nudge is done, either way. Read before anything else. */
export const NUDGE_RETIRED_KEY = 'mnemo:feedback_nudge_retired';
/** First time the app ran with the nudge in it (ISO). */
export const NUDGE_FIRST_SEEN_KEY = 'mnemo:feedback_nudge_first_seen';
/** How many times the app has started since then. */
export const NUDGE_LAUNCHES_KEY = 'mnemo:feedback_nudge_launches';

/** Launches before the ask is earned. Three is "this is part of my week". */
export const MIN_LAUNCHES = 3;
/** And days, so three launches in one afternoon do not unlock it. */
export const MIN_AGE_MS = 2 * 24 * 60 * 60 * 1000;

/** The three states of `readLicenseVerdict`. */
export type LicenseVerdict = 'active' | 'inactive' | 'unknown';

export interface NudgeState {
  retired: boolean;
  verdict: LicenseVerdict;
  /** ISO stamp of the first launch that counted, or null on the very first one. */
  firstSeenAt: string | null;
  launches: number;
  nowMs: number;
}

export interface NudgeDecision {
  show: boolean;
  /**
   * Write the retirement flag now, without showing anything. True only for a
   * licence holder: everything else that hides the nudge is a "not yet".
   */
  retire: boolean;
  /** Why, in one word. Read by tests and by the dev panel, never by a user. */
  reason: 'retired' | 'licensed' | 'too-new' | 'too-few-launches' | 'show';
}

export function decideNudge(state: NudgeState): NudgeDecision {
  if (state.retired) return { show: false, retire: false, reason: 'retired' };

  // A licence is the one condition that ends the ask rather than postponing it.
  if (state.verdict === 'active') return { show: false, retire: true, reason: 'licensed' };

  if (state.launches < MIN_LAUNCHES) {
    return { show: false, retire: false, reason: 'too-few-launches' };
  }

  // An unreadable or absent stamp is treated as "this is the first day", which
  // delays the ask rather than fabricating an age for an install nobody dated.
  const firstSeen = state.firstSeenAt ? Date.parse(state.firstSeenAt) : Number.NaN;
  if (!Number.isFinite(firstSeen)) return { show: false, retire: false, reason: 'too-new' };
  // A clock that went backwards reads as a negative age, which is also "too new".
  if (state.nowMs - firstSeen < MIN_AGE_MS) return { show: false, retire: false, reason: 'too-new' };

  return { show: true, retire: false, reason: 'show' };
}

// ── The three stored values, read and written defensively ────────────────────
// Storage throws outright in some contexts, and every one of these is a
// convenience: none of them may take the app down.

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function store(explicit?: Store | null): Store | null {
  if (explicit !== undefined) return explicit;
  return typeof localStorage === 'undefined' ? null : localStorage;
}

export function isRetired(s?: Store | null): boolean {
  try {
    return store(s)?.getItem(NUDGE_RETIRED_KEY) === '1';
  } catch (err) {
    console.error('[FeedbackNudge] retirement flag unreadable:', err);
    // Unreadable is not a retirement: the ask is shown once more rather than
    // silently disappearing for someone whose storage hiccupped.
    return false;
  }
}

export function retire(s?: Store | null): void {
  try {
    store(s)?.setItem(NUDGE_RETIRED_KEY, '1');
  } catch (err) {
    console.error('[FeedbackNudge] could not persist retirement:', err);
  }
}

/**
 * Count this launch and return what the decision needs.
 *
 * Called once per app start. The first call stamps the date, and that first
 * launch counts as one: an install is a launch.
 */
export function recordLaunch(nowIso: string, s?: Store | null): { firstSeenAt: string; launches: number } {
  const target = store(s);
  try {
    const existing = target?.getItem(NUDGE_FIRST_SEEN_KEY);
    const firstSeenAt = existing && Number.isFinite(Date.parse(existing)) ? existing : nowIso;
    if (firstSeenAt !== existing) target?.setItem(NUDGE_FIRST_SEEN_KEY, firstSeenAt);

    const raw = Number(target?.getItem(NUDGE_LAUNCHES_KEY));
    const launches = (Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0) + 1;
    target?.setItem(NUDGE_LAUNCHES_KEY, String(launches));
    return { firstSeenAt, launches };
  } catch (err) {
    console.error('[FeedbackNudge] launch count unavailable:', err);
    // Without storage the ask simply never earns its conditions, which is the
    // quiet direction.
    return { firstSeenAt: nowIso, launches: 1 };
  }
}

/** Where the community lives, and what a star costs (nothing). */
export const DISCORD_URL = 'https://mnemosyne-os.io/discord';
export const GITHUB_URL = 'https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS';

/**
 * Distance from the bottom, in px: clear of the canvas view controls (16 + 34)
 * and of the shell toasts (24 + ~85). Lives here, not in the component, so the
 * component file exports only a component (React Fast Refresh).
 */
export const BOTTOM_PX = 120;
