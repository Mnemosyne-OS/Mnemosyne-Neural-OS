// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatModelPill.keysLocked.test.tsx — « Keys locked » must show when OTHER
 * routes remain.
 *
 * The notice used to render only when the option list was EMPTY. On a real
 * install the list is never empty (credits, local models), so an unreadable
 * keys.enc hid every cloud provider with nothing on screen saying why — found
 * in the app on 2026-10-05 (doc 35 §7, check 1).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ChatModelPill } from './ChatModelPill';

const t = (k: string) => k;

/** One local model installed and ready, so the list is never empty. */
function withOneLocalModel(): void {
  vi.mocked(window.mnemo.model.getInstalled).mockResolvedValue([{ id: 'qwen-9b', label: 'Qwen 9B', task: 'llm' }] as never);
  vi.mocked(window.mnemo.model.isReady).mockResolvedValue(true as never);
}

afterEach(() => {
  vi.mocked(window.mnemo.model.getInstalled).mockResolvedValue([] as never);
  vi.mocked(window.mnemo.model.isReady).mockResolvedValue(false as never);
  vi.mocked(window.mnemo.model.getCloudKeyStatus).mockResolvedValue({ providers: [], serviceAccountJsonPath: null, secure: true } as never);
});

describe('ChatModelPill — an unreadable key store beside other routes', () => {
  it('says « Keys locked » first in the open list when a local model is still offered', async () => {
    withOneLocalModel();
    vi.mocked(window.mnemo.model.getCloudKeyStatus).mockResolvedValue(
      { providers: [], serviceAccountJsonPath: null, unreadable: 'DECRYPT_FAILED' } as never,
    );
    render(<ChatModelPill t={t} />);

    const pill = await screen.findByTitle('chat.modelPillTitle');
    fireEvent.click(pill);

    const notice = await screen.findByTestId('model-pill-keys-locked');
    expect(notice.textContent).toContain('chat.modelKeysUnreadable');
    expect(notice.textContent).toContain('chat.modelKeysUnreadableHint');
    // The local model is still offered: the notice explains, it does not replace.
    expect(screen.getByText('Qwen 9B')).toBeTruthy();
    // FIRST in the list, before any heading or row.
    expect(notice.parentElement?.firstElementChild).toBe(notice);
  });

  it('says nothing when the key store opened', async () => {
    withOneLocalModel();
    render(<ChatModelPill t={t} />);

    fireEvent.click(await screen.findByTitle('chat.modelPillTitle'));
    await waitFor(() => expect(screen.getByText('Qwen 9B')).toBeTruthy());
    expect(screen.queryByTestId('model-pill-keys-locked')).toBeNull();
  });

  // Doc 227: the boot restore imports or lends the keys ~8 s after boot and
  // says so with model:configChanged; the pill drawn at mount must re-read.
  it('re-reads the key status when main announces model:configChanged', async () => {
    let announce: (() => void) | null = null;
    vi.mocked(window.mnemo.model.onConfigChanged).mockImplementation(((cb: () => void) => { announce = cb; return () => {}; }) as never);
    const status = vi.mocked(window.mnemo.model.getCloudKeyStatus);
    status.mockClear();
    render(<ChatModelPill t={t} />);
    await waitFor(() => expect(status).toHaveBeenCalled());
    const before = status.mock.calls.length;
    expect(announce).not.toBeNull();
    announce!();
    await waitFor(() => expect(status.mock.calls.length).toBeGreaterThan(before));
  });
});

