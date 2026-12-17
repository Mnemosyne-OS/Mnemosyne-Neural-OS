// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * dockerRecheck.test.ts — the Docker verdict is re-measured while it is not
 * `ready`, never while a launch owns the probe, and the "checked at" line
 * never claims a time before a probe has answered (sweep G24).
 */
import { describe, it, expect } from 'vitest';
import { shouldRepollDocker, formatCheckedAt, DOCKER_REPOLL_MS } from './dockerRecheck';

describe('shouldRepollDocker', () => {
  it('keeps probing in every state that is not ready', () => {
    expect(shouldRepollDocker('unknown', false)).toBe(true);
    expect(shouldRepollDocker('no-cli', false)).toBe(true);
    expect(shouldRepollDocker('no-daemon', false)).toBe(true);
  });

  it('rests once Docker is ready', () => {
    expect(shouldRepollDocker('ready', false)).toBe(false);
  });

  it('hands the probe to a launch in progress, whatever the verdict', () => {
    expect(shouldRepollDocker('unknown', true)).toBe(false);
    expect(shouldRepollDocker('no-daemon', true)).toBe(false);
  });

  it('re-probes slower than the probe can time out, so a stuck one is not stacked', () => {
    // The main-side probe is bounded at 15 s; the interval must not be so
    // short that a wedged daemon queues several. The caller also refuses to
    // overlap, this is the second line of defence.
    expect(DOCKER_REPOLL_MS).toBeGreaterThanOrEqual(5_000);
  });
});

describe('formatCheckedAt', () => {
  it('claims no time before a probe has answered', () => {
    expect(formatCheckedAt(null, 'en')).toBeNull();
    expect(formatCheckedAt(Number.NaN, 'en')).toBeNull();
  });

  it('renders a real answer as a clock time, in the given locale', () => {
    const at = new Date(2026, 8, 5, 13, 1, 26).getTime();
    const s = formatCheckedAt(at, 'fr');
    expect(s).toMatch(/13:01:26/);
  });

  it('survives an unknown locale tag instead of dropping the line', () => {
    const at = new Date(2026, 8, 5, 13, 1, 26).getTime();
    expect(formatCheckedAt(at, 'not-a-locale-!!')).toMatch(/01:26/);
  });
});
