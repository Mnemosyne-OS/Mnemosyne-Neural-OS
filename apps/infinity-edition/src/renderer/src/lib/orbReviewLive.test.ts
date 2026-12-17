// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The live feed of the voice-command review (doc 207 §11.8): a heard turn is
 * noted at once, the model's answer lands on its own turn, the feed keeps the
 * last LIVE_MAX turns, newest first.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LIVE_MAX, liveTurns, noteOrbTurn, resetLiveTurns, settleOrbTurn, subscribeLiveTurns } from './orbReviewLive';

beforeEach(() => resetLiveTurns());

describe('orbReviewLive', () => {
  it('a turn the orb acted on has no model step; one nobody took starts in checking', () => {
    noteOrbTurn({ text: "Ouvre l'agenda", routed: 'window', drive: false, acted: true });
    noteOrbTurn({ text: 'mets de la musique', routed: 'ask', drive: false, acted: false });
    const [asked, acted] = liveTurns();
    expect(asked!.review).toEqual({ state: 'checking' });
    expect(acted!.review).toBeUndefined();
  });

  it("main's answer lands on its own turn: read, skipped or failed", () => {
    const a = noteOrbTurn({ text: 'a', routed: 'ask', drive: false, acted: false, at: 1_000 });
    const b = noteOrbTurn({ text: 'b', routed: 'ask', drive: false, acted: false, at: 2_000 });
    const c = noteOrbTurn({ text: 'c', routed: 'ask', drive: false, acted: false, at: 3_000 });
    settleOrbTurn(a, { success: true, data: { kind: 'action', confidence: 0.93, flagged: true } }, 1_400);
    settleOrbTurn(b, { success: true, data: { skipped: 'off' } });
    settleOrbTurn(c, { success: false, error: 'TIMEOUT' });
    const byText = Object.fromEntries(liveTurns().map((x) => [x.text, x.review]));
    expect(byText.a).toEqual({ state: 'read', kind: 'action', confidence: 0.93, flagged: true, ms: 400 });
    expect(byText.b).toEqual({ state: 'skipped', reason: 'off' });
    expect(byText.c).toEqual({ state: 'failed', error: 'TIMEOUT' });
  });

  it('keeps the last LIVE_MAX turns, newest first, and ignores an answer for a turn already gone', () => {
    const first = noteOrbTurn({ text: 'first', routed: 'ask', drive: false, acted: false });
    for (let i = 0; i < LIVE_MAX; i++) noteOrbTurn({ text: `n${i}`, routed: 'window', drive: false, acted: true });
    expect(liveTurns()).toHaveLength(LIVE_MAX);
    expect(liveTurns()[0]!.text).toBe(`n${LIVE_MAX - 1}`);
    const before = liveTurns();
    settleOrbTurn(first, { success: true, data: { skipped: 'off' } });
    expect(liveTurns()).toBe(before);
  });

  it('tells every subscriber, and an unsubscribed one hears nothing more', () => {
    const heard = vi.fn();
    const off = subscribeLiveTurns(heard);
    noteOrbTurn({ text: 'x', routed: 'ask', drive: false, acted: false });
    expect(heard).toHaveBeenCalledTimes(1);
    off();
    noteOrbTurn({ text: 'y', routed: 'ask', drive: false, acted: false });
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
