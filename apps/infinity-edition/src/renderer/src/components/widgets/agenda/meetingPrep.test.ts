// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The meeting card's arithmetic (doc 154 lot 1): which appointment gets a
 * card and when, the last meeting « like this one », the past meetings with a
 * person, and the card's lines — 🚨 each one naming its source FIRST, so the
 * card's own 80-character cut never removes it.
 */
import { describe, it, expect } from 'vitest';
import {
  CARD_LINE_MAX, PREP_SOURCE_PREFIX, duePreps, lastMeetingFor, pastMeetingsWith, prepCardFrom, preparable,
  sourcedLine, noteHeadline, type DuePrep, type PrepContext,
} from './meetingPrep';
import { MAX_LINE, MEETING_CARD_SOURCE_PREFIX } from '../../canvas/cockpit/cockpitModel';
import type { AgendaEvent } from './agendaShared';

const MIN = 60_000;
const NOW = new Date(2026, 9, 15, 13, 50).getTime();
const ev = (id: string, startAt: number, over: Partial<AgendaEvent> = {}): AgendaEvent => ({
  id, title: `Point ${id}`, startAt, attendees: [{ name: 'Marie Dupont', email: 'marie@acme.fr' }], ...over,
});
const t = (key: string, p: Record<string, string | number> = {}) =>
  `${key}${Object.keys(p).length ? `(${Object.entries(p).map(([k, v]) => `${k}=${v}`).join(',')})` : ''}`;

describe('constants shared with the cockpit', () => {
  it('the card cut and the source prefix agree with the cockpit model', () => {
    expect(CARD_LINE_MAX).toBe(MAX_LINE);
    expect(PREP_SOURCE_PREFIX).toBe(MEETING_CARD_SOURCE_PREFIX);
  });
});

describe('preparable', () => {
  it('somebody besides the owner, or a video link; never an all-day block', () => {
    expect(preparable(ev('a', NOW))).toBe(true);
    expect(preparable(ev('b', NOW, { attendees: [{ self: true, name: 'Me' }] }))).toBe(false);
    expect(preparable(ev('c', NOW, { attendees: undefined, meetUrl: 'https://meet.google.com/x' }))).toBe(true);
    expect(preparable(ev('d', NOW, { allDay: true }))).toBe(false);
    expect(preparable(ev('e', NOW, { attendees: undefined }))).toBe(false);
  });

  it('⚖️ every other participant declined: no card, link or not', () => {
    const declined = [{ self: true as const, name: 'Me' }, { email: 'a@x.io', response: 'declined' as const }, { email: 'b@x.io', response: 'declined' as const }];
    expect(preparable(ev('f', NOW, { attendees: declined, meetUrl: 'https://meet.google.com/x' }))).toBe(false);
    expect(preparable(ev('g', NOW, { attendees: [...declined, { email: 'c@x.io', response: 'tentative' as const }] }))).toBe(true);
  });
});

describe('duePreps', () => {
  it('due from `lead` minutes before the start until the start, never after', () => {
    const e = ev('a', NOW + 10 * MIN);
    expect(duePreps([e], NOW, 10).map((d) => d.key)).toEqual([`a@${NOW + 10 * MIN}`]);
    expect(duePreps([e], NOW - 1, 10)).toEqual([]);
    expect(duePreps([e], NOW + 10 * MIN, 10)).toEqual([]);
    expect(duePreps([e], NOW + 10 * MIN + 1, 10)).toEqual([]);
  });

  it('the lead time is honoured, and « off » raises nothing', () => {
    const e = ev('a', NOW + 12 * MIN);
    expect(duePreps([e], NOW, 10)).toEqual([]);
    expect(duePreps([e], NOW, 15)).toHaveLength(1);
    expect(duePreps([e], NOW, null)).toEqual([]);
  });

  it('the end is the appointment\'s, or an hour after the start', () => {
    const [d] = duePreps([ev('a', NOW + 5 * MIN, { endAt: NOW + 35 * MIN })], NOW, 10);
    expect(d!.end).toBe(NOW + 35 * MIN);
    const [d2] = duePreps([ev('b', NOW + 5 * MIN)], NOW, 10);
    expect(d2!.end).toBe(NOW + 65 * MIN);
  });
});

describe('past meetings', () => {
  const recs = [{ id: 'r1', startedAt: new Date(NOW - 7 * 1440 * MIN).toISOString(), meeting: { eventId: 'old', title: 'Point old' } }];

  it('pastMeetingsWith: appointments that list the person, newest first, with linked recordings', () => {
    const events = [
      ev('old', NOW - 7 * 1440 * MIN),
      ev('older', NOW - 14 * 1440 * MIN),
      ev('other', NOW - 1440 * MIN, { attendees: [{ email: 'paul@x.io' }] }),
      ev('future', NOW + 1440 * MIN),
    ];
    const out = pastMeetingsWith({ email: 'MARIE@acme.fr' }, events, recs, NOW);
    expect(out.map((m) => m.eventId)).toEqual(['old', 'older']);
    expect(out[0]!.recordingIds).toEqual(['r1']);
    expect(pastMeetingsWith({ name: 'marie dupont' }, events, recs, NOW).map((m) => m.eventId)).toEqual(['old', 'older']);
    // Two people, same name, two addresses: the address decides.
    expect(pastMeetingsWith({ name: 'Marie Dupont', email: 'marie@other.org' }, events, recs, NOW)).toEqual([]);
  });

  it('lastMeetingFor: same title or shared person, before this one', () => {
    const next = ev('next', NOW + 10 * MIN, { title: 'Comité', attendees: [{ email: 'zed@x.io' }] });
    const events = [
      next,
      ev('t1', NOW - 3 * 1440 * MIN, { title: 'comité ', attendees: undefined }),
      ev('p1', NOW - 1440 * MIN, { title: 'Autre', attendees: [{ email: 'zed@x.io' }] }),
      ev('x', NOW - 60 * MIN, { title: 'Sans rapport', attendees: [{ email: 'q@x.io' }] }),
    ];
    expect(lastMeetingFor(next, next.startAt, events, [])?.eventId).toBe('p1');
    expect(lastMeetingFor(ev('solo', NOW, { title: 'Rien', attendees: [{ email: 'n@x.io' }] }), NOW, events, [])).toBeNull();
  });
});

describe('the card', () => {
  const due: DuePrep = { event: ev('a', NOW + 10 * MIN, { title: 'Point devis Acme' }), start: NOW + 10 * MIN, end: NOW + 70 * MIN, key: 'a@1' };
  const ctx = (over: Partial<PrepContext> = {}): PrepContext => ({
    last: { eventId: 'old', title: 'Point devis', startAt: NOW - 7 * 1440 * MIN, recordingIds: ['r1'] },
    lastNote: '# Décisions\n- envoyer le devis vendredi',
    topic: { status: 'lines', lines: [{ vault: 'NOTES', filePath: 'C:/v/devis-acme.md', date: '2026-10-03T10:00:00Z', excerpt: 'Le devis Acme passe à 12 k€' }] },
    ...over,
  });

  it('🚨 every line starts with its source', () => {
    const card = prepCardFrom(due, ctx(), t, 'fr', NOW) as { lines: string[] };
    expect(card.lines[0]).toMatch(/^prep\.src\.agenda — /);
    expect(card.lines[1]).toMatch(/^prep\.src\.recording\(date=.+\) — /);
    expect(card.lines[2]).toMatch(/^NOTES · devis-acme\.md · .+ — Le devis Acme/);
  });

  it('🎭 nothing in memory on the subject is a line, and a failed read says its code', () => {
    const none = prepCardFrom(due, ctx({ last: null, lastNote: null, topic: { status: 'lines', lines: [] } }), t, 'fr', NOW) as { lines: string[] };
    expect(none.lines).toContain('prep.line.memoryNothing');
    const failed = prepCardFrom(due, ctx({ topic: { status: 'error', error: 'EMBED_UNAVAILABLE' } }), t, 'fr', NOW) as { lines: string[] };
    expect(failed.lines).toContain('prep.line.memoryError(code=EMBED_UNAVAILABLE)');
  });

  it('🎭 an unsearchable title says nothing; a remote embedder asks for a click instead', () => {
    const none = prepCardFrom(due, ctx({ last: null, lastNote: null, topic: { status: 'unsearchable' } }), t, 'fr', NOW) as { lines: string[]; meeting: { askTopic?: true } };
    expect(none.lines.some((l) => l.startsWith('prep.line.memory'))).toBe(false);
    expect(none.meeting.askTopic).toBeUndefined();
    const ask = prepCardFrom(due, ctx({ last: null, lastNote: null, topic: { status: 'ask' } }), t, 'fr', NOW) as { lines: string[]; meeting: { askTopic?: true } };
    expect(ask.lines.some((l) => l.startsWith('prep.line.memory'))).toBe(false);
    expect(ask.meeting.askTopic).toBe(true);
  });

  it('carries the meeting block the card draws, never a link', () => {
    const card = prepCardFrom(due, ctx(), t, 'fr', NOW) as { meeting: unknown; id: string };
    expect(card.id).toBe('a@1');
    expect(card.meeting).toEqual({ eventId: 'a', startAt: NOW + 10 * MIN, people: [{ name: 'Marie Dupont', email: 'marie@acme.fr' }] });
    expect(JSON.stringify(card)).not.toContain('https://');
    // Published once and dated: no silence line 30 s later (cockpitModel `snapshot`).
    expect((card as { snapshot?: boolean }).snapshot).toBe(true);
  });

  it('sourcedLine keeps the source and cuts the content', () => {
    const l = sourcedLine('NOTES · a.md', 'x'.repeat(200));
    expect(l.startsWith('NOTES · a.md — ')).toBe(true);
    expect(l.length).toBeLessThanOrEqual(CARD_LINE_MAX);
    expect(l.endsWith('…')).toBe(true);
  });

  it('noteHeadline reads the first real line of a Markdown note', () => {
    expect(noteHeadline('# Décisions\n\n- envoyer')).toBe('Décisions');
    expect(noteHeadline(undefined)).toBeNull();
  });
});
