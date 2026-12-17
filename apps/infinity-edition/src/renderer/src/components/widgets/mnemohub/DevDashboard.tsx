// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevDashboard — the creator's cockpit, opened from the animated "Dev Dashboard"
 * tile on the MnemoHub "My apps" tab.
 *
 * Full-screen overlay (same shell as SubmitAppForm) unifying what used to be
 * buried behind the submit modal: headline metrics computed from REAL local data
 * (submission pipeline + linked dev cartridges — no fabricated install/revenue
 * numbers), a per-app CRM list with lifecycle actions, and the existing dev
 * workbench (linked cartridges, orphan maintenance, kanban) via DevAppsPanel.
 *
 * All handlers are owned by MnemohubWidget and passed down, so this component
 * stays a pure view over the parent's submission state.
 *
 * @module widgets/mnemohub/DevDashboard
 */
import { useState, type CSSProperties } from 'react';
import { Banknote, ChevronDown } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { DevAppsPanel } from './DevAppsPanel';
import { StoreEconomyTeaser, ECONOMY_CSS } from './StoreEconomyTeaser';
import { DevMetricsRow } from './DevDashboardParts';
import { HUB_ACTION_BTN } from './hubStyles';
import { OPAQUE_PANEL_BG } from '../widgetShellStyles';
import { SovereignIdentityCard } from '../wallet/SovereignIdentityCard';
import type { Submission, DevMetrics } from './submissionShared';

interface Props {
  groups: Submission[][];
  metrics: DevMetrics;
  refreshing: boolean;
  /** Active Engramm license → unlocks claiming the creator pseudonym. */
  /** `null` = not read yet: nothing is locked, the gate checks on submit. */
  licensed: boolean | null;
  onClose: () => void;
  onRefresh: () => void;
  onAddApp: () => void;
}

/** Future creator payment mechanics (doc 60) — none are wired to real money yet.
 *  Shown as sober "soon activated" placeholders, deliberately carrying NO number
 *  — a fabricated 0 would read as "nothing earned" instead of "not built yet". */
const PAYMENT_TILES = [
  { id: 'revenue', icon: '💵' },
  { id: 'payout', icon: '🏦' },
  { id: 'regie', icon: '📣' },
  { id: 'topup', icon: '💳' },
] as const;

/**
 * The Économie disclosure. It used to wear `HUB_ACTION_BTN` — the same neutral
 * hairline as "Voir le repo" on every app row — so the one control that opens
 * the revenue model was indistinguishable from a dozen row actions and simply
 * was not seen.
 *
 * Accent WASH + inset ring rather than a saturated fill (doc 59 §1.2): loud
 * enough to be the thing you notice in that band, without shouting like a
 * primary CTA for a section where nothing is billed yet.
 */
const economyBtn: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: '7px',
  background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 16%, transparent)',
  boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--accent-violet, #7c4dff) 40%, transparent)',
  border: 'none', borderRadius: '8px',
  color: 'var(--accent-violet, #7c4dff)',
  fontSize: '0.76rem', fontWeight: 600, letterSpacing: '0.01em',
  padding: '7px 14px', cursor: 'pointer', outline: 'none',
  // No inline `transition` on purpose: `.hub-action-btn` already animates all
  // 150ms, and an inline one would override it and kill the press feedback.
};

export function DevDashboard({
  groups, metrics, refreshing, licensed,
  onClose, onRefresh, onAddApp,
}: Props) {
  const { t } = useI18n();
  // Only a license READ as absent locks; an unread one never accuses.
  const locked = licensed === false;
  // Collapsed by default — the full teaser (glow/float animations, big CTA) reads
  // as marketing and clashed against the dashboard's flat tiles when always-on.
  const [economyOpen, setEconomyOpen] = useState(false);

  return (
    <div style={{ position: 'absolute', inset: 0, background: OPAQUE_PANEL_BG, zIndex: 30, display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
      <div style={{ padding: '24px 28px', maxWidth: '1500px', width: '100%', margin: '0 auto', boxSizing: 'border-box' }}>

        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '18px' }}>
          <div>
            <h1 style={{ margin: '0 0 4px 0', fontSize: '1.3rem', fontWeight: 500, color: 'var(--text-primary)' }}>
              <span className="hub-dev-inf">∞</span> {t('hub.dev.title')}
            </h1>
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{t('hub.dev.subtitle')}</p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
            {groups.some(g => g.some(s => s.serverId)) && (
              <button onClick={onRefresh} disabled={refreshing} className="hub-action-btn"
                style={{ ...HUB_ACTION_BTN, opacity: refreshing ? 0.6 : 1 }}>
                {refreshing ? t('hub.submit.refreshingStatuses') : `↻ ${t('hub.submit.refreshStatuses')}`}
              </button>
            )}
            {/* Publishing needs an active Engramm. Disabled rather than hidden:
                a creator has to know the door exists and what opens it. */}
            <button
              onClick={() => { if (!locked) onAddApp(); }}
              disabled={locked}
              title={locked ? t('hub.dev.licenseGate.title') : undefined}
              className="hub-action-btn"
              style={{
                ...HUB_ACTION_BTN,
                background: !locked ? 'var(--active-bg)' : 'transparent',
                border: `1px solid ${!locked ? 'var(--active-border)' : 'var(--border-subtle)'}`,
                color: !locked ? 'var(--text-primary)' : 'var(--text-muted)',
                cursor: !locked ? 'pointer' : 'not-allowed',
              }}>
              {locked ? '🔒' : '＋'} {t('hub.submit.addMyApp')}
            </button>
            <button onClick={onClose} className="hub-action-btn" style={HUB_ACTION_BTN}>
              ✕ {t('hub.submit.close')}
            </button>
          </div>
        </div>

        {/* The gate, stated before anything else in the cockpit: metrics and a
            CRM are meaningless to someone who cannot publish yet. */}
        {locked && (
          <div style={{
            display: 'flex', flexDirection: 'column', gap: '6px',
            padding: '12px 14px', borderRadius: '12px', marginBottom: '14px',
            background: 'var(--accent-warning-bg)', border: '1px solid var(--accent-warning-border)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '15px', lineHeight: 1 }}>🔒</span>
              <span style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--accent-warning-text)' }}>
                {t('hub.dev.licenseGate.title')}
              </span>
            </div>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              {t('hub.dev.licenseGate.body')}
            </span>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              {t('hub.dev.licenseGate.where')}
            </span>
            {/* Sends the creator to the one place that resolves this. Closing the
                dashboard first is deliberate: the wallet opens on the canvas
                BEHIND this full-screen overlay, so leaving it up would front a
                widget nobody can see and read as a dead button. */}
            <button
              onClick={() => {
                onClose();
                window.dispatchEvent(new CustomEvent('mnemo:open-wallet'));
              }}
              className="hub-action-btn"
              style={{
                alignSelf: 'flex-start', marginTop: '4px',
                padding: '7px 14px', borderRadius: '999px',
                border: '1px solid var(--accent-warning-border)',
                background: 'var(--accent-warning-bg)',
                color: 'var(--accent-warning-text)',
                fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer',
              }}
            >
              {t('hub.dev.licenseGate.cta')}
            </button>
          </div>
        )}

        {/* Creator identity — a slim strip: your public pseudonym is the first
            thing in the cockpit (license-gated). The activated-license count it
            carries in the wallet lives here as a metric tile instead. */}
        <div style={{ marginBottom: '14px' }}>
          <SovereignIdentityCard isLicenseActive={licensed} variant="inline" />
        </div>

        {/* Headline metrics — real data only */}
        <div style={{ marginBottom: '26px' }}>
          <DevMetricsRow metrics={metrics} />
        </div>

        {/* The app list lives in the My apps tab only (one list, 2026-10-08). */}

        {/* Économie — the ecosystem's revenue model (doc 60). Nothing here is
            wired to real money yet, so every tile carries NO number: a "Bientôt
            activé" badge, never a fabricated 0. The full pitch (StoreEconomyTeaser)
            is collapsed by default so its marketing-grade glow/CTA doesn't clash
            with the dashboard's flat tiles — expand to read it. */}
        <div style={{ marginTop: '30px', paddingTop: '22px', borderTop: '1px solid var(--border-subtle)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '4px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '0.86rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              <Banknote size={15} style={{ color: 'var(--accent-violet, #7c4dff)' }} />
              {t('hub.dev.economy.title')}
            </div>
            <button
              onClick={() => setEconomyOpen(v => !v)}
              aria-expanded={economyOpen}
              className="hub-action-btn"
              style={economyBtn}
            >
              <Banknote size={14} />
              {economyOpen ? t('hub.dev.economy.collapse') : t('hub.dev.economy.expand')}
              {/* The chevron carries the open/closed state, so the label no
                  longer has to smuggle an arrow into three translations. */}
              <ChevronDown
                size={13}
                style={{
                  transform: economyOpen ? 'rotate(180deg)' : 'none',
                  transition: 'transform 200ms cubic-bezier(0.16,1,0.3,1)',
                }}
              />
            </button>
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: '12px' }}>
            {t('hub.dev.economy.subtitle')}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            {PAYMENT_TILES.map(tile => (
              <div key={tile.id} style={{
                flex: '1 1 160px', minWidth: '160px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
                borderRadius: '12px', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '8px',
              }}>
                <span style={{ fontSize: '1.1rem' }}>{tile.icon}</span>
                <span style={{ fontSize: '0.78rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
                  {t(`hub.dev.economy.tile.${tile.id}`)}
                </span>
                <span style={{
                  alignSelf: 'flex-start', fontSize: '0.62rem', fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase',
                  color: 'var(--text-muted)', background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
                  borderRadius: '999px', padding: '2px 9px',
                }}>
                  {t('hub.dev.economy.soonBadge')}
                </span>
              </div>
            ))}
          </div>

          {economyOpen && (
            <div style={{ marginTop: '18px' }}>
              <style>{ECONOMY_CSS}</style>
              <StoreEconomyTeaser onStartPublishing={() => { if (!locked) onAddApp(); }} />
            </div>
          )}
        </div>

        {/* Workbench — orphan maintenance, kanban */}
        <div style={{ marginTop: '30px', paddingTop: '22px', borderTop: '1px solid var(--border-subtle)' }}>
          <DevAppsPanel />
        </div>
      </div>
    </div>
  );
}
