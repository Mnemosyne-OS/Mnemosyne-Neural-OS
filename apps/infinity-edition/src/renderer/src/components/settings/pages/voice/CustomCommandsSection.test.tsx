// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CustomCommandsSection — the dictionary the human writes: phrase → one action
 * from a closed list, stored where both routers read it.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { CustomCommandsSection } from './CustomCommandsSection';
import { readCustomCommands, writeCustomCommands, CUSTOM_COMMANDS_KEY } from '../../../../lib/customCommands';
import { interpretVoice } from '../../../shell/voice/voiceCommands';
import { mockMnemo } from '../../../../../../test/setup';
import { writeRoutines } from '../../../../lib/routines';

const t = (k: string) => k;

beforeEach(() => {
  localStorage.clear();
  mockMnemo.externalApps.list.mockResolvedValue({ success: true, data: [] });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function mount() {
  await act(async () => { render(<CustomCommandsSection t={t} lang="fr" />); });
}

describe('CustomCommandsSection', () => {
  it('starts empty and says so', async () => {
    await mount();
    expect(screen.getByText('voice.custom.empty')).toBeTruthy();
    expect(screen.queryAllByTestId('custom-command-row')).toHaveLength(0);
  });

  it('teaches a phrase → a built-in window, and the spoken router then obeys it', async () => {
    await mount();
    fireEvent.change(screen.getByLabelText('voice.custom.phrase'), { target: { value: 'Mon carnet' } });
    fireEvent.change(screen.getByLabelText('voice.custom.action'), { target: { value: 'open|notes' } });
    await act(async () => { fireEvent.click(screen.getByText('+ voice.custom.add')); });
    expect(readCustomCommands()).toEqual([{ phrase: 'Mon carnet', op: 'open', target: 'notes', label: 'Notes' }]);
    expect(screen.getAllByTestId('custom-command-row')).toHaveLength(1);
    // The phrase is nothing the built-in vocabulary knows; the dictionary makes it a command.
    expect(interpretVoice('mon carnet', [], undefined, undefined, readCustomCommands()))
      .toEqual({ kind: 'action', id: 'notes', spoken: 'Notes' });
  });

  it('a window operation on the front window and a system command are offered too', async () => {
    await mount();
    fireEvent.change(screen.getByLabelText('voice.custom.phrase'), { target: { value: 'planque' } });
    fireEvent.change(screen.getByLabelText('voice.custom.action'), { target: { value: 'close|' } });
    await act(async () => { fireEvent.click(screen.getByText('+ voice.custom.add')); });
    fireEvent.change(screen.getByLabelText('voice.custom.phrase'), { target: { value: 'range tout' } });
    fireEvent.change(screen.getByLabelText('voice.custom.action'), { target: { value: 'system|cmd.grid' } });
    await act(async () => { fireEvent.click(screen.getByText('+ voice.custom.add')); });
    expect(readCustomCommands()).toEqual([
      { phrase: 'planque', op: 'close', target: null, label: 'voice.custom.opClose' },
      { phrase: 'range tout', op: 'system', target: 'cmd.grid', label: 'shortcuts.action.grid' },
    ]);
  });

  it('the add button is disabled until BOTH a phrase and an action are given', async () => {
    await mount();
    const btn = screen.getByText('+ voice.custom.add') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('voice.custom.phrase'), { target: { value: '   ' } });
    fireEvent.change(screen.getByLabelText('voice.custom.action'), { target: { value: 'open|notes' } });
    expect(btn.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('voice.custom.phrase'), { target: { value: 'x' } });
    expect(btn.disabled).toBe(false);
  });

  it('teaching the same phrase again REPLACES the action (one action per phrase)', async () => {
    writeCustomCommands([{ phrase: 'hop', op: 'open', target: 'notes', label: 'Notes' }]);
    await mount();
    fireEvent.change(screen.getByLabelText('voice.custom.phrase'), { target: { value: 'HOP !' } });
    fireEvent.change(screen.getByLabelText('voice.custom.action'), { target: { value: 'close|' } });
    await act(async () => { fireEvent.click(screen.getByText('+ voice.custom.add')); });
    expect(readCustomCommands()).toEqual([{ phrase: 'HOP !', op: 'close', target: null, label: 'voice.custom.opClose' }]);
  });

  it('removes a taught phrase', async () => {
    writeCustomCommands([{ phrase: 'hop', op: 'open', target: 'notes', label: 'Notes' }]);
    await mount();
    await act(async () => { fireEvent.click(screen.getByLabelText('voice.custom.remove')); });
    expect(readCustomCommands()).toEqual([]);
    expect(localStorage.getItem(CUSTOM_COMMANDS_KEY)).toBe('[]');
  });

  it('a failed write is SHOWN, never swallowed', async () => {
    await mount();
    // The shared setup replaces window.localStorage by an in-memory object, so a
    // spy on Storage.prototype would do nothing (memory note): spy on the instance.
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    fireEvent.change(screen.getByLabelText('voice.custom.phrase'), { target: { value: 'hop' } });
    fireEvent.change(screen.getByLabelText('voice.custom.action'), { target: { value: 'open|notes' } });
    await act(async () => { fireEvent.click(screen.getByText('+ voice.custom.add')); });
    expect(screen.getByRole('alert').textContent).toBe('voice.custom.saveFailed');
    expect(spy).toHaveBeenCalled();
  });
});

describe('CustomCommandsSection — programs of the computer', () => {
  it('lists the OS shelf and teaches a phrase that launches one of them', async () => {
    mockMnemo.externalApps.list.mockResolvedValue({ success: true, data: [{ id: 'C:\\SM\\Discord.lnk', name: 'Discord' }] });
    await mount();
    await act(async () => {});
    fireEvent.change(screen.getByLabelText('voice.custom.phrase'), { target: { value: 'ouvre discord' } });
    fireEvent.change(screen.getByLabelText('voice.custom.action'), { target: { value: 'launch|C:\\SM\\Discord.lnk' } });
    await act(async () => { fireEvent.click(screen.getByText('+ voice.custom.add')); });
    expect(readCustomCommands()).toEqual([{ phrase: 'ouvre discord', op: 'launch', target: 'C:\\SM\\Discord.lnk', label: 'Discord' }]);
    expect(interpretVoice('Ouvre Discord', [], undefined, undefined, readCustomCommands()))
      .toEqual({ kind: 'launch', path: 'C:\\SM\\Discord.lnk', spoken: 'Discord' });
  });

  it('🎭 a refused read says "unavailable", never an empty shelf', async () => {
    mockMnemo.externalApps.list.mockResolvedValue({ success: false, error: 'FAILED' });
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mount();
    await act(async () => {});
    expect(screen.getByText('voice.custom.appsUnavailable')).toBeTruthy();
    expect(screen.queryByText('voice.custom.appsNone')).toBeNull();
    spy.mockRestore();
  });

  it('an empty shelf says so', async () => {
    await mount();
    await act(async () => {});
    expect(screen.getByText('voice.custom.appsNone')).toBeTruthy();
  });

  it('🚨 refuses a phrase a routine already answers to (one phrase, one thing)', async () => {
    writeRoutines([{ id: 'r1', name: 'Mode travail', phrase: 'mode travail', enabled: true, steps: [{ kind: 'open', target: 'agenda', label: 'Agenda' }], confirmedPrograms: [] }]);
    await mount();
    fireEvent.change(screen.getByLabelText('voice.custom.phrase'), { target: { value: 'Mode travail' } });
    fireEvent.change(screen.getByLabelText('voice.custom.action'), { target: { value: 'open|notes' } });
    await act(async () => { fireEvent.click(screen.getByText('+ voice.custom.add')); });
    expect(readCustomCommands()).toEqual([]);
    expect(screen.getByTestId('custom-command-clash').textContent).toBe('routines.phraseTakenRoutine');
  });
});
