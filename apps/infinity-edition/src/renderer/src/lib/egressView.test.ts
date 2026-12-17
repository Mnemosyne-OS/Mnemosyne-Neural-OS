// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * What the network journal's screen derives from one read (doc 284 §12.4).
 */
import { describe, it, expect } from 'vitest';
import { bodyKept, filterCounts, hostsOf, lineOutcome, newestFirst } from './egressView';
import { egressHost, egressLine, egressScreen } from './egressFixtures';

describe('egressView', () => {
  it('counts lines under « all » and hosts under every other filter', () => {
    const data = egressScreen({
      entries: [egressLine(), egressLine(), egressLine()],
      overview: {
        undeclared: [egressHost({ host: 'a.example' }), egressHost({ host: 'b.example' })],
        personChosen: [egressHost({ host: 'imap.example' })],
        blocked: [],
        founderOnly: [egressHost({ host: 'api.github.com' })],
      },
    });
    expect(filterCounts(data)).toEqual({ all: 3, unexpected: 2, chosen: 1, blocked: 0, founder: 1 });
    expect(hostsOf(data, 'unexpected').map((h) => h.host)).toEqual(['a.example', 'b.example']);
    expect(hostsOf(data, 'chosen').map((h) => h.host)).toEqual(['imap.example']);
    expect(hostsOf(data, 'blocked')).toEqual([]);
    expect(hostsOf(data, 'founder').map((h) => h.host)).toEqual(['api.github.com']);
  });

  it('says a refusal before a status, and nothing for a line that carries neither', () => {
    // A refused request carries no status: the strict mode stopped it before it left.
    expect(lineOutcome(egressLine({ blocked: true, status: null, error: 'EgressBlockedError' }))).toEqual({ kind: 'blocked' });
    expect(lineOutcome(egressLine({ status: 404 }))).toEqual({ kind: 'status', status: 404 });
    expect(lineOutcome(egressLine({ status: null, error: 'AbortError' }))).toEqual({ kind: 'error', error: 'AbortError' });
    // A mail connection that ended well: no status, no error.
    expect(lineOutcome(egressLine({ via: 'socket', status: null, error: null }))).toEqual({ kind: 'none' });
  });

  it('lists the newest line first without touching what was read', () => {
    const read = [egressLine({ at: '2026-12-07T09:00:00.000Z' }), egressLine({ at: '2026-12-07T10:00:00.000Z' })];
    expect(newestFirst(read).map((l) => l.at)).toEqual(['2026-12-07T10:00:00.000Z', '2026-12-07T09:00:00.000Z']);
    expect(read[0]?.at).toBe('2026-12-07T09:00:00.000Z');
  });

  it('opens a body only when the inspection mode holds this very hash', () => {
    const kept = new Set(['aa11']);
    expect(bodyKept(egressLine({ bodySha256: 'aa11' }), kept)).toBe(true);
    expect(bodyKept(egressLine({ bodySha256: 'bb22' }), kept)).toBe(false);
    expect(bodyKept(egressLine({ bodySha256: null }), kept)).toBe(false);
  });
});
