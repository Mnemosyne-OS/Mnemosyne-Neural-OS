// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeMailOutbox — a cartridge hands the host e-mails to send (doc 198 §18.2).
 *
 * The cartridge never sends and never sees the mail account. It gives a batch
 * of messages, each to ONE recipient; the host shows every one of them in its
 * own dialog (`shell/CartridgeMailDialog`) and nothing can leave before the
 * person's click there. The host keeps the copies it showed: what is sent is
 * what was read, the cartridge cannot change a word after the approval.
 *
 * Then ONE message per round trip (`next`): the cartridge writes down each
 * result before asking for the following one. If its window closes, or its
 * call times out, nothing more is sent, and at most one message (the one in
 * flight) can be without a trace on its side. A send whose answer never came
 * (`unknown`) ends the batch: it is neither « sent » nor safe to send again.
 *
 * This module holds no mail call: the dialog registers the one function that
 * sends (`setSender`), so the call to the mail door is written in a single
 * place (held by mailDoor.drift.test.ts).
 *
 * @module lib/cartridgeMailOutbox
 */

export const CARTRIDGE_MAIL_EVENT = 'mnemo:cartridge-mail-outbox';
/** Messages one batch may carry. */
export const OUTBOX_MAX_MESSAGES = 25;
/** Between two sends of a batch, so a mail server never sees a burst. */
export const OUTBOX_MIN_GAP_MS = 1500;
const MAX_ID_CHARS = 80;
const MAX_LABEL_CHARS = 200;
/** As main's `cleanAddress` (mail/mailConfig): a batch accepted here is one main will send. */
const MAX_ADDRESS_CHARS = 254;
const MAX_SUBJECT_CHARS = 300;
const MAX_TEXT_CHARS = 20_000;

export interface OutboxMessage {
  /** The cartridge's own id for this message, given back with its result. */
  id: string;
  to: string;
  subject: string;
  text: string;
  /** Who it is for, in the cartridge's words (a company name). Shown, never sent. */
  label?: string;
}

/** `waiting` and `sending` are passing states; the five others are final. */
export type OutboxStatus = 'waiting' | 'sending' | 'sent' | 'refused' | 'failed' | 'unknown' | 'skipped';
export type OutboxEnd = 'done' | 'stopped' | 'unknown' | 'cancelled';
export type BatchError = 'BAD_BATCH' | 'TOO_MANY_MESSAGES' | 'BAD_MESSAGE' | 'DUPLICATE_ID' | 'DUPLICATE_RECIPIENT';

const ADDRESS_RE = /^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+\.[^\s@<>()[\],;:"\\]+$/;

/**
 * A cartridge's payload → the messages the host will show. Anything off is a
 * refusal of the WHOLE batch, never a message quietly dropped: the person
 * must see exactly what the cartridge meant to send. Two messages to one
 * address are refused (a prospect is never written to twice by one click).
 */
export function normalizeBatch(raw: unknown): { ok: true; messages: OutboxMessage[] } | { ok: false; error: BatchError } {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: 'BAD_BATCH' };
  if (raw.length > OUTBOX_MAX_MESSAGES) return { ok: false, error: 'TOO_MANY_MESSAGES' };
  const ids = new Set<string>();
  const recipients = new Set<string>();
  const messages: OutboxMessage[] = [];
  for (const item of raw) {
    const m = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const id = typeof m.id === 'string' ? m.id.trim() : '';
    const to = typeof m.to === 'string' ? m.to.trim().toLowerCase() : '';
    const subject = typeof m.subject === 'string' ? m.subject.replace(/[\r\n]+/g, ' ').trim() : '';
    const text = typeof m.text === 'string' ? m.text : '';
    if (!id || id.length > MAX_ID_CHARS || !ADDRESS_RE.test(to) || to.length > MAX_ADDRESS_CHARS
      || !subject || subject.length > MAX_SUBJECT_CHARS || !text.trim() || text.length > MAX_TEXT_CHARS) {
      return { ok: false, error: 'BAD_MESSAGE' };
    }
    if (ids.has(id)) return { ok: false, error: 'DUPLICATE_ID' };
    if (recipients.has(to)) return { ok: false, error: 'DUPLICATE_RECIPIENT' };
    ids.add(id);
    recipients.add(to);
    const label = typeof m.label === 'string' && m.label.trim() ? m.label.trim().slice(0, MAX_LABEL_CHARS) : undefined;
    messages.push({ id, to, subject, text, ...(label ? { label } : {}) });
  }
  return { ok: true, messages };
}

export interface OutboxBatch {
  id: string;
  pluginId: string;
  /** The app's display name, for the dialog's title. */
  appName: string;
  /** The address the messages leave from. */
  account: string;
  messages: OutboxMessage[];
  status: Record<string, OutboxStatus>;
  /** A mail code per message that failed. */
  errors: Record<string, string>;
  phase: 'asking' | 'approved' | 'ended';
  end?: OutboxEnd;
}

/**
 * The one function that sends, registered by the dialog. `unknown` = no answer
 * in time: it may have gone. `pluginId` is the app the batch came from, so a
 * message that left is written down for that app (what later bounds its
 * question about answers).
 */
export type SendOne = (m: OutboxMessage, pluginId: string) => Promise<{ status: 'sent' | 'refused' | 'failed' | 'unknown'; error?: string }>;

export type NextResult =
  | { done: false; id: string; status: 'sent' | 'refused' | 'failed' | 'unknown'; error?: string; remaining: number }
  | { done: true; reason: OutboxEnd };

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** One batch at a time for the whole host, its states, and the pump that sends one message per call. */
export class OutboxStore {
  private batch: OutboxBatch | null = null;
  private sender: SendOne | null = null;
  private listeners = new Set<() => void>();
  private lastSendAt = 0;
  private inFlight = false;
  private seq = 0;

  constructor(private readonly now: () => number = () => Date.now(), private readonly sleep: (ms: number) => Promise<void> = pause) {}

  current(): OutboxBatch | null {
    return this.batch;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /** The dialog gives its sending function while it is mounted, and takes it back when it leaves. */
  setSender(fn: SendOne | null): void {
    this.sender = fn;
  }

  private change(next: OutboxBatch | null): void {
    this.batch = next;
    this.listeners.forEach((fn) => fn());
  }

  /** A new batch, waiting for the person. Refused while another one is on screen. */
  open(pluginId: string, appName: string, account: string, messages: OutboxMessage[]): { ok: true; batch: OutboxBatch } | { ok: false; error: 'BUSY' } {
    if (this.batch) return { ok: false, error: 'BUSY' };
    const batch: OutboxBatch = {
      id: `ob-${this.now().toString(36)}-${++this.seq}`,
      pluginId, appName, account,
      messages: messages.map((m) => ({ ...m })),
      status: Object.fromEntries(messages.map((m) => [m.id, 'waiting' as const])),
      errors: {},
      phase: 'asking',
    };
    this.change(batch);
    return { ok: true, batch };
  }

  /** ⛔ Called by the dialog's confirmation click and by nothing else. */
  approve(): void {
    if (this.batch?.phase === 'asking') this.change({ ...this.batch, phase: 'approved' });
  }

  private endWith(end: OutboxEnd): void {
    const b = this.batch;
    if (!b || b.phase === 'ended') return;
    const status = { ...b.status };
    for (const m of b.messages) if (status[m.id] === 'waiting') status[m.id] = 'skipped';
    this.change({ ...b, status, phase: 'ended', end });
  }

  /** The person said no before anything left. */
  cancel(): void {
    if (this.batch?.phase === 'asking') this.endWith('cancelled');
  }

  /** The person stops an approved batch: what has not left stays here. */
  stop(): void {
    if (this.batch?.phase === 'approved') this.endWith('stopped');
  }

  /** The dialog is closed. A batch still running is stopped first: nothing is sent behind a closed dialog. */
  close(): void {
    if (!this.batch) return;
    if (this.batch.phase === 'asking') this.endWith('cancelled');
    else if (this.batch.phase === 'approved') this.endWith('stopped');
    if (!this.inFlight) this.change(null);
  }

  /**
   * Sends the next approved message and answers its result. Only the cartridge
   * that opened the batch may pull it, and only after the approval.
   */
  async next(batchId: string, pluginId: string): Promise<NextResult> {
    const b = this.batch;
    if (!b || b.id !== batchId || b.pluginId !== pluginId) throw new Error('NO_BATCH');
    if (b.phase === 'asking') throw new Error('NOT_APPROVED');
    if (b.phase === 'ended') return { done: true, reason: b.end ?? 'done' };
    if (this.inFlight) throw new Error('BUSY');
    const message = b.messages.find((m) => b.status[m.id] === 'waiting');
    if (!message) {
      this.endWith('done');
      return { done: true, reason: 'done' };
    }
    this.inFlight = true;
    try {
      const wait = this.lastSendAt + OUTBOX_MIN_GAP_MS - this.now();
      if (wait > 0) await this.sleep(wait);
      // The person may have stopped during the pause: this one does not leave.
      const live = this.batch;
      if (!live || live.id !== batchId || live.phase !== 'approved') return { done: true, reason: live?.end ?? 'stopped' };
      this.change({ ...live, status: { ...live.status, [message.id]: 'sending' } });
      const sender = this.sender;
      const result = sender ? await sender(message, live.pluginId) : { status: 'failed' as const, error: 'NO_HOST' };
      this.lastSendAt = this.now();
      const after = this.batch;
      if (after && after.id === batchId) {
        this.change({
          ...after,
          status: { ...after.status, [message.id]: result.status },
          errors: result.error ? { ...after.errors, [message.id]: result.error } : after.errors,
        });
        // No answer in time: it may have gone. Nothing else leaves on a doubt.
        if (result.status === 'unknown') this.endWith('unknown');
      }
      const now = this.batch;
      const remaining = now && now.id === batchId ? now.messages.filter((m) => now.status[m.id] === 'waiting').length : 0;
      return { done: false, id: message.id, status: result.status, ...(result.error ? { error: result.error } : {}), remaining };
    } finally {
      this.inFlight = false;
    }
  }
}

/** The host's single outbox. */
export const outboxStore = new OutboxStore();

/** What the dialog answers to a batch handed in: approved with its id, or the reason it is not. */
export type OutboxAnswer = { approved: true; batchId: string } | { approved: false; reason: 'CANCELLED' | 'BUSY' | 'NO_HOST' };

export interface OutboxRequestDetail {
  pluginId: string;
  appName: string;
  account: string;
  messages: OutboxMessage[];
  /** Called exactly once by the host. */
  settle: (answer: OutboxAnswer) => void;
  /** Set by the dialog that took the request; false = no dialog mounted. */
  heard: boolean;
}

/** Hands a batch to the host's dialog; resolves when the person approved or refused it. */
export function requestOutbox(req: Omit<OutboxRequestDetail, 'settle' | 'heard'>): Promise<OutboxAnswer> {
  return new Promise((resolve) => {
    let settled = false;
    const detail: OutboxRequestDetail = {
      ...req,
      heard: false,
      settle: (answer) => {
        if (settled) return;
        settled = true;
        resolve(answer);
      },
    };
    window.dispatchEvent(new CustomEvent<OutboxRequestDetail>(CARTRIDGE_MAIL_EVENT, { detail }));
    if (!detail.heard) detail.settle({ approved: false, reason: 'NO_HOST' });
  });
}
