// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * physicsScenes.test.ts — the scenes' ids are stable and the order wraps.
 * Whether the MJCF compiles and behaves is measured against the real engine
 * (wasm), which vitest's jsdom does not load: see the note in the commit.
 */
import { describe, it, expect } from 'vitest';
import { PHYSICS_SCENES, stepScene, sceneById } from './physicsScenes';

describe('physics scenes', () => {
  it('🚨 the ids are the ones a remembered choice points at', () => {
    expect(PHYSICS_SCENES.map(s => s.id)).toEqual([
      'mech:newton-cradle', 'mech:simple-pendulum', 'mech:double-pendulum',
      'mech:robot-arm', 'body:ragdoll', 'mech:playground', 'room:arcade',
    ]);
  });

  it('every scene is MJCF with a world body', () => {
    for (const s of PHYSICS_SCENES) {
      expect(s.xml.trim().startsWith('<mujoco')).toBe(true);
      expect(s.xml).toContain('<worldbody>');
    }
  });

  it('next and previous wrap around', () => {
    const last = PHYSICS_SCENES[PHYSICS_SCENES.length - 1]!;
    expect(stepScene(last.id, 1).id).toBe(PHYSICS_SCENES[0]!.id);
    expect(stepScene(PHYSICS_SCENES[0]!.id, -1).id).toBe(last.id);
  });

  it('🎭 an unknown id falls back to the first scene', () => {
    expect(sceneById('mech:gone').id).toBe(PHYSICS_SCENES[0]!.id);
    expect(sceneById(null).id).toBe(PHYSICS_SCENES[0]!.id);
    expect(stepScene('mech:gone', 1).id).toBe(PHYSICS_SCENES[0]!.id);
  });
});
