// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * builtinScenarios — the scenarios the app ships (doc 164 §1).
 *
 * Written as the raw DATA a pack would carry and passed through the same
 * `normalizeScenario` as a stranger's pack: a shipped scenario gets no
 * shortcut past the door (a test pins that each one survives it unchanged).
 *
 * « Je rentre des cours »: the files of the day, the subjects of the day, a
 * filing plan she corrects and validates (lot 1), and the files moved into
 * their subject folders with a receipt she can undo (lot 2). The steps that
 * read them into memory and offer revision arrive with their lots;
 * until then they are not in the list, so nothing here waits on work this
 * build does not do.
 *
 * @module lib/scenarios/builtinScenarios
 */
import { normalizeScenario, unrunnableKind, type Scenario } from './scenarioModel';

export const BACK_FROM_CLASS_ID = 'back-from-class';

const RAW: unknown[] = [
  {
    id: BACK_FROM_CLASS_ID,
    name: { key: 'scenario.backFromClass.name' },
    steps: [
      { kind: 'drop', accept: ['pdf', 'doc', 'text', 'image', 'audio'] },
      { kind: 'ask', id: 'subjects', question: { key: 'scenario.backFromClass.askSubjects' }, answer: 'topics' },
      { kind: 'plan', topicsFrom: 'subjects' },
      { kind: 'job', run: ['file'] },
    ],
  },
];

/**
 * The shipped scenarios that pass the door AND that this build can run. A
 * scenario carrying a step the build does not run yet (`job`, `offer`) is set
 * aside whole and the kind is named in the log, never offered with a hole in
 * it. A shipped one that fails either test is a bug.
 */
export function runnableScenarios(raws: readonly unknown[]): Scenario[] {
  return raws.flatMap((raw) => {
    const s = normalizeScenario(raw);
    if (!s) {
      console.error('[scenarios] a scenario failed its parser and is set aside:', raw);
      return [];
    }
    const kind = unrunnableKind(s);
    if (kind) {
      console.error(`[scenarios] « ${s.id} » has a « ${kind} » step this build does not run; set aside.`);
      return [];
    }
    return [s];
  });
}

export const BUILTIN_SCENARIOS: readonly Scenario[] = runnableScenarios(RAW);

/** A shipped scenario by id, or null. */
export function builtinScenario(id: string): Scenario | null {
  return BUILTIN_SCENARIOS.find(s => s.id === id) ?? null;
}

/**
 * Who a shipped scenario's chip is offered to: the onboarding identities
 * (`profile.identity`, steps/identityOptions.ts). A scenario absent here is for
 * everyone. « Je rentre des cours » on the empty desktop of someone who never
 * said they study is a button about a life that is not theirs.
 * The chip only: a start by voice or by an agent still runs for anyone.
 */
export const SCENARIO_AUDIENCE: Readonly<Record<string, readonly string[]>> = {
  [BACK_FROM_CLASS_ID]: ['student'],
};

/** The shipped scenarios whose chip this person is offered. */
export function scenariosOfferedTo(identities: readonly string[]): Scenario[] {
  return BUILTIN_SCENARIOS.filter(s => {
    const audience = SCENARIO_AUDIENCE[s.id];
    return !audience || audience.some(id => identities.includes(id));
  });
}
