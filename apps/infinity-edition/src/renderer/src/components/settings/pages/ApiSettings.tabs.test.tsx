// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ApiSettings.tabs.test.tsx — Settings › Intelligence in four tabs.
 *
 * The three columns were one form read side by side: the embedder picked in
 * column 01 decides which key column 03 asks for. Split into tabs, that form
 * can hide a field behind a tab nobody opens. Pinned here:
 *   - the panels of the other tabs stay mounted (a download, a typed key);
 *   - the Access tab carries a dot while a key it asks for is missing;
 *   - a deep link opens the tab it names (« pick an embedder » lands on
 *     Memory, not on the model list).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import ApiSettings from './ApiSettings';
import { openSettingsAt, consumeSettingsDeepLink, peekSettingsDeepLink } from '../../../lib/settingsDeepLink';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const keyStatus = () => window.mnemo.model.getCloudKeyStatus as ReturnType<typeof vi.fn>;
const panel = (id: string) => document.getElementById(`api-panel-${id}`);
const badge = () => screen.queryByTestId('api-tab-keys-badge');

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  consumeSettingsDeepLink();
});
afterEach(() => cleanup());

describe('ApiSettings — five tabs', () => {
  it('opens on Model, and keeps the other panels mounted while hidden', () => {
    render(<ApiSettings />);

    expect(screen.getAllByRole('tab').map(t => t.id)).toEqual(['api-tab-model', 'api-tab-credits', 'api-tab-memory', 'api-tab-keys', 'api-tab-costs']);
    expect(panel('model')).not.toHaveAttribute('hidden');
    expect(panel('memory')).toHaveAttribute('hidden');
    // The embedder card lives in a hidden panel, still in the document.
    expect(screen.getByRole('region', { name: 'api.col01.title', hidden: true })).toBeInTheDocument();
  });
});

describe('ApiSettings — the Access tab says when a key is missing', () => {
  it('no dot while the asked key is stored, a dot once a cloud embedder asks for another, none once it is typed', async () => {
    // The default answering model (Gemini) has its key stored already.
    keyStatus().mockResolvedValue({ providers: ['gemini'], serviceAccountJsonPath: null, secure: true });
    render(<ApiSettings />);
    await waitFor(() => expect(keyStatus()).toHaveBeenCalled());
    await waitFor(() => expect(badge()).toBeNull());

    // A cloud embedder picked in Memory asks Access for a key nobody gave.
    fireEvent.click(screen.getByText('api.col01.mode_cloud_label'));
    fireEvent.click(await screen.findByText('Jina AI (cloud)'));
    expect(badge()).toBeInTheDocument();
    expect(badge()).toHaveAttribute('aria-label', 'api.tab.keysMissing');

    fireEvent.change(screen.getByPlaceholderText('jina_…'), { target: { value: 'jina_abc' } });
    expect(badge()).toBeNull();
  });
});

describe('ApiSettings — a deep link opens its tab', () => {
  it('at mount: the link is served and consumed', () => {
    openSettingsAt({ page: 'api', tab: 'memory' });
    render(<ApiSettings />);

    expect(panel('memory')).not.toHaveAttribute('hidden');
    expect(panel('model')).toHaveAttribute('hidden');
    expect(peekSettingsDeepLink()).toBeNull();
  });

  it('while open: a later link switches the tab, and is not remembered as the person\'s pick', () => {
    render(<ApiSettings />);
    expect(panel('model')).not.toHaveAttribute('hidden');

    act(() => { openSettingsAt({ page: 'api', tab: 'keys' }); });
    expect(panel('keys')).not.toHaveAttribute('hidden');
    expect(localStorage.getItem('mnemo:api_settings_tab')).toBeNull();
  });

  it('a link for another page is left for that page', () => {
    render(<ApiSettings />);
    act(() => { openSettingsAt({ page: 'vaults', rebuildAll: true }); });

    expect(panel('model')).not.toHaveAttribute('hidden');
    expect(peekSettingsDeepLink()).toEqual({ page: 'vaults', rebuildAll: true });
  });

  it('a TAB link for another page is not taken (Gestures may be mounting under it)', () => {
    render(<ApiSettings />);
    act(() => { openSettingsAt({ page: 'gestures', tab: 'camera' }); });

    expect(panel('model')).not.toHaveAttribute('hidden');
    expect(peekSettingsDeepLink()).toEqual({ page: 'gestures', tab: 'camera' });
  });
});

describe('ApiSettings — a Hugging Face « Use this model » link', () => {
  const modelLink = { repo: 'owner/repo', file: 'm.Q4_K_M.gguf', source: 'owner/repo/m.Q4_K_M.gguf' };
  const hfFields = () => screen.queryAllByPlaceholderText(/huggingface\.co/) as HTMLInputElement[];

  it('while open on another tab: lands on Model with ONE add form filled, and adds nothing', async () => {
    render(<ApiSettings />);
    fireEvent.click(screen.getAllByRole('tab')[1]!);
    act(() => { openSettingsAt({ page: 'api', tab: 'model', modelLink }); });

    expect(panel('model')).not.toHaveAttribute('hidden');
    await waitFor(() => expect(hfFields()).toHaveLength(1));
    expect(hfFields()[0]!.value).toBe('owner/repo/m.Q4_K_M.gguf');
    expect(peekSettingsDeepLink()).toBeNull();
    expect(window.mnemo.model.addCustom).not.toHaveBeenCalled();
  });

  it('🚨 the link fills ONE form once: a form mounted later (view switched) opens folded', async () => {
    openSettingsAt({ page: 'api', tab: 'model', modelLink });
    render(<ApiSettings />);
    await waitFor(() => expect(hfFields()).toHaveLength(1));

    // The compact view mounts its own form (the link opened the local menu).
    fireEvent.click(screen.getByLabelText('api.col02.view_compact'));
    expect(hfFields()).toHaveLength(0);
    expect(screen.getByText(/api\.col02\.addModel$/)).toBeInTheDocument();
    // And back to the list: a third instance, still folded.
    fireEvent.click(screen.getByLabelText('api.col02.view_list'));
    expect(hfFields()).toHaveLength(0);
  });

  it('in the compact view: opens the local-models menu, where the form lives', async () => {
    localStorage.setItem('mnemo:ai-llm-compact', 'true');
    openSettingsAt({ page: 'api', tab: 'model', modelLink });
    render(<ApiSettings />);

    await waitFor(() => expect(hfFields()).toHaveLength(1));
    expect(hfFields()[0]!.value).toBe('owner/repo/m.Q4_K_M.gguf');
  });
});

describe('ApiSettings — the Costs panel', () => {
  it('mounts on its first visit and stays mounted after leaving it', () => {
    render(<ApiSettings />);
    const tabs = screen.getAllByRole('tab');
    expect(panel('costs')?.childElementCount ?? 0).toBeGreaterThan(0);
    const emptyBefore = panel('costs')!.querySelector('section')!.childElementCount;

    fireEvent.click(tabs[4]!);
    const afterVisit = panel('costs')!.querySelector('section')!.childElementCount;
    expect(afterVisit).toBeGreaterThan(emptyBefore);

    fireEvent.click(tabs[0]!);
    expect(panel('costs')!.querySelector('section')!.childElementCount).toBe(afterVisit);
  });
});

describe('ApiSettings — the Credits tab', () => {
  it('asks the gate nothing until it is opened, then shows the balance, the prices and the providers', async () => {
    const credits = window.mnemo.credits as unknown as { prices: ReturnType<typeof vi.fn>; status: ReturnType<typeof vi.fn> };
    credits.prices.mockClear();
    credits.status.mockClear();
    render(<ApiSettings />);
    expect(panel('credits')!.childElementCount).toBe(0);
    expect(credits.prices).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('tab')[1]!);
    expect(panel('credits')).not.toHaveAttribute('hidden');
    expect(await screen.findByText('$0.405')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'DeepSeek' })).toBeInTheDocument();
    expect(credits.status).toHaveBeenCalled();
    // The balance card here is the place to buy: the packs show beside a balance that is not spent.
    expect(await screen.findByTestId('credits-card-packs')).toBeInTheDocument();
  });

  it('the buy screen\'s link opens it', () => {
    openSettingsAt({ page: 'api', tab: 'credits' });
    render(<ApiSettings />);
    expect(panel('credits')).not.toHaveAttribute('hidden');
  });
});

describe('ApiSettings — the Access dot waits for the key store', () => {
  it('no dot while the key store has not answered', () => {
    keyStatus().mockImplementation(() => new Promise(() => {}));
    render(<ApiSettings />);
    expect(badge()).toBeNull();
  });

  it('no dot when the key store cannot be read (a store nobody read is not a missing key)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    keyStatus().mockRejectedValue(new Error('keystore locked'));
    render(<ApiSettings />);
    await waitFor(() => expect(warn).toHaveBeenCalledWith('[ApiSettings] key store status unreadable:', expect.any(Error)));
    expect(badge()).toBeNull();
    warn.mockRestore();
  });

  it('a dot once the store has answered without the key the model needs', async () => {
    keyStatus().mockResolvedValue({ providers: [], serviceAccountJsonPath: null, secure: true });
    render(<ApiSettings />);
    await waitFor(() => expect(badge()).toBeInTheDocument());
  });
});

describe('ApiSettings — the graphics card, one click from the local models (2026-11-14)', () => {
  // The switch that puts local models on the card lives in Video › GPU, and no
  // screen led there: someone with a slow local assistant looks here, not in Video.
  it('the link under the local models opens Video › GPU', () => {
    render(<ApiSettings />);
    fireEvent.click(screen.getByTestId('api-gpu-link'));
    expect(peekSettingsDeepLink()).toEqual({ page: 'video', tab: 'nvidia' });
  });

  it('the logo view\'s local-models menu carries it too (second pass)', () => {
    localStorage.setItem('mnemo:ai-llm-compact', 'true');
    render(<ApiSettings />);
    // Folded, the menu shows no local model, and no link.
    expect(screen.queryByTestId('api-gpu-link')).toBeNull();
    fireEvent.click(screen.getByText('api.col02.local'));
    fireEvent.click(screen.getByTestId('api-gpu-link'));
    expect(peekSettingsDeepLink()).toEqual({ page: 'video', tab: 'nvidia' });
  });
});

describe('ApiSettings — a Linux box without a keyring', () => {
  it('says the keys sit under a public key when the seal is plaintext', async () => {
    keyStatus().mockResolvedValue({ providers: [], serviceAccountJsonPath: null, secure: true, seal: 'plaintext' });
    render(<ApiSettings />);
    expect(await screen.findByTestId('api-keys-plaintext')).toHaveTextContent('api.keysPlaintext');
  });

  it('says nothing when the keystore really seals', async () => {
    keyStatus().mockResolvedValue({ providers: [], serviceAccountJsonPath: null, secure: true, seal: 'sealed' });
    render(<ApiSettings />);
    await waitFor(() => expect(keyStatus()).toHaveBeenCalled());
    expect(screen.queryByTestId('api-keys-plaintext')).toBeNull();
  });
});
