// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Buttons on a card (doc 123 lot 1): what the sanitizer lets through, what
 * the agent door carries from main, and what it refuses to carry over.
 */
import { describe, it, expect } from 'vitest';
import { sanitizeCard, MAX_ACTIONS } from './cockpitModel';
import { agentCardFrom } from './agentDoor';

describe('sanitizeCard — actions and deadline', () => {
  const base = { id: 'hermes-run:run_1', title: 'range mes fichiers' };

  it('keeps well-formed actions in order, defaults an unknown tone, drops junk and duplicates, caps the row', () => {
    const c = sanitizeCard({
      ...base,
      actions: [
        { id: 'once', tone: 'primary' },
        { id: 'deny', tone: 'danger' },
        { id: 'session', tone: 'loud' },
        { id: 'once' },
        { id: 'Bad Id!' },
        { id: 'approve' }, // well-formed, but no label exists for it (sweep 2026-09-23)
        'nope',
        { tone: 'primary' },
      ],
      deadlineAt: '2026-09-23T05:00:00.000Z',
    })!;
    expect(c.actions).toEqual([{ id: 'once', tone: 'primary' }, { id: 'deny', tone: 'danger' }, { id: 'session', tone: 'default' }]);
    expect(c.deadlineAt).toBe('2026-09-23T05:00:00.000Z');
    // The cap still holds on a row made of known ids only.
    const many = sanitizeCard({ ...base, actions: Array.from({ length: 10 }, (_, i) => ({ id: ['once', 'session', 'always', 'deny'][i % 4], tone: i % 2 ? 'primary' : 'x' })) })!;
    expect(many.actions.length).toBeLessThanOrEqual(MAX_ACTIONS);
    expect(many.actions.map((a) => a.id)).toEqual(['once', 'session', 'always', 'deny']);
  });

  it('a card that asks nothing has an empty row and no deadline; an unreadable deadline is none', () => {
    const c = sanitizeCard(base)!;
    expect(c.actions).toEqual([]);
    expect(c.deadlineAt).toBeNull();
    expect(sanitizeCard({ ...base, deadlineAt: 'tomorrow-ish' })!.deadlineAt).toBeNull();
  });
});

describe('agentCardFrom — actions and deadline from main', () => {
  it('carries the choices and the deadline the module sent', () => {
    const c = agentCardFrom({
      requestId: 'r', session: 'hermes-run:run_1', state: 'waiting', source: 'hermes-runs',
      actions: [{ id: 'once', tone: 'primary' }, { id: 'deny', tone: 'danger' }],
      deadlineAt: '2026-09-23T05:00:00.000Z',
    });
    expect(c.actions).toEqual([{ id: 'once', tone: 'primary' }, { id: 'deny', tone: 'danger' }]);
    expect(c.deadlineAt).toBe('2026-09-23T05:00:00.000Z');
    expect(c.attention).toBe(true);
  });

  it('🚨 never carries a previous card\'s buttons into an update that offers none', () => {
    const previous = { title: 'x', stats: null, actions: [{ id: 'once', tone: 'primary' }], deadlineAt: '2026-09-23T05:00:00.000Z' };
    const c = agentCardFrom({ requestId: 'r', session: 'hermes-run:run_1', state: 'working', source: 'hermes-runs' }, Date.now(), previous);
    expect(c.actions).toEqual([]);
    expect(c.deadlineAt).toBeNull();
  });
});
