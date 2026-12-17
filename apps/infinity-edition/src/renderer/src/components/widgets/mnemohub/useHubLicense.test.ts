// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * An unverified licence status (no chain answer, no offline token) means
 * nothing was checked. The Hub must read it as unknown, never as « no
 * licence », or a licensed person offline sees their cartridges padlocked
 * with « you need a licence ».
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useHubLicense } from './useHubLicense';

type Status = { licensed: boolean; source: string; unverified?: true; isFounder?: boolean };

function withStatus(data: Status): void {
  (window as unknown as { mnemo: { license: { getStatus: () => Promise<unknown> } } }).mnemo.license = {
    getStatus: vi.fn().mockResolvedValue({ success: true, data }),
  };
}

const original = (window as unknown as { mnemo: { license?: unknown } }).mnemo.license;
afterEach(() => {
  (window as unknown as { mnemo: { license?: unknown } }).mnemo.license = original;
});

describe('useHubLicense', () => {
  it('keeps an unverified status unknown (null), never false', async () => {
    withStatus({ licensed: false, source: 'NONE', unverified: true });
    const { result } = renderHook(() => useHubLicense());
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.licensed).toBeNull();
  });

  it('reads a checked refusal as false', async () => {
    withStatus({ licensed: false, source: 'NONE' });
    const { result } = renderHook(() => useHubLicense());
    await waitFor(() => expect(result.current.licensed).toBe(false));
  });

  it('reads a checked licence as true', async () => {
    withStatus({ licensed: true, source: 'ONCHAIN' });
    const { result } = renderHook(() => useHubLicense());
    await waitFor(() => expect(result.current.licensed).toBe(true));
  });
});
