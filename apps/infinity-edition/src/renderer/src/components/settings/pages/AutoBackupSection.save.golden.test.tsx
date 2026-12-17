// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AutoBackupSection's `save`, pinned before it is split (CONVENTIONS §4.3).
 *
 * Driven through the card itself: a scripted `backup` bridge, the form filled
 * (folder chip, password fields, « No password »), then « Save ». After every
 * step it records the ordered journal (bridge calls with their arguments,
 * onStatus calls, console lines) and what the card shows (alerts, the form,
 * the save button's state).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent, cleanup } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice } from '../../../testing/goldenKit';
import AutoBackupSection from './AutoBackupSection';

type Answer = unknown | { throws: unknown };

const j: unknown[][] = [];
const rec = (...e: unknown[]) => { j.push(e); };
let answers: Record<string, unknown[]> = {};

function answer(channel: string): Promise<unknown> {
  const list = answers[channel] ?? [];
  const a = (list.length > 1 ? list.shift() : list[0]) as Answer;
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}

const backup = {
  status: () => { rec('backup.status'); return answer('status'); },
  setup: (pass: string, opts: unknown) => { rec('backup.setup', pass, opts); return answer('setup'); },
  runNow: () => { rec('backup.runNow'); return answer('runNow'); },
  update: (p: unknown) => { rec('backup.update', p); return answer('update'); },
  checkPassphrase: () => { rec('backup.checkPassphrase'); return answer('check'); },
  listSets: () => answer('none'), restore: () => answer('none'),
  pickFolder: () => { rec('backup.pickFolder'); return answer('pick'); },
  openFolder: () => answer('none'),
};

// ── The script ────────────────────────────────────────────────────────────────
const fresh = (over: Partial<BackupStatusView> = {}): BackupStatusView => ({
  configured: false, passwordProtected: true, settings: { destination: null, frequency: 'daily', keep: 7 }, destinationPresent: false,
  lastRun: null, lastSuccessAt: null, running: null,
  suggestions: [{ kind: 'onedrive', path: 'C:\\OneDrive' }, { kind: 'gdrive', path: 'G:\\Drive' }], minPassphrase: 12,
  ...over,
} as BackupStatusView);
const set = (over: Partial<BackupStatusView> = {}): BackupStatusView => fresh({
  configured: true, settings: { destination: 'C:\\OneDrive', frequency: 'daily', keep: 7 }, destinationPresent: true, ...over,
});
const ok = (data: BackupStatusView) => ({ success: true, data });
const GOOD = 'a long enough passphrase';

type Step = { label: string; run: (c: HTMLElement) => unknown };
interface Scenario { name: string; status: unknown[]; set?: () => void; steps: Step[] }
const S = (label: string, run: (c: HTMLElement) => unknown): Step => ({ label, run });
const byId = (c: HTMLElement, id: string) => c.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const type = (id: string, value: string): Step => S(`type ${id}`, (c) => { fireEvent.change(byId(c, id)!, { target: { value } }); });
const passwords = (a: string, b = a): Step[] => [type('auto-backup-pass', a), type('auto-backup-pass2', b)];
const SAVE = S('save', (c) => { fireEvent.click(byId(c, 'auto-backup-save')!); });
const EDIT = S('change the password', (c) => { fireEvent.click(byId(c, 'auto-backup-change-password')!); });
const NO_PASSWORD = S('no password', (c) => { fireEvent.click(byId(c, 'auto-backup-no-password')!); });
const chip = (path: string): Step => S(`chip ${path}`, (c) => { fireEvent.click(c.querySelector(`button[title="${path.replace(/\\/g, '\\\\')}"]`)!); });

const SCENARIOS: Scenario[] = [
  { name: 'no folder found: said, nothing sent', status: [ok(fresh({ suggestions: [] }))], steps: [...passwords(GOOD), SAVE] },
  { name: 'a short passphrase: said, nothing sent', status: [ok(fresh())], steps: [...passwords('short'), SAVE] },
  { name: 'two different passphrases: said, nothing sent', status: [ok(fresh())], steps: [...passwords(GOOD, `${GOOD}!`), SAVE] },
  {
    name: 'the status cannot be read again: refused, refused silently, thrown',
    status: [ok(fresh()), { success: false, error: 'IO' }, { success: false }, { throws: new Error('bridge') }],
    steps: [...passwords(GOOD), SAVE, SAVE, SAVE],
  },
  {
    name: 'a run going: the save waits (first setup)',
    status: [ok(fresh()), ok(fresh({ running: { done: 1, total: 9 } } as Partial<BackupStatusView>))],
    steps: [...passwords(GOOD), SAVE],
  },
  {
    name: 'a run going, another folder chosen: the folder waits',
    status: [ok(set()), ok(set({ running: { done: 1, total: 9 } } as Partial<BackupStatusView>))],
    steps: [EDIT, chip('G:\\Drive'), ...passwords(GOOD), SAVE],
  },
  {
    name: 'setup refused: already running (same folder), too short, folder missing, another code, no code',
    status: [ok(set())],
    set: () => { answers['setup'] = [{ success: false, error: 'ALREADY_RUNNING' }, { success: false, error: 'PASSPHRASE_TOO_SHORT' }, { success: false, error: 'DESTINATION_MISSING' }, { success: false, error: 'DISK' }, { success: false }]; },
    steps: [EDIT, ...passwords(GOOD), SAVE, SAVE, SAVE, SAVE, SAVE],
  },
  {
    name: 'setup refused as already running, another folder chosen',
    status: [ok(set())],
    set: () => { answers['setup'] = [{ success: false, error: 'ALREADY_RUNNING' }]; },
    steps: [EDIT, chip('G:\\Drive'), ...passwords(GOOD), SAVE],
  },
  {
    name: 'setup thrown',
    status: [ok(fresh())],
    set: () => { answers['setup'] = [{ throws: new Error('main gone') }]; },
    steps: [...passwords(GOOD), SAVE],
  },
  {
    name: 'first setup: saved, the first run started',
    status: [ok(fresh()), ok(fresh()), ok(set())],
    steps: [...passwords(GOOD), SAVE],
  },
  {
    name: 'first setup without a password: the first run refused, then thrown',
    status: [ok(fresh())],
    set: () => { answers['runNow'] = [{ success: false, error: 'BUSY' }, { success: false }, { throws: new Error('no worker') }]; },
    steps: [NO_PASSWORD, SAVE, S('form again', () => undefined), SAVE, SAVE],
  },
  {
    name: 'set up: the password changed alone, nothing starts',
    status: [ok(set())],
    steps: [EDIT, ...passwords(GOOD), SAVE],
  },
  {
    name: 'set up: another folder, the first run into it starts, then refused',
    status: [ok(set())],
    set: () => { answers['runNow'] = [{ success: true, data: { started: true } }, { success: false, error: 'BUSY' }]; },
    steps: [EDIT, chip('G:\\Drive'), ...passwords(GOOD), SAVE, EDIT, chip('G:\\Drive'), ...passwords(GOOD), SAVE],
  },
  {
    name: 'set up with a password: taken away, a new key starts a run',
    status: [ok(set())],
    steps: [EDIT, NO_PASSWORD, SAVE],
  },
  {
    name: 'set up without a password: one added, a new key starts a run',
    status: [ok(set({ passwordProtected: false }))],
    steps: [EDIT, ...passwords(GOOD), SAVE],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function settle(): Promise<void> {
  for (let i = 0; i < 60; i++) await Promise.resolve();
}

function view(c: HTMLElement): unknown {
  const save = byId(c, 'auto-backup-save') as HTMLButtonElement | null;
  return {
    alerts: Array.from(c.querySelectorAll('[role="alert"]')).map(e => e.textContent),
    form: !!byId(c, 'auto-backup-form'),
    saveDisabled: save ? save.disabled : null,
    chip: byId(c, 'auto-backup-chip')?.textContent ?? null,
  };
}

async function play(s: Scenario): Promise<unknown> {
  j.length = 0;
  answers = { status: [...s.status], setup: [{ success: true }], runNow: [{ success: true, data: { started: true } }], none: [{ success: false }] };
  s.set?.();
  (window as unknown as { mnemo: unknown }).mnemo = { backup };
  const out: unknown[] = [];
  const onStatus = (st: BackupStatusView) => { rec('onStatus', st.configured, st.settings.destination, st.passwordProtected, !!st.running); };
  const { container, unmount } = render(<AutoBackupSection onStatus={onStatus} />);
  await act(async () => { await settle(); });
  out.push({ step: 'mount', view: view(container), journal: j.splice(0) });
  for (const step of s.steps) {
    await act(async () => {
      await step.run(container);
      await settle();
    });
    out.push({ step: step.label, view: view(container), journal: j.splice(0) });
  }
  unmount();
  cleanup();
  return out;
}

const GOLDEN = join(__dirname, 'AutoBackupSection.save.golden.json');
let savedMnemo: unknown;

describe('AutoBackupSection.save, pinned (golden)', () => {
  beforeEach(() => { savedMnemo = (window as unknown as { mnemo: unknown }).mnemo; });
  afterEach(() => {
    vi.restoreAllMocks();
    (window as unknown as { mnemo: unknown }).mnemo = savedMnemo;
  });

  it('every scripted save sends and shows exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { rec('console.error', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      const r = await play(s);
      vi.restoreAllMocks();
      return r;
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
