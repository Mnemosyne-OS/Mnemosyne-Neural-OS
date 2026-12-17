// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cockpitStore.test.ts — the two kinds of state and the seam between them.
 *
 * A snapshot must never touch pins — the module publishes what is alive, the
 * human decides what is watched.
 *
 * Since 2026-09-06 a PINNED card's snapshot survives a restart too, and the
 * whole honesty of that rests on one thing these tests pin down: it comes back
 * with the timestamp it had, so the card carries its real age and the silence
 * line says how long ago it was seen. A restored card that looked fresh would
 * be the app vouching for a session it has not heard from.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  publishCards, pinCard, unpinCard, patchPin, pinnedIds, pinnedCards, placePins,
  getCockpitState, resetCockpitForTests, forgetSource,
  finishedPins, closeFinished, isDismissed,
  COCKPIT_CHANGE_EVENT, COCKPIT_PINS_KEY, COCKPIT_ARRANGE_EVENT,
} from './cockpitStore';
import { cardKey, MAX_SOURCES, RESTORE_MAX_AGE_MS } from './cockpitModel';
import { cockpitPin, cockpitPublish, cockpitUnpin, cockpitState, cockpitExportConversation } from './cockpitBridge';

const SRC = '@mnemosyne-plugins/ariadne';
const NOW = 1_700_000_000_000;

beforeEach(() => resetCockpitForTests());

describe('publish', () => {
  it('replaces the module snapshot and leaves pins alone', () => {
    pinCard(SRC, 'a', { level: 'hud', at: { x: 1, y: 2 } });
    publishCards(SRC, [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], NOW);
    publishCards(SRC, [{ id: 'b', title: 'B2' }], NOW + 1);
    const s = getCockpitState();
    expect(s.sources[SRC]!.cards.map(c => c.title)).toEqual(['B2']);
    expect(pinnedIds(SRC)).toEqual(['a']);
    // The pin waits; nothing is drawn for it.
    expect(pinnedCards(s, 'hud')).toEqual([]);
  });

  it('answers with what is pinned so the module draws its toggles from the host', () => {
    pinCard(SRC, 'a');
    const res = publishCards(SRC, [{ id: 'a', title: 'A' }], NOW);
    expect(res).toEqual({ accepted: 1, dropped: 0, pinned: ['a'] });
  });

  it('refuses one module past the cap and says so', () => {
    for (let i = 0; i < MAX_SOURCES; i++) publishCards(`m${i}`, [{ id: 'x', title: 'x' }], NOW);
    const res = publishCards('one-too-many', [{ id: 'x', title: 'x' }], NOW);
    expect(res.accepted).toBe(0);
    expect(res.dropped).toBe(1);
    expect(getCockpitState().sources['one-too-many']).toBeUndefined();
  });
});

describe('pin / unpin', () => {
  it('draws a pinned card only when its module has published it', () => {
    pinCard(SRC, 'a', { level: 'hud', at: { x: 10, y: 20 } });
    expect(pinnedCards(getCockpitState(), 'hud')).toEqual([]);
    publishCards(SRC, [{ id: 'a', title: 'A' }], NOW);
    const drawn = pinnedCards(getCockpitState(), 'hud');
    expect(drawn.length).toBe(1);
    expect(drawn[0]!.card.title).toBe('A');
    // `auto: false` — this one came from a human gesture, so it is kept.
    expect(drawn[0]!.pin).toEqual({ level: 'hud', x: 10, y: 20, scale: 1, rot: 0, locked: false, collapsed: false, auto: false });
    expect(drawn[0]!.publishedAt).toBe(NOW);
  });

  it('shows the card in the same frame when the gesture carries it', () => {
    pinCard(SRC, 'a', { card: { id: 'a', title: 'From the press' }, now: NOW });
    const drawn = pinnedCards(getCockpitState(), 'hud');
    expect(drawn.map(d => d.card.title)).toEqual(['From the press']);
  });

  it('ignores a carried card whose id is not the one being pinned', () => {
    pinCard(SRC, 'a', { card: { id: 'b', title: 'Wrong one' } });
    expect(getCockpitState().sources[SRC]).toBeUndefined();
  });

  it('re-pinning keeps the place the person chose', () => {
    pinCard(SRC, 'a', { at: { x: 5, y: 5 } });
    patchPin(cardKey(SRC, 'a'), { x: 300, y: 200 });
    pinCard(SRC, 'a', { at: { x: 0, y: 0 } });
    expect(getCockpitState().pins[cardKey(SRC, 'a')]).toMatchObject({ x: 300, y: 200 });
  });

  it('unpin removes the pin and only the pin', () => {
    publishCards(SRC, [{ id: 'a', title: 'A' }], NOW);
    pinCard(SRC, 'a');
    unpinCard(SRC, 'a');
    expect(pinnedIds(SRC)).toEqual([]);
    expect(getCockpitState().sources[SRC]!.cards.length).toBe(1);
  });

  it('scopes pins to the module: two modules may both own a card called main', () => {
    pinCard('m1', 'main');
    pinCard('m2', 'main');
    unpinCard('m1', 'main');
    expect(pinnedIds('m1')).toEqual([]);
    expect(pinnedIds('m2')).toEqual(['main']);
  });
});

describe('patchPin', () => {
  it('never creates a pin from a patch — a layer racing an unpin cannot resurrect it', () => {
    // A COMPLETE pin, so the refusal is the guard's and not a missing field's.
    patchPin(cardKey(SRC, 'ghost'), { level: 'hud', x: 1, y: 1, scale: 1, rot: 0, locked: false });
    expect(getCockpitState().pins).toEqual({});
  });

  it('refuses a non-finite position and clamps the scale', () => {
    pinCard(SRC, 'a', { at: { x: 1, y: 1 } });
    patchPin(cardKey(SRC, 'a'), { x: Number.NaN });
    expect(getCockpitState().pins[cardKey(SRC, 'a')]!.x).toBe(1);
    patchPin(cardKey(SRC, 'a'), { scale: 99 });
    expect(getCockpitState().pins[cardKey(SRC, 'a')]!.scale).toBe(2.5);
  });

  it('moves a card between levels', () => {
    pinCard(SRC, 'a');
    patchPin(cardKey(SRC, 'a'), { level: 'plane', x: 40, y: 50 });
    publishCards(SRC, [{ id: 'a', title: 'A' }], NOW);
    expect(pinnedCards(getCockpitState(), 'hud')).toEqual([]);
    expect(pinnedCards(getCockpitState(), 'plane').length).toBe(1);
  });
});

describe('persistence', () => {
  it('keeps pins in localStorage and never the cards', () => {
    publishCards(SRC, [{ id: 'a', title: 'A' }], NOW);
    pinCard(SRC, 'a', { at: { x: 7, y: 8 } });
    const raw = localStorage.getItem('mnemo_cockpit_pins_v1');
    expect(raw).toContain(cardKey(SRC, 'a'));
    expect(raw).not.toContain('"title"');
  });
});

describe('bridge', () => {
  it('🚨 strips buttons and deadline from a cartridge\'s card — only the agent door carries them (sweep 2026-09-23)', () => {
    cockpitPublish(SRC, { cards: [{ id: 'hermes-run:run_9', title: 'X', actions: [{ id: 'always', tone: 'primary' }], deadlineAt: '2026-09-23T05:00:00.000Z' }] });
    const card = getCockpitState().sources[SRC]!.cards[0]!;
    expect(card.actions).toEqual([]);
    expect(card.deadlineAt).toBeNull();
  });

  it('🚨 a card that enters by cockpit.pin loses its buttons too — the agent door keeps them (verifier pass, doc 123)', () => {
    const buttons = { id: 'hermes-run:run_9', title: 'X', actions: [{ id: 'always', tone: 'primary' }], deadlineAt: '2026-09-23T05:00:00.000Z' };
    cockpitPin(SRC, { id: 'hermes-run:run_9', card: buttons });
    const card = getCockpitState().sources[SRC]!.cards[0]!;
    expect(card.actions).toEqual([]);
    expect(card.deadlineAt).toBeNull();
    pinCard('agent:hermes-run:run_9', 'hermes-run:run_9', { card: buttons, byModule: true });
    const agentCard = getCockpitState().sources['agent:hermes-run:run_9']!.cards[0]!;
    expect(agentCard.actions.map(a => a.id)).toEqual(['always']);
    expect(agentCard.deadlineAt).not.toBeNull();
  });

  it('publishes under the plugin id and answers the pinned ids', () => {
    pinCard(SRC, 'a');
    const res = cockpitPublish(SRC, { cards: [{ id: 'a', title: 'A' }, 'junk'] });
    expect(res).toEqual({ success: true, accepted: 1, dropped: 1, pinned: ['a'] });
  });

  it('refuses a pin without an id as a result, never a throw', () => {
    expect(cockpitPin(SRC, {})).toEqual({ success: false, error: 'cockpit.pin: "id" is required', pinned: [] });
    expect(cockpitUnpin(SRC, null)).toMatchObject({ success: false });
  });

  it('lands a fresh HUD pin in the column and reports the level', () => {
    const res = cockpitPin(SRC, { id: 'a', card: { id: 'a', title: 'A' } });
    expect(res).toMatchObject({ success: true, pinned: ['a'], level: 'hud' });
    const pin = getCockpitState().pins[cardKey(SRC, 'a')]!;
    expect(Number.isFinite(pin.x) && Number.isFinite(pin.y)).toBe(true);
    expect(cockpitState(SRC)).toEqual({ success: true, pinned: ['a'], opened: null });
  });

  it('cannot reach another module\'s pins', () => {
    pinCard('other', 'a');
    cockpitUnpin(SRC, { id: 'a' });
    expect(pinnedIds('other')).toEqual(['a']);
    expect(cockpitState(SRC).pinned).toEqual([]);
  });
});

describe('a module pinning on its own (agent door)', () => {
  it('is refused for a card the human removed this session, and only that one', () => {
    publishCards(SRC, [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], NOW);
    pinCard(SRC, 'a');
    unpinCard(SRC, 'a');
    expect(pinCard(SRC, 'a', { unlessDismissed: true })).toBeNull();
    expect(pinCard(SRC, 'b', { unlessDismissed: true })).not.toBeNull();
    expect(pinnedIds(SRC)).toEqual(['b']);
  });

  it('a human gesture puts a removed card back, and lifts the refusal', () => {
    pinCard(SRC, 'a');
    unpinCard(SRC, 'a');
    expect(pinCard(SRC, 'a')).not.toBeNull();
    expect(pinCard(SRC, 'a', { unlessDismissed: true })).not.toBeNull();
  });

  it('remembers a removal even when nothing was pinned at that instant', () => {
    unpinCard(SRC, 'ghost');
    expect(pinCard(SRC, 'ghost', { unlessDismissed: true })).toBeNull();
  });

  it('forgetSource drops the cards AND the pins of that module, nothing else', () => {
    publishCards(SRC, [{ id: 'a', title: 'A' }], NOW);
    pinCard(SRC, 'a');
    pinCard('other', 'x');
    forgetSource(SRC);
    expect(getCockpitState().sources[SRC]).toBeUndefined();
    expect(pinnedIds(SRC)).toEqual([]);
    expect(pinnedIds('other')).toEqual(['x']);
  });
});

describe('the wake-up seam with the canvas', () => {
  it('announces a pin change on window, and only a pin change', () => {
    const heard = vi.fn();
    window.addEventListener(COCKPIT_CHANGE_EVENT, heard);
    publishCards(SRC, [{ id: 'a', title: 'A' }], NOW);
    expect(heard).not.toHaveBeenCalled();
    pinCard(SRC, 'a');
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener(COCKPIT_CHANGE_EVENT, heard);
  });

  it('SpatialCanvas mirrors both literals — it keeps this file out of the boot graph on purpose', () => {
    const src = readFileSync(resolve(__dirname, '../SpatialCanvas.tsx'), 'utf8');
    expect(src).toContain(`'${COCKPIT_CHANGE_EVENT}'`);
    expect(src).toContain(`'${COCKPIT_PINS_KEY}'`);
    expect(src).toContain(`'${COCKPIT_ARRANGE_EVENT}'`);
    // And it must NOT import the store statically, or the mirror is pointless.
    expect(src).not.toMatch(/^import .* from '\.\/cockpit\/cockpitStore'/m);
  });
});

describe('what survives a restart', () => {
  /** A new module instance reading the same localStorage — a reboot, in one line. */
  async function reboot() {
    vi.resetModules();
    return import('./cockpitStore');
  }

  it('brings a pinned card back WITH its real age, not as something fresh', async () => {
    const seenAt = Date.now() - 4 * 60_000;
    publishCards(SRC, [{ id: 'a', title: 'A', state: 'working' }], seenAt);
    pinCard(SRC, 'a', { level: 'hud', at: { x: 5, y: 6 } });

    const fresh = await reboot();
    const card = fresh.pinnedCards(fresh.getCockpitState(), 'hud')[0];
    expect(card?.card.title).toBe('A');
    // 🚨 The point of the whole change: four minutes ago, and the card says so.
    // Stamping it `now` on the way back in would make every restart look like a
    // session that just spoke.
    expect(card?.publishedAt).toBe(seenAt);
    expect(card?.card.state).toBe('working');
  });

  it('does not bring back a card nobody pinned', async () => {
    publishCards(SRC, [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], Date.now());
    pinCard(SRC, 'a');
    const fresh = await reboot();
    const cards = fresh.getCockpitState().sources[SRC]?.cards ?? [];
    // The snapshot of a pinned source comes back whole; a source with no pin at
    // all does not come back, and holds no module slot.
    expect(cards.map(c => c.id).sort()).toEqual(['a', 'b']);

    fresh.resetCockpitForTests();
    fresh.publishCards('other-module', [{ id: 'x', title: 'X' }], Date.now());
    const again = await reboot();
    expect(again.getCockpitState().sources['other-module']).toBeUndefined();
  });

  it('leaves a snapshot older than a day where it is — the pin waits', async () => {
    const ancient = Date.now() - RESTORE_MAX_AGE_MS - 60_000;
    publishCards(SRC, [{ id: 'a', title: 'A' }], ancient);
    pinCard(SRC, 'a');

    const fresh = await reboot();
    // A session that ended while the app was closed would otherwise sit there
    // saying "working, seen 3 days ago" forever.
    expect(fresh.getCockpitState().sources[SRC]).toBeUndefined();
    // …but the human's arrangement is untouched: it draws again the moment the
    // module speaks.
    expect(fresh.pinnedIds(SRC)).toEqual(['a']);
  });

  it('refuses a stored snapshot whose pin is gone, and stores no empty one', async () => {
    // The two keys are written separately on purpose (a snapshot too big to
    // store must not take the pin arrangement down with it), so they CAN
    // disagree — one write failing, or a payload from an older version. The
    // pins are what the human decided; they win.
    publishCards(SRC, [{ id: 'a', title: 'A' }], Date.now());
    pinCard(SRC, 'a');
    const stored = JSON.parse(localStorage.getItem('mnemo_cockpit_sources_v1') ?? '{}') as Record<string, unknown>;
    stored['ghost-module'] = { cards: [{ id: 'z', title: 'Z' }], publishedAt: Date.now() };
    localStorage.setItem('mnemo_cockpit_sources_v1', JSON.stringify(stored));

    const fresh = await reboot();
    expect(fresh.getCockpitState().sources['ghost-module']).toBeUndefined();
    expect(fresh.getCockpitState().sources[SRC]).toBeDefined();

    // And nothing empty is written: a pinned source whose card is gone from the
    // snapshot leaves no entry behind to be read back as a card.
    fresh.publishCards(SRC, [], Date.now());
    const after = JSON.parse(localStorage.getItem('mnemo_cockpit_sources_v1') ?? '{}') as Record<string, unknown>;
    expect(after[SRC]).toBeUndefined();
  });

  it('forgets the snapshot when the card is unpinned', async () => {
    publishCards(SRC, [{ id: 'a', title: 'A' }], Date.now());
    pinCard(SRC, 'a');
    unpinCard(SRC, 'a');
    const fresh = await reboot();
    expect(fresh.getCockpitState().sources[SRC]).toBeUndefined();
  });
});

describe('two modules, one subject', () => {
  const DOOR = 'agent:s-42';
  const card = (id: string, over: Record<string, unknown> = {}) => ({ id, title: id, subject: 's-42', ...over });

  it('draws ONE card when a session and its watcher both publish about it', () => {
    // The session publishes about itself through the agent door; Ariadne
    // publishes about the same transcript from outside. Same work, two ids
    // (the session id, the transcript path) — the board carried both.
    publishCards(DOOR, [card('s-42', { state: 'working' })], NOW);
    publishCards(SRC, [card('C:/t/s-42.jsonl')], NOW + 5_000);
    pinCard(DOOR, 's-42', { level: 'hud' });
    pinCard(SRC, 'C:/t/s-42.jsonl', { level: 'hud' });

    const drawn = pinnedCards(getCockpitState(), 'hud');
    expect(drawn).toHaveLength(1);
    // 🚨 The subject's OWN card wins, even though the watcher spoke later: it
    // is the one whose state is declared rather than read, and the only one
    // that can be replied to.
    expect(drawn[0]?.sourceId).toBe(DOOR);
  });

  it('wins for the session whichever was pinned first', () => {
    // 🪤 The same rule has to hold in both directions: the winner is decided
    // while walking the pins, so pinning the watcher BEFORE the session's own
    // card takes the other branch entirely — and that branch is where a mutant
    // survived until this test existed.
    publishCards(SRC, [card('C:/t/s-42.jsonl')], NOW + 5_000);
    pinCard(SRC, 'C:/t/s-42.jsonl', { level: 'hud' });
    publishCards(DOOR, [card('s-42', { state: 'working' })], NOW);
    pinCard(DOOR, 's-42', { level: 'hud' });

    const drawn = pinnedCards(getCockpitState(), 'hud');
    expect(drawn).toHaveLength(1);
    expect(drawn[0]?.sourceId).toBe(DOOR);
  });

  it('keeps the watcher when the session itself says nothing', () => {
    publishCards(SRC, [card('C:/t/s-42.jsonl')], NOW);
    pinCard(SRC, 'C:/t/s-42.jsonl', { level: 'hud' });
    expect(pinnedCards(getCockpitState(), 'hud')).toHaveLength(1);
  });

  it('never collapses cards that declare no subject', () => {
    publishCards(SRC, [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], NOW);
    pinCard(SRC, 'a', { level: 'hud' });
    pinCard(SRC, 'b', { level: 'hud' });
    expect(pinnedCards(getCockpitState(), 'hud')).toHaveLength(2);
  });

  it('between two watchers, the one that spoke last is the one drawn', () => {
    publishCards(SRC, [card('C:/t/s-42.jsonl')], NOW);
    publishCards('other-watcher', [card('other/s-42.jsonl')], NOW + 9_000);
    pinCard(SRC, 'C:/t/s-42.jsonl', { level: 'hud' });
    pinCard('other-watcher', 'other/s-42.jsonl', { level: 'hud' });

    const drawn = pinnedCards(getCockpitState(), 'hud');
    expect(drawn).toHaveLength(1);
    expect(drawn[0]?.sourceId).toBe('other-watcher');
  });

  it('leaves the pin of the card it did not draw alone', () => {
    publishCards(DOOR, [card('s-42')], NOW);
    publishCards(SRC, [card('C:/t/s-42.jsonl')], NOW);
    pinCard(DOOR, 's-42', { level: 'hud' });
    pinCard(SRC, 'C:/t/s-42.jsonl', { level: 'hud' });
    expect(pinnedIds(SRC)).toEqual(['C:/t/s-42.jsonl']);
    // …so removing the winner brings the other one back rather than leaving
    // the board empty: the human's arrangement is never edited by us.
    forgetSource(DOOR);
    expect(pinnedCards(getCockpitState(), 'hud')).toHaveLength(1);
  });
});

describe('placed by the agent vs kept by the human', () => {
  /** A new module instance reading the same localStorage — a reboot, in one line. */
  async function reboot() {
    vi.resetModules();
    return import('./cockpitStore');
  }

  it('an agent placing its own card writes it, and it is still a placement', () => {
    /**
     * Rewritten on field evidence (2026-09-08). This used to assert the
     * opposite: a placement stayed OFF disk, because "a card an agent put on
     * the board must not still be there in three days". The worry was right;
     * reading "the session" as the renderer's lifetime was not, and it cost
     * the whole board on every reload ("quand je refresh et que la carte
     * n'est pas épinglée elle disparaît"). What bounds a placement now is the
     * snapshot it is drawn from, exercised two tests below.
     */
    publishCards(SRC, [{ id: 'a', title: 'A' }], NOW);
    pinCard(SRC, 'a', { unlessDismissed: true });
    expect(pinnedCards(getCockpitState(), 'hud')).toHaveLength(1);
    expect(getCockpitState().pins[cardKey(SRC, 'a')]?.auto).toBe(true);
    const stored = localStorage.getItem(COCKPIT_PINS_KEY) ?? '{}';
    expect(stored).toContain(cardKey(SRC, 'a'));
    // The flag rides to disk: without it the reload cannot tell a placement
    // from an arrangement, and would keep it forever.
    expect(JSON.parse(stored)[cardKey(SRC, 'a')].auto).toBe(true);
  });

  it('announces itself, so the canvas layers exist to draw it', () => {
    // COCKPIT_CHANGE_EVENT is the one-way gate that mounts the two layers.
    // Without it an agent's first card was placed into a board that had never
    // been mounted, on any machine where no human had ever pinned anything.
    const seen: Event[] = [];
    const spy = (e: Event) => seen.push(e);
    window.addEventListener(COCKPIT_CHANGE_EVENT, spy);
    try {
      publishCards(SRC, [{ id: 'a', title: 'A' }], NOW);
      pinCard(SRC, 'a', { unlessDismissed: true });
      expect(seen).toHaveLength(1);
      // The door re-pins on every update; an existing pin must not write or
      // announce again, or a working session writes localStorage per publish.
      pinCard(SRC, 'a', { unlessDismissed: true });
      pinCard(SRC, 'a', { unlessDismissed: true });
      expect(seen).toHaveLength(1);
    } finally {
      window.removeEventListener(COCKPIT_CHANGE_EVENT, spy);
    }
  });

  it('comes back after a reload, still as a placement', async () => {
    // Reloading a window is not a decision to forget anything.
    publishCards(SRC, [{ id: 'a', title: 'A', state: 'working' }], Date.now());
    pinCard(SRC, 'a', { unlessDismissed: true, at: { x: 12, y: 34 } });

    const fresh = await reboot();
    const drawn = fresh.pinnedCards(fresh.getCockpitState(), 'hud');
    expect(drawn).toHaveLength(1);
    expect(drawn[0]!.card.title).toBe('A');
    // 🚨 NOT promoted: a reload must not turn an agent's placement into the
    // human's arrangement, or it would then stay on the board forever.
    expect(drawn[0]!.pin.auto).toBe(true);
    expect(drawn[0]!.pin).toMatchObject({ x: 12, y: 34 });
  });

  it('expires with the card it was drawn from, and takes no second clock to do it', async () => {
    // The snapshot is refused past RESTORE_MAX_AGE_MS, so a placement whose
    // card did not come back leaves the board on its own. This is what "not
    // still there in three days" now rests on.
    const ancient = Date.now() - RESTORE_MAX_AGE_MS - 60_000;
    publishCards(SRC, [{ id: 'a', title: 'A' }], ancient);
    pinCard(SRC, 'a', { unlessDismissed: true });

    const fresh = await reboot();
    expect(fresh.getCockpitState().pins[cardKey(SRC, 'a')]).toBeUndefined();
    expect(fresh.getCockpitState().sources[SRC]).toBeUndefined();
  });

  it('but a HUMAN pin still waits for its card, with no card to draw', async () => {
    // The asymmetry is the whole point: "I keep this" outlives the module,
    // "an agent put this here" does not.
    const ancient = Date.now() - RESTORE_MAX_AGE_MS - 60_000;
    publishCards(SRC, [{ id: 'a', title: 'A' }], ancient);
    pinCard(SRC, 'a');

    const fresh = await reboot();
    expect(fresh.getCockpitState().pins[cardKey(SRC, 'a')]?.auto).toBe(false);
    expect(fresh.pinnedCards(fresh.getCockpitState(), 'hud')).toEqual([]);
  });

  it('a human gesture on that same card keeps it, in place', () => {
    publishCards(SRC, [{ id: 'a', title: 'A' }], NOW);
    pinCard(SRC, 'a', { unlessDismissed: true, at: { x: 42, y: 7 } });
    pinCard(SRC, 'a');                       // the human presses pin

    const pin = getCockpitState().pins[cardKey(SRC, 'a')];
    expect(pin?.auto).toBe(false);
    // 🚨 Promotion never moves the card: it is already where the human sees it.
    expect(pin?.x).toBe(42);
    expect(pin?.y).toBe(7);
    expect(localStorage.getItem(COCKPIT_PINS_KEY) ?? '').toContain(cardKey(SRC, 'a'));
  });

  it('forgets a REMOVAL on reload, so a working agent can put its card back', async () => {
    /**
     * ⚖️ A decision, not a gap. Placements survive a reload now, so the
     * refusal looks like it should too — asked on 2026-09-08, and the answer
     * was no: an agent putting its card back BECAUSE IT IS STILL WORKING is
     * wanted, since removing it may simply have been a misclick. A refusal
     * kept forever turns one stray gesture into a session you can never see
     * again, with nothing on screen to explain why.
     *
     * ⛔ Do not "fix" this into persistence. Pinned here so the next reading
     * of writePins does not sweep it in for symmetry.
     */
    publishCards(SRC, [{ id: 'a', title: 'A' }], Date.now());
    pinCard(SRC, 'a', { unlessDismissed: true });
    unpinCard(SRC, 'a');
    // Within the session the refusal holds: the agent re-pins on every update
    // and must not put it back.
    pinCard(SRC, 'a', { unlessDismissed: true });
    expect(getCockpitState().pins[cardKey(SRC, 'a')]).toBeUndefined();

    const fresh = await reboot();
    // The removal took the placement off disk with it, so the board comes back
    // without the card...
    expect(fresh.getCockpitState().pins[cardKey(SRC, 'a')]).toBeUndefined();
    // ...and the next thing the agent publishes puts it back.
    fresh.publishCards(SRC, [{ id: 'a', title: 'A' }], Date.now());
    fresh.pinCard(SRC, 'a', { unlessDismissed: true });
    expect(fresh.getCockpitState().pins[cardKey(SRC, 'a')]?.auto).toBe(true);
  });

  it('what a human kept comes back as kept, never as a placement', async () => {
    publishCards(SRC, [{ id: 'a', title: 'A' }], Date.now());
    pinCard(SRC, 'a');
    const fresh = await reboot();
    expect(fresh.getCockpitState().pins[cardKey(SRC, 'a')]?.auto).toBe(false);
  });
});

describe('closing the finished ones', () => {
  /**
   * 🪤 `publishCards` REPLACES the module's snapshot, so pinning card by card
   * with one publish each wiped the previous card and the first version of
   * these tests failed on its own helper. The list accumulates and is
   * republished whole, which is also what a real module does.
   */
  const published: { id: string; title: string; state: string | null }[] = [];
  function pin(id: string, state: string | null, opts: { byHand?: boolean; level?: 'hud' | 'plane' } = {}) {
    published.push({ id, title: id, state });
    publishCards(SRC, published, NOW);
    pinCard(SRC, id, {
      level: opts.level ?? 'hud',
      at: { x: 0, y: 0 },
      ...(opts.byHand ? {} : { unlessDismissed: true }),
    });
  }
  beforeEach(() => { published.length = 0; });

  it('takes the states the AGENT declared terminal, and only those', () => {
    /**
     * 🚨 Never inferred from silence. A session that has not spoken in an hour
     * may be finished, or may be thinking, and closing the second kind because
     * it was quiet throws away the card the person most needs.
     */
    publishCards(SRC, [
      { id: 'done', title: 'D', state: 'done' },
      { id: 'closed', title: 'C', state: 'closed' },
      { id: 'working', title: 'W', state: 'working' },
      { id: 'waiting', title: 'Wa', state: 'waiting' },
      { id: 'blocked', title: 'B', state: 'blocked' },
    ], NOW);
    for (const id of ['done', 'closed', 'working', 'waiting', 'blocked']) {
      pinCard(SRC, id, { unlessDismissed: true, at: { x: 0, y: 0 } });
    }
    const keys = finishedPins(getCockpitState(), true);
    expect(keys.sort()).toEqual([cardKey(SRC, 'closed'), cardKey(SRC, 'done')].sort());
  });

  it('never touches a module that declares no state at all', () => {
    // Ariadne publishes `live`/`idle` and deliberately never claims a session
    // finished (doc 93). An idle card of hers must not be swept up as "done".
    publishCards(SRC, [{ id: 'a', title: 'A', tone: 'idle', seenAt: new Date(NOW - 9e6).toISOString() }], NOW);
    pinCard(SRC, 'a', { unlessDismissed: true, at: { x: 0, y: 0 } });
    expect(finishedPins(getCockpitState(), true)).toEqual([]);
    expect(closeFinished(true)).toBe(0);
    expect(pinnedIds(SRC)).toEqual(['a']);
  });

  it('spares what the human pinned by hand, unless asked', () => {
    // ⚖️ A placement goes without ceremony; a pin the person made is a
    // standing choice, and removing it is work taken off their board.
    pin('placed', 'done');
    pin('kept', 'done', { byHand: true });

    expect(finishedPins(getCockpitState(), false)).toEqual([cardKey(SRC, 'placed')]);
    expect(finishedPins(getCockpitState(), true).sort())
      .toEqual([cardKey(SRC, 'kept'), cardKey(SRC, 'placed')].sort());

    expect(closeFinished(false)).toBe(1);
    expect(pinnedIds(SRC)).toEqual(['kept']);
    expect(closeFinished(true)).toBe(1);
    expect(pinnedIds(SRC)).toEqual([]);
  });

  it('clears the screen and the plane in one press', () => {
    // "All of them" means both levels: a card is not spared by being on the
    // plane rather than pinned to the screen.
    pin('onHud', 'done', { level: 'hud' });
    pin('onPlane', 'done', { level: 'plane' });
    expect(closeFinished(true)).toBe(2);
    expect(pinnedIds(SRC)).toEqual([]);
  });

  it('records each one as a refusal, so the module does not put it straight back', () => {
    // 🚨 A bulk path that deleted pins without going through unpinCard would
    // be undone by the next publish, one scan later.
    pin('a', 'done');
    closeFinished(true);
    expect(isDismissed(SRC, 'a')).toBe(true);
    pinCard(SRC, 'a', { unlessDismissed: true, at: { x: 0, y: 0 } });
    expect(pinnedIds(SRC)).toEqual([]);
  });

  it('counts nothing and closes nothing on an empty board', () => {
    expect(finishedPins(getCockpitState(), true)).toEqual([]);
    expect(closeFinished(true)).toBe(0);
  });
});

describe('agent.exportConversation', () => {
  /**
   * The only action here that writes to the disk. What this pins is the shape
   * of every answer: a refusal is a plain result, never a throw across the
   * bridge, because a cartridge that gets an exception where it expected a
   * result renders it as nothing happening.
   *
   * 🪤 Only `window.mnemo` is stubbed, and it is restored. Replacing
   * `globalThis.window` wholesale took jsdom's localStorage with it, and the
   * store tests above run on that — a leak that would have surfaced as an
   * unrelated failure in whatever ran next.
   */
  let realMnemo: unknown;
  beforeEach(() => { realMnemo = (window as unknown as { mnemo?: unknown }).mnemo; });
  afterEach(() => { (window as unknown as { mnemo?: unknown }).mnemo = realMnemo; });

  function host(exportMarkdown: (p: unknown) => unknown) {
    (window as unknown as { mnemo: unknown }).mnemo = { cockpit: { exportMarkdown } };
  }

  const call = (payload: unknown) => cockpitExportConversation(payload);

  it('passes the transcript through and answers with what the host wrote', async () => {
    let seen: unknown = null;
    host(p => {
      seen = p;
      return Promise.resolve({ success: true, data: { file: 'C:/t/a/conversation.md', turns: 529, skipped: 3 } });
    });
    const res = await call({
      transcript: '  C:/t/a.jsonl  ', title: 'Session a',
      who: { human: 'Humain', assistant: 'Assistant' },
    });
    expect(res).toEqual({ success: true, file: 'C:/t/a/conversation.md', turns: 529, skipped: 3 });
    // Trimmed, and the two voice labels travel: nothing about the wording is
    // invented main-side.
    expect(seen).toEqual({
      transcript: 'C:/t/a.jsonl', title: 'Session a',
      who: { human: 'Humain', assistant: 'Assistant' },
    });
  });

  it('refuses an empty transcript by NAME, without calling the host', async () => {
    let called = false;
    host(() => { called = true; return Promise.resolve({ success: true }); });
    for (const bad of [{}, { transcript: '' }, { transcript: '   ' }, { transcript: 42 }, null]) {
      const res = await call(bad);
      expect(res.success).toBe(false);
      expect((res as { error: string }).error).toContain('transcript');
    }
    expect(called).toBe(false);
  });

  it('drops a half-written pair of voice labels rather than inventing one', async () => {
    // 🎭 One label without the other is not a pair. The lib falls back to
    // English when it gets none, which is a stated default; a half pair would
    // put one invented word in the document.
    let seen: { who?: unknown } = {};
    host(p => {
      seen = p as { who?: unknown };
      return Promise.resolve({ success: true, data: { file: 'f', turns: 1, skipped: 0 } });
    });
    await call({ transcript: 'a.jsonl', who: { human: 'Humain' } });
    expect(seen.who).toBeUndefined();
  });

  it('carries the host refusal through, and never invents a success', async () => {
    host(() => Promise.resolve({ success: false, error: 'OUTSIDE_HARNESS' }));
    expect(await call({ transcript: 'C:/elsewhere/a.jsonl' }))
      .toEqual({ success: false, error: 'OUTSIDE_HARNESS' });

    // A success with no payload is not a success: the caller needs the path.
    host(() => Promise.resolve({ success: true }));
    expect((await call({ transcript: 'a.jsonl' })).success).toBe(false);
  });

  it('turns a throw into a result', async () => {
    // 🚨 A refused permission arrives as an exception. Letting it cross the
    // bridge is how "the button does nothing" happens.
    host(() => { throw new Error('PERMISSION_DENIED'); });
    const res = await call({ transcript: 'a.jsonl' });
    expect(res.success).toBe(false);
    expect((res as { error: string }).error).toContain('PERMISSION_DENIED');
  });
});

/**
 * A plane pin without a spot is UNPLACED: the layer that first draws it gives
 * it one, against the camera of the board it appears on. The door and the
 * bridge write such pins (they run against cameras nobody looks at), and this
 * is the seam between them and the layer.
 */
describe('a pin with no place yet', () => {
  it('is unplaced on the plane, and placed in its corner on the HUD', () => {
    pinCard(SRC, 'a', { level: 'plane' });
    pinCard(SRC, 'b', { level: 'hud' });
    expect(getCockpitState().pins[cardKey(SRC, 'a')]!.unplaced).toBe(true);
    // 🚨 Absent, not false: absent is the spelling of "placed" on disk.
    expect('unplaced' in getCockpitState().pins[cardKey(SRC, 'b')]!).toBe(false);
  });

  it('is placed the moment a spot is asked for', () => {
    pinCard(SRC, 'a', { level: 'plane', at: { x: 30, y: 40 } });
    expect('unplaced' in getCockpitState().pins[cardKey(SRC, 'a')]!).toBe(false);
  });

  it('placePins gives several their place in ONE write and drops the flag', () => {
    pinCard(SRC, 'a', { level: 'plane' });
    pinCard(SRC, 'b', { level: 'plane' });
    const heard = vi.fn();
    window.addEventListener(COCKPIT_CHANGE_EVENT, heard);
    placePins({ [cardKey(SRC, 'a')]: { x: 10, y: 20 }, [cardKey(SRC, 'b')]: { x: 10, y: 130 } });
    window.removeEventListener(COCKPIT_CHANGE_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(1);
    const a = getCockpitState().pins[cardKey(SRC, 'a')]!;
    const b = getCockpitState().pins[cardKey(SRC, 'b')]!;
    expect([a.x, a.y, b.x, b.y]).toEqual([10, 20, 10, 130]);
    expect('unplaced' in a).toBe(false);
    expect('unplaced' in b).toBe(false);
    // And on disk, the same: a reload must not bring the flag back.
    const disk = JSON.parse(localStorage.getItem(COCKPIT_PINS_KEY)!) as Record<string, Record<string, unknown>>;
    expect('unplaced' in disk[cardKey(SRC, 'a')]!).toBe(false);
  });

  it('placePins refuses a non-finite spot for that key alone, and ignores keys that are not pins', () => {
    pinCard(SRC, 'a', { level: 'plane' });
    pinCard(SRC, 'b', { level: 'plane' });
    placePins({ [cardKey(SRC, 'a')]: { x: Number.NaN, y: 0 }, [cardKey(SRC, 'b')]: { x: 1, y: 2 }, 'nobody::x': { x: 0, y: 0 } });
    expect(getCockpitState().pins[cardKey(SRC, 'a')]!.unplaced).toBe(true);
    expect(getCockpitState().pins[cardKey(SRC, 'b')]).toMatchObject({ x: 1, y: 2 });
    expect(getCockpitState().pins['nobody::x']).toBeUndefined();
  });

  it('placePins writes nothing when nothing moves', () => {
    pinCard(SRC, 'a', { level: 'plane', at: { x: 5, y: 6 } });
    const heard = vi.fn();
    window.addEventListener(COCKPIT_CHANGE_EVENT, heard);
    placePins({ [cardKey(SRC, 'a')]: { x: 5, y: 6 } });
    window.removeEventListener(COCKPIT_CHANGE_EVENT, heard);
    expect(heard).not.toHaveBeenCalled();
  });

  it('survives a restart still waiting for its place', async () => {
    publishCards(SRC, [{ id: 'a', title: 'Waiting', seenAt: new Date().toISOString(), lines: [] }]);
    pinCard(SRC, 'a', { level: 'plane', card: { id: 'a', title: 'Waiting' } });
    vi.resetModules();
    const fresh = await import('./cockpitStore');
    const pin = fresh.getCockpitState().pins[cardKey(SRC, 'a')]!;
    expect(pin.level).toBe('plane');
    expect(pin.unplaced).toBe(true);
    // 🪤 A HUD pin can never be unplaced, whatever the disk says: a hand-edited
    // or older file must not park a screen card in limbo.
    localStorage.setItem(COCKPIT_PINS_KEY, JSON.stringify({
      [cardKey(SRC, 'h')]: { level: 'hud', x: 1, y: 2, unplaced: true },
    }));
    vi.resetModules();
    const again = await import('./cockpitStore');
    again.pinCard(SRC, 'zz');
    expect('unplaced' in again.getCockpitState().pins[cardKey(SRC, 'h')]!).toBe(false);
  });
});
