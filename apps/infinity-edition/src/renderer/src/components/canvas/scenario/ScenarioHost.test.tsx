// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The host: the chip on an empty desktop, the event that starts a scenario,
 * and the rule the empty desktop's line paid for (doc 113): the panel lives in
 * the host, so the first window that opens does not take it away.
 */
import { describe, it, expect } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ScenarioHost from './ScenarioHost';
import { isScenarioRunning, startScenario } from '../../../lib/scenarios/scenarioEvents';
import { BACK_FROM_CLASS_ID } from '../../../lib/scenarios/builtinScenarios';

/** The chip is offered to the student profile (SCENARIO_AUDIENCE). */
const STUDENT = ['student'] as const;

describe('ScenarioHost', () => {
  it('offers the shipped scenario on an empty desktop only', () => {
    const { rerender } = render(<ScenarioHost deskIsEmpty blocked={false} identities={STUDENT} />);
    expect(screen.getByRole('button', { name: /Back from class/ })).toBeTruthy();
    rerender(<ScenarioHost deskIsEmpty={false} blocked={false} identities={STUDENT} />);
    expect(screen.queryByTestId('scenario-launchers')).toBeNull();
    rerender(<ScenarioHost deskIsEmpty blocked identities={STUDENT} />);
    expect(screen.queryByTestId('scenario-launchers')).toBeNull();
  });

  it('no chip for a profile that did not say it studies', () => {
    render(<ScenarioHost deskIsEmpty blocked={false} identities={['developer']} />);
    expect(screen.queryByTestId('scenario-launchers')).toBeNull();
  });

  it('the chip starts the scenario', async () => {
    const user = userEvent.setup();
    render(<ScenarioHost deskIsEmpty blocked={false} identities={STUDENT} />);
    await user.click(screen.getByRole('button', { name: /Back from class/ }));
    expect(await screen.findByTestId('scenario-panel')).toBeTruthy();
  });

  it('🚨 the panel survives the desktop stopping being empty', async () => {
    const { rerender } = render(<ScenarioHost deskIsEmpty blocked={false} identities={STUDENT} />);
    act(() => { startScenario(BACK_FROM_CLASS_ID); });
    await screen.findByTestId('scenario-panel');
    rerender(<ScenarioHost deskIsEmpty={false} blocked identities={STUDENT} />);
    expect(screen.getByTestId('scenario-panel')).toBeTruthy();
  });

  it('says what it did with a start: started, busy, unknown, or unheard', async () => {
    const { unmount } = render(<ScenarioHost deskIsEmpty={false} blocked={false} identities={STUDENT} />);
    let outcome: string | undefined;
    act(() => { outcome = startScenario('no-such-scenario'); });
    expect(outcome).toBe('unknown-scenario');
    act(() => { outcome = startScenario(BACK_FROM_CLASS_ID); });
    expect(outcome).toBe('started');
    act(() => { outcome = startScenario(BACK_FROM_CLASS_ID); });
    expect(outcome).toBe('busy');
    unmount();
    expect(startScenario(BACK_FROM_CLASS_ID)).toBe('unheard');
  });

  it('closing the panel brings the chip back, and the scenario can start again', async () => {
    const user = userEvent.setup();
    render(<ScenarioHost deskIsEmpty blocked={false} identities={STUDENT} />);
    await user.click(screen.getByRole('button', { name: /Back from class/ }));
    await screen.findByTestId('scenario-panel');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByTestId('scenario-launchers')).toBeTruthy());
    let outcome: string | undefined;
    act(() => { outcome = startScenario(BACK_FROM_CLASS_ID); });
    expect(outcome).toBe('started');
  });

  it('🚨 tells the resting orb a panel holds the middle: on start, on close, and when the host leaves (doc 164 §4)', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<ScenarioHost deskIsEmpty blocked={false} identities={STUDENT} />);
    expect(isScenarioRunning()).toBe(false);
    act(() => { startScenario(BACK_FROM_CLASS_ID); });
    expect(isScenarioRunning()).toBe(true);
    await screen.findByTestId('scenario-panel');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(isScenarioRunning()).toBe(false);
    act(() => { startScenario(BACK_FROM_CLASS_ID); });
    expect(isScenarioRunning()).toBe(true);
    unmount();
    expect(isScenarioRunning()).toBe(false);
  });
});
