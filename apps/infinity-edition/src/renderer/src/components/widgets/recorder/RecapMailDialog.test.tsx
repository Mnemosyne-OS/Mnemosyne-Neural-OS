// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RecapMailDialog (doc 154 lot 8): only the person's confirmed click sends,
 * the confirmation lists the recipients, no note means no draft, and a send
 * that did not answer is never said « not sent ». Nothing is sent: the bridge
 * is the shared mock.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const attendees = vi.fn();
vi.mock('./meetingAppointments', () => ({ readLinkedAttendees: (id: string | undefined) => attendees(id) }));
let note: string | undefined = 'On valide le devis. Léa envoie le plan.';
vi.mock('./summaryStore', () => ({ readDraft: () => (note === undefined ? null : { note }) }));
vi.mock('../todo/todoStore', () => ({
  useTodoStore: () => ({ status: 'ready', data: { wip: [{ id: '1', text: 'Envoyer le devis', completed: false, promise: { direction: 'mine', source: { recordingId: 'rec1' } } }], perso: [], other: [] } }),
}));
vi.mock('../agenda/agendaStore', () => ({ useAgendaStore: () => ({ status: 'ready', data: { events: [] } }) }));

import RecapMailDialog from './RecapMailDialog';

const m = () => window.mnemo as unknown as {
  mail: Record<'status' | 'send' | 'saveDraft', ReturnType<typeof vi.fn>>;
  model: Record<'infer' | 'getCallLog' | 'getConfig' | 'getStatus', ReturnType<typeof vi.fn>>;
};

beforeEach(() => {
  vi.clearAllMocks();
  note = 'On valide le devis. Léa envoie le plan.';
  attendees.mockResolvedValue({ agendaUnread: false, attendees: [
    { self: true, name: 'Tony' },
    { name: 'Léa', email: 'lea@ex.com', response: 'accepted' },
    { name: 'Max', email: 'max@ex.com', response: 'declined' },
    { email: 'anon@ex.com', response: 'accepted' },
  ] });
  m().mail.status.mockResolvedValue({ success: true, data: { state: 'ok', hasPassword: true, account: { fromName: 'Tony' } } });
  m().mail.send.mockResolvedValue({ success: true, data: { sent: 1, refused: 0 } });
  m().mail.saveDraft.mockResolvedValue({ success: true, data: { mailbox: 'Brouillons' } });
  m().model.infer.mockResolvedValue({ success: true, text: 'Objet : Récap devis\n\nBonjour Léa,\nmerci.' });
  m().model.getCallLog.mockResolvedValue({ success: true, data: { entries: [] } });
});

async function drafted() {
  render(<RecapMailDialog sessionId="rec1" meetingEventId="ev1" meetingTitle="Devis" heldAt={Date.UTC(2026, 9, 14)} onClose={() => {}} />);
  await screen.findAllByTestId('recap-recipient');
  fireEvent.click(screen.getByTestId('recap-draft'));
  await waitFor(() => expect((screen.getByTestId('recap-body') as HTMLTextAreaElement).value).toBe('Bonjour Léa,\nmerci.'));
}

describe('RecapMailDialog', () => {
  it('the linked participants: the owner never, a declined one unticked', async () => {
    render(<RecapMailDialog sessionId="rec1" meetingEventId="ev1" heldAt={0} onClose={() => {}} />);
    const chips = await screen.findAllByTestId('recap-recipient');
    expect(chips.map((c) => c.textContent)).toEqual(['Léa · lea@ex.com', 'Max · max@ex.com', 'anon@ex.com']);
    const boxes = chips.map((c) => c.querySelector('input') as HTMLInputElement);
    expect(boxes.map((b) => b.checked)).toEqual([true, false, true]);
    expect(attendees).toHaveBeenCalledWith('ev1');
  });

  it('drafts with memory off, from the note and THIS recording\'s promises', async () => {
    await drafted();
    const req = m().model.infer.mock.calls[0]![0] as { disableRAG: boolean; prompt: string };
    expect(req.disableRAG).toBe(true);
    expect(req.prompt).toContain('On valide le devis.');
    expect(req.prompt).toContain('promised BY the sender: Envoyer le devis');
    expect(req.prompt).not.toContain('@');
    expect((screen.getByTestId('recap-subject') as HTMLInputElement).value).toBe('Récap devis');
  });

  it('a draft refused for want of credit shows the packs; a retry that works takes them away; another refusal never shows them', async () => {
    m().model.infer.mockResolvedValueOnce({ success: false, error: 'Credits spent.', errorCode: 'CLOUD_CREDITS_EXHAUSTED' });
    const { unmount } = render(<RecapMailDialog sessionId="rec1" meetingEventId="ev1" meetingTitle="Devis" heldAt={Date.UTC(2026, 9, 14)} onClose={() => {}} />);
    await screen.findAllByTestId('recap-recipient');
    fireEvent.click(screen.getByTestId('recap-draft'));
    expect((await screen.findByTestId('recap-error')).textContent).toContain('CLOUD_CREDITS_EXHAUSTED');
    expect(screen.getByTestId('recap-credit-packs')).toBeTruthy();
    fireEvent.click(screen.getByTestId('recap-draft'));
    await waitFor(() => expect((screen.getByTestId('recap-body') as HTMLTextAreaElement).value).toBe('Bonjour Léa,\nmerci.'));
    expect(screen.queryByTestId('recap-credit-packs')).toBeNull();
    unmount();

    m().model.infer.mockResolvedValueOnce({ success: false, error: 'Key refused.', errorCode: 'CLOUD_AUTH_FAILED' });
    render(<RecapMailDialog sessionId="rec1" meetingEventId="ev1" meetingTitle="Devis" heldAt={Date.UTC(2026, 9, 14)} onClose={() => {}} />);
    await screen.findAllByTestId('recap-recipient');
    fireEvent.click(screen.getByTestId('recap-draft'));
    expect((await screen.findByTestId('recap-error')).textContent).toContain('CLOUD_AUTH_FAILED');
    expect(screen.queryByTestId('recap-credit-packs')).toBeNull();
  });

  it('no note: no draft by the model', async () => {
    note = undefined;
    render(<RecapMailDialog sessionId="rec1" meetingEventId="ev1" heldAt={0} onClose={() => {}} />);
    expect(await screen.findByTestId('recap-no-note')).toBeTruthy();
    expect((screen.getByTestId('recap-draft') as HTMLButtonElement).disabled).toBe(true);
  });

  it('⛔ « Envoyer » sends NOTHING: it lists the recipients; only the confirmation sends, once', async () => {
    await drafted();
    fireEvent.click(screen.getByTestId('recap-send'));
    expect(m().mail.send).not.toHaveBeenCalled();
    expect(screen.getByTestId('recap-confirm-list').textContent).toBe('Léa <lea@ex.com>anon@ex.com');
    fireEvent.click(screen.getByTestId('recap-confirm-send'));
    expect(await screen.findByTestId('recap-sent')).toBeTruthy();
    expect(m().mail.send).toHaveBeenCalledTimes(1);
    expect(m().mail.send).toHaveBeenCalledWith({ to: ['lea@ex.com', 'anon@ex.com'], subject: 'Récap devis', text: 'Bonjour Léa,\nmerci.' });
    // Sent once: the button is gone, nothing can send twice.
    expect(screen.queryByTestId('recap-send')).toBeNull();
  });

  it('« Retour » from the confirmation sends nothing', async () => {
    await drafted();
    fireEvent.click(screen.getByTestId('recap-send'));
    fireEvent.click(screen.getByTestId('recap-confirm-back'));
    expect(screen.queryByTestId('recap-confirm')).toBeNull();
    expect(m().mail.send).not.toHaveBeenCalled();
  });

  it('a ticked declined participant and an added address go too', async () => {
    await drafted();
    const max = screen.getAllByTestId('recap-recipient')[1]!.querySelector('input') as HTMLInputElement;
    fireEvent.click(max);
    fireEvent.change(screen.getByTestId('recap-add'), { target: { value: 'Zoe@Ex.com' } });
    fireEvent.click(screen.getByTestId('recap-add-btn'));
    fireEvent.click(screen.getByTestId('recap-send'));
    fireEvent.click(screen.getByTestId('recap-confirm-send'));
    await screen.findByTestId('recap-sent');
    expect((m().mail.send.mock.calls[0]![0] as { to: string[] }).to).toEqual(['lea@ex.com', 'max@ex.com', 'anon@ex.com', 'zoe@ex.com']);
  });

  it("🚨 main's SEND_UNKNOWN (or TIMEOUT): « maybe sent », and no « Confirmer l'envoi » for this draft", async () => {
    for (const code of ['SEND_UNKNOWN', 'TIMEOUT']) {
      m().mail.send.mockResolvedValueOnce({ success: false, error: code });
      const { unmount } = render(<RecapMailDialog sessionId="rec1" meetingEventId="ev1" meetingTitle="Devis" heldAt={0} onClose={() => {}} />);
      await screen.findAllByTestId('recap-recipient');
      fireEvent.click(screen.getByTestId('recap-draft'));
      await waitFor(() => expect((screen.getByTestId('recap-body') as HTMLTextAreaElement).value).toBe('Bonjour Léa,\nmerci.'));
      fireEvent.click(screen.getByTestId('recap-send'));
      fireEvent.click(screen.getByTestId('recap-confirm-send'));
      expect((await screen.findByTestId('recap-error')).textContent).toMatch(/peut-être|may have/);
      expect(screen.queryByTestId('recap-confirm-send')).toBeNull();
      expect(screen.queryByTestId('recap-send')).toBeNull();
      expect((screen.getByTestId('recap-save-draft') as HTMLButtonElement).disabled).toBe(true);
      unmount();
    }
    expect(m().mail.send).toHaveBeenCalledTimes(2);
  });

  it('🚨 the address the mail goes out FROM is never a recipient, even listed as a participant', async () => {
    m().mail.status.mockResolvedValue({ success: true, data: { state: 'ok', hasPassword: true, account: { fromName: 'Tony', user: 'LEA@ex.com' } } });
    render(<RecapMailDialog sessionId="rec1" meetingEventId="ev1" heldAt={0} onClose={() => {}} />);
    await waitFor(() => expect(screen.getAllByTestId('recap-recipient').map((c) => c.textContent)).toEqual(['Max · max@ex.com', 'anon@ex.com']));
    fireEvent.change(screen.getByTestId('recap-add'), { target: { value: 'lea@ex.com' } });
    fireEvent.click(screen.getByTestId('recap-add-btn'));
    expect(screen.getByTestId('recap-add-refused')).toBeTruthy();
  });

  it('a typed address that is not one is refused, said', async () => {
    render(<RecapMailDialog sessionId="rec1" meetingEventId="ev1" heldAt={0} onClose={() => {}} />);
    await screen.findAllByTestId('recap-recipient');
    fireEvent.change(screen.getByTestId('recap-add'), { target: { value: 'pas une adresse' } });
    fireEvent.click(screen.getByTestId('recap-add-btn'));
    expect(screen.getByTestId('recap-add-refused')).toBeTruthy();
  });

  it('« Enregistrer dans Brouillons » saves a draft and sends nothing', async () => {
    await drafted();
    fireEvent.click(screen.getByTestId('recap-save-draft'));
    expect((await screen.findByTestId('recap-drafted')).textContent).toMatch(/Brouillons/);
    expect(m().mail.send).not.toHaveBeenCalled();
  });

  it('no mail account: drafting works, sending waits, said', async () => {
    m().mail.status.mockResolvedValue({ success: true, data: { state: 'none', hasPassword: false } });
    await drafted();
    expect(screen.getByTestId('recap-no-mail')).toBeTruthy();
    expect((screen.getByTestId('recap-send') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('recap-save-draft') as HTMLButtonElement).disabled).toBe(true);
  });

  it('a server refusal is named; a bridge that never answers is « maybe sent », never « not sent »', async () => {
    m().mail.send.mockResolvedValueOnce({ success: false, error: 'AUTH_FAILED' });
    await drafted();
    fireEvent.click(screen.getByTestId('recap-send'));
    fireEvent.click(screen.getByTestId('recap-confirm-send'));
    expect((await screen.findByTestId('recap-error')).textContent).toMatch(/refus|refused/i);
    m().mail.send.mockRejectedValueOnce(new Error('mail.send timed out'));
    fireEvent.click(screen.getByTestId('recap-confirm-send'));
    await waitFor(() => expect(screen.getByTestId('recap-error').textContent).toMatch(/peut-être|may have/));
  });
});
