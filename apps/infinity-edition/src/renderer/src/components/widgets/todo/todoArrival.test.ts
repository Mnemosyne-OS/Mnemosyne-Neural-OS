// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The rules that keep the arrival card from announcing something that did not
 * happen, or naming someone nobody measured.
 */
import { describe, it, expect } from 'vitest';
import {
  arrivalFrom, changeArrivalFrom, filedAgendaArrivalFrom, mergeArrival, dismissArrival, arrivalWho,
  MAX_ARRIVALS, MAX_ARRIVAL_ITEMS,
  type TodoArrival, soleListOf,
} from './todoArrival';

const REQ = { source: 'mnemosyne-mcp', sourceName: 'Mnemosyne MCP Server' };
const OK  = { ok: true, listKey: 'c-1', listLabel: 'Checklist de build', added: 20, created: true };

describe('arrivalFrom', () => {
  it('reads a real filing into a notice', () => {
    const a = arrivalFrom(REQ, OK, 1_000);
    expect(a).toMatchObject({
      key: 'mnemosyne-mcp::c-1', source: 'mnemosyne-mcp',
      sourceName: 'Mnemosyne MCP Server', listKey: 'c-1',
      listLabel: 'Checklist de build', added: 20, created: true, at: 1_000,
    });
  });

  it('refuses a call the store REFUSED', () => {
    expect(arrivalFrom(REQ, { ...OK, ok: false }, 1)).toBeNull();
  });

  // 🎭 The three shapes of "no tasks landed". A card saying "0 tasks filed" is
  // the interface inventing an event out of a non-event.
  it.each([
    ['zero',      0],
    ['undefined', undefined],
    ['NaN',       Number.NaN],
  ])('refuses a success that added %s', (_label, added) => {
    expect(arrivalFrom(REQ, { ...OK, added: added as number }, 1)).toBeNull();
  });

  /**
   * Field report, Tony, 2026-09-11, on a card reading "1 task filed into
   * Backlinks & annuaires": « pourquoi j'ai pas eu le nom de la task ? ». The
   * module's own rule answers it — a COUNT cannot be checked against a memory,
   * a title can — and `agendaFiled` already named what it filed.
   */
  it('NAMES the tasks it filed, in the order they were written', () => {
    const a = arrivalFrom(REQ, { ...OK, added: 2, titles: ['Relancer Dupont', 'Payer l URSSAF'] }, 1);
    expect(a?.items).toEqual([{ label: 'Relancer Dupont' }, { label: 'Payer l URSSAF' }]);
  });

  it('caps the names, and the card keeps its count to say how many more', () => {
    const many = Array.from({ length: MAX_ARRIVAL_ITEMS + 4 }, (_, i) => `t${i}`);
    const a = arrivalFrom(REQ, { ...OK, added: many.length, titles: many }, 1);
    expect(a?.items).toHaveLength(MAX_ARRIVAL_ITEMS);
    // The count is NOT capped: it is what says the rest exist.
    expect(a?.added).toBe(many.length);
  });

  it('leaves `items` ABSENT rather than empty when nothing could be named', () => {
    // 🎭 An empty array reads downstream as a measured "nothing to show" and
    // flips the card into its named layout with nothing in it.
    expect(arrivalFrom(REQ, OK, 1)).not.toHaveProperty('items');
    expect(arrivalFrom(REQ, { ...OK, titles: [] }, 1)).not.toHaveProperty('items');
    expect(arrivalFrom(REQ, { ...OK, titles: ['  ', ''] }, 1)).not.toHaveProperty('items');
  });

  it('drops a blank name without dropping the ones beside it', () => {
    const a = arrivalFrom(REQ, { ...OK, titles: ['  ', 'Vrai titre', ''] }, 1);
    expect(a?.items).toEqual([{ label: 'Vrai titre' }]);
  });

  it('trims a name rather than printing its padding', () => {
    const a = arrivalFrom(REQ, { ...OK, titles: ['  Relancer Dupont  '] }, 1);
    expect(a?.items).toEqual([{ label: 'Relancer Dupont' }]);
  });

  it('refuses a result with no list to name', () => {
    expect(arrivalFrom(REQ, { ...OK, listKey: '' }, 1)).toBeNull();
    expect(arrivalFrom(REQ, { ...OK, listLabel: '   ' }, 1)).toBeNull();
  });

  it('refuses a caller with no id — the one thing the host always knows', () => {
    expect(arrivalFrom({ source: '  ' }, OK, 1)).toBeNull();
  });

  it('carries NO name rather than a made-up one when the registry had none', () => {
    const a = arrivalFrom({ source: 'some-cartridge' }, OK, 1);
    expect(a?.sourceName).toBeUndefined();
    expect(arrivalWho(a as TodoArrival)).toBe('some-cartridge');
  });
});

describe('mergeArrival', () => {
  const first  = arrivalFrom(REQ, { ...OK, added: 8, created: true }, 10) as TodoArrival;
  const second = arrivalFrom(REQ, { ...OK, added: 5, created: false }, 20) as TodoArrival;

  it('sums a chunked sender into ONE card instead of one per slice', () => {
    const out = mergeArrival([first], second);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ added: 13, created: true, at: 20 });
  });

  it('keeps the card where it was — a card that jumps gets the wrong button pressed', () => {
    const other = arrivalFrom({ source: 'other-app' }, { ...OK, listKey: 'c-2', listLabel: 'B' }, 5) as TodoArrival;
    const out = mergeArrival([first, other], second);
    expect(out.map((a) => a.key)).toEqual([first.key, other.key]);
  });

  it('a nameless second call does not erase the name the first one carried', () => {
    const nameless = arrivalFrom({ source: 'mnemosyne-mcp' }, { ...OK, added: 1 }, 30) as TodoArrival;
    expect(mergeArrival([first], nameless)[0]?.sourceName).toBe('Mnemosyne MCP Server');
  });

  it('keeps a different app in its own card', () => {
    const other = arrivalFrom({ source: 'other-app' }, OK, 5) as TodoArrival;
    expect(mergeArrival([first], other)).toHaveLength(2);
  });

  it('drops the oldest past the cap rather than growing a column', () => {
    let stack: TodoArrival[] = [];
    for (let i = 0; i < MAX_ARRIVALS + 2; i++) {
      stack = mergeArrival(stack, arrivalFrom({ source: `app-${i}` }, OK, i) as TodoArrival);
    }
    expect(stack).toHaveLength(MAX_ARRIVALS);
    expect(stack[0]?.source).toBe('app-2');
  });
});

describe('dismissArrival', () => {
  const a = arrivalFrom(REQ, OK, 1) as TodoArrival;

  it('removes the named card', () => {
    expect(dismissArrival([a], a.key)).toEqual([]);
  });

  it('leaves the stack alone for a key it does not hold', () => {
    expect(dismissArrival([a], 'nope')).toEqual([a]);
  });
});

describe('changeArrivalFrom', () => {
  const applied = [
    { op: 'edit', ok: true },
    { op: 'remove', ok: true },
    { op: 'list.remove', ok: true },
  ];

  it('announces what an agent CHANGED, counting the removals apart', () => {
    const a = changeArrivalFrom(REQ, applied, 1_000);
    expect(a).toMatchObject({
      kind: 'changed', source: 'mnemosyne-mcp', changed: 3, removed: 2, at: 1_000,
    });
    // An edit can be read back off the list; a task that is gone has to be
    // looked for. That is why `removed` is its own number.
    expect(a?.added).toBe(0);
  });

  // 🎭 The mutation that survived the first pass: a batch where every op was
  // refused changed nothing, and a card about it would be the interface
  // reporting an event out of a non-event. The refusals already went back to
  // the agent; they are not news for the human.
  it('refuses a batch where EVERY op was refused', () => {
    expect(changeArrivalFrom(REQ, [{ op: 'edit', ok: false }, { op: 'remove', ok: false }], 1)).toBeNull();
    expect(changeArrivalFrom(REQ, [], 1)).toBeNull();
  });

  it('refuses a caller with no source — the notice names the app or nothing', () => {
    expect(changeArrivalFrom({ source: '   ' }, applied, 1)).toBeNull();
  });

  it('counts only the ops that actually did something', () => {
    const a = changeArrivalFrom(REQ, [...applied, { op: 'remove', ok: false }], 1);
    expect(a?.changed).toBe(3);
    expect(a?.removed).toBe(2);
  });

  it('the calendar shares the stack under its own kind and its own key', () => {
    const todo = changeArrivalFrom(REQ, applied, 1);
    const agenda = changeArrivalFrom(REQ, applied, 1, 'agenda');
    expect(agenda?.kind).toBe('agenda');
    // Different keys, so one never merges into the other and a calendar
    // removal is never counted as a backlog one.
    expect(agenda?.key).not.toBe(todo?.key);
  });

  it('merging two batches sums both counts and never invents an `added`', () => {
    const first = changeArrivalFrom(REQ, applied, 1) as TodoArrival;
    const second = changeArrivalFrom(REQ, [{ op: 'edit', ok: true }], 2) as TodoArrival;
    const merged = mergeArrival([first], second);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ changed: 4, removed: 2, added: 0, at: 2 });
  });

  it('a FILED notice never grows a `changed` of 0 out of a merge', () => {
    const filed = arrivalFrom(REQ, OK, 1) as TodoArrival;
    const merged = mergeArrival([filed], arrivalFrom(REQ, OK, 2) as TodoArrival);
    expect(merged[0]?.changed).toBeUndefined();
    expect(merged[0]?.removed).toBeUndefined();
  });
});

/**
 * 🚨 What the card could not say until 2026-09-11: WHICH one. A count cannot be
 * checked against a memory, a title can — and for something an agent removed,
 * the notice is the only record left of it.
 */
describe('changeArrivalFrom — naming what was touched', () => {
  it('carries the subject, the start, and whether it is gone', () => {
    const a = changeArrivalFrom(REQ, [
      { op: 'edit', ok: true, subject: 'Dentiste', at: 1_700_000_000_000 },
      { op: 'remove', ok: true, subject: 'Réunion', at: 1_700_003_600_000, allDay: true },
    ], 1, 'agenda');
    expect(a?.items).toEqual([
      { label: 'Dentiste', at: 1_700_000_000_000 },
      { label: 'Réunion', at: 1_700_003_600_000, allDay: true, gone: true },
    ]);
  });

  // 🎭 Three values nobody measured, three fields that must stay ABSENT rather
  // than become a default: an `at: 0` puts an appointment in 1970, an
  // `allDay: false` is a claim the op never made, and an empty label is a line
  // of nothing under a sentence that says something moved.
  it('skips an op that named nothing rather than printing a placeholder', () => {
    const a = changeArrivalFrom(REQ, [
      { op: 'edit', ok: true },
      { op: 'edit', ok: true, subject: '   ' },
      { op: 'edit', ok: true, subject: 'Dentiste' },
    ], 1);
    // All three moved something; only one of them can be named.
    expect(a?.changed).toBe(3);
    expect(a?.items).toEqual([{ label: 'Dentiste' }]);
  });

  it('a batch that could name NOTHING carries no empty list', () => {
    const a = changeArrivalFrom(REQ, [{ op: 'edit', ok: true }], 1);
    expect(a?.changed).toBe(1);
    expect(a?.items).toBeUndefined();
  });

  it('never names an op that was REFUSED, even one the ops could name', () => {
    const a = changeArrivalFrom(REQ, [
      { op: 'remove', ok: false, subject: 'Dentiste' },
      { op: 'edit', ok: true, subject: 'Devis' },
    ], 1);
    expect(a?.items).toEqual([{ label: 'Devis' }]);
  });

  it('stops at the cap rather than growing without bound', () => {
    const many = Array.from({ length: MAX_ARRIVAL_ITEMS + 4 }, (_, i) => ({
      op: 'edit', ok: true, subject: `n${i}`,
    }));
    const a = changeArrivalFrom(REQ, many, 1);
    expect(a?.changed).toBe(MAX_ARRIVAL_ITEMS + 4);
    expect(a?.items).toHaveLength(MAX_ARRIVAL_ITEMS);
  });

  it('a merge keeps the names it already had, and still stops at the cap', () => {
    const first = changeArrivalFrom(REQ, [{ op: 'edit', ok: true, subject: 'un' }], 1) as TodoArrival;
    const second = changeArrivalFrom(REQ, Array.from({ length: MAX_ARRIVAL_ITEMS }, (_, i) => ({
      op: 'edit', ok: true, subject: `deux-${i}`,
    })), 2) as TodoArrival;
    const merged = mergeArrival([first], second);
    expect(merged[0]?.items?.[0]).toEqual({ label: 'un' });
    expect(merged[0]?.items).toHaveLength(MAX_ARRIVAL_ITEMS);
    // The count still knows about every act, named or dropped from the tail.
    expect(merged[0]?.changed).toBe(MAX_ARRIVAL_ITEMS + 1);
  });

  it('a FILED notice grows no `items` out of a merge', () => {
    const filed = arrivalFrom(REQ, OK, 1) as TodoArrival;
    expect(mergeArrival([filed], arrivalFrom(REQ, OK, 2) as TodoArrival)[0]?.items).toBeUndefined();
  });
});

/**
 * 🚨 The door that announced nothing. `agendaBridge` pushed no notice at all,
 * so an agent could put a whole afternoon in the human's week with nothing on
 * screen moving — the failure this card exists to end, reached from the side
 * nobody had walked. Measured on 2026-09-11 by filing one through the MCP.
 */
describe('filedAgendaArrivalFrom', () => {
  const EV = { title: 'Dentiste', startAt: 1_700_000_000_000 };

  it('names the appointments it filed, and counts them as ADDED', () => {
    const a = filedAgendaArrivalFrom(REQ, [EV, { title: 'Congés', startAt: 1_700_090_000_000, allDay: true }], 5);
    expect(a).toMatchObject({ kind: 'agendaFiled', key: 'mnemosyne-mcp::agendaFiled', added: 2, at: 5 });
    expect(a?.items).toEqual([
      { label: 'Dentiste', at: 1_700_000_000_000 },
      { label: 'Congés', at: 1_700_090_000_000, allDay: true },
    ]);
    // Adding is not changing: the word must not carry both.
    expect(a?.changed).toBeUndefined();
    // Nothing was taken out, and nothing says it was.
    expect(a?.removed).toBeUndefined();
  });

  // 🎭 The shapes of "nothing landed". A card reading "0 appointments" is the
  // interface inventing an event out of a non-event.
  it('refuses a plan where nothing landed', () => {
    expect(filedAgendaArrivalFrom(REQ, [], 1)).toBeNull();
    expect(filedAgendaArrivalFrom(REQ, [{ title: '  ', startAt: 1 }], 1)).toBeNull();
    expect(filedAgendaArrivalFrom(REQ, [{ title: 'x', startAt: Number.NaN }], 1)).toBeNull();
  });

  it('refuses a caller with no id, like every other notice', () => {
    expect(filedAgendaArrivalFrom({ source: '  ' }, [EV], 1)).toBeNull();
  });

  it('never merges into the CHANGE notice of the same app', () => {
    const filedAg = filedAgendaArrivalFrom(REQ, [EV], 1) as TodoArrival;
    const changedAg = changeArrivalFrom(REQ, [{ op: 'remove', ok: true }], 2, 'agenda') as TodoArrival;
    const stack = mergeArrival([filedAg], changedAg);
    // Two different pieces of news: "three appeared" and "one is gone" cannot
    // share a sentence, and a shared key would have made them.
    expect(stack).toHaveLength(2);
  });

  it('stops at the cap while the count keeps every one', () => {
    const many = Array.from({ length: MAX_ARRIVAL_ITEMS + 3 }, (_, i) => ({ title: `RDV ${i}`, startAt: 1_000 + i }));
    const a = filedAgendaArrivalFrom(REQ, many, 1);
    expect(a?.added).toBe(MAX_ARRIVAL_ITEMS + 3);
    expect(a?.items).toHaveLength(MAX_ARRIVAL_ITEMS);
  });
});

/**
 * Where a CHANGE notice sends you. Field report, Tony, 2026-09-11: "Open the
 * backlog" from a change card landed on whatever tab happened to be open,
 * because a change carried no list at all — the information stopped one layer
 * below, in the op result.
 */
describe('soleListOf', () => {
  const ok = (listKey?: string) => ({ op: 'complete', ok: true, ...(listKey ? { listKey } : {}) });

  it('names the list when the whole batch touched one', () => {
    expect(soleListOf([ok('c-site'), ok('c-site'), ok('c-site')])).toBe('c-site');
  });

  it('refuses to choose when the batch spans several', () => {
    // 🚨 Not "pick the first": a batch across three lists has no destination,
    // and going to one of them would be the card choosing and looking certain.
    expect(soleListOf([ok('c-site'), ok('wip')])).toBeNull();
  });

  it('ignores the ops that have nowhere to point', () => {
    // A failed op, or one that removed the list it names, must not veto the
    // destination the others agree on.
    expect(soleListOf([{ op: 'edit', ok: false, listKey: 'wip' }, ok('c-site'), ok()])).toBe('c-site');
  });

  it('says nothing when nothing named a list', () => {
    expect(soleListOf([ok(), ok()])).toBeNull();
    expect(soleListOf([])).toBeNull();
  });

  it('treats a blank key as no key', () => {
    expect(soleListOf([ok('   '), ok('c-site')])).toBe('c-site');
  });
});

describe('changeArrivalFrom — the destination', () => {
  const REQ2 = { source: 'mnemosyne-mcp', sourceName: 'Mnemosyne MCP Server' };

  it('carries the list when every change landed in the same one', () => {
    const a = changeArrivalFrom(REQ2, [
      { op: 'complete', ok: true, subject: 'Bureaux', listKey: 'c-dev' },
      { op: 'edit', ok: true, subject: 'Lire DESKTOP_CAP', listKey: 'c-dev' },
    ], 1);
    expect(a?.listKey).toBe('c-dev');
  });

  it('carries none when the batch spans lists', () => {
    const a = changeArrivalFrom(REQ2, [
      { op: 'complete', ok: true, subject: 'Bureaux', listKey: 'c-dev' },
      { op: 'complete', ok: true, subject: 'Autre', listKey: 'perso' },
    ], 1);
    expect(a).not.toHaveProperty('listKey');
  });

  it('leaves an AGENDA notice alone — a calendar has no lists', () => {
    const a = changeArrivalFrom(REQ2, [
      { op: 'complete', ok: true, subject: 'Dentiste', listKey: 'c-dev' },
    ], 1, 'agenda');
    expect(a).not.toHaveProperty('listKey');
  });
});

describe('mergeArrival — the destination survives the merge, or is dropped', () => {
  const REQ3 = { source: 'mnemosyne-mcp', sourceName: 'Mnemosyne MCP Server' };
  const batch = (listKey: string, subject: string, now: number) =>
    changeArrivalFrom(REQ3, [{ op: 'edit', ok: true, subject, listKey }], now) as TodoArrival;

  it('keeps the list when both merged batches touched the SAME one', () => {
    const merged = mergeArrival([batch('c-dev', 'Bureaux', 1)], batch('c-dev', 'Rail', 2));
    expect(merged).toHaveLength(1);
    expect(merged[0]?.listKey).toBe('c-dev');
  });

  it('drops the list when the second batch touched a DIFFERENT one', () => {
    // Both notices key on `app::changed`, so they collapse into one card. Keeping
    // the first one's list would send "open the backlog" to a tab the card is no
    // longer only about — the very thing soleListOf refuses to do inside a batch.
    const merged = mergeArrival([batch('c-dev', 'Bureaux', 1)], batch('perso', 'Courses', 2));
    expect(merged).toHaveLength(1);
    expect(merged[0]).not.toHaveProperty('listKey');
  });

  it('a batch that already spanned lists is not given one by a single-list merge', () => {
    const spanning = changeArrivalFrom(REQ3, [
      { op: 'edit', ok: true, subject: 'Bureaux', listKey: 'c-dev' },
      { op: 'edit', ok: true, subject: 'Courses', listKey: 'perso' },
    ], 1) as TodoArrival;
    const merged = mergeArrival([spanning], batch('c-dev', 'Rail', 2));
    expect(merged[0]).not.toHaveProperty('listKey');
  });

  it('a filed notice keeps its list — its key already names it', () => {
    const merged = mergeArrival(
      [arrivalFrom(REQ3, OK, 1) as TodoArrival],
      arrivalFrom(REQ3, { ...OK, added: 2 }, 2) as TodoArrival,
    );
    expect(merged[0]?.listKey).toBe('c-1');
    expect(merged[0]?.listLabel).toBe('Checklist de build');
  });
});
