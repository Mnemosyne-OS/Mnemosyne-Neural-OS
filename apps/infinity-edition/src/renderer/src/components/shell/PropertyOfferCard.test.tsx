// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PropertyOfferCard — the question asked after a folder's scan (doc 213 §5).
 * What it pins: it asks only after a COMPLETED wave that wrote something, once
 * per vault and session; « Choose » opens the studio on that vault and files
 * nothing; « No » answers every key it showed.
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PropertyOfferCard from './PropertyOfferCard';
import { OPEN_SETTINGS_EVENT, peekSettingsDeepLink, consumeSettingsDeepLink } from '../../lib/settingsDeepLink';

type Wave = Parameters<Parameters<typeof window.mnemo.docwatch.onWave>[0]>[0];
let emit: (evt: Partial<Wave>) => void = () => {};
const rules = vi.fn();

const STATUS = { key: 'status', label: 'Status', files: 4, values: [{ value: 'read', label: 'Read', files: 3 }, { value: 'abandoned', label: 'Abandoned', files: 1 }] };

beforeEach(() => {
  rules.mockReset().mockImplementation(async (o: { op: string }) =>
    o.op === 'offer' ? { success: true, data: { properties: [STATUS], filesRead: 4 } } : { success: true, data: { key: 'status' } });
  const w = window as unknown as { mnemo: { docwatch: Record<string, unknown>; spineTopics: Record<string, unknown> } };
  w.mnemo.docwatch.onWave = vi.fn((cb: (e: Wave) => void) => { emit = (e) => cb({ kind: 'completed', vaultId: 'v1', vaultName: 'Books', processed: 4, ...e } as Wave); return () => {}; });
  w.mnemo.spineTopics.rules = rules;
  consumeSettingsDeepLink();
});

describe('PropertyOfferCard', () => {
  it('asks after a completed wave, and says the property with its values', async () => {
    render(<PropertyOfferCard />);
    act(() => emit({}));
    expect(await screen.findByTestId('property-offer-first')).toHaveTextContent('4 notes have a « Status » property (Read, Abandoned).');
    expect(rules).toHaveBeenCalledWith({ vaultId: 'v1', op: 'offer' });
  });

  it('stays silent on a wave still running, one that wrote nothing, and a vault already asked', async () => {
    render(<PropertyOfferCard />);
    act(() => emit({ kind: 'progress' }));
    act(() => emit({ processed: 0 }));
    expect(rules).not.toHaveBeenCalled();
    act(() => emit({}));
    await screen.findByTestId('property-offer');
    act(() => emit({}));
    expect(rules).toHaveBeenCalledTimes(1);
  });

  it('« Choose » opens the studio on that vault and files nothing', async () => {
    const opened = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, opened);
    render(<PropertyOfferCard />);
    act(() => emit({}));
    await userEvent.click(await screen.findByRole('button', { name: 'Choose' }));
    expect(opened).toHaveBeenCalled();
    expect(peekSettingsDeepLink()).toEqual({ page: 'spineStudio', vaultId: 'v1' });
    expect(rules.mock.calls.map(c => c[0].op)).toEqual(['offer']);
    expect(screen.queryByTestId('property-offer')).not.toBeInTheDocument();
    window.removeEventListener(OPEN_SETTINGS_EVENT, opened);
  });

  it('« No » answers every key it showed', async () => {
    render(<PropertyOfferCard />);
    act(() => emit({}));
    await userEvent.click(await screen.findByRole('button', { name: 'No' }));
    await waitFor(() => expect(rules).toHaveBeenCalledWith({ vaultId: 'v1', op: 'answer', key: 'status', answer: 'dismissed' }));
    await waitFor(() => expect(screen.queryByTestId('property-offer')).not.toBeInTheDocument());
  });

  it('nothing to offer: no card', async () => {
    rules.mockResolvedValue({ success: true, data: { properties: [], filesRead: 4 } });
    render(<PropertyOfferCard />);
    act(() => emit({}));
    await waitFor(() => expect(rules).toHaveBeenCalled());
    expect(screen.queryByTestId('property-offer')).not.toBeInTheDocument();
  });
});
