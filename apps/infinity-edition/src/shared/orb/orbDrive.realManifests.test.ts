// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbDrive on the REAL manifests (doc 149 §19): what the planner is shown for
 * the sentences of the field, read from the installed cartridges under apps/.
 * The model's answer cannot be replayed here (no key in tests); what CAN be
 * pinned is the scope and the actions it holds — the half of the drive that
 * decides whether the gesture is even possible.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { appBlock, driveScope, type DriveApp } from './orbDrive';
import { agentActionsFromManifest, agentGuideFromManifest } from '../plugins/cartridgeAgentActions';

const APPS_DIR = path.resolve(__dirname, '../../../..');

function app(dir: string, open: boolean): DriveApp {
  const manifest = JSON.parse(fs.readFileSync(path.join(APPS_DIR, dir, 'mnemo-plugin.json'), 'utf8')) as Record<string, unknown>;
  const actions = agentActionsFromManifest(manifest);
  if (!actions.ok) throw new Error(actions.error);
  return {
    cartridgeId: String(manifest.name), name: String(manifest.displayName ?? manifest.name), open,
    actions: actions.value, guide: agentGuideFromManifest(manifest) ?? undefined,
  };
}

describe('Vitrine Studio by voice, on its real manifest', () => {
  const vitrine = app('vitrine-studio', true);
  const atlas = app('mnemo-atlas', true);

  it('« crée une nouvelle scène dans Jardin » with the studio open: the planner is shown the studio, and no step there spends', () => {
    const scope = driveScope({ text: 'crée une nouvelle scène dans Jardin' }, [atlas, vitrine]);
    expect(scope.apps.map((a) => a.cartridgeId)).toContain(vitrine.cartridgeId);
    const block = appBlock(vitrine);
    expect(block).not.toMatch(/- makeScene:|- makeClip:/);
    expect(block).toMatch(/- createScene:/);
  });

  // Field 2026-10-13: the sentence names a room and no piece. createScene requires the piece, so the
  // planner could only answer « no steps » (the chat then said « dis Irina … ») or invent a piece.
  it('a step exists for a scene asked without its piece: newScene, free, nothing required, and the guide says when', () => {
    const newScene = vitrine.actions!.find((a) => a.id === 'newScene');
    expect(newScene).toMatchObject({ effect: 'write', required: [] });
    expect(Object.keys(newScene!.params)).toEqual(['piece', 'universe']);
    expect(vitrine.guide).toMatch(/newScene opens the studio's form/);
    expect(appBlock(vitrine)).toMatch(/How to drive it: .*newScene/);
  });
});
