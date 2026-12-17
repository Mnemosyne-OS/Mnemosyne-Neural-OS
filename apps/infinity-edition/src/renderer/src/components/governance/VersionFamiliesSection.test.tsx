// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VersionFamiliesSection.test.tsx — doc 261 lot 2: the version families are shown,
 * a link can be broken and linked again, and the three states are drawn.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import VersionFamiliesSection from './VersionFamiliesSection';
import { mockMnemo } from '../../../../test/setup';

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { cleanup(); });

const NEW = 'C:\\Docs\\tarifs\\Tarif-public-HT-2026-v1.xlsx';
const OLD = 'C:\\Docs\\tarifs\\Tarif-public-HT-2025.xlsx';
const family = (older: string[], broken: string[]) => ({
  success: true, data: { families: [{ vaultId: 'commercial', vaultName: 'Commercial', newest: NEW, older, broken }] },
});

describe('VersionFamiliesSection', () => {
  it('shows each family: the vault, the newest file and the older one', async () => {
    mockMnemo.governance.getVersionFamilies.mockResolvedValueOnce(family([OLD], []));
    await act(async () => { render(<VersionFamiliesSection />); });
    await waitFor(() => expect(screen.getByText('Tarif-public-HT-2026-v1.xlsx')).toBeInTheDocument());
    expect(screen.getByText('Tarif-public-HT-2025.xlsx')).toBeInTheDocument();
    expect(screen.getByText('Commercial')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /not a version/i })).toBeInTheDocument();
  });

  it('breaks a link with linked: false, then reads the families again', async () => {
    mockMnemo.governance.getVersionFamilies
      .mockResolvedValueOnce(family([OLD], []))
      .mockResolvedValueOnce(family([], [OLD]));
    await act(async () => { render(<VersionFamiliesSection />); });
    await waitFor(() => expect(screen.getByRole('button', { name: /not a version/i })).toBeInTheDocument());
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /not a version/i })); });
    expect(mockMnemo.governance.setVersionLink).toHaveBeenCalledWith('commercial', OLD, false);
    await waitFor(() => expect(screen.getByRole('button', { name: /link again/i })).toBeInTheDocument());
  });

  it('links a broken file again with linked: true', async () => {
    mockMnemo.governance.getVersionFamilies.mockResolvedValue(family([], [OLD]));
    await act(async () => { render(<VersionFamiliesSection />); });
    await waitFor(() => expect(screen.getByRole('button', { name: /link again/i })).toBeInTheDocument());
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /link again/i })); });
    expect(mockMnemo.governance.setVersionLink).toHaveBeenCalledWith('commercial', OLD, true);
  });

  it('says when no document has an older version', async () => {
    mockMnemo.governance.getVersionFamilies.mockResolvedValueOnce({ success: true, data: { families: [] } });
    await act(async () => { render(<VersionFamiliesSection />); });
    await waitFor(() => expect(screen.getByText(/no document has an older version/i)).toBeInTheDocument());
  });

  it('shows the error with a retry that reads again', async () => {
    mockMnemo.governance.getVersionFamilies
      .mockResolvedValueOnce({ success: false, error: 'boom' })
      .mockResolvedValueOnce({ success: true, data: { families: [] } });
    await act(async () => { render(<VersionFamiliesSection />); });
    await waitFor(() => expect(screen.getByText(/could not be read: boom/i)).toBeInTheDocument());
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /retry/i })); });
    await waitFor(() => expect(screen.getByText(/no document has an older version/i)).toBeInTheDocument());
  });

  it('a refused change is said, not swallowed', async () => {
    mockMnemo.governance.getVersionFamilies.mockResolvedValue(family([OLD], []));
    mockMnemo.governance.setVersionLink.mockResolvedValueOnce({ success: false, error: 'vault not ACTIVE' });
    await act(async () => { render(<VersionFamiliesSection />); });
    await waitFor(() => expect(screen.getByRole('button', { name: /not a version/i })).toBeInTheDocument());
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /not a version/i })); });
    await waitFor(() => expect(screen.getByText(/not changed: vault not active/i)).toBeInTheDocument());
  });
});
