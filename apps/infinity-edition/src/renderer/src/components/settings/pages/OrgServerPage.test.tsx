// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Settings › Organisation server is a page of its own in the rail (Tony,
 * 2026-11-30), with the connection screen inside; Vaults no longer has a Server tab.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import OrgServerPage from './OrgServerPage';
import { SEARCH_PAGES, SEARCH_TABS } from '../settingsSearch';

describe('OrgServerPage', () => {
  it('shows its title and the connection form (no server configured)', async () => {
    render(<OrgServerPage />);
    expect(screen.getByTestId('org-server-page')).toBeInTheDocument();
    expect(await screen.findByPlaceholderText('https://mnemo.example.eu')).toBeInTheDocument();
  });

  it('is a page of the rail and of the search; Vaults has no Server tab any more', () => {
    const content = readFileSync(resolve(__dirname, '../SettingsContent.tsx'), 'utf8');
    expect(content).toMatch(/\{ id: 'orgServer',\s+icon: '[^']+', labelKey: 'nav\.orgServer' \}/);
    // The page area draws a page from its row of PAGE_VIEWS (SettingsContent split under the complexity ratchet).
    expect(content).toContain('orgServer: () => <OrgServerPage />,');
    expect(SEARCH_PAGES['orgServer']).toBe('nav.orgServer');
    expect(SEARCH_TABS['vaults']?.tabs).not.toContain('server');
    const vaults = readFileSync(resolve(__dirname, './VaultManager.tsx'), 'utf8');
    expect(vaults).not.toContain('OrgServerSection');
  });
});
