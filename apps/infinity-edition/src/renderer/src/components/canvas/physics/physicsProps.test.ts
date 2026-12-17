// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * physicsProps.test.ts — the catalogue's ids, where a new prop lands, how a
 * moved one is kept on the floor, and the remembered decor. Whether each prop
 * compiles and stays still is measured against the real engine (wasm), which
 * vitest's jsdom does not load: see the commit.
 */
import { describe, it, expect } from 'vitest';
import {
  PHYSICS_PROPS, MAX_PROPS, FLOOR_REACH, composeSceneXml, addProp, removeProp, moveProp,
  clampPose, propIndexOfGeomName, parsePropsBySceneJson, slotPose, keepsState, type PlacedProp,
} from './physicsProps';

const SCENE = '<mujoco><worldbody><geom type="plane" size="6 6 0.1"/></worldbody></mujoco>';
const at = (id: string, x: number, y: number, yawDeg = 0): PlacedProp => ({ id, x, y, yawDeg });

describe('physics props', () => {
  it('🚨 the ids are the ones a remembered decor points at', () => {
    expect(PHYSICS_PROPS.map(p => p.id)).toEqual([
      'arcade-cabinet', 'pinball', 'babyfoot', 'basket-hoop', 'punching-bag', 'plant', 'crates', 'ball',
    ]);
  });

  it('🪤 each prop is wrapped in a <frame>, never a <body> (a free joint must stay top level)', () => {
    const xml = composeSceneXml(SCENE, [at('ball', 1, 2, 30)]);
    expect(xml).toContain('<frame name="prop0-ball" pos="1.000 2.000 0" euler="0 0 30.0">');
    expect(xml.indexOf('<frame')).toBeLessThan(xml.indexOf('</worldbody>'));
  });

  it('no prop, or only unknown ones = the scene unchanged', () => {
    expect(composeSceneXml(SCENE, [])).toBe(SCENE);
    expect(composeSceneXml(SCENE, [at('gone', 0, 0)])).toBe(SCENE);
  });

  it('every slot faces the centre and none stands in front (−y, where the camera is)', () => {
    for (let n = 0; n < MAX_PROPS; n++) {
      const { x, y, yawDeg } = slotPose(n);
      const a = (yawDeg * Math.PI) / 180;
      // The prop's front is local −y, turned by yaw: (sin a, −cos a).
      const front = [Math.sin(a), -Math.cos(a)];
      const toCentre = [-x, -y].map(v => v / Math.hypot(x, y));
      expect(front[0]! * toCentre[0]! + front[1]! * toCentre[1]!).toBeCloseTo(1, 6);
      expect(y).toBeGreaterThan(-1);
    }
  });

  it('a new prop lands on the first slot nothing stands near', () => {
    const first = addProp([], 'ball');
    expect(first).toEqual([{ id: 'ball', ...slotPose(0) }]);
    // Slot 0 is taken by a prop that was moved onto it, slot 1 is free.
    const s0 = slotPose(0);
    expect(addProp([at('plant', s0.x + 0.3, s0.y)], 'ball')?.[1]).toEqual({ id: 'ball', ...slotPose(1) });
    // The prop that stood on slot 0 was moved away: slot 0 is free again.
    expect(addProp([at('plant', -4, -4)], 'ball')?.[1]).toEqual({ id: 'ball', ...slotPose(0) });
  });

  it('a full scene refuses a new prop', () => {
    const full = Array.from({ length: MAX_PROPS }, (_, n) => ({ id: 'ball', ...slotPose(n) }));
    expect(addProp(full, 'plant')).toBeNull();
  });

  it('removing one keeps every other prop where it stands', () => {
    const props = [at('ball', 1, 1), at('plant', 2, 2), at('crates', 3, 3)];
    expect(removeProp(props, 1)).toEqual([at('ball', 1, 1), at('crates', 3, 3)]);
  });

  it('a moved prop stays on the floor and its turn is wrapped', () => {
    expect(clampPose(9, -9, 370)).toEqual({ x: FLOOR_REACH, y: -FLOOR_REACH, yawDeg: 10 });
    expect(clampPose(0, 0, -190).yawDeg).toBe(170);
    expect(moveProp([at('ball', 1, 1), at('plant', 2, 2)], 1, 0.5, -0.5, 45))
      .toEqual([at('ball', 1, 1), at('plant', 0.5, -0.5, 45)]);
  });

  it('a geom name says which prop it belongs to; the scene\'s own say none', () => {
    expect(propIndexOfGeomName('prop3-pot')).toBe(3);
    expect(propIndexOfGeomName('cabprop11-shell')).toBe(11);
    expect(propIndexOfGeomName('cab1-shell')).toBeNull();
    expect(propIndexOfGeomName('floor')).toBeNull();
    expect(propIndexOfGeomName(null)).toBeNull();
  });

  it('🚨 a rebuild keeps the motion of what did not move, never another prop\'s', () => {
    const before = [at('ball', 1, 1), at('pinball', 2, 2)];
    // The scene's own bodies always keep theirs.
    expect(keepsState('torso', before, [])).toBe(true);
    // Moving the pinball: the ball keeps its motion, the pinball starts fresh.
    const moved = moveProp(before, 1, 3, 0, 90);
    expect(keepsState('prop0-ball', before, moved)).toBe(true);
    expect(keepsState('prop1-ball', before, moved)).toBe(false);
    // Taking the first away shifts the indices: prop0 is now the pinball, and
    // the name prop0-ball must not hand it the old ball's motion.
    expect(keepsState('prop0-ball', before, removeProp(before, 0))).toBe(false);
    // A new prop has nothing to keep.
    expect(keepsState('prop2-ball', before, [...before, at('ball', 0, 3)])).toBe(false);
  });

  it('🎭 the remembered decor: junk dropped, a pose put back on the floor, cut at the cap', () => {
    expect(parsePropsBySceneJson(null)).toEqual({});
    expect(parsePropsBySceneJson('not json')).toEqual({});
    expect(parsePropsBySceneJson('[1,2]')).toEqual({});
    expect(parsePropsBySceneJson(JSON.stringify({
      a: [at('ball', 1, 2, 30), at('gone', 0, 0), { id: 'plant', x: 'far', y: 0, yawDeg: 0 }, at('crates', 40, 0)],
      b: 'ball',
      d: Array.from({ length: 40 }, () => at('ball', 0, 0)),
    }))).toEqual({
      a: [at('ball', 1, 2, 30), at('crates', FLOOR_REACH, 0)],
      d: Array.from({ length: MAX_PROPS }, () => at('ball', 0, 0)),
    });
  });

  it('a decor written before props could be moved keeps each prop on its slot', () => {
    expect(parsePropsBySceneJson(JSON.stringify({ a: ['ball', null, 'plant'] }))).toEqual({
      a: [{ id: 'ball', ...slotPose(0) }, { id: 'plant', ...slotPose(2) }],
    });
  });
});
