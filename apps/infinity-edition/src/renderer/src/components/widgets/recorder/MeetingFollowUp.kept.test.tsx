// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MeetingFollowUp.kept.test — the analysis is shown again, never paid for
 * twice, and what was filed is never offered a second time (doc 112 §17.3).
 *
 * The field report it answers: the button did not show the tasks already
 * generated, it ran the analysis again.
 *
 * The filing doors (To-do import, Agenda write) and the deep links are mocked:
 * what is under test is what the button does with what they answer.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

const hoisted = vi.hoisted(() => ({
  importTaskPlan: vi.fn(),
  fileAppointments: vi.fn(),
  openTodo: vi.fn(),
  openAgenda: vi.fn(),
}));
vi.mock('../todo/todoPlan', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../todo/todoPlan')>()),
  importTaskPlan: hoisted.importTaskPlan,
}));
vi.mock('./meetingAppointments', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./meetingAppointments')>()),
  fileAppointments: hoisted.fileAppointments,
}));
vi.mock('../../../lib/plannerDeepLink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/plannerDeepLink')>()),
  openTodoWidget: hoisted.openTodo,
  openAgendaWidget: hoisted.openAgenda,
}));

import MeetingFollowUp from './MeetingFollowUp';
import { readFollowUp, saveFollowUp, type KeptFollowUp } from './followUpStore';
import type { MeetingPlanDraft } from './meetingPlan';
import { resetAgendaStore } from '../agenda/agendaStore';

const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;
const t = (k: string, p?: Record<string, string | number>) => (p ? `${k} ${JSON.stringify(p)}` : k);
const P = {
  owner: { track: 'Vous', voice: 'ta voix enrôlée' },
  trackLabels: ['Vous', 'Eux', 'Audio'],
  source: { recordingId: 'rec-1', at: Date.UTC(2026, 9, 12), title: 'Point' },
};
const TEXT = '[00:01] Vous: on envoie le devis et on se revoit le 20';
const show = (over: { hint?: boolean } = {}) =>
  render(<MeetingFollowUp modelText={TEXT} heldAt={Date.now()} lang="fr" t={t} {...P} {...over} />);

/** What the model answers, in its own words (parsed by parseMeetingPlan). */
const ANSWER = { suggestedList: 'Pro', steps: [{ title: '', tasks: ['envoyer le devis', 'relancer Léa'] }], appointments: [{ title: 'Suivi', start: '2026-10-20T10:00' }] };
/** The same analysis as it is kept. */
const PLAN: MeetingPlanDraft = {
  tasks: { suggestedList: 'Pro', steps: [{ title: '', tasks: ['envoyer le devis', 'relancer Léa'] }] },
  appointments: [{ title: 'Suivi', startAt: Date.UTC(2026, 9, 20, 8), allDay: false }],
  promises: [], refused: 0, refusedPromises: 0, overflowPromises: 0, overflowAppointments: 0, unreadDue: 0,
};
const keep = (filed: KeptFollowUp['filed'] = {}, draft: MeetingPlanDraft = PLAN) =>
  saveFollowUp('rec-1', { draft, at: Date.UTC(2026, 10, 10, 13, 2), cut: false, filed });

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  resetAgendaStore();
  window.localStorage.clear();
  mock(window.mnemo.calendar.accountState).mockResolvedValue({ success: true, data: { hasClient: true, connected: true, canRead: true, canWrite: true } });
  mock(window.mnemo.model.infer).mockResolvedValue({ success: true, text: JSON.stringify(ANSWER) });
  hoisted.importTaskPlan.mockResolvedValue({ ok: true, key: 'pro', label: 'Pro', added: 2, created: true, dropped: { empty: 0, overflow: 0 }, titles: [] });
  hoisted.fileAppointments.mockResolvedValue({ added: 1, inGoogle: 0, googleFailed: [], localError: null });
});

// The storage spies of the last test are undone even when it fails.
afterEach(() => { vi.restoreAllMocks(); });

describe('the analysis is kept', () => {
  it('a model call that answers is kept for this recording, nothing filed yet', async () => {
    show();
    fireEvent.click(screen.getByTestId('open-follow-up'));
    await screen.findByTestId('task-plan-dialog');
    const kept = readFollowUp('rec-1');
    expect(kept?.draft.tasks.steps[0]?.tasks).toEqual(['envoyer le devis', 'relancer Léa']);
    expect(kept?.filed).toEqual({});
    expect(window.mnemo.model.infer).toHaveBeenCalledTimes(1);
  });

  it('🚨 a kept analysis opens again on a press, WITHOUT a model call', async () => {
    keep();
    show();
    const button = screen.getByTestId('open-follow-up');
    expect(button.dataset.kept).toBe('yes');
    expect(button.getAttribute('title')).toBe('recorder.followUp.keptHint');
    expect(screen.getByTestId('follow-up-kept').textContent).toContain('recorder.followUp.keptAt');
    fireEvent.click(button);
    expect(await screen.findByTestId('task-plan-dialog')).toBeTruthy();
    expect(screen.getAllByTestId('task-plan-task').map(i => (i as HTMLInputElement).value)).toEqual(['envoyer le devis', 'relancer Léa']);
    expect(window.mnemo.model.infer).not.toHaveBeenCalled();
  });

  it('filing the tasks is recorded with its list, and said', async () => {
    show();
    fireEvent.click(screen.getByTestId('open-follow-up'));
    await screen.findByTestId('task-plan-dialog');
    fireEvent.click(screen.getByTestId('task-plan-create'));
    await waitFor(() => expect(readFollowUp('rec-1')?.filed.tasks).toMatchObject({ count: 2, listKey: 'pro', list: 'Pro' }));
    expect(screen.getByTestId('follow-up-kept').textContent).toContain('recorder.followUp.keptTasks {"count":2,"list":"Pro"}');
  });

  it('🚨 tasks already filed are never offered again: the press opens the next dialog', async () => {
    keep({ tasks: { at: 1, count: 2, listKey: 'pro', list: 'Pro' } });
    show();
    fireEvent.click(screen.getByTestId('open-follow-up'));
    expect(await screen.findByTestId('appointment-plan-dialog')).toBeTruthy();
    expect(screen.queryByTestId('task-plan-dialog')).toBeNull();
    expect(window.mnemo.model.infer).not.toHaveBeenCalled();
  });

  it('everything filed: the button says where the tasks went and opens that list', async () => {
    keep({ tasks: { at: 1, count: 2, listKey: 'pro', list: 'Pro' }, appointments: { at: 1, count: 1 } });
    show();
    const button = screen.getByTestId('open-follow-up');
    expect(button.textContent).toContain('recorder.followUp.seeTodo');
    fireEvent.click(button);
    expect(hoisted.openTodo).toHaveBeenCalledWith('pro');
    expect(screen.queryByTestId('task-plan-dialog')).toBeNull();
    expect(screen.queryByTestId('appointment-plan-dialog')).toBeNull();
    expect(window.mnemo.model.infer).not.toHaveBeenCalled();
  });

  it('only appointments, all filed: the button opens the Agenda', () => {
    keep({ appointments: { at: 1, count: 1 } }, { ...PLAN, tasks: { suggestedList: null, steps: [] } });
    show();
    const button = screen.getByTestId('open-follow-up');
    expect(button.textContent).toContain('recorder.followUp.seeAgenda');
    fireEvent.click(button);
    expect(hoisted.openAgenda).toHaveBeenCalledTimes(1);
    expect(hoisted.openTodo).not.toHaveBeenCalled();
  });

  it('a kept analysis that found nothing says so again, for free', async () => {
    keep({}, { ...PLAN, tasks: { suggestedList: null, steps: [] }, appointments: [] });
    show();
    fireEvent.click(screen.getByTestId('open-follow-up'));
    await waitFor(() => expect(screen.getByTestId('follow-up-line').textContent).toBe('recorder.followUp.nothing'));
    expect(window.mnemo.model.infer).not.toHaveBeenCalled();
  });

  it('« run again » is a model call, replaces the kept analysis, and offers its tasks even if the old ones were filed', async () => {
    keep({ tasks: { at: 1, count: 2, listKey: 'pro', list: 'Pro' }, appointments: { at: 1, count: 1 } });
    show();
    fireEvent.click(screen.getByTestId('follow-up-rerun'));
    expect(await screen.findByTestId('task-plan-dialog')).toBeTruthy();
    expect(window.mnemo.model.infer).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(readFollowUp('rec-1')?.filed).toEqual({}));
  });

  it('🪤 looked at the kept analysis first, then « run again »: the NEW tasks are offered, not skipped as filed', async () => {
    keep({ tasks: { at: 1, count: 2, listKey: 'pro', list: 'Pro' } });
    show();
    // The kept analysis skips its filed tasks and opens the appointments.
    fireEvent.click(screen.getByTestId('open-follow-up'));
    await screen.findByTestId('appointment-plan-dialog');
    fireEvent.click(screen.getAllByLabelText('recorder.followUp.cancel')[0]!);
    await waitFor(() => expect(screen.queryByTestId('appointment-plan-dialog')).toBeNull());
    // A new call is a new analysis: nothing of it was filed.
    fireEvent.click(screen.getByTestId('follow-up-rerun'));
    expect(await screen.findByTestId('task-plan-dialog')).toBeTruthy();
    expect(window.mnemo.model.infer).toHaveBeenCalledTimes(1);
  });

  it('no kept analysis: no « run again », the main button is the model call', () => {
    show();
    expect(screen.queryByTestId('follow-up-rerun')).toBeNull();
    expect(screen.queryByTestId('follow-up-kept')).toBeNull();
    expect(screen.getByTestId('open-follow-up').dataset.kept).toBe('no');
  });

  it('pressed from afar with a kept analysis: the dialog opens at once, nothing is lit', async () => {
    keep();
    show({ hint: true });
    expect(await screen.findByTestId('task-plan-dialog')).toBeTruthy();
    expect(screen.getByTestId('open-follow-up').dataset.lit).toBe('no');
    expect(window.mnemo.model.infer).not.toHaveBeenCalled();
  });

  it('pressed from afar with everything filed: the button is lit, nothing opens', async () => {
    keep({ tasks: { at: 1, count: 2, listKey: 'pro' }, appointments: { at: 1, count: 1 } });
    show({ hint: true });
    await waitFor(() => expect(screen.getByTestId('open-follow-up').dataset.lit).toBe('yes'));
    expect(screen.queryByTestId('task-plan-dialog')).toBeNull();
    expect(hoisted.openTodo).not.toHaveBeenCalled();
  });

  it('🎭 a storage that refuses the analysis is said: the next press would pay again', async () => {
    vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    show();
    fireEvent.click(screen.getByTestId('open-follow-up'));
    expect(await screen.findByTestId('follow-up-not-kept')).toBeTruthy();
  });
});

describe('an answer that lands after the panel went away (verification, 2026-11-10)', () => {
  it('🚨 is kept: the next panel opens it without a second model call', async () => {
    let answer: (v: unknown) => void = () => {};
    mock(window.mnemo.model.infer).mockImplementation(() => new Promise((res) => { answer = res; }));
    const first = show();
    fireEvent.click(screen.getByTestId('open-follow-up'));
    expect(window.mnemo.model.infer).toHaveBeenCalledTimes(1);
    // The person steps back while the model reads: the panel is gone.
    first.unmount();
    answer({ success: true, text: JSON.stringify(ANSWER) });
    await waitFor(() => expect(readFollowUp('rec-1')?.draft.tasks.steps[0]?.tasks).toEqual(['envoyer le devis', 'relancer Léa']));
    show();
    fireEvent.click(screen.getByTestId('open-follow-up'));
    expect(await screen.findByTestId('task-plan-dialog')).toBeTruthy();
    expect(window.mnemo.model.infer).toHaveBeenCalledTimes(1);
  });

  it('🚨 lands after the NEXT panel was mounted: its press reads it from storage, no second call', async () => {
    let answer: (v: unknown) => void = () => {};
    mock(window.mnemo.model.infer).mockImplementation(() => new Promise((res) => { answer = res; }));
    const first = show();
    fireEvent.click(screen.getByTestId('open-follow-up'));
    first.unmount();
    // The panel is opened again BEFORE the answer: it read an empty storage at mount.
    show();
    expect(screen.getByTestId('open-follow-up').dataset.kept).toBe('no');
    answer({ success: true, text: JSON.stringify(ANSWER) });
    await waitFor(() => expect(readFollowUp('rec-1')).not.toBeNull());
    fireEvent.click(screen.getByTestId('open-follow-up'));
    expect(await screen.findByTestId('task-plan-dialog')).toBeTruthy();
    expect(window.mnemo.model.infer).toHaveBeenCalledTimes(1);
  });

  it('a filed list whose name was lost is named « To-do », never an empty gap', () => {
    keep({ tasks: { at: 1, count: 2 } });
    show();
    expect(screen.getByTestId('follow-up-kept').textContent).toContain('recorder.followUp.keptTasks {"count":2,"list":"promises.srcTodo"}');
  });
});
