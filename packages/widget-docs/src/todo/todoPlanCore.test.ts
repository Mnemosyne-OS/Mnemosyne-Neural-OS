// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * todoPlanCore.test.ts — what an agent's plan LOSES on its way in is counted
 * by the layer that cuts it (verification pass 2026-09-28).
 *
 * The first pass (`cleanExternalTasks`) used to cut the text at 300 and stop at
 * 200 tasks BEFORE `cleanPlan`, the layer that counts, so both losses reached
 * the answer as "nothing lost". Measured on real data: four tasks of 323-383
 * characters, and six descriptions dropped.
 */
import { describe, it, expect } from 'vitest';
import { cleanExternalTasks, TODO_MAX_TASKS } from './todoExternal';
import { cleanPlan, MAX_TASK_CHARS, MAX_TASK_DESCRIPTION_CHARS, MAX_PLAN_TASKS } from './todoPlanCore';

describe('the door carries a plan to the counting layer uncut', () => {
  it('does not cut a long text before cleanPlan can count it', () => {
    const [task] = cleanExternalTasks([{ text: 'y'.repeat(383) }]);
    expect(task!.text).toHaveLength(383);
    const { tasks, dropped } = cleanPlan([task!]);
    expect(tasks[0]!.text).toHaveLength(MAX_TASK_CHARS);
    expect(dropped.clipped).toBe(1);
  });

  it('does not stop at the task cap before cleanPlan can count the overflow', () => {
    const raw = Array.from({ length: TODO_MAX_TASKS + 5 }, (_, i) => `t${i}`);
    const carried = cleanExternalTasks(raw);
    expect(carried).toHaveLength(TODO_MAX_TASKS + 5);
    const { tasks, dropped } = cleanPlan(carried);
    expect(tasks).toHaveLength(MAX_PLAN_TASKS);
    expect(dropped.overflow).toBe(5);
  });

  it('carries a description, and counts one cut at its cap', () => {
    const [task] = cleanExternalTasks([{ text: 'a', description: '  note\nline two  ' }]);
    expect(task).toEqual({ text: 'a', description: 'note\nline two' });
    const long = cleanPlan([{ text: 'a', description: 'd'.repeat(MAX_TASK_DESCRIPTION_CHARS + 1) }]);
    expect(long.tasks[0]!.description).toHaveLength(MAX_TASK_DESCRIPTION_CHARS);
    expect(long.dropped.clipped).toBe(1);
  });

  it('counts nothing on a plan that fits', () => {
    expect(cleanPlan([{ text: 'a', description: 'b' }]).dropped).toEqual({ empty: 0, overflow: 0, clipped: 0 });
  });
});
