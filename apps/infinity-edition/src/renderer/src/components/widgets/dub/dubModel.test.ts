// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * dubModel.test.ts — the sentence the dub panel finds for a code from main.
 */
import { describe, expect, it } from 'vitest';
import { errorKey } from './dubModel';

describe('errorKey', () => {
  it('a code it knows gets its own sentence', () => {
    expect(errorKey('DUB_RUNNING')).toEqual({ key: 'dub.err.DUB_RUNNING', params: { detail: '' } });
  });

  it('a code it does not know is said as it is', () => {
    expect(errorKey('WHO_KNOWS:x')).toEqual({ key: 'dub.err.other', params: { detail: 'WHO_KNOWS:x' } });
  });
});
