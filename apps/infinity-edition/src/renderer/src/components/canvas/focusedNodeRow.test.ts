// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * focusedNodeRow.test.ts — clearing the badge must reach the ROW, or the node
 * comes back at the next remount (field 2026-09-05).
 */
import { describe, it, expect } from 'vitest';
import { withoutFocusedNode } from './focusedNodeRow';

const node = { id: 7, label: 'phyllotaxis', vaultId: 'v1' };

describe('withoutFocusedNode', () => {
  it('🚨 removes the node from the named row, and only from it', () => {
    const rows = [
      { id: 'chat-1', initialFocusedNode: node },
      { id: 'chat-2', initialFocusedNode: node },
      { id: 'notes' },
    ];
    const out = withoutFocusedNode(rows, 'chat-1');
    expect(out.find(w => w.id === 'chat-1')).toEqual({ id: 'chat-1' });
    expect('initialFocusedNode' in out.find(w => w.id === 'chat-1')!).toBe(false);
    expect(out.find(w => w.id === 'chat-2')?.initialFocusedNode).toBe(node);
    expect(out.find(w => w.id === 'notes')).toBe(rows[2]); // untouched rows keep identity
  });

  it('returns the SAME array when the row has no node — nothing to write', () => {
    const rows = [{ id: 'chat-1' }, { id: 'notes' }];
    expect(withoutFocusedNode(rows, 'chat-1')).toBe(rows);
  });

  it('returns the SAME array when the row does not exist', () => {
    const rows = [{ id: 'chat-1', initialFocusedNode: node }];
    expect(withoutFocusedNode(rows, 'chat-404')).toBe(rows);
  });

  it('never mutates the input row', () => {
    const row = { id: 'chat-1', initialFocusedNode: node };
    withoutFocusedNode([row], 'chat-1');
    expect(row.initialFocusedNode).toBe(node);
  });
});
