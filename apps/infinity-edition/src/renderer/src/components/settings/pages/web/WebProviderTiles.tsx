// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WebProviderTiles — the ways the chat can reach the web, as tiles.
 *
 * Rendered twice by the page: Hermes alone at the top ("the simplest"), and
 * SearXNG + Jina inside "Advanced mode".
 *
 * The choice used to hide in a dropdown behind "Pro mode". It is the first
 * decision a person makes on this page, and the two routes speak to two
 * different people: one wants it working in a click and does not mind where a
 * search about cat photos goes; the other searches for competitors and must
 * not leave a trace. Each tile says, in two badges, what it costs: the effort
 * and where the searches go.
 *
 * @module settings/pages/web/WebProviderTiles
 */
import { Check, KeyRound, ShieldCheck, Zap } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import type { WebProviderId } from './webProviderModel';

interface Props {
  /** Which tiles this group shows (the page renders a simple and an advanced group). */
  ids: readonly WebProviderId[];
  /** The group's heading, already translated. */
  title: string;
  provider: WebProviderId;
  onPick: (p: WebProviderId) => void;
  /** Disabled while a switch is being saved. */
  busy?: boolean;
  /** Its card already shows the title (Settings › Web): the group keeps it as its accessible name only. */
  hideTitle?: boolean;
}

const ICONS = { hermes: Zap, searxng: ShieldCheck, jina: KeyRound } as const;

/** Badge tone: `ok` = a strength, `warn` = a cost the person should see. */
const BADGES: Record<WebProviderId, Array<{ key: string; tone: 'ok' | 'warn' }>> = {
  hermes: [{ key: 'web.tileBadgeOneClick', tone: 'ok' }, { key: 'web.tileBadgeThirdParty', tone: 'warn' }],
  searxng: [{ key: 'web.tileBadgeConfidential', tone: 'ok' }, { key: 'web.tileBadgeDocker', tone: 'warn' }],
  jina: [{ key: 'web.tileBadgeFreeKey', tone: 'ok' }, { key: 'web.tileBadgeJinaSees', tone: 'warn' }],
};

export function WebProviderTiles({ ids, title, provider, onPick, busy, hideTitle = false }: Props): JSX.Element {
  const { t } = useI18n();
  return (
    <div style={{ marginBottom: hideTitle ? 0 : '22px' }}>
      {!hideTitle && (
        <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600, marginBottom: '10px' }}>
          {title}
        </div>
      )}
      <div
        role="radiogroup"
        aria-label={title}
        style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}
      >
        {ids.map(id => {
          const Icon = ICONS[id];
          const active = provider === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`web-tile-${id}`}
              disabled={busy}
              onClick={() => onPick(id)}
              style={{
                position: 'relative', textAlign: 'left', padding: '14px 14px 12px',
                borderRadius: '12px', cursor: busy ? 'wait' : 'pointer',
                background: active ? 'var(--accent-soft)' : 'var(--bg-void, #121212)',
                border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                color: 'var(--text-primary)', display: 'flex', flexDirection: 'column', gap: '8px',
                transition: 'border-color 150ms, background 150ms',
              }}
            >
              {active && (
                <span style={{
                  position: 'absolute', top: 10, right: 10, display: 'flex', alignItems: 'center', gap: 4,
                  fontSize: '10px', fontWeight: 600, color: 'var(--accent)',
                }}>
                  <Check size={12} /> {t('web.tileActive')}
                </span>
              )}
              <Icon size={22} style={{ color: active ? 'var(--accent)' : 'var(--text-secondary)' }} />
              <div style={{ fontSize: '14px', fontWeight: 600 }}>{t(`web.tile_${id}`)}</div>
              <div style={{ fontSize: '11px', lineHeight: 1.5, color: 'var(--text-muted)' }}>
                {t(`web.tile_${id}Body`)}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: 'auto' }}>
                {BADGES[id].map(b => (
                  <span key={b.key} style={{
                    fontSize: '10px', padding: '2px 7px', borderRadius: '999px',
                    color: b.tone === 'ok' ? 'var(--accent-success-text)' : 'var(--accent-warning-text)',
                    background: b.tone === 'ok' ? 'var(--accent-success-bg)' : 'var(--accent-warning-bg)',
                    border: `1px solid ${b.tone === 'ok' ? 'var(--accent-success-border)' : 'var(--accent-warning-border)'}`,
                  }}>{t(b.key)}</span>
                ))}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
