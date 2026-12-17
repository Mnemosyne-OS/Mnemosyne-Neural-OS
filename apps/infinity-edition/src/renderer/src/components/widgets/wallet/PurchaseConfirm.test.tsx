// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PurchaseConfirm.test.tsx — the one panel every paid rail shares.
 *
 * This component is the last click before a browser opens toward a payment
 * page. It does not touch money itself (money happens on Stripe's page, in a
 * browser tab this component merely asks the caller to open), but it is the
 * only thing standing between "I tapped a price" and that browser opening —
 * so what matters here is that `onGo` and `onBack` fire exactly once per
 * click, and that nothing here can silently swallow the decision.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';
import { PurchaseConfirm, formatUsd } from './PurchaseConfirm';

afterEach(cleanup);

describe('PurchaseConfirm', () => {
  it('renders the amount, lead and every row', () => {
    render(
      <PurchaseConfirm
        amount="$25"
        lead="Adds $25 of credit"
        rows={['Opens in your browser', 'Handled by Stripe']}
        cancelLabel="Back"
        goLabel="Continue"
        onBack={vi.fn()}
        onGo={vi.fn()}
      />,
    );
    expect(screen.getByText('$25')).toBeTruthy();
    expect(screen.getByText('Adds $25 of credit')).toBeTruthy();
    expect(screen.getByText('Opens in your browser')).toBeTruthy();
    expect(screen.getByText('Handled by Stripe')).toBeTruthy();
  });

  it('calls onGo exactly once per click on the go button, never onBack', () => {
    const onGo = vi.fn();
    const onBack = vi.fn();
    render(
      <PurchaseConfirm
        amount="$25" lead="lead" rows={[]}
        cancelLabel="Back" goLabel="Continue"
        onBack={onBack} onGo={onGo}
      />,
    );
    fireEvent.click(screen.getByText('Continue'));
    expect(onGo).toHaveBeenCalledTimes(1);
    expect(onBack).not.toHaveBeenCalled();
  });

  it('calls onBack exactly once per click on the cancel button, never onGo', () => {
    const onGo = vi.fn();
    const onBack = vi.fn();
    render(
      <PurchaseConfirm
        amount="$25" lead="lead" rows={[]}
        cancelLabel="Back" goLabel="Continue"
        onBack={onBack} onGo={onGo}
      />,
    );
    fireEvent.click(screen.getByText('Back'));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onGo).not.toHaveBeenCalled();
  });

  it('two rapid clicks on go still only fire onGo twice, once per click — the caller must guard re-entrancy', () => {
    // This component has no internal "already submitted" state of its own —
    // it is a dumb body whose caller supplies the frame AND the submit guard
    // (both BuyLicenseButton and AddCreditModal close the panel inside onGo).
    // Pinning this here documents that fact for whoever edits either caller.
    const onGo = vi.fn();
    render(
      <PurchaseConfirm
        amount="$25" lead="lead" rows={[]}
        cancelLabel="Back" goLabel="Continue"
        onBack={vi.fn()} onGo={onGo}
      />,
    );
    const btn = screen.getByText('Continue');
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(onGo).toHaveBeenCalledTimes(2);
  });
});

describe('formatUsd', () => {
  it('drops trailing cents on a whole dollar amount', () => {
    expect(formatUsd(25_000_000)).toBe('$25');
  });

  it('keeps two decimals on a non-whole amount', () => {
    expect(formatUsd(24_710_000)).toBe('$24.71');
  });

  it('handles zero as a whole dollar amount', () => {
    expect(formatUsd(0)).toBe('$0');
  });
});
