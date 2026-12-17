// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The strict mode and the content inspection in Settings (doc 284 lot 7, §3.2):
 * both off by default, the inspection starts only with the box ticked, and an
 * unreadable state is said, never shown as « off ».
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import EgressModesSection from './EgressModesSection';
import { setLang } from '../../../i18n/useI18n';
import { mockMnemo } from '../../../../../test/setup';

type Modes = NonNullable<Awaited<ReturnType<typeof window.mnemo.egress.modes>>['data']>;

const OFF: Modes = {
  strict: { enabled: false, changedAt: null, unreadable: false },
  cut: { enabled: false, changedAt: null, unreadable: false },
  inspection: { active: false, until: null, kept: 0, keptBytes: 0, withheld: 0, tooLarge: 0 },
};
const modes = (over: { strict?: Partial<Modes['strict']>; inspection?: Partial<Modes['inspection']> } = {}): Modes => ({
  strict: { ...OFF.strict, ...over.strict },
  cut: OFF.cut,
  inspection: { ...OFF.inspection, ...over.inspection },
});

beforeEach(() => {
  setLang('en');
  mockMnemo.egress.modes.mockResolvedValue({ success: true, data: OFF });
  mockMnemo.egress.setModes.mockResolvedValue({ success: false, error: 'BAD_REQUEST' });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('EgressModesSection', () => {
  it('shows the strict mode off with its rule, and turns it on from the switch', async () => {
    mockMnemo.egress.setModes.mockResolvedValueOnce({ success: true, data: modes({ strict: { enabled: true, changedAt: '2026-12-07T10:00:00.000Z' } }) });
    const onChanged = vi.fn();
    render(<EgressModesSection onChanged={onChanged} />);
    const sw = await screen.findByTestId('egress-strict-switch') as HTMLInputElement;
    expect(sw.checked).toBe(false);
    expect(screen.getByTestId('egress-strict-state')).toHaveTextContent('first host');

    fireEvent.click(sw);
    await waitFor(() => expect(mockMnemo.egress.setModes).toHaveBeenCalledWith({ strict: true }));
    await waitFor(() => expect((screen.getByTestId('egress-strict-switch') as HTMLInputElement).checked).toBe(true));
    expect(screen.getByTestId('egress-strict-state')).toHaveTextContent('On since');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('says a refused change, in words and with its code, and keeps the switch as it was', async () => {
    mockMnemo.egress.setModes.mockResolvedValueOnce({ success: false, error: 'NOT_A_SHELL_FRAME' });
    const onChanged = vi.fn();
    render(<EgressModesSection onChanged={onChanged} />);
    fireEvent.click(await screen.findByTestId('egress-strict-switch'));
    const alert = await screen.findByTestId('egress-modes-error');
    expect(alert).toHaveTextContent("Only the app's own Settings can change it.");
    expect(alert).toHaveTextContent('NOT_A_SHELL_FRAME');
    expect((screen.getByTestId('egress-strict-switch') as HTMLInputElement).checked).toBe(false);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('says modes that could not be read instead of showing them off', async () => {
    mockMnemo.egress.modes.mockResolvedValue({ success: false, error: 'EIO' });
    render(<EgressModesSection />);
    expect(await screen.findByTestId('egress-modes-error')).toHaveTextContent('EIO');
    expect(screen.queryByTestId('egress-strict-switch')).toBeNull();
    expect(screen.queryByTestId('egress-inspect-start')).toBeNull();
  });

  it('says a stored strict choice that could not be read', async () => {
    mockMnemo.egress.modes.mockResolvedValue({ success: true, data: modes({ strict: { unreadable: true } }) });
    render(<EgressModesSection />);
    expect(await screen.findByTestId('egress-strict-state')).toHaveTextContent('could not be read');
  });

  it('starts the inspection only once the box is ticked, for the chosen duration', async () => {
    mockMnemo.egress.setModes.mockResolvedValueOnce({
      success: true,
      data: modes({ inspection: { active: true, until: '2026-12-07T11:00:00.000Z' } }),
    });
    render(<EgressModesSection />);
    const start = await screen.findByTestId('egress-inspect-start') as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    // Off, the line says what would be kept and what never is.
    expect(screen.getByTestId('egress-inspect-state')).toHaveTextContent('Never the sign-in, licence or wallet ones');

    fireEvent.click(screen.getByTestId('egress-inspect-60'));
    fireEvent.click(start);
    expect(mockMnemo.egress.setModes).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('egress-inspect-consent'));
    expect((screen.getByTestId('egress-inspect-start') as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId('egress-inspect-start'));
    await waitFor(() => expect(mockMnemo.egress.setModes).toHaveBeenCalledWith({ inspect: { minutes: 60, consent: true } }));
    expect(await screen.findByTestId('egress-inspect-stop')).toBeTruthy();
    expect(screen.queryByTestId('egress-inspect-start')).toBeNull();
  });

  it('says what a running inspection holds and left out, and stops it', async () => {
    mockMnemo.egress.modes.mockResolvedValue({
      success: true,
      data: modes({ inspection: { active: true, until: '2026-12-07T11:00:00.000Z', kept: 3, keptBytes: 2048, withheld: 2, tooLarge: 1 } }),
    });
    mockMnemo.egress.setModes.mockResolvedValueOnce({ success: true, data: OFF });
    render(<EgressModesSection />);
    const state = await screen.findByTestId('egress-inspect-state');
    expect(state).toHaveTextContent('3 kept');
    expect(state).toHaveTextContent('2 left out: credentials');
    expect(state).toHaveTextContent('1 left out: size');

    fireEvent.click(screen.getByTestId('egress-inspect-stop'));
    await waitFor(() => expect(mockMnemo.egress.setModes).toHaveBeenCalledWith({ inspect: null }));
    expect(await screen.findByTestId('egress-inspect-start')).toBeTruthy();
    // The agreement is asked again for the next run.
    expect((screen.getByTestId('egress-inspect-consent') as HTMLInputElement).checked).toBe(false);
  });

  it('follows an inspection that ends by itself', async () => {
    let push: ((m: Modes) => void) | null = null;
    mockMnemo.egress.onModesChanged.mockImplementation(((cb: (m: Modes) => void) => { push = cb; return () => {}; }) as never);
    mockMnemo.egress.modes.mockResolvedValue({
      success: true,
      data: modes({ inspection: { active: true, until: '2026-12-07T11:00:00.000Z' } }),
    });
    render(<EgressModesSection />);
    await screen.findByTestId('egress-inspect-stop');
    act(() => { push?.(OFF); });
    expect(screen.getByTestId('egress-inspect-start')).toBeTruthy();
  });
});
