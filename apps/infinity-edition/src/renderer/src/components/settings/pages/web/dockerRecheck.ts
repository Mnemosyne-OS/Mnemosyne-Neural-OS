// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * dockerRecheck.ts — when the Docker verdict on the Web settings page is
 * allowed to go stale, and when it must be measured again (sweep G24).
 *
 * The probe used to run once, on mount. A human who opened the page, read
 * "Docker is not running", started Docker Desktop and came back to the same
 * page saw the old verdict forever: the screen showed a measurement from
 * the instant of mount as if it were live. Two remedies travel together —
 * a periodic re-probe while the verdict is not `ready`, and a button that
 * re-probes on demand — plus the time of the last answer, so a stale
 * verdict is at least DATED even if the periodic probe stops.
 *
 * Pure module: no React, so Fast Refresh keeps its boundary and the rules
 * are testable without a DOM.
 */

/** Docker verdicts the status probe can return, plus the pre-answer state. */
export type DockerVerdict = 'unknown' | 'no-cli' | 'no-daemon' | 'ready';

/**
 * Interval between automatic re-probes while the verdict is not `ready`.
 * The probe itself is bounded at 15 s main-side (`searxngContainer.ts`), so
 * two probes can overlap — the caller must refuse to start one while one is
 * in flight. 10 s is a choice, not a measurement: with Docker Desktop
 * running, `docker info` answers in under half a second on this machine.
 */
export const DOCKER_REPOLL_MS = 10_000;

/**
 * Whether the page should keep re-probing on its own.
 *
 * - `ready` is a resting state: nothing to wait for, no timer (the human has
 *   the button if Docker goes away under them).
 * - a launch in progress (`busy`) owns the probe — its own end re-probes.
 * - everything else (`unknown`, `no-cli`, `no-daemon`) is a state the human
 *   is probably trying to change right now, so the screen must notice.
 */
export function shouldRepollDocker(docker: DockerVerdict, busy: boolean): boolean {
  if (busy) return false;
  return docker !== 'ready';
}

/**
 * The clock time of the last ANSWERED probe, for the "checked at" line.
 * `null` stays `null`: before any probe has answered there is no time to
 * claim, and a failed probe must not refresh the stamp of a good one.
 */
export function formatCheckedAt(checkedAt: number | null, locale: string): string | null {
  if (checkedAt === null || !Number.isFinite(checkedAt)) return null;
  try {
    return new Date(checkedAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    // An unknown locale tag throws RangeError; the time is still real.
    return new Date(checkedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
}
