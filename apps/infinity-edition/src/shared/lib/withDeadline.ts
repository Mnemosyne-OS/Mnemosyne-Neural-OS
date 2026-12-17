// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * withDeadline — race one awaited leg against a ceiling, and always clear the
 * timer.
 *
 * Rule 9 says every async call needs a safety timeout, so this shape appeared
 * independently in `main/dream/`, `main/nocturnal/` and `main/web/`. Three
 * copies of a race is three chances for one of them to forget the `.finally`,
 * and a forgotten one leaks a timer per call for the life of the process.
 *
 * ⚠️ `main/web/webSearch.ts` deliberately does NOT use this. Its 20-second cap
 * is being replaced by an INACTIVITY watchdog (decision D2 in
 * QUALITY_SWEEP_DECISIONS.md — a total ceiling kills work that is still
 * advancing, the lesson of `idle-timeout-not-total-for-downloads`), so its race
 * disappears rather than moves. Folding it in here first would be work done
 * twice.
 *
 * @module lib/withDeadline
 */

/**
 * Rejects with `onExhausted` (or a default) when there is no time left to
 * spend, rejects with a timeout after `ms`, and otherwise settles as `work`
 * does.
 *
 * 🚨 The guard promise is handed to `Promise.race`, which attaches handlers to
 * BOTH sides — so neither the loser's rejection nor the guard's can become an
 * unhandled rejection. The `.finally` is RETURNED, never left dangling: a
 * dangling one is a second promise nobody awaits, which is how an honest
 * failure ends up logged twice (doc 86 §18).
 *
 * @param label   Named in both messages — a caller reading a log should not
 *                have to guess which of its awaits gave up.
 * @param ms      The ceiling. Non-finite or ≤ 0 means the budget is already
 *                spent, which is a REFUSAL and not a zero-length wait.
 * @param work    The leg being raced.
 * @param onExhausted Message for the spent-budget case, when the caller has a
 *                more precise sentence than the default.
 */
export function withDeadline<T>(
  label: string,
  ms: number,
  work: Promise<T>,
  onExhausted?: string,
): Promise<T> {
  if (!Number.isFinite(ms) || ms <= 0) {
    return Promise.reject(new Error(onExhausted ?? `${label} skipped — no time left on the ceiling`));
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const guard = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)),
      ms,
    );
  });
  return Promise.race([work, guard]).finally(() => { if (timer) clearTimeout(timer); });
}
