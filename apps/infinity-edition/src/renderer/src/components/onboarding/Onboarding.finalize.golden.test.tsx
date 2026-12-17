// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Golden reference of Onboarding's `finalize` (the first run's last save),
 * recorded on the unsplit code before its split into named steps.
 *
 * The wizard is walked to its end with every screen replaced by a button that
 * answers what the scenario says; the journal keeps, in order, every write the
 * end makes (profile.save with its payload AS TEXT, so the key order counts,
 * model.saveConfig, the agent's outcome, onComplete) and what the screen shows.
 *
 * 🪤 framer-motion is mocked to plain elements by test/setup.ts.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import { checkGolden, playTwice } from '../../testing/goldenKit';

const h = vi.hoisted(() => ({
  setLang: vi.fn(),
  answers: {} as Record<string, Record<string, unknown>>,
}));

const { step } = vi.hoisted(() => ({
  step: (id: string) => ({
    default: ({ onNext }: { onNext: (d: Record<string, unknown>) => void }) => (
      <button data-testid={`probe-${id}`} onClick={() => onNext(h.answers[id] ?? {})}>{id}</button>
    ),
  }),
}));

vi.mock('../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: h.setLang, languages: {} }),
  setLang: h.setLang,
  currentLang: () => 'en',
  LANGUAGES: { en: { label: 'English' }, fr: { label: 'Français' } },
}));

vi.mock('./steps/StepWelcome', () => step('welcome'));
vi.mock('./steps/StepIdentity', () => step('identity'));
vi.mock('./steps/StepGit', () => step('git'));
vi.mock('./steps/StepEmbedding', () => step('embedding'));
vi.mock('./steps/StepLlm', () => step('llm'));
vi.mock('./steps/StepVoice', () => step('voice'));
vi.mock('./steps/StepDocuments', () => step('documents'));
vi.mock('./steps/StepVision', () => step('vision'));
vi.mock('./steps/StepGestures', () => step('gestures'));
vi.mock('./steps/StepSpines', () => step('spines'));
vi.mock('./steps/StepVaultWorkspace', () => step('vault'));
vi.mock('./steps/StepVaultProtection', () => step('protection'));
vi.mock('./steps/StepEnterpriseHandover', () => step('handover'));
vi.mock('./steps/StepAvatar', () => step('avatar'));

import Onboarding from './Onboarding';

const GOLDEN = `${__dirname}/Onboarding.finalize.golden.json`;
const NOW = Date.UTC(2027, 0, 15, 9, 30);

interface Scenario {
  name: string;
  answers: Record<string, Record<string, unknown>>;
  /** Steps answered « later ». */
  defer?: string[];
  saveFails?: boolean;
  routeFails?: boolean;
  /** An agent's plan used before the walk. */
  plan?: Record<string, unknown>;
  reducedMotion?: boolean;
}

const RICH: Record<string, Record<string, unknown>> = {
  identity: { identity: ['developer'], obsidianUser: true, affineUser: true, notionUser: false, logseqUser: true, graphifyUser: true },
  git: { projectPath: 'C:/code/atlas', gitRepo: 'https://github.com/me/atlas.git', gitProvider: 'github' },
  embedding: { embedding: 'local', embedModel: 'bge-m3' },
  llm: { llmModel: 'gemini-2.5-pro', llmApiKey: 'sk-test-key' },
  voice: { voiceEnabled: true, voiceEngine: 'local', localTtsVoiceId: 'fr-siwis', elevenLabsVoiceId: 'el-1', systemVoiceURI: 'sys-1' },
  spines: { spinePreferences: { primary: ['EPIPHANY', 'BUGFIX'], custom: ['RECIPE'] } },
  vault: { vaultName: 'Atelier', vaultRootPath: 'C:/ws' },
  avatar: { aiName: 'Calliope', userName: 'Tony', soulEnabled: true, soulJson: '{"tone":"calm"}', soulFileName: 'soul.json' },
};

const SCENARIOS: Scenario[] = [
  { name: 'everything answered, two steps for later', answers: RICH, defer: ['documents', 'vision'], reducedMotion: true },
  { name: 'nothing answered but the usage', answers: { identity: { identity: ['creative'] } }, reducedMotion: true },
  { name: 'a local model, no key, no project', answers: { identity: { identity: ['creative'] }, llm: { llmModel: 'qwen35-2b-q4' }, voice: { voiceEnabled: false }, vault: { vaultName: 'Perso' } }, reducedMotion: true },
  { name: 'the save fails, then the retry saves', answers: RICH, saveFails: true, reducedMotion: true },
  { name: 'the model route fails, the end still comes', answers: RICH, routeFails: true, reducedMotion: true },
  { name: 'an agent plan used, the awakening plays', answers: { identity: { identity: ['creative'] }, llm: { llmModel: 'gemini-2.5-pro', llmApiKey: 'sk-test-key' } }, plan: { aiName: 'Irina' }, reducedMotion: false },
];

type ProposalCb = (req: { requestId: string; id: string; plan: Record<string, unknown>; measures: unknown[] }) => void;

async function play(s: Scenario): Promise<unknown> {
  cleanup();
  localStorage.clear();
  h.answers = s.answers;
  const journal: unknown[] = [];
  let deliver: ProposalCb | null = null;
  let saveCalls = 0;
  const save = vi.fn(async (payload: unknown) => {
    saveCalls++;
    journal.push(['profile.save', JSON.stringify(payload)]);
    if (s.saveFails && saveCalls === 1) throw new Error('disk full');
    return true;
  });
  const saveConfig = vi.fn(async (cfg: unknown) => {
    journal.push(['model.saveConfig', JSON.stringify(cfg)]);
    if (s.routeFails) throw new Error('config locked');
    return { success: true };
  });
  const errors = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    // React's own dev warnings are said once per run: only the step's own lines are journaled.
    if (String(args[0]).startsWith('[Onboarding]')) journal.push(['console.error', String(args[0])]);
  });
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: {
      dialog: { selectFile: vi.fn(), selectFolder: vi.fn() },
      system: { restoreBackup: vi.fn() },
      profile: { get: vi.fn().mockResolvedValue({}), save },
      model: { getConfig: vi.fn().mockResolvedValue({}), saveConfig },
      setup: {
        onProposal: (cb: ProposalCb) => { deliver = cb; return () => { deliver = null; }; },
        proposalShown: vi.fn(),
        proposalOutcome: (o: unknown) => journal.push(['setup.proposalOutcome', o]),
      },
      whatsNew: { update: vi.fn().mockResolvedValue({ success: true }) },
    },
  });
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: s.reducedMotion === true, addEventListener: () => {}, removeEventListener: () => {} }),
  });
  const onComplete = vi.fn(() => { journal.push(['onComplete']); });
  render(<Onboarding onComplete={onComplete} />);
  if (s.plan) {
    act(() => { deliver?.({ requestId: 'r1', id: 'p1', plan: s.plan!, measures: [] }); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'onboarding.agentPlan.use' })); });
  }
  const walked: string[] = [];
  for (let i = 0; i < 30 && save.mock.calls.length === 0; i++) {
    const btn = document.querySelector('[data-testid^="probe-"]') as HTMLButtonElement | null;
    if (!btn) break;
    const id = btn.getAttribute('data-testid')!.slice('probe-'.length);
    if (s.defer?.includes(id)) {
      walked.push(`${id}:later`);
      await act(async () => { fireEvent.click(screen.getByText('onboarding.later')); });
    } else {
      walked.push(id);
      await act(async () => { fireEvent.click(btn); });
    }
  }
  if (s.saveFails) {
    await screen.findByTestId('onboarding-save-failed');
    journal.push(['screen', 'save-failed alert']);
    await act(async () => { fireEvent.click(screen.getByTestId('onboarding-save-retry')); });
  }
  if (s.reducedMotion) await waitFor(() => expect(onComplete).toHaveBeenCalled());
  else await screen.findByTestId('onboarding-awakening');
  const shown = {
    saveFailed: !!screen.queryByTestId('onboarding-save-failed'),
    awakening: !!screen.queryByTestId('onboarding-awakening'),
  };
  errors.mockRestore();
  return { walked, journal, shown, setLang: h.setLang.mock.calls.length > 0 };
}

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe('Onboarding.finalize golden', () => {
  it('replays every scenario identically', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
