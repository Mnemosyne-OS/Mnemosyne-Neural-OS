// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepSpines — how memory files itself, said once (Tony, 30/10: the sorting
 * is automatic, so the step only explains). It replaces a grid of families to
 * tick that nothing in main or core ever read.
 *
 * The stage on the right (SpinesStage) shows the mechanism and the Dream
 * State. Here: nothing to file by hand, the person's own topics live in the
 * Spine Studio, and for an Obsidian user what becomes of their own filing
 * (core spine-topics.ts: the note's `spine:` key is honoured, tags and
 * folders are offered as topics and filed by a rule the person declares, the
 * rules live in the vault database, never in the notes).
 *
 * @module components/onboarding/steps/StepSpines
 */
import { Check } from 'lucide-react';
import type { OnboardingProfile } from '../Onboarding';
import { useI18n } from '../../../i18n/useI18n';

const OBSIDIAN_LINES = ['obsidianFrontmatter', 'obsidianTags', 'obsidianUntouched'] as const;

interface Props {
  obsidian: boolean;
  onNext: (data: Partial<OnboardingProfile>) => void;
}

export default function StepSpines({ obsidian, onNext }: Props) {
  const { t } = useI18n();
  const tk = (k: string) => t(`onboarding.spines.${k}` as Parameters<typeof t>[0]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', textAlign: 'left' }}>
      <div>
        <p style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '4px' }}>
          {tk('eyebrow')}
        </p>
        <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '-0.02em', lineHeight: 1.25, marginBottom: '4px' }}>
          {tk('title')}
        </h2>
        <p style={{ fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: 1.45 }}>{tk('subtitle')}</p>
      </div>

      {obsidian && (
        <div data-testid="spines-obsidian" style={{ padding: '12px 14px', borderRadius: '10px', background: 'var(--bg-surface)', border: '1px solid var(--accent)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-primary)' }}>{tk('obsidianTitle')}</div>
          {OBSIDIAN_LINES.map(k => (
            <div key={k} style={{ display: 'flex', gap: '8px', fontSize: '12px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
              <Check size={14} style={{ color: 'var(--accent-success-text)', flexShrink: 0, marginTop: 2 }} />
              <span>{tk(k)}</span>
            </div>
          ))}
        </div>
      )}

      <div style={{ padding: '12px 14px', borderRadius: '10px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', fontSize: '12px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
        {t('onboarding.spines.studioNote', { page: t('spineStudio.title') })}
      </div>

      <button
        type="button"
        data-testid="spines-continue"
        onClick={() => onNext({})}
        style={{ width: '100%', padding: '13px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px', color: 'var(--text-primary)', fontSize: '14px', fontWeight: 500, cursor: 'pointer' }}
      >
        {t('onboarding.continue')}
      </button>
    </div>
  );
}
