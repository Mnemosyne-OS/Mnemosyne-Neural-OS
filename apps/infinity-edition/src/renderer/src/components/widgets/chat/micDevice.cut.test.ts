// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi } from 'vitest';
import { cutAllMics, MICS_CUT_EVENT } from './micDevice';

describe('cutAllMics', () => {
  it('tells whoever loops on the microphone, so it does not reopen it (doc 31 §14)', () => {
    const heard = vi.fn();
    window.addEventListener(MICS_CUT_EVENT, heard);
    cutAllMics();
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener(MICS_CUT_EVENT, heard);
  });
});
