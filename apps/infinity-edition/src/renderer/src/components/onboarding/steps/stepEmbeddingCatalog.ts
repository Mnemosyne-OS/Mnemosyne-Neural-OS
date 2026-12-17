// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * stepEmbeddingCatalog — the tables the onboarding embedding step reads from:
 * the dimension pills and what each dimension actually means, the three cloud
 * embedding providers, the three modes and the honest paragraph behind each,
 * and the accessibility text scales.
 *
 * Prose, not logic. It sits apart from StepEmbedding so the wording can be
 * revised without opening a 900-line component, and so the two view halves
 * (cloud / local) can read the same tables without importing each other.
 */
import { type EmbeddingModeId } from '../../settings/api/embeddingModes';

// Dimension options shown in onboarding (labels are numeric, no translation)
export const DIM_OPTIONS = [
  { d: 384,  label: '384D'  },
  { d: 512,  label: '512D'  },
  { d: 768,  label: '768D'  },
  { d: 1024, label: '1024D' },
  { d: 1536, label: '1536D' },
];

// Embedding-specific cloud providers (logo id must match providerLogos.tsx).
// `label` is a brand name and stays untranslated; `hintKey` is an i18n key.
export const EMBED_CLOUD_PROVIDERS = [
  { id: 'jina-cloud',   logoId: 'local',       label: 'Jina AI',   hintKey: 'onboarding.embedding.providerHintJina',   placeholder: 'jina_...' },
  { id: 'openai-embed', logoId: 'openai',      label: 'OpenAI',    hintKey: 'onboarding.embedding.providerHintOpenai', placeholder: 'sk-...' },
  { id: 'vertex-embed', logoId: 'google-cloud',label: 'Vertex AI', hintKey: 'onboarding.embedding.providerHintVertex', placeholder: '{ "type": "service_account", ... }' },
] as const;
export type CloudEmbedProviderId = typeof EMBED_CLOUD_PROVIDERS[number]['id'];

// i18n keys of the explanation per selected dimension (resolved with t() in the view)
export const DIM_DESCRIPTIONS: Record<number, { titleKey: string; detailKey: string }> = {
  384:  { titleKey: 'onboarding.embedding.dim384Title',  detailKey: 'onboarding.embedding.dim384Detail' },
  512:  { titleKey: 'onboarding.embedding.dim512Title',  detailKey: 'onboarding.embedding.dim512Detail' },
  768:  { titleKey: 'onboarding.embedding.dim768Title',  detailKey: 'onboarding.embedding.dim768Detail' },
  1024: { titleKey: 'onboarding.embedding.dim1024Title', detailKey: 'onboarding.embedding.dim1024Detail' },
  1536: { titleKey: 'onboarding.embedding.dim1536Title', detailKey: 'onboarding.embedding.dim1536Detail' },
};

// Mode cards: horizontal 3-col grid
export const MODES: Array<{ id: EmbeddingModeId; icon: string; labelKey: string; shortDescKey: string }> = [
  { id: 'local',  icon: '🔒', labelKey: 'api.col01.mode_local_label',  shortDescKey: 'onboarding.embedding.modeLocalDesc' },
  { id: 'cloud',  icon: '🌐', labelKey: 'api.col01.mode_cloud_label',  shortDescKey: 'onboarding.embedding.modeCloudDesc' },
  { id: 'hybrid', icon: '⚡', labelKey: 'api.col01.mode_hybrid_label', shortDescKey: 'onboarding.embedding.modeHybridDesc' },
];

// Detailed explanation per mode: honest, human, not marketing (i18n keys)
export const MODE_DESCRIPTIONS: Record<EmbeddingModeId, {
  accent: 'success' | 'warning' | 'neutral';
  titleKey: string;
  lineKeys: string[];
}> = {
  local: {
    accent: 'success',
    titleKey: 'onboarding.embedding.modeLocalTitle',
    lineKeys: [
      'onboarding.embedding.modeLocalLine1',
      'onboarding.embedding.modeLocalLine2',
      'onboarding.embedding.modeLocalLine3',
    ],
  },
  cloud: {
    accent: 'warning',
    titleKey: 'onboarding.embedding.modeCloudTitle',
    lineKeys: [
      'onboarding.embedding.modeCloudLine1',
      'onboarding.embedding.modeCloudLine2',
      'onboarding.embedding.modeCloudLine3',
      'onboarding.embedding.modeCloudLine4',
    ],
  },
  hybrid: {
    accent: 'neutral',
    titleKey: 'onboarding.embedding.modeHybridTitle',
    lineKeys: [
      'onboarding.embedding.modeHybridLine1',
      'onboarding.embedding.modeHybridLine2',
      'onboarding.embedding.modeHybridLine3',
    ],
  },
};

// Text size levels: index 0=small, 1=normal, 2=large
export const TEXT_SCALES = [0.88, 1, 1.13] as const;
