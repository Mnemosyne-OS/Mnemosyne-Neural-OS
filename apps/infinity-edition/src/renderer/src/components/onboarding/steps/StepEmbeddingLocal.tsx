// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepEmbeddingLocal — the local half of the onboarding embedding step: the
 * dimension pills, what the chosen dimension means, and the downloadable model
 * cards with their progress bars.
 *
 * The whole block collapses away in pure-cloud mode, so the `needsLocalModel`
 * guard travels with it: the animated collapse belongs to the section, not to
 * the caller. Everything else is display — the parent still owns the selection,
 * the download map and the IPC calls behind them.
 */
import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import HuggingFaceLink from '../HuggingFaceLink';
import { useI18n } from '../../../i18n/useI18n';
import type { DownloadState } from '../../settings/api/models.catalog';
import { DIM_OPTIONS, DIM_DESCRIPTIONS } from './stepEmbeddingCatalog';

/**
 * Generic catalogue tags that have a translation; vendor names and anything
 * unknown are shown as the catalogue wrote them.
 */
const TAG_KEYS: Record<string, string> = {
  '★ Recommended': 'onboarding.embedding.tagRecommended',
  'multilingual': 'onboarding.embedding.tagMultilingual',
  'english-only': 'onboarding.embedding.tagEnglishOnly',
  'ultra-light': 'onboarding.embedding.tagUltraLight',
  'fast': 'onboarding.embedding.tagFast',
  'high precision': 'onboarding.embedding.tagHighPrecision',
  'cloud': 'onboarding.embedding.tagCloud',
  'API key': 'onboarding.embedding.tagApiKey',
  '8k ctx': 'onboarding.embedding.tagCtx8k',
};


/** The models folder never moves within a session: asked once, shared by every mount. */
let modelsDirRequest: Promise<string> | null = null;

function loadModelsDir(): Promise<string> {
  modelsDirRequest ??= window.mnemo.storage.modelsDir().then(res => {
    if (!res.success || !res.data) throw new Error(res.error ?? 'NO_PATH');
    return res.data.path;
  }).catch((err: unknown) => {
    modelsDirRequest = null; // a failed ask is retried on the next mount
    throw err;
  });
  return modelsDirRequest;
}

/**
 * Where the downloads go, under the model list, with a button that opens the
 * folder. While the path is being asked the line is absent; if the ask fails
 * it stays absent and the failure is logged, since the step works without it.
 */
function ModelsFolderLine({ scale }: { scale: number }) {
  const { t } = useI18n();
  const [state, setState] = useState<{ status: 'loading' | 'error' } | { status: 'ready'; path: string }>({ status: 'loading' });

  useEffect(() => {
    let alive = true;
    loadModelsDir()
      .then(path => { if (alive) setState({ status: 'ready', path }); })
      .catch((err: unknown) => {
        console.warn('[StepEmbeddingLocal] models folder unknown:', err);
        if (alive) setState({ status: 'error' });
      });
    return () => { alive = false; };
  }, []);

  if (state.status !== 'ready') return null;
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0,
      fontSize: `${0.5625 * scale}rem`, color: 'var(--text-muted)',
    }}>
      <span style={{ flexShrink: 0 }}>{t('onboarding.embedding.modelsFolder')}</span>
      <span
        title={state.path}
        style={{
          flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          fontFamily: 'var(--font-mono, monospace)', color: 'var(--text-secondary)',
        }}
      >
        {state.path}
      </span>
      <button
        type="button"
        onClick={() => {
          window.mnemo.storage.openModelsDir()
            .then(res => { if (!res.success) console.warn('[StepEmbeddingLocal] could not open the models folder:', res.error); })
            .catch((err: unknown) => console.warn('[StepEmbeddingLocal] could not open the models folder:', err));
        }}
        style={{
          background: 'none', border: 'none', padding: 0, cursor: 'pointer', flexShrink: 0,
          fontSize: 'inherit', color: 'var(--accent)', textDecoration: 'underline',
        }}
      >
        {t('onboarding.embedding.modelsFolderOpen')}
      </button>
    </div>
  );
}

/** One catalogue entry as the cards read it (a subset of the catalogue type). */
export interface LocalEmbedModel {
  id: string;
  label: string;
  tags: string[];
  size?: string;
  /** Hugging Face repository the weights come from, when known. */
  hfRepo?: string;
}

export interface StepEmbeddingLocalProps {
  /** Renders only when the chosen mode needs a model on this machine. */
  visible: boolean;
  /** UI language — drives the "non-English locale" hint. */
  lang: string;
  scale: number;
  dimFilter: number;
  onDimChange: (d: number) => void;
  visibleModels: LocalEmbedModel[];
  selectedModel: string;
  onSelectModel: (id: string) => void;
  downloads: Record<string, DownloadState>;
  onDownload: (id: string) => void;
  onCancelDownload: (id: string) => void;
}

/** What the blocks of the section read: its props and the two translators. */
interface LocalView extends StepEmbeddingLocalProps {
  t: ReturnType<typeof useI18n>['t'];
  tr: (key: string, params?: Record<string, string | number>) => string;
}

/** Where one model card stands: chosen, and its download. */
interface CardState {
  isSelected: boolean;
  dl: DownloadState | undefined;
  modelDownloading: boolean;
  modelReady: boolean;
}

/** The dimension pills and what the chosen dimension means. */
function dimensionBlock(v: LocalView): React.JSX.Element {
  const { scale, dimFilter, onDimChange, visibleModels, t, tr } = v;
  return (
    <div>
      {/* Header + global explanation */}
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: '5px' }}>
        <p style={{
          fontSize: `${0.5625 * scale}rem`, fontWeight: 700, letterSpacing: '0.1em',
          textTransform: 'uppercase', color: 'var(--text-muted)',
        }}>
          {t('onboarding.embedding.dimensionsLabel')}
        </p>
        <span style={{ fontSize: `${0.5 * scale}rem`, color: 'var(--text-muted)', fontStyle: 'italic' }}>
          {t('onboarding.embedding.dimensionsHelp')}
        </span>
      </div>

      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
        {DIM_OPTIONS.map(opt => {
          const isActive = dimFilter === opt.d;
          return (
            <button
              key={opt.d}
              onClick={() => onDimChange(opt.d)}
              style={{
                padding: '4px 10px', borderRadius: '20px', cursor: 'pointer',
                fontSize: `${0.625 * scale}rem`, fontWeight: isActive ? 700 : 400,
                border: `1px solid ${isActive ? 'var(--infinity-flow-a)' : 'var(--border-subtle)'}`,
                background: isActive ? 'var(--active-bg)' : 'transparent',
                color: isActive ? 'var(--text-primary)' : 'var(--text-muted)',
                boxShadow: isActive ? '0 0 0 1px var(--infinity-flow-a), 0 0 8px -2px var(--infinity-glow)' : 'none',
                transition: 'all 160ms ease-out',
                display: 'flex', alignItems: 'center', gap: '4px',
              }}
            >
              {opt.label}
              {opt.d === 768 && (
                <span style={{ fontSize: `${0.5 * scale}rem`, color: 'var(--infinity-flow-a)', fontWeight: 800 }}>★</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Dynamic explanation for selected dimension */}
      <AnimatePresence mode="wait">
        <motion.div
          key={dimFilter}
          initial={{ opacity: 0, y: -3 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          style={{
            marginTop: '6px',
            padding: '7px 10px',
            borderRadius: '8px',
            background: 'var(--bg-panel)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
            <span style={{
              fontSize: `${0.625 * scale}rem`, fontWeight: 700,
              color: dimFilter === 768 ? 'var(--infinity-flow-a)' : 'var(--text-secondary)',
            }}>
              {DIM_DESCRIPTIONS[dimFilter] && tr(DIM_DESCRIPTIONS[dimFilter].titleKey)}
            </span>
            <span style={{ fontSize: `${0.5625 * scale}rem`, color: 'var(--text-muted)' }}>
              · {tr(visibleModels.length === 1 ? 'onboarding.embedding.modelsAvailableOne' : 'onboarding.embedding.modelsAvailableOther', { count: visibleModels.length })}
            </span>
          </div>
          <p style={{
            fontSize: `${0.5625 * scale}rem`, color: 'var(--text-muted)',
            marginTop: '2px', lineHeight: 1.5,
          }}>
            {DIM_DESCRIPTIONS[dimFilter] && tr(DIM_DESCRIPTIONS[dimFilter].detailKey)}
          </p>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/** The multilingual hint, for a non-English interface at 768. */
function localeHint(v: LocalView): React.ReactNode {
  const { lang, dimFilter, scale, t } = v;
  return (
    lang !== 'en' && dimFilter === 768 && (
      <motion.p
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        style={{ fontSize: `${0.5625 * scale}rem`, color: 'var(--text-muted)', lineHeight: 1.4 }}
      >
        {t('onboarding.embedding.localeHintPre')}<strong style={{ color: 'var(--text-secondary)' }}>multilingual-e5-base</strong>{t('onboarding.embedding.localeHintPost')}
      </motion.p>
    )
  );
}

/** The top row of a card: its dot, name, tags, source link, size and ready badge. */
function cardTopRow(model: LocalEmbedModel, s: CardState, v: LocalView): React.JSX.Element {
  const { isSelected, modelDownloading, modelReady } = s;
  const { scale, t, tr } = v;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: modelReady || modelDownloading || isSelected ? '8px' : '0' }}>
      {/* Selection dot */}
      <div style={{
        width: '7px', height: '7px', borderRadius: '50%', flexShrink: 0,
        background: modelReady
          ? 'var(--accent-success-border, #22c55e)'
          : modelDownloading
            ? 'var(--infinity-flow-a)'
            : isSelected ? 'var(--active-border)' : 'var(--border-subtle)',
        boxShadow: modelDownloading ? '0 0 6px var(--infinity-glow)' : 'none',
        transition: 'all 200ms ease-out',
      }} />

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
          <span style={{
            fontSize: `${0.75 * scale}rem`, fontWeight: isSelected ? 600 : 400,
            color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
          }}>
            {model.label}
          </span>
          {model.tags.map(tag => (
            <span key={tag} style={{
              fontSize: `${0.5625 * scale}rem`, padding: '1px 5px',
              borderRadius: '4px',
              background: 'var(--bg-panel)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-muted)',
            }}>
              {TAG_KEYS[tag] ? tr(TAG_KEYS[tag]) : tag}
            </span>
          ))}
        </div>
      </div>

      {/* Source link: the weights' Hugging Face page, as the logo alone to save the row's width */}
      {model.hfRepo && (
        <HuggingFaceLink repo={model.hfRepo} size={Math.round(16 * scale)} />
      )}

      {/* Size pill */}
      {model.size && !modelDownloading && (
        <span style={{
          fontSize: `${0.5625 * scale}rem`, color: 'var(--text-muted)',
          flexShrink: 0,
        }}>
          {model.size}
        </span>
      )}

      {/* Ready badge */}
      {modelReady && (
        <span style={{
          fontSize: `${0.625 * scale}rem`, flexShrink: 0,
          color: 'var(--accent-success-border, #22c55e)', fontWeight: 600,
        }}>
          {t('onboarding.embedding.modelReady')}
        </span>
      )}
    </div>
  );
}

/** The progress bar of a download, with its percentage, speed and time left. */
function downloadProgress(dl: DownloadState, v: LocalView): React.JSX.Element {
  const { scale, t } = v;
  return (
    <div style={{ marginBottom: '8px' }}>
      <div style={{ height: '3px', borderRadius: '2px', background: 'var(--border-subtle)', overflow: 'hidden' }}>
        {/* 🎭 `progress` is null when the size was never reported.
            A bar at 0 % on someone's first run reads as "stuck",
            which is the worst moment to show a number nobody
            measured — so it sweeps, and the label says a dash. */}
        <motion.div
          animate={dl.progress === null
            ? { x: ['-100%', '300%'] }
            : { width: `${dl.progress}%` }}
          transition={dl.progress === null
            ? { repeat: Infinity, duration: 1.2, ease: 'easeInOut' }
            : { ease: 'linear' }}
          style={{
            height: '100%', background: 'var(--infinity-flow-a)', borderRadius: '2px',
            ...(dl.progress === null ? { width: '33%' } : {}),
          }}
        />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '3px' }}>
        <span style={{ fontSize: `${0.5625 * scale}rem`, color: 'var(--text-muted)' }}>
          {dl.progress === null ? '—' : `${Math.round(dl.progress)}%`} {dl.speed && `· ${dl.speed}`}
        </span>
        <span style={{ fontSize: `${0.5625 * scale}rem`, color: 'var(--text-muted)' }}>
          {dl.eta && t('onboarding.embedding.etaLeft', { eta: dl.eta })}
        </span>
      </div>
    </div>
  );
}

/** The download button of the selected card, or its cancel while it downloads. */
function downloadButton(model: LocalEmbedModel, s: CardState, v: LocalView): React.JSX.Element {
  const { modelDownloading } = s;
  const { scale, onDownload, onCancelDownload, t } = v;
  return (
    <motion.button
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
      onClick={e => {
        e.stopPropagation();
        if (modelDownloading) onCancelDownload(model.id);
        else onDownload(model.id);
      }}
      style={{
        width: '100%',
        padding: '9px 0',
        borderRadius: '8px',
        fontSize: `${0.6875 * scale}rem`,
        fontWeight: 600,
        cursor: 'pointer',
        transition: 'all 180ms ease-out',
        background: modelDownloading ? 'transparent' : 'transparent',
        border: modelDownloading
          ? '1px solid var(--border-subtle)'
          : '1.5px solid var(--infinity-flow-a)',
        color: modelDownloading ? 'var(--text-muted)' : 'var(--text-primary)',
        boxShadow: modelDownloading
          ? 'none'
          : '0 0 16px -4px var(--infinity-glow), inset 0 0 20px -10px var(--infinity-glow)',
      }}
    >
      {modelDownloading
        ? t('onboarding.embedding.cancelDownload')
        : model.size
          ? t('onboarding.embedding.downloadSize', { size: model.size })
          : t('onboarding.embedding.download')}
    </motion.button>
  );
}

/** One model card: clicking it selects the model, unless it is downloading. */
function modelCard(model: LocalEmbedModel, v: LocalView): React.JSX.Element {
  const { selectedModel, downloads, onSelectModel } = v;
  const isSelected = selectedModel === model.id;
  const dl = downloads[model.id];
  const modelDownloading = dl?.status === 'downloading';
  const modelReady = dl?.status === 'ready';
  const s: CardState = { isSelected, dl, modelDownloading, modelReady };

  return (
    <motion.div
      key={model.id}
      whileTap={{ scale: 0.99 }}
      onClick={() => !modelDownloading && onSelectModel(model.id)}
      style={{
        padding: '10px 12px',
        borderRadius: '10px',
        cursor: modelDownloading ? 'default' : 'pointer',
        border: `1px solid ${isSelected ? 'var(--active-border)' : 'var(--border-subtle)'}`,
        background: isSelected ? 'var(--active-bg)' : 'var(--bg-surface)',
        boxShadow: isSelected && !modelDownloading
          ? '0 0 0 1px var(--active-border)'
          : 'none',
        transition: 'all 150ms ease-out',
      }}
    >
      {/* Top row: name + tags + size */}
      {cardTopRow(model, s, v)}

      {/* Download progress bar */}
      {modelDownloading && dl && downloadProgress(dl, v)}

      {/* Download CTA — visible and prominent when selected & not yet downloaded */}
      {isSelected && !modelReady && downloadButton(model, s, v)}
    </motion.div>
  );
}

export default function StepEmbeddingLocal({
  visible, lang, scale, dimFilter, onDimChange, visibleModels,
  selectedModel, onSelectModel, downloads, onDownload, onCancelDownload,
}: StepEmbeddingLocalProps) {
  const { t } = useI18n();
  // Keys coming from data tables are plain strings, not literal key types.
  const tr = (key: string, params?: Record<string, string | number>) =>
    t(key as Parameters<typeof t>[0], params);
  const v: LocalView = {
    visible, lang, scale, dimFilter, onDimChange, visibleModels,
    selectedModel, onSelectModel, downloads, onDownload, onCancelDownload, t, tr,
  };
  return (

  <AnimatePresence>
    {visible && (
      <motion.div
        initial={{ opacity: 0, height: 0 }}
        animate={{ opacity: 1, height: 'auto' }}
        exit={{ opacity: 0, height: 0 }}
        transition={{ duration: 0.22, ease: 'easeOut' }}
        style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column', gap: '6px' }}
      >
        {/* Dimension filter */}
        {dimensionBlock(v)}

        {/* Locale hint */}
        {localeHint(v)}

        {/* Model cards */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          {visibleModels.length === 0 ? (
            <p style={{ fontSize: `${0.6875 * scale}rem`, color: 'var(--text-muted)', textAlign: 'center', padding: '12px' }}>
              {tr('onboarding.embedding.noLocalModels', { dim: dimFilter })}
            </p>
          ) : visibleModels.map(model => modelCard(model, v))}
        </div>

        <ModelsFolderLine scale={scale} />
      </motion.div>
    )}
  </AnimatePresence>
  );
}
