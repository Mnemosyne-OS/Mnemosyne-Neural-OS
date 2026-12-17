// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PrivacyModal.test.tsx — the privacy ledger renders every section it declares
 * (never a raw key path on screen) and closes exactly once per click.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';
import { PrivacyModal } from './PrivacyModal';

const t = (k: string) => k;

afterEach(cleanup);

describe('PrivacyModal', () => {
  it('renders every declared section and row (never/leaves/nope)', () => {
    render(<PrivacyModal onClose={vi.fn()} t={t} />);
    for (const key of [
      'wallet.privacy.never.title', 'wallet.privacy.never.memory', 'wallet.privacy.never.files',
      'wallet.privacy.never.key', 'wallet.privacy.never.chats',
      'wallet.privacy.leaves.title', 'wallet.privacy.leaves.gate', 'wallet.privacy.leaves.sponsored',
      'wallet.privacy.leaves.byok', 'wallet.privacy.leaves.payment',
      'wallet.privacy.nope.title', 'wallet.privacy.nope.analytics', 'wallet.privacy.nope.sold',
    ]) {
      expect(screen.getByText(key), key).toBeTruthy();
    }
  });

  it('calls onClose exactly once per click', () => {
    const onClose = vi.fn();
    render(<PrivacyModal onClose={onClose} t={t} />);
    fireEvent.click(screen.getByText('✕'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
