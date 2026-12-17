// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RoutinesSection — the routines written in a file (doc 154 §5.2): a file of
 * `~/.mnemosyne/routines` is PROPOSED, adopting it makes a routine OFF and
 * without a phrase, a new version is taken only on a click that keeps the
 * person's phrase and switch, and an unreadable file is shown with its error.
 * Nothing real is read: main's door is the mock.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import RoutinesSection from './RoutinesSection';
import { readRoutines, writeRoutines, MAX_ROUTINES, ROUTINES_SEEDED_KEY, type Routine } from '../../../../lib/routines';
import { __resetAgentClients } from '../../../widgets/cartridgeAgentClients';
import { mockMnemo } from '../../../../../../test/setup';
import { IPC_TIMEOUT_MS } from '../../../../lib/ipcTimeout';

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k}(${Object.values(p).join('|')})` : k);
const ATLAS = '@mnemosyne-plugins/mnemo-atlas';

type Entry = RoutineFileEntry;
const HEART: Entry = {
  file: 'coeur.json', ok: true, title: 'Le cœur qui tourne', summary: 'Atlas, le cœur isolé qui tourne', hash: 'aaaaaaaaaaaaaaaa',
  steps: [{ cartridgeId: ATLAS, action: 'focus', args: { structure: 'heart' } }, { cartridgeId: ATLAS, action: 'rotate', args: {} }],
};

function folder(files: Entry[], skipped = 0) {
  mockMnemo.daily.routineFiles.mockResolvedValue({ success: true, data: { files, skipped, dir: DIR, max: 50 } });
}
/** The folder as main says it on this machine: the path the person can paste. */
const DIR = 'C:/Users/tony/.mnemosyne/routines';
const actionRoutine = (id: string, file: string, over: Partial<Routine> = {}): Routine => ({
  id, name: id, phrase: '', enabled: false, confirmedPrograms: [],
  steps: [{ kind: 'action', cartridgeId: ATLAS, action: 'rotate', args: {}, label: 'atlas › rotate' }],
  source: { file, hash: '1111111111111111' },
  ...over,
});

async function mount() {
  await act(async () => { render(<RoutinesSection t={t} lang="fr" />); });
  await act(async () => {});
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(ROUTINES_SEEDED_KEY, 'x');
  __resetAgentClients();
  mockMnemo.externalApps.list.mockResolvedValue({ success: true, data: [] });
  mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [] });
  folder([]);
});
afterEach(() => { cleanup(); __resetAgentClients(); vi.restoreAllMocks(); });

describe('RoutinesSection, routines from a file', () => {
  it('proposes a readable file with its steps; adopting it makes a routine OFF and without a phrase', async () => {
    folder([HEART]);
    await mount();
    const proposal = await screen.findByTestId('routine-file');
    expect(proposal.textContent).toContain('Le cœur qui tourne');
    expect(proposal.textContent).toContain('routines.step.action(atlas › focus)');
    await act(async () => { fireEvent.click(screen.getByTestId('routine-file-adopt')); });
    const [r] = readRoutines();
    expect(r).toMatchObject({ name: 'Le cœur qui tourne', phrase: '', enabled: false, source: { file: 'coeur.json', hash: 'aaaaaaaaaaaaaaaa' } });
    expect(r?.steps).toHaveLength(2);
    // Adopted: no longer proposed, and its card names the file.
    await waitFor(() => expect(screen.queryByTestId('routine-file')).toBeNull());
    expect(screen.getByTestId('routine-source').textContent).toContain('routines.source.from(coeur.json)');
  });

  it('an unreadable file is LISTED with its error, never hidden (what an IDE comes to fix)', async () => {
    folder([{ file: 'casse.json', ok: false, error: 'BAD_STEP 2: unknown key "cartridgeID"' }]);
    await mount();
    const bad = await screen.findByTestId('routine-file-invalid');
    expect(bad.textContent).toContain('casse.json');
    expect(bad.textContent).toContain('BAD_STEP 2: unknown key "cartridgeID"');
    expect(screen.queryByTestId('routine-file-adopt')).toBeNull();
  });

  it('a new version of the file is taken on a click: steps and hash change, the phrase and the switch stay', async () => {
    const adopted: Routine = {
      id: 'r1', name: 'Mon cœur', phrase: 'le cœur', enabled: true, confirmedPrograms: [],
      steps: [{ kind: 'action', cartridgeId: ATLAS, action: 'focus', args: {}, label: 'atlas › focus' }],
      source: { file: 'coeur.json', hash: '1111111111111111' },
    };
    writeRoutines([adopted]);
    folder([HEART]);
    await mount();
    await screen.findByTestId('routine-take-version');
    expect(readRoutines()[0]?.source?.hash).toBe('1111111111111111');
    await act(async () => { fireEvent.click(screen.getByTestId('routine-take-version')); });
    const [r] = readRoutines();
    expect(r).toMatchObject({ name: 'Mon cœur', phrase: 'le cœur', enabled: true, source: { hash: 'aaaaaaaaaaaaaaaa' } });
    expect(r?.steps.map((s) => (s.kind === 'action' ? s.action : s.kind))).toEqual(['focus', 'rotate']);
    await waitFor(() => expect(screen.queryByTestId('routine-take-version')).toBeNull());
  });

  it('a file that became unreadable or was deleted is said on the routine, which keeps its copy', async () => {
    const base = { name: 'n', phrase: '', enabled: false, confirmedPrograms: [], steps: [{ kind: 'action' as const, cartridgeId: ATLAS, action: 'rotate', args: {}, label: 'atlas › rotate' }] };
    writeRoutines([
      { ...base, id: 'r1', source: { file: 'casse.json', hash: '1111111111111111' } },
      { ...base, id: 'r2', source: { file: 'parti.json', hash: '2222222222222222' } },
    ]);
    folder([{ file: 'casse.json', ok: false, error: 'BAD_FILE: not JSON' }]);
    await mount();
    expect((await screen.findByTestId('routine-source-broken')).textContent).toContain('BAD_FILE: not JSON');
    expect(screen.getByTestId('routine-source-gone')).toBeTruthy();
    expect(readRoutines()).toHaveLength(2);
  });

  it('🎭 an unreadable folder is said, never an empty list; « Relire » reads it again', async () => {
    mockMnemo.daily.routineFiles.mockResolvedValueOnce({ success: false, error: 'EACCES: permission denied' });
    await mount();
    expect((await screen.findByRole('alert')).textContent).toContain('routines.files.error(EACCES: permission denied)');
    expect(screen.queryByTestId('routine-files-none')).toBeNull();
    folder([HEART]);
    await act(async () => { fireEvent.click(screen.getByTestId('routine-files-reload')); });
    expect(await screen.findByTestId('routine-file')).toBeTruthy();
  });

  it('an empty folder says there is nothing to adopt', async () => {
    await mount();
    expect(await screen.findByTestId('routine-files-none')).toBeTruthy();
  });
});

describe('RoutinesSection, routine files: what the verifier pass added (doc 154 §5.2)', () => {
  it('🚨 « Reprendre » shows WHAT the new version runs before the click', async () => {
    writeRoutines([actionRoutine('r1', 'coeur.json', { phrase: 'le cœur', enabled: true })]);
    folder([{ file: 'coeur.json', ok: true, title: 'Le cœur', hash: 'aaaaaaaaaaaaaaaa', steps: [{ cartridgeId: 'vitrine-studio', action: 'publishSite', args: {} }] }]);
    await mount();
    await screen.findByTestId('routine-take-version');
    expect(screen.getByTestId('routine-new-steps').textContent).toContain('vitrine-studio › publishSite');
  });

  it('a version that cannot be taken says so, never a silent click', async () => {
    writeRoutines([actionRoutine('r1', 'coeur.json')]);
    folder([{ file: 'coeur.json', ok: true, title: 'Le cœur', hash: 'aaaaaaaaaaaaaaaa', steps: [{ cartridgeId: '', action: 'rotate', args: {} }] }]);
    await mount();
    await act(async () => { fireEvent.click(await screen.findByTestId('routine-take-version')); });
    expect(screen.getByTestId('routine-take-failed').textContent).toBe('routines.source.takeFailed');
    expect(readRoutines()[0]?.source?.hash).toBe('1111111111111111');
  });

  it('an unreadable folder never marks an adopted routine « fichier supprimé »', async () => {
    writeRoutines([actionRoutine('r1', 'coeur.json')]);
    mockMnemo.daily.routineFiles.mockResolvedValue({ success: false, error: 'EACCES: permission denied' });
    await mount();
    await screen.findByRole('alert');
    expect(screen.queryByTestId('routine-source-gone')).toBeNull();
    expect(screen.queryByTestId('routine-source-broken')).toBeNull();
  });

  it('adopting a file ADDS a routine, the others stay', async () => {
    writeRoutines([actionRoutine('r1', 'un.json'), { id: 'r2', name: 'Main', phrase: 'p', enabled: true, confirmedPrograms: [], steps: [{ kind: 'open', target: 'agenda', label: 'Agenda' }] }]);
    folder([{ file: 'deux.json', ok: true, title: 'Deux', hash: 'bbbbbbbbbbbbbbbb', steps: [{ cartridgeId: ATLAS, action: 'rotate', args: {} }] }]);
    await mount();
    await act(async () => { fireEvent.click(await screen.findByTestId('routine-file-adopt')); });
    expect(readRoutines()).toHaveLength(3);
    expect(readRoutines().slice(0, 2).map((r) => r.id)).toEqual(['r1', 'r2']);
  });

  it('at the routine cap « Adopter » is off, like « Nouvelle routine »', async () => {
    writeRoutines(Array.from({ length: MAX_ROUTINES }, (_, i) => actionRoutine(`r${i}`, `f${i}.json`)));
    folder([{ file: 'plus.json', ok: true, title: 'Plus', hash: 'cccccccccccccccc', steps: [{ cartridgeId: ATLAS, action: 'rotate', args: {} }] }]);
    await mount();
    const adopt = await screen.findByTestId('routine-file-adopt');
    expect((adopt as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { fireEvent.click(adopt); });
    expect(readRoutines()).toHaveLength(MAX_ROUTINES);
  });

  it('the hint says the folder as main read it on this machine, and the cap comes from main', async () => {
    folder([HEART], 3);
    await mount();
    await screen.findByTestId('routine-file');
    expect(screen.getByTestId('routine-files-hint').textContent).toBe(`routines.files.hint(${DIR})`);
    expect(screen.getByTestId('routine-files-skipped').textContent).toBe('routines.files.skipped(3|50)');
  });
});

describe('RoutinesSection, routine files: the deadline (rule 9)', () => {
  it('a main that never answers ends in the error, never « Lecture… » for ever', async () => {
    vi.useFakeTimers();
    try {
      mockMnemo.daily.routineFiles.mockReturnValue(new Promise(() => {}));
      await mount();
      expect(screen.queryByRole('alert')).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(IPC_TIMEOUT_MS + 1); });
      expect(screen.getByRole('alert').textContent).toContain('routines.files.error(daily.routineFiles timed out)');
    } finally {
      vi.useRealTimers();
    }
  });
});
