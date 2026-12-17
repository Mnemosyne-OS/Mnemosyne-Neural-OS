// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepEmbedding — Cognitive Engine configurator (onboarding, v3).
 *
 * v3 additions:
 *  - Text size toggle (A- / A+) in top-right corner for accessibility
 *  - Dimension pills (384 / 512 / 768★ / 1024 / 1536) with 768 pre-selected
 *    Models list filters by selected dim automatically
 *  - Download button: full-width prominent CTA inside model card
 */
import { useState, useEffect, type Dispatch, type SetStateAction } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useI18n } from '../../../i18n/useI18n';
import type { OnboardingProfile } from '../Onboarding';
import { Building2, Info } from 'lucide-react';
import InfinityLogo from '../InfinityLogo';
import { EMBED_CATALOG, embedCatalogForLang, recommendedEmbedId, resolveDualEmbedding } from '../../settings/api/models.catalog';
import { cancelModel, enqueueModel, useModelQueue } from '../modelDownloadQueue';
import { useQueueDownloads } from '../useQueueDownloads';
import { type EmbeddingModeId, MODE_TO_KERNEL_STRATEGY } from '../../settings/api/embeddingModes';

// The dimension / provider / mode tables and their prose live next door.
import {
  MODES, MODE_DESCRIPTIONS,
  TEXT_SCALES, type CloudEmbedProviderId,
} from './stepEmbeddingCatalog';
import StepEmbeddingCloud from './StepEmbeddingCloud';
import StepEmbeddingLocal from './StepEmbeddingLocal';

interface Props {
  onNext: (data: Partial<OnboardingProfile>) => void;
  /** Declared on the welcome screen: name what a cloud embedder costs them. */
  enterprise?: boolean;
}

export default function StepEmbedding({ onNext, enterprise = false }: Props) {
  const { t, lang } = useI18n();

  const [mode, setMode]               = useState<EmbeddingModeId>('local');
  const [dimFilter, setDimFilter]     = useState(768);
  // What is already on the disk (model:getInstalled); the rest comes from the shared queue.
  const [installed, setInstalled]     = useState<string[]>([]);
  const queue                         = useModelQueue();
  const downloads                     = useQueueDownloads(queue, installed, t('onboarding.queue.waiting'));
  const [btnHover, setBtnHover]       = useState(false);
  const [explOpen, setExplOpen]       = useState(false);
  const [textScale, setTextScale]     = useState(1);
  const [cloudProvider, setCloudProvider] = useState<CloudEmbedProviderId>('jina-cloud');
  const [apiKey, setApiKey]           = useState('');
  const [keyVisible, setKeyVisible]   = useState(false);

  // Models matching current dim filter (local only) — through the language
  // view, so the ★ Recommended star and the ordering follow the shell language
  // and can never disagree with the auto-selected default below.
  const visibleModels = embedCatalogForLang(lang).filter(m => m.local && m.dims === dimFilter);

  // Smart default model: the catalog's per-language recommendation at 768D.
  const pickDefault = (dim: number, locale: string) => {
    const pool = EMBED_CATALOG.filter(m => m.local && m.dims === dim);
    if (dim === 768) return recommendedEmbedId(locale);
    return pool[0]?.id ?? '';
  };
  const [selectedModel, setSelectedModel] = useState(() => pickDefault(768, lang));

  // Re-pick when lang changes
  useEffect(() => {
    setSelectedModel(pickDefault(dimFilter, lang));
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-pick when dim changes
  const handleDimChange = (d: number) => {
    setDimFilter(d);
    setSelectedModel(pickDefault(d, lang));
  };

  // What is ALREADY on disk. Without this the step starts blind on every run:
  // someone who downloaded a model in a previous session still saw "Skip for now"
  // and a "↓ Download" button. The label was wrong in both directions — it claimed
  // nothing was there when something was, and invited a skip that costs the app
  // its memory. Mirrors the same seeding in ApiSettings (model:getInstalled).
  useEffect(() => {
    let cancelled = false;
    window.mnemo?.model?.getInstalled?.().then((list: unknown) => {
      if (cancelled) return;
      const ids = (Array.isArray(list) ? list : [])
        .map(m => (m as { id?: string })?.id)
        .filter((x): x is string => !!x);
      if (ids.length === 0) return;
      setInstalled(ids);
    }).catch((err) => {
      // Listing unavailable — fall back to the download button. Never assume
      // "nothing installed" from a failed read.
      console.error('[StepEmbedding] installed-model listing failed:', err);
    });
    return () => { cancelled = true; };
  }, []);

  // One model at a time, in the onboarding's shared queue (the intelligence
  // step's models wait behind this one, and the drawer shows them all).
  const download = (id: string) => {
    const m = EMBED_CATALOG.find(x => x.id === id);
    enqueueModel({ id, label: m?.label ?? id, kind: 'embedding', sizeLabel: m?.size });
  };
  const cancelDownload = (id: string) => cancelModel(id);

  const needsLocalModel = mode === 'local' || mode === 'hybrid';
  const dlState         = downloads[selectedModel]?.status;
  const isDownloading   = dlState === 'downloading';
  const isReady         = dlState === 'ready';
  const canProceed      = mode === 'cloud' || isDownloading || isReady;
  // Leaving without an embedder is allowed — but it is a DECISION, not the path of
  // least resistance. `canProceed` used to pick the button's LABEL and nothing
  // else, so "Next" silently meant "Skip", and testers walked out of onboarding
  // with an app that cannot index a single document. Now the skip has to be
  // chosen twice, and the second press says what it costs.
  const [skipArmed, setSkipArmed] = useState(false);
  useEffect(() => { if (canProceed) setSkipArmed(false); }, [canProceed]);

  const scale = TEXT_SCALES[textScale] || 1;

  // In 'cloud' mode the model dropdown never renders (StepEmbeddingLocal collapses
  // to nothing) so `selectedModel` still holds whatever LOCAL model was picked
  // before the mode switch — a model that was never downloaded. `cloudProvider`
  // (jina-cloud / openai-embed / vertex-embed) is the id `resolveDualEmbedding`
  // and the engine actually recognise as a cloud embedder; using `selectedModel`
  // here silently configured a local-transformers source pointing at a model
  // nobody has on disk, and the pasted API key was never even read.
  const effectiveEmbedModel = mode === 'cloud' ? cloudProvider : selectedModel;
  // Vertex shares its credential with the LLM route (see ApiSettingsKeysColumn /
  // ApiSettings.tsx) — the key lives under 'vertex-shared', never 'vertex-embed'.
  const cloudKeyId = cloudProvider === 'vertex-embed' ? 'vertex-shared' : cloudProvider;

  const handleContinue = () => {
    if (!canProceed && !skipArmed) { setSkipArmed(true); return; }

    // Persist the CHOICE, not just the download. The model landed on disk but the
    // engine was never told to use it: this step only ever passed 'local' |
    // 'irina-vertex' onwards, so the picked model, mode and dimension were lost
    // and the engine kept its default. Same config shape as Settings › Intelligence
    // — dualEmbedding.primary is what the embed engine actually reads.
    if (canProceed) {
      try {
        window.mnemo?.model?.saveConfig?.({
          embeddingMode: mode,
          embeddingStrategy: MODE_TO_KERNEL_STRATEGY[mode],
          embedModel: effectiveEmbedModel,
          dimFilter,
          dualEmbedding: resolveDualEmbedding(mode, effectiveEmbedModel, dimFilter),
          // Same class of drop as the cloud LLM key in Onboarding.finalize: a key
          // collected on screen and never routed anywhere. Only sent when there is
          // one — an empty string would still count as "configured" downstream.
          ...(mode === 'cloud' && apiKey.trim() ? { apiKeys: { [cloudKeyId]: apiKey.trim() } } : {}),
        });
      } catch (err) {
        // Never block the wizard on a config write — Settings can fix it later.
        console.error('[StepEmbedding] could not persist the embedding choice:', err);
      }
    }

    onNext({
      embedding: mode === 'cloud' ? 'irina-vertex' : 'local',
      embedModel: canProceed ? effectiveEmbedModel : undefined,
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: `${scale}rem` }}>

      {/* ── Top row: Logo + Text size control ──────────────────────────────── */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        {/* Spacer equal to text control width */}
        <div style={{ width: '64px' }} />

        {/* Logo centered */}
        <motion.div
          initial={{ scale: 0.75, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
        >
          <InfinityLogo size={38} />
        </motion.div>

        {textSizeControl(t, textScale, setTextScale)}
      </div>

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div style={{ textAlign: 'center', marginTop: '-6px' }}>
        <p style={{
          fontSize: `${0.625 * scale}rem`, fontWeight: 700, letterSpacing: '0.14em',
          textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '4px',
        }}>
          {t('onboarding.embedding.eyebrow')}
        </p>
        <h2 style={{
          fontSize: `${1.25 * scale}rem`, fontWeight: 600, color: 'var(--text-primary)',
          letterSpacing: '-0.02em', lineHeight: 1.25, marginBottom: '2px',
        }}>
          {t('onboarding.embedding.title')}
        </h2>
        <p style={{ fontSize: `${0.75 * scale}rem`, color: 'var(--text-muted)', lineHeight: 1.4 }}>
          {t('onboarding.embedding.subtitle')}
        </p>
      </div>

      {/* ── Cognitive Engine explanation — collapsible ────────────────────── */}
      {explanationCard(t, explOpen, setExplOpen, scale)}

      {/* ── The enterprise consequence, stated before the choice ─────────────
          Doc 97 §4 rule 4: if the embeddings go out, the network-unplugged
          demonstration dies, because whoever answers them is on the network.
          The cloud rail is NOT removed — an organisation already on Google Cloud
          runs Vertex under its own project and service account, and refusing
          that would be us deciding their infrastructure for them. What is not
          negotiable is that the trade is named before it is made, on the screen
          where it is made. */}
      {enterprise && (
        <div
          data-testid="embedding-enterprise-note"
          style={{
            display: 'flex', alignItems: 'flex-start', gap: '8px',
            padding: '9px 11px', borderRadius: '10px', textAlign: 'left',
            background: 'var(--accent-info-bg)',
            border: '1px solid var(--accent-info-border)',
          }}
        >
          <Building2 size={14} strokeWidth={1.6} color="var(--accent-info-text)" style={{ flexShrink: 0, marginTop: '1px' }} aria-hidden />
          <span style={{ fontSize: `${0.6875 * scale}rem`, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
            {t('onboarding.enterpriseEmbeddingNote')}
          </span>
        </div>
      )}

      {/* ── Mode selector — 3 columns ───────────────────────────────────────── */}
      {modeGrid(t, mode, setMode, scale)}

      {/* What the engine does, in plain words, before any choice (Tony, 30/10). */}
      <div
        data-testid="embedding-how-it-works"
        style={{
          display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 12px', borderRadius: '10px',
          border: '1px solid var(--accent-info-border)', background: 'var(--accent-info-bg)',
        }}
      >
        <Info size={Math.round(15 * scale)} aria-hidden style={{ color: 'var(--accent-info-text)', flexShrink: 0, marginTop: 1 }} />
        <div>
          <p style={{ fontSize: `${0.6875 * scale}rem`, fontWeight: 700, color: 'var(--accent-info-text)', margin: '0 0 4px' }}>
            {t('onboarding.embeddingHow.title')}
          </p>
          <p style={{ fontSize: `${0.5625 * scale}rem`, color: 'var(--text-secondary)', lineHeight: 1.6, margin: 0 }}>
            {t('onboarding.embeddingHow.body')}
          </p>
        </div>
      </div>

      {/* ── Mode description card — dynamic, honest ─────────────────────────── */}
      {modeCard(t, mode, scale)}

      {/* ── Cloud provider section ──────────────────────────────────────────── */}
      {/* hybrid's cloud secondary is ALWAYS Vertex (models.catalog.ts —
          resolveDualEmbedding, "no manual secondary") — there is no provider
          to pick, and hybrid never persists this section's API key at all
          (see handleContinue below). Showing the Jina/OpenAI/Vertex tile grid
          here read as a real choice that silently did nothing. */}
      <StepEmbeddingCloud
        visible={mode === 'cloud'}
        cloudProvider={cloudProvider}
        setCloudProvider={setCloudProvider}
        apiKey={apiKey}
        setApiKey={setApiKey}
        keyVisible={keyVisible}
        setKeyVisible={setKeyVisible}
        scale={scale}
      />

      {/* ── Local model section ─────────────────────────────────────────────── */}
      <StepEmbeddingLocal
        visible={needsLocalModel}
        lang={lang}
        scale={scale}
        dimFilter={dimFilter}
        onDimChange={handleDimChange}
        visibleModels={visibleModels}
        selectedModel={selectedModel}
        onSelectModel={setSelectedModel}
        downloads={downloads}
        onDownload={download}
        onCancelDownload={cancelDownload}
      />

      {/* An English-only model under another language: its search would miss the
          person's own words. In English, the reminder for files in several languages. */}
      {needsLocalModel && languageNotice(t, lang, selectedModel, scale)}

      {/* ── What skipping actually costs — shown only once the skip is armed ─── */}
      <AnimatePresence>
        {!canProceed && needsLocalModel && skipArmed && skipWarning(t, scale)}
      </AnimatePresence>

      {/* ── Continue — gradient ring pill ──────────────────────────────────── */}
      {/* A local model still to fetch: Download is the way on, skipping is a small
          link under it (its confirmation says what it costs). A failed download
          brings Retry, and skipping comes back as a full button: nobody stays stuck. */}
      {!canProceed && needsLocalModel && dlState === 'error' && downloadFailedRow(t, scale, () => download(selectedModel))}
      {wayOn({ t, canProceed, needsLocalModel, dlState, handleContinue, scale, skipArmed, setBtnHover, btnHover, isDownloading })}

    </div>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];

/** Text size toggle — A- · A+. */
function textSizeControl(t: Translate, textScale: number, setTextScale: Dispatch<SetStateAction<number>>): JSX.Element {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: '2px',
      background: 'var(--bg-surface)',
      border: '1px solid var(--border-subtle)',
      borderRadius: '20px', padding: '3px 6px',
      userSelect: 'none',
    }}>
      <button
        onClick={() => setTextScale(s => Math.max(0, s - 1))}
        disabled={textScale === 0}
        title={t('onboarding.embedding.reduceTextSize')}
        style={{
          background: 'none', border: 'none', cursor: textScale === 0 ? 'default' : 'pointer',
          padding: '1px 5px', borderRadius: '10px', fontSize: '11px', fontWeight: 600,
          color: textScale === 0 ? 'var(--text-muted)' : 'var(--text-secondary)',
          transition: 'color 150ms ease-out',
          opacity: textScale === 0 ? 0.4 : 1,
        }}
      >
        A<sup style={{ fontSize: '7px' }}>−</sup>
      </button>
      <div style={{ width: '1px', height: '12px', background: 'var(--border-subtle)' }} />
      <button
        onClick={() => setTextScale(s => Math.min(TEXT_SCALES.length - 1, s + 1))}
        disabled={textScale === TEXT_SCALES.length - 1}
        title={t('onboarding.embedding.increaseTextSize')}
        style={{
          background: 'none', border: 'none', cursor: textScale === TEXT_SCALES.length - 1 ? 'default' : 'pointer',
          padding: '1px 5px', borderRadius: '10px', fontSize: '14px', fontWeight: 600,
          color: textScale === TEXT_SCALES.length - 1 ? 'var(--text-muted)' : 'var(--text-secondary)',
          transition: 'color 150ms ease-out',
          opacity: textScale === TEXT_SCALES.length - 1 ? 0.4 : 1,
        }}
      >
        A<sup style={{ fontSize: '7px' }}>+</sup>
      </button>
    </div>
  );
}

/** Cognitive Engine explanation — collapsible. */
function explanationCard(t: Translate, explOpen: boolean, setExplOpen: Dispatch<SetStateAction<boolean>>, scale: number): JSX.Element {
  return (
    <div style={{
      borderRadius: '10px',
      border: `1px solid ${explOpen ? 'var(--infinity-flow-a)' : 'var(--border-subtle)'}`,
      overflow: 'hidden',
      background: 'var(--bg-surface)',
      boxShadow: explOpen ? '0 0 0 1px var(--infinity-flow-a), 0 0 12px -4px var(--infinity-glow)' : 'none',
      transition: 'border-color 220ms ease-out, box-shadow 220ms ease-out',
    }}>
      <button
        onClick={() => setExplOpen(v => !v)}
        style={{
          width: '100%', padding: '10px 14px',
          background: 'none', border: 'none', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          color: explOpen ? 'var(--text-primary)' : 'var(--text-secondary)',
          fontSize: `${0.75 * scale}rem`, fontWeight: 600, textAlign: 'left',
          transition: 'color 180ms ease-out',
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
          <span style={{
            color: 'var(--infinity-flow-a)',
            fontSize: `${0.8125 * scale}rem`,
            filter: 'drop-shadow(0 0 4px var(--infinity-glow))',
          }}>✦</span>
          <span>{t('onboarding.embedding.explainTitle')}</span>
        </span>
        <motion.span
          animate={{ rotate: explOpen ? 180 : 0 }}
          transition={{ duration: 0.2 }}
          style={{
            fontSize: '11px',
            color: explOpen ? 'var(--infinity-flow-a)' : 'var(--text-muted)',
            display: 'inline-block',
          }}
        >
          ▾
        </motion.span>
      </button>

      <AnimatePresence>
        {explOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            style={{ overflow: 'hidden' }}
          >
            <div style={{
              padding: '0 14px 12px',
              borderTop: '1px solid var(--border-subtle)',
              fontSize: `${0.6875 * scale}rem`,
              color: 'var(--text-muted)', lineHeight: 1.65,
            }}>
              <p style={{ marginTop: '8px' }}>
                {t('onboarding.embedding.explainP1a')}
                <strong style={{ color: 'var(--text-secondary)' }}>{t('onboarding.embedding.explainP1b')}</strong>
                {t('onboarding.embedding.explainP1c')}
              </p>
              <p style={{ marginTop: '5px' }}>
                {t('onboarding.embedding.explainP2a')}
                <em>{t('onboarding.embedding.explainP2b')}</em>
                {t('onboarding.embedding.explainP2c')}
              </p>
              <p style={{ marginTop: '5px' }}>
                {t('onboarding.embedding.explainP3a')}
                <strong style={{ color: 'var(--text-secondary)' }}>{t('onboarding.embedding.explainP3b')}</strong>
                {t('onboarding.embedding.explainP3c')}
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Mode selector — 3 columns. */
function modeGrid(t: Translate, mode: EmbeddingModeId, setMode: (m: EmbeddingModeId) => void, scale: number): JSX.Element {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '5px' }}>
      {MODES.map(m => {
        const isActive = mode === m.id;
        return (
          <motion.button
            key={m.id}
            onClick={() => setMode(m.id)}
            whileTap={{ scale: 0.97 }}
            style={{
              padding: '9px 6px', borderRadius: '10px', cursor: 'pointer',
              textAlign: 'center',
              border: `1px solid ${isActive ? 'var(--active-border)' : 'var(--border-subtle)'}`,
              background: isActive ? 'var(--active-bg)' : 'var(--bg-surface)',
              boxShadow: isActive ? '0 0 0 1px var(--active-border)' : 'none',
              transition: 'all 180ms ease-out',
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px',
            }}
          >
            <span style={{ fontSize: '16px' }}>{m.icon}</span>
            <span style={{
              fontSize: `${0.6875 * scale}rem`, fontWeight: isActive ? 600 : 500,
              color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
              lineHeight: 1.2,
            }}>
              {t(m.labelKey as Parameters<typeof t>[0])}
            </span>
            <span style={{ fontSize: `${0.5625 * scale}rem`, color: 'var(--text-muted)', lineHeight: 1.3 }}>
              {t(m.shortDescKey as Parameters<typeof t>[0])}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}

/** Mode description card — dynamic, honest. */
function modeCard(t: Translate, mode: EmbeddingModeId, scale: number): JSX.Element {
  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={mode}
        initial={{ opacity: 0, y: -4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        style={{
          padding: '10px 12px',
          borderRadius: '10px',
          border: `1px solid ${
            MODE_DESCRIPTIONS[mode].accent === 'success' ? 'var(--accent-success-border, rgba(34,197,94,0.35))'
            : MODE_DESCRIPTIONS[mode].accent === 'warning' ? 'var(--accent-warning-border)'
            : 'var(--border-subtle)'
          }`,
          background: `${
            MODE_DESCRIPTIONS[mode].accent === 'success' ? 'var(--accent-success-bg, rgba(34,197,94,0.06))'
            : MODE_DESCRIPTIONS[mode].accent === 'warning' ? 'var(--accent-warning-bg)'
            : 'var(--bg-panel)'
          }`,
        }}
      >
        <p style={{
          fontSize: `${0.6875 * scale}rem`,
          fontWeight: 700,
          color: MODE_DESCRIPTIONS[mode].accent === 'success'
            ? 'var(--accent-success-text, #16a34a)'
            : MODE_DESCRIPTIONS[mode].accent === 'warning'
              ? 'var(--accent-warning-text)'
              : 'var(--text-secondary)',
          marginBottom: '5px',
        }}>
          {t(MODE_DESCRIPTIONS[mode].titleKey as Parameters<typeof t>[0])}
        </p>
        {MODE_DESCRIPTIONS[mode].lineKeys.map((lineKey, i) => (
          <p key={i} style={{
            fontSize: `${0.5625 * scale}rem`,
            color: 'var(--text-muted)',
            lineHeight: 1.6,
            marginTop: i === 0 ? 0 : '4px',
          }}>
            {t(lineKey as Parameters<typeof t>[0])}
          </p>
        ))}
      </motion.div>
    </AnimatePresence>
  );
}

/**
 * An English-only model under another language: its search would miss the
 * person's own words. In English, the reminder for files in several languages.
 */
function languageNotice(t: Translate, lang: string, selectedModel: string, scale: number): JSX.Element | null {
  const multilingual = EMBED_CATALOG.find(m => m.id === selectedModel)?.tags.includes('multilingual') ?? true;
  if (!lang.startsWith('en') && !multilingual) {
    return (
      <div data-testid="embedding-lang-warning" role="alert" style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--accent-warning-border)', background: 'var(--accent-warning-bg)' }}>
        <p style={{ fontSize: `${0.6875 * scale}rem`, fontWeight: 700, color: 'var(--accent-warning-text)', margin: '0 0 4px' }}>⚠ {t('onboarding.embeddingLang.warnTitle')}</p>
        <p style={{ fontSize: `${0.5625 * scale}rem`, color: 'var(--text-secondary)', lineHeight: 1.6, margin: 0 }}>{t('onboarding.embeddingLang.warnBody')}</p>
      </div>
    );
  }
  if (lang.startsWith('en') && !multilingual) {
    return <p data-testid="embedding-lang-hint" style={{ fontSize: `${0.5625 * scale}rem`, color: 'var(--text-muted)', margin: 0, textAlign: 'center' }}>{t('onboarding.embeddingLang.mixedHint')}</p>;
  }
  return null;
}

/** What skipping actually costs — shown only once the skip is armed. */
function skipWarning(t: Translate, scale: number): JSX.Element {
  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      style={{ overflow: 'hidden' }}
    >
      <div style={{
        padding: '10px 12px', borderRadius: '10px',
        background: 'var(--accent-warning-bg)',
        border: '1px solid var(--accent-warning-border)',
      }}>
        <p style={{
          fontSize: `${0.6875 * scale}rem`, fontWeight: 700,
          color: 'var(--accent-warning-text)', marginBottom: '4px',
        }}>
          {t('onboarding.embedding.skip_warn_title')}
        </p>
        <p style={{ fontSize: `${0.5625 * scale}rem`, color: 'var(--text-muted)', lineHeight: 1.6 }}>
          {t('onboarding.embedding.skip_warn_body')}
        </p>
      </div>
    </motion.div>
  );
}

/** A failed download: why, and Retry. */
function downloadFailedRow(t: Translate, scale: number, retry: () => void): JSX.Element {
  return (
    <div data-testid="embedding-download-failed" role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
      <span style={{ fontSize: `${0.5625 * scale}rem`, color: 'var(--accent-danger-text)' }}>{t('onboarding.embeddingSkip.failed')}</span>
      <button
        type="button"
        onClick={retry}
        style={{ padding: '5px 14px', borderRadius: 999, cursor: 'pointer', fontSize: `${0.5625 * scale}rem`, fontWeight: 600, background: 'var(--bg-surface)', border: '1px solid var(--accent)', color: 'var(--text-primary)' }}
      >
        {t('onboarding.embeddingSkip.retry')}
      </button>
    </div>
  );
}

/** What the way on reads. */
interface WayOn {
  t: Translate;
  canProceed: boolean;
  needsLocalModel: boolean;
  dlState: string | undefined;
  handleContinue: () => void;
  scale: number;
  skipArmed: boolean;
  setBtnHover: (v: boolean) => void;
  btnHover: boolean;
  isDownloading: boolean;
}

/** Continue — gradient ring pill; or, with a local model still to fetch, the skip link. */
function wayOn(d: WayOn): JSX.Element {
  const { t, canProceed, needsLocalModel, dlState, handleContinue, scale, skipArmed, setBtnHover, btnHover, isDownloading } = d;
  return !canProceed && needsLocalModel && dlState !== 'error' ? (
      <button
        type="button"
        data-testid="embedding-skip-link"
        onClick={handleContinue}
        style={{
          alignSelf: 'center', padding: '4px 8px', background: 'none', border: 'none', cursor: 'pointer',
          fontSize: `${0.5625 * scale}rem`, color: skipArmed ? 'var(--accent-warning-text)' : 'var(--text-muted)',
          textDecoration: 'underline', textUnderlineOffset: 3,
        }}
      >
        {skipArmed ? t('onboarding.embedding.skip_confirm') : t('onboarding.embedding.skip_for_now')}
      </button>
    ) : (
      <motion.button
        onClick={handleContinue}
        whileTap={{ scale: 0.972 }}
        onHoverStart={() => setBtnHover(true)}
        onHoverEnd={() => setBtnHover(false)}
        style={{
          width: '100%', padding: '13px 24px', borderRadius: '50px',
          fontSize: `${0.8125 * scale}rem`, fontWeight: 500, letterSpacing: '0.05em',
          cursor: 'pointer',
          background: 'var(--bg-surface)', border: 'none',
          color: btnHover ? 'var(--text-primary)' : 'var(--text-secondary)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px',
          transition: 'color 220ms ease-out, box-shadow 300ms ease-out',
          boxShadow: btnHover
            ? '0 0 0 1.5px var(--infinity-flow-a), 0 0 32px -6px var(--infinity-glow), inset 0 0 24px -10px var(--infinity-glow)'
            : '0 0 0 1px var(--border-subtle)',
        }}
      >
        {!canProceed && needsLocalModel
          ? (skipArmed
              ? t('onboarding.embedding.skip_confirm')
              : t('onboarding.embedding.skip_for_now'))
          : isDownloading
            ? t('onboarding.embedding.continue_downloading')
            : t('onboarding.continue')}
        <motion.span
          animate={{ x: btnHover ? 5 : 0, opacity: btnHover ? 1 : 0.5 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          style={{ display: 'inline-block', fontSize: '14px' }}
        >
          →
        </motion.span>
      </motion.button>
  );
}
