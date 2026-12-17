// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * A routine through the routers (doc 154 lot 5): the same matcher as every
 * taught phrase — exact, before the gate, courtesy folded on both sides, after
 * the assistant's name — and never handed to the fast path's model.
 */
import { describe, it, expect } from 'vitest';
import { interpretVoice, interpretTypedRoutine, interpretTypedCommand, interpretTypedWindowOp, interpretTypedLaunch } from './voiceCommands';
import { driveCandidate } from './orbDriveRoute';
import { taughtCommands, type Routine } from '../../../lib/routines';

const R: Routine = {
  id: 'r-work', name: 'Mode travail', phrase: "mode travail s'il te plaît", enabled: true,
  steps: [{ kind: 'open', target: 'agenda', label: 'Agenda' }], confirmedPrograms: [],
};
const custom = taughtCommands([], [R]);

describe('a routine said to the orb', () => {
  it('the exact phrase is the routine, courtesy or not, before everything', () => {
    expect(interpretVoice('Mode travail', [], undefined, undefined, custom)).toEqual({ kind: 'routine', id: 'r-work', spoken: 'Mode travail' });
    expect(interpretVoice("mode travail s'il te plaît", [], undefined, undefined, custom)).toMatchObject({ kind: 'routine', id: 'r-work' });
  });

  it('🚨 never as a substring of a longer sentence', () => {
    expect(interpretVoice('je suis en mode travail depuis ce matin', [], undefined, undefined, custom).kind).toBe('ask');
  });

  it('after the assistant\'s name too (« Irina, mode travail »)', () => {
    expect(interpretVoice('Irina, mode travail', [], undefined, undefined, custom, 'Irina')).toMatchObject({ kind: 'routine', id: 'r-work' });
  });

  it('🚨 a disabled routine is nobody\'s phrase', () => {
    const off = taughtCommands([], [{ ...R, enabled: false }]);
    expect(interpretVoice('mode travail', [], undefined, undefined, off).kind).toBe('ask');
  });

  it('🚨 the fast path never takes it to a model', () => {
    const result = interpretVoice('mode travail', [], undefined, undefined, custom);
    expect(driveCandidate('mode travail', result)).toBeNull();
  });
});

describe('a routine typed in the chat', () => {
  it('is the routine, and no other typed router claims it', () => {
    expect(interpretTypedRoutine('Mode travail', custom)).toEqual({ id: 'r-work', spoken: 'Mode travail' });
    expect(interpretTypedCommand('Mode travail', [], undefined, custom)).toBeNull();
    expect(interpretTypedWindowOp('Mode travail', [], undefined, custom)).toBeNull();
    expect(interpretTypedLaunch('Mode travail', custom)).toBeNull();
  });

  it('a taught COMMAND is not a routine (the chat must not run a command as a routine)', () => {
    const mixed = taughtCommands([{ phrase: 'mon carnet', op: 'open', target: 'notes', label: 'Notes' }], [R]);
    expect(interpretTypedRoutine('mon carnet', mixed)).toBeNull();
    expect(interpretTypedRoutine('mode travail', mixed)).toMatchObject({ id: 'r-work' });
  });

  it('is never read inside a longer sentence', () => {
    expect(interpretTypedRoutine('passe en mode travail', custom)).toBeNull();
  });
});
