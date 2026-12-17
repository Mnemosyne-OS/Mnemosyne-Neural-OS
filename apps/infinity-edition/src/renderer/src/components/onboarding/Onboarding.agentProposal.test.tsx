// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The real wizard receives an agent's plan (doc 155 lot 2): the card shows,
 * main hears "shown", "Use" fills the screens and reports "accepted",
 * "Ignore" reports "dismissed". The pieces have their own tests; this one
 * exercises the wiring between them.
 *
 * 🪤 framer-motion is mocked to plain elements by test/setup.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';

const h = vi.hoisted(() => ({ setLang: vi.fn() }));

vi.mock('../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: h.setLang, languages: {} }),
  setLang: h.setLang,
  currentLang: () => 'en',
  LANGUAGES: { en: { label: 'English' }, fr: { label: 'Français' } },
}));

import Onboarding from './Onboarding';

type ProposalCb = (req: { requestId: string; id: string; plan: Record<string, unknown>; measures: unknown[] }) => void;
let deliver: ProposalCb | null = null;
const proposalShown = vi.fn();
const proposalOutcome = vi.fn();

beforeEach(() => {
  deliver = null;
  proposalShown.mockReset();
  proposalOutcome.mockReset();
  h.setLang.mockReset();
  localStorage.clear();
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: {
      dialog: { selectFile: vi.fn(), selectFolder: vi.fn() },
      system: { restoreBackup: vi.fn() },
      setup: {
        onProposal: (cb: ProposalCb) => { deliver = cb; return () => { deliver = null; }; },
        proposalShown,
        proposalOutcome,
      },
    },
  });
});
afterEach(() => cleanup());

function propose(plan: Record<string, unknown>) {
  act(() => { deliver?.({ requestId: 'r1', id: 'p1', plan, measures: [] }); });
}

describe('Onboarding — an agent\'s plan', () => {
  it('shows the card and tells main it is on screen', () => {
    render(<Onboarding onComplete={vi.fn()} />);
    expect(deliver).not.toBeNull();
    propose({ aiName: 'Irina' });
    expect(screen.getByTestId('agent-proposal')).toBeTruthy();
    expect(proposalShown).toHaveBeenCalledWith({ requestId: 'r1', ok: true });
  });

  it('Use reports accepted, applies the language, and the identity screen opens with the plan\'s profile chosen', () => {
    render(<Onboarding onComplete={vi.fn()} />);
    propose({ identity: ['developer'], language: 'fr' });
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.agentPlan.use' }));
    expect(proposalOutcome).toHaveBeenCalledWith({ id: 'p1', outcome: 'accepted' });
    expect(h.setLang).toHaveBeenCalledWith('fr');
    expect(screen.queryByTestId('agent-proposal')).toBeNull();
    fireEvent.click(screen.getByTestId('welcome-continue'));
    expect(screen.getByTestId('identity-developer').style.background).toBe('var(--active-bg)');
    expect(screen.getByTestId('identity-creative').style.background).toBe('var(--bg-surface)');
  });

  it('Ignore reports dismissed and leaves the screens empty', () => {
    render(<Onboarding onComplete={vi.fn()} />);
    propose({ identity: ['developer'] });
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.agentPlan.ignore' }));
    expect(proposalOutcome).toHaveBeenCalledWith({ id: 'p1', outcome: 'dismissed' });
    fireEvent.click(screen.getByTestId('welcome-continue'));
    expect(screen.getByTestId('identity-developer').style.background).toBe('var(--bg-surface)');
  });
});
