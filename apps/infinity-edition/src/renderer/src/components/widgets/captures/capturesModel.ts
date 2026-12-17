// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * capturesModel.ts — the pure part of the Captures window (doc 220 §8).
 *
 * @module widgets/captures/capturesModel
 */
import type { CaptureRecord, CaptureStatus } from '../../../../../shared/types/captures/captureStore';

/** A capture as the window reads it: the record, and the folder its files are in. */
export type CaptureItem = CaptureRecord & { dir: string };
/** The status chips of the window: one status, or all. */
export type StatusFilter = 'all' | CaptureStatus;

/**
 * Why the rewind stopped by itself, as an i18n key end: the screen locked,
 * the machine slept, the app quit, or the recorder could not keep frames.
 */
export function rewindWhy(code: string): 'locked' | 'suspended' | 'quit' | 'recorder' {
  if (code === 'LOCKED') return 'locked';
  if (code === 'SUSPENDED') return 'suspended';
  if (code === 'QUIT') return 'quit';
  return 'recorder';
}

/** Tiles in the burst (far view): a 4×3 sheet reads from afar, more turns into noise. */
export const BURST_MAX = 12;

/** The picture a tile shows: the marked one when there is one. */
export function picturePath(c: Pick<CaptureItem, 'dir' | 'id' | 'hasMarked'>, marked = true): string {
  const sep = c.dir.includes('\\') ? '\\' : '/';
  return `${c.dir}${sep}${c.id}${marked && c.hasMarked ? '.marked.png' : '.png'}`;
}

/**
 * The name a folder shows. The default folder is created as `inbox` by the
 * app, not typed by the person, so it reads in the person's language; any
 * folder the person named keeps the name they typed.
 */
export function folderLabel(f: { slug: string; label: string }, inboxWord: string): string {
  return f.slug === 'inbox' && f.label === 'inbox' ? inboxWord : f.label;
}

export function filterCaptures(items: readonly CaptureItem[], folder: string | null, status: StatusFilter): CaptureItem[] {
  return items.filter((c) => (folder === null || c.folder === folder) && (status === 'all' || c.status === status));
}

/** What a tile says in one line: the title, else the first comment, else the note. */
export function headlineOf(c: Pick<CaptureRecord, 'title' | 'note' | 'marks'>): string {
  const first = [c.title, ...c.marks.map((m) => m.comment), c.note].map((s) => s.trim()).find(Boolean) ?? '';
  return first.split('\n')[0]?.slice(0, 120) ?? '';
}

/**
 * The burst of the far view: the latest captures, newest first, at most
 * `max`, and how many nobody has opened yet.
 */
export function burstOf(items: readonly CaptureItem[], max: number): { tiles: CaptureItem[]; fresh: number; total: number } {
  const sorted = [...items].sort((a, b) => b.createdAt - a.createdAt);
  return { tiles: sorted.slice(0, max), fresh: items.filter((c) => c.status === 'new').length, total: items.length };
}

/** `14:32` today, `10/11 14:32` another day: the person's own clock. */
export function whenOf(at: number, now = Date.now(), locale?: string): string {
  const d = new Date(at);
  const n = new Date(now);
  const time = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  return sameDay ? time : `${d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })} ${time}`;
}
