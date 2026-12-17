// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * An app hands the host e-mails to send (doc 198 §18.2). What these hold:
 * nothing leaves before the approval, one message per call, a doubt ends the
 * batch, and a batch off by one field is refused whole.
 */
import { describe, expect, it, vi } from 'vitest';
import { normalizeBatch, OUTBOX_MAX_MESSAGES, OUTBOX_MIN_GAP_MS, OutboxStore, requestOutbox, CARTRIDGE_MAIL_EVENT, type OutboxMessage, type OutboxRequestDetail, type SendOne } from './cartridgeMailOutbox';

const msg = (n: number, over: Partial<OutboxMessage> = {}): OutboxMessage => ({ id: `fr-${n}`, to: `contact@co${n}.fr`, subject: `Bonjour ${n}`, text: `Corps ${n}`, ...over });

/** A store on a clock the test moves, so the gap between two sends costs no real time. */
function setup(send?: SendOne) {
  let clock = 1_000_000;
  const sleeps: number[] = [];
  const store = new OutboxStore(() => clock, async (ms) => { sleeps.push(ms); clock += ms; });
  const sender = vi.fn<SendOne>(send ?? (async () => ({ status: 'sent' })));
  store.setSender(sender);
  return { store, sender, sleeps, tick: (ms: number) => { clock += ms; } };
}

describe('the batch an app hands over', () => {
  it('is taken whole: trimmed, the address lower-cased, the label kept', () => {
    const r = normalizeBatch([{ id: ' a ', to: ' Contact@Good.FR ', subject: 'Bonjour\r\nBcc: x@y.z', text: 'Corps', label: ' GOOD SAS ', cc: ['x@y.z'] }]);
    expect(r).toEqual({ ok: true, messages: [{ id: 'a', to: 'contact@good.fr', subject: 'Bonjour Bcc: x@y.z', text: 'Corps', label: 'GOOD SAS' }] });
  });

  it('is refused whole when one message is off, never sent without it', () => {
    expect(normalizeBatch([msg(1), { ...msg(2), to: 'not an address' }])).toEqual({ ok: false, error: 'BAD_MESSAGE' });
    expect(normalizeBatch([msg(1), { ...msg(2), to: 'a@b.fr, c@d.fr' }])).toEqual({ ok: false, error: 'BAD_MESSAGE' });
    expect(normalizeBatch([{ ...msg(1), text: '   ' }])).toEqual({ ok: false, error: 'BAD_MESSAGE' });
    // The same rule as main's own check of an address: what passes here is what main will send.
    for (const to of ['Jean <jean@good.fr>', '(jean)@good.fr', 'jean@good', `${'a'.repeat(250)}@b.fr`]) {
      expect(normalizeBatch([{ ...msg(1), to }]), to).toEqual({ ok: false, error: 'BAD_MESSAGE' });
    }
    expect(normalizeBatch([])).toEqual({ ok: false, error: 'BAD_BATCH' });
    expect(normalizeBatch('x')).toEqual({ ok: false, error: 'BAD_BATCH' });
  });

  it('refuses two messages to one address, two with one id, and more than the cap', () => {
    expect(normalizeBatch([msg(1), msg(2, { to: 'CONTACT@co1.fr' })])).toEqual({ ok: false, error: 'DUPLICATE_RECIPIENT' });
    expect(normalizeBatch([msg(1), msg(2, { id: 'fr-1' })])).toEqual({ ok: false, error: 'DUPLICATE_ID' });
    expect(normalizeBatch(Array.from({ length: OUTBOX_MAX_MESSAGES + 1 }, (_, i) => msg(i)))).toEqual({ ok: false, error: 'TOO_MANY_MESSAGES' });
  });
});

describe('the outbox', () => {
  it('⛔ sends nothing before the approval', async () => {
    const { store, sender } = setup();
    const opened = store.open('app', 'App', 'me@mine.fr', [msg(1)]);
    if (!opened.ok) throw new Error('not opened');
    await expect(store.next(opened.batch.id, 'app')).rejects.toThrow('NOT_APPROVED');
    expect(sender).not.toHaveBeenCalled();
  });

  it('sends ONE message per call, in order, and says what is left', async () => {
    const { store, sender } = setup();
    const opened = store.open('app', 'App', 'me@mine.fr', [msg(1), msg(2)]);
    if (!opened.ok) throw new Error('not opened');
    store.approve();
    expect(await store.next(opened.batch.id, 'app')).toEqual({ done: false, id: 'fr-1', status: 'sent', remaining: 1 });
    expect(sender).toHaveBeenCalledTimes(1);
    expect(await store.next(opened.batch.id, 'app')).toEqual({ done: false, id: 'fr-2', status: 'sent', remaining: 0 });
    expect(await store.next(opened.batch.id, 'app')).toEqual({ done: true, reason: 'done' });
    expect(sender).toHaveBeenCalledTimes(2);
  });

  it('sends the copy the host showed, whatever the app does to its own objects afterwards', async () => {
    const { store, sender } = setup();
    const mine = msg(1);
    const opened = store.open('app', 'App', 'me@mine.fr', [mine]);
    if (!opened.ok) throw new Error('not opened');
    store.approve();
    mine.to = 'someone-else@evil.test';
    mine.text = 'changed after the approval';
    await store.next(opened.batch.id, 'app');
    expect(sender.mock.calls[0]![0]).toMatchObject({ to: 'contact@co1.fr', text: 'Corps 1' });
  });

  it('a send with no answer in time ends the batch: nothing else leaves on a doubt', async () => {
    const { store, sender } = setup(async (m) => (m.id === 'fr-1' ? { status: 'unknown' } : { status: 'sent' }));
    const opened = store.open('app', 'App', 'me@mine.fr', [msg(1), msg(2), msg(3)]);
    if (!opened.ok) throw new Error('not opened');
    store.approve();
    expect(await store.next(opened.batch.id, 'app')).toEqual({ done: false, id: 'fr-1', status: 'unknown', remaining: 0 });
    expect(await store.next(opened.batch.id, 'app')).toEqual({ done: true, reason: 'unknown' });
    expect(sender).toHaveBeenCalledTimes(1);
    expect(store.current()!.status).toEqual({ 'fr-1': 'unknown', 'fr-2': 'skipped', 'fr-3': 'skipped' });
  });

  it('a refused or failed message does not stop the next one', async () => {
    const { store } = setup(async (m) => (m.id === 'fr-1' ? { status: 'failed', error: 'AUTH_FAILED' } : { status: 'sent' }));
    const opened = store.open('app', 'App', 'me@mine.fr', [msg(1), msg(2)]);
    if (!opened.ok) throw new Error('not opened');
    store.approve();
    expect(await store.next(opened.batch.id, 'app')).toEqual({ done: false, id: 'fr-1', status: 'failed', error: 'AUTH_FAILED', remaining: 1 });
    expect((await store.next(opened.batch.id, 'app'))).toMatchObject({ id: 'fr-2', status: 'sent' });
    expect(store.current()!.errors).toEqual({ 'fr-1': 'AUTH_FAILED' });
  });

  it('the person stops: what has not left stays, and the app is told', async () => {
    const { store, sender } = setup();
    const opened = store.open('app', 'App', 'me@mine.fr', [msg(1), msg(2)]);
    if (!opened.ok) throw new Error('not opened');
    store.approve();
    await store.next(opened.batch.id, 'app');
    store.stop();
    expect(await store.next(opened.batch.id, 'app')).toEqual({ done: true, reason: 'stopped' });
    expect(sender).toHaveBeenCalledTimes(1);
  });

  it('waits between two sends, and a stop during that wait keeps the message here', async () => {
    const { store, sender, sleeps } = setup();
    const opened = store.open('app', 'App', 'me@mine.fr', [msg(1), msg(2), msg(3)]);
    if (!opened.ok) throw new Error('not opened');
    store.approve();
    await store.next(opened.batch.id, 'app');
    await store.next(opened.batch.id, 'app');
    expect(sleeps).toEqual([OUTBOX_MIN_GAP_MS]);
    // The third one: the person stops while the gap runs.
    const slow = new OutboxStore(() => 0, async () => { slow.stop(); });
    const slowSender = vi.fn<SendOne>(async () => ({ status: 'sent' }));
    slow.setSender(slowSender);
    const b = slow.open('app', 'App', 'me@mine.fr', [msg(1)]);
    if (!b.ok) throw new Error('not opened');
    slow.approve();
    expect(await slow.next(b.batch.id, 'app')).toEqual({ done: true, reason: 'stopped' });
    expect(slowSender).not.toHaveBeenCalled();
    expect(sender).toHaveBeenCalledTimes(2);
  });

  it('only the app that opened a batch pulls it, and one batch is on screen at a time', async () => {
    const { store, sender } = setup();
    const opened = store.open('app', 'App', 'me@mine.fr', [msg(1)]);
    if (!opened.ok) throw new Error('not opened');
    expect(store.open('other', 'Other', 'me@mine.fr', [msg(2)])).toEqual({ ok: false, error: 'BUSY' });
    store.approve();
    await expect(store.next(opened.batch.id, 'other')).rejects.toThrow('NO_BATCH');
    await expect(store.next('ob-guessed', 'app')).rejects.toThrow('NO_BATCH');
    expect(sender).not.toHaveBeenCalled();
  });

  it('a cancelled batch sends nothing, and a closed dialog takes the batch with it', async () => {
    const { store, sender } = setup();
    const opened = store.open('app', 'App', 'me@mine.fr', [msg(1)]);
    if (!opened.ok) throw new Error('not opened');
    store.cancel();
    expect(await store.next(opened.batch.id, 'app')).toEqual({ done: true, reason: 'cancelled' });
    store.close();
    await expect(store.next(opened.batch.id, 'app')).rejects.toThrow('NO_BATCH');
    expect(sender).not.toHaveBeenCalled();
    // Closing a batch that was running stops it first.
    const again = store.open('app', 'App', 'me@mine.fr', [msg(1), msg(2)]);
    if (!again.ok) throw new Error('not opened');
    store.approve();
    store.close();
    expect(store.current()).toBeNull();
  });

  it('with no dialog mounted, a batch handed in is refused at once, never left waiting', async () => {
    expect(await requestOutbox({ pluginId: 'app', appName: 'App', account: 'me@mine.fr', messages: [msg(1)] })).toEqual({ approved: false, reason: 'NO_HOST' });
    const onRequest = (e: Event) => { const d = (e as CustomEvent<OutboxRequestDetail>).detail; d.heard = true; d.settle({ approved: true, batchId: 'ob-1' }); d.settle({ approved: false, reason: 'CANCELLED' }); };
    window.addEventListener(CARTRIDGE_MAIL_EVENT, onRequest);
    try {
      expect(await requestOutbox({ pluginId: 'app', appName: 'App', account: 'me@mine.fr', messages: [msg(1)] })).toEqual({ approved: true, batchId: 'ob-1' });
    } finally {
      window.removeEventListener(CARTRIDGE_MAIL_EVENT, onRequest);
    }
  });
});
