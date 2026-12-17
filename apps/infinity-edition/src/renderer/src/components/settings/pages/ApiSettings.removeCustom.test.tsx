// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ApiSettings.removeCustom.test.tsx — removing a model the person added reads
 * main's verdict and says it (INT-15, 2026-11-14).
 *
 * The page awaited `model.removeCustom`, ignored its answer and reloaded the
 * list: a refusal and a success drew the same screen.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import ApiSettings from './ApiSettings';
import { consumeSettingsDeepLink } from '../../../lib/settingsDeepLink';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const listCustomMock = () => window.mnemo.model.listCustom as ReturnType<typeof vi.fn>;
const removeCustomMock = () => window.mnemo.model.removeCustom as ReturnType<typeof vi.fn>;
const getConfigMock = () => window.mnemo.model.getConfig as ReturnType<typeof vi.fn>;
const getInstalledMock = () => window.mnemo.model.getInstalled as ReturnType<typeof vi.fn>;
const saveConfigMock = () => window.mnemo.model.saveConfig as ReturnType<typeof vi.fn>;
const MINE = { id: 'custom-abc', label: 'My Model', hfRepo: 'owner/repo', sizeBytes: 8.2e9 };
/** Every microtask of a resolved IPC answer has run once a macrotask has. */
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
/** The armed confirmation of a row. */
const confirmChip = (id: string) => screen.getByTestId(`local-delete-confirm-${id}`);

beforeEach(() => {
  vi.clearAllMocks();
  // clearAllMocks keeps the `…Once` answers a test left unconsumed (one that
  // failed early), and the next test would read them as its own: each test
  // starts from the setup's defaults instead.
  getConfigMock().mockReset().mockResolvedValue({});
  getInstalledMock().mockReset().mockResolvedValue([]);
  saveConfigMock().mockReset().mockResolvedValue({ success: true });
  listCustomMock().mockReset().mockResolvedValue([]);
  removeCustomMock().mockReset().mockResolvedValue({ success: true });
  localStorage.clear();
  consumeSettingsDeepLink();
});
afterEach(() => cleanup());

describe('ApiSettings — removing an added model', () => {
  it('asks first, then a refusal is said on the list and the row stays', async () => {
    listCustomMock().mockResolvedValueOnce([MINE]);
    removeCustomMock().mockResolvedValueOnce({ success: false, error: 'ERR_CUSTOM_REMOVE' });
    render(<ApiSettings />);
    fireEvent.click(await screen.findByTestId('local-remove-custom-abc'));
    expect(removeCustomMock()).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('local-delete-confirm-custom-abc'));
    expect(await screen.findByText('api.customRemoveFailed')).toBeInTheDocument();
    expect(removeCustomMock()).toHaveBeenCalledWith('custom-abc');
    expect(screen.getByText('My Model')).toBeInTheDocument();
  });

  it('a confirmed removal drops the row and says so in its place', async () => {
    listCustomMock().mockResolvedValueOnce([MINE]).mockResolvedValueOnce([]);
    removeCustomMock().mockResolvedValueOnce({ success: true });
    render(<ApiSettings />);
    fireEvent.click(await screen.findByTestId('local-remove-custom-abc'));
    fireEvent.click(screen.getByTestId('local-delete-confirm-custom-abc'));
    expect(await screen.findByText('api.customRemoved')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('My Model')).toBeNull());
  });

  it('a .gguf of the person\'s own (main sends its path) is asked as a removal from the list, and said to stay', async () => {
    // Main never deletes a file the person brought: announcing « Delete 8.2 GB? »
    // then « File deleted from disk » would be two claims the disk contradicts.
    listCustomMock().mockResolvedValueOnce([{ ...MINE, localFilePath: 'D:/models/mine.gguf' }]).mockResolvedValueOnce([]);
    getInstalledMock().mockResolvedValueOnce([{ id: 'custom-abc' }]);
    removeCustomMock().mockResolvedValueOnce({ success: true });
    render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
    await settle();
    fireEvent.click(await screen.findByTestId('local-remove-custom-abc'));
    expect(confirmChip('custom-abc').textContent).toBe('api.customRemoveConfirm');
    fireEvent.click(confirmChip('custom-abc'));
    expect(await screen.findByText('api.customRemovedKeepFile')).toBeInTheDocument();
  });

  it('the verdict does not wait for the list to be read again (second pass, F8)', async () => {
    // The re-read used to be awaited, unbounded: a list that never answered held
    // the row on « Deleting… » while main had already removed the model.
    const stalled: { answer?: (v: unknown) => void } = {};
    listCustomMock().mockResolvedValueOnce([MINE]).mockReturnValueOnce(new Promise((resolve) => { stalled.answer = resolve; }));
    removeCustomMock().mockResolvedValueOnce({ success: true });
    render(<ApiSettings />);
    fireEvent.click(await screen.findByTestId('local-remove-custom-abc'));
    fireEvent.click(confirmChip('custom-abc'));
    expect(await screen.findByText('api.customRemoved')).toBeInTheDocument();
    expect(screen.queryByText('My Model')).toBeNull();
    // The bounded re-read ends inside the test.
    await act(async () => { stalled.answer?.([]); });
  });
});

/**
 * Second pass, F1: « Model used by the chat » was computed on the page's pick,
 * a draft until saved, and on the fallback, a setting main never reads. The
 * model main had loaded then went without the warning, and its removal claimed
 * « File deleted from disk » while Windows kept the open .gguf.
 */
describe('ApiSettings — « used by the chat » is the model main runs', () => {
  it('the added model main has loaded keeps the warning after another row is picked, and its file is not claimed deleted', async () => {
    getConfigMock().mockResolvedValueOnce({ mode: 'local', local: { activeModel: 'custom-abc' } });
    listCustomMock().mockResolvedValueOnce([MINE]).mockResolvedValueOnce([]);
    getInstalledMock().mockResolvedValueOnce([{ id: 'custom-abc' }]);
    removeCustomMock().mockResolvedValueOnce({ success: true });
    render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
    await screen.findByTestId('local-remove-custom-abc');
    await settle();
    fireEvent.click(screen.getByText('Qwen3.5 2B (Q4)'));
    fireEvent.click(screen.getByTestId('local-remove-custom-abc'));
    expect(confirmChip('custom-abc').textContent).toContain('api.localModelInUse');
    fireEvent.click(confirmChip('custom-abc'));
    expect(await screen.findByText('api.customRemoved')).toBeInTheDocument();
    expect(screen.queryByText(/api\.customRemovedFileDeleted/)).toBeNull();
  });

  it('a row picked on the page is a draft: its delete does not warn, the delete of main\'s model does', async () => {
    getConfigMock().mockResolvedValueOnce({ mode: 'local', local: { activeModel: 'mistral-7b-q4' } });
    getInstalledMock().mockResolvedValueOnce([{ id: 'mistral-7b-q4' }, { id: 'qwen35-2b-q4' }]);
    render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
    await screen.findByTestId('local-delete-mistral-7b-q4');
    await settle();
    fireEvent.click(screen.getByText('Qwen3.5 2B (Q4)'));
    fireEvent.click(screen.getByTestId('local-delete-qwen35-2b-q4'));
    expect(confirmChip('qwen35-2b-q4').textContent).not.toContain('api.localModelInUse');
    fireEvent.click(screen.getByTestId('local-delete-cancel-qwen35-2b-q4'));
    fireEvent.click(screen.getByTestId('local-delete-mistral-7b-q4'));
    expect(confirmChip('mistral-7b-q4').textContent).toContain('api.localModelInUse');
  });

  it('a model saved while main refused a key warns all the same: main applies the route before it answers', async () => {
    getInstalledMock().mockResolvedValueOnce([{ id: 'qwen35-2b-q4' }]);
    saveConfigMock().mockResolvedValueOnce({ success: false, error: 'KEYSTORE_REFUSED' });
    render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
    await screen.findByTestId('local-delete-qwen35-2b-q4');
    await settle();
    fireEvent.click(screen.getByText('Qwen3.5 2B (Q4)'));
    fireEvent.click(screen.getByText('api.save'));
    expect(await screen.findByText('api.keyStoreRefused')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('local-delete-qwen35-2b-q4'));
    expect(confirmChip('qwen35-2b-q4').textContent).toContain('api.localModelInUse');
  });

  it('the fallback model does not warn: main never reads that setting', async () => {
    localStorage.setItem('mnemo:ai-config', JSON.stringify({ llmModel: 'gemini-2.5-pro', llmFallback: true, llmFallbackModel: 'qwen35-2b-q4' }));
    getConfigMock().mockResolvedValueOnce({ mode: 'cloud', cloud: { provider: 'gemini', model: 'gemini-3.6-flash' }, lastCloudUiIds: { gemini: 'gemini-2.5-pro' } });
    getInstalledMock().mockResolvedValueOnce([{ id: 'qwen35-2b-q4' }]);
    render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
    await waitFor(() => expect(screen.getAllByTestId('local-delete-qwen35-2b-q4')).toHaveLength(2));
    await settle();
    // The second list is the fallback picker's.
    fireEvent.click(screen.getAllByTestId('local-delete-qwen35-2b-q4')[1]!);
    expect(confirmChip('qwen35-2b-q4').textContent).not.toContain('api.localModelInUse');
  });
});
