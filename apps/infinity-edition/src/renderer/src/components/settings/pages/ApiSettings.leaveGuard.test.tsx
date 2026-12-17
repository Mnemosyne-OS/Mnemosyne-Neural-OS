// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ApiSettings.leaveGuard.test.tsx — leaving Settings › Intelligence with unsaved
 * changes asks first (INT-02, 2026-11-14), and « Save » stays in sight while the
 * page scrolls (INT-06).
 *
 * A pasted key or a picked model, then a click in the rail or on the window's ✕:
 * everything was lost without a word, while Mail already asked. The page now
 * declares its state to the Settings container the same way Mail does.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import ApiSettings from './ApiSettings';
import { SettingsLeaveGuardContext, createLeaveGuardRegistry } from '../settingsLeaveGuard';
import { consumeSettingsDeepLink, peekSettingsDeepLink, OPEN_SETTINGS_EVENT } from '../../../lib/settingsDeepLink';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const getConfigMock = () => window.mnemo.model.getConfig as ReturnType<typeof vi.fn>;
const saveConfigMock = () => window.mnemo.model.saveConfig as ReturnType<typeof vi.fn>;

/** Mounts the page inside the Settings container's registry, as SettingsContent does. */
function mountInSettings() {
  const { registry, current } = createLeaveGuardRegistry();
  render(
    <SettingsLeaveGuardContext.Provider value={registry}>
      <ApiSettings />
    </SettingsLeaveGuardContext.Provider>,
  );
  return current;
}

/** The row of an embedding model, by its label. */
const embedRow = (label: string) => screen.getByText(label).closest('[data-selected]') as HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  consumeSettingsDeepLink();
});
afterEach(() => cleanup());

describe('ApiSettings — leaving with unsaved changes (INT-02)', () => {
  it('an untouched page lets the person leave without a question', async () => {
    const current = mountInSettings();
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
    expect(current()).not.toBeNull();
    expect(current()!.dirty).toBe(false);
  });

  it('a change is declared, and « Save » in the question stores the page', async () => {
    saveConfigMock().mockResolvedValueOnce({ success: true });
    const current = mountInSettings();
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
    fireEvent.click(screen.getByText('api.col01.mode_cloud_label'));
    expect(current()!.dirty).toBe(true);

    let left: boolean | undefined;
    await act(async () => { left = await current()!.save(); });
    expect(left).toBe(true);
    expect(saveConfigMock()).toHaveBeenCalledTimes(1);
    expect(current()!.dirty).toBe(false);
  });

  it('a refused save keeps the person on the page, with the refusal said', async () => {
    saveConfigMock().mockResolvedValueOnce({ success: false, error: 'KEYSTORE_REFUSED' });
    const current = mountInSettings();
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
    fireEvent.click(screen.getByText('api.col01.mode_cloud_label'));

    let left: boolean | undefined;
    await act(async () => { left = await current()!.save(); });
    expect(left).toBe(false);
    expect(screen.getByText('api.keyStoreRefused')).toBeInTheDocument();
    expect(current()!.dirty).toBe(true);
  });

  it('a changed embedder asks about the re-index on the page, never switches on the way out', async () => {
    getConfigMock().mockResolvedValueOnce({
      dualEmbedding: { strategy: 'single', primary: { provider: 'local-transformers', model: 'all-minilm-l6-v2', dimensions: 384 } },
    });
    const current = mountInSettings();
    await waitFor(() => expect(embedRow('all-MiniLM-L6-v2').dataset.selected).toBe('true'));
    fireEvent.click(embedRow('paraphrase-multilingual-MiniLM-L12-v2'));

    let left: boolean | undefined;
    await act(async () => { left = await current()!.save(); });
    expect(left).toBe(false);
    expect(saveConfigMock()).not.toHaveBeenCalled();
    expect(await screen.findByText('api.embedWarn.title')).toBeInTheDocument();
  });

  it('« Save and re-index » opens the rebuild once the page is clean, never over a leave question', async () => {
    // The link used to fire in the same tick as the save, while the registered
    // guard still said « unsaved »: Settings then asked to leave a saved page.
    getConfigMock().mockResolvedValueOnce({
      dualEmbedding: { strategy: 'single', primary: { provider: 'local-transformers', model: 'all-minilm-l6-v2', dimensions: 384 } },
    });
    saveConfigMock().mockResolvedValueOnce({ success: true });
    const current = mountInSettings();
    const dirtyWhenLinked: boolean[] = [];
    const onOpen = () => { dirtyWhenLinked.push(current()?.dirty ?? false); };
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpen);
    try {
      await waitFor(() => expect(embedRow('all-MiniLM-L6-v2').dataset.selected).toBe('true'));
      fireEvent.click(embedRow('paraphrase-multilingual-MiniLM-L12-v2'));
      fireEvent.click(screen.getByText('api.save'));
      fireEvent.click(await screen.findByText('api.embedWarn.confirmReindex'));
      await waitFor(() => expect(peekSettingsDeepLink()).toEqual({ page: 'vaults', rebuildAll: true }));
      expect(dirtyWhenLinked).toEqual([false]);
    } finally {
      window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen);
    }
  });
});

describe('ApiSettings — « Save » stays in sight (INT-06)', () => {
  /** The block that sticks to the top: the title, « Save », and what a save answers. */
  const stickyHead = () => screen.getByText('api.save').closest('[style*="sticky"]') as HTMLElement | null;

  it('the header that carries Save and the title sticks to the top of the scrolling page', () => {
    render(<ApiSettings />);
    const header = stickyHead();
    expect(header, 'the header scrolls away with the page').not.toBeNull();
    expect(header!.style.position).toBe('sticky');
    expect(['0', '0px']).toContain(header!.style.top);
    expect(header!.contains(screen.getByRole('heading', { name: 'api.title' }))).toBe(true);
  });

  it('paints the raised ground, never --bg-panel (a 4 % wash inside a Glass window) (second pass, F4)', () => {
    render(<ApiSettings />);
    expect(stickyHead()!.style.background).toBe('var(--widget-raised-bg)');
  });

  it('a refused save is said inside that block, under the button pressed (second pass, F5)', async () => {
    // In the flow below the header, the line sat above the screen once the page
    // was scrolled: « Save » pressed at the foot of the list seemed to do nothing.
    saveConfigMock().mockResolvedValueOnce({ success: false, error: 'KEYSTORE_REFUSED' });
    render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
    fireEvent.click(screen.getByText('api.save'));
    const error = await screen.findByTestId('api-key-save-error');
    expect(error).toHaveTextContent('api.keyStoreRefused');
    expect(stickyHead()!.contains(error)).toBe(true);
  });
});
