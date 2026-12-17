// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, expect, it } from 'vitest';
import { agentActionsFromManifest, checkAgentArgs, MAX_AGENT_ACTIONS, STRING_CAP, type AgentAction } from './cartridgeAgentActions';

const action = (over: Record<string, unknown> = {}) => ({
  id: 'makeScene', summary: 'Make the pictures', effect: 'spend',
  params: { sceneId: { type: 'string', description: 'The scene', maxLength: 80 }, count: { type: 'number', description: 'n', minimum: 1, maximum: 3 } },
  required: ['sceneId'], ...over,
});

describe('agentActionsFromManifest', () => {
  it('reads a declaration, and a manifest without one has none', () => {
    const r = agentActionsFromManifest({ agentActions: [action({ details: ' Long job ' })] });
    expect(r).toEqual({ ok: true, value: [{
      id: 'makeScene', summary: 'Make the pictures', details: 'Long job', effect: 'spend', required: ['sceneId'],
      params: { sceneId: { type: 'string', description: 'The scene', maxLength: 80 }, count: { type: 'number', description: 'n', minimum: 1, maximum: 3 } },
    }] });
    expect(agentActionsFromManifest({ name: 'x' })).toEqual({ ok: true, value: [] });
  });

  it('refuses the whole block on any malformed action, with the reason', () => {
    expect(agentActionsFromManifest({ agentActions: [action(), action({ id: 'Bad id' })] })).toMatchObject({ ok: false, error: expect.stringContaining('id must be') });
    expect(agentActionsFromManifest({ agentActions: [action({ effect: 'delete' })] })).toMatchObject({ ok: false, error: expect.stringContaining('effect') });
    expect(agentActionsFromManifest({ agentActions: [action({ summary: '' })] })).toMatchObject({ ok: false, error: expect.stringContaining('summary') });
    expect(agentActionsFromManifest({ agentActions: [action({ required: ['nope'] })] })).toMatchObject({ ok: false, error: expect.stringContaining('required') });
    expect(agentActionsFromManifest({ agentActions: [action(), action()] })).toMatchObject({ ok: false, error: expect.stringContaining('twice') });
    expect(agentActionsFromManifest({ agentActions: [action({ params: { x: { type: 'string' } } })] })).toMatchObject({ ok: false, error: expect.stringContaining('description') });
    expect(agentActionsFromManifest({ agentActions: [action({ params: { x: { type: 'date', description: 'd' } } })] })).toMatchObject({ ok: false, error: expect.stringContaining('type must be') });
    expect(agentActionsFromManifest({ agentActions: [action({ params: { x: { type: 'list', description: 'd' } } })] })).toMatchObject({ ok: false, error: expect.stringContaining('maxItems') });
    expect(agentActionsFromManifest({ agentActions: {} })).toMatchObject({ ok: false });
    const many = Array.from({ length: MAX_AGENT_ACTIONS + 1 }, (_, i) => action({ id: `a${i}` }));
    expect(agentActionsFromManifest({ agentActions: many })).toMatchObject({ ok: false, error: expect.stringContaining(`${MAX_AGENT_ACTIONS}`) });
  });
});

describe('checkAgentArgs', () => {
  const declared = (agentActionsFromManifest({ agentActions: [action({ params: {
    sceneId: { type: 'string', description: 'd', maxLength: 10 },
    mode: { type: 'string', description: 'd', enum: ['a', 'b'] },
    count: { type: 'number', description: 'd', minimum: 1, maximum: 3 },
    on: { type: 'boolean', description: 'd' },
    spec: { type: 'object', description: 'd' },
    items: { type: 'list', description: 'd', maxItems: 2 },
    long: { type: 'string', description: 'd' },
  } })] }) as { ok: true; value: AgentAction[] }).value[0]!;

  it('passes what the schema allows and drops empty optionals', () => {
    expect(checkAgentArgs(declared, { sceneId: 's1', mode: 'a', count: 2, on: false, spec: { x: 1 }, items: [1], long: '' }))
      .toEqual({ ok: true, value: { sceneId: 's1', mode: 'a', count: 2, on: false, spec: { x: 1 }, items: [1] } });
  });

  it('refuses an unknown argument by name, with the ones that exist', () => {
    expect(checkAgentArgs(declared, { sceneId: 's', images: {} })).toMatchObject({ ok: false, error: expect.stringMatching(/UNKNOWN_ARG: "images".*sceneId/) });
  });

  it('refuses every value outside its schema', () => {
    const bad = (args: Record<string, unknown>) => checkAgentArgs(declared, { sceneId: 's', ...args }).ok;
    expect(bad({ sceneId: 'x'.repeat(11) })).toBe(false);
    expect(bad({ mode: 'c' })).toBe(false);
    expect(bad({ count: 0 })).toBe(false);
    expect(bad({ count: 4 })).toBe(false);
    expect(bad({ count: '2' })).toBe(false);
    expect(bad({ on: 'yes' })).toBe(false);
    expect(bad({ spec: [1] })).toBe(false);
    expect(bad({ items: [1, 2, 3] })).toBe(false);
    expect(bad({ items: [] })).toBe(false);
    expect(bad({ long: 'x'.repeat(STRING_CAP + 1) })).toBe(false);
  });

  it('refuses a missing required argument', () => {
    expect(checkAgentArgs(declared, {})).toMatchObject({ ok: false, error: 'MISSING_ARG: makeScene needs sceneId' });
    expect(checkAgentArgs(declared, { sceneId: '' })).toMatchObject({ ok: false });
  });
});

describe('the closed schema holds against inherited names (verifier pass, 2026-10-12)', () => {
  const action: AgentAction = { id: 'a', summary: 's', effect: 'write', params: { name: { type: 'string', description: 'd' } }, required: [] };
  it('refuses toString, constructor and hasOwnProperty as arguments', () => {
    for (const key of ['toString', 'constructor', 'hasOwnProperty']) {
      expect(checkAgentArgs(action, { [key]: 'x' })).toMatchObject({ ok: false, error: expect.stringMatching(/^UNKNOWN_ARG/) });
    }
  });
  it('refuses a manifest that requires an inherited name', () => {
    const r = agentActionsFromManifest({ agentActions: [{ id: 'a', summary: 's', effect: 'read', required: ['toString'] }] });
    expect(r.ok).toBe(false);
  });
});
