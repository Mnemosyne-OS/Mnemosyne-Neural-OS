// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A panel that crashes must still be closable: the run stays « busy » until it
 * is, so the crash card carries a close button that ends the run (doc 164 §4).
 */
import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ScenarioHost from './ScenarioHost';
import { isScenarioRunning, startScenario } from '../../../lib/scenarios/scenarioEvents';
import { BACK_FROM_CLASS_ID } from '../../../lib/scenarios/builtinScenarios';

vi.mock('./ScenarioPanel', () => ({
  default: () => { throw new Error('the panel broke'); },
}));

/** The chip is offered to the student profile (SCENARIO_AUDIENCE). */
const STUDENT = ['student'] as const;

describe('ScenarioHost, the panel crashed', () => {
  it('🚨 the crash card closes the run: the chip comes back and a new start is heard', async () => {
    const user = userEvent.setup();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ScenarioHost deskIsEmpty blocked={false} identities={STUDENT} />);
    act(() => { startScenario(BACK_FROM_CLASS_ID); });
    const card = await screen.findByTestId('scenario-crashed');
    expect(isScenarioRunning()).toBe(true);
    await user.click(within(card).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.getByTestId('scenario-launchers')).toBeTruthy());
    expect(isScenarioRunning()).toBe(false);
    let outcome: string | undefined;
    act(() => { outcome = startScenario(BACK_FROM_CLASS_ID); });
    expect(outcome).toBe('started');
  });
});
