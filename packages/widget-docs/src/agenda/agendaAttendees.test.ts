// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Who is in an appointment (doc 154 lot 1): read defensively from a file a
 * person can edit, carried through an agent's edit, through the agent door's
 * first pass, and kept OUT of what an agent can read back.
 */
import { describe, it, expect } from 'vitest';
import { normalizeAttendees, normalizeEvent, sameAttendees, otherAttendees, MAX_ATTENDEES } from './agendaShared';
import { applyAgendaOps } from './agendaOps';
import { cleanExternalEvents } from './agendaExternal';
import { applyAgendaPlan } from './agendaPlanCore';
import { agendaSnapshot } from './agendaSnapshot';

const NOW = Date.UTC(2026, 9, 15, 9, 0, 0);

describe('normalizeAttendees', () => {
  it('keeps name, lower-cased email, answer and organizer; drops an entry that names nobody', () => {
    expect(normalizeAttendees([
      { name: ' Marie  Dupont ', email: 'Marie@Acme.FR', response: 'accepted' },
      { email: 'not-an-email' },
      { response: 'declined' },
      { name: 'Paul', organizer: true, response: 'bogus' },
    ])).toEqual([
      { name: 'Marie Dupont', email: 'marie@acme.fr', response: 'accepted' },
      { name: 'Paul', organizer: true },
    ]);
  });

  it('never stores the owner\'s own email, even when a file carries it', () => {
    expect(normalizeAttendees([{ name: 'Me', email: 'me@example.com', self: true }])).toEqual([{ name: 'Me', self: true }]);
  });

  it('merges a duplicated email into the first and caps the list', () => {
    expect(normalizeAttendees([{ email: 'a@b.co' }, { email: 'A@B.CO', name: 'x' }])).toEqual([{ email: 'a@b.co' }]);
    const many = Array.from({ length: MAX_ATTENDEES + 5 }, (_, i) => ({ email: `p${i}@x.io` }));
    expect(normalizeAttendees(many)).toHaveLength(MAX_ATTENDEES);
  });

  it('absent, never [], when nobody is named', () => {
    expect(normalizeAttendees([])).toBeNull();
    expect(normalizeAttendees('x')).toBeNull();
    const e = normalizeEvent({ id: 'e', title: 'T', startAt: NOW, attendees: [{}] });
    expect(e && 'attendees' in e).toBe(false);
  });

  it('otherAttendees leaves the owner out', () => {
    expect(otherAttendees({ attendees: [{ self: true, name: 'Me' }, { email: 'a@b.co' }] })).toEqual([{ email: 'a@b.co' }]);
  });
});

describe('sameAttendees', () => {
  it('compares by content, not by reference; absent equals only absent', () => {
    expect(sameAttendees([{ email: 'a@b.co', response: 'accepted' }], [{ email: 'a@b.co', response: 'accepted' }])).toBe(true);
    expect(sameAttendees([{ email: 'a@b.co', response: 'accepted' }], [{ email: 'a@b.co', response: 'declined' }])).toBe(false);
    expect(sameAttendees(undefined, undefined)).toBe(true);
    expect(sameAttendees(undefined, [{ email: 'a@b.co' }])).toBe(false);
    expect(sameAttendees([{ email: 'a@b.co' }], [{ email: 'a@b.co' }, { email: 'c@d.co' }])).toBe(false);
  });
});

describe('the people survive an agent\'s edit and enter through the door', () => {
  it('an edit of the time keeps the attendees', () => {
    const data = { events: [{ id: 'e1', title: 'Point', startAt: NOW, attendees: [{ email: 'a@b.co' }] }] };
    const res = applyAgendaOps(data, [{ op: 'edit', event: 'e1', start: NOW + 3_600_000 }], NOW);
    expect(res.data.events[0]?.attendees).toEqual([{ email: 'a@b.co' }]);
  });

  it('the door\'s first pass carries attendees, judged, and the plan files them', () => {
    const clean = cleanExternalEvents([{ title: 'Point', start: NOW, attendees: [{ name: 'Ana', email: 'ANA@x.io' }, { foo: 1 }] }]);
    expect(clean[0]?.attendees).toEqual([{ name: 'Ana', email: 'ana@x.io' }]);
    const out = applyAgendaPlan({ events: [] }, { events: clean }, NOW);
    expect(out.ok && out.data.events[0]?.attendees).toEqual([{ name: 'Ana', email: 'ana@x.io' }]);
  });
});

describe('what an agent reads back', () => {
  it('🚨 the snapshot never carries a participant\'s email', () => {
    const view = agendaSnapshot({ events: [{ id: 'e1', title: 'Point', startAt: NOW + 1000, attendees: [{ name: 'Ana', email: 'ana@x.io' }] }] }, NOW);
    expect(view.events).toHaveLength(1);
    expect(JSON.stringify(view)).not.toContain('ana@x.io');
  });
});
