// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The live network map's derivations (doc 284 §12.4): which hosts light, in
 * what colour, and what left since the internet was cut.
 */
import { describe, it, expect } from 'vitest';
import { buildLiveMap, cutTally, isLocalNetworkHost, lineKey, lineTone, ringPoint } from './egressLiveMap';
import { egressHost, egressLine, egressScreen } from './egressFixtures';

describe('isLocalNetworkHost', () => {
  it('knows the private ranges and the local names', () => {
    for (const h of ['10.0.0.4', '172.16.1.1', '172.31.255.1', '192.168.1.20', '169.254.3.3', 'nas.local', 'box.lan', 'pi.home.arpa', 'fe80::1', '[fd12::3]']) {
      expect(isLocalNetworkHost(h), h).toBe(true);
    }
  });

  it('sends the internet and the tailnet to the internet', () => {
    for (const h of ['8.8.8.8', '172.32.0.1', '100.64.0.1', 'pc.tail1234.ts.net', 'api.openai.com', '2001:db8::1', 'local.example.com']) {
      expect(isLocalNetworkHost(h), h).toBe(false);
    }
  });
});

describe('lineTone', () => {
  const none = new Set<string>();
  it('says refused first, then local, chosen, undeclared, declared', () => {
    expect(lineTone(egressLine({ blocked: true, host: '192.168.1.2' }), none)).toBe('blocked');
    expect(lineTone(egressLine({ host: '192.168.1.2', reason: null }), none)).toBe('local');
    expect(lineTone(egressLine({ host: 'imap.mine.org', reason: null }), new Set(['imap.mine.org']))).toBe('chosen');
    expect(lineTone(egressLine({ reason: null }), none)).toBe('unexpected');
    expect(lineTone(egressLine(), none)).toBe('declared');
  });
});

describe('buildLiveMap', () => {
  const a1 = egressLine({ host: 'b.example', at: '2026-12-10T10:00:00.000Z' });
  const a2 = egressLine({ host: 'b.example', at: '2026-12-10T10:05:00.000Z', blocked: true, status: null });
  const c1 = egressLine({ host: 'a.example', at: '2026-12-10T10:01:00.000Z', count: 5 });

  it('one point per host, coloured by what last went there, a burst counted for what it stands for', () => {
    const map = buildLiveMap(egressScreen({ entries: [a1, c1, a2] }), null);
    expect(map.hosts.map((h) => h.host)).toEqual(['a.example', 'b.example']);
    expect(map.hosts[1]?.tone).toBe('blocked');
    expect(map.hosts[1]?.requests).toBe(2);
    expect(map.hosts[0]?.requests).toBe(5);
    expect(map.requests).toBe(7);
  });

  it('takes the newest line by its date, not by its place in the file', () => {
    // Written in the order the requests ENDED: the blocked one first.
    const map = buildLiveMap(egressScreen({ entries: [a2, a1] }), null);
    expect(map.hosts[0]?.tone).toBe('blocked');
    expect(map.hosts[0]?.newestKey).toBe(lineKey(a2));
  });

  it('lights nothing on the first read, then only the hosts with a line not seen before', () => {
    const first = buildLiveMap(egressScreen({ entries: [a1, c1] }), null);
    expect(first.hosts.every((h) => !h.fresh)).toBe(true);
    const next = buildLiveMap(egressScreen({ entries: [a1, c1, a2] }), first.keys);
    expect(next.hosts.find((h) => h.host === 'b.example')?.fresh).toBe(true);
    expect(next.hosts.find((h) => h.host === 'a.example')?.fresh).toBe(false);
  });

  it('draws the most recent hosts and counts the rest', () => {
    const entries = Array.from({ length: 5 }, (_, i) => egressLine({ host: `h${i}.example`, at: `2026-12-10T10:0${i}:00.000Z` }));
    const map = buildLiveMap(egressScreen({ entries }), null, 3);
    expect(map.hosts.map((h) => h.host)).toEqual(['h2.example', 'h3.example', 'h4.example']);
    expect(map.hidden).toBe(2);
  });

  it('marks an address the person chose', () => {
    const line = egressLine({ host: 'imap.mine.org', reason: null });
    const map = buildLiveMap(egressScreen({ entries: [line], overview: { personChosen: [egressHost({ host: 'imap.mine.org' })] } }), null);
    expect(map.hosts[0]?.tone).toBe('chosen');
  });
});

describe('cutTally', () => {
  const since = '2026-12-10T10:00:00.000Z';
  const before = egressLine({ at: '2026-12-10T09:59:00.000Z' });
  const leftAfter = egressLine({ at: '2026-12-10T10:01:00.000Z' });
  const refused = egressLine({ at: '2026-12-10T10:02:00.000Z', blocked: true, count: 3 });

  it('counts what left and what was refused after the cut, nothing before it', () => {
    const tally = cutTally(egressScreen({ entries: [before, leftAfter, refused], overview: { since: '2026-12-10T09:00:00.000Z' } }), since);
    expect(tally).toEqual({ left: 1, refused: 3, complete: true });
  });

  it('says the counts are a floor when the window starts after the cut', () => {
    const tally = cutTally(egressScreen({ entries: [leftAfter], overview: { since: '2026-12-10T10:00:30.000Z' } }), since);
    expect(tally.complete).toBe(false);
  });

  it('says the counts are a floor when the read kept only the newest lines', () => {
    const tally = cutTally(egressScreen({ entries: [leftAfter], overview: { since: '2026-12-10T09:00:00.000Z', total: 900 } }), since);
    expect(tally.complete).toBe(false);
  });
});

describe('ringPoint', () => {
  it('puts the first host at the top', () => {
    const p = ringPoint(0, 4, 100, 50, 80, 40);
    expect(p.x).toBeCloseTo(100);
    expect(p.y).toBeCloseTo(10);
  });
});
