// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agentDoor.test.ts — an agent's update becomes a card that pins itself, the
 * human's removal holds while the session says the same thing and lifts when it
 * resumes, a closed session takes its card away, and the taskbar flashes only
 * for a card that is on the canvas.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { answerExternalUpdate, agentCardFrom, agentSourceId, fallbackTitle } from './agentDoor';
import { getCockpitState, pinnedCards, resetCockpitForTests, unpinCard } from './cockpitStore';
import { cardKey } from './cockpitModel';
import { attentionHolders, resetWindowAttention } from '../../../lib/windowAttention';
import { mockMnemo } from '../../../../../test/setup';

const SESSION = '8ce65ae2-a455-431b-b4ad-5903d88439a3';

function update(patch: Record<string, unknown> = {}) {
  return answerExternalUpdate({
    requestId: 'r1', session: SESSION, state: 'working', source: 'mnemosyne-mcp', ...patch,
  });
}

beforeEach(() => {
  resetCockpitForTests();
  resetWindowAttention();
  (mockMnemo.window.attention as unknown) = vi.fn();
});

describe('agentCardFrom', () => {
  it('declares the state and never invents a title', () => {
    const c = agentCardFrom({ requestId: 'r', session: SESSION, state: 'waiting', source: 's' }, 1_700_000_000_000);
    expect(c).toMatchObject({
      id: SESSION, title: fallbackTitle(SESSION), state: 'waiting', tone: 'alert',
      attention: true, seenAt: '2023-11-14T22:13:20.000Z', tree: null, pendingMail: null,
    });
    expect(fallbackTitle(SESSION)).toBe('Session 8ce65ae2');
  });

  it('waiting and blocked ask for the eye on their own; working and done do not', () => {
    const at = (state: string) => agentCardFrom({ requestId: 'r', session: 's', state: state as never, source: 's' }).attention;
    expect(at('waiting')).toBe(true);
    expect(at('blocked')).toBe(true);
    expect(at('working')).toBe(false);
    expect(at('done')).toBe(false);
    expect(agentCardFrom({ requestId: 'r', session: 's', state: 'done', source: 's', attention: true }).attention).toBe(true);
  });
});

describe('agentCardFrom › reply box (doc 133 lot 3)', () => {
  it('never carries the reply box over: a module that stopped offering it has none', () => {
    const before = agentCardFrom({ requestId: 'r', session: SESSION, state: 'waiting', source: 's', replyable: true } as never);
    expect(before.replyable).toBe(true);
    // herdr went silent: the next update offers no reply.
    const after = agentCardFrom({ requestId: 'r', session: SESSION, state: 'waiting', source: 's' }, Date.now(), before as never);
    expect(after.replyable).toBe(false);
  });
});

describe('answerExternalUpdate', () => {
  it('publishes the card under agent:<session> and pins it ON THE BOARD', () => {
    const res = update({ title: 'Widget épinglable', status: 'writing tests' });
    expect(res).toEqual({ requestId: 'r1', ok: true, pinned: true });
    const drawn = pinnedCards(getCockpitState(), 'plane');
    expect(drawn.length).toBe(1);
    expect(drawn[0]!.sourceId).toBe(agentSourceId(SESSION));
    expect(drawn[0]!.card).toMatchObject({ title: 'Widget épinglable', status: 'writing tests', state: 'working' });
  });

  /**
   * 🚨 The level is the whole feature, so it is asserted as a level and not
   * merely read through the plane list: a card arrives ANCHORED on the board,
   * and the screen stays empty until the human promotes one there. Fifty
   * agents cannot share a screen, and the one that follows you everywhere is
   * meant to be the one you chose.
   */
  it('arrives on the board and puts nothing on the screen', () => {
    update();
    const plane = pinnedCards(getCockpitState(), 'plane');
    expect(plane.length).toBe(1);
    expect(plane[0]!.pin.level).toBe('plane');
    expect(pinnedCards(getCockpitState(), 'hud')).toEqual([]);
  });

  /**
   * 🚨 The door computes NO spot. It runs whenever the agent speaks — during
   * boot, behind a maximized window, while another desktop is on screen — and
   * every spot it used to compute there was against a camera nobody was
   * looking at (field 2026-09-17, « mes tuiles partent en bas »). The pin
   * arrives UNPLACED and the plane layer places it at its first paint, against
   * the camera of the board that draws it (CockpitPlaneLayer.test.tsx).
   */
  it('arrives without a place: the layer that draws it decides where', () => {
    update();
    update({ session: 'other-session' });
    const both = pinnedCards(getCockpitState(), 'plane');
    expect(both.length).toBe(2);
    for (const c of both) expect(c.pin.unplaced).toBe(true);
  });

  it('🚨 a first arrival is a MODULE pin (auto), not a human keep — it expires and closes like one (sweep 2026-09-23)', () => {
    update({ title: 'first' });
    const pins = Object.values(getCockpitState().pins);
    expect(pins).toHaveLength(1);
    expect(pins[0]!.auto).toBe(true);
  });

  it('a later update refreshes the card without moving the pin', () => {
    update();
    const before = pinnedCards(getCockpitState(), 'plane')[0]!.pin;
    update({ state: 'done', status: 'all green' });
    const after = pinnedCards(getCockpitState(), 'plane');
    expect(after.length).toBe(1);
    expect(after[0]!.pin).toEqual(before);
    expect(after[0]!.card.state).toBe('done');
  });

  it('keeps the measured stats and the title through an update that carries none (the MCP tool never has them)', () => {
    update({ title: 'WIDGET CLAUDE ASSIST', stats: { startedAt: '2026-09-06T00:00:00.000Z', lastAt: '2026-09-06T01:00:00.000Z', files: 14, subagents: 2, transcript: 'C:/t/s.jsonl' } });
    update({ state: 'waiting', status: 'need a yes' });
    const card = pinnedCards(getCockpitState(), 'plane')[0]!.card;
    expect(card.title).toBe('WIDGET CLAUDE ASSIST');
    expect(card.stats).toMatchObject({ files: 14, subagents: 2, transcript: 'C:/t/s.jsonl' });
    expect(card.state).toBe('waiting');
    // Fresh stats replace the kept ones; a fallback title never overwrites a real one.
    update({ stats: { files: 15, subagents: 2 } });
    expect(pinnedCards(getCockpitState(), 'plane')[0]!.card.stats?.files).toBe(15);
    expect(pinnedCards(getCockpitState(), 'plane')[0]!.card.title).toBe('WIDGET CLAUDE ASSIST');
  });

  /**
   * The project and model lines were wiped by any update that carried no
   * `detail` (the MCP tool, the hook's resume after a blocked Stop) while the
   * title and the stats survived. Absent is "not said", `[]` is "nothing".
   */
  it('keeps the detail lines through an update that carries none, and clears them on an explicit empty list', () => {
    update({ detail: ['_MNEMOSYNE OS · main', 'claude-fable-5-1'] });
    update({ state: 'waiting' });
    expect(pinnedCards(getCockpitState(), 'plane')[0]!.card.lines).toEqual(['_MNEMOSYNE OS · main', 'claude-fable-5-1']);
    update({ detail: ['other'] });
    expect(pinnedCards(getCockpitState(), 'plane')[0]!.card.lines).toEqual(['other']);
    update({ detail: [] });
    expect(pinnedCards(getCockpitState(), 'plane')[0]!.card.lines).toEqual([]);
  });

  /**
   * 🚨 `unplaced` is a PLANE fact. Written on a HUD pin when the session asked
   * for another board, it survived "put on the board" and the keeper then
   * moved the card away from the spot the human dropped it on.
   */
  it('a board request re-places a PLANE card and leaves a HUD card where the human put it', async () => {
    const { setDesktopSource } = await import('./agentDoor');
    const { patchPin } = await import('./cockpitStore');
    setDesktopSource(() => [{ id: 'd1', name: 'Dev' }, { id: 'd2', name: 'SEO' }]);
    try {
      update({ desktop: 'Dev' });
      const key = cardKey(agentSourceId(SESSION), SESSION);
      // The human promotes it to the screen: placed, on the HUD.
      patchPin(key, { level: 'hud', x: 300, y: 200, unplaced: undefined });
      expect(update({ desktop: 'SEO' }).desktop).toEqual({ ok: true, name: 'SEO' });
      expect(getCockpitState().pins[key]).toMatchObject({ level: 'hud', desktopId: 'd2', x: 300, y: 200 });
      expect(getCockpitState().pins[key]!.unplaced).toBeUndefined();
      // Back on the plane, placed by hand: the SAME request re-places it there.
      patchPin(key, { level: 'plane', x: 50, y: 60 });
      update({ desktop: 'Dev' });
      expect(getCockpitState().pins[key]).toMatchObject({ level: 'plane', desktopId: 'd1', unplaced: true });
    } finally {
      setDesktopSource(null);
    }
  });

  /**
   * 🚨 Two writers on one card. The harness's `Stop` says « done » on every
   * end of turn, and an agent that asks through the tool ends its turn a
   * second later, to wait: seen on the first « À regarder » of doc 110
   * (2026-09-26), the tool's « waiting » lasted one second and the card read
   * « vient de finir ». A hook `done` keeps an ask ANOTHER source declared.
   */
  describe("the harness's « done » and an ask the agent declared", () => {
    const HOOK = 'agent-cockpit';
    const stats = { startedAt: '2026-09-26T10:00:00.000Z', lastAt: '2026-09-26T11:00:00.000Z', files: 50, subagents: 2 };

    it("keeps the ask (state, status, attention) and takes the hook's measures", () => {
      update({ state: 'waiting', status: 'Clique sur cette tuile', detail: ['Geste 1'], source: 'mnemosyne-mcp' });
      update({ state: 'done', status: 'Correctif commité', detail: ['_MNEMOSYNE OS · main'], stats, source: HOOK });
      const card = pinnedCards(getCockpitState(), 'plane')[0]!.card;
      expect(card).toMatchObject({ state: 'waiting', status: 'Clique sur cette tuile', attention: true, declaredBy: 'mnemosyne-mcp', lines: ['Geste 1'] });
      expect(card.stats).toMatchObject({ files: 50, subagents: 2 });
      expect(mockMnemo.window.attention).toHaveBeenLastCalledWith(true);
    });

    it('an ask the hook itself declared (a permission) is still cleared by its own Stop', () => {
      update({ state: 'waiting', detail: ['Claude needs your permission'], source: HOOK });
      update({ state: 'done', status: 'Done.', source: HOOK });
      const card = pinnedCards(getCockpitState(), 'plane')[0]!.card;
      expect(card).toMatchObject({ state: 'done', status: 'Done.', declaredBy: HOOK, attention: false });
    });

    it("the agent's own done, and the next prompt, clear the ask as before", () => {
      update({ state: 'waiting', source: 'mnemosyne-mcp' });
      update({ state: 'done', source: 'mnemosyne-mcp' });
      expect(pinnedCards(getCockpitState(), 'plane')[0]!.card.state).toBe('done');
      update({ state: 'waiting', source: 'mnemosyne-mcp' });
      update({ state: 'working', status: 'next prompt', source: HOOK });
      expect(pinnedCards(getCockpitState(), 'plane')[0]!.card).toMatchObject({ state: 'working', declaredBy: HOOK });
    });

    it('a kept ask is not a change of state: a removed card stays removed', () => {
      update({ state: 'waiting', source: 'mnemosyne-mcp' });
      unpinCard(agentSourceId(SESSION), SESSION);
      expect(update({ state: 'done', source: HOOK }).pinned).toBe(false);
    });
  });

  it('does not put back a card the human removed while the session says the same thing', () => {
    update();
    unpinCard(agentSourceId(SESSION), SESSION);
    // Still « working », like when it was removed: an agent republishing at
    // every milestone must not undo the gesture within seconds.
    const res = update();
    expect(res).toEqual({ requestId: 'r1', ok: true, pinned: false });
    expect(pinnedCards(getCockpitState(), 'plane')).toEqual([]);
    // The data still landed, in case the person pins it again.
    expect(getCockpitState().sources[agentSourceId(SESSION)]!.cards[0]!.state).toBe('working');
  });

  /**
   * 🚨 Tony, 2026-09-11: « je peux la fermer car c'est une conv qui est
   * terminée, mais je peux y revenir quelques temps après — la carte doit
   * pouvoir revenir ». Closing a finished conversation must not cost the
   * session for the rest of the day.
   */
  it('puts the card back when a session the human closed goes back to work', () => {
    update({ state: 'done' });
    unpinCard(agentSourceId(SESSION), SESSION);
    expect(pinnedCards(getCockpitState(), 'plane')).toEqual([]);

    const res = update({ state: 'working' });
    expect(res).toEqual({ requestId: 'r1', ok: true, pinned: true });
    expect(pinnedCards(getCockpitState(), 'plane').map(c => c.card.id)).toEqual([SESSION]);
  });

  /**
   * 🪤 The case the `typeof` guard broke: `forgetSource` drops the cards of a
   * closed session but LEAVES the dismissal, so the next update arrives with no
   * prior state at all. Refusing there meant a conversation closed after being
   * removed could never show its card again.
   */
  it('puts it back when a removed session was closed and later starts again', () => {
    update({ state: 'done' });
    unpinCard(agentSourceId(SESSION), SESSION);
    update({ state: 'closed' });
    expect(getCockpitState().sources[agentSourceId(SESSION)]).toBeUndefined();

    expect(update({ state: 'working' }).pinned).toBe(true);
    expect(pinnedCards(getCockpitState(), 'plane').map(c => c.card.id)).toEqual([SESSION]);
  });

  it('puts it back for a session that starts needing the human', () => {
    update();
    unpinCard(agentSourceId(SESSION), SESSION);
    expect(update({ state: 'waiting' }).pinned).toBe(true);
  });

  it('a session removed once stays away through repeats, and returns on the change', () => {
    update();
    unpinCard(agentSourceId(SESSION), SESSION);
    expect(update().pinned).toBe(false);
    expect(update().pinned).toBe(false);
    expect(update({ state: 'done' }).pinned).toBe(true);
  });

  it('a closed session takes its card and its pin away', () => {
    update();
    const res = update({ state: 'closed' });
    expect(res).toEqual({ requestId: 'r1', ok: true, pinned: false });
    expect(getCockpitState().sources[agentSourceId(SESSION)]).toBeUndefined();
    expect(getCockpitState().pins).toEqual({});
  });

  it('flashes the taskbar for a pinned card asking for the eye, and stops when it moves on', () => {
    update({ state: 'waiting' });
    expect(mockMnemo.window.attention).toHaveBeenLastCalledWith(true);
    update({ state: 'working' });
    expect(mockMnemo.window.attention).toHaveBeenLastCalledWith(false);
  });

  it('never flashes for a card that is not on the canvas', () => {
    // 🪤 The card has to stay OFF for this to test anything, so the session
    // repeats the state it was removed in. Asking for attention from a card
    // nobody can see is the failure; a session that RESUMES gets its card back
    // and is allowed to flash (see the removal tests above).
    update({ state: 'blocked' });
    unpinCard(agentSourceId(SESSION), SESSION);
    (mockMnemo.window.attention as ReturnType<typeof vi.fn>).mockClear();
    update({ state: 'blocked' });
    expect(mockMnemo.window.attention).not.toHaveBeenCalledWith(true);
    expect(attentionHolders()).toEqual([]);
  });

  it('one session moving on does not silence another that still waits (each holds its own flag)', () => {
    const OTHER = '11111111-2222-3333-4444-555555555555';
    update({ state: 'waiting' });
    expect(mockMnemo.window.attention).toHaveBeenLastCalledWith(true);
    // Session B's routine progress report used to switch the taskbar OFF here.
    answerExternalUpdate({ requestId: 'r2', session: OTHER, state: 'working', source: 'hook' });
    expect(mockMnemo.window.attention).toHaveBeenLastCalledWith(true);
    expect(attentionHolders()).toEqual([agentSourceId(SESSION)]);
    // Only the waiting session's own resolution lets go.
    update({ state: 'working' });
    expect(mockMnemo.window.attention).toHaveBeenLastCalledWith(false);
    expect(attentionHolders()).toEqual([]);
  });

  it('a closed session releases its flag; the human removing the card releases it too', () => {
    update({ state: 'waiting' });
    update({ state: 'closed' });
    expect(attentionHolders()).toEqual([]);
    expect(mockMnemo.window.attention).toHaveBeenLastCalledWith(false);

    update({ state: 'blocked' });
    expect(attentionHolders()).toEqual([agentSourceId(SESSION)]);
    unpinCard(agentSourceId(SESSION), SESSION);
    expect(attentionHolders()).toEqual([]);
    expect(mockMnemo.window.attention).toHaveBeenLastCalledWith(false);
  });

  it('answers a malformed request instead of throwing', () => {
    expect(answerExternalUpdate(null)).toEqual({ requestId: '', ok: false, error: 'BAD_REQUEST' });
    expect(answerExternalUpdate({ requestId: 'r9' })).toEqual({ requestId: 'r9', ok: false, error: 'NO_SESSION' });
  });
});
