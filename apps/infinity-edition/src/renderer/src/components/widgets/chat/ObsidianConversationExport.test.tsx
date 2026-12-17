// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ObsidianConversationExport.test.tsx — the whole conversation into Obsidian
 * (doc 174 §20): not while an answer arrives, the saved conversation named to main.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ObsidianConversationExport } from './ObsidianConversationExport';
import { resetObsidianVaultsCache } from './obsidianVaults';

const A = { path: 'C:/Obs/Perso', name: 'Perso' };

describe('ObsidianConversationExport', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetObsidianVaultsCache();
    vi.mocked(window.mnemo.profile.get).mockResolvedValue({ obsidianUser: true });
    vi.mocked(window.mnemo.obsidian.vaults).mockResolvedValue({ success: true, data: { vaults: [A] } });
  });

  it('one click: main summarises the saved conversation into the vault', async () => {
    vi.mocked(window.mnemo.obsidian.exportConversation).mockResolvedValueOnce({ success: true, data: { path: 'p', name: 'n.md' } });
    render(<ObsidianConversationExport conversationId="c1" streaming={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Summarise this conversation into Obsidian (one model call)' }));
    await waitFor(() => expect(screen.getByTestId('obsidian-written')).toBeTruthy());
    expect(window.mnemo.obsidian.exportConversation).toHaveBeenCalledWith({
      vault: A.path, conversationId: 'c1', cutNotice: 'Older messages left out of this summary: {{n}}.',
    });
    expect(window.mnemo.obsidian.exportNote).not.toHaveBeenCalled();
  });

  it('nothing while an answer is still arriving', async () => {
    const { container } = render(<ObsidianConversationExport conversationId="c1" streaming />);
    await new Promise(r => setTimeout(r, 0));
    expect(container.innerHTML).toBe('');
  });
});
