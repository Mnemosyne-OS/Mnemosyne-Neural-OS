// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The readout exists to answer "is it stuck, and how far did it get". Every test
 * here pins a way it could answer that WRONGLY while still rendering something —
 * which is the failure mode that matters: a status panel that lies is worse than
 * no panel, because it is believed.
 */
import { describe, it, expect } from 'vitest';
import { applyStage, closeTurn, pendingStep, stageKey, KNOWN_STAGES } from './turnStages';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import es from '../../../i18n/locales/es.json';

const T0 = 1_000_000;

describe('applyStage', () => {
  it('keeps the finished steps visible, in order', () => {
    // A single "current stage" label would answer neither question. The list of
    // what already completed is what says a pending step is pending rather than
    // the whole turn being frozen.
    let steps = applyStage([], { stage: 'embedding' }, T0);
    steps = applyStage(steps, { stage: 'memory_search', detail: '26 vaults' }, T0 + 40);
    steps = applyStage(steps, { stage: 'focus', detail: '8/57' }, T0 + 300);
    expect(steps.map(s => s.stage)).toEqual(['embedding', 'memory_search', 'focus']);
    expect(steps.map(s => s.done)).toEqual([true, true, false]);
    expect(steps[2]?.detail).toBe('8/57');
  });

  it('closes the previous step when the next one starts, not on a timer', () => {
    // Stages are sequential, so the arrival of one IS the completion of the
    // last. Anything time-based would mark a slow step done while it runs.
    const steps = applyStage(applyStage([], { stage: 'embedding' }, T0), { stage: 'compiling' }, T0 + 5);
    expect(pendingStep(steps)?.stage).toBe('compiling');
  });

  it('updates a repeated stage in place instead of appending it twice', () => {
    // The detail sometimes arrives with a second tick for the same stage; the
    // step must not appear twice, and must not lose where it started.
    let steps = applyStage([], { stage: 'model_load', detail: 'qwen2-1.5b-q4' }, T0);
    steps = applyStage(steps, { stage: 'model_load' }, T0 + 9000);
    expect(steps).toHaveLength(1);
    expect(steps[0]?.startedAt).toBe(T0);              // elapsed keeps counting from the real start
    expect(steps[0]?.detail).toBe('qwen2-1.5b-q4');    // a tick without detail does not erase it
    expect(steps[0]?.done).toBe(false);
  });

  it('🚨 keeps a stage id this build does not know, rather than dropping it', () => {
    // Main and the renderer ship separately. A stage added on one side and
    // unknown here must degrade to an ugly label, never to silence: a step that
    // vanishes makes the readout understate how far the turn got.
    const steps = applyStage([], { stage: 'a_stage_added_later', detail: 'x' }, T0);
    expect(steps).toHaveLength(1);
    expect(stageKey('a_stage_added_later')).toBeUndefined();  // no key → the component shows the raw id
  });
});

describe('closeTurn', () => {
  it('⚠️ ends the LAST step, which no successor would ever close', () => {
    // 'inferring' is the final stage: without this the panel would show the
    // model as still working for the entire spoken reply.
    const steps = applyStage([], { stage: 'inferring', detail: 'cloud' }, T0);
    expect(pendingStep(steps)).toBeDefined();
    expect(pendingStep(closeTurn(steps))).toBeUndefined();
  });

  it('starts a fresh list on the next turn instead of stacking two turns', () => {
    // The component passes [] when a turn is not active; this pins the contract
    // it relies on — a second turn must not inherit the first one's steps.
    const first = closeTurn(applyStage([], { stage: 'embedding' }, T0));
    const second = applyStage([], { stage: 'embedding' }, T0 + 60_000);
    expect(second).toHaveLength(1);
    expect(second[0]?.startedAt).not.toBe(first[0]?.startedAt);
  });
});

describe('stage labels', () => {
  const lookup = (b: Record<string, unknown>, k: string): unknown =>
    k.split('.').reduce<unknown>((n, p) => (n && typeof n === 'object' ? (n as Record<string, unknown>)[p] : undefined), b);

  it('names every known stage in the three core locales', () => {
    // A stage rendered as its raw id ('memory_search') in a French UI is the
    // fallback, not the design — it must only ever happen for an id this build
    // has never heard of.
    for (const stage of KNOWN_STAGES) {
      const key = stageKey(stage);
      expect(key, stage).toBeDefined();
      for (const [name, bundle] of [['en', en], ['fr', fr], ['es', es]] as Array<[string, Record<string, unknown>]>) {
        const label = lookup(bundle, key as string);
        expect(typeof label, `${stage} · ${name}`).toBe('string');
        expect(String(label).length, `${stage} · ${name}`).toBeGreaterThan(0);
      }
    }
  });

  // [DOC-31 §13.3] Theia's grace (up to 8 s on a cold image engine) used to sit
  // under the previous step's name: the pill read « sélection » with a running clock.
  it('names the image search, in its place between the selection and the assembly', () => {
    expect(lookup(fr, stageKey('image_search') as string)).toBe("recherche d'images");
    expect(lookup(en, stageKey('image_search') as string)).toBe('searching images');
    const order = KNOWN_STAGES as readonly string[];
    expect(order.indexOf('image_search')).toBe(order.indexOf('focus') + 1);
    expect(order.indexOf('compiling')).toBe(order.indexOf('image_search') + 1);
  });
});
