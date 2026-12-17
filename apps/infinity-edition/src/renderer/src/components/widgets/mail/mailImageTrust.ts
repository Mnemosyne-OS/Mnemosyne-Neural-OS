// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mailImageTrust — the senders whose remote images the person chose to always
 * show (doc 157, « toujours pour cet expéditeur »).
 *
 * A per-person convenience in this browser's storage, never a default: the
 * list starts empty, an address enters it only by the person's tick, and the
 * Mail window offers « retirer » on every mail it applies to. Storage that
 * fails (private mode, blocked site data) reads as an empty list and says so in
 * the console: images then stay blocked, which is the safe side.
 *
 * @module widgets/mail/mailImageTrust
 */

export const IMAGE_TRUST_KEY = 'mnemo:mail:images-always';
/** A bound on the list, so a corrupted value cannot grow without end. */
const MAX_TRUSTED = 500;

/** The trusted senders, lowercased. */
export function readTrusted(): string[] {
  try {
    const raw = localStorage.getItem(IMAGE_TRUST_KEY);
    if (!raw) return [];
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((a): a is string => typeof a === 'string' && a.includes('@')).map((a) => a.toLowerCase()).slice(0, MAX_TRUSTED) : [];
  } catch (err) {
    console.warn('[Mail] trusted senders unreadable, images stay blocked:', err instanceof Error ? err.message : err);
    return [];
  }
}

/** Whether this sender's images are always shown. */
export function isTrusted(address: string | undefined | null): boolean {
  return !!address && readTrusted().includes(address.toLowerCase());
}

/** Add or remove a sender. Answers whether the choice was stored. */
export function setTrusted(address: string, on: boolean): boolean {
  const a = address.trim().toLowerCase();
  if (!a.includes('@')) return false;
  const list = readTrusted().filter((x) => x !== a);
  if (on) list.push(a);
  try {
    localStorage.setItem(IMAGE_TRUST_KEY, JSON.stringify(list.slice(-MAX_TRUSTED)));
    return true;
  } catch (err) {
    console.warn('[Mail] trusted sender not stored:', err instanceof Error ? err.message : err);
    return false;
  }
}
