// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PromisePlanDialog.test.tsx — the promises in front of the human: nothing is
 * written until the button, the edits travel, a removed one is not filed, a
 * cleared deadline is NO deadline, the count is what will be written, and a
 * refusal or a throw keeps the dialog open.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PromisePlanDialog, { type PromisePlanDialogProps } from './PromisePlanDialog';
import type { PromiseItem } from './meetingPromises';
import type { TaskPlan } from '../todo/todoPlan';

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k} ${JSON.stringify(p)}` : k);
const lists = [
  { cat: { key: 'wip', color: 'var(--accent)' }, label: 'En cours' },
  { cat: { key: 'perso', color: 'var(--accent)' }, label: 'Perso' },
];
const source = { recordingId: 'rec-1', at: 1000, title: 'Point' };
const items: PromiseItem[] = [
  { direction: 'mine', person: 'Léa Martin', what: 'le devis', email: 'lea@x.io', emailFor: 'Léa Martin', dueAt: new Date(2026, 9, 16, 18, 0).getTime() },
  { direction: 'theirs', person: '', what: 'le contrat' },
];
const OK = { ok: true, key: 'wip', label: 'En cours', added: 2, created: false, dropped: { empty: 0, overflow: 0 }, titles: [] };

function setup(over: Partial<PromisePlanDialogProps> = {}) {
  const onCreate = vi.fn().mockResolvedValue(OK);
  const onClose = vi.fn();
  render(
    <PromisePlanDialog
      items={items} refused={1} unreadDue={1} overflow={0} agendaUnread={false}
      source={source} lists={lists} onCreate={onCreate} onClose={onClose} t={t} {...over}
    />,
  );
  return { onCreate: (over.onCreate as ReturnType<typeof vi.fn>) ?? onCreate, onClose };
}

describe('PromisePlanDialog', () => {
  it('shows each promise, its email, and the counts; nothing written before the button', () => {
    const { onCreate } = setup();
    expect(screen.getAllByTestId('promise-plan-item')).toHaveLength(2);
    expect(screen.getByTestId('promise-plan-email').textContent).toBe('lea@x.io');
    expect(screen.getByTestId('promise-plan-refused').textContent).toContain('"count":1');
    expect(screen.getByTestId('promise-plan-unread-due').textContent).toContain('"count":1');
    expect(screen.queryByTestId('promise-plan-overflow')).toBeNull();
    expect(screen.queryByTestId('promise-plan-agenda-unread')).toBeNull();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('says a cut past the cap and an Agenda that lent no email', () => {
    setup({ overflow: 4, agendaUnread: true });
    expect(screen.getByTestId('promise-plan-overflow').textContent).toContain('"count":4');
    expect(screen.getByTestId('promise-plan-agenda-unread').textContent).toBe('promises.agendaUnread');
  });

  it('files the edited promises in the chosen list, with person, deadline and source', async () => {
    const { onCreate, onClose } = setup();
    fireEvent.click(screen.getAllByTestId('promise-plan-dir-mine')[1]!);
    fireEvent.change(screen.getAllByTestId('promise-plan-person')[1]!, { target: { value: 'Marc' } });
    fireEvent.click(screen.getByTestId('promise-plan-list-perso'));
    fireEvent.click(screen.getByTestId('promise-plan-create'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    const plan = onCreate.mock.calls[0]![0] as TaskPlan;
    expect(plan.target).toEqual({ kind: 'key', key: 'perso' });
    expect(plan.tasks[0]).toMatchObject({ dueAt: items[0]!.dueAt, promise: { direction: 'mine', person: { name: 'Léa Martin', email: 'lea@x.io' }, source } });
    expect(plan.tasks[1]).toEqual({ text: 'promises.taskMine {"what":"le contrat","person":"Marc"}', promise: { direction: 'mine', person: { name: 'Marc' }, source } });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('a cleared deadline is NO deadline, and a removed promise is not filed', async () => {
    const { onCreate } = setup();
    fireEvent.change(screen.getAllByTestId('promise-plan-due')[0]!, { target: { value: '' } });
    fireEvent.click(screen.getAllByTestId('promise-plan-remove')[1]!);
    expect(screen.getByTestId('promise-plan-create').textContent).toContain('"count":1');
    fireEvent.click(screen.getByTestId('promise-plan-create'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    const plan = onCreate.mock.calls[0]![0] as TaskPlan;
    expect(plan.tasks).toHaveLength(1);
    expect('dueAt' in plan.tasks[0]!).toBe(false);
  });

  it('the button counts only what will be written: a promise emptied of its « what » is not', () => {
    setup();
    fireEvent.change(screen.getAllByTestId('promise-plan-what')[1]!, { target: { value: '  ' } });
    expect(screen.getByTestId('promise-plan-create').textContent).toContain('"count":1');
  });

  it('a deadline said as a DAY is shown as a date alone, and stays a day', async () => {
    const day = new Date(2026, 9, 16).getTime();
    const { onCreate } = setup({ items: [{ direction: 'mine', person: '', what: 'devis', dueAt: day, allDay: true }] });
    const due = screen.getByTestId('promise-plan-due') as HTMLInputElement;
    expect(due.type).toBe('date');
    expect(due.value).toBe('2026-10-16');
    fireEvent.change(due, { target: { value: '2026-10-17' } });
    fireEvent.click(screen.getByTestId('promise-plan-create'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    const plan = onCreate.mock.calls[0]![0] as TaskPlan;
    expect(plan.tasks[0]).toMatchObject({ dueAt: new Date(2026, 9, 17).getTime(), promise: { allDay: true } });
  });

  it('no list to file into = the button is off, never a guessed list', () => {
    setup({ lists: [] });
    expect((screen.getByTestId('promise-plan-create') as HTMLButtonElement).disabled).toBe(true);
  });

  it('a refusal keeps the dialog open and says why', async () => {
    const onCreate = vi.fn().mockResolvedValue({ ok: false, error: 'WRITE_FAILED', lists: [] });
    const { onClose } = setup({ onCreate });
    fireEvent.click(screen.getByTestId('promise-plan-create'));
    expect(await screen.findByTestId('promise-plan-failure')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a throw is said too, and the button comes back', async () => {
    const onCreate = vi.fn().mockRejectedValue(new Error('disk gone'));
    const { onClose } = setup({ onCreate });
    fireEvent.click(screen.getByTestId('promise-plan-create'));
    expect((await screen.findByTestId('promise-plan-failure')).textContent).toContain('disk gone');
    expect((screen.getByTestId('promise-plan-create') as HTMLButtonElement).disabled).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });
});
