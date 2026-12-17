// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TaskPlanDialog.test.tsx — nothing exists until the plan is agreed, the plan
 * that is created is the one on screen (edits and removals included), and a
 * refusal keeps the dialog up with the refusal in it.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import TaskPlanDialog from './TaskPlanDialog';
import type { TaskPlan } from '../todo/todoPlan';

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

const lists = [
  { cat: { key: 'wip', color: 'var(--accent)' }, label: 'En cours' },
  { cat: { key: 'perso', color: '#00e5ff' }, label: 'Perso' },
];

const draft = {
  suggestedList: 'Site web',
  steps: [
    { title: 'Maquette', tasks: ['Wireframe', 'Palette'] },
    { title: 'Build', tasks: ['Intégration'] },
  ],
};

function mount(over: Partial<React.ComponentProps<typeof TaskPlanDialog>> = {}) {
  const onCreate = vi.fn(async (_p: TaskPlan) => ({ ok: true as const, key: 'c-1', label: 'Site web', added: 3, created: true, dropped: { empty: 0, overflow: 0 }, titles: ['Maquette', 'Contenu', 'Mise en ligne'] }));
  const onClose = vi.fn();
  render(<TaskPlanDialog draft={draft} lists={lists} onCreate={onCreate} onClose={onClose} t={t} {...over} />);
  return { onCreate, onClose };
}

describe('TaskPlanDialog', () => {
  it('shows every task and step, on the body, and writes nothing on its own', () => {
    const { onCreate } = mount();
    expect(screen.getByTestId('task-plan-backdrop').parentElement).toBe(document.body);
    expect(screen.getAllByTestId('task-plan-task').map(el => (el as HTMLInputElement).value)).toEqual(['Wireframe', 'Palette', 'Intégration']);
    expect(screen.getAllByTestId('task-plan-step-title').map(el => (el as HTMLInputElement).value)).toEqual(['Maquette', 'Build']);
    expect(screen.getByTestId('task-plan-create').textContent).toContain('chat.taskPlan.create:{"count":3}');
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('offers the suggested name as a NEW list, preselected, and files the tasks under their steps', async () => {
    const { onCreate, onClose } = mount();
    expect(screen.getByTestId('task-plan-list-new').getAttribute('aria-checked')).toBe('true');
    expect((screen.getByTestId('task-plan-new-name') as HTMLInputElement).value).toBe('Site web');
    fireEvent.click(screen.getByTestId('task-plan-create'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    const plan = onCreate.mock.calls[0]![0];
    expect(plan.target).toMatchObject({ kind: 'name', name: 'Site web', create: true });
    expect(plan.tasks).toEqual([
      { text: 'Wireframe', group: 'Maquette' }, { text: 'Palette', group: 'Maquette' }, { text: 'Intégration', group: 'Build' },
    ]);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('creates what is on screen: an edited task, minus a removed one, into an existing list, without steps', async () => {
    const { onCreate } = mount();
    fireEvent.change(screen.getAllByTestId('task-plan-task')[0]!, { target: { value: 'Wireframe mobile' } });
    fireEvent.click(screen.getAllByTestId('task-plan-remove')[1]!);
    fireEvent.click(screen.getByTestId('task-plan-list-perso'));
    fireEvent.click(screen.getByTestId('task-plan-groups'));
    expect(screen.getByTestId('task-plan-create').textContent).toContain('"count":2');
    fireEvent.click(screen.getByTestId('task-plan-create'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    const plan = onCreate.mock.calls[0]![0];
    expect(plan.target).toEqual({ kind: 'key', key: 'perso' });
    expect(plan.tasks).toEqual([{ text: 'Wireframe mobile' }, { text: 'Intégration' }]);
  });

  it('refuses to create a new list without a name, and re-enables once named', () => {
    mount();
    fireEvent.change(screen.getByTestId('task-plan-new-name'), { target: { value: '   ' } });
    expect((screen.getByTestId('task-plan-create') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId('task-plan-new-name'), { target: { value: 'Courses' } });
    expect((screen.getByTestId('task-plan-create') as HTMLButtonElement).disabled).toBe(false);
  });

  it('preselects the first existing list when the model suggested none', () => {
    mount({ draft: { suggestedList: null, steps: draft.steps } });
    expect(screen.getByTestId('task-plan-list-wip').getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByTestId('task-plan-new-name')).toBeNull();
  });

  it('states an empty plan instead of a blank box, with the button disabled', () => {
    mount({ draft: { suggestedList: null, steps: [] } });
    expect(screen.getByTestId('task-plan-empty')).toBeTruthy();
    expect((screen.getByTestId('task-plan-create') as HTMLButtonElement).disabled).toBe(true);
  });

  it('stays open on a refusal and shows it, with the lists that exist', async () => {
    const onCreate = vi.fn(async () => ({ ok: false as const, error: 'WRITE_FAILED' as const, lists: ['En cours', 'Perso'] }));
    const { onClose } = mount({ onCreate });
    fireEvent.click(screen.getByTestId('task-plan-create'));
    await waitFor(() => expect(screen.getByTestId('task-plan-failure')).toBeTruthy());
    expect(screen.getByTestId('task-plan-failure').textContent).toContain('WRITE_FAILED');
    expect(screen.getByTestId('task-plan-failure').textContent).toContain('En cours, Perso');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on the close button, on Escape and on a press outside — never on a press inside', () => {
    const { onClose } = mount();
    fireEvent.click(screen.getByTitle('chat.taskPlan.cancel'));
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.pointerDown(screen.getByTestId('task-plan-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(3);
    fireEvent.pointerDown(screen.getAllByTestId('task-plan-task')[0]!);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('says BEFORE the button that a plan past the cap will be cut, and by how much', () => {
    // 201 tasks: one past the cap. The store would cut it in silence; the
    // dialog says so while the human can still remove a line.
    const over = { suggestedList: null, steps: [{ title: '1', tasks: Array.from({ length: 201 }, (_, i) => `t${i}`) }] };
    mount({ draft: over as unknown as typeof draft });
    expect(screen.getByTestId('task-plan-overflow').textContent).toBe('chat.taskPlan.overflow:{"max":200,"n":1}');
  });

  it('says nothing about a cap a plan does not reach', () => {
    const exact = { suggestedList: null, steps: [{ title: '1', tasks: Array.from({ length: 200 }, (_, i) => `t${i}`) }] };
    mount({ draft: exact as unknown as typeof draft });
    expect(screen.queryByTestId('task-plan-overflow')).toBeNull();
  });

  it('a throw from the writer is a refusal said on screen, and the button comes back (doc 154 lot 2 pass)', async () => {
    const onCreate = vi.fn(async (_p: TaskPlan) => { throw new Error('boom'); });
    const { onClose } = mount({ onCreate: onCreate as never });
    fireEvent.click(screen.getByTestId('task-plan-create'));
    expect((await screen.findByTestId('task-plan-failure')).textContent).toContain('WRITE_FAILED');
    expect((screen.getByTestId('task-plan-create') as HTMLButtonElement).disabled).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });
});
