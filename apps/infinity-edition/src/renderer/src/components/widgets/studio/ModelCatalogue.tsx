// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ModelCatalogue — the models this machine could run, and the ones it has.
 *
 * Split out of `LocalEnginePanel`, which had grown to hold three unrelated
 * jobs: what the engine costs, what is installed, and this — sixteen rows, four
 * sorts and a box for models of your own. The panel keeps the state and the
 * decisions; everything below is what those decisions look like.
 *
 * Browsing is by INTENTION: someone after a manga panel does not care that the
 * photographic model is bigger. A category with nothing under it is not
 * rendered at all, because an empty heading reads as a broken filter.
 *
 * @module studio/ModelCatalogue
 */
import { Download, Loader2, Check, Plus, Trash2, X, RotateCcw, ExternalLink } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import {
  CATEGORIES, FIT_KEY, SORTS, gb,
  type Catalogue, type CatalogueModel, type SortMode,
} from './localModels';

export interface ModelCatalogueProps {
  cat: Catalogue;
  /** The model being downloaded, 'deps' during an install, or null. */
  busy: string | null;
  /** null while the total is unknown: the row shows the stage alone (D18). */
  pct: number | null;
  stage: string;
  sort: SortMode;
  /** The flat list, already ordered — the panel owns the sorting. */
  sorted: CatalogueModel[];
  onSort: (mode: SortMode) => void;
  onDownload: (id: string) => void;
  /** Stops the download in progress. The bytes already fetched are kept. */
  onCancel: () => void;
  /** Deletes a downloaded model's weights. Irreversible, so it is confirmed. */
  onDelete: (id: string) => void;
  /** Which model is one click away from being deleted, and the arming click. */
  confirmingDelete: string | null;
  onArmDelete: (id: string | null) => void;
  onRemove: (id: string) => void;
  source: string;
  onSource: (v: string) => void;
  onAdd: () => void;
}

export default function ModelCatalogue({
  cat, busy, pct, stage, sort, sorted, onSort, onDownload, onCancel, onDelete,
  confirmingDelete, onArmDelete, onRemove, source, onSource, onAdd,
}: ModelCatalogueProps) {
  const { t } = useI18n();

  /**
   * Opens a model's own Hugging Face page in the user's real browser.
   *
   * Their Hugging Face session lives there, which is the whole point: accepting
   * a licence requires being logged in as the account whose token we hold.
   */
  const openModelPage = (repo: string): void => {
    try {
      void window.mnemo?.openExternal?.(`https://huggingface.co/${repo}`);
    } catch (err) {
      console.error('[STUDIO] could not open the model page:', err);
    }
  };

  /** One model. The same row whether the list is grouped or sorted flat. */
  const modelRow = (m: CatalogueModel, withCategory: boolean) =>
    modelRowOf({ t, cat, busy, pct, stage, confirmingDelete, onDownload, onCancel, onDelete, onArmDelete, openModelPage }, m, withCategory);

  return (
    <>
      <div style={sortBarStyle} role="group" aria-label={t('imageStudio.sortBy')}>
          {SORTS.map(o => (
            <button
              key={o.id}
              onClick={() => onSort(o.id)}
              aria-pressed={sort === o.id}
              style={{
                ...sortBtnStyle,
                ...(sort === o.id
                  ? {
                    color: 'var(--accent-violet, #7c4dff)',
                    border: '1px solid var(--accent-violet, #7c4dff)',
                  }
                  : {}),
              }}
            >
              {t(o.labelKey)}
            </button>
          ))}
      </div>

      {sort === 'category' && CATEGORIES.map(group => {
        const rows = cat.models.filter(m => m.category === group.id);
        // A heading with nothing under it reads as a broken filter.
        if (rows.length === 0) return null;
        return (
          <div key={group.id} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div style={headingRowStyle}>
              <span style={headingTextStyle}>{t(group.labelKey)}</span>
              <span style={headingRuleStyle} />
              <span style={headingCountStyle}>{rows.length}</span>
            </div>
            {rows.map(m => modelRow(m, false))}
          </div>
        );
      })}

      {sort !== 'category' && sorted.map(m => modelRow(m, true))}

      <div style={headingStyle}>{t('imageStudio.localCustom')}</div>
          {cat.custom.map(m => (
            <div key={m.id} style={rowStyle}>
              <span style={{ flex: 1, fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.label}</span>
              <button onClick={() => onRemove(m.id)} style={{ ...btnStyle, padding: '4px 6px' }} aria-label={t('imageStudio.localRemove')}>
                <Trash2 size={11} />
              </button>
            </div>
          ))}
          <div style={rowStyle}>
            <input
              value={source}
              onChange={e => onSource(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') onAdd(); }}
              placeholder={t('imageStudio.localAddPlaceholder')}
              aria-label={t('imageStudio.localAdd')}
              style={inputStyle}
            />
        <button onClick={onAdd} disabled={!source.trim()} style={btnStyle} aria-label={t('imageStudio.localAdd')}>
          <Plus size={12} />
        </button>
      </div>
    </>
  );
}

/** What a model row reads from the catalogue's props. */
interface RowRead {
  t: ReturnType<typeof useI18n>['t'];
  cat: Catalogue;
  busy: string | null;
  pct: number | null;
  stage: string;
  confirmingDelete: string | null;
  onDownload: (id: string) => void;
  onCancel: () => void;
  onDelete: (id: string) => void;
  onArmDelete: (id: string | null) => void;
  openModelPage: (repo: string) => void;
}

/** What {@link rowFacts} found. */
type RowFacts = ReturnType<typeof rowFacts>;

/** Where a row stands: running, failed, stopped, armed for deletion, waiting for an account. */
function rowFacts({ cat, busy, confirmingDelete }: RowRead, m: CatalogueModel) {
  const running = busy === m.id;
  // A download that died is not a download nobody started, and only one of
  // the two is worth a retry. The host remembered which.
  const failed = !busy && cat.lastFailure?.kind === 'model' && cat.lastFailure.modelId === m.id;
  // 🚨 A cancel is not a failure. Same half-downloaded model, same button —
  // but one is the app reporting a problem and the other is it remembering
  // an instruction, and showing the second in red argues with the user.
  const stopped = !busy && !failed && cat.cancelledModel === m.id;
  const arming = confirmingDelete === m.id;
  // 🚨 A gated row with no account is DISABLED and says why, rather than
  // offering a button whose only possible outcome is a refusal. The account
  // row that fixes it is in the same panel, a few pixels up.
  const needsAccount = m.gated && !cat.hf?.present;
  return { running, failed, stopped, arming, needsAccount };
}

/** One model. The same row whether the list is grouped or sorted flat. */
function modelRowOf(r: RowRead, m: CatalogueModel, withCategory: boolean) {
  const { t, onCancel } = r;
  const f = rowFacts(r, m);
  const { running } = f;
  return (
  <div key={m.id} style={rowStyle}>
    {rowLabel(r, m, withCategory)}
    {rowNotes(r, m, f)}
    {m.ready ? readyControls(r, m, f) : downloadButton(r, m, f)}
    {/* Only on the row that is actually running: a stop button on a model
        nobody is fetching is a control that does nothing. */}
    {running && (
      <button
        onClick={onCancel}
        title={t('imageStudio.localCancelHint')}
        aria-label={t('imageStudio.localCancel')}
        style={{ ...btnStyle, padding: '4px 8px' }}
      >
        <X size={11} />
      </button>
    )}
  </div>
  );
}

/** The name, the suggestion, the size and speed, and the category on a flat sort. */
function rowLabel({ t, cat }: RowRead, m: CatalogueModel, withCategory: boolean) {
  return (
    <span style={{ flex: 1, fontSize: 12.5, minWidth: 0, color: 'var(--text-primary)' }}>
      {m.label}
      {/* The suggestion was being computed and shown to nobody. It is the
          best picture this machine can load, which on a slow machine means a
          wait rather than a smaller model. */}
      {m.id === cat.recommended && !m.ready && (
        <span style={suggestedStyle}>{t('imageStudio.suggested')}</span>
      )}
      {/* Size and speed on the row, before the download rather than after
          it: gigabytes are the user's to spend. */}
      <span style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>
        {' · '}{gb(m.approxBytes)}{' · '}{t(FIT_KEY[m.fit])}
        {/* Flat sorts lose the headings, so the category rides the row. */}
        {withCategory ? ` · ${t(CATEGORIES.find(c => c.id === m.category)?.labelKey ?? '')}` : ''}
      </span>
    </span>
  );
}

/** What the row says about itself: interrupted, stopped, waiting for an account, the licence page. */
function rowNotes({ t, openModelPage }: RowRead, m: CatalogueModel, { failed, stopped, needsAccount }: RowFacts) {
  return (
    <>
      {/* An interrupted download says so on its own row: the banner alone
          left the human guessing which of eight models had stopped. */}
      {failed && (
        <span style={{ fontSize: 10.5, color: 'var(--accent-danger-text, #ef4444)' }}>
          {t('imageStudio.localInterrupted')}
        </span>
      )}
      {stopped && (
        <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
          {t('imageStudio.localStopped')}
        </span>
      )}
      {/* Said on the row, not only in the disabled button's tooltip: a hover
          is not a way to find out why a control is grey. */}
      {needsAccount && !m.ready && (
        <span style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
          {t('imageStudio.gatedNeedsAccount')}
        </span>
      )}
      {/* 🚨 The way to DO the thing the refusal asks for. Connecting an account
          is only half of a gate: the licence is accepted on the model's own
          page, and "go accept it" with no way to get there is an instruction
          nobody can follow (doc 90 §3.2). Shown on every gated row that is not
          already downloaded, because the 403 arrives after the token works. */}
      {m.gated && !m.ready && (
        <button
          onClick={() => openModelPage(m.repo)}
          title={t('imageStudio.gatedOpenPage')}
          aria-label={t('imageStudio.gatedOpenPage')}
          style={pageBtnStyle}
        >
          <ExternalLink size={11} />
        </button>
      )}
    </>
  );
}

/** A downloaded model: ready, and the two-click delete. */
function readyControls({ t, busy, onDelete, onArmDelete }: RowRead, m: CatalogueModel, { arming }: RowFacts) {
  return (
    <>
      <span style={{ color: 'var(--accent-success-text)', display: 'flex', alignItems: 'center', gap: 3, fontSize: 10.5 }}>
        <Check size={11} /> {t('imageStudio.localReady')}
      </span>
      {/* Two clicks, because gigabytes do not come back. The first arms
          it and says so in words; nothing is removed until the second. */}
      <button
        onClick={() => (arming ? onDelete(m.id) : onArmDelete(m.id))}
        onBlur={() => { if (arming) onArmDelete(null); }}
        disabled={!!busy}
        title={t('imageStudio.localDeleteHint').replace('{size}', gb(m.approxBytes))}
        aria-label={t(arming ? 'imageStudio.localDeleteConfirm' : 'imageStudio.localDelete')}
        style={{
          ...btnStyle,
          padding: '4px 8px',
          ...(arming ? { border: '1px solid var(--accent-danger-text, #ef4444)', color: 'var(--accent-danger-text, #ef4444)' } : {}),
        }}
      >
        <Trash2 size={11} />
        {arming ? t('imageStudio.localDeleteConfirm') : ''}
      </button>
    </>
  );
}

/** A model not downloaded yet: the one button that fetches it, resumes it or retries it. */
function downloadButton({ t, cat, busy, pct, stage, onDownload }: RowRead, m: CatalogueModel, { running, failed, stopped, needsAccount }: RowFacts) {
  return (
    <button
      onClick={() => onDownload(m.id)}
      disabled={!!busy || needsAccount}
      // The licence is the user's problem the moment they use the
      // picture, so it is one hover away, never hidden. A row that
      // cannot start says WHY instead of being quietly grey.
      title={needsAccount
        ? t('imageStudio.errHfTokenRequired')
        : (busy && !running ? t('imageStudio.localOneJob') : (failed ? cat.lastFailure?.error ?? m.license : m.license))}
      style={{ ...btnStyle, opacity: (busy && !running) || needsAccount ? 0.45 : 1 }}
    >
      {running ? <Loader2 size={12} className="mnemo-spin" /> : (failed || stopped ? <RotateCcw size={12} /> : <Download size={12} />)}
      {running
        ? (pct === null ? (stage || '…') : `${pct}%${stage ? ` · ${stage}` : ''}`)
        : t(stopped ? 'imageStudio.localResume' : failed ? 'theia.retry' : 'imageStudio.localDownload')}
    </button>
  );
}

/** The little square that leads to the model's own page. Icon-only: the row
 *  is already carrying a size, a fit, a category and a verdict. */
const pageBtnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  padding: '4px 6px', borderRadius: 6, cursor: 'pointer',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)',
};

const rowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8, minWidth: 0,
  padding: '10px 13px', borderRadius: 10,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
};

const btnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 8,
  cursor: 'pointer', fontSize: 11.5, whiteSpace: 'nowrap',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};

const sortBarStyle: React.CSSProperties = {
  display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 2,
};

const sortBtnStyle: React.CSSProperties = {
  padding: '3px 9px', borderRadius: 999, fontSize: 10.5, cursor: 'pointer',
  background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-muted)',
};

/** The old heading: 9.5px muted, invisible against the rows (field 2026-08-27). */
const headingRowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, marginBottom: 1,
};

const headingTextStyle: React.CSSProperties = {
  // The page's caption values (voiceShared.sectionLabel), one notch darker so a
  // heading is not mistaken for a row of the list under it.
  fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase',
  color: 'var(--text-secondary)', flexShrink: 0,
};

/** A hairline to the right of the title: the separation the size alone failed
 *  to give, without adding a box around every group. */
const headingRuleStyle: React.CSSProperties = {
  flex: 1, height: 1, background: 'var(--border-subtle)',
};

const headingCountStyle: React.CSSProperties = {
  fontSize: 10, color: 'var(--text-muted)', flexShrink: 0,
};

const headingStyle: React.CSSProperties = {
  fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase',
  color: 'var(--text-secondary)', marginTop: 10,
};

const suggestedStyle: React.CSSProperties = {
  marginLeft: 6, padding: '1px 6px', borderRadius: 999, fontSize: 9.5,
  border: '1px solid var(--accent-violet, #7c4dff)',
  color: 'var(--accent-violet, #7c4dff)', whiteSpace: 'nowrap',
};

const inputStyle: React.CSSProperties = {
  flex: 1, minWidth: 0, padding: '4px 7px', borderRadius: 7, fontSize: 10.5,
  background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)', outline: 'none',
};
