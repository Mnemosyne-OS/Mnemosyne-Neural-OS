// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { normalizeScenario, normalizeScenarioStep, unrunnableKind, scenarioText } from './scenarioModel';
import { BUILTIN_SCENARIOS, BACK_FROM_CLASS_ID, builtinScenario, runnableScenarios } from './builtinScenarios';

const ask = { kind: 'ask', id: 'subjects', question: { text: 'Quels cours ?' }, answer: 'topics' };
const drop = { kind: 'drop', accept: ['pdf', 'audio'] };
const plan = { kind: 'plan', topicsFrom: 'subjects' };

describe('scenario steps', () => {
  it('reads the five scenario kinds', () => {
    expect(normalizeScenarioStep(ask)).toEqual(ask);
    expect(normalizeScenarioStep(drop)).toEqual(drop);
    expect(normalizeScenarioStep(plan)).toEqual(plan);
    expect(normalizeScenarioStep({ kind: 'job', run: ['ocr', 'dream'] })).toEqual({ kind: 'job', run: ['ocr', 'dream'] });
    expect(normalizeScenarioStep({ kind: 'offer', scenario: 'review' })).toEqual({ kind: 'offer', scenario: 'review' });
  });

  it('hands a routine kind to the routine parser (one parser, one executor)', () => {
    expect(normalizeScenarioStep({ kind: 'open', target: 'notes' })).toEqual({ kind: 'open', target: 'notes', label: 'notes' });
    expect(normalizeScenarioStep({ kind: 'open' })).toBeNull();
  });

  it('🚨 refuses a list with one entry it does not know, never keeps the rest', () => {
    expect(normalizeScenarioStep({ kind: 'drop', accept: ['pdf', 'exe'] })).toBeNull();
    expect(normalizeScenarioStep({ kind: 'job', run: ['ocr', 'format-disk'] })).toBeNull();
    expect(normalizeScenarioStep({ kind: 'drop', accept: [] })).toBeNull();
  });

  it('refuses an answer shape it does not know and an id with a path in it', () => {
    expect(normalizeScenarioStep({ ...ask, answer: 'free' })).toBeNull();
    expect(normalizeScenarioStep({ ...ask, id: '../etc' })).toBeNull();
  });

  it('prefers a locale key over text, and refuses an empty text', () => {
    expect(normalizeScenarioStep({ ...ask, question: { key: 'scenario.x', text: 'y' } })).toMatchObject({ question: { key: 'scenario.x' } });
    expect(normalizeScenarioStep({ ...ask, question: { text: '   ' } })).toBeNull();
    expect(scenarioText({ key: 'a.b' }, (k) => `T(${k})`)).toBe('T(a.b)');
    expect(scenarioText({ text: 'plain' }, (k) => k)).toBe('plain');
  });
});

describe('a whole scenario', () => {
  const ok = { id: 'evening', name: { text: 'Soirée' }, steps: [drop, ask, plan] };

  it('reads a scenario that holds together', () => {
    expect(normalizeScenario(ok)).toEqual(ok);
  });

  it('🚨 one unreadable step sets the scenario aside whole', () => {
    expect(normalizeScenario({ ...ok, steps: [drop, { kind: 'teleport' }, ask, plan] })).toBeNull();
  });

  it('refuses a plan that reads a question asked later, or never', () => {
    expect(normalizeScenario({ ...ok, steps: [drop, plan, ask] })).toBeNull();
    expect(normalizeScenario({ ...ok, steps: [drop, ask, { kind: 'plan', topicsFrom: 'other' }] })).toBeNull();
  });

  it('refuses a plan with no drop before it, and two questions with one id', () => {
    expect(normalizeScenario({ ...ok, steps: [ask, plan] })).toBeNull();
    expect(normalizeScenario({ ...ok, steps: [drop, ask, ask, plan] })).toBeNull();
  });

  it('refuses an empty or oversized list', () => {
    expect(normalizeScenario({ ...ok, steps: [] })).toBeNull();
    expect(normalizeScenario({ ...ok, steps: Array.from({ length: 17 }, () => ({ kind: 'open', target: 'notes' })) })).toBeNull();
  });

  it('a `file` job needs a validated plan before it', () => {
    expect(normalizeScenario({ ...ok, steps: [drop, ask, plan, { kind: 'job', run: ['file'] }] })).not.toBeNull();
    expect(normalizeScenario({ ...ok, steps: [drop, { kind: 'job', run: ['file'] }, ask, plan] })).toBeNull();
  });

  it('🚨 a job runs only when this build runs every work it asks for', () => {
    const fileOnly = normalizeScenario({ ...ok, steps: [drop, ask, plan, { kind: 'job', run: ['file'] }] })!;
    expect(unrunnableKind(fileOnly)).toBeNull();
    const mixed = normalizeScenario({ ...ok, steps: [drop, ask, plan, { kind: 'job', run: ['file', 'dream'] }] })!;
    expect(unrunnableKind(mixed)).toBe('job');
  });

  it('names the first step this build cannot run', () => {
    const s = normalizeScenario({ ...ok, steps: [drop, ask, plan, { kind: 'job', run: ['dream'] }] });
    expect(s).not.toBeNull();
    expect(unrunnableKind(s!)).toBe('job');
    expect(unrunnableKind(normalizeScenario(ok)!)).toBeNull();
  });
});

describe('the shipped scenarios', () => {
  it('🚨 pass the same door as a stranger\'s pack, unchanged', () => {
    expect(BUILTIN_SCENARIOS.length).toBeGreaterThan(0);
    for (const s of BUILTIN_SCENARIOS) {
      expect(normalizeScenario(JSON.parse(JSON.stringify(s)))).toEqual(s);
      expect(unrunnableKind(s)).toBeNull();
    }
  });

  it('🚨 a scenario with a step this build does not run is set aside whole, and so is an unreadable one', () => {
    const runnable = { id: 'ok', name: { text: 'Ok' }, steps: [drop, ask, plan] };
    const withJob = { id: 'later', name: { text: 'Later' }, steps: [drop, ask, plan, { kind: 'job', run: ['dream'] }] };
    const broken = { id: 'broken', name: { text: 'Broken' }, steps: [{ kind: 'teleport' }] };
    expect(runnableScenarios([runnable, withJob, broken]).map(s => s.id)).toEqual(['ok']);
  });

  it('« je rentre des cours » drops, asks the subjects, plans, then files', () => {
    const s = builtinScenario(BACK_FROM_CLASS_ID);
    expect(s?.steps.map(x => x.kind)).toEqual(['drop', 'ask', 'plan', 'job']);
    expect(builtinScenario('nope')).toBeNull();
  });
});
