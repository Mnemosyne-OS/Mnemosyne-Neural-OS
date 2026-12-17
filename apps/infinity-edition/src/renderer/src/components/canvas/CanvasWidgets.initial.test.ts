// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The first board opens no window on its own (field 2026-10-29: an empty
 * to-do list and a wallet hidden behind it, before anything was asked).
 */
import { describe, it, expect } from 'vitest';
import { INITIAL_WIDGETS } from './CanvasWidgets';

describe('INITIAL_WIDGETS — the first board', () => {
  it('every catalogue row ships closed', () => {
    expect(INITIAL_WIDGETS.filter(w => w.visible).map(w => w.id)).toEqual([]);
  });
});
