// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HuggingFaceLink — the Hugging Face mark, as a link to the repository a model
 * comes from (Tony, 30/10): on the memory, intelligence and voice steps, beside
 * each model the app downloads from there. The repositories are the ones main
 * fetches (modelSources). The click never selects the card it sits in.
 *
 * @module components/onboarding/HuggingFaceLink
 */
import type { MouseEvent } from 'react';
import { useI18n } from '../../i18n/useI18n';

/** Hugging Face's smiling face, in its own colours (overridable by the theme). */
function HuggingFaceMark({ size }: { size: number }) {
  const face = 'var(--brand-huggingface-face, #FFD21E)';
  const hands = 'var(--brand-huggingface-hands, #FF9D0B)';
  const ink = 'var(--brand-huggingface-ink, #3A3B45)';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="11" r="9.5" fill={face} />
      <circle cx="8.6" cy="8.8" r="1.3" fill={ink} />
      <circle cx="15.4" cy="8.8" r="1.3" fill={ink} />
      <path d="M7.6 12.2 Q12 17.2 16.4 12.2 Z" fill={ink} />
      <ellipse cx="5.2" cy="18.6" rx="3" ry="2.3" fill={hands} />
      <ellipse cx="18.8" cy="18.6" rx="3" ry="2.3" fill={hands} />
    </svg>
  );
}

interface Props {
  /** `owner/name` on huggingface.co. */
  repo: string;
  size?: number;
  /** Shows « Hugging Face ↗ » beside the mark. */
  withLabel?: boolean;
}

export default function HuggingFaceLink({ repo, size = 16, withLabel = false }: Props) {
  const { t } = useI18n();
  const open = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    window.mnemo.openExternal(`https://huggingface.co/${repo}`)
      .catch((err: unknown) => console.warn('[HuggingFaceLink] link failed:', err));
  };
  return (
    <span
      role="link"
      tabIndex={0}
      data-testid={`hf-link-${repo}`}
      aria-label={`${t('onboarding.embedding.sourceLink')} · ${repo}`}
      title={`huggingface.co/${repo}`}
      onClick={open}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); e.preventDefault(); window.mnemo.openExternal(`https://huggingface.co/${repo}`).catch((err: unknown) => console.warn('[HuggingFaceLink] link failed:', err)); } }}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0, cursor: 'pointer', lineHeight: 0, fontSize: 10.5, color: 'var(--text-muted)' }}
    >
      <HuggingFaceMark size={size} />
      {withLabel && <span style={{ lineHeight: 1.2 }}>{t('onboarding.embedding.sourceLink')}</span>}
    </span>
  );
}
