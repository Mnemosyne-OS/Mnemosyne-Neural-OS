// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatIntelligenceGate.test.tsx — the dev-forced card must declare itself.
 *
 * DEV_FLAG_NO_INTELLIGENCE draws this card on a machine that is already
 * configured, pixel-identical to a genuine first run — identical enough that
 * its own author took it for a real outage and redid onboarding for nothing
 * (2026-08-25). These tests pin the one deliberate difference: a
 * "simulated (dev)" marker that appears exactly when `readiness.simulated`
 * is set, and never on a real first run.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { ChatIntelligenceGate } from './ChatIntelligenceGate';
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import type { IntelligenceReadiness } from './useIntelligenceReadiness';

vi.mock('../../../lib/settingsDeepLink', () => ({ openSettingsAt: vi.fn() }));
// The sponsored-credit button owns its own bridges and cooldown; not under test.
vi.mock('../wallet/CreditRequestButton', () => ({ CreditRequestButton: () => null }));

// `t` returns the KEY so assertions survive copy edits in en.json.
const t = (k: string) => k;

function readiness(overrides: Partial<IntelligenceReadiness>): IntelligenceReadiness {
  return {
    verdict: 'none',
    creditUsdMicro: null,
    localSuggestion: null,
    firstRun: true,
    simulated: false,
    refresh: vi.fn(),
    ...overrides,
  };
}

afterEach(cleanup);

describe('ChatIntelligenceGate — dev-simulation marker', () => {
  it('shows the marker when the dev flag forces the card', () => {
    render(<ChatIntelligenceGate t={t} readiness={readiness({ simulated: true })} />);
    expect(screen.getByText('chat.gate.devSimulated')).toBeTruthy();
    // The card itself still renders as the real one would.
    expect(screen.getByText('chat.gate.noneTitle')).toBeTruthy();
  });

  it('never shows the marker on a genuine first run', () => {
    render(<ChatIntelligenceGate t={t} readiness={readiness({ simulated: false })} />);
    expect(screen.getByText('chat.gate.noneTitle')).toBeTruthy();
    expect(screen.queryByText('chat.gate.devSimulated')).toBeNull();
  });
});

describe('ChatIntelligenceGate — each door opens the tab where its fix is', () => {
  it('« my own API keys » opens Intelligence › Access, « a local model » opens Model', () => {
    render(<ChatIntelligenceGate t={t} readiness={readiness({})} />);
    fireEvent.click(screen.getByText('chat.gate.doorKeys'));
    expect(openSettingsAt).toHaveBeenLastCalledWith({ page: 'api', tab: 'keys' });
    fireEvent.click(screen.getByText('chat.gate.doorLocal'));
    expect(openSettingsAt).toHaveBeenLastCalledWith({ page: 'api', tab: 'model' });
  });
});
