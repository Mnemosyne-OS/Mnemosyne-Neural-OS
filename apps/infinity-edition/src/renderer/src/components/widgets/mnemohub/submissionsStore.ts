// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * submissionsStore — the creator's submissions, ONE copy for every surface that
 * shows them: the MnemoHub widget (« My apps » tab + Dev Dashboard overlay) and
 * the Dev desktop's own dashboard window (doc 131).
 *
 * The list used to be a `useState` inside MnemohubWidget, so a second surface
 * would have read a snapshot of localStorage taken at ITS mount and then the two
 * would drift: a refresh in one window, a stale card in the other, and whichever
 * wrote last erased the other's change. Here there is one list, every write goes
 * through `updateSubmissions` (persist + notify), and a write made by another
 * renderer window (one per display) arrives through the `storage` event.
 *
 * The gate operations live here too (send, refresh, resubmit) and RETURN their
 * verdict: the surface decides what to say, the store never shows anything.
 *
 * @module widgets/mnemohub/submissionsStore
 */
import { useSyncExternalStore } from 'react';
import { type Submission, draftInput } from './submissionShared';
import type { SubmissionInput } from './SubmitAppForm';

export const SUBMISSIONS_KEY = 'mnemohub.submissions';

type Listener = () => void;
const listeners = new Set<Listener>();

/**
 * Rule 9 on the three gate calls. Each one signs a challenge and goes to the
 * network, so the ceiling is generous; without one a gate that never answered
 * left « sending… » on the card for the session.
 */
const GATE_DEADLINE_MS = 30_000;

function gate<T>(p: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('GATE_TIMEOUT')), GATE_DEADLINE_MS);
    p.then((v) => { clearTimeout(timer); resolve(v); }, (e: unknown) => { clearTimeout(timer); reject(e); });
  });
}
let current: Submission[] | null = null;

/** Where an unreadable list is set aside before anything is written over it. */
export const SUBMISSIONS_UNREADABLE_KEY = `${SUBMISSIONS_KEY}.unreadable`;

/**
 * 🎭 An unreadable list reads as empty for the session, but its bytes are
 * copied aside first: the next write would otherwise replace them, and a
 * corrupt blob silently became an empty list for good.
 */
function setAside(raw: string, why: unknown): void {
  console.error('[MnemoHub] Stored submissions unreadable, set aside:', why);
  try {
    localStorage.setItem(SUBMISSIONS_UNREADABLE_KEY, raw);
  } catch (err) {
    console.error('[MnemoHub] Could not set the unreadable submissions aside:', err);
  }
}

function readStored(): Submission[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(SUBMISSIONS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed as Submission[];
    setAside(raw, 'not an array');
    return [];
  } catch (err) {
    if (raw) setAside(raw, err);
    else console.error('[MnemoHub] Could not read the stored submissions:', err);
    return [];
  }
}

export function getSubmissions(): Submission[] {
  if (current === null) current = readStored();
  return current;
}

function emit(): void {
  for (const l of listeners) l();
}

let storageWired = false;
function wireStorage(): void {
  if (storageWired || typeof window === 'undefined') return;
  storageWired = true;
  // Another renderer window wrote the list: take its version.
  window.addEventListener('storage', (e) => {
    if (e.key !== SUBMISSIONS_KEY) return;
    current = readStored();
    emit();
  });
}

export function subscribeSubmissions(fn: Listener): () => void {
  wireStorage();
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function updateSubmissions(updater: (prev: Submission[]) => Submission[]): void {
  const next = updater(getSubmissions());
  if (next === current) return;
  current = next;
  try {
    localStorage.setItem(SUBMISSIONS_KEY, JSON.stringify(next));
  } catch (err) {
    console.error('[MnemoHub] Could not persist submissions:', err);
  }
  emit();
}

export function useSubmissions(): Submission[] {
  return useSyncExternalStore(subscribeSubmissions, getSubmissions, getSubmissions);
}

/**
 * One card per appId (live entry + in-flight update are one app), first-seen
 * order so the grid stays stable, newest record first WITHIN a group — by
 * timestamp, because gate-adopted records arrive prepended whatever their age
 * (an old rejection would masquerade as the latest word on the app).
 */
export function groupSubmissions(submissions: Submission[]): Submission[][] {
  const groups: Submission[][] = [];
  const byApp = new Map<string, Submission[]>();
  for (const s of submissions) {
    const key = s.appId || s.id; // a draft without an appId stays its own card
    const bucket = byApp.get(key);
    if (bucket) bucket.push(s);
    else { const b = [s]; byApp.set(key, b); groups.push(b); }
  }
  for (const g of groups) g.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  return groups;
}

/** Adds a local card and returns its id. */
export function addSubmission(input: SubmissionInput, status: Submission['status']): string {
  const id = crypto.randomUUID();
  const sub: Submission = { ...input, id, status, createdAt: new Date().toISOString() };
  updateSubmissions((prev) => [sub, ...prev]);
  return id;
}

/**
 * The list without the local record a resumed form or a retry replaces. Only
 * a draft or failed send of the same app that the gate never accepted goes:
 * a stale id that now names a gate record, or another app's card, removes
 * nothing.
 */
function withoutLocal(list: Submission[], id: string | undefined, appId: string): Submission[] {
  if (!id) return list;
  return list.filter((s) => !(s.id === id && (s.status === 'draft' || s.status === 'failed') && !s.serverId && s.appId === appId));
}

/** Saves a draft. The draft or failed send it was resumed from is replaced in the same write, never duplicated. */
export function saveDraft(input: SubmissionInput, replacesId?: string): string {
  const id = crypto.randomUUID();
  const sub: Submission = { ...input, id, status: 'draft', createdAt: new Date().toISOString() };
  updateSubmissions((prev) => [sub, ...withoutLocal(prev, replacesId, input.appId)]);
  return id;
}

/**
 * Signs + POSTs a new card to the gate (doc 39 §6) and reconciles it with the
 * verdict: `in_review` with the gate's id, or `failed` with the error code.
 * `replacesId`: the draft or failed send this one was resumed from. It goes
 * as soon as the new attempt is on the list, whatever the verdict: a refusal
 * leaves a failed card with the same fields, which can be retried or edited
 * in turn. So one chain of attempts is always one local card.
 */
export async function sendSubmission(input: SubmissionInput, opts: { replacesId?: string } = {}): Promise<{ ok: boolean; error?: string }> {
  const localId = crypto.randomUUID();
  const attempt: Submission = { ...input, id: localId, status: 'submitted', createdAt: new Date().toISOString() };
  updateSubmissions((prev) => [attempt, ...withoutLocal(prev, opts.replacesId, input.appId)]);
  const fail = (error: string) => {
    updateSubmissions((prev) => prev.map((s) => (s.id === localId ? { ...s, status: 'failed' as const, error } : s)));
    return { ok: false, error };
  };
  try {
    const res = await gate(window.mnemo.submissions.submit({
      appId: input.appId, name: input.name, category: input.category, icon: input.icon,
      description: input.description, repoUrl: input.repoUrl,
      tier: input.path === 'submit' ? 'premium' : 'free',
    }));
    if (res.success && res.data) {
      const serverId = res.data.id;
      updateSubmissions((prev) => prev.map((s) => (s.id === localId ? { ...s, status: 'in_review' as const, serverId } : s)));
      return { ok: true };
    }
    return fail(res.error ?? 'UNKNOWN');
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}

/** Sends a failed card again, as it was. The new attempt takes its place on the list. */
export function retrySubmission(failed: Submission): Promise<{ ok: boolean; error?: string }> {
  return sendSubmission(draftInput(failed), { replacesId: failed.id });
}

/**
 * Pulls MY submissions from the gate (one signed challenge per call) and
 * reconciles the cards. `listedIds` = the app ids in the signed catalog:
 * `listed` wins over the gate status for a SETTLED record only (an in-flight
 * update of a listed app keeps its own review status — the catalog says the
 * PREVIOUS version is live). Gate records the local mirror lost are adopted
 * back (the mirror is a cache, the gate is the record), keyed on serverId.
 *
 * 🎭 `listedIds === null` = the catalog was NOT read (still loading, or
 * unreadable). That is no verdict at all, so a settled record already shown
 * `listed` keeps it: read as an empty set, a refresh in the first seconds
 * demoted every live app to « approved » and dropped the live count to 0.
 */
export async function refreshSubmissions(listedIds: ReadonlySet<string> | null): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await gate(window.mnemo.submissions.myList());
    if (!res.success || !res.data) return { ok: false, error: res.error ?? 'UNKNOWN' };
    const records = res.data.submissions;
    const byServerId = new Map(records.map((r) => [r.id, r]));
    const statusFor = (rec: (typeof records)[number], appId: string, shown?: Submission['status']): Submission['status'] => {
      const inFlight = rec.status === 'pending' || rec.status === 'changes_requested' || rec.status === 'rejected';
      const listed = listedIds === null ? shown === 'listed' : listedIds.has(appId);
      return !inFlight && listed
        ? ('listed' as const)
        : rec.status === 'pending' ? ('in_review' as const) : rec.status;
    };
    updateSubmissions((prev) => {
      const updated = prev.map((s) => {
        const rec = s.serverId ? byServerId.get(s.serverId) : undefined;
        if (!rec) return s;
        return { ...s, status: statusFor(rec, s.appId, s.status), note: rec.note };
      });
      const tracked = new Set(prev.map((s) => s.serverId).filter(Boolean));
      const adopted: Submission[] = records
        .filter((rec) => !tracked.has(rec.id))
        .map((rec) => ({
          id: `gate-${rec.id}`,
          serverId: rec.id,
          path: rec.payload.tier === 'premium' ? ('submit' as const) : ('link' as const),
          name: rec.payload.name,
          appId: rec.payload.appId,
          category: rec.payload.category,
          icon: rec.payload.icon,
          description: rec.payload.description,
          repoUrl: rec.payload.repoUrl,
          createdAt: rec.payload.submittedAt,
          status: statusFor(rec, rec.payload.appId),
          note: rec.note,
        }));
      return adopted.length > 0 ? [...adopted, ...updated] : updated;
    });
    return { ok: true };
  } catch (err) {
    console.error('[MnemoHub] Error refreshing submission statuses:', err);
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Walks a changes_requested record back into the review queue (the gate checks ownership). */
export async function resubmitSubmission(sub: Submission): Promise<{ ok: boolean; error?: string }> {
  if (!sub.serverId) return { ok: false, error: 'NO_SERVER_ID' };
  try {
    const res = await gate(window.mnemo.submissions.resubmit(sub.serverId));
    if (!res.success) return { ok: false, error: res.error ?? 'UNKNOWN' };
    updateSubmissions((prev) => prev.map((s) => (s.id === sub.id ? { ...s, status: 'in_review' as const } : s)));
    return { ok: true };
  } catch (err) {
    console.error('[MnemoHub] Error resubmitting submission:', err);
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Drops a whole group of LOCAL records. Only draft-only groups reach this, and
 * always through the confirmation modal (publishing is permanent).
 */
export function removeSubmissionGroup(group: Submission[]): void {
  const ids = new Set(group.map((s) => s.id));
  updateSubmissions((prev) => prev.filter((s) => !ids.has(s.id)));
}

/** Tests only: forget the in-memory copy so the next read goes to localStorage. */
export function __resetSubmissionsStore(): void {
  current = null;
  listeners.clear();
}
