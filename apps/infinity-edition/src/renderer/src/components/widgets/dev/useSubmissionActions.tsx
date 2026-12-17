// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useSubmissionActions — what the Dev desktop's app windows do with a
 * submission (doc 131): refresh from the gate, resubmit, send an update,
 * publish a linked cartridge, remove a draft. The list itself is the shared
 * `submissionsStore`; this hook only holds the window's OWN state (which form
 * is open, which notice is shown) and renders it as `overlays`, so each window
 * opens its form inside itself.
 *
 * `listed` needs the signed catalog (an app id in it = live in the store), so
 * the hook reads it once; a catalog that could not be read is SAID, and a
 * refresh then keeps the gate's own statuses instead of guessing « listed ».
 *
 * @module widgets/dev/useSubmissionActions
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { SubmitAppForm, type SubmissionInput } from '../mnemohub/SubmitAppForm';
import { RemoveConfirmModal } from '../mnemohub/RemoveConfirmModal';
import { type Submission, localRecordsOf, draftInput, groupRoles } from '../mnemohub/submissionShared';
import {
  saveDraft, sendSubmission, refreshSubmissions, resubmitSubmission, retrySubmission, removeSubmissionGroup,
} from '../mnemohub/submissionsStore';

/** Rule 9: a catalog read that never answers ends as « unreadable ». */
const CATALOG_DEADLINE_MS = 15_000;
/** Same lifetime as the Hub's notices. */
const NOTICE_MS = 5_000;

type Listed = { kind: 'loading' } | { kind: 'error' } | { kind: 'data'; ids: Set<string> };

export interface SubmissionActions {
  refreshing: boolean;
  resubmittingId: string | null;
  refresh: () => void;
  resubmit: (sub: Submission) => void;
  sendUpdate: (live: Submission) => void;
  /** Reopens the form on the group's newest local record, a draft or a failed send (an update when the app is live). */
  resumeDraft: (group: Submission[]) => void;
  /** Sends a failed card again, as it was. */
  retry: (failed: Submission) => void;
  addApp: () => void;
  publishLinked: (seed: SubmissionInput) => void;
  askRemove: (group: Submission[]) => void;
  /** The form, the removal confirmation and the notice line of this window. */
  overlays: ReactNode;
}

type Translate = ReturnType<typeof useI18n>['t'];

/** Reads the signed catalog once, unreadable at the deadline; returns the effect's cleanup. */
function readListed(setListed: (listed: Listed) => void): () => void {
  let active = true;
  const timer = setTimeout(() => { if (active) setListed({ kind: 'error' }); }, CATALOG_DEADLINE_MS);
  window.mnemo.catalog.get().then((res) => {
    if (!active) return;
    clearTimeout(timer);
    if (res.success && res.data && res.data.source !== 'empty') {
      setListed({ kind: 'data', ids: new Set(res.data.apps.map((a) => (a as { id: string }).id)) });
    } else {
      setListed({ kind: 'error' });
    }
  }, (err: unknown) => {
    console.error('[DevDesktop] could not read the catalog:', err);
    clearTimeout(timer);
    if (active) setListed({ kind: 'error' });
  });
  return () => { active = false; clearTimeout(timer); };
}

/** The notice a refused status refresh leaves. */
function refreshFailedNotice(error: string | undefined, t: Translate): string {
  return error === 'WALLET_LOCKED'
    ? t('hub.submit.walletLockedNotice')
    : `${t('hub.submit.statusRefreshFailed')} (${error ?? 'UNKNOWN'})`;
}

/** The notice a send leaves: sent, the wallet locked, or failed with its code. */
function sendNotice(r: { ok: boolean; error?: string }, t: Translate): string {
  if (r.ok) return t('hub.submit.sentNotice');
  else return r.error === 'WALLET_LOCKED' ? t('hub.submit.walletLockedNotice') : `${t('hub.submit.failedNotice')} (${r.error})`;
}

export function useSubmissionActions({ readCatalog }: { readCatalog: boolean }): SubmissionActions {
  const { t } = useI18n();
  const [listed, setListed] = useState<Listed>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [resubmittingId, setResubmittingId] = useState<string | null>(null);
  // `resumeDraftId`: the draft this form was reopened on, replaced when it is saved or sent.
  const [form, setForm] = useState<{ prefill?: SubmissionInput; seed?: SubmissionInput; resumeDraftId?: string } | null>(null);
  const [pendingRemove, setPendingRemove] = useState<Submission[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    if (!readCatalog) return;
    return readListed(setListed);
  }, [readCatalog]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    // An unread catalog = no « listed » verdict at all: what is shown stands.
    const ids = listed.kind === 'data' ? listed.ids : null;
    void refreshSubmissions(ids).then((r) => {
      if (!alive.current) return;
      setRefreshing(false);
      if (!r.ok) {
        setNotice(refreshFailedNotice(r.error, t));
      }
    });
  }, [listed, t]);

  const resubmit = useCallback((sub: Submission) => {
    setResubmittingId(sub.id);
    void resubmitSubmission(sub).then((r) => {
      if (!alive.current) return;
      setResubmittingId(null);
      setNotice(r.ok ? t('hub.submit.resubmitNotice') : `${t('hub.submit.resubmitFailed')} (${r.error ?? 'UNKNOWN'})`);
    });
  }, [t]);

  const sendUpdate = useCallback((live: Submission) => {
    setForm({ prefill: {
      path: live.path, name: live.name, appId: live.appId, category: live.category,
      icon: live.icon, description: live.description, repoUrl: live.repoUrl,
    } });
  }, []);

  const resumeDraft = useCallback((group: Submission[]) => {
    const local = localRecordsOf(group)[0];
    if (!local) return;
    // A live app takes the update form (app id locked); a new app the editable one.
    const fields = draftInput(local);
    setForm(groupRoles(group).live
      ? { prefill: fields, resumeDraftId: local.id }
      : { seed: fields, resumeDraftId: local.id });
  }, []);

  const retry = useCallback((failed: Submission) => {
    setResubmittingId(failed.id);
    setNotice(t('hub.submit.submittedNotice'));
    void retrySubmission(failed).then((r) => {
      if (!alive.current) return;
      setResubmittingId(null);
      setNotice(sendNotice(r, t));
    });
  }, [t]);

  const resumeDraftId = form?.resumeDraftId;

  const onDraftOrSubmit = useCallback((input: SubmissionInput, status: 'draft' | 'submitted') => {
    setForm(null);
    if (status !== 'submitted') {
      saveDraft(input, resumeDraftId);
      setNotice(t('hub.submit.draftNotice'));
      return;
    }
    setNotice(t('hub.submit.submittedNotice'));
    void sendSubmission(input, { replacesId: resumeDraftId }).then((r) => {
      if (!alive.current) return;
      setNotice(sendNotice(r, t));
    });
  }, [t, resumeDraftId]);

  const line = notice ?? (readCatalog && listed.kind === 'error' ? t('devDashboard.catalogUnread') : null);

  const overlays = (
    <>
      {form && (
        <SubmitAppForm
          onCancel={() => setForm(null)}
          onSubmit={onDraftOrSubmit}
          onSubmitAsync={(input) => sendSubmission(input, { replacesId: resumeDraftId })}
          prefill={form.prefill}
          seed={form.seed}
        />
      )}
      {pendingRemove && (
        <RemoveConfirmModal
          group={pendingRemove}
          t={t}
          onCancel={() => setPendingRemove(null)}
          onConfirm={(grp) => { removeSubmissionGroup(grp); setPendingRemove(null); }}
        />
      )}
      {line && (
        <div role="status" style={{
          position: 'absolute', left: 12, right: 12, bottom: 12, zIndex: 40, padding: '8px 12px', borderRadius: 8,
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', fontSize: 12,
        }}>
          {line}
        </div>
      )}
    </>
  );

  return {
    refreshing, resubmittingId, refresh, resubmit, sendUpdate, resumeDraft, retry,
    addApp: () => setForm({}),
    publishLinked: (seed) => setForm({ seed }),
    askRemove: setPendingRemove,
    overlays,
  };
}
