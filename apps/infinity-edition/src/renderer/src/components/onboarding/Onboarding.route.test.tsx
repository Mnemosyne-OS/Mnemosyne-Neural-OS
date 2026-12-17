// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Onboarding.route.test.tsx — the route picked on « L'intelligence » is the one main runs (doc 192 §6.3, cold pass 946308da).
 *
 * The END of the first run, driven screen by screen with every step mocked to a
 * button, as Onboarding.tourEnd.test does; here the llm step answers what the
 * three REAL first runs of 30/10 answered (C:/mnemo-sbx*: a local model, no key),
 * and the probe asks what the model bridge was told. Three sandboxes agree:
 * profile.json says ai.llm = qwen35-2b-q4, model-config.json stayed at its
 * defaults (hybrid, gemini, no active model).
 *
 * Both tests failed before the fix: profile.ai.llm was written, the model config never.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import { resetModelQueue } from './modelDownloadQueue';

const answers = vi.hoisted(() => ({ llm: {} as Record<string, unknown>, voice: {} as Record<string, unknown> }));

const { step } = vi.hoisted(() => ({
  step: (id: string, answer: Record<string, unknown> | (() => Record<string, unknown>)) => ({
    default: ({ onNext }: { onNext: (d: Record<string, unknown>) => void }) => (
      <button data-testid={`probe-${id}`} onClick={() => onNext(typeof answer === 'function' ? answer() : answer)}>{id}</button>
    ),
  }),
}));

vi.mock('../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
  setLang: vi.fn(),
  currentLang: () => 'en',
  LANGUAGES: { en: { label: 'English' } },
}));

vi.mock('./steps/StepWelcome', () => step('welcome', {}));
vi.mock('./steps/StepIdentity', () => step('identity', { identity: ['creative', 'student'] }));
vi.mock('./steps/StepGit', () => step('git', {}));
vi.mock('./steps/StepEmbedding', () => step('embedding', { embedding: 'local', embedModel: 'multilingual-e5-base' }));
vi.mock('./steps/StepLlm', () => step('llm', () => answers.llm));
vi.mock('./steps/StepVoice', () => step('voice', () => answers.voice));
vi.mock('./steps/StepDocuments', () => step('documents', {}));
vi.mock('./steps/StepVision', () => step('vision', {}));
vi.mock('./steps/StepGestures', () => step('gestures', {}));
vi.mock('./steps/StepSpines', () => step('spines', {}));
vi.mock('./steps/StepVaultWorkspace', () => step('vault', { vaultName: 'Mnemosyne', vaultRootPath: 'C:/mnemo-sbx/home/Mnemosyne' }));
vi.mock('./steps/StepVaultProtection', () => step('protection', {}));
vi.mock('./steps/StepEnterpriseHandover', () => step('handover', {}));
vi.mock('./steps/StepAvatar', () => step('avatar', { aiName: 'Mnemosyne', userName: 'Tony' }));

import Onboarding from './Onboarding';

const save = vi.fn();
const saveConfig = vi.fn();

beforeEach(() => {
  resetModelQueue();
  save.mockReset().mockResolvedValue(true);
  saveConfig.mockReset().mockResolvedValue({ success: true });
  answers.llm = { llmModel: 'qwen35-2b-q4', llmApiKey: undefined };
  answers.voice = { voiceEnabled: true, voiceEngine: 'local', localTtsVoiceId: 'fr' };
  localStorage.clear();
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: {
      dialog: { selectFile: vi.fn(), selectFolder: vi.fn() },
      profile: { get: vi.fn().mockResolvedValue(null), save },
      model: { getConfig: vi.fn().mockResolvedValue({ mode: 'hybrid', cloud: { provider: 'gemini' } }), saveConfig, download: vi.fn(), cancelDownload: vi.fn(), onDownloadProgress: vi.fn(() => () => {}) },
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
const ALL = ['welcome', 'identity', 'embedding', 'llm', 'voice', 'documents', 'vision', 'gestures', 'spines', 'vault', 'protection', 'avatar'];

describe('the route picked on « L\'intelligence » reaches the model bridge', () => {
  it('a local model picked (what the three sandboxes of 30/10 did) is told to the bridge as the active model', async () => {
    const onComplete = vi.fn();
    render(<Onboarding onComplete={onComplete} />);
    for (const id of ALL) await press(id);
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    const written = (save.mock.calls[0]?.[0] ?? {}) as { ai?: { llm?: string } };
    expect(written.ai?.llm).toBe('qwen35-2b-q4');
    // The rule: what the profile says the assistant thinks with is what main runs.
    expect(saveConfig).toHaveBeenCalledWith(expect.objectContaining({ llmModel: 'qwen35-2b-q4' }));
  });

  it('Mnemosyne credits picked are told to the bridge as the route', async () => {
    answers.llm = { llmModel: 'mnemo-cloud', llmApiKey: undefined };
    const onComplete = vi.fn();
    render(<Onboarding onComplete={onComplete} />);
    for (const id of ALL) await press(id);
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(saveConfig).toHaveBeenCalledWith(expect.objectContaining({ llmModel: 'mnemo-cloud' }));
  });
});

describe('the final save', () => {
  it('🚨 a profile save that fails is said on screen, and « Try again » saves and finishes', async () => {
    save.mockRejectedValueOnce(new Error('EACCES: profile.json'));
    const onComplete = vi.fn();
    render(<Onboarding onComplete={onComplete} />);
    for (const id of ALL) await press(id);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('onboarding.saveFailed.message');
    expect(onComplete).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByTestId('onboarding-save-retry')); });
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
