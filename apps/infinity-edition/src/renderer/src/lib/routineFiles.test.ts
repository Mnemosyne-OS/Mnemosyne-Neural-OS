// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Routines adopted from a file (doc 154 §5.2): an app action step exists only
 * in an adopted routine, adoption makes it OFF and without a phrase, a new
 * version of the file is taken only by the person, and the scenarios (packs
 * from strangers) never gain the action step.
 */
import { describe, it, expect } from 'vitest';
import {
  ROUTINE_STEP_KINDS, adoptFile, fileState, normalizeActionStep, normalizeRoutine, routinesAsCommands,
  takeNewVersion, type ProposedRoutine, type Routine,
} from './routines';
import { normalizeScenarioStep } from './scenarios/scenarioModel';
import { ROUTINE_ACTION_ARGS_MAX, ROUTINE_ACTION_NAME_MAX } from '../../../shared/plugins/routinePlaylist';

const ATLAS = '@mnemosyne-plugins/mnemo-atlas';
const file = (over: Partial<ProposedRoutine> = {}): ProposedRoutine => ({
  file: 'coeur.json',
  title: 'Le cœur qui tourne',
  hash: 'aaaaaaaaaaaaaaaa',
  steps: [{ cartridgeId: ATLAS, action: 'focus', args: { structure: 'heart' } }, { cartridgeId: ATLAS, action: 'rotate', args: {} }],
  ...over,
});
const actionStep = { kind: 'action', cartridgeId: ATLAS, action: 'rotate', args: {}, label: 'atlas › rotate' };

describe('the app action step', () => {
  it('is kept OUT of the kinds the scenarios share: a stranger\'s pack never runs an app action', () => {
    expect(ROUTINE_STEP_KINDS).not.toContain('action');
    expect(normalizeScenarioStep(actionStep)).toBeNull();
  });

  it('exists only in a routine adopted from a file: without a source, the routine is set aside whole', () => {
    expect(normalizeRoutine({ id: 'r', name: 'n', phrase: 'p', enabled: true, steps: [actionStep] })).toBeNull();
    const adopted = normalizeRoutine({ id: 'r', name: 'n', phrase: 'p', enabled: true, steps: [actionStep], source: { file: 'coeur.json', hash: 'aaaaaaaaaaaaaaaa' } });
    expect(adopted?.steps).toEqual([actionStep]);
    expect(adopted?.source).toEqual({ file: 'coeur.json', hash: 'aaaaaaaaaaaaaaaa' });
  });

  it('a garbled source is no source', () => {
    expect(normalizeRoutine({ id: 'r', name: 'n', phrase: 'p', enabled: true, steps: [actionStep], source: { file: 'x.json', hash: 'not hex!' } })).toBeNull();
  });

  it('is never truncated: an action name past the bound is refused, not cut into another', () => {
    expect(normalizeActionStep({ ...actionStep, action: 'a'.repeat(ROUTINE_ACTION_NAME_MAX) })?.action).toHaveLength(ROUTINE_ACTION_NAME_MAX);
    expect(normalizeActionStep({ ...actionStep, action: 'a'.repeat(ROUTINE_ACTION_NAME_MAX + 1) })).toBeNull();
  });

  it('refuses arguments that are not an object, or too long', () => {
    expect(normalizeActionStep({ ...actionStep, args: [1] })).toBeNull();
    expect(normalizeActionStep({ ...actionStep, args: { s: 'x'.repeat(ROUTINE_ACTION_ARGS_MAX) } })).toBeNull();
    expect(normalizeActionStep({ ...actionStep, args: undefined })?.args).toEqual({});
  });

  it('labels a step by the app\'s short name when the file gives none', () => {
    expect(normalizeActionStep({ kind: 'action', cartridgeId: ATLAS, action: 'focus' })?.label).toBe('atlas › focus');
  });
});

describe('adopting a file', () => {
  it('makes a routine OFF and without a phrase: no file switches itself on', () => {
    const r = adoptFile(file(), 'r1');
    expect(r).toMatchObject({ id: 'r1', name: 'Le cœur qui tourne', phrase: '', enabled: false, source: { file: 'coeur.json', hash: 'aaaaaaaaaaaaaaaa' } });
    expect(r?.steps.map((s) => s.kind)).toEqual(['action', 'action']);
    expect(routinesAsCommands([r as Routine])).toEqual([]);
  });

  it('survives the store\'s own normalisation (what is written is what is read)', () => {
    const r = adoptFile(file(), 'r1') as Routine;
    expect(normalizeRoutine(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });

  it('refuses a file with a step it cannot trust', () => {
    expect(adoptFile(file({ steps: [{ cartridgeId: '', action: 'rotate', args: {} }] }), 'r1')).toBeNull();
    expect(adoptFile(file({ steps: [] }), 'r1')).toBeNull();
  });
});

describe('a new version of the file', () => {
  const mine: Routine = { ...(adoptFile(file(), 'r1') as Routine), name: 'Mon cœur', phrase: 'le cœur', enabled: true };

  it('is taken only on request: steps and hash change, the name, the phrase and the switch stay the person\'s', () => {
    const v2 = file({ hash: 'bbbbbbbbbbbbbbbb', steps: [{ cartridgeId: ATLAS, action: 'heartbeat', args: {} }] });
    const next = takeNewVersion(mine, v2);
    expect(next).toMatchObject({ name: 'Mon cœur', phrase: 'le cœur', enabled: true, source: { hash: 'bbbbbbbbbbbbbbbb' } });
    expect(next?.steps.map((s) => (s.kind === 'action' ? s.action : s.kind))).toEqual(['heartbeat']);
  });

  it('fileState: same, changed, broken, gone, and null for a routine made by hand', () => {
    expect(fileState(mine, [{ file: 'coeur.json', ok: true, hash: 'aaaaaaaaaaaaaaaa' }])).toBe('same');
    expect(fileState(mine, [{ file: 'coeur.json', ok: true, hash: 'bbbbbbbbbbbbbbbb' }])).toBe('changed');
    expect(fileState(mine, [{ file: 'coeur.json', ok: false }])).toBe('broken');
    expect(fileState(mine, [{ file: 'other.json', ok: true, hash: 'aaaaaaaaaaaaaaaa' }])).toBe('gone');
    const { source: _s, ...byHand } = mine;
    expect(fileState(byHand, [])).toBeNull();
  });
});
