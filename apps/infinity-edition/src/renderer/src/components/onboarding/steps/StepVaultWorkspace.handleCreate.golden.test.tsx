// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Golden reference of StepVaultWorkspace's `handleCreate` and of the
 * `matchesManifest` it binds the notes folders with, recorded on the unsplit
 * code before their split into named steps.
 *
 * The step is rendered with the notes folders declared on « Ton usage », each
 * folder sent to one vault option of the select, then « continue » is pressed.
 * The journal keeps, in order, every vault call the creation makes, every
 * repo-triage question, onCreating / onNext, and the error the step shows.
 * Vault names compete on purpose (« Developer Research » before « Recherche »,
 * « Creación » that no rule reads), so a reorder of the rules fails.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, act } from '@testing-library/react';
import { checkGolden, playTwice } from '../../../testing/goldenKit';
import { addNoteFolder } from '../declaredNoteFolders';

const h = vi.hoisted(() => ({
  journal: [] as unknown[],
  triage: {} as Record<string, 'cancel' | 'split' | 'ordinary'>,
}));

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({
    t: (k: string, p?: Record<string, unknown>) => (p ? `${k} ${JSON.stringify(p)}` : k),
    tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {},
  }),
}));

vi.mock('../../vault/repoTriage/useRepoTriage', () => ({
  useRepoTriage: () => ({
    ask: async (folder: string, options: unknown) => {
      h.journal.push(['triage.ask', folder, options]);
      const kind = h.triage[folder] ?? 'ordinary';
      return kind === 'split' ? { kind, applied: {} } : { kind };
    },
    modal: null,
  }),
}));

import StepVaultWorkspace from './StepVaultWorkspace';

const GOLDEN = `${__dirname}/StepVaultWorkspace.handleCreate.golden.json`;

interface Manifest { id: string; displayName: string; absolutePath: string; type?: string }
const v = (id: string, displayName: string, type = 'CUSTOM'): Manifest => ({ id, displayName, absolutePath: `C:/ws/${displayName}`, type });

const ALL_USAGES = ['developer', 'researcher', 'creative', 'personal', 'business', 'student', 'educator', 'maker', 'writer'];
const TEMPLATE_VAULTS: Manifest[] = [
  v('v-dev', 'Développement', 'DEV'),
  v('v-devres', 'Developer Research'),
  v('v-rech', 'Recherche'),
  v('v-crea', 'Creación'),
  v('v-jour', 'Journal intime'),
  v('v-neg', 'Negocios'),
  v('v-etud', 'Études'),
  v('v-ens', 'Enseignement'),
  v('v-mak', 'Prototypes'),
];

interface Scenario {
  name: string;
  identity: string[];
  customVaults?: { displayName: string; color: string; icon: string }[];
  folders: string[];
  repos: string[];
  /** Declared notes folders, each sent to the option of the same index (null = left as it is). */
  notes: { path: string; source: 'logseq' | 'notion'; option: number | null }[];
  initialize: { success: boolean; error?: string; vaults?: Manifest[] } | 'throws';
  triage?: Record<string, 'cancel' | 'split' | 'ordinary'>;
  /** Names whose vault:create fails. */
  createFails?: string[];
  /** Watched paths whose setDocWatch fails. */
  watchFails?: string[];
}

const notesForEveryOption = (n: number) => Array.from({ length: n }, (_, i) => ({ path: `C:/notes/n${i}`, source: 'logseq' as const, option: i }));

const SCENARIOS: Scenario[] = [
  {
    name: 'every usage, every option, projects triaged, one watch refused',
    identity: ALL_USAGES,
    customVaults: [{ displayName: 'Side Projects', color: '#ff0000', icon: 'S' }, { displayName: 'Été Notes', color: '#00ff00', icon: 'E' }],
    folders: ['C:\\code\\atlas', 'C:\\code\\skip', 'C:\\code\\splitme', 'C:\\code\\broken', ''],
    repos: ['https://github.com/me/atlas.git', 'git@github.com:me/ghost.git', 'https://github.com/me/splitme', '  '],
    notes: notesForEveryOption(12),
    initialize: { success: true, vaults: TEMPLATE_VAULTS },
    triage: { 'C:/code/skip': 'cancel', 'C:/code/splitme': 'split' },
    watchFails: ['C:/code/broken'],
  },
  {
    name: 'every usage, everything bound, the end reached',
    identity: ALL_USAGES,
    customVaults: [{ displayName: 'Side Projects', color: '#ff0000', icon: 'S' }],
    folders: ['C:\\code\\atlas'],
    repos: ['https://github.com/me/atlas.git', 'https://github.com/me/lonely.git'],
    notes: notesForEveryOption(11),
    initialize: { success: true, vaults: TEMPLATE_VAULTS },
  },
  {
    name: 'no DEV vault: projects and notes on the main vault',
    identity: ['writer'],
    folders: ['C:\\docs', 'C:\\more'],
    repos: ['https://github.com/me/docs.git'],
    notes: [{ path: 'C:/notes/a', source: 'logseq', option: 0 }, { path: 'C:/notes/b', source: 'logseq', option: 1 }],
    initialize: { success: true, vaults: [] },
  },
  {
    name: 'a Notion folder whose vault is refused, a custom vault refused, a repo vault refused',
    identity: ['developer'],
    customVaults: [{ displayName: 'Broken Custom', color: '#000000', icon: 'B' }],
    folders: [],
    repos: ['https://github.com/me/ghost.git'],
    notes: [{ path: 'C:/notes/notion', source: 'notion', option: null }, { path: 'C:/notes/custom', source: 'logseq', option: 2 }],
    initialize: { success: true, vaults: [v('v-dev', 'Development', 'DEV')] },
    createFails: ['Notion', 'Broken Custom', 'ghost'],
  },
  {
    name: 'no DEV vault and the main vault refused',
    identity: ['writer'],
    folders: ['C:\\docs'],
    repos: [],
    notes: [{ path: 'C:/notes/a', source: 'logseq', option: 0 }],
    initialize: { success: true, vaults: [] },
    createFails: ['Mnemosyne'],
  },
  {
    name: 'initialize refused',
    identity: ['developer'],
    folders: ['C:\\code\\atlas'],
    repos: [],
    notes: [],
    initialize: { success: false, error: 'disk full' },
  },
  {
    name: 'initialize refused without a reason',
    identity: [],
    folders: [],
    repos: [],
    notes: [],
    initialize: { success: false },
  },
  {
    name: 'initialize throws',
    identity: ['developer'],
    folders: [],
    repos: [],
    notes: [],
    initialize: 'throws',
  },
];

function installBridge(s: Scenario): void {
  const j = h.journal;
  const mnemo = window.mnemo as unknown as Record<string, Record<string, unknown>>;
  Object.assign(mnemo.vault!, {
    suggestedWorkspace: vi.fn(async () => 'C:\\ws'),
    probeWorkspace: vi.fn(async () => ({ success: true, data: { exists: false } })),
    selectRootFolder: vi.fn(async () => null),
    initialize: vi.fn(async (o: unknown) => {
      j.push(['vault.initialize', o]);
      if (s.initialize === 'throws') throw new Error('bridge gone');
      return s.initialize;
    }),
    create: vi.fn(async (o: { displayName: string; parentDir: string; type?: string; parentId?: string | null }) => {
      j.push(['vault.create', o]);
      if (s.createFails?.includes(o.displayName)) return { success: false, error: `refused ${o.displayName}` };
      return { success: true, manifest: { id: `id-${o.displayName}`, displayName: o.displayName, absolutePath: `${o.parentDir}/${o.displayName}`, type: o.type } };
    }),
    setDocWatch: vi.fn(async (vaultPath: string, w: { path: string }) => {
      j.push(['vault.setDocWatch', vaultPath, w]);
      return s.watchFails?.includes(w.path) ? { success: false, error: `cannot watch ${w.path}` } : { success: true };
    }),
    rescan: vi.fn(async (id: string) => {
      j.push(['vault.rescan', id]);
      return { success: true, purgedSources: 0, purgedChronicles: 0 };
    }),
  });
  Object.assign(mnemo.dialog!, {
    scanFolderExtensions: vi.fn(async () => ({ success: true, data: { md: 3, txt: 1 } })),
  });
  Object.assign(mnemo.obsidian ?? (mnemo.obsidian = {}), {
    vaults: vi.fn(async () => ({ success: true, data: { vaults: [] } })),
  });
}

async function play(s: Scenario): Promise<unknown> {
  cleanup();
  localStorage.clear();
  h.journal = [];
  h.triage = s.triage ?? {};
  installBridge(s);
  for (const n of s.notes) addNoteFolder(n.path, n.source);
  const onNext = vi.fn((d: unknown) => { h.journal.push(['onNext', d]); });
  const onCreating = vi.fn((c: boolean) => { h.journal.push(['onCreating', c]); });
  const logs = vi.spyOn(console, 'info').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const warns = vi.spyOn(console, 'warn').mockImplementation(() => {});
  render(
    <StepVaultWorkspace
      profile={{ customVaults: s.customVaults } as never} aiName="Mnemosyne" identity={s.identity}
      workspaceFolders={s.folders} workspaceRepos={s.repos} onNext={onNext} onCreating={onCreating}
    />,
  );
  for (const n of s.notes) await screen.findByText(n.path);
  const selects = screen.queryAllByRole('combobox') as HTMLSelectElement[];
  const options = selects[0] ? [...selects[0].options].map(o => o.value) : [];
  s.notes.forEach((n, i) => {
    if (n.option === null) return;
    fireEvent.change(selects[i]!, { target: { value: options[n.option] } });
  });
  const btn = (await screen.findByText('onboarding.continue')).closest('button') as HTMLButtonElement;
  await waitFor(() => expect(btn.disabled).toBe(false));
  h.journal.push(['press continue']);
  await act(async () => { fireEvent.click(btn); });
  await waitFor(() => {
    const done = h.journal.some(e => (e as unknown[])[0] === 'onNext' || ((e as unknown[])[0] === 'onCreating' && (e as unknown[])[1] === false));
    expect(done).toBe(true);
  }, { timeout: 4000 });
  const shownError = [...document.querySelectorAll('div')].map(d => d.textContent ?? '').filter(x => x.startsWith('⚠')).pop() ?? null;
  const result = { options, journal: h.journal, shownError };
  logs.mockRestore(); errors.mockRestore(); warns.mockRestore();
  return result;
}

afterEach(() => cleanup());

describe('StepVaultWorkspace.handleCreate golden', () => {
  it('replays every scenario identically', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  }, 60_000);
});
