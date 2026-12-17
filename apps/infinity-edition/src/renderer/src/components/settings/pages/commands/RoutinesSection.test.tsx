// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RoutinesSection — Settings › Commandes › Routines (doc 154 lot 5): the
 * examples offered once and OFF, steps picked from lists (never typed, the
 * playlist's name excepted and only with MnemoPlayer installed), a phrase
 * taken elsewhere refused, and « Essayer » that runs through the real board
 * door and says the step that stopped it. Nothing real is launched.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor, within } from '@testing-library/react';
import RoutinesSection from './RoutinesSection';
import { readRoutines, writeRoutines, ROUTINES_SEEDED_KEY, type Routine } from '../../../../lib/routines';
import { writeCustomCommands } from '../../../../lib/customCommands';
import { registerAgentClient, __resetAgentClients } from '../../../widgets/cartridgeAgentClients';
import { BOARD_CARTRIDGE_ID } from '../../../../../../shared/plugins/boardAgentActions';
import { mockMnemo } from '../../../../../../test/setup';

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k}(${Object.values(p).join('|')})` : k);

function routine(over: Partial<Routine> = {}): Routine {
  return { id: 'r1', name: 'Mode travail', phrase: 'mode travail', enabled: true, steps: [{ kind: 'open', target: 'agenda', label: 'Agenda' }], confirmedPrograms: [], ...over };
}

async function mount() {
  await act(async () => { render(<RoutinesSection t={t} lang="fr" />); });
  await act(async () => {});
}

beforeEach(() => {
  localStorage.clear();
  __resetAgentClients();
  mockMnemo.externalApps.list.mockResolvedValue({ success: true, data: [{ id: 'discord', name: 'Discord' }] });
  mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [] });
  // Doc 154 §5.2: an empty routine folder (restoreAllMocks clears the setup's answer).
  mockMnemo.daily.routineFiles.mockResolvedValue({ success: true, data: { files: [], skipped: 0 } });
});
afterEach(() => { cleanup(); __resetAgentClients(); vi.restoreAllMocks(); });

describe('RoutinesSection', () => {
  it('🚨 offers the two examples once, both OFF', async () => {
    await mount();
    const cards = screen.getAllByTestId('routine-card');
    expect(cards).toHaveLength(2);
    for (const s of screen.getAllByTestId('routine-enabled')) expect(s.getAttribute('aria-checked')).toBe('false');
    expect(localStorage.getItem(ROUTINES_SEEDED_KEY)).toBeTruthy();
  });

  it('builds a routine from lists: a program from the OS shelf, then reorders and removes', async () => {
    localStorage.setItem(ROUTINES_SEEDED_KEY, 'x');
    writeRoutines([routine()]);
    await mount();
    fireEvent.change(screen.getByLabelText('routines.stepKind'), { target: { value: 'program' } });
    await waitFor(() => expect(screen.getByLabelText('routines.stepTarget')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('routines.stepTarget'), { target: { value: 'discord' } });
    await act(async () => { fireEvent.click(screen.getByTestId('routine-add-step')); });
    expect(readRoutines()[0]!.steps).toEqual([
      { kind: 'open', target: 'agenda', label: 'Agenda' },
      { kind: 'program', appId: 'discord', label: 'Discord' },
    ]);
    await act(async () => { fireEvent.click(screen.getAllByLabelText('routines.moveUp')[1]!); });
    expect(readRoutines()[0]!.steps.map((s) => s.kind)).toEqual(['program', 'open']);
    await act(async () => { fireEvent.click(screen.getAllByLabelText('routines.removeStep')[0]!); });
    expect(readRoutines()[0]!.steps.map((s) => s.kind)).toEqual(['open']);
  });

  it('🎭 an unreadable shelf is said, never an empty list', async () => {
    localStorage.setItem(ROUTINES_SEEDED_KEY, 'x');
    writeRoutines([routine()]);
    mockMnemo.externalApps.list.mockResolvedValue({ success: false, error: 'FAILED' });
    await mount();
    fireEvent.change(screen.getByLabelText('routines.stepKind'), { target: { value: 'program' } });
    await waitFor(() => expect(screen.getByTestId('routine-list-state').textContent).toBe('routines.listUnreadable'));
  });

  it('a desktop is chosen among the board\'s desktops; a board that does not answer is said', async () => {
    localStorage.setItem(ROUTINES_SEEDED_KEY, 'x');
    writeRoutines([routine()]);
    await mount();
    fireEvent.change(screen.getByLabelText('routines.stepKind'), { target: { value: 'desktop' } });
    await waitFor(() => expect(screen.getByTestId('routine-list-state').textContent).toBe('routines.listUnreadable'));
    cleanup();
    registerAgentClient({
      cartridgeId: BOARD_CARTRIDGE_ID, actions: new Set(['desktops']),
      call: async () => ({ ok: true, result: { desktops: [{ id: 'd1', name: 'Travail' }] } }),
    });
    await mount();
    fireEvent.change(screen.getByLabelText('routines.stepKind'), { target: { value: 'desktop' } });
    await waitFor(() => expect(screen.getByLabelText('routines.stepTarget')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('routines.stepTarget'), { target: { value: 'd1' } });
    await act(async () => { fireEvent.click(screen.getByTestId('routine-add-step')); });
    expect(readRoutines()[0]!.steps[1]).toEqual({ kind: 'desktop', id: 'd1', name: 'Travail' });
  });

  it('the playlist step exists only when MnemoPlayer is installed', async () => {
    localStorage.setItem(ROUTINES_SEEDED_KEY, 'x');
    writeRoutines([routine()]);
    await mount();
    const kinds = () => [...(screen.getByLabelText('routines.stepKind') as HTMLSelectElement).options].map((o) => o.value);
    expect(kinds()).not.toContain('playlist');
    cleanup();
    mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [{ id: '@mnemosyne-plugins/mnemo-youtube', manifest: {} }] });
    await mount();
    await waitFor(() => expect(kinds()).toContain('playlist'));
  });

  it('🚨 refuses a phrase a command already uses, and says which', async () => {
    localStorage.setItem(ROUTINES_SEEDED_KEY, 'x');
    writeRoutines([routine()]);
    writeCustomCommands([{ phrase: 'ouvre discord', op: 'launch', target: 'discord', label: 'Discord' }]);
    await mount();
    const field = screen.getByLabelText('routines.phrase');
    fireEvent.change(field, { target: { value: 'Ouvre Discord' } });
    fireEvent.blur(field);
    expect(screen.getByTestId('routine-phrase-clash').textContent).toBe('routines.phraseTakenCommand(Discord)');
    expect(readRoutines()[0]!.phrase).toBe('mode travail');
  });

  it('« Essayer » runs through the board door, and names the step that stopped it', async () => {
    localStorage.setItem(ROUTINES_SEEDED_KEY, 'x');
    writeRoutines([routine()]);
    await mount();
    await act(async () => { fireEvent.click(screen.getByTestId('routine-try')); });
    await waitFor(() => expect(screen.getByTestId('routine-result').textContent).toContain('routines.stopped(Mode travail|1|1|routines.step.open(Agenda)|routines.refused.NOT_SERVED (NOT_SERVED))'));
    cleanup();
    const openWindow = vi.fn(async (_args: Record<string, unknown>) => ({ ok: true, result: { id: 'agenda', opened: true } }));
    registerAgentClient({ cartridgeId: BOARD_CARTRIDGE_ID, actions: new Set(['openWindow']), call: async (_a, args) => openWindow(args) });
    await mount();
    await act(async () => { fireEvent.click(screen.getByTestId('routine-try')); });
    await waitFor(() => expect(within(screen.getByTestId('routine-result')).getByText(/routines\.ran/)).toBeTruthy());
    expect(openWindow).toHaveBeenCalledWith({ id: 'agenda' });
  });

  it('deleting takes two presses', async () => {
    localStorage.setItem(ROUTINES_SEEDED_KEY, 'x');
    writeRoutines([routine()]);
    await mount();
    await act(async () => { fireEvent.click(screen.getByTestId('routine-delete')); });
    expect(readRoutines()).toHaveLength(1);
    await act(async () => { fireEvent.click(screen.getByTestId('routine-delete')); });
    expect(readRoutines()).toHaveLength(0);
  });
});
