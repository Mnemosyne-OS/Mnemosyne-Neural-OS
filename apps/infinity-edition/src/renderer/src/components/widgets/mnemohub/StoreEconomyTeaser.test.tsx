// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StoreEconomyTeaser.test.tsx — the decentralized-economy announcement page.
 * Locks the revenue-split figures, the six feature cards, the zero-trust note,
 * and the CTA wiring.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { StoreEconomyTeaser } from './StoreEconomyTeaser';

afterEach(() => { cleanup(); });

describe('StoreEconomyTeaser', () => {
  it('shows the 80 / 15 / 5 revenue split', () => {
    render(<StoreEconomyTeaser onStartPublishing={() => {}} />);
    expect(screen.getByText('80%')).toBeInTheDocument();
    expect(screen.getByText('15%')).toBeInTheDocument();
    expect(screen.getByText('5%')).toBeInTheDocument();
    expect(screen.getByText(/for the developer/i)).toBeInTheDocument();
    expect(screen.getAllByText(/community dao/i).length).toBeGreaterThan(0);
  });

  it('renders all six pillars of the economy', () => {
    render(<StoreEconomyTeaser onStartPublishing={() => {}} />);
    expect(screen.getByText(/wallet-native payments/i)).toBeInTheDocument();
    expect(screen.getByText(/sell directly on the store/i)).toBeInTheDocument();
    expect(screen.getByText(/automated smart contracts/i)).toBeInTheDocument();
    expect(screen.getByText(/5% funds the dao/i)).toBeInTheDocument();
    expect(screen.getAllByText(/bounties/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/independent distribution/i)).toBeInTheDocument();
  });

  it('states the zero-trust guarantee', () => {
    render(<StoreEconomyTeaser onStartPublishing={() => {}} />);
    expect(screen.getByText(/zero-trust by design/i)).toBeInTheDocument();
  });

  it('routes the CTA back to publishing', () => {
    const onStartPublishing = vi.fn();
    render(<StoreEconomyTeaser onStartPublishing={onStartPublishing} />);
    fireEvent.click(screen.getByRole('button', { name: /publish your app today/i }));
    expect(onStartPublishing).toHaveBeenCalledTimes(1);
  });

  it('shows the sticky side panel pitch next to the content', () => {
    render(<StoreEconomyTeaser onStartPublishing={() => {}} />);
    expect(screen.getByText(/your memory\. your apps\. your revenue\./i)).toBeInTheDocument();
    expect(screen.getByText(/sovereign cognitive apps/i)).toBeInTheDocument();
    expect(screen.getByText(/zero middlemen/i)).toBeInTheDocument();
  });
});
