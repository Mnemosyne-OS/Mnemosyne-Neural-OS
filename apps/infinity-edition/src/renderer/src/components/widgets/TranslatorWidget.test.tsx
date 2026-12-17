// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TranslatorWidget.test.tsx — the envelope around useTranslator reads in both
 * themes and speaks the app's language (sweep G9).
 *
 * The status bar used to paint `color: #fff` on `--accent-*-bg` (9 %-alpha
 * tints, so white on white in the light theme) and used
 * `--accent-danger-text` as a BACKGROUND (pink with white text in the dark
 * one). Each state must pair its `-bg` with its `-text`, and the file must
 * not carry a fixed white anywhere — that is what these tests pin.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactNode } from 'react';

vi.mock('./WidgetShell', () => ({
  default: ({ children, title }: { children: ReactNode; title: string }) => (
    <div data-testid="shell" data-title={title}>{children}</div>
  ),
}));

const state = {
  sourceText: '', setSourceText: vi.fn(),
  translatedText: '',
  sourceLang: 'auto', setSourceLang: vi.fn(),
  targetLang: 'fr', setTargetLang: vi.fn(),
  activeModel: 'system', installedModels: [] as Array<{ id: string; name?: string }>,
  isTranslating: false, pipelineStage: null as string | null, isDragOver: false,
  error: null as string | null, success: null as string | null,
  creditRefused: null as 'no_account' | 'exhausted' | null,
  handleModelChange: vi.fn(), handleTranslate: vi.fn(), handleImportFile: vi.fn(), handleExportFile: vi.fn(),
  handleSwapLanguages: vi.fn(), handleDragOver: vi.fn(), handleDragLeave: vi.fn(), handleDrop: vi.fn(),
  copyToClipboard: vi.fn(), getCounts: () => '0 chars | 0 words',
};
vi.mock('./translator/useTranslator', () => ({ useTranslator: () => state }));

import TranslatorWidget from './TranslatorWidget';

const props = {
  id: 'translator' as never, initialX: 0, initialY: 0, zIndex: 1,
  canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
};

beforeEach(() => {
  cleanup();
  state.error = null; state.success = null; state.pipelineStage = null; state.creditRefused = null;
});

describe('the status bar', () => {
  it('pairs the danger background with the danger text colour — never a fixed white', () => {
    state.error = 'engine exploded';
    render(<TranslatorWidget {...props} />);
    const bar = screen.getByTestId('translator-status');
    const style = bar.getAttribute('style') ?? '';
    // The ROLE matters, not the presence: a mutant that swaps the two
    // variables (text colour as background — the original defect) still
    // contains both strings. Pin which property carries which.
    expect(style).toMatch(/background:\s*var\(--accent-danger-bg\)/);
    expect(style).toMatch(/color:\s*var\(--accent-danger-text\)/);
    expect(style).not.toContain('#fff');
    expect(style).not.toContain('rgb(255, 255, 255)');
  });

  it('pairs success and info the same way', () => {
    state.success = 'done';
    render(<TranslatorWidget {...props} />);
    let style = screen.getByTestId('translator-status').getAttribute('style') ?? '';
    expect(style).toMatch(/background:\s*var\(--accent-success-bg\)/);
    expect(style).toMatch(/color:\s*var\(--accent-success-text\)/);

    cleanup();
    state.success = null; state.pipelineStage = 'Translating…';
    render(<TranslatorWidget {...props} />);
    style = screen.getByTestId('translator-status').getAttribute('style') ?? '';
    expect(style).toMatch(/background:\s*var\(--accent-info-bg\)/);
    expect(style).toMatch(/color:\s*var\(--accent-info-text\)/);
  });

  it('is absent when there is nothing to say', () => {
    render(<TranslatorWidget {...props} />);
    expect(screen.queryByTestId('translator-status')).toBeNull();
  });
});

describe('a translation refused for want of credit', () => {
  it('shows the packs under the status line; another error does not', () => {
    state.error = 'Credit budget exhausted'; state.creditRefused = 'exhausted';
    render(<TranslatorWidget {...props} />);
    expect(screen.getByTestId('translator-credit-packs')).toBeTruthy();

    cleanup();
    state.error = 'HTTP 401'; state.creditRefused = null;
    render(<TranslatorWidget {...props} />);
    expect(screen.getByTestId('translator-status').textContent).toContain('HTTP 401');
    expect(screen.queryByTestId('translator-credit-packs')).toBeNull();
  });
});

describe('the envelope speaks through t()', () => {
  it('titles the window and labels the controls from the locale, not from literals', () => {
    render(<TranslatorWidget {...props} />);
    expect(screen.getByTestId('shell').getAttribute('data-title')).toBe('Text & document translator');
    expect(screen.getByRole('option', { name: 'Auto-detect' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Import file/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Translate content' })).toBeTruthy();
    expect(screen.getByPlaceholderText('The translation will appear here…')).toBeTruthy();
  });

  it('carries no fixed white and no untranslated literal in its source (G9 drift guard)', () => {
    const src = readFileSync(join(__dirname, 'TranslatorWidget.tsx'), 'utf8');
    expect(src).not.toMatch(/#fff\b/i);
    expect(src).not.toMatch(/rgba\(255, 255, 255/);
    // The old literals, each of which used to sit in JSX as English text.
    for (const literal of ['Auto-Detect', 'System Default', 'Translate Content', 'Import File', 'TEXT & DOCUMENT TRANSLATOR']) {
      expect(src, literal).not.toContain(literal);
    }
  });
});
