// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The proposal card (doc 155 lot 2): it shows what the plan fills, the
 * numbers the app measured, what was left out, and the two answers.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import AgentProposalCard from './AgentProposalCard';

describe('AgentProposalCard', () => {
  it('lists the plan with the measured folders, and says a stopped count is a floor', () => {
    render(<AgentProposalCard
      proposal={{
        id: 'p1',
        plan: { aiName: 'Irina', folders: ['/a', '/b'], voice: false, llm: 'nope-model' },
        measures: [{ path: '/a', files: 1240, bytes: 380_000_000, partial: false }, { path: '/b', files: 20000, bytes: 2_000_000_000, partial: true }],
      }}
      enterprise={false} onUse={vi.fn()} onIgnore={vi.fn()}
    />);
    const card = screen.getByTestId('agent-proposal');
    expect(card.textContent).toContain('Irina');
    expect(card.textContent).toMatch(/\/a · 1,240 files · 380 MB/);
    expect(card.textContent).toMatch(/\/b · at least 20,000 files · 2\.0 GB/);
    expect(card.textContent).toMatch(/Off/);
    expect(card.textContent).toMatch(/nope-model · unknown model/);
  });

  it('Use and Ignore call back', async () => {
    const onUse = vi.fn();
    const onIgnore = vi.fn();
    render(<AgentProposalCard proposal={{ id: 'p1', plan: { aiName: 'Irina' }, measures: [] }} enterprise={false} onUse={onUse} onIgnore={onIgnore} />);
    await userEvent.click(screen.getByRole('button', { name: 'Use' }));
    await userEvent.click(screen.getByRole('button', { name: 'Ignore' }));
    expect(onUse).toHaveBeenCalledTimes(1);
    expect(onIgnore).toHaveBeenCalledTimes(1);
  });
});
