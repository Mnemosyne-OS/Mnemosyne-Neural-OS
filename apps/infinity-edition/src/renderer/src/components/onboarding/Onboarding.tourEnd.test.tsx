// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The END of the tour and the END of the first run (doc 192 §18), driven screen
 * by screen with every step replaced by a button that answers what a person
 * would answer. Promoted from the verification probe.
 *
 * Measures what no suite measured: that the tour's end calls profile.save with
 * the tour patch ONLY (never the first run's rebuilt profile), that the first
 * run still writes the whole profile, and what the tour drops on the way
 * (the assistant's name typed on the last screen).
 *
 * 🪤 framer-motion is mocked to plain elements by test/setup.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import { ASSISTANT_NAME_CHANGED_EVENT } from '../../hooks/useAssistantName';

const h = vi.hoisted(() => ({ setLang: vi.fn(), llm: { llmModel: 'gemini-2.5-pro', llmApiKey: 'sk-typed-on-the-tour' } as Record<string, unknown> }));

// Every screen is a button that answers like a person would (hoisted: vi.mock factories run first).
const { step } = vi.hoisted(() => ({
  step: (id: string, answer: Record<string, unknown> | (() => Record<string, unknown>)) => ({
    default: ({ onNext, ...rest }: { onNext: (d: Record<string, unknown>) => void } & Record<string, unknown>) => (
      <button data-testid={`probe-${id}`} data-given={JSON.stringify({ initial: rest.initial, initialName: rest.initialName, initialUserName: rest.initialUserName })} onClick={() => onNext(typeof answer === 'function' ? answer() : answer)}>{id}</button>
    ),
  }),
}));

vi.mock('../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: h.setLang, languages: {} }),
  setLang: h.setLang,
  currentLang: () => 'en',
  LANGUAGES: { en: { label: 'English' }, fr: { label: 'Français' } },
}));

vi.mock('./steps/StepWelcome', () => step('welcome', {}));
vi.mock('./steps/StepIdentity', () => step('identity', { identity: ['creative'], obsidianUser: true }));
vi.mock('./steps/StepGit', () => step('git', {}));
vi.mock('./steps/StepEmbedding', () => step('embedding', { embedding: 'local', embedModel: 'bge-m3' }));
vi.mock('./steps/StepLlm', () => step('llm', () => h.llm));
vi.mock('./steps/StepVoice', () => step('voice', { voiceEnabled: true, voiceEngine: 'local', localTtsVoiceId: 'fr-siwis' }));
vi.mock('./steps/StepDocuments', () => step('documents', {}));
vi.mock('./steps/StepVision', () => step('vision', {}));
vi.mock('./steps/StepGestures', () => step('gestures', {}));
vi.mock('./steps/StepSpines', () => step('spines', { spinePreferences: { primary: ['EPIPHANY'], custom: [] } }));
vi.mock('./steps/StepVaultWorkspace', () => step('vault', { vaultName: 'Perso', vaultRootPath: 'C:/tmp/ws' }));
vi.mock('./steps/StepVaultProtection', () => step('protection', {}));
vi.mock('./steps/StepEnterpriseHandover', () => step('handover', {}));
vi.mock('./steps/StepAvatar', () => step('avatar', { aiName: 'Calliope', userName: 'Tony' }));

import Onboarding from './Onboarding';

const save = vi.fn().mockResolvedValue(true);
const saveConfig = vi.fn().mockResolvedValue({ success: true });

beforeEach(() => {
  save.mockClear();
  saveConfig.mockClear();
  localStorage.clear();
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: {
      dialog: { selectFile: vi.fn(), selectFolder: vi.fn() },
      system: { restoreBackup: vi.fn() },
      profile: {
        get: vi.fn().mockResolvedValue({ userName: 'Tony', ai: { name: 'Irina', persona: 'calm' }, identity: ['developer'], createdAt: '2026-05-15T00:32:56.985Z', vaults: [{ id: 'perso' }] }),
        save,
      },
      model: { getConfig: vi.fn().mockResolvedValue({ mode: 'cloud', cloud: { provider: 'mnemo' } }), saveConfig },
      setup: { onProposal: () => () => {}, proposalShown: vi.fn(), proposalOutcome: vi.fn() },
      whatsNew: { update: vi.fn().mockResolvedValue({ success: true }) },
    },
  });
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
  });
});
afterEach(() => cleanup());

const press = async (id: string) => {
  const btn = await screen.findByTestId(`probe-${id}`);
  await act(async () => { fireEvent.click(btn); });
};

describe('§18 — the tour walked to its end', () => {
  it('🚨 a local model picked on the tour reaches the model config, with no key', async () => {
    h.llm = { llmModel: 'qwen35-2b-q4', llmApiKey: undefined };
    try {
      const onComplete = vi.fn();
      render(<Onboarding tour onComplete={onComplete} />);
      await waitFor(() => expect(window.mnemo.profile.get).toHaveBeenCalled());
      for (const id of ['welcome', 'identity', 'embedding', 'llm', 'voice', 'documents', 'vision', 'gestures', 'spines', 'avatar']) await press(id);
      await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
      expect(saveConfig).toHaveBeenCalledWith({ llmModel: 'qwen35-2b-q4' });
    } finally {
      h.llm = { llmModel: 'gemini-2.5-pro', llmApiKey: 'sk-typed-on-the-tour' };
    }
  });

  it('writes the tour patch only, never the first run\'s rebuilt profile, and seals the typed key', async () => {
    const onComplete = vi.fn();
    render(<Onboarding tour onComplete={onComplete} />);
    // The saved profile has landed (the identity screen is reached from it).
    await waitFor(() => expect(window.mnemo.profile.get).toHaveBeenCalled());
    await press('welcome');
    // The identity screen starts from the SAVED usages (tourStart), not empty.
    await waitFor(() => expect(JSON.parse(screen.getByTestId('probe-identity').getAttribute('data-given')!).initial).toEqual(['developer']));
    for (const id of ['identity', 'embedding', 'llm', 'voice', 'documents', 'vision', 'gestures', 'spines']) await press(id);
    // The last screen starts from the saved names.
    expect(JSON.parse(screen.getByTestId('probe-avatar').getAttribute('data-given')!)).toMatchObject({ initialName: 'Irina', initialUserName: 'Tony' });
    await press('avatar');
    // No screen that creates or replaces was offered.
    expect(screen.queryByTestId('probe-vault')).toBeNull();
    expect(screen.queryByTestId('probe-protection')).toBeNull();
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));

    expect(save).toHaveBeenCalledTimes(1);
    const written = (save.mock.calls[0]?.[0] ?? {}) as Record<string, unknown>;
    // The names, the usages and the sources, nothing of the rebuilt profile.
    expect(written).toEqual({ userName: 'Tony', identity: ['creative'], obsidianUser: true, ai: { name: 'Calliope', persona: 'calm' } });
    expect(written).not.toHaveProperty('vaults');
    expect(written).not.toHaveProperty('createdAt');
    expect(written).not.toHaveProperty('voice');
    // The key typed on the way is sealed as on the first run.
    expect(saveConfig).toHaveBeenCalledWith({ llmModel: 'gemini-2.5-pro', apiKeys: { 'gemini-2.5-pro': 'sk-typed-on-the-tour' } });
  });

  it('🚨 the assistant\'s name typed on the last screen is written under ai, the rest of ai kept, and every reader told', async () => {
    const told = vi.fn();
    window.addEventListener(ASSISTANT_NAME_CHANGED_EVENT, told);
    try {
      render(<Onboarding tour onComplete={vi.fn()} />);
      await waitFor(() => expect(window.mnemo.profile.get).toHaveBeenCalled());
      for (const id of ['welcome', 'identity', 'embedding', 'llm', 'voice', 'documents', 'vision', 'gestures', 'spines', 'avatar']) await press(id);
      await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
      const written = (save.mock.calls[0]?.[0] ?? {}) as Record<string, unknown>;
      // The avatar step answered aiName 'Calliope': written as ai.name, never as a top-level aiName.
      expect(written).not.toHaveProperty('aiName');
      expect(written.ai).toEqual({ name: 'Calliope', persona: 'calm' });
      await waitFor(() => expect(told).toHaveBeenCalled());
    } finally {
      window.removeEventListener(ASSISTANT_NAME_CHANGED_EVENT, told);
    }
  });

  it('an unreadable profile at the end keeps the assistant name as it was, and still saves the usages', async () => {
    render(<Onboarding tour onComplete={vi.fn()} />);
    await waitFor(() => expect(window.mnemo.profile.get).toHaveBeenCalled());
    vi.mocked(window.mnemo.profile.get).mockRejectedValue(new Error('profile.json locked'));
    for (const id of ['welcome', 'identity', 'embedding', 'llm', 'voice', 'documents', 'vision', 'gestures', 'spines', 'avatar']) await press(id);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const written = (save.mock.calls[0]?.[0] ?? {}) as Record<string, unknown>;
    expect(written).not.toHaveProperty('ai');
    expect(written).toMatchObject({ identity: ['creative'] });
  });
});

describe('§18 — the first run, unchanged', () => {
  it('still writes the whole rebuilt profile (vaults, ai, voice, createdAt) and marks nothing of the tour', async () => {
    const onComplete = vi.fn();
    render(<Onboarding onComplete={onComplete} />);
    expect(window.mnemo.profile.get).not.toHaveBeenCalled();
    for (const id of ['welcome', 'identity', 'embedding', 'llm', 'voice', 'documents', 'vision', 'gestures', 'spines', 'vault', 'protection', 'avatar']) await press(id);
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledTimes(1);
    const written = (save.mock.calls[0]?.[0] ?? {}) as Record<string, unknown>;
    expect(written.userName).toBe('Tony');
    expect(written.identity).toEqual(['creative']);
    expect(written.obsidianUser).toBe(true);
    expect(written.vaultName).toBe('Perso');
    expect(written.vaultRootPath).toBe('C:/tmp/ws');
    expect(Array.isArray(written.vaults)).toBe(true);
    expect((written.ai as Record<string, unknown>).name).toBe('Calliope');
    expect((written.voice as Record<string, unknown>).localVoice).toBe('fr-siwis');
    expect((written.spinePreferences as Record<string, unknown>).primary).toEqual(['EPIPHANY']);
    expect(typeof written.createdAt).toBe('string');
    expect(saveConfig).toHaveBeenCalledWith({ llmModel: 'gemini-2.5-pro', apiKeys: { 'gemini-2.5-pro': 'sk-typed-on-the-tour' } });
  });
});
