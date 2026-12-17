// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PacksTab — the Memory Packs tab's own mood: the violet glow and the brain.
 *
 * The tab lists the catalog's Memory cartridges (doc 135). `PacksTab` is its
 * empty state and says what a pack is; `PacksHero` is the same mood, compact,
 * above the grid once packs are listed — the tab must not turn into a plain
 * copy of Apps the moment it has cards. Fully static (only `t`).
 *
 * @module mnemohub/PacksTab
 */
import type { ReactNode } from 'react';
import { BrainInfinityIcon } from './BrainInfinityIcon';

/** The tab's glow, shared by the empty panel and the hero band. */
const PACKS_GLOW = 'radial-gradient(130% 120% at 50% 0%, color-mix(in srgb, var(--accent-violet, #7c4dff) 14%, transparent) 0%, color-mix(in srgb, var(--hub-accent) 5%, transparent) 38%, transparent 72%)';

/** The compact band above the listed packs (and the grid sits inside its glow). */
export function PacksHero({ t, compact, children }: { t: (key: string) => string; compact: boolean; children: ReactNode }) {
  return (
    <div style={{
      borderRadius: '18px', border: '1px solid var(--border-subtle)', background: PACKS_GLOW,
      padding: compact ? '16px' : '24px 28px 28px',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: compact ? '12px' : '18px', marginBottom: compact ? '16px' : '24px' }}>
        <div style={{
          width: compact ? '48px' : '64px', height: compact ? '48px' : '64px', borderRadius: '16px', flexShrink: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--accent-violet, #7c4dff) 30%, transparent)',
          boxShadow: '0 0 36px color-mix(in srgb, var(--accent-violet, #7c4dff) 22%, transparent)',
        }}><BrainInfinityIcon size={compact ? 32 : 44} /></div>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ margin: '0 0 4px', fontSize: compact ? '1.1rem' : '1.35rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            {t('hub.packs.emptyTitle')}
          </h2>
          <p style={{ margin: 0, fontSize: '0.85rem', lineHeight: 1.5, color: 'var(--text-muted)' }}>
            {t('hub.packs.heroSubtitle')}
          </p>
        </div>
      </div>
      {children}
    </div>
  );
}

export function PacksTab({ t }: { t: (key: string) => string }) {
  return (
    <div style={{
      position: 'relative', overflow: 'hidden',
      borderRadius: '18px', border: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
      background: PACKS_GLOW,
      padding: '48px 36px', textAlign: 'center',
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '20px',
    }}>
      <span style={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--accent-obsidian-text)' }}>
        {t('hub.packs.emptyEyebrow')}
      </span>
      <div style={{
        width: '96px', height: '96px', borderRadius: '24px',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--accent-violet, #7c4dff) 30%, transparent)',
        boxShadow: '0 0 48px color-mix(in srgb, var(--accent-violet, #7c4dff) 22%, transparent)',
      }}><BrainInfinityIcon size={72} /></div>
      <div>
        <h2 style={{ margin: '0 0 10px', fontSize: '1.7rem', fontWeight: 700, color: 'var(--text-primary)' }}>
          {t('hub.packs.emptyTitle')}
        </h2>
        <p style={{ margin: '0 auto', maxWidth: '520px', fontSize: '0.9rem', lineHeight: 1.55, color: 'var(--text-muted)' }}>
          {t('hub.packs.emptySubtitle')}
        </p>
      </div>

      {/* Two value props */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', width: '100%', maxWidth: '620px', marginTop: '4px' }}>
        <div style={{ textAlign: 'left', padding: '16px', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: '1.4rem', marginBottom: '8px' }}>📦</div>
          <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px' }}>{t('hub.packs.featImportTitle')}</div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>{t('hub.packs.featImportDesc')}</div>
        </div>
        <div style={{ textAlign: 'left', padding: '16px', borderRadius: '12px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
          <div style={{ fontSize: '1.4rem', marginBottom: '8px' }}>🤝</div>
          <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px' }}>{t('hub.packs.featShareTitle')}</div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>{t('hub.packs.featShareDesc')}</div>
        </div>
      </div>

      <p style={{ margin: '6px 0 0', fontSize: '0.92rem', fontWeight: 500, background: 'linear-gradient(135deg, var(--accent-obsidian-text), var(--hub-accent-2))', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>
        {t('hub.packs.emptyTagline')}
      </p>
    </div>
  );
}
