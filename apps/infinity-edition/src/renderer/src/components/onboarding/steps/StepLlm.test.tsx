// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepLlm.test.tsx — the fourth route, and the payload nothing else can check.
 *
 * `window.mnemo.model.saveConfig(cfg: unknown)` is untyped by contract, so a
 * renamed field in the object this step sends compiles, lints, ships, and does
 * nothing: the address never reaches `cloud.baseUrl` and the model name never
 * reaches the override map. The assertion here is what arrives at the bridge,
 * not what the component draws.
 *
 * The second thing pinned is the mode this step OPENS on. `isCloudModel`
 * answers true for 'selfhosted' on purpose, so a returning user whose config
 * names their own server would land on the BYOK tab, with a provider picked by
 * `getProviderFromModel` that nobody chose.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import StepLlm from './StepLlm';
import { resetModelQueue } from '../modelDownloadQueue';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const saveConfig = vi.fn().mockResolvedValue(undefined);
const listCloudModels = vi.fn().mockResolvedValue({ success: true, models: [] });
const infer = vi.fn().mockResolvedValue({ success: true });

beforeEach(() => {
  // The download queue is a module store: each test starts with none in line.
  resetModelQueue();
  saveConfig.mockClear();
  listCloudModels.mockClear();
  infer.mockClear();
  (globalThis as Record<string, unknown>).window = globalThis.window;
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: {
      model: {
        saveConfig, listCloudModels, infer,
        download: vi.fn().mockResolvedValue(undefined),
        cancelDownload: vi.fn(),
      },
      dialog: { selectFile: vi.fn() },
    },
  });
});

afterEach(() => cleanup());

function mount(profile: Record<string, unknown> = {}) {
  const onNext = vi.fn();
  const r = render(<StepLlm aiName="Mnemosyne" profile={profile} onNext={onNext} />);
  return { onNext, ...r };
}

/** The two fields of the self-hosted card, by the ids the card gives them. */
const urlInput = (c: HTMLElement) => c.querySelector<HTMLInputElement>('#selfhosted-base-url');
const modelInput = (c: HTMLElement) => c.querySelector<HTMLInputElement>('#selfhosted-model');

/**
 * 🪤 Everything here is driven through data-testid rather than through
 * getByRole('button'), because `test/setup.ts` mocks EVERY framer-motion
 * component to a plain <div>. A `motion.button` therefore renders with no
 * button role and no working `disabled` property under test, so a query by
 * role finds nothing and an assertion on `.disabled` would be meaningless.
 * What blocks Continue is asserted on the label the person reads and on the
 * bridge staying untouched, which is true in both environments.
 */
const continueTile = () => screen.getByTestId('llm-continue');

function chooseSelfHosted() {
  fireEvent.click(screen.getByTestId('llm-mode-selfhosted'));
}

describe('StepLlm — which mode it opens on', () => {
  it('defaults a fresh onboarding to the sponsored rail, with no self-hosted form', () => {
    const { container } = mount();
    expect(urlInput(container)).toBeNull();
  });

  it('reopens on the self-hosted form when the profile names that route', () => {
    // The trap: isCloudModel('selfhosted') is true, so an ordering mistake here
    // lands a returning user on BYOK with a provider nobody picked.
    const { container } = mount({ llmModel: 'selfhosted' });
    expect(urlInput(container)).not.toBeNull();
    expect(modelInput(container)).not.toBeNull();
  });

  it('still reopens on BYOK for an actual cloud model', () => {
    const { container } = mount({ llmModel: 'gpt4o' });
    expect(urlInput(container)).toBeNull();
  });

  it('still reopens on local for a GGUF', () => {
    const { container } = mount({ llmModel: 'llama3-8b-q4' });
    expect(urlInput(container)).toBeNull();
  });

  it('offers the route from the mode row, so onboarding is a way in', () => {
    const { container } = mount();
    chooseSelfHosted();
    expect(urlInput(container)).not.toBeNull();
  });

  it('opens on their own server when they came through the enterprise door', () => {
    // The other end of StepWelcome's declaration. An organisation that said so
    // on screen one must not be shown somebody else's cloud first.
    const { container } = mount({ enterprise: true });
    expect(urlInput(container)).not.toBeNull();
  });

  it('says on screen why this step opened there', () => {
    // A default that moves with nothing explaining it reads as the app choosing
    // for them — and the door, four steps back, reads as a button that did
    // nothing.
    mount({ enterprise: true });
    expect(screen.getByTestId('llm-enterprise-note')).toBeTruthy();
  });

  it('leaves the note off for everyone else', () => {
    mount();
    expect(screen.queryByTestId('llm-enterprise-note')).toBeNull();
  });

  it('never overrides a route already chosen', () => {
    // Coming BACK to this step after picking a cloud model: the declaration is
    // a default, not a lock, or the back button would silently undo the choice.
    const { container } = mount({ enterprise: true, llmModel: 'gpt4o' });
    expect(urlInput(container)).toBeNull();
  });

  it('keeps the other three rails reachable', () => {
    const { container } = mount({ enterprise: true });
    fireEvent.click(screen.getByTestId('llm-mode-local'));
    expect(urlInput(container)).toBeNull();
  });
});

describe('StepLlm — what blocks Continue on their own server', () => {
  it('names the address and the model, never a missing API key', () => {
    // "API key required" under this form sends someone hunting for a key most
    // self-hosted servers do not have.
    mount();
    chooseSelfHosted();
    expect(document.body.textContent).toContain('llm.selfHostedNeeded');
    expect(document.body.textContent).not.toContain('llm.keyRequired');
  });

  it('stays blocked with an address but no model name', () => {
    const { container } = mount();
    chooseSelfHosted();
    fireEvent.change(urlInput(container)!, { target: { value: 'http://10.0.0.12:8000/v1' } });
    expect(continueTile().textContent).toContain('llm.selfHostedNeeded');
    fireEvent.click(continueTile());
    expect(saveConfig).not.toHaveBeenCalled();
  });

  it('stays blocked with a model name but no address', () => {
    const { container } = mount();
    chooseSelfHosted();
    fireEvent.change(modelInput(container)!, { target: { value: 'Qwen2.5-72B' } });
    expect(continueTile().textContent).toContain('llm.selfHostedNeeded');
    fireEvent.click(continueTile());
    expect(saveConfig).not.toHaveBeenCalled();
  });

  it('opens once both are given, with no key', () => {
    // A key is NOT required: gating on one would make a working private-network
    // deployment look unsupported.
    const { container } = mount();
    chooseSelfHosted();
    fireEvent.change(urlInput(container)!, { target: { value: 'http://10.0.0.12:8000/v1' } });
    fireEvent.change(modelInput(container)!, { target: { value: 'Qwen2.5-72B' } });
    expect(continueTile().textContent).toContain('llm.continue');
  });

  it('refuses whitespace as an address', () => {
    const { container } = mount();
    chooseSelfHosted();
    fireEvent.change(urlInput(container)!, { target: { value: '   ' } });
    fireEvent.change(modelInput(container)!, { target: { value: 'Qwen2.5-72B' } });
    expect(continueTile().textContent).toContain('llm.selfHostedNeeded');
    fireEvent.click(continueTile());
    expect(saveConfig).not.toHaveBeenCalled();
  });
});

/** Fills the self-hosted card, presses Continue, and returns what reached the bridge. */
async function fillAndContinue(key?: string) {
  const { container, onNext } = mount();
  chooseSelfHosted();
  fireEvent.change(urlInput(container)!, { target: { value: '  http://10.0.0.12:8000/v1  ' } });
  fireEvent.change(modelInput(container)!, { target: { value: '  Qwen/Qwen2.5-72B-Instruct  ' } });
  if (key !== undefined) {
    const pw = container.querySelector<HTMLInputElement>('input[type="password"]');
    if (pw) fireEvent.change(pw, { target: { value: key } });
  }
  fireEvent.click(continueTile());
  await waitFor(() => expect(saveConfig).toHaveBeenCalled());
  return { onNext, cfg: saveConfig.mock.calls[0]![0] as Record<string, unknown> };
}

describe('StepLlm — what actually reaches the bridge', () => {
  it('sends the address under the one field name the main process reads', async () => {
    const { cfg } = await fillAndContinue();
    expect(cfg.selfHostedBaseUrl).toBe('http://10.0.0.12:8000/v1');
  });

  it('sends the model name verbatim, in the override map', async () => {
    // Their server named it; we never translate it. This is the trap that once
    // killed six BYOK providers.
    const { cfg } = await fillAndContinue();
    expect(cfg.cloudModelOverrides).toEqual({ selfhosted: 'Qwen/Qwen2.5-72B-Instruct' });
  });

  it('selects the route itself', async () => {
    const { cfg } = await fillAndContinue();
    expect(cfg.llmModel).toBe('selfhosted');
  });

  it('sends NO apiKeys field at all when no key was given', async () => {
    // An empty string would be persisted as a key, and the route would then send
    // an empty Bearer header, which the servers that check auth answer with 401.
    const { cfg } = await fillAndContinue();
    expect('apiKeys' in cfg).toBe(false);
  });

  it('sends the key when there is one', async () => {
    const { cfg } = await fillAndContinue('sk-private-123456');
    expect(cfg.apiKeys).toEqual({ selfhosted: 'sk-private-123456' });
  });

  it('never pings the model to let someone finish setup', async () => {
    // Their gateway may serve only the chat path. A probe we invented failing is
    // not a reason to block the last step of an install.
    await fillAndContinue();
    expect(infer).not.toHaveBeenCalled();
  });

  it('hands the wizard the route and no key to re-save', async () => {
    const { onNext } = await fillAndContinue('sk-private-123456');
    await waitFor(() => expect(onNext).toHaveBeenCalled());
    expect(onNext.mock.calls[0]![0]).toEqual({ llmModel: 'selfhosted' });
  });
});

/**
 * [B4] The bridge now answers whether the key it was handed reached the
 * encrypted store. This step SAVES A KEY, so it reads that answer: a refusal is
 * shown, in the refusal's own words, and the step does NOT advance on that press
 * — a message under a screen that has already moved on is a message nobody
 * reads. The next press continues: someone on a machine with no keystore must
 * still be able to finish setup, they just must not believe the key was kept.
 */
describe('StepLlm — a key that did not reach the encrypted store', () => {
  it('shows the refusal, in its own words, and holds the step once', async () => {
    saveConfig.mockResolvedValueOnce({ success: false, error: 'KEYSTORE_UNAVAILABLE' });
    const { onNext } = await fillAndContinue('sk-private-123456');
    const warning = await screen.findByTestId('llm-keystore-warning');
    expect(warning.textContent).toContain('api.keyStoreUnavailable');
    expect(onNext).not.toHaveBeenCalled();
  });

  it('names a different refusal differently', async () => {
    saveConfig.mockResolvedValueOnce({ success: false, error: 'DISK_WRITE_FAILED' });
    await fillAndContinue('sk-private-123456');
    const warning = await screen.findByTestId('llm-keystore-warning');
    expect(warning.textContent).toContain('api.keyStoreDiskFailed');
  });

  it('continues on the next press, warning still on screen', async () => {
    saveConfig.mockResolvedValue({ success: false, error: 'KEYSTORE_REFUSED' });
    const { onNext } = await fillAndContinue('sk-private-123456');
    await screen.findByTestId('llm-keystore-warning');
    expect(onNext).not.toHaveBeenCalled();
    fireEvent.click(continueTile());
    await waitFor(() => expect(onNext).toHaveBeenCalled());
    saveConfig.mockResolvedValue(undefined);
  });

  it('shows nothing when the key was kept', async () => {
    saveConfig.mockResolvedValueOnce({ success: true });
    const { onNext } = await fillAndContinue('sk-private-123456');
    await waitFor(() => expect(onNext).toHaveBeenCalled());
    expect(screen.queryByTestId('llm-keystore-warning')).toBeNull();
  });

  it('shows nothing when no key was given — there was nothing to keep', async () => {
    // The verdict is about a key; a save without one answers success and a
    // refusal here would be a message about a thing that was never sent.
    saveConfig.mockResolvedValueOnce({ success: true });
    const { onNext } = await fillAndContinue();
    await waitFor(() => expect(onNext).toHaveBeenCalled());
    expect(screen.queryByTestId('llm-keystore-warning')).toBeNull();
  });
});

describe('skipping the Intelligence step (Grok Bot, onboarding video)', () => {
  it('moves on with no model chosen, nothing saved', async () => {
    const { onNext } = mount();
    fireEvent.click(screen.getByTestId('llm-skip'));
    expect(onNext).toHaveBeenCalledWith({});
    expect(saveConfig).not.toHaveBeenCalled();
  });
});
