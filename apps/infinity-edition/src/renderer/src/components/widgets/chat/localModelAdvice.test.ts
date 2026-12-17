// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * localModelAdvice.test.ts — the local model the chat proposes after a credit
 * refusal is one THIS machine can hold, read from its memory and its card.
 */
import { describe, it, expect } from 'vitest';
import { adviseLocalChatModel, readGpu, type AdvisableRow } from './localModelAdvice';
import { LLM_LOCAL_OPTIONS } from '../../settings/api/models.catalog';

const ROWS: AdvisableRow[] = [
  { value: 'tiny', label: 'Tiny', sizeGb: 0.5, minRamGb: 2 },
  { value: 'light', label: 'Light', sizeGb: 2.5, minRamGb: 4 },
  { value: 'mid', label: 'Mid', sizeGb: 5, minRamGb: 8 },
  { value: 'big', label: 'Big', sizeGb: 12, minRamGb: 16 },
  { value: 'old', label: 'Old', sizeGb: 2.9, minRamGb: 3, legacy: true },
  { value: 'server', label: 'Server', sizeGb: 2.8, minRamGb: 3, serverOnly: true },
  { value: 'custom', label: 'Custom' },
];

const id = (a: ReturnType<typeof adviseLocalChatModel>) => (a && a.model ? a.model.id : a === null ? 'NO-CLAIM' : 'NONE');

describe('memory decides what may be named', () => {
  it('unread memory: no claim, no model', () => {
    expect(adviseLocalChatModel(ROWS, null, { backend: 'metal' }, false)).toBeNull();
  });

  it('too little free memory for any row: said, with the figure', () => {
    expect(adviseLocalChatModel(ROWS, 1, { backend: 'metal' }, false)).toEqual({ model: null, ramGb: 1 });
  });

  it('never a superseded row, a server-only row where llama-server does not run, or a row without numbers', () => {
    // On the processor, the light band: « light » (2.5) wins, never « old » (2.9) or « server » (2.8).
    expect(id(adviseLocalChatModel(ROWS, 32, { backend: 'cpu' }, false))).toBe('light');
    expect(id(adviseLocalChatModel(ROWS, 32, { backend: 'cpu' }, undefined))).toBe('light');
    // Where llama-server runs, the server row is a candidate (2.8 > 2.5).
    expect(id(adviseLocalChatModel(ROWS, 32, { backend: 'cpu' }, true))).toBe('server');
  });
});

describe('the card changes the pick', () => {
  it('same memory, three cards, three models', () => {
    const ram = 32;
    expect(id(adviseLocalChatModel(ROWS, ram, { backend: 'cpu' }, false))).toBe('light');
    expect(id(adviseLocalChatModel(ROWS, ram, { backend: 'vulkan' }, false))).toBe('mid');
    expect(id(adviseLocalChatModel(ROWS, ram, { backend: 'cuda', vramGb: 16 }, false))).toBe('big');
    expect(id(adviseLocalChatModel(ROWS, ram, { backend: 'metal' }, false))).toBe('big');
  });

  it('a CUDA card holds 85 % of its VRAM in weights', () => {
    // 6 GB card: 5.1 GB of room, « mid » (5) fits, « big » (12) does not.
    const a = adviseLocalChatModel(ROWS, 32, { backend: 'cuda', vramGb: 6 }, false);
    expect(a).toEqual({ model: { id: 'mid', label: 'Mid' }, ramGb: 32, basis: 'cuda', vramGb: 6 });
    // 5.5 GB: 4.7 GB of room, « mid » no longer fits on the card.
    expect(id(adviseLocalChatModel(ROWS, 32, { backend: 'cuda', vramGb: 5.5 }, false))).toBe('light');
  });

  it('a CUDA card too small for everything falls back to the processor', () => {
    const a = adviseLocalChatModel(ROWS, 32, { backend: 'cuda', vramGb: 0.4 }, false);
    expect(a).toMatchObject({ model: { id: 'light' }, basis: 'cpu' });
  });

  it('free memory still caps a big card', () => {
    expect(id(adviseLocalChatModel(ROWS, 8, { backend: 'cuda', vramGb: 24 }, false))).toBe('mid');
  });

  it('an unread card is the processor, and says nothing about a card', () => {
    const a = adviseLocalChatModel(ROWS, 32, null, false);
    expect(a).toMatchObject({ model: { id: 'light' }, basis: 'unread' });
  });

  it('every candidate over the cap: the lightest still runs', () => {
    const heavy: AdvisableRow[] = [{ value: 'a', label: 'A', sizeGb: 9, minRamGb: 10 }, { value: 'b', label: 'B', sizeGb: 4, minRamGb: 6 }];
    expect(id(adviseLocalChatModel(heavy, 32, { backend: 'cpu' }, false))).toBe('b');
  });
});

describe('readGpu reads model:getGpu as it answers', () => {
  it('CUDA with its VRAM in MB', () => {
    expect(readGpu({ available: true, backend: 'cuda', name: 'RTX 4050', vramMb: 6144 })).toEqual({ backend: 'cuda', vramGb: 6 });
  });
  it('no backend string is unread', () => {
    expect(readGpu(null)).toBeNull();
    expect(readGpu({ available: false })).toBeNull();
  });
  it('a VRAM nobody measured is absent', () => {
    expect(readGpu({ backend: 'cuda', vramMb: Number.NaN })).toEqual({ backend: 'cuda' });
  });
});

describe('on the real catalogue', () => {
  it('names a row Settings lists, never a superseded one', () => {
    for (const gpu of [null, { backend: 'cpu' }, { backend: 'vulkan' }, { backend: 'cuda', vramGb: 6 }, { backend: 'metal' }]) {
      for (const ram of [3, 6, 12, 24, 64]) {
        const a = adviseLocalChatModel(LLM_LOCAL_OPTIONS, ram, gpu, false);
        if (a?.model) {
          const row = LLM_LOCAL_OPTIONS.find(o => o.value === a.model!.id);
          expect(row, `${a.model.id} is not a catalogue row`).toBeDefined();
          expect(row!.legacy).toBeUndefined();
          expect(row!.minRamGb!).toBeLessThanOrEqual(ram);
        }
      }
    }
  });
});
