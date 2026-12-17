// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevDocsContent.test.tsx — pins the switch from a hand-rolled FR/EN
 * dictionary to the app's real `useI18n()`.
 *
 * The panel used to carry its own language toggle, entirely separate from the
 * app's actual language setting (Settings → Language): a user running the
 * whole app in Spanish still only ever saw this one panel in French or
 * English. It now reads through the same `t()` as every other widget, so
 * these tests exercise the language SWITCH via `setLang`, not a local toggle.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import DevDocsContent from './DevDocsContent';
import { setLang } from '../../../i18n/useI18n';

describe('DevDocsContent', () => {
  afterEach(() => {
    cleanup();
    setLang('en');
  });

  it('opens on the SDK section, in English by default', () => {
    render(<DevDocsContent />);
    expect(screen.getByText('Developer Documentation')).toBeTruthy();
    expect(screen.getByText('Mnemosyne Memory SDK')).toBeTruthy();
    expect(screen.getByText('npm install @mnemosyne_os/sdk')).toBeTruthy();
  });

  it('switches sections on tab click, without a page reload', () => {
    render(<DevDocsContent />);
    fireEvent.click(screen.getByText('MCP Server'));
    expect(screen.getByText('Model Context Protocol (MCP) Server')).toBeTruthy();
    expect(screen.queryByText('npm install @mnemosyne_os/sdk')).toBeNull();

    fireEvent.click(screen.getByText('IDE Extension'));
    expect(screen.getByText('VS Code / Cursor Integration')).toBeTruthy();
  });

  it('follows the APP language — not a toggle of its own', () => {
    setLang('fr');
    render(<DevDocsContent />);
    expect(screen.getByText('Documentation Développeur')).toBeTruthy();
    expect(screen.getByText('Mnemosyne Memory SDK')).toBeTruthy();
    // The code sample is not prose: it stays a literal command in every locale.
    expect(screen.getByText('npm install @mnemosyne_os/sdk')).toBeTruthy();
  });

  it('renders every one of the shipped locales without falling back to a raw key', () => {
    for (const lang of ['en', 'fr', 'es', 'de', 'pt', 'ru', 'zh'] as const) {
      setLang(lang);
      const { unmount } = render(<DevDocsContent />);
      expect(screen.queryByText(/devDocs\./)).toBeNull();
      unmount();
    }
  });
});
