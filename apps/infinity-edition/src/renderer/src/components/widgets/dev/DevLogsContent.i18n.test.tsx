// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevLogsContent.i18n.test.tsx — the close-up log panel used to hardcode every
 * label ("Runtime logs", "Filter… (e.g. RAG, embed, error)", "Waiting for log
 * output…", …) in English, in violation of CLAUDE.md rule 2 ("ALL UI strings
 * via t()"). It now reads through `devLogs.*`; this pins that the header,
 * placeholder and empty-state text actually change with the app language
 * instead of staying English regardless of what Settings says.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import DevLogsContent from './DevLogsContent';
import { setLang } from '../../../i18n/useI18n';
import { mockMnemo } from '../../../../../test/setup';

describe('DevLogsContent — i18n', () => {
  beforeEach(() => {
    mockMnemo.logs.getRecent.mockResolvedValue({ success: true, data: [] });
    mockMnemo.logs.onEntry.mockReturnValue(() => {});
  });

  afterEach(() => {
    cleanup();
    setLang('en');
  });

  it('shows the English header and placeholder by default', async () => {
    render(<DevLogsContent />);
    expect(screen.getByText('Runtime logs')).toBeTruthy();
    expect(screen.getByPlaceholderText('Filter… (e.g. RAG, embed, error)')).toBeTruthy();
    expect(await screen.findByText('Waiting for log output…')).toBeTruthy();
  });

  it('follows the app language — French included', async () => {
    setLang('fr');
    render(<DevLogsContent />);
    expect(screen.getByText("Journaux d'exécution")).toBeTruthy();
    expect(await screen.findByText('En attente de journaux…')).toBeTruthy();
  });

  it('renders every shipped locale without falling back to a raw key', async () => {
    for (const lang of ['en', 'fr', 'es', 'de', 'pt', 'ru', 'zh'] as const) {
      setLang(lang);
      const { unmount } = render(<DevLogsContent />);
      await screen.findByText((_, el) => el?.tagName === 'H2');
      expect(screen.queryByText(/devLogs\./)).toBeNull();
      unmount();
    }
  });
});
