// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ApiSettings.runningModel.test.tsx — Settings › Intelligence shows, and saves
 * back, the model main runs (INT-01, 2026-11-14).
 *
 * The page read its model from its own localStorage blob, which only the page
 * writes. A model picked in the chat pill, the orb or the onboarding was not
 * on screen, and a Save made for something else (the memory, a rate) sent the
 * page default back and switched the chat onto it. The per-provider model map
 * went out as `{}` too, which emptied the self-hosted model main held.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act, within } from '@testing-library/react';
import ApiSettings from './ApiSettings';
import { consumeSettingsDeepLink } from '../../../lib/settingsDeepLink';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const getConfigMock = () => window.mnemo.model.getConfig as ReturnType<typeof vi.fn>;
const saveConfigMock = () => window.mnemo.model.saveConfig as ReturnType<typeof vi.fn>;
const listCustomMock = () => window.mnemo.model.listCustom as ReturnType<typeof vi.fn>;
const removeCustomMock = () => window.mnemo.model.removeCustom as ReturnType<typeof vi.fn>;
const onConfigChangedMock = () => window.mnemo.model.onConfigChanged as ReturnType<typeof vi.fn>;
/** What the last Save sent. */
const sent = () => saveConfigMock().mock.calls[0]![0] as Record<string, unknown>;
/** Every microtask of a resolved IPC answer has run once a macrotask has. */
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

/** Mounts the page, lets main answer, presses Save, and hands back what was sent. */
async function savedAfter(config: unknown, before?: () => void): Promise<Record<string, unknown>> {
  getConfigMock().mockResolvedValueOnce(config);
  saveConfigMock().mockResolvedValueOnce({ success: true });
  render(<ApiSettings />);
  await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
  await settle();
  before?.();
  fireEvent.click(screen.getByText('api.save'));
  await waitFor(() => expect(saveConfigMock()).toHaveBeenCalled());
  return saveConfigMock().mock.calls[0]![0] as Record<string, unknown>;
}

beforeEach(() => {
  vi.clearAllMocks();
  // clearAllMocks keeps the `…Once` answers a test left unconsumed (one that
  // failed early), and the next test would read them as its own: each test
  // starts from the setup's defaults instead.
  getConfigMock().mockReset().mockResolvedValue({});
  saveConfigMock().mockReset().mockResolvedValue({ success: true });
  listCustomMock().mockReset().mockResolvedValue([]);
  removeCustomMock().mockReset().mockResolvedValue({ success: true });
  localStorage.clear();
  consumeSettingsDeepLink();
});
afterEach(() => cleanup());

describe('the model the page saves back', () => {
  it('is the cloud model picked in the chat, not the page default', async () => {
    const cfg = await savedAfter({
      mode: 'cloud', cloud: { provider: 'anthropic', model: 'claude-opus-5' }, lastCloudUiIds: { anthropic: 'claude' },
    });
    expect(cfg.llmModel).toBe('claude');
  });

  it('is the local model main runs', async () => {
    const cfg = await savedAfter({ mode: 'local', local: { activeModel: 'qwen35-2b-q4' } });
    expect(cfg.llmModel).toBe('qwen35-2b-q4');
  });

  it('is the page blob only when main names nothing', async () => {
    localStorage.setItem('mnemo:ai-config', JSON.stringify({ llmModel: 'gpt4o' }));
    const cfg = await savedAfter({});
    expect(cfg.llmModel).toBe('gpt4o');
  });

  it('keeps the per-provider models main holds: the self-hosted model survives a Save', async () => {
    const cfg = await savedAfter({
      mode: 'cloud',
      cloud: { provider: 'selfhosted', baseUrl: 'http://10.0.0.12:8000/v1', model: 'qwen2.5:14b' },
      cloudModelOverrides: { selfhosted: 'qwen2.5:14b' },
    });
    expect(cfg.llmModel).toBe('selfhosted');
    expect((cfg.cloudModelOverrides as Record<string, string>).selfhosted).toBe('qwen2.5:14b');
  });

  it('a route main runs and no row names is left out of a plain Save', async () => {
    const cfg = await savedAfter({ mode: 'cloud', cloud: { provider: 'someone-else', model: 'x' } });
    expect('llmModel' in cfg).toBe(false);
  });

  it('…but a model picked on the page is sent', async () => {
    const cfg = await savedAfter(
      { mode: 'cloud', cloud: { provider: 'someone-else', model: 'x' } },
      () => fireEvent.click(screen.getByText('Qwen3.5 2B (Q4)')),
    );
    expect(cfg.llmModel).toBe('qwen35-2b-q4');
  });
});

/**
 * Second pass, F2: main keeps `local.activeModel` on an added model removed
 * since. Sent back by a plain Save, the id went down main's cloud branch, where
 * « qwen » in the name picked Alibaba: the chat switched to a provider nobody chose.
 */
describe('a local id no row names is never sent back', () => {
  const ADDED = { id: 'custom-qwen2-5-7b', label: 'Qwen Added', hfRepo: 'owner/repo' };

  it('main runs an added model that is no longer in the list', async () => {
    const cfg = await savedAfter({ mode: 'local', local: { activeModel: 'custom-qwen2-5-7b' } });
    expect('llmModel' in cfg).toBe(false);
  });

  it('this page\'s blob holds one and main names nothing', async () => {
    localStorage.setItem('mnemo:ai-config', JSON.stringify({ llmModel: 'custom-qwen2-5-7b' }));
    const cfg = await savedAfter({});
    expect('llmModel' in cfg).toBe(false);
  });

  it('an added model the list names is still sent', async () => {
    listCustomMock().mockResolvedValueOnce([ADDED]);
    const cfg = await savedAfter({ mode: 'local', local: { activeModel: 'custom-qwen2-5-7b' } });
    expect(cfg.llmModel).toBe('custom-qwen2-5-7b');
  });

  it('the added model main runs is removed, then a Save leaves the route alone', async () => {
    getConfigMock().mockResolvedValueOnce({ mode: 'local', local: { activeModel: 'custom-qwen2-5-7b' } });
    listCustomMock().mockResolvedValueOnce([ADDED]).mockResolvedValueOnce([]);
    removeCustomMock().mockResolvedValueOnce({ success: true });
    saveConfigMock().mockResolvedValueOnce({ success: true });
    render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
    fireEvent.click(await screen.findByTestId('local-remove-custom-qwen2-5-7b'));
    fireEvent.click(screen.getByTestId('local-delete-confirm-custom-qwen2-5-7b'));
    expect(await screen.findByText('api.customRemoved')).toBeInTheDocument();
    await settle();
    fireEvent.click(screen.getByText('api.save'));
    await waitFor(() => expect(saveConfigMock()).toHaveBeenCalled());
    expect('llmModel' in sent()).toBe(false);
  });
});

describe('the Access tab of a Mnemosyne Cloud user', () => {
  // Once the page shows the model main runs, every credits user reaches Access
  // with it: « 100% Local, everything runs on this machine » must not be said.
  it('says the credits need no key, never that everything runs locally', async () => {
    getConfigMock().mockResolvedValueOnce({ mode: 'cloud', cloud: { provider: 'mnemo', model: 'gemini-3.1-flash-lite' } });
    render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalled());
    await settle();
    const keys = document.getElementById('api-panel-keys')!;
    expect(within(keys).getByTestId('api-keys-subtitle')).toHaveTextContent('api.credits.hint');
    expect(within(keys).queryByText('api.col03.local_title')).toBeNull();
  });
});

describe('a model changed while the page is open', () => {
  it('is followed when it changes elsewhere (mnemo:modelChanged)', async () => {
    getConfigMock()
      .mockResolvedValueOnce({ mode: 'local', local: { activeModel: 'qwen35-2b-q4' } })
      .mockResolvedValueOnce({ mode: 'cloud', cloud: { provider: 'gemini', model: 'gemini-3.5-flash' }, lastCloudUiIds: { gemini: 'gemini-2.5-flash' } });
    saveConfigMock().mockResolvedValueOnce({ success: true });
    render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalledTimes(1));
    await settle();
    act(() => { window.dispatchEvent(new CustomEvent('mnemo:modelChanged', { detail: {} })); });
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalledTimes(2));
    await settle();
    fireEvent.click(screen.getByText('api.save'));
    await waitFor(() => expect(saveConfigMock()).toHaveBeenCalled());
    expect((saveConfigMock().mock.calls[0]![0] as Record<string, unknown>).llmModel).toBe('gemini-2.5-flash');
  });

  it('never overwrites a model picked on the page before main answered', async () => {
    let answer: (cfg: unknown) => void = () => {};
    getConfigMock().mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    saveConfigMock().mockResolvedValueOnce({ success: true });
    render(<ApiSettings />);
    fireEvent.click(screen.getByText('Qwen3.5 2B (Q4)'));
    answer({ mode: 'cloud', cloud: { provider: 'anthropic' }, lastCloudUiIds: { anthropic: 'claude' } });
    await settle();
    fireEvent.click(screen.getByText('api.save'));
    await waitFor(() => expect(saveConfigMock()).toHaveBeenCalled());
    expect((saveConfigMock().mock.calls[0]![0] as Record<string, unknown>).llmModel).toBe('qwen35-2b-q4');
  });
});

/**
 * Second pass, F3: the page followed `mnemo:modelChanged` only, an event of its
 * own window. The capture browser's Route menu switches the route from main,
 * which tells every window through `model:configChanged`; the floating orb is
 * a window of its own. The page kept the old model, and the next Save put it back.
 */
describe('a model changed in another window', () => {
  const ANTHROPIC = { mode: 'cloud', cloud: { provider: 'anthropic', model: 'claude-opus-5' }, lastCloudUiIds: { anthropic: 'claude' } };
  const GEMINI = { mode: 'cloud', cloud: { provider: 'gemini', model: 'gemini-3.5-flash' }, lastCloudUiIds: { gemini: 'gemini-2.5-flash' } };
  /** Main's announcement, as the page subscribed to it. */
  const bus: { announce?: () => void } = {};
  const off = vi.fn();
  beforeEach(() => {
    bus.announce = undefined;
    onConfigChangedMock().mockImplementation((cb: () => void) => { bus.announce = cb; return off; });
  });
  afterEach(() => { onConfigChangedMock().mockReset().mockReturnValue(() => {}); });

  it('is followed when main announces it (model.onConfigChanged), and the page lets go at unmount', async () => {
    getConfigMock().mockResolvedValueOnce(ANTHROPIC).mockResolvedValueOnce(GEMINI);
    saveConfigMock().mockResolvedValueOnce({ success: true });
    const { unmount } = render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalledTimes(1));
    await settle();
    act(() => { bus.announce?.(); });
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalledTimes(2));
    await settle();
    fireEvent.click(screen.getByText('api.save'));
    await waitFor(() => expect(saveConfigMock()).toHaveBeenCalled());
    expect(sent().llmModel).toBe('gemini-2.5-flash');
    unmount();
    expect(off).toHaveBeenCalled();
  });

  it('never overwrites a model picked on the page meanwhile', async () => {
    getConfigMock().mockResolvedValueOnce(ANTHROPIC).mockResolvedValueOnce(GEMINI);
    saveConfigMock().mockResolvedValueOnce({ success: true });
    render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalledTimes(1));
    await settle();
    fireEvent.click(screen.getByText('Qwen3.5 2B (Q4)'));
    act(() => { bus.announce?.(); });
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalledTimes(2));
    await settle();
    fireEvent.click(screen.getByText('api.save'));
    await waitFor(() => expect(saveConfigMock()).toHaveBeenCalled());
    expect(sent().llmModel).toBe('qwen35-2b-q4');
  });

  it('is read again when this window gets the focus back (the floating orb is a window of its own)', async () => {
    getConfigMock().mockResolvedValueOnce(GEMINI).mockResolvedValueOnce(ANTHROPIC);
    saveConfigMock().mockResolvedValueOnce({ success: true });
    render(<ApiSettings />);
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalledTimes(1));
    await settle();
    act(() => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(getConfigMock()).toHaveBeenCalledTimes(2));
    await settle();
    fireEvent.click(screen.getByText('api.save'));
    await waitFor(() => expect(saveConfigMock()).toHaveBeenCalled());
    expect(sent().llmModel).toBe('claude');
  });
});
