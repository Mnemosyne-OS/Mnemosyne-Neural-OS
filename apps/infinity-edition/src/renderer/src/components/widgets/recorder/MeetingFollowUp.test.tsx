// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The after-meeting chain end to end with the model mocked (doc 153 §5): one
 * call with RAG off over the attributed thread, the tasks dialog, then the
 * appointments dialog — and NOTHING written by either until a button.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MeetingFollowUp from './MeetingFollowUp';
import { MEETING_PLAN_MAX_CHARS } from './meetingPlan';
import { resetAgendaStore } from '../agenda/agendaStore';

const mock = (f: unknown) => f as ReturnType<typeof vi.fn>;
const t = (k: string, p?: Record<string, string | number>) => (p ? `${k} ${JSON.stringify(p)}` : k);
/** The promise context every transcript hands over (doc 154 lot 2). */
const P = {
  owner: { track: 'Vous', voice: 'ta voix enrôlée' },
  trackLabels: ['Vous', 'Eux', 'Audio'],
  source: { recordingId: 'rec-1', at: Date.UTC(2026, 9, 12), title: 'Point' },
};

beforeEach(() => {
  vi.clearAllMocks();
  resetAgendaStore();
  // The analysis is kept per recording (doc 112 §17.3): every test starts with none.
  window.localStorage.clear();
  mock(window.mnemo.calendar.accountState).mockResolvedValue({ success: true, data: { hasClient: true, connected: true, canRead: true, canWrite: true } });
});

function answer(obj: unknown) {
  mock(window.mnemo.model.infer).mockResolvedValue({ success: true, text: JSON.stringify(obj) });
}

describe('MeetingFollowUp', () => {
  it('tasks first, then appointments, nothing written by either on its own', async () => {
    answer({ suggestedList: 'X', steps: [{ title: '', tasks: ['envoyer le devis'] }], appointments: [{ title: 'Suivi', start: '2026-10-20T10:00' }] });
    render(<MeetingFollowUp modelText="[00:01] Vous: on envoie le devis" heldAt={Date.now()} meetingTitle="Point" lang="fr" t={t} {...P} />);
    fireEvent.click(screen.getByTestId('open-follow-up'));
    const call = mock(window.mnemo.model.infer).mock.calls[0]![0] as { disableRAG: boolean; prompt: string };
    expect(call.disableRAG).toBe(true);
    expect(call.prompt).toContain('[00:01] Vous: on envoie le devis');
    expect(await screen.findByTestId('task-plan-dialog')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('chat.taskPlan.cancel'));
    expect(await screen.findByTestId('appointment-plan-dialog')).toBeTruthy();
    // The tasks dialog does not come back once its turn is over.
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('task-plan-dialog')).toBeNull();
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
    expect(window.mnemo.calendar.createEvent).not.toHaveBeenCalled();
  });

  it('tasks, then the promises, then appointments; the prompt says who the owner is', async () => {
    answer({
      suggestedList: '', steps: [{ title: '', tasks: ['relire'] }],
      promises: [{ direction: 'mine', person: 'Léa', what: 'envoyer le devis', due: '2026-10-16' }, { direction: 'theirs', person: 'Eux', what: 'le contrat', due: null }],
      appointments: [{ title: 'Suivi', start: '2026-10-20T10:00' }],
    });
    render(<MeetingFollowUp modelText="[00:01] Vous: je t'envoie le devis vendredi" heldAt={Date.now()} lang="fr" t={t} {...P} />);
    fireEvent.click(screen.getByTestId('open-follow-up'));
    const call = mock(window.mnemo.model.infer).mock.calls[0]![0] as { systemPrompt: string };
    expect(call.systemPrompt).toContain('begins with "Vous"');
    expect(call.systemPrompt).toContain('(ta voix enrôlée)');
    await screen.findByTestId('task-plan-dialog');
    fireEvent.click(screen.getByLabelText('chat.taskPlan.cancel'));
    await screen.findByTestId('promise-plan-dialog');
    const people = screen.getAllByTestId('promise-plan-person') as HTMLInputElement[];
    // A track label is nobody: « Eux » is never filed as a name.
    expect(people.map(i => i.value)).toEqual(['Léa', '']);
    fireEvent.click(screen.getAllByLabelText('recorder.followUp.cancel')[0]!);
    expect(await screen.findByTestId('appointment-plan-dialog')).toBeTruthy();
  });

  it('a sign-in that can READ but not WRITE the calendar offers no Google box', async () => {
    mock(window.mnemo.calendar.accountState).mockResolvedValue({ success: true, data: { hasClient: true, connected: true, canRead: true, canWrite: false } });
    answer({ suggestedList: '', steps: [], appointments: [{ title: 'Suivi', start: '2026-10-20T10:00' }] });
    render(<MeetingFollowUp modelText="[00:01] Vous: on se revoit le 20" heldAt={Date.now()} lang="fr" t={t} {...P} />);
    fireEvent.click(screen.getByTestId('open-follow-up'));
    await screen.findByTestId('appointment-plan-dialog');
    await waitFor(() => expect(screen.getByText('recorder.followUp.googleOff')).toBeTruthy());
    expect((screen.getByTestId('appointment-plan-google') as HTMLInputElement).disabled).toBe(true);
  });

  it('a conversation longer than what the model reads is said, to the model and on screen', async () => {
    answer({ suggestedList: '', steps: [], appointments: [] });
    render(<MeetingFollowUp modelText={'[00:01] Vous: ' + 'x'.repeat(MEETING_PLAN_MAX_CHARS)} heldAt={Date.now()} lang="fr" t={t} {...P} />);
    fireEvent.click(screen.getByTestId('open-follow-up'));
    await waitFor(() => expect(screen.getByTestId('follow-up-cut')).toBeTruthy());
    const call = mock(window.mnemo.model.infer).mock.calls[0]![0] as { prompt: string };
    expect(call.prompt).toContain('NOTE: the conversation is longer than this');
  });

  it('nothing decided is said, no dialog opens', async () => {
    answer({ suggestedList: '', steps: [], appointments: [] });
    render(<MeetingFollowUp modelText="[00:01] Vous: bonjour" heldAt={Date.now()} lang="fr" t={t} {...P} />);
    fireEvent.click(screen.getByTestId('open-follow-up'));
    await waitFor(() => expect(screen.getByTestId('follow-up-line').textContent).toBe('recorder.followUp.nothing'));
    expect(screen.queryByTestId('task-plan-dialog')).toBeNull();
    expect(screen.queryByTestId('appointment-plan-dialog')).toBeNull();
  });

  it('a call refused for want of credit shows the packs under the failure line; another refusal does not', async () => {
    mock(window.mnemo.model.infer).mockResolvedValueOnce({ success: false, error: 'No Mnemosyne account.', errorCode: 'no_account' });
    const { unmount } = render(<MeetingFollowUp modelText="[00:01] Vous: bonjour" heldAt={Date.now()} lang="fr" t={t} {...P} />);
    fireEvent.click(screen.getByTestId('open-follow-up'));
    await waitFor(() => expect(screen.getByTestId('follow-up-line').textContent).toBe('recorder.followUp.err.MODEL_FAILED (No Mnemosyne account.)'));
    expect(screen.getByTestId('follow-up-credit-packs')).toBeTruthy();
    unmount();

    mock(window.mnemo.model.infer).mockResolvedValueOnce({ success: false, error: 'Key refused.', errorCode: 'CLOUD_AUTH_FAILED' });
    render(<MeetingFollowUp modelText="[00:01] Vous: bonjour" heldAt={Date.now()} lang="fr" t={t} {...P} />);
    fireEvent.click(screen.getByTestId('open-follow-up'));
    await waitFor(() => expect(screen.getByTestId('follow-up-line').textContent).toBe('recorder.followUp.err.MODEL_FAILED (Key refused.)'));
    expect(screen.queryByTestId('follow-up-credit-packs')).toBeNull();
  });

  it('an empty transcript never reaches the model', async () => {
    render(<MeetingFollowUp modelText="   " heldAt={Date.now()} lang="fr" t={t} {...P} />);
    fireEvent.click(screen.getByTestId('open-follow-up'));
    await waitFor(() => expect(screen.getByTestId('follow-up-line').textContent).toBe('recorder.followUp.err.EMPTY_TRANSCRIPT'));
    expect(window.mnemo.model.infer).not.toHaveBeenCalled();
  });
});

describe('MeetingFollowUp — the linked appointment lends its emails (lot 2 pass)', () => {
  const ONE = { suggestedList: '', steps: [], appointments: [], promises: [{ direction: 'mine', person: 'Léa', what: 'le devis', due: null }] };
  const AGENDA = { events: [
    { id: 'other', title: 'Autre', startAt: Date.UTC(2026, 9, 1, 9), attendees: [{ name: 'Léa Dubois', email: 'dubois@x.io' }] },
    { id: 'ev1', title: 'Point devis', startAt: Date.UTC(2026, 9, 12, 12), attendees: [{ name: 'Léa Martin', email: 'lea@acme.fr' }] },
  ] };
  function serve(agenda: unknown) {
    vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
    vi.mocked(window.mnemo.dialog.readFile).mockImplementation((async (path: string) => (String(path).includes('agenda')
      ? (typeof agenda === 'string' ? { success: true, content: agenda } : { success: true, content: JSON.stringify(agenda) })
      : { success: true, content: JSON.stringify({ wip: [], perso: [], other: [] }) })) as never);
  }

  it('an Agenda nobody read yet is READ first, and the LINKED appointment (not the first one) lends the email', async () => {
    serve(AGENDA);
    answer(ONE);
    render(<MeetingFollowUp modelText="[00:01] Vous: je t'envoie le devis" heldAt={Date.now()} meetingEventId="ev1" lang="fr" t={t} {...P} />);
    fireEvent.click(screen.getByTestId('open-follow-up'));
    await screen.findByTestId('promise-plan-dialog');
    expect(screen.getByTestId('promise-plan-email').textContent).toBe('lea@acme.fr');
    expect((screen.getByTestId('promise-plan-person') as HTMLInputElement).value).toBe('Léa Martin');
    expect(screen.queryByTestId('promise-plan-agenda-unread')).toBeNull();
  });

  it('an Agenda that cannot be read is SAID in the dialog, the name stays as spoken', async () => {
    serve('{not json');
    answer(ONE);
    render(<MeetingFollowUp modelText="[00:01] Vous: je t'envoie le devis" heldAt={Date.now()} meetingEventId="ev1" lang="fr" t={t} {...P} />);
    fireEvent.click(screen.getByTestId('open-follow-up'));
    expect(await screen.findByTestId('promise-plan-agenda-unread')).toBeTruthy();
    expect(screen.queryByTestId('promise-plan-email')).toBeNull();
    expect((screen.getByTestId('promise-plan-person') as HTMLInputElement).value).toBe('Léa');
  });
});
