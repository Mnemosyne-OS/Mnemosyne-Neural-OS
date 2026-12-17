// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * summonedOrbModel — which form the called orb takes, and where (doc 159).
 */
import { describe, it, expect } from 'vitest';
import { summonedOrbCentre, summonedOrbMount, summonedOrbPlan, SUMMONED_ORB_BOTTOM_GAP, SUMMONED_ORB_FIELD_ROOM, type SummonedOrbMountState, type SummonedOrbState } from './summonedOrbModel';
import { ORB_REST_SIZE } from '../../../../../shared/windows/floatingOrbModel';

const base: SummonedOrbState = { summoned: false, atRest: false, screenPinned: false, floatingPinned: false, displaced: false };

describe('summonedOrbPlan', () => {
  it('nothing to draw when nobody called her and the desktop is not empty', () => {
    expect(summonedOrbPlan(base)).toBe('hidden');
  });
  it('an empty desktop: she rests, the microphone closed', () => {
    expect(summonedOrbPlan({ ...base, atRest: true })).toBe('rest');
  });
  it('called: the conversation, empty desktop or not', () => {
    expect(summonedOrbPlan({ ...base, summoned: true })).toBe('live');
    expect(summonedOrbPlan({ ...base, summoned: true, atRest: true })).toBe('live');
  });
  it('never two orbs: one fixed on this screen takes the call', () => {
    expect(summonedOrbPlan({ ...base, summoned: true, screenPinned: true })).toBe('handOff');
  });
  it('a pinned orb, here or over every app, means no resting one in the middle', () => {
    expect(summonedOrbPlan({ ...base, atRest: true, screenPinned: true })).toBe('hidden');
    expect(summonedOrbPlan({ ...base, atRest: true, floatingPinned: true })).toBe('hidden');
  });
  it('🚨 a scenario panel takes her resting place; a call still opens her conversation (doc 164 §4)', () => {
    expect(summonedOrbPlan({ ...base, atRest: true, displaced: true })).toBe('hidden');
    expect(summonedOrbPlan({ ...base, summoned: true, displaced: true })).toBe('live');
  });
  it('the orb over every app lives in its own window: a call from here still talks here', () => {
    expect(summonedOrbPlan({ ...base, summoned: true, floatingPinned: true })).toBe('live');
  });
});

describe('summonedOrbCentre', () => {
  it('an empty desktop: the middle of the window', () => {
    expect(summonedOrbCentre({ w: 1600, h: 900 }, true)).toEqual({ cx: 800, cy: 450 });
  });
  it('windows on the board: bottom centre, clear of the rail', () => {
    expect(summonedOrbCentre({ w: 1600, h: 900 }, false))
      .toEqual({ cx: 800, cy: 900 - SUMMONED_ORB_BOTTOM_GAP - ORB_REST_SIZE / 2 });
  });
  it('with the text field under her, she rises by its room, or the field lands on the rail', () => {
    expect(summonedOrbCentre({ w: 1600, h: 900 }, false, true))
      .toEqual({ cx: 800, cy: 900 - SUMMONED_ORB_BOTTOM_GAP - SUMMONED_ORB_FIELD_ROOM - ORB_REST_SIZE / 2 });
    // The middle of an empty desktop has room enough: she does not move there.
    expect(summonedOrbCentre({ w: 1600, h: 900 }, true, true)).toEqual({ cx: 800, cy: 450 });
  });
});

describe('summonedOrbMount (doc 31 §14.5)', () => {
  const base: SummonedOrbMountState = {
    assistantOpen: false, summoned: false, listening: false, kept: false,
    deskEmpty: false, buildMode: false, maximized: false,
  };
  it('a board with windows and nothing asked: not on screen', () => {
    expect(summonedOrbMount(base).mounted).toBe(false);
  });
  it('a running listen keeps her on screen, resting, and offers no « Ranger »', () => {
    expect(summonedOrbMount({ ...base, listening: true, kept: true })).toEqual({ mounted: true, atRest: true, canPutAway: false, canClose: true });
  });
  it('🚨 the listen stopped: she stays (Tony, « un clic sur l’arrêt a fermé l’orbe »), and « Ranger » is offered', () => {
    expect(summonedOrbMount({ ...base, kept: true })).toEqual({ mounted: true, atRest: true, canPutAway: true, canClose: true });
  });
  it('an empty desktop keeps her resting anyway: « Ranger » would change nothing', () => {
    expect(summonedOrbMount({ ...base, kept: true, deskEmpty: true }).canPutAway).toBe(false);
  });
  it('the full-screen assistant unmounts her, kept or not', () => {
    expect(summonedOrbMount({ ...base, kept: true, listening: true, assistantOpen: true }).mounted).toBe(false);
  });
  it('a listen alone holds her on the board: no frame without her between a call and a listen', () => {
    expect(summonedOrbMount({ ...base, listening: true }).mounted).toBe(true);
  });
  it('« Ranger » is not offered during her conversation: its end puts her away already', () => {
    expect(summonedOrbMount({ ...base, kept: true, summoned: true }).canPutAway).toBe(false);
  });
  it('a conversation alone is not « at rest »', () => {
    expect(summonedOrbMount({ ...base, summoned: true })).toEqual({ mounted: true, atRest: false, canPutAway: false, canClose: true });
  });
  it('🚨 « Fermer l’orbe » on every orb on screen, resting on an empty desktop included (Tony, 2026-11-25)', () => {
    expect(summonedOrbMount({ ...base, deskEmpty: true }).canClose).toBe(true);
    expect(summonedOrbMount({ ...base, deskEmpty: true, kept: true }).canClose).toBe(true);
    expect(summonedOrbMount({ ...base, deskEmpty: true, listening: true }).canClose).toBe(true);
    expect(summonedOrbMount({ ...base, deskEmpty: true, summoned: true }).canClose).toBe(true);
    // Not on screen: nothing to close.
    expect(summonedOrbMount(base).canClose).toBe(false);
  });
  it('closed at rest, an empty desktop no longer brings her back', () => {
    expect(summonedOrbMount({ ...base, deskEmpty: true, closed: true }).mounted).toBe(false);
  });
  it('closed, a call still brings her (the close lasts until the next call)', () => {
    expect(summonedOrbMount({ ...base, deskEmpty: true, closed: true, summoned: true }).mounted).toBe(true);
    expect(summonedOrbMount({ ...base, deskEmpty: true, closed: true, kept: true }).mounted).toBe(true);
  });
});
