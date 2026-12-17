// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb attached to an app (orb.summon from inside it, 2026-10-21): what
 * reads as an ORDER goes to that app first; conversation and window gestures
 * stay hers; a closed app frees her.
 */
import { afterEach, describe, it, expect } from 'vitest';
import { driveCandidate, noteOpenAppCommands } from './orbDriveRoute';
import { attachOrb, detachOrb, orbAttachment } from '../floatingOrb/orbAttachStore';
import type { VoiceResult } from './voiceCommands';

const GEV = '@mnemosyne-plugins/mnemo-gods-eye-view';
const ask = (text: string): VoiceResult => ({ kind: 'ask', text });

afterEach(() => { detachOrb(); noteOpenAppCommands([]); });

describe('the orb attached to an app', () => {
  it('sends an order to that app, given back if it cannot take it', () => {
    attachOrb(GEV, "God's Eye View");
    expect(driveCandidate('montre-moi les satellites', ask('montre-moi les satellites')))
      .toEqual({ text: 'montre-moi les satellites', appId: GEV, fromAsk: true });
  });

  it('keeps conversation hers: the sentences of the night of 2026-10-21 never reach the planner', () => {
    attachOrb(GEV, "God's Eye View");
    // Each of these cost 2 to 28 s of planner and one ended in « je n'ai pas réussi ».
    for (const said of ["C'est l'app God Eye View", 'Ok, je vais essayer de régler', "c'est l'application du globe"]) {
      expect(driveCandidate(said, ask(said))?.appId, said).toBeUndefined();
    }
  });

  it('freed, an order keeps her usual route (no app forced)', () => {
    attachOrb(GEV, "God's Eye View");
    detachOrb();
    expect(driveCandidate('montre-moi les satellites', ask('montre-moi les satellites'))?.appId).not.toBe(GEV);
  });

  it('opening another window is not taken from her', () => {
    attachOrb(GEV, "God's Eye View");
    const openAtlas: VoiceResult = { kind: 'action', id: 'cartridge:@mnemosyne-plugins/mnemo-atlas', spoken: 'Atlas', appId: '@mnemosyne-plugins/mnemo-atlas' };
    expect(driveCandidate('ouvre Atlas', openAtlas)).toBeNull();
  });

  it('the app’s window closing frees her; another window closing does not', () => {
    attachOrb(GEV, "God's Eye View");
    noteOpenAppCommands([{ appId: GEV, sentences: [] }, { appId: '@x/other', sentences: [] }]);
    noteOpenAppCommands([{ appId: GEV, sentences: [] }]);
    expect(orbAttachment()?.appId).toBe(GEV);
    noteOpenAppCommands([{ appId: '@x/other', sentences: [] }]);
    expect(orbAttachment()).toBeNull();
  });
});
