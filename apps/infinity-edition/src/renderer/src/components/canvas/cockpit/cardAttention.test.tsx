// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cardAttention.test.tsx — "a press anywhere on the card is the eye arriving"
 * (doc 110 §9.2), measured on both layers against the real hold library.
 *
 * The HUD used to flip the RAW `window.attention(false)` switch while the
 * door still HELD the flash for that session: the library then believed the
 * flash was on, and the next session to ask for the eye changed no union and
 * reached the window with nothing. The plane — where a card ARRIVES since
 * §14.3 — had no press at all, so a `waiting` card there flashed until the
 * session's next Stop. Both found by the verifier pass on 2026-09-26.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import CockpitHudLayer from './CockpitHudLayer';
import CockpitPlaneLayer from './CockpitPlaneLayer';
import { answerExternalUpdate, agentSourceId } from './agentDoor';
import { releaseCardAttention } from './cardAttention';
import { patchPin, resetCockpitForTests } from './cockpitStore';
import { cardKey } from './cockpitModel';
import { attentionHolders, resetWindowAttention } from '../../../lib/windowAttention';
import {
  attachCanvasElement, setCanvasPan, setCanvasZoom, setCanvasNeutralized, markCanvasBootSettled, resetPlaneLookableForTests,
} from '../canvasPan';
import { resetCockpitFieldsForTests } from './useCockpitFields';
import { resetCockpitPaletteForTests } from './useCockpitPalette';
import { mockMnemo } from '../../../../../test/setup';

const A = 'aaaaaaaa-0000-0000-0000-000000000001';
const B = 'bbbbbbbb-0000-0000-0000-000000000002';

beforeEach(() => {
  resetCockpitForTests();
  resetCockpitFieldsForTests();
  resetCockpitPaletteForTests();
  resetWindowAttention();
  resetPlaneLookableForTests();
  setCanvasNeutralized(false);
  attachCanvasElement({ clientWidth: 1200, clientHeight: 800 } as unknown as HTMLElement);
  setCanvasPan(0, 0);
  setCanvasZoom(1);
  markCanvasBootSettled();
  (mockMnemo.window.attention as unknown) = vi.fn();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => {
  cleanup();
  attachCanvasElement(null);
  vi.restoreAllMocks();
});

const attention = () => mockMnemo.window.attention as unknown as ReturnType<typeof vi.fn>;
const calls = () => attention().mock.calls.map(c => c[0]);

describe('releaseCardAttention', () => {
  it('lets go of the hold the door took under the card\'s source id — the two must agree on the name', () => {
    answerExternalUpdate({ requestId: 'r', session: A, state: 'waiting', source: 'x' });
    expect(attentionHolders()).toEqual([agentSourceId(A)]);
    releaseCardAttention(agentSourceId(A));
    expect(attentionHolders()).toEqual([]);
    expect(attention()).toHaveBeenLastCalledWith(false);
  });
});

describe('the eye arriving on the HUD', () => {
  it('a press releases the session\'s hold, so the NEXT session\'s ask reaches the window', () => {
    answerExternalUpdate({ requestId: 'r', session: A, state: 'waiting', source: 'x' });
    patchPin(cardKey(agentSourceId(A), A), { level: 'hud', x: 10, y: 10 });
    expect(attention()).toHaveBeenLastCalledWith(true);
    render(<CockpitHudLayer hidden={false} />);
    fireEvent.pointerDown(screen.getByText(`Session ${A.slice(0, 8)}`));
    expect(attention()).toHaveBeenLastCalledWith(false);
    expect(attentionHolders()).not.toContain(agentSourceId(A));
    attention().mockClear();
    answerExternalUpdate({ requestId: 'r2', session: B, state: 'waiting', source: 'x' });
    expect(calls()).toEqual([true]);
  });

  it('a press on a card that did not ask for the eye releases nothing', () => {
    answerExternalUpdate({ requestId: 'r', session: A, state: 'waiting', source: 'x' });
    answerExternalUpdate({ requestId: 'r2', session: B, state: 'working', source: 'x' });
    patchPin(cardKey(agentSourceId(B), B), { level: 'hud', x: 10, y: 10 });
    render(<CockpitHudLayer hidden={false} />);
    attention().mockClear();
    fireEvent.pointerDown(screen.getByText(`Session ${B.slice(0, 8)}`));
    expect(attentionHolders()).toContain(agentSourceId(A));
    expect(calls()).toEqual([]);
  });
});

describe('the eye arriving on the plane', () => {
  it('a press on the card releases the flash, and the session asking again re-arms it', () => {
    answerExternalUpdate({ requestId: 'r', session: A, state: 'waiting', source: 'x' });
    render(<CockpitPlaneLayer showCards />);
    // Placed at the first paint, drawn at the next.
    render(<CockpitPlaneLayer showCards />);
    attention().mockClear();
    fireEvent.pointerDown(screen.getAllByText(`Session ${A.slice(0, 8)}`)[0]!);
    expect(attention()).toHaveBeenLastCalledWith(false);
    expect(attentionHolders()).toEqual([]);
    // A new question from the same session is a new ask.
    answerExternalUpdate({ requestId: 'r2', session: A, state: 'waiting', status: 'another yes?', source: 'x' });
    expect(attention()).toHaveBeenLastCalledWith(true);
  });
});
