// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readAttentionBroadcast } from './neuralVaultWeights';

describe('readAttentionBroadcast', () => {
  it('takes byName as the weights, because that is the key a graph node can be matched on', () => {
    const r = readAttentionBroadcast({ byName: { Notes: 0, Code: 100 } });
    expect(r).toEqual({ kind: 'replace', weights: { Notes: 0, Code: 100 } });
  });

  it('prefers byName when both halves are present', () => {
    const r = readAttentionBroadcast({
      byId: { 'a3f1-uuid': 0 },
      byName: { Notes: 0 },
    });
    expect(r.kind).toBe('replace');
    expect(r.kind === 'replace' && r.weights).toEqual({ Notes: 0 });
  });

  it('KEEPS the previous weights when only byId arrives, and says why', () => {
    // The regression this exists for: a byId-only broadcast used to be
    // "translated" by looking each node's vaultId up in byId. A node's vaultId
    // is a WorkspaceId (a normalized absolute path); byId is keyed by manifest
    // UUID. The lookup misses every time, the result is {}, and an empty map
    // reads as "no vault filter at all" — so every mute the human had already
    // made was silently undone.
    const r = readAttentionBroadcast({ byId: { 'a3f1-uuid': 0, 'b7c2-uuid': 100 } });
    expect(r.kind).toBe('keep');
    expect(r.kind === 'keep' && r.reason).toMatch(/byId only/);
  });

  it('never turns a byId-only broadcast into an empty weight map', () => {
    const r = readAttentionBroadcast({ byId: { 'a3f1-uuid': 0 } });
    // The precise shape of the old bug: an object, empty, assigned as truth.
    expect(r.kind === 'replace' && r.weights).not.toEqual({});
    expect(r.kind).not.toBe('replace');
  });

  it('keeps the previous weights on an empty or malformed broadcast', () => {
    expect(readAttentionBroadcast(undefined).kind).toBe('keep');
    expect(readAttentionBroadcast({}).kind).toBe('keep');
  });

  it('accepts an empty byName as a deliberate clear, unlike an untranslatable byId', () => {
    // byName:{} is a surface saying "no vault is weighted"; it is a statement,
    // not a failed translation, so it must be honoured.
    const r = readAttentionBroadcast({ byName: {} });
    expect(r).toEqual({ kind: 'replace', weights: {} });
  });
});
