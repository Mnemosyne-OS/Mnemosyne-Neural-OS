// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The host's dialog for e-mails an app asks to send (doc 198 §18.2).
 * It shows what leaves, nothing leaves before the person's click, and each
 * message goes to its ONE recipient exactly as it was shown.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CartridgeMailDialog from './CartridgeMailDialog';
import { outboxStore, requestOutbox, type OutboxAnswer, type OutboxMessage } from '../../lib/cartridgeMailOutbox';

const send = () => vi.mocked(window.mnemo.mail.send);
const record = () => vi.mocked(window.mnemo.mailOutbox.record);
const messages: OutboxMessage[] = [
  { id: 'fr-1', to: 'contact@good.fr', subject: 'Vos pièces clients', text: 'Bonjour,\nUne question ?\n\nPour ne plus recevoir de message, répondez STOP.', label: 'GOOD AUDIT' },
  { id: 'fr-2', to: 'accueil@other.fr', subject: 'Votre cabinet', text: 'Bonjour,\nAutre message.' },
];

/** Hands the batch to the mounted dialog; the promise settles on the person's choice. */
async function handIn(list = messages): Promise<{ answer: Promise<OutboxAnswer> }> {
  let answer!: Promise<OutboxAnswer>;
  await act(async () => { answer = requestOutbox({ pluginId: 'prospection', appName: 'ProspectionCRM', account: 'tony@ex.com', messages: list }); });
  return { answer };
}

beforeEach(() => {
  send().mockReset();
  send().mockResolvedValue({ success: true, data: { sent: 1, refused: 0, copy: 'server' } });
  record().mockReset();
  record().mockResolvedValue({ success: true });
});
afterEach(() => { act(() => { outboxStore.close(); outboxStore.close(); }); });

describe('the host dialog for an app\'s e-mails', () => {
  it('draws nothing until an app hands a batch in', () => {
    render(<CartridgeMailDialog />);
    expect(screen.queryByTestId('cartridge-mail')).toBeNull();
  });

  it('shows who asks, from which account, and every message: recipient, subject, whole text', async () => {
    render(<CartridgeMailDialog />);
    await handIn();
    const dialog = screen.getByTestId('cartridge-mail');
    expect(dialog).toHaveAccessibleName('ProspectionCRM asks to send 2 message(s)');
    expect(screen.getByTestId('cartridge-mail-from')).toHaveTextContent('tony@ex.com');
    const items = screen.getAllByTestId('cartridge-mail-item');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('contact@good.fr');
    expect(items[0]).toHaveTextContent('GOOD AUDIT');
    expect(items[0]).toHaveTextContent('Vos pièces clients');
    // The first message is open; the second opens on a click. The text is whole, the last line included.
    expect(within(items[0]!).getByTestId('cartridge-mail-text')).toHaveTextContent('répondez STOP.');
    fireEvent.click(within(items[1]!).getByRole('button'));
    expect(within(items[1]!).getByTestId('cartridge-mail-text')).toHaveTextContent('Autre message.');
  });

  it('⛔ nothing is sent before the person\'s click, and « Do not send » sends nothing at all', async () => {
    render(<CartridgeMailDialog />);
    const { answer } = await handIn();
    const batchId = outboxStore.current()!.id;
    await expect(outboxStore.next(batchId, 'prospection')).rejects.toThrow('NOT_APPROVED');
    expect(send()).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('cartridge-mail-cancel'));
    expect(await answer).toEqual({ approved: false, reason: 'CANCELLED' });
    expect(send()).not.toHaveBeenCalled();
    expect(screen.queryByTestId('cartridge-mail')).toBeNull();
  });

  it('after the click, each message leaves when the app asks for it, to its ONE recipient, as shown', async () => {
    render(<CartridgeMailDialog />);
    const { answer } = await handIn();
    fireEvent.click(screen.getByTestId('cartridge-mail-confirm-send'));
    const approved = await answer;
    if (!approved.approved) throw new Error('not approved');
    // Approved, and still nothing has left: the app pulls.
    expect(send()).not.toHaveBeenCalled();
    let first;
    await act(async () => { first = await outboxStore.next(approved.batchId, 'prospection'); });
    expect(first).toEqual({ done: false, id: 'fr-1', status: 'sent', remaining: 1 });
    expect(send()).toHaveBeenCalledTimes(1);
    expect(send()).toHaveBeenCalledWith({ to: ['contact@good.fr'], subject: 'Vos pièces clients', text: messages[0]!.text });
    expect(screen.getAllByTestId('cartridge-mail-status')[0]).toHaveTextContent('Sent');
    // What left is written down for THIS app: it is what later bounds its question about answers.
    expect(record()).toHaveBeenCalledTimes(1);
    expect(record()).toHaveBeenCalledWith({ app: 'prospection', address: 'contact@good.fr' });
    // The person stops: the second message stays here.
    fireEvent.click(screen.getByTestId('cartridge-mail-stop'));
    expect(await outboxStore.next(approved.batchId, 'prospection')).toEqual({ done: true, reason: 'stopped' });
    expect(send()).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('cartridge-mail-ended')).toHaveTextContent('1 sent, 1 not sent.');
  });

  it('a send with no answer in time is said as a doubt, and the rest does not leave', async () => {
    send().mockResolvedValue({ success: false, error: 'SEND_UNKNOWN' });
    render(<CartridgeMailDialog />);
    const { answer } = await handIn();
    fireEvent.click(screen.getByTestId('cartridge-mail-confirm-send'));
    const approved = await answer;
    if (!approved.approved) throw new Error('not approved');
    await act(async () => { await outboxStore.next(approved.batchId, 'prospection'); });
    expect(screen.getByTestId('cartridge-mail-unknown')).toHaveTextContent('contact@good.fr');
    expect(await outboxStore.next(approved.batchId, 'prospection')).toEqual({ done: true, reason: 'unknown' });
    expect(send()).toHaveBeenCalledTimes(1);
    // A doubt is not an approved send: nothing is written down, so no answer is ever looked for on it.
    expect(record()).not.toHaveBeenCalled();
  });

  it('at the end, the message that MAY have gone is not counted among the « not sent »', async () => {
    const three: OutboxMessage[] = [1, 2, 3].map((n) => ({ id: `fr-${n}`, to: `contact@co${n}.fr`, subject: `S${n}`, text: `T${n}` }));
    send().mockResolvedValueOnce({ success: true, data: { sent: 1, refused: 0, copy: 'server' } });
    send().mockResolvedValueOnce({ success: false, error: 'SEND_UNKNOWN' });
    render(<CartridgeMailDialog />);
    const { answer } = await handIn(three);
    fireEvent.click(screen.getByTestId('cartridge-mail-confirm-send'));
    const approved = await answer;
    if (!approved.approved) throw new Error('not approved');
    await act(async () => { await outboxStore.next(approved.batchId, 'prospection'); });
    await act(async () => { await outboxStore.next(approved.batchId, 'prospection'); });
    expect(screen.getByTestId('cartridge-mail-unknown')).toHaveTextContent('contact@co2.fr');
    // One left, one in doubt (said by its own line), one stayed here.
    expect(screen.getByTestId('cartridge-mail-ended')).toHaveTextContent('1 sent, 1 not sent.');
  }, 20_000);

  it('a message the server took for nobody is « refused »: never said sent, never written down', async () => {
    send().mockResolvedValue({ success: true, data: { sent: 0, refused: 1, copy: 'server' } });
    render(<CartridgeMailDialog />);
    const { answer } = await handIn([messages[0]!]);
    fireEvent.click(screen.getByTestId('cartridge-mail-confirm-send'));
    const approved = await answer;
    if (!approved.approved) throw new Error('not approved');
    let r;
    await act(async () => { r = await outboxStore.next(approved.batchId, 'prospection'); });
    expect(r).toEqual({ done: false, id: 'fr-1', status: 'refused', remaining: 0 });
    expect(record()).not.toHaveBeenCalled();
  });

  it('a bridge that throws during a send is a doubt, never « not sent »: the message may have gone', async () => {
    send().mockRejectedValue(new Error('bridge gone'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<CartridgeMailDialog />);
    const { answer } = await handIn();
    fireEvent.click(screen.getByTestId('cartridge-mail-confirm-send'));
    const approved = await answer;
    if (!approved.approved) throw new Error('not approved');
    let r;
    await act(async () => { r = await outboxStore.next(approved.batchId, 'prospection'); });
    // The batch ends on the doubt: nothing remains to be asked for.
    expect(r).toEqual({ done: false, id: 'fr-1', status: 'unknown', remaining: 0 });
    expect(screen.getByTestId('cartridge-mail-unknown')).toHaveTextContent('contact@good.fr');
    expect(await outboxStore.next(approved.batchId, 'prospection')).toEqual({ done: true, reason: 'unknown' });
    expect(send()).toHaveBeenCalledTimes(1);
    expect(record()).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('writes down the Message-ID the mail went with: an answer from another mailbox is then found by it', async () => {
    send().mockResolvedValue({ success: true, data: { sent: 1, refused: 0, copy: 'server', messageId: '<sent-1@mine.fr>' } });
    render(<CartridgeMailDialog />);
    const { answer } = await handIn([messages[0]!]);
    fireEvent.click(screen.getByTestId('cartridge-mail-confirm-send'));
    const approved = await answer;
    if (!approved.approved) throw new Error('not approved');
    await act(async () => { await outboxStore.next(approved.batchId, 'prospection'); });
    expect(record()).toHaveBeenCalledWith({ app: 'prospection', address: 'contact@good.fr', messageId: '<sent-1@mine.fr>' });
  });

  it('a sent message stays sent when it cannot be written down, and the log says so', async () => {
    record().mockResolvedValue({ success: false, error: 'STORE_FAILED' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<CartridgeMailDialog />);
    const { answer } = await handIn([messages[0]!]);
    fireEvent.click(screen.getByTestId('cartridge-mail-confirm-send'));
    const approved = await answer;
    if (!approved.approved) throw new Error('not approved');
    let r;
    await act(async () => { r = await outboxStore.next(approved.batchId, 'prospection'); });
    expect(r).toEqual({ done: false, id: 'fr-1', status: 'sent', remaining: 0 });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a mail error is a message not sent, said in words, and the next one still leaves when asked', async () => {
    send().mockResolvedValueOnce({ success: false, error: 'AUTH_FAILED' });
    render(<CartridgeMailDialog />);
    const { answer } = await handIn([messages[0]!]);
    fireEvent.click(screen.getByTestId('cartridge-mail-confirm-send'));
    const approved = await answer;
    if (!approved.approved) throw new Error('not approved');
    let r;
    await act(async () => { r = await outboxStore.next(approved.batchId, 'prospection'); });
    expect(r).toEqual({ done: false, id: 'fr-1', status: 'failed', error: 'AUTH_FAILED', remaining: 0 });
    expect(screen.getByTestId('cartridge-mail-status')).not.toHaveTextContent('AUTH_FAILED');
  });

  it('a second batch is refused while one is on screen, and a dialog that leaves answers its caller', async () => {
    const view = render(<CartridgeMailDialog />);
    const { answer } = await handIn();
    expect(await requestOutbox({ pluginId: 'other', appName: 'Other', account: 'tony@ex.com', messages })).toEqual({ approved: false, reason: 'BUSY' });
    view.unmount();
    expect(await answer).toEqual({ approved: false, reason: 'CANCELLED' });
    expect(outboxStore.current()).toBeNull();
  });
});
