// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EmbedGpuOfferCard.test.tsx — « the NVIDIA card can encode this memory »
 * (doc 160 §10.4). What it owes: silent until main pushes an offer; the sizes
 * in decimal GB; nothing downloaded before the main button; three exits; a
 * failure said in words; what main reports, never an assumed switch.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import EmbedGpuOfferCard from './EmbedGpuOfferCard';
import { fmtGb } from '../settings/pages/embedSpaceWords';

type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.embedSpace as unknown as {
  install: Fn; migrate: Fn; declineOffer: Fn; cancelInstall: Fn; onOffer: Fn; onInstallProgress: Fn;
};

const offer = (over: Partial<EmbedSpaceCardOffer> = {}): EmbedSpaceCardOffer => ({
  reason: 'empty', gpuName: 'NVIDIA GeForce RTX 5070', rows: 0, files: 412, vaultName: 'mon-depot',
  modelBytes: 1_665_293_108, engineBytesMax: 2_500_000_000, installed: false,
  ...over,
});

/** Status as main answers after an install: the target tells whether it switched. */
const after = (target: 'q8' | 'fp32', fp32Refusal: string | null = null) => ({
  success: true,
  data: { state: { target, phase: target === 'fp32' ? 'migrating' : 'idle' }, refusal: { fp32: fp32Refusal, q8: null } },
});

function mount(): (o: EmbedSpaceCardOffer) => void {
  let push: ((o: EmbedSpaceCardOffer) => void) | null = null;
  api().onOffer.mockImplementation((cb: (o: EmbedSpaceCardOffer) => void) => { push = cb; return () => {}; });
  render(<EmbedGpuOfferCard />);
  expect(push).not.toBeNull();
  return (o) => act(() => { push!(o); });
}

beforeEach(() => {
  api().onInstallProgress.mockReturnValue(() => {});
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('fmtGb — the unit the screen writes', () => {
  it('🚨 decimal GB: the two model files are 1.67 GB, not the 1.55 GiB 2.1.0 wrote as « Go »', () => {
    expect(fmtGb(1_665_293_108)).toBe('1.67');
    expect(fmtGb(2_500_000_000)).toBe('2.5');
    expect(fmtGb(10_000_000_000)).toBe('10');
  });
});

describe('EmbedGpuOfferCard', () => {
  it('renders NOTHING until main pushes an offer', () => {
    const { container } = render(<EmbedGpuOfferCard />);
    expect(container.innerHTML).toBe('');
  });

  it('🚨 an offer downloads nothing by itself, and says the sizes in decimal GB', async () => {
    const push = mount();
    push(offer());
    expect(screen.getByText(/NVIDIA GeForce RTX 5070/)).toBeTruthy();
    expect(screen.getByTestId('embed-offer-download').textContent).toContain('1.67 GB');
    expect(screen.getByTestId('embed-offer-download').textContent).toContain('2.5 GB');
    expect(screen.getByTestId('embed-offer-why').textContent).toContain('412');
    await Promise.resolve();
    expect(api().install).not.toHaveBeenCalled();
    expect(api().migrate).not.toHaveBeenCalled();
  });

  it('a big wave names the vectors the switch re-encodes', () => {
    const push = mount();
    push(offer({ reason: 'big', rows: 4200, files: 900 }));
    const why = screen.getByTestId('embed-offer-why').textContent ?? '';
    expect(why).toContain('900');
    expect(why).toContain('4200');
  });

  it('the main button installs and asks main to switch after (thenSwitch)', async () => {
    api().install.mockResolvedValue(after('fp32'));
    const push = mount();
    push(offer());
    fireEvent.click(screen.getByTestId('embed-offer-accept'));
    await waitFor(() => expect(api().install).toHaveBeenCalledWith({ thenSwitch: true }));
    expect((await screen.findByTestId('embed-offer-done')).textContent).toMatch(/moving onto it/);
  });

  it('🚨 an install main did not follow with a switch is said so, never shown as done', async () => {
    api().install.mockResolvedValue(after('q8'));
    const push = mount();
    push(offer());
    fireEvent.click(screen.getByTestId('embed-offer-accept'));
    expect((await screen.findByTestId('embed-offer-done')).textContent).toMatch(/did not start/);
  });

  it('a cancelled install closes the card instead of claiming anything', async () => {
    api().install.mockResolvedValue(after('q8', 'ENGINE_NOT_INSTALLED'));
    const push = mount();
    push(offer());
    fireEvent.click(screen.getByTestId('embed-offer-accept'));
    await waitFor(() => expect(screen.queryByTestId('embed-offer')).toBeNull());
  });

  it('an engine already proven: the button switches, nothing is installed', async () => {
    api().migrate.mockResolvedValue({ success: true });
    const push = mount();
    push(offer({ installed: true, engineBytesMax: 0, modelBytes: 0 }));
    expect(screen.getByTestId('embed-offer-download').textContent).toMatch(/Nothing to download/);
    fireEvent.click(screen.getByTestId('embed-offer-accept'));
    await waitFor(() => expect(api().migrate).toHaveBeenCalledWith('fp32'));
    expect(api().install).not.toHaveBeenCalled();
  });

  it('a switch main refuses, engine already there, is said in words too', async () => {
    api().migrate.mockResolvedValue({ success: false, error: 'ALREADY_RUNNING' });
    const push = mount();
    push(offer({ installed: true, engineBytesMax: 0, modelBytes: 0 }));
    fireEvent.click(screen.getByTestId('embed-offer-accept'));
    expect((await screen.findByTestId('embed-offer-failed')).textContent).toMatch(/a pass is already running/);
  });

  it('a Blackwell install that fails says why in words, not the code', async () => {
    api().install.mockResolvedValue({ success: false, error: 'ARCH_UNSUPPORTED' });
    const push = mount();
    push(offer());
    fireEvent.click(screen.getByTestId('embed-offer-accept'));
    expect((await screen.findByTestId('embed-offer-failed')).textContent).toMatch(/CUDA libraries do not run on this card/);
  });

  it('« Never » is kept by main, and the card closes', async () => {
    const push = mount();
    push(offer());
    fireEvent.click(screen.getByTestId('embed-offer-never'));
    await waitFor(() => expect(api().declineOffer).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByTestId('embed-offer')).toBeNull());
  });

  it('« Later » closes without writing anything', () => {
    const push = mount();
    push(offer());
    fireEvent.click(screen.getByText('Later'));
    expect(screen.queryByTestId('embed-offer')).toBeNull();
    expect(api().declineOffer).not.toHaveBeenCalled();
  });
});
