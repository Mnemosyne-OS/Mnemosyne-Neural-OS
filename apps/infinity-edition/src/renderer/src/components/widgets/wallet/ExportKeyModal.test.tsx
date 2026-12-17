// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExportKeyModal.test.tsx — the private key is never shown until asked for,
 * the reveal/copy callbacks are wired to exactly the button that should fire
 * them, and the footer disclaimer goes through i18n like every other string
 * in this zone (it used to be a hardcoded English sentence).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';
import { ExportKeyModal } from './ExportKeyModal';

/** Identity translator: every rendered label is its own key path, which makes
 *  the assertions below prove the component CALLS t() rather than embedding
 *  English text — the exact bug this modal had (`wallet.exportKeyFooter`). */
const t = (k: string) => k;

afterEach(cleanup);

function mount(over: Partial<React.ComponentProps<typeof ExportKeyModal>> = {}) {
  return render(
    <ExportKeyModal
      privateKey=""
      isKeyRevealed={false}
      keyCopied={false}
      onReveal={vi.fn()}
      onCopyKey={vi.fn()}
      onClose={vi.fn()}
      t={t}
      {...over}
    />,
  );
}

describe('before reveal', () => {
  it('never renders the key text anywhere in the DOM', () => {
    const { container } = mount({ privateKey: '0xSECRET', isKeyRevealed: false });
    expect(container.textContent).not.toContain('0xSECRET');
  });

  it('shows a reveal button that calls onReveal exactly once per click', () => {
    const onReveal = vi.fn();
    mount({ onReveal });
    fireEvent.click(screen.getByText(/wallet.revealKey/));
    expect(onReveal).toHaveBeenCalledTimes(1);
  });
});

describe('after reveal', () => {
  it('shows the key text and a copy control, never a reveal button', () => {
    mount({ privateKey: '0xSECRET', isKeyRevealed: true });
    expect(screen.getByText('0xSECRET')).toBeTruthy();
    expect(screen.queryByText(/wallet.revealKey/)).toBeNull();
  });

  it('calls onCopyKey exactly once per click on the copy control', () => {
    const onCopyKey = vi.fn();
    mount({ privateKey: '0xSECRET', isKeyRevealed: true, onCopyKey });
    fireEvent.click(screen.getByTitle('wallet.copyKey'));
    expect(onCopyKey).toHaveBeenCalledTimes(1);
  });

  it('reflects the copied state visually without changing the underlying key text', () => {
    mount({ privateKey: '0xSECRET', isKeyRevealed: true, keyCopied: true });
    expect(screen.getByText('0xSECRET')).toBeTruthy();
    expect(screen.getByTitle('wallet.copyKey').textContent).toBe('✓');
  });
});

describe('the footer disclaimer', () => {
  it('goes through i18n (calls t), never a hardcoded sentence', () => {
    // Regression pin: this used to be a literal English string in the JSX,
    // invisible to i18n-completeness and unreadable in FR/ES/DE/PT/RU/ZH.
    mount();
    expect(screen.getByText('wallet.exportKeyFooter')).toBeTruthy();
  });
});

describe('closing', () => {
  it('calls onClose exactly once per click on the close button', () => {
    const onClose = vi.fn();
    mount({ onClose });
    fireEvent.click(screen.getByText('✕'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
