// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * pluginCartridgeActions.mailOutbox.test.ts — the two actions an app reaches
 * the host's mail outbox through (doc 198 §18.2), called as the bridge calls
 * them. The store and the dialog have their own tests; this holds the joint:
 * what is refused BEFORE any window opens, and who may pull a batch.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { __resetInboundChecksForTests, cartridgeActions, INBOUND_GAP_MS } from './pluginCartridgeActions';
import { CARTRIDGE_MAIL_EVENT, outboxStore, type OutboxRequestDetail } from '../../lib/cartridgeMailOutbox';

const status = () => vi.mocked(window.mnemo.mail.status);
const send = () => vi.mocked(window.mnemo.mail.send);
const installed = () => vi.mocked(window.mnemo.plugins.getInstalled);
const open = cartridgeActions['mail.outboxOpen']!;
const next = cartridgeActions['mail.outboxNext']!;
const messages = [{ id: 'fr-1', to: 'contact@good.fr', subject: 'Bonjour', text: 'Un message.', label: 'GOOD' }];
/** The call follows a click in the app's frame, as the bridge reads it. */
const clicked = { fromFocusedFrame: true };
const account = { preset: 'custom' as const, imap: { host: 'i', port: 993, security: 'tls' as const }, smtp: { host: 's', port: 465, security: 'tls' as const }, user: 'tony@ex.com', inBriefing: false };

/** Stands in for the mounted dialog: takes the request, opens the batch, and answers as the person would. */
function dialog(answer: 'approve' | 'cancel') {
  const seen: OutboxRequestDetail[] = [];
  const onRequest = (e: Event) => {
    const d = (e as CustomEvent<OutboxRequestDetail>).detail;
    d.heard = true;
    seen.push(d);
    const opened = outboxStore.open(d.pluginId, d.appName, d.account, d.messages);
    if (!opened.ok) { d.settle({ approved: false, reason: 'BUSY' }); return; }
    if (answer === 'approve') { outboxStore.approve(); d.settle({ approved: true, batchId: opened.batch.id }); }
    else { outboxStore.cancel(); d.settle({ approved: false, reason: 'CANCELLED' }); }
  };
  window.addEventListener(CARTRIDGE_MAIL_EVENT, onRequest);
  return { seen, off: () => window.removeEventListener(CARTRIDGE_MAIL_EVENT, onRequest) };
}

beforeEach(() => {
  status().mockReset();
  status().mockResolvedValue({ success: true, data: { state: 'ok', account, hasPassword: true } });
  send().mockReset();
  installed().mockReset();
  installed().mockResolvedValue({ plugins: [{ id: 'prospection', manifest: { displayName: 'ProspectionCRM' } }] } as never);
});
afterEach(() => { outboxStore.close(); outboxStore.close(); outboxStore.setSender(null); });

describe('mail.outboxOpen / mail.outboxNext', () => {
  it('both ask for the `mail:send` permission', () => {
    expect(open.permission).toBe('mail:send');
    expect(next.permission).toBe('mail:send');
  });

  it('without a mail account, refuses with NOT_CONFIGURED and opens no window', async () => {
    const d = dialog('approve');
    try {
      status().mockResolvedValue({ success: true, data: { state: 'none', hasPassword: false } });
      await expect(open.handler({ ...clicked, pluginId: 'prospection', payload: { messages } })).rejects.toThrow('NOT_CONFIGURED');
      status().mockResolvedValue({ success: true, data: { state: 'ok', account, hasPassword: false } });
      await expect(open.handler({ ...clicked, pluginId: 'prospection', payload: { messages } })).rejects.toThrow('NOT_CONFIGURED');
      expect(d.seen).toHaveLength(0);
    } finally { d.off(); }
  });

  it('a batch off by one field is refused before any window opens, and before the account is even read', async () => {
    const d = dialog('approve');
    try {
      await expect(open.handler({ ...clicked, pluginId: 'prospection', payload: { messages: [{ ...messages[0], to: 'a@b.fr, c@d.fr' }] } })).rejects.toThrow('BAD_MESSAGE');
      await expect(open.handler({ ...clicked, pluginId: 'prospection', payload: {} })).rejects.toThrow('BAD_BATCH');
      expect(d.seen).toHaveLength(0);
      expect(status()).not.toHaveBeenCalled();
    } finally { d.off(); }
  });

  it('hands the dialog the app\'s name, the account and the messages; the person\'s no comes back as CANCELLED', async () => {
    const d = dialog('cancel');
    try {
      await expect(open.handler({ ...clicked, pluginId: 'prospection', payload: { messages } })).rejects.toThrow('CANCELLED');
      expect(d.seen[0]).toMatchObject({ pluginId: 'prospection', appName: 'ProspectionCRM', account: 'tony@ex.com', messages });
      expect(send()).not.toHaveBeenCalled();
    } finally { d.off(); }
  });

  it('⛔ without a click in the app\'s frame, no window opens and the mailbox is not read', async () => {
    const d = dialog('approve');
    const check = vi.mocked(window.mnemo.mailOutbox.inbound);
    check.mockReset();
    __resetInboundChecksForTests();
    try {
      await expect(open.handler({ pluginId: 'prospection', payload: { messages } })).rejects.toThrow('NOT_FROM_A_GESTURE');
      await expect(open.handler({ fromFocusedFrame: false, pluginId: 'prospection', payload: { messages } })).rejects.toThrow('NOT_FROM_A_GESTURE');
      expect(d.seen).toHaveLength(0);
      expect(status()).not.toHaveBeenCalled();
      const inbound = cartridgeActions['mail.outboxInbound']!;
      await expect(inbound.handler({ pluginId: 'prospection', payload: { addresses: ['contact@good.fr'] } })).rejects.toThrow('NOT_FROM_A_GESTURE');
      expect(check).not.toHaveBeenCalled();
      // The refusal started no wait: the click that follows is served at once.
      check.mockResolvedValue({ success: true, data: { checked: 0, unknown: 0, received: [] } });
      await inbound.handler({ ...clicked, pluginId: 'prospection', payload: { addresses: ['contact@good.fr'] } });
      expect(check).toHaveBeenCalledTimes(1);
    } finally { d.off(); }
  });

  it('with no dialog mounted, answers NO_HOST instead of waiting', async () => {
    await expect(open.handler({ ...clicked, pluginId: 'prospection', payload: { messages } })).rejects.toThrow('NO_HOST');
  });

  describe('mail.outboxInbound', () => {
    const inbound = cartridgeActions['mail.outboxInbound']!;
    const check = () => vi.mocked(window.mnemo.mailOutbox.inbound);
    beforeEach(() => {
      __resetInboundChecksForTests();
      check().mockReset();
      check().mockResolvedValue({ success: true, data: { checked: 1, unknown: 0, received: [{ address: 'contact@good.fr', at: '2026-11-25T09:00:00.000Z' }] } });
    });

    it('asks under its own permission, in the name of the app the bridge knows, never one the payload gives', async () => {
      expect(inbound.permission).toBe('mail:inbound');
      const res = await inbound.handler({ ...clicked, pluginId: 'prospection', payload: { app: 'another-app', addresses: ['contact@good.fr', 42] } });
      expect(check()).toHaveBeenCalledWith({ app: 'prospection', addresses: ['contact@good.fr'] });
      expect(res).toEqual({ checked: 1, unknown: 0, received: [{ address: 'contact@good.fr', at: '2026-11-25T09:00:00.000Z' }] });
    });

    it('main\'s refusal comes back as its code, and no address named is a refusal before any call', async () => {
      await expect(inbound.handler({ ...clicked, pluginId: 'prospection', payload: {} })).rejects.toThrow('BAD_REQUEST');
      expect(check()).not.toHaveBeenCalled();
      check().mockResolvedValue({ success: false, error: 'NOT_CONFIGURED' });
      await expect(inbound.handler({ ...clicked, pluginId: 'prospection', payload: { addresses: ['contact@good.fr'] } })).rejects.toThrow('NOT_CONFIGURED');
    });

    it('one check at a time per app, and not two in a row: each one is a connection to the mail server', async () => {
      let release!: () => void;
      check().mockImplementationOnce(() => new Promise((r) => { release = () => r({ success: true, data: { checked: 0, unknown: 0, received: [] } }); }));
      const first = inbound.handler({ ...clicked, pluginId: 'prospection', payload: { addresses: ['contact@good.fr'] } });
      await expect(inbound.handler({ ...clicked, pluginId: 'prospection', payload: { addresses: ['contact@good.fr'] } })).rejects.toThrow('BUSY');
      // Another app is not held by this one.
      await inbound.handler({ ...clicked, pluginId: 'another-app', payload: { addresses: ['contact@good.fr'] } });
      release();
      await first;
      await expect(inbound.handler({ ...clicked, pluginId: 'prospection', payload: { addresses: ['contact@good.fr'] } })).rejects.toThrow('TOO_SOON');
      vi.useFakeTimers();
      try {
        vi.setSystemTime(Date.now() + INBOUND_GAP_MS + 1);
        await inbound.handler({ ...clicked, pluginId: 'prospection', payload: { addresses: ['contact@good.fr'] } });
      } finally { vi.useRealTimers(); }
      expect(check()).toHaveBeenCalledTimes(3);
    });
  });

  it('once approved, only the app that opened the batch pulls it', async () => {
    const d = dialog('approve');
    const sender = vi.fn(async () => ({ status: 'sent' as const }));
    outboxStore.setSender(sender);
    try {
      const opened = await open.handler({ ...clicked, pluginId: 'prospection', payload: { messages } }) as { approved: boolean; batchId: string; count: number };
      expect(opened).toMatchObject({ approved: true, count: 1 });
      await expect(next.handler({ pluginId: 'another-app', payload: { batchId: opened.batchId } })).rejects.toThrow('NO_BATCH');
      await expect(next.handler({ pluginId: 'prospection', payload: {} })).rejects.toThrow('NO_BATCH');
      expect(sender).not.toHaveBeenCalled();
      expect(await next.handler({ pluginId: 'prospection', payload: { batchId: opened.batchId } })).toEqual({ done: false, id: 'fr-1', status: 'sent', remaining: 0 });
      expect(sender).toHaveBeenCalledTimes(1);
    } finally { d.off(); }
  });
});
