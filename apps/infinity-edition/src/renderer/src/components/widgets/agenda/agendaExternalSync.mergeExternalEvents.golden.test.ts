// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mergeExternalEvents, pinned before it is split (CONVENTIONS §4.3).
 *
 * One file holding an ICS subscription's appointments and a CalDAV source's
 * (several calendars, one occurrence of a series, an unreadable resource) is
 * merged against scripted reads of each source. What is recorded: the counts,
 * the resulting events, whether the SAME file came back, and every warning
 * printed, in order.
 *
 * New ids come from `Date.now` and `Math.random`, both pinned per play.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi } from 'vitest';
import { join } from 'node:path';
import { mergeExternalEvents, externalSourceId } from './agendaExternalSync';
import type { AgendaData, AgendaEvent } from './agendaShared';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const NOW = 1_800_000_000_000;
const H = 3_600_000;
const FROM = NOW - 10 * 24 * H;
const TO = NOW + 30 * 24 * H;

type Source = Pick<CalendarSourceDTO, 'id' | 'kind'>;
const ICS: Source = { id: 's1', kind: 'ics' };
const DAV: Source = { id: 'c1', kind: 'caldav' };

const ics = (key: string, extra: Partial<ExternalEventDTO> = {}): ExternalEventDTO =>
  ({ uid: key, key, recurring: false, title: `T ${key}`, startAt: NOW + H, endAt: NOW + 2 * H, allDay: false, ...extra });
const dav = (uid: string, resource: string, extra: Partial<ExternalEventDTO> = {}): ExternalEventDTO =>
  ({ uid, key: uid, recurring: false, title: `T ${uid}`, startAt: NOW + H, endAt: NOW + 2 * H, allDay: false, resource, ...extra });
const sid = (source: Source, d: ExternalEventDTO) => externalSourceId(source, d);
const ev = (id: string, sourceId: string | undefined, extra: Partial<AgendaEvent> = {}): AgendaEvent =>
  ({ id, title: `T ${id}`, startAt: NOW + H, endAt: NOW + 2 * H, ...(sourceId ? { sourceId } : {}), ...extra });

const W = '/cal/work/';
const P = '/cal/work-private/';

const DATA: AgendaData = {
  events: [
    ev('local', undefined),
    ev('same', sid(ICS, ics('same')), { title: 'T same' }),
    ev('renamed', sid(ICS, ics('renamed'))),
    ev('ics-gone', sid(ICS, ics('ics-gone'))),
    ev('ics-gone-early', sid(ICS, ics('ics-gone-early')), { startAt: FROM - 1 }),
    ev('ics-gone-at-end', sid(ICS, ics('ics-gone-at-end')), { startAt: TO }),
    ev('ics-marked', sid(ICS, ics('ics-marked')), { upstreamMissingAt: NOW - 24 * H }),
    ev('ics-other-source', sid({ id: 's2', kind: 'ics' }, ics('x'))),
    ev('dav-pending-kept', sid(DAV, dav('dav-pending-kept', `${W}a.ics`)), { title: 'Edited here', syncPending: NOW - 5 * H }),
    ev('dav-pending-back', sid(DAV, dav('dav-pending-back', `${W}b.ics`)), { title: 'Edited here', syncPending: NOW - 5 * H, upstreamMissingAt: NOW - 24 * H }),
    ev('dav-pending-lost', sid(DAV, dav('dav-pending-lost', `${W}c.ics`)), { title: 'Edited here', syncPending: NOW - 5 * H, color: '#0f0' }),
    ev('dav-marked-back', sid(DAV, dav('dav-marked-back', `${W}d.ics`)), { upstreamMissingAt: NOW - 24 * H }),
    ev('dav-gone-work', sid(DAV, dav('dav-gone-work', `${W}e.ics`))),
    ev('dav-gone-private', sid(DAV, dav('dav-gone-private', `${P}f.ics`))),
    ev('dav-gone-unreadable', 'caldav:c1:%E0%A4%A:uid-x'),
    ev('dav-gone-no-resource', 'caldav:c1::uid-y'),
    ev('dav-dismissed-but-here', sid(DAV, dav('dav-dismissed-but-here', `${W}g.ics`))),
  ],
  dismissedSources: [sid(ICS, ics('dismissed')), sid(DAV, dav('dav-dismissed-but-here', `${W}g.ics`))],
};

const ICS_READ: ExternalEventDTO[] = [
  ics('same'),
  ics('same', { title: 'A duplicate' }),
  ics('renamed', { title: 'New name', location: 'Hall', description: 'notes', url: 'https://example.com/e' }),
  ics('ics-marked'),
  ics('dismissed'),
  ics('fresh', { allDay: true, endAt: undefined, title: 'New in the feed' }),
  ics('fresh-broken', { startAt: Number.NaN }),
];

const DAV_READ: ExternalEventDTO[] = [
  dav('dav-pending-kept', `${W}a.ics`, { updated: NOW - 6 * H }),
  dav('dav-pending-back', `${W}b.ics`),
  dav('dav-pending-lost', `${W}c.ics`, { title: 'Changed on the server', updated: NOW - H }),
  dav('dav-marked-back', `${W}d.ics`),
  dav('dav-dismissed-but-here', `${W}g.ics`, { title: 'Back from the server' }),
  { ...dav('series', `${W}h.ics`), key: 'series#20261020T100000', recurring: true, title: 'One time of a series' },
];

interface Scenario { name: string; data: AgendaData; source: Source; fetched: { events: ExternalEventDTO[]; from: number; to: number; calendars?: readonly string[] } }

const SCENARIOS: Scenario[] = [
  { name: 'ics: a complete read', data: DATA, source: ICS, fetched: { events: ICS_READ, from: FROM, to: TO } },
  { name: 'ics: an empty read marks the window', data: DATA, source: ICS, fetched: { events: [], from: FROM, to: TO } },
  { name: 'ics: nothing changed, a window that holds nothing: the same file', data: DATA, source: ICS, fetched: { events: [ics('same')], from: TO + H, to: TO + 2 * H } },
  { name: 'caldav: work read', data: DATA, source: DAV, fetched: { events: DAV_READ, from: FROM, to: TO, calendars: ['https://dav.example.com/cal/work'] } },
  { name: 'caldav: both calendars read', data: DATA, source: DAV, fetched: { events: DAV_READ, from: FROM, to: TO, calendars: ['https://dav.example.com/cal/work/', 'https://dav.example.com/cal/work-private', 'not a url'] } },
  { name: 'caldav: no calendar list', data: DATA, source: DAV, fetched: { events: DAV_READ, from: FROM, to: TO } },
  { name: 'an empty file', data: { events: [] }, source: DAV, fetched: { events: DAV_READ, from: FROM, to: TO, calendars: ['https://dav.example.com/cal/work'] } },
];

/** A small seeded generator, so the ids of new events are the same on every play. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 1_103_515_245 + 12_345) % 2_147_483_648; return s / 2_147_483_648; };
}

function play(s: Scenario): unknown {
  const warnings: unknown[][] = [];
  const now = vi.spyOn(Date, 'now').mockReturnValue(NOW);
  const random = vi.spyOn(Math, 'random').mockImplementation(seeded(11));
  const warn = vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => { warnings.push(args); });
  try {
    const input = structuredClone(s.data);
    const out = mergeExternalEvents(input, s.source, structuredClone(s.fetched), NOW);
    return { ...out, sameFile: out.data === input, inputUntouched: JSON.stringify(input) === JSON.stringify(s.data), warnings };
  } finally {
    now.mockRestore();
    random.mockRestore();
    warn.mockRestore();
  }
}

const GOLDEN = join(__dirname, 'agendaExternalSync.mergeExternalEvents.golden.json');

describe('mergeExternalEvents, pinned (golden)', () => {
  it('every scripted read merges exactly as before the split', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
