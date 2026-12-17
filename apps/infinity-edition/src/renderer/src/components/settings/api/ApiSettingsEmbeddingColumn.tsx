// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ApiSettingsEmbeddingColumn — the Memory tab of Settings › Intelligence: the
 * embedding mode (local / cloud / hybrid) and the model that serves it. Its
 * card (ApiSettings) carries the title.
 *
 * Kept as its own block because the embedder is the one choice that cannot be
 * changed casually: switching it after indexing puts the new vectors in a
 * different space from the old ones, which is why the hybrid banner explains
 * itself here rather than after the fact.
 */
import { motion, AnimatePresence } from 'framer-motion';
import { DimensionFilter } from './DimensionFilter';
import { EmbedModelList } from './EmbedModelList';
import { EmbeddingModeSelector } from './EmbeddingModeSelector';
import type { EmbeddingModeId } from './embeddingModes';
import { ALL_DIMS, type DownloadState } from './models.catalog';
import { GlyphBolt } from '../../ui/Glyphs';

type EmbedEntry = Parameters<typeof EmbedModelList>[0]['models'][number];

export interface ApiSettingsEmbeddingColumnProps {
  embeddingMode: EmbeddingModeId;
  setEmbeddingMode_: (v: EmbeddingModeId) => void;
  embedModel: string;
  setEmbed_: (v: string) => void;
  /** Dimension the list is filtered to — switching it after indexing is the
   *  choice this column exists to make deliberate. */
  dimFilter: number;
  setDimFilter_: (v: number) => void;
  localModels: EmbedEntry[];
  cloudModels: EmbedEntry[];
  visibleModels: EmbedEntry[];
  downloads: Record<string, DownloadState>;
  download: (id: string) => void;
  cancelDownload: (id: string) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export default function ApiSettingsEmbeddingColumn(p: ApiSettingsEmbeddingColumnProps) {
  const {
    embeddingMode, setEmbeddingMode_, embedModel, setEmbed_, dimFilter, setDimFilter_,
    localModels, cloudModels, visibleModels, downloads, download, cancelDownload, t,
  } = p;
  return (
  <>
    {/* Said once, before the choice it is about. The guard dialog does the real
        work when the model changes; this line keeps the choice deliberate. */}
    <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>{t('api.col01.warning')}</div>

    {/* Unified 3-mode selector */}
    <EmbeddingModeSelector mode={embeddingMode} onChange={setEmbeddingMode_} />

    {/* Hybrid info banner */}
    <AnimatePresence>
      {embeddingMode === 'hybrid' && (
        <motion.div
          initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }} style={{ overflow: 'hidden' }}
        >
          <div style={{
            marginTop: '8px', padding: '8px 10px', borderRadius: '8px', fontSize: '11px',
            background: 'var(--accent-warning-bg)', border: '1px solid var(--accent-warning-border)',
            color: 'var(--accent-warning-text)', lineHeight: 1.5,
            display: 'flex', alignItems: 'flex-start', gap: '7px',
          }}>
            <span style={{ marginTop: '1px' }}><GlyphBolt size={11} /></span>
            <span>{t('api.col01.mode_hybrid_desc')}</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>

    {/* Model picker — local models for local/hybrid, cloud for cloud */}
    <div style={{ marginTop: '12px' }}>
      <DimensionFilter
        dims={ALL_DIMS}
        active={dimFilter}
        label={embeddingMode === 'cloud' ? t('api.col01.dimensions') : t('api.col01.primary')}
        onSelect={d => {
          setDimFilter_(d);
          const first = (embeddingMode === 'cloud' ? cloudModels : localModels).find(m => m.dims === d);
          if (first) setEmbed_(first.id);
        }}
      />

      {/* The empty states below were the only two strings in this column written
          in English in the source (CLAUDE rule 2): a French or Chinese install was
          told what to do next in a language it had not asked for. */}
      <div style={{ marginTop: '8px' }}>
        {visibleModels.length > 0 ? (
          <EmbedModelList
            models={visibleModels}
            selected={embedModel} onSelect={setEmbed_}
            downloads={downloads} onDownload={download} onCancel={cancelDownload}
          />
        ) : (
          <div style={{ padding: '12px', textAlign: 'center', fontSize: '11px', color: 'var(--text-muted)' }}>
            — {embeddingMode === 'cloud' ? t('api.col01.empty_cloud') : t('api.col01.empty_local')}
          </div>
        )}
      </div>
    </div>
  </>
  );
}
