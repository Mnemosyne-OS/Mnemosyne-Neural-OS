// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useOpenWithFiles.test.tsx — the board asks for handed-over files only once
 * its boot has settled (the layout loader would replace a window placed
 * before), then opens each one in a file window and listens for the next.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useOpenWithFiles } from './useCanvasOpenEvents';
import { markCanvasBootSettled, resetPlaneLookableForTests } from './canvasPan';
import { OPEN_FILE_NOTE_EVENT } from '../../lib/noteDeepLink';
import { consumeSettingsDeepLink, OPEN_SETTINGS_EVENT } from '../../lib/settingsDeepLink';

const api = () => window.mnemo.openWith as unknown as {
  pending: ReturnType<typeof vi.fn>;
  onFile: ReturnType<typeof vi.fn>;
  onModelLink: ReturnType<typeof vi.fn>;
};
const MODEL_LINK = { repo: 'owner/repo', file: 'm.gguf', source: 'owner/repo/m.gguf' };

let opened: Array<{ path: string; name: string }> = [];
const listen = (e: Event) => { opened.push((e as CustomEvent).detail); };

beforeEach(() => {
  resetPlaneLookableForTests();
  opened = [];
  window.addEventListener(OPEN_FILE_NOTE_EVENT, listen);
  api().pending.mockReset().mockResolvedValue({ success: true, data: { files: [{ path: 'C:\\Desk\\a.md', name: 'a.md' }] } });
  api().onFile.mockReset().mockImplementation(() => () => {});
  api().onModelLink.mockReset().mockImplementation(() => () => {});
  consumeSettingsDeepLink();
});
afterEach(() => {
  window.removeEventListener(OPEN_FILE_NOTE_EVENT, listen);
  resetPlaneLookableForTests();
});

describe('useOpenWithFiles', () => {
  it('asks nothing before the boot settled, then opens the waiting file', async () => {
    renderHook(() => useOpenWithFiles());
    expect(api().pending).not.toHaveBeenCalled();
    expect(api().onFile).not.toHaveBeenCalled();
    markCanvasBootSettled();
    await waitFor(() => expect(opened).toEqual([{ path: 'C:\\Desk\\a.md', name: 'a.md' }]));
    expect(api().pending).toHaveBeenCalledTimes(1);
  });

  it('a board mounted after the boot asks at once', async () => {
    markCanvasBootSettled();
    renderHook(() => useOpenWithFiles());
    await waitFor(() => expect(opened).toHaveLength(1));
  });

  it('a file pushed while the board runs opens too', async () => {
    let push: ((p: { path: string; name: string }) => void) | null = null;
    api().onFile.mockImplementation((cb: (p: { path: string; name: string }) => void) => { push = cb; return () => {}; });
    api().pending.mockResolvedValue({ success: true, data: { files: [] } });
    markCanvasBootSettled();
    renderHook(() => useOpenWithFiles());
    await waitFor(() => expect(push).not.toBeNull());
    push!({ path: '/home/u/b.pdf', name: 'b.pdf' });
    expect(opened).toEqual([{ path: '/home/u/b.pdf', name: 'b.pdf' }]);
  });

  it('unmounting before the boot settled never asks', () => {
    const { unmount } = renderHook(() => useOpenWithFiles());
    unmount();
    markCanvasBootSettled();
    expect(api().pending).not.toHaveBeenCalled();
  });

  it('a Hugging Face link waiting at boot opens Settings on the add-a-model form', async () => {
    const openings = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, openings);
    api().pending.mockResolvedValue({ success: true, data: { files: [], modelLinks: [MODEL_LINK] } });
    markCanvasBootSettled();
    renderHook(() => useOpenWithFiles());
    await waitFor(() => expect(openings).toHaveBeenCalledTimes(1));
    expect(consumeSettingsDeepLink()).toEqual({ page: 'api', tab: 'model', modelLink: MODEL_LINK });
    window.removeEventListener(OPEN_SETTINGS_EVENT, openings);
  });

  it('a Hugging Face link pushed while the board runs does the same', async () => {
    let push: ((l: typeof MODEL_LINK) => void) | null = null;
    api().onModelLink.mockImplementation((cb: (l: typeof MODEL_LINK) => void) => { push = cb; return () => {}; });
    api().pending.mockResolvedValue({ success: true, data: { files: [] } });
    markCanvasBootSettled();
    renderHook(() => useOpenWithFiles());
    await waitFor(() => expect(push).not.toBeNull());
    push!(MODEL_LINK);
    expect(consumeSettingsDeepLink()).toEqual({ page: 'api', tab: 'model', modelLink: MODEL_LINK });
  });
});
