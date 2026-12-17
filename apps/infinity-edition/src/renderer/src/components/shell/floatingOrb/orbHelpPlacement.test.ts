// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * orbHelpPlacement — the free area the called orb and her help card live in,
 * and where the card goes (doc 159 §12): beside her, never on the rail, never
 * on her answer, and where the person dragged it.
 */
import { describe, it, expect } from 'vitest';
import {
  HELP_CARD_EST_H, HELP_CARD_GAP, HELP_CARD_MARGIN, HELP_CARD_MIN_H, HELP_CARD_W,
  clampHelpCard, orbFreeArea, placeHelpCard, type HelpCardPlace, type PlaceBox,
} from './orbHelpPlacement';
import { orbWindowBounds } from '../../../../../shared/windows/floatingOrbModel';
import { NAV_RAIL_PX } from '../shellCardStackTop';

const VIEW = { w: 1920, h: 1080 };

/** The card as drawn: its usual height, or less when it was given less room. */
const cardBox = (p: HelpCardPlace): PlaceBox => ({ x: p.x, y: p.y, width: HELP_CARD_W, height: Math.min(HELP_CARD_EST_H, p.maxHeight) });
const overlaps = (a: PlaceBox, b: PlaceBox) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const asBox = (r: { x: number; y: number; width: number; height: number }): PlaceBox => r;

describe('orbFreeArea — the window minus the chrome', () => {
  it('a rail at the bottom: its band is left out, and the title bar on top', () => {
    const free = orbFreeArea(VIEW, 'bottom');
    expect(free.x).toBe(0);
    expect(free.y).toBeGreaterThanOrEqual(36);
    expect(free.y + free.height).toBe(VIEW.h - NAV_RAIL_PX);
    expect(free.width).toBe(VIEW.w);
  });

  it('a rail on each other edge takes its band there', () => {
    expect(orbFreeArea(VIEW, 'left').x).toBe(NAV_RAIL_PX);
    expect(orbFreeArea(VIEW, 'right').x + orbFreeArea(VIEW, 'right').width).toBe(VIEW.w - NAV_RAIL_PX);
    expect(orbFreeArea(VIEW, 'top').y).toBe(orbFreeArea(VIEW, 'bottom').y + NAV_RAIL_PX);
  });
});

describe('placeHelpCard — beside her', () => {
  const free = orbFreeArea(VIEW, 'bottom');
  // In a conversation at the bottom centre: the case of Tony's capture.
  const live = asBox(orbWindowBounds(960, 900, 'live', free));

  it('her live box itself stays off the rail', () => {
    expect(live.y + live.height).toBeLessThanOrEqual(VIEW.h - NAV_RAIL_PX);
  });

  it('goes to her left, its top on hers, off the rail and off her answer', () => {
    const p = placeHelpCard(free, live, null);
    expect(p.x).toBe(live.x - HELP_CARD_GAP - HELP_CARD_W);
    expect(p.y).toBe(live.y);
    expect(p.y + p.maxHeight).toBeLessThanOrEqual(VIEW.h - NAV_RAIL_PX);
    expect(overlaps(cardBox(p), live)).toBe(false);
  });

  it('to her right when her left has no room for it', () => {
    const atLeft = asBox(orbWindowBounds(300, 900, 'live', free));
    const p = placeHelpCard(free, atLeft, null);
    expect(p.x).toBe(atLeft.x + atLeft.width + HELP_CARD_GAP);
    expect(overlaps(cardBox(p), atLeft)).toBe(false);
  });

  it('above her when no side has its width, never on the rail', () => {
    const narrow = orbFreeArea({ w: 1024, h: 900 }, 'bottom');
    const orb = asBox(orbWindowBounds(512, 800, 'live', narrow));
    const p = placeHelpCard(narrow, orb, null);
    expect(overlaps(cardBox(p), orb)).toBe(false);
    expect(p.y + p.maxHeight).toBeLessThanOrEqual(orb.y);
    expect(p.maxHeight).toBeGreaterThanOrEqual(HELP_CARD_MIN_H);
  });

  it('below her when she is at the top and no side has its width', () => {
    const narrow = orbFreeArea({ w: 1024, h: 1080 }, 'bottom');
    const orb = asBox(orbWindowBounds(512, 0, 'live', narrow));
    const p = placeHelpCard(narrow, orb, null);
    expect(p.y).toBe(orb.y + orb.height + HELP_CARD_GAP);
    expect(p.y + p.maxHeight).toBeLessThanOrEqual(1080 - NAV_RAIL_PX);
  });

  it('a resting orb low on the board: the card rises so its usual height fits above the rail', () => {
    const rest = asBox(orbWindowBounds(960, 900, 'rest', free));
    const p = placeHelpCard(free, rest, null);
    expect(p.maxHeight).toBe(HELP_CARD_EST_H);
    expect(p.y + p.maxHeight).toBe(VIEW.h - NAV_RAIL_PX - HELP_CARD_MARGIN);
  });
});

describe('placeHelpCard — where the person left it', () => {
  const free = orbFreeArea(VIEW, 'bottom');
  const live = asBox(orbWindowBounds(960, 900, 'live', free));

  it('kept where it was dropped when she is not under it', () => {
    expect(placeHelpCard(free, live, { x: 1500, y: 100 })).toMatchObject({ x: 1500, y: 100 });
  });

  it('a place past the window comes back inside the free area, never on the rail', () => {
    const p = placeHelpCard(free, live, { x: 9000, y: 9000 });
    expect(p.x + HELP_CARD_W).toBe(VIEW.w - HELP_CARD_MARGIN);
    expect(p.y + p.maxHeight).toBeLessThanOrEqual(VIEW.h - NAV_RAIL_PX);
  });

  it('a place she now covers is pushed off her box, the shortest way', () => {
    // Dropped just left of her middle: the shortest way out is to her left.
    const p = placeHelpCard(free, live, { x: live.x + 40, y: live.y + 20 });
    expect(overlaps(cardBox(p), live)).toBe(false);
    expect(p.x).toBe(live.x - HELP_CARD_GAP - HELP_CARD_W);
    expect(p.y).toBe(live.y + 20);
    // And to her right when that is the shorter way.
    const r = placeHelpCard(free, live, { x: live.x + live.width - 60, y: live.y + 20 });
    expect(r.x).toBe(live.x + live.width + HELP_CARD_GAP);
  });
});

describe('clampHelpCard — what a drag shows and a release saves', () => {
  it('keeps the whole card inside the free area, its usual height above the rail', () => {
    const free = orbFreeArea(VIEW, 'bottom');
    expect(clampHelpCard({ x: -500, y: -500 }, free)).toEqual({ x: free.x + HELP_CARD_MARGIN, y: free.y + HELP_CARD_MARGIN });
    const far = clampHelpCard({ x: 9000, y: 9000 }, free);
    expect(far.x + HELP_CARD_W).toBe(VIEW.w - HELP_CARD_MARGIN);
    expect(far.y + HELP_CARD_EST_H).toBe(VIEW.h - NAV_RAIL_PX - HELP_CARD_MARGIN);
  });
});
