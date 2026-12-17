// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VerificationPanel — the verified-answer mode's verdict under one answer (doc 129 lot 4).
 *
 * Every sentence it can show is decided in `verificationModel.ts`. What this file
 * adds is the shape: one summary line, then the flagged claims in answer order,
 * ⚠️ drawn as visibly as ❌ (half the planted errors came back "partial"), then the
 * supported ones behind a disclosure, each with the exact quote that carries it.
 * The words never say "true": a claim is in the memory, or it is not.
 *
 * @module chat/VerificationPanel
 */
import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Download } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import type { MessageVerification } from './chatTypes';
import { viewVerification, summaryOf, plainClaim } from './verificationModel';
import { buildVerifiedExport, exportFileName } from './verificationExport';
import type { CheckedClaim } from '../../../../../shared/types/retrieval/answerVerifier';

const MARK: Record<'supported' | 'partial' | 'unsupported', { icon: string; color: string }> = {
  supported: { icon: '✓', color: 'var(--accent-success-text)' },
  partial: { icon: '⚠', color: 'var(--accent-warning-text)' },
  unsupported: { icon: '✕', color: 'var(--accent-danger-text)' },
};

const plain = plainClaim;

/**
 * The codes main and the checker can return, each with a sentence (verifier pass,
 * 2026-09-27: "(VERIFY_FAILED)" and "(claims-not-in-answer)" were printed raw). A
 * code with no sentence is shown as is, never hidden.
 */
const KNOWN_WHY = new Set([
  'VERIFY_TIMEOUT', 'VERIFY_FAILED', 'VERIFY_TURN_UNKNOWN', 'BAD_REQUEST',
  'unparseable', 'cut-off', 'no-claims-field', 'empty-answer', 'no-sources', 'claims-not-in-answer',
]);

interface Props {
  verification: MessageVerification;
  /** The answer as shown, and the question it replies to — for the exported proof. */
  answer?: string;
  question?: string;
  /** Show the supported claims with their quotes from the start (the side panel). */
  defaultOpen?: boolean;
}

type Translate = ReturnType<typeof useI18n>['t'];
type View = NonNullable<ReturnType<typeof viewVerification>>;

/** A code as a sentence; a code with no sentence is shown as is, never hidden. */
function whyOf(code: string, t: Translate): string {
  return KNOWN_WHY.has(code) ? t(`chat.verifyWhy.${code}`) : t('chat.verifyWhy.other', { code });
}

/** The states said in one line (pending, interrupted, failed, unverified, nothing to check); null for a verdict. */
function oneLineOf(view: View, t: Translate): string | null {
  switch (view.kind) {
    case 'pending': return t('chat.verifyPending', { seconds: view.elapsedS });
    case 'interrupted': return t('chat.verifyInterrupted');
    case 'failed': return t('chat.verifyNotVerified', { why: whyOf(view.code, t) }) + (view.detail ? ` (${view.detail})` : '');
    case 'unverified': return t('chat.verifyNotVerified', { why: whyOf(view.reason, t) });
    case 'nothing-to-check': return t('chat.verifyNothingToCheck');
    default: return null;
  }
}

/** The summary's colour: all carried, none carried, or some. */
function summaryColorOf(kind: View['kind']): string {
  return kind === 'all-supported' ? MARK.supported.color
    : kind === 'nothing-supported' ? MARK.unsupported.color
    : MARK.partial.color;
}

/** Writing a small text file: 15 s is generous, and the dialog before it has no deadline. */
const EXPORT_WRITE_TIMEOUT_MS = 15_000;

type ExportState = { kind: 'idle' } | { kind: 'busy' } | { kind: 'done'; path: string } | { kind: 'error'; error: string };

/**
 * The verdict of one checked answer under the chat reply: the claims, their
 * proofs, and the Markdown export. Renders nothing for an answer never checked.
 */
export function VerificationPanel({ verification, answer = '', question = '', defaultOpen = false }: Props): JSX.Element | null {
  const { t } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(defaultOpen);
  const [exportState, setExportState] = useState<ExportState>({ kind: 'idle' });

  // The clock runs only while the check runs: one tick a second, stopped after.
  const pending = verification.status === 'pending';
  useEffect(() => {
    if (!pending) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [pending]);

  const view = viewVerification(verification, pending ? now : Date.now());
  if (!view) return null;

  const line = (text: string, color = 'var(--text-muted)') => (
    <div data-testid="chat-verification" style={{ marginTop: 8, fontSize: 11, lineHeight: 1.4, color }}>
      {text}
    </div>
  );

  const oneLine = oneLineOf(view, t);
  if (oneLine !== null) return line(oneLine);
  // Past the one-line states, the view is a verdict with its claims.
  const verdict = view as Extract<View, { claims: CheckedClaim[] }>;

  const flagged = verdict.claims.filter((c) => c.verdict === 'partial' || c.verdict === 'unsupported');
  const supported = verdict.claims.filter((c) => c.verdict === 'supported');
  const summary = summaryOf(verdict, t);
  const summaryColor = summaryColorOf(verdict.kind);

  // Short on purpose (Tony, 27/09: « supprime moi tout ça, optimise »): the icon says
  // the verdict; the only line added is what a partial claim is missing.
  const reasonOf = (c: CheckedClaim): string | null =>
    c.verdict === 'partial' && c.missing ? t('chat.verifyMissing', { missing: c.missing }) : null;

  const labels = verification.status === 'done' ? verification.sourceLabels ?? {} : {};
  const kinds = verification.status === 'done' ? verification.sourceKinds ?? {} : {};
  // A manual page is named as the manual, never by a memory-like tag.
  const labelOf = (id: string | null): string =>
    (!id ? '' : kinds[id] === 'manual' ? t('chat.verifyManualSource') : labels[id] ?? id);

  /** Save dialog (no deadline: the person is choosing), then a bounded write. */
  const exportProof = async (): Promise<void> => {
    const md = buildVerifiedExport({ question, answer, verification, t, now: Date.now() });
    if (!md) return;
    setExportState({ kind: 'busy' });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const path = await window.mnemo.dialog.showSaveDialog({
        defaultPath: exportFileName(Date.now()),
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      });
      // Cancelled: nothing written, nothing to say.
      if (!path) { setExportState({ kind: 'idle' }); return; }
      const net = new Promise<{ success: false; error: string }>((resolve) => {
        timer = setTimeout(() => resolve({ success: false, error: 'TIMEOUT' }), EXPORT_WRITE_TIMEOUT_MS);
      });
      const r = await Promise.race([window.mnemo.dialog.writeFile(path, md), net]);
      setExportState(r.success ? { kind: 'done', path } : { kind: 'error', error: r.error ?? 'UNKNOWN' });
    } catch (err) {
      console.error('[VERIFY] export failed:', err);
      setExportState({ kind: 'error', error: err instanceof Error ? err.message : String(err) });
    } finally {
      // Cleared on every path: a write that threw used to leave the 15 s timer running.
      if (timer) clearTimeout(timer);
    }
  };
  const chipStyle = {
    display: 'inline-flex', alignItems: 'center', gap: 5,
    padding: '3px 9px', borderRadius: 6,
    border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
    color: 'var(--text-secondary)', fontSize: 11, lineHeight: 1.4,
    cursor: 'pointer', textAlign: 'left',
  } as const;

  const row = (c: CheckedClaim) => {
    // An overruled proof is UNPROVEN, not absent (field 2026-09-27: a true claim,
    // extractVisualSubject(), was drawn ✕ because the checker misquoted its source).
    const m = c.downgraded ? MARK.partial : MARK[c.verdict as 'supported' | 'partial' | 'unsupported'];
    const reason = c.verdict === 'supported' ? null : reasonOf(c);
    return (
      <li key={`${c.start}-${c.end}`} style={{ display: 'flex', gap: 6, alignItems: 'baseline', marginTop: 4 }}>
        <span aria-hidden="true" style={{ color: m.color, fontWeight: 700, flexShrink: 0 }}>{m.icon}</span>
        <span>
          <span style={{ color: 'var(--text-secondary)' }}>{plain(c.claim)}</span>
          {reason && <span style={{ display: 'block', color: m.color }}>{reason}</span>}
          {c.quote && (
            <span style={{ display: 'block', color: 'var(--text-muted)', fontStyle: 'italic' }}>
              {t('chat.verifyQuote', { source: labelOf(c.sourceId), quote: plain(c.quote) })}
            </span>
          )}
        </span>
      </li>
    );
  };

  return (
    <div data-testid="chat-verification" style={{ marginTop: 8, fontSize: 11, lineHeight: 1.45 }}>
      <div style={{ color: summaryColor, fontWeight: 600 }}>{summary}</div>
      {verdict.unchecked > 0 && (
        <div style={{ color: 'var(--text-muted)' }}>{t('chat.verifyUnchecked', { n: verdict.unchecked })}</div>
      )}
      {flagged.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{flagged.map(row)}</ul>
      )}
      {/* Two small buttons on one row, left-aligned. Field 2026-09-27: underlined text
          links, centred by the button default, read as stray text, not as controls. */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
        {supported.length > 0 && (
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} style={chipStyle}>
            {open ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
            {open ? t('chat.verifyHideProofs') : t('chat.verifyShowProofs', { n: supported.length })}
          </button>
        )}
        <button
          type="button"
          onClick={() => { void exportProof(); }}
          disabled={exportState.kind === 'busy'}
          style={{ ...chipStyle, opacity: exportState.kind === 'busy' ? 0.5 : 1, cursor: exportState.kind === 'busy' ? 'default' : 'pointer' }}
        >
          <Download size={12} aria-hidden="true" />
          {t('chat.verifyExport')}
        </button>
      </div>
      {open && supported.length > 0 && <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>{supported.map(row)}</ul>}
      {exportState.kind === 'done' && <div style={{ color: 'var(--text-muted)' }}>{t('chat.verifyExportDone', { path: exportState.path })}</div>}
      {exportState.kind === 'error' && <div style={{ color: MARK.unsupported.color }}>{t('chat.verifyExportFailed', { error: exportState.error })}</div>}
    </div>
  );
}
