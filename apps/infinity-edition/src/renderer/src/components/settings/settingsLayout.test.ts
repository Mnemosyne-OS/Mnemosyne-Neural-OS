// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * settingsLayout.test.ts — the remembered tab of a settings page.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readSettingsTab, writeSettingsTab } from './settingsLayout';

const TABS = ['model', 'memory', 'keys'] as const;

beforeEach(() => localStorage.clear());

describe('the remembered tab', () => {
  it('reads back what was written', () => {
    writeSettingsTab('mnemo:x_tab', 'keys');
    expect(localStorage.getItem('mnemo:x_tab')).toBe('keys');
    expect(readSettingsTab('mnemo:x_tab', TABS)).toBe('keys');
  });

  it('🚨 a remembered tab that no longer exists opens the first one (a renamed tab must not leave a page without a panel)', () => {
    localStorage.setItem('mnemo:x_tab', 'access');
    expect(readSettingsTab('mnemo:x_tab', TABS)).toBe('model');
  });

  it('nothing remembered opens the first tab', () => {
    expect(readSettingsTab('mnemo:x_tab', TABS)).toBe('model');
  });
});
