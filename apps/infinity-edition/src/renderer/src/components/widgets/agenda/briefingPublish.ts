// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * briefingPublish — hands the morning briefing's status to the My Day screen,
 * reads what the board already says, and hands the text to Telegram (doc 154
 * lot 3, doc 282 lot 1).
 *
 * Loaded on demand by `useMorningBriefing`, so the cockpit store stays out of
 * the canvas's boot graph (doc 110).
 *
 * Since doc 282 the briefing puts no card on the cockpit: the My Day screen
 * shows it in full. `retireBriefingCards` takes the old cards off.
 *
 * ⛔ Nothing here calls a model or a cartridge. The agents are the cards
 * already on the board; MnemoClima is its card already on the board, never an
 * action asked of the cartridge (an action can be priced, and the briefing
 * would spend it every morning without anyone asking).
 *
 * @module widgets/agenda/briefingPublish
 */
import { forgetSource, getCockpitState, pinnedCards } from '../../canvas/cockpit/cockpitStore';
import { setBriefingStatus } from './briefingStatus';
import { ASK_STATES } from '../../canvas/cockpit/cockpitModel';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import {
  BRIEFING_SOURCE_PREFIX,
  type Briefing, type ClimaCard, type MailPeek, type StoreRead, type WaitingAgent,
} from './briefingModel';

/** MnemoClima's El Niño card id (apps/mnemo-clima/src/data/card.ts). */
const CLIMA_CARD_ID = 'enso';
/**
 * `hermes send` is a cold Python start (Hermes' tool registry). Main bounds the
 * send at 30 s; the renderer waits a little longer so main's own answer
 * (a named error) arrives instead of a bare timeout.
 */
const TELEGRAM_TIMEOUT_MS = 35_000;

/** Whether a cockpit module id is MnemoClima's (the bridge's plugin id, bare or scoped). */
export function isClimaSource(sourceId: string): boolean {
  return sourceId === 'mnemo-clima' || sourceId.endsWith('/mnemo-clima');
}

/** What the board already says: agents waiting on the human, and MnemoClima's card. */
export function readBoard(): { agents: WaitingAgent[]; clima: ClimaCard | null } {
  const s = getCockpitState();
  const agents: WaitingAgent[] = [];
  for (const level of ['hud', 'plane'] as const) {
    for (const entry of pinnedCards(s, level)) {
      const st = entry.card.state;
      if (st && (ASK_STATES as readonly string[]).includes(st)) {
        agents.push({ title: entry.card.title, state: st === 'blocked' ? 'blocked' : 'waiting' });
      }
    }
  }
  let clima: ClimaCard | null = null;
  for (const [sourceId, src] of Object.entries(s.sources)) {
    if (!isClimaSource(sourceId)) continue;
    const card = src.cards.find((c) => c.id === CLIMA_CARD_ID);
    if (card?.status) clima = { status: card.status, seenAt: card.seenAt };
  }
  return { agents, clima };
}

/**
 * What the hook carries for a day: the day and its status line (doc 282 lot 1).
 *
 * Until doc 282 this was the cockpit card's payload. The card is gone (Tony,
 * 2026-12-01: he sees it and does not want to click it), and the My Day screen
 * renders the briefing itself, fresh from the stores. Only the status line of
 * what the voice and Telegram did still travels. The other arguments stay in
 * the seam the hook and its tests share. Pure.
 */
export function briefingCard(b: Briefing, _lines: string[], status: string, _more: (count: number) => string, _now: number): Record<string, unknown> {
  return { day: b.day, status };
}

/** What became of a publish. Only `refused` is tried again; `dismissed` no longer happens (no card to remove). */
export type BriefingOutcome = 'placed' | 'dismissed' | 'refused';

/** Hands today's status line to the My Day screen. Always placed: there is no card to refuse or remove. */
export function publishBriefing(day: string, card: Record<string, unknown>): BriefingOutcome {
  setBriefingStatus(day, typeof card.status === 'string' ? card.status : '');
  console.info(`[BRIEFING] status handed to the My Day screen for ${day}`);
  return 'placed';
}

/** Updates today's status line (what the voice and Telegram did). */
export function restatusBriefing(day: string, _card: Record<string, unknown>, status: string): void {
  setBriefingStatus(day, status);
}

/** A cockpit module id or pin key of a briefing card written before doc 282. */
const LEGACY_BRIEFING = new RegExp(`^${BRIEFING_SOURCE_PREFIX}[0-9]{4}-[0-9]{2}-[0-9]{2}`);

/**
 * Takes every briefing card off the cockpit, whatever its day (doc 282 lot 1).
 *
 * Cards from before the My Day screen were snapshots, kept on disk with their
 * pin: without this they would come back at every boot, and nothing publishes
 * them any more. Reads the pins as well as the sources, because a pin can
 * outlive its source on disk.
 *
 * @returns how many briefing modules were forgotten.
 */
export function retireBriefingCards(): number {
  const s = getCockpitState();
  const ids = new Set<string>();
  for (const key of [...Object.keys(s.sources), ...Object.keys(s.pins)]) {
    const m = LEGACY_BRIEFING.exec(key);
    if (m) ids.add(m[0]);
  }
  for (const id of ids) forgetSource(id);
  if (ids.size > 0) console.info(`[BRIEFING] ${ids.size} old briefing card(s) taken off the cockpit`);
  return ids.size;
}

/** Kept for the hook's seam: every day's card goes, today's included (there are no new ones). */
export function retireOldBriefings(_today: string): void {
  retireBriefingCards();
}

/**
 * Hands the text to Hermes, which sends it to its Telegram home channel.
 * Main refuses unless the gateway is ALREADY running: the briefing never
 * starts it.
 *
 * @returns null when sent, else the error code: main's own, `TIMEOUT` when
 *   the ceiling passed, `IPC_FAILED` when the bridge threw.
 */
export async function sendBriefingTelegram(text: string): Promise<string | null> {
  try {
    const res = await withIpcTimeout(window.mnemo.daily.briefingTelegram({ text }), 'daily.briefingTelegram', TELEGRAM_TIMEOUT_MS);
    if (res?.success) return null;
    return res?.error ?? 'NO_ANSWER';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[BRIEFING] Telegram send failed:', message);
    // `TIMEOUT` only for the ceiling itself (withIpcTimeout's « … timed out »):
    // a bridge that threw is another failure, with another next step.
    return message.endsWith('timed out') ? 'TIMEOUT' : 'IPC_FAILED';
  }
}

/** Main bounds the IMAP peek at 15 s; this only guards a bridge that never answers. */
const MAIL_PEEK_TIMEOUT_MS = 25_000;
/**
 * The answers that mean « no mail section »: not set up, not ticked « dans le
 * briefing », or the mail module not installed yet in this version (said in
 * Settings › Mail, never every morning as « unreadable »).
 */
const MAIL_NOT_ASKED = ['NOT_CONFIGURED', 'NOT_IN_BRIEFING', 'NO_PASSWORD', 'MAIL_LIB_MISSING'];

/**
 * The inbox for the briefing (doc 154 lot 8, doc 282 §17): the newest unread
 * mails a person wrote, through main's read-only peek, kept and refreshed by
 * main in the background so this answers at once. Null = no mail section (not set
 * up, not ticked); `unread` = it was asked and could not be read. 🚨 Only
 * the sender's NAME and the subject come back, and they are read out as text.
 */
export async function readMail(): Promise<StoreRead<MailPeek> | null> {
  try {
    const res = await withIpcTimeout(window.mnemo.mail.inboxPeek(), 'mail.inboxPeek', MAIL_PEEK_TIMEOUT_MS);
    if (res?.success && res.data) return { status: 'ready', data: { recent: res.data.recent.map((m) => ({ fromName: m.fromName, subject: m.subject })), readAt: res.data.readAt ?? null } };
    if (res?.error && MAIL_NOT_ASKED.includes(res.error)) return null;
    console.warn('[BRIEFING] inbox unreadable:', res?.error ?? 'no answer');
    return { status: 'unread' };
  } catch (err) {
    console.warn('[BRIEFING] inbox not read:', err instanceof Error ? err.message : err);
    return { status: 'unread' };
  }
}
