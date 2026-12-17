// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ByokDeclaration.test.tsx — the « check again » action of the BYOK box says its
 * name in Settings (INT-17, 2026-11-14).
 *
 * Settings › Intelligence drew it as a lone ↻ at 12px, read as a glyph rather
 * than as a button. The quest HUD, where the box is tucked under a step, keeps
 * the glyph and gives it an accessible name.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import { ByokDeclaration } from './ByokDeclaration';

vi.mock('../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  // Declared: the verdict line and its action show.
  localStorage.setItem('mnemo:credits_opt_out', '1');
});
afterEach(() => cleanup());

describe('ByokDeclaration — the check-again action', () => {
  it('in Settings, says its name as text, at 12px', async () => {
    render(<ByokDeclaration />);
    const action = screen.getByTestId('byok-recheck');
    await waitFor(() => expect(action).not.toBeDisabled());
    expect(action.textContent).toBe('byok.recheck');
    expect(action).toHaveStyle({ fontSize: '12px' });
  });

  it('in the HUD, keeps the glyph with its accessible name', async () => {
    render(<ByokDeclaration compact />);
    const action = screen.getByTestId('byok-recheck');
    await waitFor(() => expect(action).not.toBeDisabled());
    expect(action.textContent).toBe('↻');
    expect(action).toHaveAttribute('aria-label', 'byok.recheck');
  });
});
