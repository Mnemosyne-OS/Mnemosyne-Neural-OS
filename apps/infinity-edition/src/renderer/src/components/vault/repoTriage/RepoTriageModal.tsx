// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RepoTriageModal — the split a git repo folder is offered before anything of
 * it is ingested (doc 204 §3.5). House HUD (skill style-cartouche).
 *
 * Three tiles (Docs, Code, Git history), each with its count and its vault
 * name; green = kept. Code lists its languages; one DocWatch does not read is
 * grey and says so. Three answers: create the vaults, all in one vault (the
 * door's ordinary path), cancel. Escape and a click outside = cancel.
 *
 * @module components/vault/repoTriage/RepoTriageModal
 */
import { useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../i18n/useI18n';
import {
  buildReclassifyPlan, buildRepoSplitPlan, canOfferGit, defaultRepoSplitChoice, isReadableLanguage, reclassifyProblem, repoSplitProblem,
  type RepoChildKey, type RepoSplitChoice,
} from '../../../lib/repoSplitPlan';
import { applyRepoSplit, type AppliedRepoSplit } from '../../../lib/applyRepoSplit';
import { applyVaultReclassify, type AppliedVaultReclassify } from '../../../lib/applyVaultReclassify';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import type { RepoTriageState } from './useRepoTriage';
import './repoTriage.css';

/**
 * [RECLASSIFY] Doc 204 §8: the modal on a vault that already ingested the whole
 * repo. Docs stay in that vault; Code and Git leave for children under it.
 */
export interface ReclassifyContext {
  vault: { id: string; absolutePath: string; displayName: string };
  targetPath: string;
  targetExtensions: string[];
  onReclassified: (applied: AppliedVaultReclassify) => void;
}

interface Props {
  state: RepoTriageState;
  under?: { id: string; absolutePath: string };
  /** A vault just created for this folder: the parent itself, no name field. */
  into?: { id: string; absolutePath: string; name: string };
  onSplit: (applied: AppliedRepoSplit) => void;
  onOrdinary: () => void;
  onCancel: () => void;
  reclassify?: ReclassifyContext;
}

/** Problems the modal names, with their locale keys. */
const KNOWN_ERRORS = new Set(['NO_CHILD', 'NAME_EMPTY', 'NAME_DUPLICATE', 'NAME_TAKEN', 'TARGET_OVERLAP']);

/** What the dry run said would leave the old vault. */
interface Leaving { code: number; commits: number; deletedKept: number }

function CloseIcon(): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M2 2 L12 12 M12 2 L2 12" stroke="currentColor" strokeWidth="1.5" fill="none" />
    </svg>
  );
}

/**
 * The triage window: split a repo before ingestion, or (with `reclassify`)
 * split a vault that already ingested it. Nothing is written before the person
 * answers; the reclassify mode shows a dry run before Confirm.
 */
export default function RepoTriageModal({ state, under, into, onSplit, onOrdinary, onCancel, reclassify }: Props): JSX.Element {
  const { t } = useI18n();
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  /** [RECLASSIFY] Set once the dry run answered: the confirmation step. */
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const analysis = state.phase === 'ready' ? state.analysis : null;
  const [choice, setChoice] = useState<RepoSplitChoice | null>(() => (analysis
    ? defaultRepoSplitChoice(analysis, { docs: t('repoTriage.docs'), code: t('repoTriage.code'), git: t('repoTriage.git') })
    : null));

  // [RECLASSIFY] Counts read for one choice say nothing about another: any change re-asks.
  useEffect(() => { setLeaving(null); }, [choice]);

  useEffect(() => {
    if (analysis && !choice) {
      setChoice(defaultRepoSplitChoice(analysis, { docs: t('repoTriage.docs'), code: t('repoTriage.code'), git: t('repoTriage.git') }));
    }
  }, [analysis, choice, t]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !applying) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [applying, onCancel]);

  const problem = analysis && choice
    ? (reclassify ? reclassifyProblem(analysis, choice) : repoSplitProblem(analysis, choice))
    : null;

  /** [RECLASSIFY] Step 1: count what would leave the old vault; nothing written. */
  const previewReclassify = async () => {
    if (!analysis || !choice || !reclassify || problem || applying) return;
    setApplying(true);
    setApplyError(null);
    try {
      const plan = buildReclassifyPlan(state.folder, analysis, choice, reclassify.targetExtensions);
      const res = await withIpcTimeout(window.mnemo.vault.reclassifyRepo({
        vaultDir: reclassify.vault.absolutePath, targetPath: reclassify.targetPath,
        keepExtensions: plan.keepExtensions, forgetExtensions: plan.forgetExtensions,
        removeGit: plan.removeGit, dryRun: true,
      }), 'vault.reclassifyRepo');
      if (!res?.success) throw new Error(res?.error ?? 'dry run failed');
      setLeaving({ code: res.data?.codeSources ?? 0, commits: res.data?.gitCommits ?? 0, deletedKept: res.data?.deletedKept ?? 0 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[RECLASSIFY] dry run refused:', msg);
      setApplyError(msg);
    } finally {
      setApplying(false);
    }
  };

  /** [RECLASSIFY] Step 2, after the person read the counts: apply. */
  const confirmReclassify = async () => {
    if (!analysis || !choice || !reclassify || applying) return;
    setApplying(true);
    setApplyError(null);
    try {
      const plan = buildReclassifyPlan(state.folder, analysis, choice, reclassify.targetExtensions);
      reclassify.onReclassified(await applyVaultReclassify({
        plan, vault: { id: reclassify.vault.id, absolutePath: reclassify.vault.absolutePath }, targetPath: reclassify.targetPath,
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[RECLASSIFY] refused:', msg);
      setApplyError(msg);
      setApplying(false);
    }
  };

  const header = useMemo(() => headerOf(t, analysis), [analysis, t]);

  const toggle = (key: RepoChildKey) => {
    if (!choice || applying) return;
    setApplyError(null);
    setChoice({ ...choice, [key]: { ...choice[key], on: !choice[key].on } });
  };
  const rename = (key: RepoChildKey, name: string) => {
    if (!choice) return;
    setApplyError(null);
    setChoice({ ...choice, [key]: { ...choice[key], name } });
  };
  const toggleLanguage = (language: string) => {
    if (!choice || applying) return;
    const kept = choice.code.languages.includes(language)
      ? choice.code.languages.filter(l => l !== language)
      : [...choice.code.languages, language];
    setChoice({ ...choice, code: { ...choice.code, languages: kept } });
  };

  const create = async () => {
    if (!analysis || !choice || problem || applying) return;
    setApplying(true);
    setApplyError(null);
    try {
      const plan = buildRepoSplitPlan(state.folder, analysis, choice);
      onSplit(await applyRepoSplit({ plan, under, into }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[REPO-TRIAGE] split refused:', msg);
      setApplyError(msg);
      setApplying(false);
    }
  };

  const errorLine = (code: string): string => (KNOWN_ERRORS.has(code)
    ? t(`repoTriage.problem.${code}`, { name: choice?.parentName ?? '' })
    : t('repoTriage.applyFailed', { error: code }));

  const tileKeys = (key: RepoChildKey, disabled: boolean) => ({
    onClick: () => { if (!disabled) toggle(key); },
    onKeyDown: (e: KeyboardEvent) => {
      if (disabled || e.target !== e.currentTarget) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(key); }
    },
  });

  const tile = (key: RepoChildKey, index: string, count: string, disabledReason: string | null, extra?: JSX.Element) => {
    const on = !!choice?.[key].on && !disabledReason;
    return (
      <div
        key={key}
        role="checkbox"
        aria-checked={on}
        aria-disabled={!!disabledReason}
        aria-label={t(`repoTriage.${key}`)}
        tabIndex={disabledReason ? -1 : 0}
        className={`hud chip-tile rt-tile${on ? ' chosen' : ''}${disabledReason ? ' rt-off' : ''}`}
        data-testid={`repo-tile-${key}`}
        {...tileKeys(key, !!disabledReason)}
      >
        <div className="rt-tile-head">
          <span className="lab">{index} · {t(`repoTriage.${key}`)}</span>
          <span className="rt-count">{count}</span>
        </div>
        {disabledReason ? <span className="lab rt-reason">{disabledReason}</span> : (
          <input
            aria-label={t('repoTriage.vaultName', { name: t(`repoTriage.${key}`) })}
            value={choice?.[key].name ?? ''}
            disabled={!on || applying}
            onClick={e => e.stopPropagation()}
            onKeyDown={e => e.stopPropagation()}
            onChange={e => rename(key, e.target.value)}
          />
        )}
        {extra}
      </div>
    );
  };

  /** A walk stopped at its cap counts a floor: every number says so (review T3). */
  const atLeast = (n: number): string => (analysis?.truncated ? `${n}+` : String(n));

  const view: TriageView = {
    t, state, analysis, choice, setChoice, applying, applyError, setApplyError, leaving, setLeaving, problem, reclassify, into, onCancel,
    onOrdinary, toggleLanguage, tile, atLeast, errorLine, previewReclassify, confirmReclassify, create,
  };
  const body = bodyOf(view);
  const actions = actionsOf(view);

  const stop = (e: MouseEvent) => e.stopPropagation();

  return createPortal(
    // The click stops here: a portal bubbles React clicks to the door that hosts it.
    <div className="rt-overlay" onClick={e => { e.stopPropagation(); if (!applying) onCancel(); }} data-testid="repo-triage-overlay">
      <div className="rt-root hud-root hud" role="dialog" aria-modal="true" aria-label={t('repoTriage.title')} onClick={stop}>
        <div className="rt-head">
          <span className="lab rt-title">{header}</span>
          <button type="button" className="icon-btn" aria-label={t('repoTriage.close')} title={t('repoTriage.close')} disabled={applying} onClick={onCancel}>
            <CloseIcon />
          </button>
        </div>
        {body}
        <div className="rt-actions">{actions}</div>
      </div>
    </div>,
    document.body,
  );
}

type Translate = ReturnType<typeof useI18n>['t'];
type Analysis = Extract<RepoTriageState, { phase: 'ready' }>['analysis'];

/** Everything the body and the answers read. */
interface TriageView {
  t: Translate;
  state: RepoTriageState;
  analysis: Analysis | null;
  choice: RepoSplitChoice | null;
  setChoice: (c: RepoSplitChoice) => void;
  applying: boolean;
  applyError: string | null;
  setApplyError: (v: string | null) => void;
  leaving: Leaving | null;
  setLeaving: (v: Leaving | null) => void;
  problem: ReturnType<typeof repoSplitProblem>;
  reclassify: ReclassifyContext | undefined;
  into: Props['into'];
  onCancel: () => void;
  onOrdinary: () => void;
  toggleLanguage: (language: string) => void;
  tile: (key: RepoChildKey, index: string, count: string, disabledReason: string | null, extra?: JSX.Element) => JSX.Element;
  atLeast: (n: number) => string;
  errorLine: (code: string) => string;
  previewReclassify: () => Promise<void>;
  confirmReclassify: () => Promise<void>;
  create: () => Promise<void>;
}

/** The header line: the title, then the repo, its files and its commits once read. */
function headerOf(t: Translate, analysis: Analysis | null): string {
  if (!analysis) return t('repoTriage.title').toUpperCase();
  const files = analysis.truncated
    ? t('repoTriage.filesAtLeast', { count: analysis.totalFiles })
    : t('repoTriage.files', { count: analysis.totalFiles });
  const commits = analysis.commits === null
    ? t('repoTriage.commitsUnknown')
    : t('repoTriage.commits', { count: analysis.commits });
  return [t('repoTriage.title'), analysis.name, files, commits].join(' · ').toUpperCase();
}

/** The body of each phase: the reading, the failure, or the tiles. */
function bodyOf(view: TriageView): JSX.Element {
  const { t, state, analysis, choice } = view;
  let body: JSX.Element;
  if (state.phase === 'loading') {
    body = <p className="lab rt-status" role="status">{t('repoTriage.reading')}</p>;
  } else if (state.phase === 'error') {
    body = <p className="rt-error" role="alert">{t('repoTriage.failed', { error: state.error })}</p>;
  } else if (!analysis || !choice) {
    body = <p className="lab rt-status" role="status">{t('repoTriage.reading')}</p>;
  } else {
    body = readyBody(view, analysis, choice);
  }
  return body;
}

/** The ready body: the parent name, the three tiles, what would leave, the problem. */
function readyBody(view: TriageView, analysis: Analysis, choice: RepoSplitChoice): JSX.Element {
  const { t, setChoice, applying, applyError, setApplyError, leaving, problem, reclassify, into, tile, atLeast, errorLine } = view;
  const codeReadable = analysis.code.filter(isReadableLanguage).reduce((n, l) => n + l.readableFiles, 0)
    + (choice.code.config ? analysis.config.readableFiles : 0);
  const languages = languagesRow(view, analysis, choice);
  const gitReason = canOfferGit(analysis) ? null
    : !analysis.isRepoRoot ? t('repoTriage.notRoot') : t('repoTriage.noCommit');
  // [RECLASSIFY] Docs never leave: the old vault IS the Docs vault, its vectors kept.
  const docsTile = reclassify ? (
    <div key="docs" className="hud chip-tile rt-tile chosen rt-fixed" data-testid="repo-tile-docs" aria-label={t('repoTriage.docs')}>
      <div className="rt-tile-head">
        <span className="lab">01 · {t('repoTriage.docs')}</span>
        <span className="rt-count">{atLeast(analysis.docs.readableFiles)}</span>
      </div>
      <span className="lab rt-reason">{t('repoTriage.reclassify.stays', { name: reclassify.vault.displayName })}</span>
    </div>
  ) : tile('docs', '01', atLeast(analysis.docs.readableFiles), analysis.docs.readableFiles > 0 ? null : t('repoTriage.nothingRead'));
  return (
    <>
      {!reclassify && !into && (
        <label className="rt-parent">
          <span className="lab">{t('repoTriage.vault')}</span>
          <input
            value={choice.parentName}
            disabled={applying}
            onChange={e => { setApplyError(null); setChoice({ ...choice, parentName: e.target.value }); }}
          />
        </label>
      )}
      <div className="rt-tiles">
        {docsTile}
        {tile('code', '02', atLeast(codeReadable), analysis.code.some(isReadableLanguage) || analysis.config.readableFiles > 0 ? null : t('repoTriage.nothingRead'), languages)}
        {tile('git', '03', analysis.commits === null ? '?' : String(analysis.commits), gitReason)}
      </div>
      {leaving && reclassify && (
        <p className="rt-confirm" role="status" data-testid="reclassify-leaving">
          {t('repoTriage.reclassify.leaves', { name: reclassify.vault.displayName, code: leaving.code, commits: leaving.commits })}
          {leaving.deletedKept > 0 && (
            <>{' '}{t('repoTriage.reclassify.deletedKept', { count: leaving.deletedKept, name: reclassify.vault.displayName })}</>
          )}
        </p>
      )}
      {(applyError || problem) && <p className="rt-error" role="alert">{errorLine(applyError ?? problem ?? '')}</p>}
    </>
  );
}

/** The languages of the Code tile, and its config. */
function languagesRow(view: TriageView, analysis: Analysis, choice: RepoSplitChoice): JSX.Element {
  const { t, setChoice, applying, toggleLanguage, atLeast } = view;
  return (
    <div className="rt-langs" onClick={e => e.stopPropagation()}>
      {analysis.code.map(l => {
        const readable = isReadableLanguage(l);
        const kept = readable && choice.code.languages.includes(l.language);
        return (
          <button
            key={l.language}
            type="button"
            className={`chip rt-chip${kept ? ' chosen' : ''}`}
            aria-pressed={kept}
            disabled={!readable || !choice.code.on || applying}
            title={readable ? undefined : t('repoTriage.unread')}
            onClick={() => toggleLanguage(l.language)}
          >
            {t(`repoTriage.lang.${l.language}`)} · {atLeast(l.files)}{readable ? '' : ` · ${t('repoTriage.unread')}`}
          </button>
        );
      })}
      {analysis.config.files > 0 && (
        <button
          type="button"
          className={`chip rt-chip${choice.code.config && analysis.config.readableFiles > 0 ? ' chosen' : ''}`}
          aria-pressed={choice.code.config}
          disabled={analysis.config.readableFiles === 0 || !choice.code.on || applying}
          onClick={() => setChoice({ ...choice, code: { ...choice.code, config: !choice.code.config } })}
        >
          {t('repoTriage.config')} · {atLeast(analysis.config.files)}
        </button>
      )}
    </div>
  );
}

/** The answers: back and confirm after a dry run, or cancel, one vault, create. */
function actionsOf(view: TriageView): JSX.Element {
  const { t, state, applying, leaving, setLeaving, problem, reclassify, onCancel, onOrdinary, previewReclassify, confirmReclassify, create } = view;
  let actions: JSX.Element;
  if (reclassify) {
    actions = leaving ? (
      <>
        <button type="button" disabled={applying} onClick={() => setLeaving(null)}>{t('repoTriage.reclassify.back')}</button>
        <button type="button" className="primary" disabled={applying} onClick={() => { void confirmReclassify(); }}>
          {applying ? t('repoTriage.creating') : t('repoTriage.reclassify.confirm')}
        </button>
      </>
    ) : (
      <>
        <button type="button" disabled={applying} onClick={onCancel}>{t('repoTriage.cancel')}</button>
        {state.phase === 'ready' && (
          <button type="button" className="primary" disabled={!!problem || applying} onClick={() => { void previewReclassify(); }}>
            {t('repoTriage.reclassify.apply')}
          </button>
        )}
      </>
    );
  } else {
    actions = (
      <>
        <button type="button" disabled={applying} onClick={onCancel}>{t('repoTriage.cancel')}</button>
        <button type="button" disabled={applying} onClick={onOrdinary}>{t('repoTriage.single')}</button>
        {state.phase === 'ready' && (
          <button type="button" className="primary" disabled={!!problem || applying} onClick={() => { void create(); }}>
            {applying ? t('repoTriage.creating') : t('repoTriage.create')}
          </button>
        )}
      </>
    );
  }
  return actions;
}
