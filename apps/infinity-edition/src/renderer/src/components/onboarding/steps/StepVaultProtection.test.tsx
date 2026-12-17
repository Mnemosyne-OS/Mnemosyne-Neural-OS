// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepVaultProtection.test.tsx — the opt-in must not become an opt-out.
 *
 * This step decides, at the end of onboarding, which vaults never leave the machine.
 * The failure that matters is not "the toggle does nothing" — it is the screen
 * silently REMOVING a protection someone already has, or writing MAXIMUM onto a
 * vault nobody ticked. Both are one boolean wide and neither is visible afterwards.
 *
 * Driven against the real component: what reaches vault:updateManifest is the
 * assertion, not what the component renders.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import StepVaultProtection from './StepVaultProtection';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const scanTree = vi.fn();
const updateManifest = vi.fn().mockResolvedValue({ success: true });

const node = (name: string, protection: string, extra: Record<string, unknown> = {}) => ({
  manifest: {
    absolutePath: `/vaults/${name}`,
    displayName: name,
    icon: '🗂',
    permissions: { protection, mixableWith: [], multiWindow: true, visibleInNeuralMap: false, ...extra },
  },
  children: [],
});

beforeEach(() => {
  vi.clearAllMocks();
  updateManifest.mockResolvedValue({ success: true });
  (window as unknown as { mnemo: unknown }).mnemo = { vault: { scanTree, updateManifest } };
});
afterEach(() => { cleanup(); });

/** Renders and waits for the vault list to settle. */
async function show(nodes: unknown[]) {
  scanTree.mockResolvedValue({ nodes });
  const onNext = vi.fn();
  render(<StepVaultProtection onNext={onNext} />);
  if (nodes.length) await screen.findByText('Journal');
  return onNext;
}

describe('nothing is protected unless it is ticked', () => {
  it('writes nothing when the user continues without choosing', async () => {
    const onNext = await show([node('Journal', 'NORMAL'), node('Dev', 'NORMAL')]);
    fireEvent.click(screen.getByText('onboarding.protection.none'));
    await waitFor(() => expect(onNext).toHaveBeenCalled());
    expect(updateManifest, 'a vault was protected without being ticked').not.toHaveBeenCalled();
  });

  it('protects exactly the vault that was ticked', async () => {
    const onNext = await show([node('Journal', 'NORMAL'), node('Dev', 'NORMAL')]);
    fireEvent.click(screen.getByText('Journal'));
    fireEvent.click(screen.getByText('onboarding.protection.confirm'));
    await waitFor(() => expect(onNext).toHaveBeenCalled());
    expect(updateManifest).toHaveBeenCalledOnce();
    expect(updateManifest).toHaveBeenCalledWith('/vaults/Journal', {
      permissions: expect.objectContaining({ protection: 'MAXIMUM' }),
    });
  });

  it('keeps the rest of the permissions block intact', async () => {
    // A patch that dropped mixableWith / visibleInNeuralMap would push a journal
    // into the neural map and the dream layer as a side effect of protecting it.
    await show([node('Journal', 'NORMAL')]);
    fireEvent.click(screen.getByText('Journal'));
    fireEvent.click(screen.getByText('onboarding.protection.confirm'));
    await waitFor(() => expect(updateManifest).toHaveBeenCalled());
    const patch = updateManifest.mock.calls[0]?.[1] as { permissions: Record<string, unknown> };
    expect(patch.permissions.visibleInNeuralMap).toBe(false);
    expect(patch.permissions.mixableWith).toEqual([]);
  });
});

describe('it never removes a protection that already exists', () => {
  it('arrives pre-ticked for a vault already MAXIMUM, and leaves it alone', async () => {
    const onNext = await show([node('Journal', 'MAXIMUM')]);
    expect(screen.getByText('onboarding.protection.staysLocal'), 'the existing protection is not shown as active').toBeTruthy();
    fireEvent.click(screen.getByText('onboarding.protection.confirm'));
    await waitFor(() => expect(onNext).toHaveBeenCalled());
    expect(updateManifest, 'an unchanged vault was rewritten').not.toHaveBeenCalled();
  });

  it('only un-protects when the user deliberately unticks', async () => {
    // The screen CAN lift a protection — that is the point of a governed choice —
    // but only on an explicit gesture, never as a side effect of walking through.
    await show([node('Journal', 'MAXIMUM')]);
    fireEvent.click(screen.getByText('Journal'));
    fireEvent.click(screen.getByText('onboarding.protection.none'));
    await waitFor(() => expect(updateManifest).toHaveBeenCalled());
    expect(updateManifest).toHaveBeenCalledWith('/vaults/Journal', {
      permissions: expect.objectContaining({ protection: 'NORMAL' }),
    });
  });
});

describe('it never strands anyone on the last screen', () => {
  it('skips itself when there is no vault to offer', async () => {
    const onNext = await show([]);
    await waitFor(() => expect(onNext).toHaveBeenCalled());
  });

  it('advances even when writing the manifest fails', async () => {
    updateManifest.mockRejectedValue(new Error('disk is read-only'));
    const onNext = await show([node('Journal', 'NORMAL')]);
    fireEvent.click(screen.getByText('Journal'));
    fireEvent.click(screen.getByText('onboarding.protection.confirm'));
    await waitFor(() => expect(onNext, 'onboarding dead-ends on a write failure').toHaveBeenCalled());
  });

  it('advances even when the vault scan fails outright', async () => {
    scanTree.mockRejectedValue(new Error('no vault root'));
    const onNext = vi.fn();
    render(<StepVaultProtection onNext={onNext} />);
    await waitFor(() => expect(onNext).toHaveBeenCalled());
  });

  it('does not repeat the auto-skip when the parent hands it a new onNext identity', async () => {
    // Onboarding.tsx defines `next` inline, with no useCallback, so a fresh
    // function reaches this step on every one of the wizard's own re-renders.
    // Calling onNext({}) triggers exactly that re-render in the real app
    // (`setProfile` inside `next`) — before the guard, the effect's dependency
    // array (which includes `onNext`) saw the new identity and fired again,
    // which re-rendered the wizard again, forever, on the one screen that has
    // no vault to offer.
    scanTree.mockResolvedValue({ nodes: [] });
    const onNextA = vi.fn();
    const { rerender } = render(<StepVaultProtection onNext={onNextA} />);
    await waitFor(() => expect(onNextA).toHaveBeenCalledTimes(1));

    const onNextB = vi.fn();
    rerender(<StepVaultProtection onNext={onNextB} />);
    await new Promise(r => setTimeout(r, 0));
    expect(onNextB, 'a new onNext reference must not retrigger the auto-skip').not.toHaveBeenCalled();
  });
});

describe('sub-vaults are protectable too', () => {
  it('flattens the tree instead of offering only the roots', async () => {
    scanTree.mockResolvedValue({
      nodes: [{ ...node('Journal', 'NORMAL'), children: [node('Journal/Health', 'NORMAL')] }],
    });
    render(<StepVaultProtection onNext={vi.fn()} />);
    expect(await screen.findByText('Journal/Health')).toBeTruthy();
  });
});
