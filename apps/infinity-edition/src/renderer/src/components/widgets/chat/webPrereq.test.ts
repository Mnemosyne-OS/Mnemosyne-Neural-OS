// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * webPrereq — the verdicts, and the two silences that matter: a Jina user must
 * never hear about Docker, and an unanswered probe must never become an outage.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  interpretWebPrereq,
  isStartable,
  shouldWarn,
  probeSearxngStatus,
  invalidateWebPrereqCache,
  type SearxngStatus,
} from './webPrereq';

const ready: SearxngStatus = { docker: 'ready', container: 'running' };

describe('interpretWebPrereq', () => {
  it('docker up and container running → ok', () => {
    expect(interpretWebPrereq({ provider: 'searxng', status: ready })).toBe('ok');
  });

  it('separates "no docker installed" from "daemon down" — different fixes', () => {
    // One means installing a program; the other means clicking Start on one that
    // is already there. Collapsing them sends the user on the wrong errand.
    expect(interpretWebPrereq({ provider: 'searxng', status: { docker: 'no-cli', container: 'absent' } }))
      .toBe('docker-missing');
    expect(interpretWebPrereq({ provider: 'searxng', status: { docker: 'no-daemon', container: 'absent' } }))
      .toBe('docker-stopped');
  });

  it('an absent or stopped container is the one case we can fix from here', () => {
    for (const container of ['absent', 'stopped'] as const) {
      const v = interpretWebPrereq({ provider: 'searxng', status: { docker: 'ready', container } });
      expect(v).toBe('container-stopped');
      expect(isStartable(v)).toBe(true);
    }
    expect(isStartable('docker-stopped')).toBe(false);
  });

  it('never mentions Docker to a Jina user — its only prerequisite is the key', () => {
    expect(interpretWebPrereq({ provider: 'jina', status: null })).toBe('ok');
    expect(interpretWebPrereq({ provider: 'jina', status: { docker: 'no-cli', container: 'absent' } })).toBe('ok');
  });

  it('an unread probe is unknown, and unknown never warns', () => {
    // The lie this prevents: "Docker is not running", asserted because `docker
    // info` timed out on a busy machine.
    const v = interpretWebPrereq({ provider: 'searxng', status: null });
    expect(v).toBe('unknown');
    expect(shouldWarn(v)).toBe(false);
    expect(shouldWarn('ok')).toBe(false);
    for (const w of ['docker-missing', 'docker-stopped', 'container-stopped'] as const) {
      expect(shouldWarn(w)).toBe(true);
    }
  });

  it('Hermes: only a MEASURED absence warns, and never about Docker', () => {
    expect(interpretWebPrereq({ provider: 'hermes', status: null, hermesInstalled: false })).toBe('hermes-missing');
    expect(shouldWarn('hermes-missing')).toBe(true);
    expect(isStartable('hermes-missing')).toBe(false);
    expect(interpretWebPrereq({ provider: 'hermes', status: { docker: 'no-cli', container: 'absent' }, hermesInstalled: true })).toBe('ok');
    const unread = interpretWebPrereq({ provider: 'hermes', status: null, hermesInstalled: null });
    expect(unread).toBe('unknown');
    expect(shouldWarn(unread)).toBe(false);
  });

  it('says nothing about a provider it does not know', () => {
    expect(interpretWebPrereq({ provider: null, status: null })).toBe('ok');
  });
});

describe('probeSearxngStatus', () => {
  const searxngStatus = vi.fn();

  beforeEach(() => {
    invalidateWebPrereqCache();
    searxngStatus.mockReset();
    (window as unknown as { mnemo: unknown }).mnemo = { web: { searxngStatus } };
  });

  it('shells out at most once per TTL — docker info is not free', () => {
    searxngStatus.mockResolvedValue({ success: true, data: ready });
    let now = 1_000;
    return probeSearxngStatus(() => now)
      .then(async first => {
        expect(first).toEqual(ready);
        now += 5_000;
        expect(await probeSearxngStatus(() => now)).toEqual(ready);
        expect(searxngStatus).toHaveBeenCalledTimes(1);
        // …and probes again once the window has passed.
        now += 20_000;
        await probeSearxngStatus(() => now);
        expect(searxngStatus).toHaveBeenCalledTimes(2);
      });
  });

  it('concurrent callers share one in-flight probe', async () => {
    searxngStatus.mockResolvedValue({ success: true, data: ready });
    const [a, b] = await Promise.all([probeSearxngStatus(), probeSearxngStatus()]);
    expect(a).toEqual(ready);
    expect(b).toEqual(ready);
    expect(searxngStatus).toHaveBeenCalledTimes(1);
  });

  it('a rejected or unsuccessful probe yields null, never a made-up status', () => {
    searxngStatus.mockRejectedValue(new Error('spawn docker ENOENT'));
    return probeSearxngStatus().then(async v => {
      expect(v).toBeNull();
      invalidateWebPrereqCache();
      searxngStatus.mockResolvedValue({ success: false, error: 'nope' });
      expect(await probeSearxngStatus()).toBeNull();
    });
  });

  it('invalidation forces the next caller to re-probe', async () => {
    searxngStatus.mockResolvedValue({ success: true, data: ready });
    await probeSearxngStatus();
    invalidateWebPrereqCache();
    await probeSearxngStatus();
    expect(searxngStatus).toHaveBeenCalledTimes(2);
  });
});
