// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { noteFileNameFromTitle } from './NotesAppUtils';

describe('noteFileNameFromTitle', () => {
  it('keeps an ordinary title as it is', () => {
    expect(noteFileNameFromTitle('Idées de juin')).toBe('Idées de juin');
  });

  it('replaces what a file name refuses', () => {
    expect(noteFileNameFromTitle('Q3: plan / budget?')).toBe('Q3 plan budget');
  });

  it('drops the trailing dots Windows would drop on its own', () => {
    expect(noteFileNameFromTitle('  To do...  ')).toBe('To do');
  });

  it('gives nothing for a title that cannot name a file', () => {
    expect(noteFileNameFromTitle('   ')).toBeNull();
    expect(noteFileNameFromTitle('///')).toBeNull();
  });
});
