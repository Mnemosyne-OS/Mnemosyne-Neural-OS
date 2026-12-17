// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BuildHero — the three invitations at the foot of the Apps tab.
 *
 * The third card (Remix) is for anyone who wants to reshape an existing
 * cartridge with their own IDE and share the result on GitHub. It opens the
 * help panel, like the creator card's second button.
 *
 * Split in two because they are two different people. The LEFT card is for a
 * creator: it opens the dev dashboard, where publishing lives and where the
 * license requirement is stated. The RIGHT card is for a user who was handed a
 * cartridge and just wants to run it — a folder or a repo, nothing to publish.
 *
 * They used to be one hero whose only button dropped straight into the submit
 * form, which asked a user to fill in a store submission when all they wanted
 * was to open something a friend sent them.
 *
 * The right card also SHOWS the quota instead of letting it be discovered: one
 * external cartridge is free, an active Engramm lifts the limit. It words MAIN's
 * verdict (`slotVerdict`), never the rule itself: an unread quota states the
 * rule and offers the press, it never claims the slot is free or spent.
 *
 * @module mnemohub/BuildHero
 */
import type { SlotVerdict } from './offCatalog';
import { HUB_CTA } from './hubStyles';
import { requestLicensePurchase } from '../../../lib/licensePurchaseIntent';
import { requestCreation } from '../../../lib/creationOpen';

interface BuildHeroProps {
  t: (key: string) => string;
  /** Creator path — opens the dev dashboard. */
  onCreate: () => void;
  onLearn: () => void;
  /** User path — opens the external-cartridge chooser. */
  onAddExternal: () => void;
  /** Main's answer about the free external slot ('unknown' = not read). */
  slot: SlotVerdict;
  /** Externally-sourced cartridges already present, `null` when unread. */
  externalCount: number | null;
}

export function BuildHero({ t, onCreate, onLearn, onAddExternal, slot, externalCount }: BuildHeroProps) {
  const quotaReached = slot === 'taken';

  const card: React.CSSProperties = {
    flex: '1 1 300px', minWidth: '260px',
    display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '12px',
    padding: '26px 24px', borderRadius: '18px',
    border: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
    boxSizing: 'border-box',
  };

  return (
    <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap' }}>
      {/* ── Creator ─────────────────────────────────────────────────────── */}
      <div style={{
        ...card,
        background: 'radial-gradient(120% 120% at 0% 0%, color-mix(in srgb, var(--hub-accent) 10%, transparent) 0%, color-mix(in srgb, var(--hub-accent) 2%, transparent) 40%, transparent 70%)',
      }}>
        <div style={{
          width: '52px', height: '52px', borderRadius: '15px',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '1.6rem', color: 'var(--hub-accent)',
          background: 'color-mix(in srgb, var(--hub-accent) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-accent) 25%, transparent)',
          boxShadow: '0 0 30px color-mix(in srgb, var(--hub-accent) 16%, transparent)',
        }}>∞</div>

        <div>
          <h2 style={{ margin: '0 0 6px', fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            {t('hub.buildHero.title')}
          </h2>
          <p style={{ margin: 0, fontSize: '0.82rem', lineHeight: 1.5, color: 'var(--text-muted)' }}>
            {t('hub.buildHero.subtitle')}
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: 'auto', paddingTop: '4px' }}>
          <button
            onClick={onCreate}
            style={{
              padding: '9px 18px', borderRadius: '999px', border: 'none', cursor: 'pointer',
              fontSize: '0.8rem', fontWeight: 600, ...HUB_CTA,
              boxShadow: '0 4px 20px color-mix(in srgb, var(--hub-accent) 30%, transparent)',
            }}
          >
            {t('hub.buildHero.cta')}
          </button>
          <button
            onClick={onLearn}
            style={{
              padding: '9px 18px', borderRadius: '999px', cursor: 'pointer',
              fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)',
              background: 'transparent', border: '1px solid var(--border-subtle, rgba(255,255,255,0.14))',
            }}
          >
            {t('hub.buildHero.learn')}
          </button>
          {/* The Création screen (doc 270, beta): an app written from a request,
              the shortest way to see what a cartridge can be. */}
          <button
            data-testid="build-hero-try-creation"
            onClick={() => requestCreation()}
            style={{
              padding: '9px 18px', borderRadius: '999px', cursor: 'pointer',
              fontSize: '0.8rem', fontWeight: 600, color: 'var(--hub-accent)',
              background: 'color-mix(in srgb, var(--hub-accent) 10%, transparent)',
              border: '1px solid color-mix(in srgb, var(--hub-accent) 35%, transparent)',
            }}
          >
            ✨ {t('hub.buildHero.tryCreation')}
          </button>
        </div>
      </div>

      {/* ── User ────────────────────────────────────────────────────────── */}
      <div style={{
        ...card,
        background: 'radial-gradient(120% 120% at 0% 0%, color-mix(in srgb, var(--accent-violet) 10%, transparent) 0%, color-mix(in srgb, var(--accent-violet) 2%, transparent) 40%, transparent 70%)',
      }}>
        <div style={{
          width: '52px', height: '52px', borderRadius: '15px',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '1.5rem',
          background: 'var(--accent-obsidian-bg)', border: '1px solid var(--accent-obsidian-border)',
        }}>📦</div>

        <div>
          <h2 style={{ margin: '0 0 6px', fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            {t('hub.external.heroTitle')}
          </h2>
          <p style={{ margin: 0, fontSize: '0.82rem', lineHeight: 1.5, color: 'var(--text-muted)' }}>
            {t('hub.external.heroSubtitle')}
          </p>
        </div>

        {/* The rule, stated up front — the free tier and what lifts it. */}
        <div style={{
          fontSize: '0.75rem', lineHeight: 1.45,
          color: quotaReached ? 'var(--accent-warning-text)' : 'var(--text-secondary)',
        }}>
          {quotaReached
            ? t('hub.external.heroQuotaReached').replace('{n}', String(externalCount ?? '—'))
            : slot === 'lifted'
              ? t('hub.external.heroUnlimited')
              // 'free' and 'unknown' both state the rule, which is true either way.
              : t('hub.external.heroFreeSlot')}
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: 'auto', paddingTop: '4px' }}>
          <button
            onClick={() => { if (!quotaReached) onAddExternal(); }}
            disabled={quotaReached}
            title={quotaReached ? t('hub.external.errQuota') : undefined}
            style={{
              padding: '9px 18px', borderRadius: '999px', cursor: quotaReached ? 'not-allowed' : 'pointer',
              fontSize: '0.8rem', fontWeight: 700,
              color: quotaReached ? 'var(--text-muted)' : 'var(--accent-obsidian-text)',
              background: quotaReached ? 'transparent' : 'var(--accent-obsidian-bg)',
              border: `1px solid ${quotaReached ? 'var(--border-subtle)' : 'var(--accent-obsidian-border)'}`,
            }}
          >
            {quotaReached ? '🔒' : '＋'} {t('hub.external.heroCta')}
          </button>

          {/* The only failure here with a way out that is not "try again". */}
          {quotaReached && (
            <button
              // Straight to the purchase, prepared — not a wallet to search.
              onClick={() => requestLicensePurchase()}
              style={{
                padding: '9px 18px', borderRadius: '999px', cursor: 'pointer',
                fontSize: '0.8rem', fontWeight: 600,
                color: 'var(--accent-warning-text)', background: 'transparent',
                border: '1px solid var(--accent-warning-border)',
              }}
            >
              🔑 {t('hub.slotConfirm.getLicense')}
            </button>
          )}
        </div>
      </div>

      {/* ── Remix ───────────────────────────────────────────────────────── */}
      <div data-testid="build-hero-remix" style={{
        ...card,
        background: 'radial-gradient(120% 120% at 0% 0%, color-mix(in srgb, var(--hub-green) 10%, transparent) 0%, color-mix(in srgb, var(--hub-green) 2%, transparent) 40%, transparent 70%)',
      }}>
        <div style={{
          width: '52px', height: '52px', borderRadius: '15px',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '1.5rem',
          background: 'color-mix(in srgb, var(--hub-green) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-green) 25%, transparent)',
        }}>🧩</div>

        <div>
          <h2 style={{ margin: '0 0 6px', fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            {t('hub.banner.remixTitle')}
          </h2>
          <p style={{ margin: 0, fontSize: '0.82rem', lineHeight: 1.5, color: 'var(--text-muted)' }}>
            {t('hub.banner.remixSubtitle')}
          </p>
        </div>

        <span style={{
          fontSize: '0.7rem', fontWeight: 600, color: 'var(--hub-green)',
          background: 'color-mix(in srgb, var(--hub-green) 14%, transparent)',
          border: '1px solid color-mix(in srgb, var(--hub-green) 40%, transparent)',
          borderRadius: '999px', padding: '2px 10px',
        }}>
          {t('hub.banner.remixBadge')}
        </span>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: 'auto', paddingTop: '4px' }}>
          <button
            onClick={onLearn}
            style={{
              padding: '9px 18px', borderRadius: '999px', cursor: 'pointer',
              fontSize: '0.8rem', fontWeight: 600, color: 'var(--hub-green)',
              background: 'color-mix(in srgb, var(--hub-green) 12%, transparent)',
              border: '1px solid color-mix(in srgb, var(--hub-green) 35%, transparent)',
            }}
          >
            {t('hub.banner.remixCta')}
          </button>
        </div>
      </div>
    </div>
  );
}
