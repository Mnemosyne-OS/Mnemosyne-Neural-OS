// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * autoScope — what the model may see, and what it is allowed to come back with.
 *
 * Both halves are governance, not formatting: the candidate list is the only
 * thing stopping an automatic pick from reaching a private journal, and the
 * parser is the only thing stopping a hallucinated id from becoming a scope.
 */
import { describe, it, expect } from 'vitest';
import { autoScopeCandidates, buildAutoScopePrompt, mergeAutoScope, parseAutoScope } from './autoScope';
import { MAX_SCOPE_VAULTS } from './chatScopeSelection';
import type { ChatVaultEntry } from './chatTypes';

const v = (id: string, extra: Partial<ChatVaultEntry> = {}): ChatVaultEntry => ({
  id, name: id.toUpperCase(), type: 'DEV', state: 'ACTIVE', chronicleCount: 0, ...extra,
});

describe('autoScopeCandidates', () => {
  it('never offers a protected vault', () => {
    // The human's rule: protection MAXIMUM is out of what an agent may select.
    // A private journal is read when the person names it, never because a model
    // thought it fitted.
    const ids = autoScopeCandidates([v('code'), v('journal', { protected: true })]).map(c => c.id);
    expect(ids).toEqual(['code']);
  });

  it('never offers a muted vault', () => {
    // The human silenced it; a mode called "you choose" must not undo a choice
    // they already made.
    const ids = autoScopeCandidates([v('code'), v('old', { state: 'SUSPENDED' })]).map(c => c.id);
    expect(ids).toEqual(['code']);
  });

  it('never offers an app sandbox', () => {
    // It is walled off from a federated answer (doc 58); an automatic pick must
    // not be the door that widens the scope past what asking normally would.
    const ids = autoScopeCandidates([v('code'), v('app-x', { appSandbox: true })]).map(c => c.id);
    expect(ids).toEqual(['code']);
  });

  it('never offers a space of the organisation server (doc 271 §6.1)', () => {
    // The question would leave for the employer's machine on the model's say-so.
    const ids = autoScopeCandidates([v('code'), v('ORG:RH', { orgServer: true })]).map(c => c.id);
    expect(ids).toEqual(['code']);
  });

  it('keeps the list order — nobody computed a ranking', () => {
    expect(autoScopeCandidates([v('b'), v('a')]).map(c => c.id)).toEqual(['b', 'a']);
  });
});

describe('buildAutoScopePrompt', () => {
  it('gives the model ids to answer with, and the question', () => {
    const { systemPrompt, prompt } = buildAutoScopePrompt('where is the cart hook?', [
      { id: 'code', name: 'Code', type: 'DEV' },
    ]);
    expect(prompt).toContain('code');
    expect(prompt).toContain('where is the cart hook?');
    expect(systemPrompt).toContain(String(MAX_SCOPE_VAULTS));
    // The way out has to be in the instruction, or an undecided model invents one.
    expect(systemPrompt).toContain('{"vaults":[]}');
  });

  it('caps a very long question instead of sending a whole document', () => {
    const { prompt } = buildAutoScopePrompt('x'.repeat(9000), [{ id: 'a', name: 'A', type: 'DEV' }]);
    expect(prompt.length).toBeLessThan(3000);
  });
});

describe('parseAutoScope', () => {
  const allowed = ['code', 'notes', 'journal'];

  it('reads the plain answer', () => {
    expect(parseAutoScope('{"vaults":["code","notes"]}', allowed)).toEqual(['code', 'notes']);
  });

  it('reads it through fences and prose', () => {
    expect(parseAutoScope('Sure!\n```json\n{"vaults":["notes"]}\n```', allowed)).toEqual(['notes']);
  });

  it('reads a bare array', () => {
    expect(parseAutoScope('["code"]', allowed)).toEqual(['code']);
  });

  it('DROPS an id nobody offered', () => {
    // The candidate list is the guarantee: a hallucinated id must never become a
    // scope, and a made-up "personal" one must never become a read.
    expect(parseAutoScope('{"vaults":["code","personal","../etc"]}', allowed)).toEqual(['code']);
  });

  it('drops duplicates and caps the count', () => {
    expect(parseAutoScope('{"vaults":["code","code"]}', allowed)).toEqual(['code']);
    const many = Array.from({ length: 40 }, (_, i) => `v${i}`);
    expect(parseAutoScope(JSON.stringify({ vaults: many }), many)).toHaveLength(MAX_SCOPE_VAULTS);
  });

  it('an empty pick is a VALUE, not a failure', () => {
    // "I cannot tell" resolves to federated upstream — distinct from an answer
    // with no JSON in it, which the caller reports differently.
    expect(parseAutoScope('{"vaults":[]}', allowed)).toEqual([]);
  });

  it('answers null when there is no JSON to read', () => {
    expect(parseAutoScope('I would look in the code vault.', allowed)).toBeNull();
    expect(parseAutoScope('', allowed)).toBeNull();
    expect(parseAutoScope('{oops', allowed)).toBeNull();
  });

  it('answers null on a JSON shape that is not a list of ids', () => {
    expect(parseAutoScope('{"vault":"code"}', allowed)).toBeNull();
  });
});

// Doc 135 §6.4: AUTO never chooses knowledge for the person; ticking it is the only way in.
describe('autoScopeCandidates — Memory Packs', () => {
  it('never offers a Memory Pack', () => {
    const ids = autoScopeCandidates([v('code'), v('law', { knowledgePack: true })]).map(c => c.id);
    expect(ids).toEqual(['code']);
  });
});

describe('parseAutoScope — a reasoning model (field 2026-11-05)', () => {
  const allowed = ['code', 'notes'];

  it('reads the JSON AFTER the thoughts, even when the thoughts quote the format', () => {
    const text = '<think>The format is {"vaults":[]} and the user asks about notes.</think>{"vaults":["notes"]}';
    expect(parseAutoScope(text, allowed)).toEqual(['notes']);
  });

  it('a call cut inside its thoughts is unreadable, not an empty pick', () => {
    expect(parseAutoScope('<think>The user asks {"vaults": maybe code', allowed)).toBeNull();
  });
});

describe('mergeAutoScope', () => {
  it('the named vaults first, then the model, each once, capped like every scope', () => {
    expect(mergeAutoScope(['nexus'], ['code', 'nexus'])).toEqual(['nexus', 'code']);
    const many = Array.from({ length: MAX_SCOPE_VAULTS + 3 }, (_, i) => `v${i}`);
    expect(mergeAutoScope(['nexus'], many)).toHaveLength(MAX_SCOPE_VAULTS);
    expect(mergeAutoScope(['nexus'], many)[0]).toBe('nexus');
  });
});
