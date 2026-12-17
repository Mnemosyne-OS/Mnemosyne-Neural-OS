// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * bridgeExplorerModel.test.ts — the header's arithmetic and the order a
 * Type-A user relies on (doc 193 §2.4).
 */
import { describe, it, expect } from 'vitest';
import { applyView, facets, restoreView, localDay, DEFAULT_VIEW, type ExplorerView } from './bridgeExplorerModel';

const side = (vaultLabel: string | null, spine: string, label = 'text'): DreamBridgeSideView => ({
  id: 1, spine, state: vaultLabel ? 'resolved' : 'missing', vault: vaultLabel, vaultLabel, label, candidates: vaultLabel ? 1 : 0,
});

let n = 0;
function entry(o: Partial<DreamBridgeEntryView> = {}): DreamBridgeEntryView {
  n++;
  return {
    key: `k${String(n).padStart(3, '0')}`, a: side('NOTES', 'IDEATIONAL'), b: side('CODE', 'SOURCE_CODE'),
    resolution: 'resolved', sightings: 1, firstSeen: '2026-10-01', lastSeen: '2026-10-01',
    maxDbs: 0.002, cosine: 0.8, nearCopy: false, crossVault: true, ledgers: ['L'], status: 'new', optedOut: false, ...o,
  };
}

const v = (o: Partial<ExplorerView> = {}): ExplorerView => ({ ...DEFAULT_VIEW, ...o });

describe('applyView — counts add up', () => {
  const list = [
    entry({ status: 'dismissed' }),
    entry({ nearCopy: true, cosine: 0.99 }),
    entry({ nearCopy: true, cosine: 0.99, status: 'kept' }),   // a kept copy is the human's call: shown
    entry({ resolution: 'unresolved', a: side(null, 'X'), crossVault: false }),
    entry({ a: side('JOURNAL', 'REFLECTION', 'the sea') }),
    entry(),
    entry({ optedOut: true, a: side('FOUNDERS', 'BUG') }),
    entry({ optedOut: true, nearCopy: true, cosine: 0.99 }),          // one reason only: the switch, first
    entry({ optedOut: true, status: 'pinned', a: side('FOUNDERS', 'BUG') }), // pinned: the human's call, shown
  ];

  it('shown + every hidden reason = total, under any filter', () => {
    for (const view of [
      v(), v({ nearCopies: true }), v({ statuses: ['new'] }), v({ resolutions: ['resolved'] }),
      v({ scope: 'same' }), v({ vault: 'JOURNAL' }), v({ query: 'sea' }), v({ statuses: [] }),
      v({ optedOut: true }), v({ optedOut: true, nearCopies: true }), v({ vault: 'FOUNDERS' }),
    ]) {
      const r = applyView(list, view);
      expect(r.shown + r.hidden.dismissed + r.hidden.optedOut + r.hidden.nearCopy + r.hidden.filtered).toBe(r.total);
      expect(r.groups.reduce((s, g) => s + g.entries.length, 0)).toBe(r.shown);
    }
  });

  it('by default: dismissed, opted-out, near copies and unresolved pairs are hidden but counted', () => {
    const r = applyView(list, v());
    expect(r.hidden.dismissed).toBe(1);
    expect(r.hidden.optedOut).toBe(2);
    expect(r.hidden.nearCopy).toBe(1);
    expect(r.hidden.filtered).toBe(1);
    expect(r.shown).toBe(4);
  });

  it('a pinned bridge into a vault out of the dream stays shown; the tile brings back the rest', () => {
    expect(applyView(list, v()).visible.some((e) => e.optedOut && e.status === 'pinned')).toBe(true);
    const on = applyView(list, v({ optedOut: true }));
    expect(on.hidden.optedOut).toBe(0);
    expect(on.visible.filter((e) => e.optedOut)).toHaveLength(2);   // the near copy is still hidden as one
    expect(on.hidden.nearCopy).toBe(2);
  });

  it('a vault filter matches either side, including the unknown vault token', () => {
    expect(applyView(list, v({ vault: 'JOURNAL' })).shown).toBe(1);
    expect(applyView(list, v({ vault: '?', resolutions: ['resolved', 'inferred', 'unresolved'] })).shown).toBe(1);
  });

  it('search reads both memories', () => {
    expect(applyView(list, v({ query: 'SEA' })).visible.map((e) => e.a.label)).toEqual(['the sea']);
  });
});

describe('applyView — order', () => {
  it('pinned first, then the sort, descending', () => {
    const a = entry({ lastSeen: '2026-10-03' });
    const b = entry({ lastSeen: '2026-10-05' });
    const p = entry({ lastSeen: '2026-01-01', status: 'pinned' });
    expect(applyView([a, b, p], v()).visible.map((e) => e.key)).toEqual([p.key, b.key, a.key]);
    const c1 = entry({ cosine: 0.9 }), c2 = entry({ cosine: 0.7 });
    expect(applyView([c2, c1], v({ sort: 'cosine' })).visible.map((e) => e.key)).toEqual([c1.key, c2.key]);
  });

  it('groups by status in the fixed status order, and the flat list follows the groups', () => {
    const k = entry({ status: 'kept', lastSeen: '2026-12-01' });
    const s = entry({ status: 'seen', lastSeen: '2026-11-01' });
    const nw = entry({ status: 'new', lastSeen: '2026-10-01' });
    const r = applyView([k, s, nw], v({ group: 'status' }));
    expect(r.groups.map((g) => g.key)).toEqual(['new', 'seen', 'kept']);
    expect(r.visible.map((e) => e.key)).toEqual([nw.key, s.key, k.key]);
  });

  it('a vault pair is one group whatever the direction', () => {
    const x = entry({ a: side('A', 'X'), b: side('B', 'Y') });
    const y = entry({ a: side('B', 'Y'), b: side('A', 'X') });
    const r = applyView([x, y], v({ group: 'vaultPair' }));
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0]!.label).toBe('A ↔ B');
  });
});

describe('facets and restoreView', () => {
  it('facets lists every vault and spine once, sorted', () => {
    const f = facets([entry(), entry({ a: side('A', 'Z') })]);
    expect(f.vaults).toEqual(['A', 'CODE', 'NOTES']);
    expect(f.spines).toEqual(['IDEATIONAL', 'SOURCE_CODE', 'Z']);
  });

  it('a stored view keeps only what it recognises, and never the search', () => {
    const r = restoreView({ statuses: ['kept', 'deleted'], sort: 'random', group: 'day', query: 'old', scope: 'cross' });
    expect(r.statuses).toEqual(['kept']);
    expect(r.sort).toBe('lastSeen');
    expect(r.group).toBe('day');
    expect(r.query).toBe('');
    expect(r.scope).toBe('cross');
    expect(restoreView('garbage')).toEqual(DEFAULT_VIEW);
  });
});

describe('the day group is the local day', () => {
  // Two instants, one each side of UTC midnight: in any zone but UTC itself,
  // one of them falls on another local day than its UTC date.
  it('groups on the same calendar day the row prints', () => {
    for (const iso of ['2026-10-02T23:30:00Z', '2026-10-02T00:30:00Z']) {
      const e = entry({ lastSeen: iso });
      const d = new Date(iso);
      const expected = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      expect(applyView([e], v({ group: 'day' })).groups[0]!.key).toBe(expected);
      expect(localDay(iso)).toBe(expected);
    }
  });
});

describe('restoreView — the opted-out tile', () => {
  it('is off by default and keeps a stored boolean only', () => {
    expect(restoreView({}).optedOut).toBe(false);
    expect(restoreView({ optedOut: true }).optedOut).toBe(true);
    expect(restoreView({ optedOut: 'yes' }).optedOut).toBe(false);
  });
});
