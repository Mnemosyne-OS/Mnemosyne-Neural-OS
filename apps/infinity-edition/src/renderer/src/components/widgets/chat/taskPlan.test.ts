// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * taskPlan.test.ts — the parser trusts nothing the model wrote, and the
 * transcript keeps the END of the conversation when it has to cut.
 */
import { describe, it, expect } from 'vitest';
import {
  parseTaskPlan, transcriptForPlan, buildTaskPlanPrompt, countPlanTasks,
  PLAN_MAX_CHARS, PLAN_MAX_STEPS,
} from './taskPlan';
import type { Message } from './chatTypes';

describe('parseTaskPlan', () => {
  it('reads a clean object', () => {
    const d = parseTaskPlan('{"suggestedList":"Site web","steps":[{"title":"Maquette","tasks":["Wireframe","Palette"]},{"title":"Build","tasks":["Intégration"]}]}');
    expect(d).toEqual({
      suggestedList: 'Site web',
      steps: [{ title: 'Maquette', tasks: ['Wireframe', 'Palette'] }, { title: 'Build', tasks: ['Intégration'] }],
    });
    expect(countPlanTasks(d!)).toBe(3);
  });

  it('survives fences, a leading sentence and a trailing one', () => {
    const d = parseTaskPlan('Here is the plan:\n```json\n{"steps":[{"title":"A","tasks":["x"]}]}\n```\nHope this helps.');
    expect(d?.steps).toEqual([{ title: 'A', tasks: ['x'] }]);
    expect(d?.suggestedList).toBeNull();
  });

  it('accepts a bare array and {text}/{task} items, and drops empties', () => {
    expect(parseTaskPlan('["a", "", {"text":"b"}, {"task":"c"}, 42]')?.steps).toEqual([{ title: '1', tasks: ['a', 'b', 'c'] }]);
  });

  it('keeps an empty plan as a plan — "nothing to do" is an answer, not a crash', () => {
    expect(parseTaskPlan('{"suggestedList":"","steps":[]}')).toEqual({ suggestedList: null, steps: [] });
  });

  it('returns null on no JSON at all, or on broken JSON', () => {
    expect(parseTaskPlan('I cannot do that.')).toBeNull();
    expect(parseTaskPlan('{"steps": [ {"title": "A", tasks: [')).toBeNull();
  });

  it('drops a step with no tasks and caps the number of steps', () => {
    const steps = Array.from({ length: PLAN_MAX_STEPS + 3 }, (_, i) => ({ title: `S${i}`, tasks: ['x'] }));
    steps.splice(1, 0, { title: 'empty', tasks: [] });
    const d = parseTaskPlan(JSON.stringify({ steps }));
    expect(d?.steps.length).toBe(PLAN_MAX_STEPS);
    expect(d?.steps.some(s => s.title === 'empty')).toBe(false);
  });

  it('collapses whitespace and caps a task that is a paragraph', () => {
    const long = 'a'.repeat(1000);
    const d = parseTaskPlan(JSON.stringify({ steps: [{ title: '  T  ', tasks: [`  x\n\n  y  `, long] }] }));
    expect(d?.steps[0]?.title).toBe('T');
    expect(d?.steps[0]?.tasks[0]).toBe('x y');
    expect(d?.steps[0]?.tasks[1]?.length).toBe(300);
  });
});

describe('transcriptForPlan', () => {
  const msg = (role: Message['role'], content: string, error = false): Message => ({ role, content, error });

  it('labels the turns and skips errors and blanks', () => {
    const text = transcriptForPlan([msg('user', 'Hello'), msg('mnemosyne', 'Boom', true), msg('mnemosyne', ''), msg('mnemosyne', 'Hi')]);
    expect(text).toBe('USER: Hello\n\nMNEMOSYNE: Hi');
  });

  it('cuts from the FRONT, so the latest decisions survive', () => {
    const early = msg('user', 'EARLY ' + 'e'.repeat(PLAN_MAX_CHARS));
    const late = msg('user', 'LATE decision');
    const text = transcriptForPlan([early, late]);
    expect(text.length).toBeLessThanOrEqual(PLAN_MAX_CHARS);
    expect(text.endsWith('LATE decision')).toBe(true);
    expect(text.startsWith('USER: EARLY')).toBe(false);
  });
});

describe('buildTaskPlanPrompt', () => {
  it('asks for one JSON object and carries the transcript', () => {
    const { systemPrompt, prompt } = buildTaskPlanPrompt('USER: do X', 'fr');
    expect(systemPrompt).toMatch(/ONE JSON object/);
    expect(systemPrompt).toContain('"fr"');
    expect(prompt).toContain('USER: do X');
  });
});
