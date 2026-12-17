// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MachineTasks from './MachineTasks';
import { taskLineKey } from './machinesModel';
import en from '../../../../i18n/locales/en.json';

const p2p = window.mnemo.p2p as unknown as Record<string, ReturnType<typeof vi.fn>>;
const a = (en as unknown as { agents: Record<string, string> }).agents;
const ID = '0x' + 'a'.repeat(64);
const machine = { id: ID, label: 'PC GPU', peerId: 'p', wallet: 'w', pairedAt: 'T', online: true, roles: ['images' as const], notPaired: false, agentsControl: false };
const task = (over: Partial<P2PMachineTask>): P2PMachineTask => ({
  id: '11111111-1111-4111-8111-111111111111', machineId: ID, machineLabel: 'PC GPU', kind: 'image.generate',
  prompt: 'a fox', state: 'waiting', createdAt: new Date().toISOString(), since: new Date(Date.now() - 5 * 60_000).toISOString(), ...over,
});
const view = (over: Partial<P2PMachinesView> = {}): P2PMachinesView => ({ wallet: '0x', roles: [], machines: [machine], incoming: [], outgoing: [], tasks: [], ...over });

/** The section's `run`: awaits the call, the way MachinesSection does. */
const run = vi.fn(async (fn: () => Promise<unknown>) => { await fn(); });

beforeEach(() => {
  run.mockClear();
  p2p.setMachineRoles!.mockReset().mockResolvedValue({ success: true, data: { roles: ['images'] } });
  p2p.addMachineTask!.mockReset().mockResolvedValue({ success: true, data: task({}) });
  p2p.removeMachineTask!.mockReset().mockResolvedValue({ success: true, data: { removed: true } });
});

describe('taskLineKey', () => {
  it('has a sentence for every state, and failed for anything else', () => {
    for (const s of ['waiting', 'sent', 'running', 'fetching', 'done']) expect(taskLineKey(s)).toBe(`agents.task${s[0]!.toUpperCase()}${s.slice(1)}`);
    expect(taskLineKey('nope')).toBe('agents.taskFailed');
  });
});

describe('MachineTasks', () => {
  it('declares this machine as the one that draws, on a press', async () => {
    render(<MachineTasks view={view()} busy={false} run={run} />);
    const box = screen.getByTestId('role-images') as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    await waitFor(() => expect(p2p.setMachineRoles).toHaveBeenCalledWith(['images']));
  });

  it('unticking removes the role and keeps the others', async () => {
    render(<MachineTasks view={view({ roles: ['images', 'voice'] })} busy={false} run={run} />);
    fireEvent.click(screen.getByTestId('role-images'));
    await waitFor(() => expect(p2p.setMachineRoles).toHaveBeenCalledWith(['voice']));
  });

  it('sends a picture to the chosen machine, and empties the field on success', async () => {
    render(<MachineTasks view={view()} busy={false} run={run} />);
    const field = screen.getByTestId('task-prompt') as HTMLInputElement;
    fireEvent.change(field, { target: { value: '  a red fox ' } });
    fireEvent.click(screen.getByTestId('task-send'));
    await waitFor(() => expect(p2p.addMachineTask).toHaveBeenCalledWith(ID, 'a red fox'));
    await waitFor(() => expect(field.value).toBe(''));
  });

  it('says a task waits for its machine, and for how long', () => {
    render(<MachineTasks view={view({ tasks: [task({})] })} busy={false} run={run} />);
    expect(screen.getByTestId('task-waiting').textContent).toContain('waiting for PC GPU for 5');
  });

  it('opens a finished picture, and says why a task failed with its code', async () => {
    const done = task({ id: '22222222-2222-4222-8222-222222222222', state: 'done', file: 'C:/g/a.png' });
    const failed = task({ id: '33333333-3333-4333-8333-333333333333', state: 'failed', error: 'ROLE_NOT_OFFERED' });
    const open = vi.spyOn(window.mnemo.dialog, 'openInOS').mockResolvedValue({ success: true });
    render(<MachineTasks view={view({ tasks: [done, failed] })} busy={false} run={run} />);
    fireEvent.click(screen.getByText(a.taskOpen!));
    await waitFor(() => expect(open).toHaveBeenCalledWith('C:/g/a.png'));
    const line = screen.getByTestId('task-failed').textContent!;
    expect(line).toContain(a.machineErr_ROLE_NOT_OFFERED);
    expect(line).toContain('ROLE_NOT_OFFERED');
  });

  it('a failure with a code it has no sentence for still says it did not work', () => {
    render(<MachineTasks view={view({ tasks: [task({ state: 'failed', error: 'SOMETHING_NEW' })] })} busy={false} run={run} />);
    const line = screen.getByTestId('task-failed').textContent!;
    expect(line).toContain(a.machineFailed);
    expect(line).toContain('SOMETHING_NEW');
  });

  it('says the likely failures of a drawing machine in words', () => {
    render(<MachineTasks view={view({ tasks: [task({ state: 'failed', error: 'LOCAL_ENGINE_NOT_INSTALLED' })] })} busy={false} run={run} />);
    expect(screen.getByTestId('task-failed').textContent).toContain(a.machineErr_LOCAL_ENGINE_NOT_INSTALLED);
  });

  it('says what each machine does, and that it is unknown before it answered', () => {
    render(<MachineTasks view={view({ machines: [machine, { ...machine, id: '0x' + 'b'.repeat(64), label: 'Mac', roles: null }] })} busy={false} run={run} />);
    const lines = screen.getAllByTestId('machine-roles').map((l) => l.textContent);
    expect(lines).toEqual(['PC GPU draws pictures', 'Mac: role not known yet']);
  });
});
