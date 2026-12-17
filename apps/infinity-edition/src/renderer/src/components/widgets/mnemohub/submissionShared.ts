// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * submissionShared — the creator-submission shape + status helpers, shared by
 * the MnemoHub widget's "My apps" tab and the Dev Dashboard overlay.
 *
 * Extracted so both surfaces render the exact same status label/color and metric
 * math without a runtime import cycle between MnemohubWidget and DevDashboard.
 *
 * @module widgets/mnemohub/submissionShared
 */
import type { SubmissionInput } from './SubmitAppForm';

export interface Submission extends SubmissionInput {
  id: string;
  status: 'draft' | 'submitted' | 'in_review' | 'failed' | 'approved' | 'rejected' | 'published' | 'listed' | 'changes_requested';
  createdAt: string;
  /** Gate-assigned id once the submission is acknowledged. */
  serverId?: string;
  /** Gate error code when status === 'failed'. */
  error?: string;
  /** Reviewer note pulled from the gate (rejection reason / approval note). */
  note?: string;
}

/**
 * The card anatomy of one appId group (assumed newest-first):
 *  - `live`      — the record proving the app is in the signed catalog;
 *  - `secondary` — the genuine update-in-flight: a non-listed record NEWER
 *    than the live one. An older non-listed record is settled history (e.g.
 *    a rejection superseded by a later publish — the gate keeps it forever)
 *    and must never resurface as "the update";
 *  - `primary`   — what anchors the card (live, else the newest record);
 *  - `actionable`— what the card's buttons target.
 * One definition for the three surfaces (My apps tab, Dev Dashboard, detail).
 */
export function groupRoles(group: Submission[]): {
  live?: Submission; secondary?: Submission; primary?: Submission; actionable?: Submission;
} {
  const live = group.find(s => s.status === 'listed');
  const secondary = group.find(s =>
    s !== live && s.status !== 'listed' && (!live || s.createdAt > live.createdAt));
  const primary = live ?? group[0];
  const actionable = secondary ?? primary;
  return { live, secondary, primary, actionable };
}

/**
 * The local drafts of one group, newest first: saved on this machine, never
 * sent, so the gate knows nothing of them. Field 2026-10-22 (SplitShift, the
 * first cartridge from outside): an update saved as a draft had no button of
 * its own. « Send an update » hides once an update exists, « Resubmit » is
 * for changes requested, « Remove » only for an all-draft group. The card
 * buttons read THIS list, never `actionable`: a later failed send becomes the
 * actionable record and would hide the draft again.
 */
export function draftsOf(group: readonly Submission[]): Submission[] {
  return group.filter(s => s.status === 'draft' && !s.serverId);
}

/**
 * The records the gate never accepted, newest first: drafts and failed sends.
 * They live on this machine only, so they may be resumed, replaced or removed.
 * A failed send had the same dead end as a draft (2026-10-23): no button
 * targeted it, and it hid « Send an update » too.
 */
export function localRecordsOf(group: readonly Submission[]): Submission[] {
  return group.filter(s => (s.status === 'draft' || s.status === 'failed') && !s.serverId);
}

/** The form fields of a record, to reopen the form on a draft or a failed send. */
export function draftInput(sub: Submission): SubmissionInput {
  return {
    path: sub.path, name: sub.name, appId: sub.appId, category: sub.category,
    icon: sub.icon, description: sub.description, repoUrl: sub.repoUrl,
  };
}

/**
 * Why a send failed, in words. The gate answers with codes: the ones a person
 * can act on get a sentence, the rest stay verbatim (they are diagnostic).
 */
export function submitErrorText(code: string | undefined, t: (key: string) => string): string {
  switch (code) {
    case 'no_license': return t('hub.dev.licenseGate.title');
    case 'license_check_unavailable': return t('hub.submit.licenseCheckDown');
    case 'wallet_quota': return t('hub.submit.errWalletQuota');
    case 'queue_full': return t('hub.submit.errQueueFull');
    case 'bad_payload': return t('hub.submit.errBadPayload');
    case 'WALLET_LOCKED': return t('hub.submit.walletLockedNotice');
    default: return code ?? '';
  }
}

/** Status → accent color for the dashboard card pill. */
export const SUBMISSION_STATUS_COLOR: Record<Submission['status'], string> = {
  draft: 'var(--text-muted)',
  submitted: 'var(--hub-amber)',
  in_review: 'var(--hub-amber)',
  failed: 'var(--hub-red)',
  rejected: 'var(--hub-red)',
  approved: 'var(--hub-green)',
  published: 'var(--hub-green)',
  listed: 'var(--hub-accent-2)',
  changes_requested: 'var(--hub-orange)',
};

/** Minimal translate signature — avoids coupling to the i18n hook's exact type. */
type Translate = (key: string) => string;

export function submissionStatusLabel(sub: Submission, t: Translate): string {
  switch (sub.status) {
    case 'draft': return t('hub.submit.statusDraft');
    case 'failed': return `⚠️ ${t('hub.submit.statusFailed')}`;
    case 'approved': return `✅ ${t('hub.submit.statusApproved')}`;
    case 'rejected': return `⛔ ${t('hub.submit.statusRejected')}`;
    case 'published': return `🚀 ${t('hub.submit.statusPublished')}`;
    case 'listed': return `🌍 ${t('hub.submit.statusListed')}`;
    case 'changes_requested': return `🔧 ${t('hub.submit.statusChanges')}`;
    default: return `🕓 ${t('hub.submit.statusReview')}`;
  }
}

export interface DevMetrics {
  /** Distinct apps (one per appId group). */
  apps: number;
  /** Groups with a record live in the signed catalog. */
  live: number;
  /** Groups with a submission currently in the review queue. */
  inReview: number;
  /** Groups the validator asked to fix — need the dev's attention. */
  changes: number;
  /** Groups that never left the local draft stage. */
  drafts: number;
}

/**
 * Roll a list of appId-grouped submissions into headline counters. A single app
 * can count in several buckets (e.g. a LIVE app whose update is in review counts
 * in both `live` and `inReview`) — that is intentional, each counter answers its
 * own question rather than partitioning the apps.
 */
export function computeDevMetrics(groups: Submission[][]): DevMetrics {
  let live = 0, inReview = 0, changes = 0, drafts = 0;
  for (const group of groups) {
    const statuses = group.map(s => s.status);
    if (statuses.includes('listed')) live++;
    if (statuses.includes('changes_requested')) changes++;
    if (statuses.some(s => s === 'submitted' || s === 'in_review')) inReview++;
    if (statuses.every(s => s === 'draft')) drafts++;
  }
  return { apps: groups.length, live, inReview, changes, drafts };
}
