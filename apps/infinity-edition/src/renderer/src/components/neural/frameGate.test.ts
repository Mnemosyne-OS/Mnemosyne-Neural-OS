// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * frameGate.test — the painters' rate: every frame with the focus, five a
 * second without it. Both loops of the Neural Map read it.
 */
import { describe, it, expect } from 'vitest';
import { UNFOCUSED_FRAME_MS, frameDue } from './frameGate';

describe('frameDue', () => {
  it('paints every frame for a focused map', () => {
    expect(frameDue(1000, 999, true)).toBe(true);
    expect(frameDue(1000, 1000, true)).toBe(true);
  });

  it('waits UNFOCUSED_FRAME_MS between two frames of an unfocused map', () => {
    expect(UNFOCUSED_FRAME_MS).toBe(200);
    expect(frameDue(1199, 1000, false)).toBe(false);
    expect(frameDue(1200, 1000, false)).toBe(true);
  });

  it('paints the first frame of an unfocused map at once', () => {
    expect(frameDue(16_000, 0, false)).toBe(true);
  });
});
