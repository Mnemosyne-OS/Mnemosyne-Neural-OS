// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultStatusCard — is this vault part of your memory yet?
 *
 * Covers both origins of the same life cycle: an app's sandbox (doc 58) before
 * the human unlocks permanence, and a vault the human created as a provisional
 * scratch space before promoting it. One card, because the walls are one rule
 * (`isStillProvisional`, main/vault/vaultGovernance) and a user should never have
 * to learn that "walled" and "provisional" are the same state twice.
 *
 * @module components/vault/VaultStatusCard
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { emitVaultTreeChanged } from '../../lib/vaultEvents';
import { useHoverTip } from '../widgets/chat/useHoverTip';
import { isDemoVault, isProvisional, type PanelVaultManifest } from './vaultPanelTypes';
import type { SpineStatRow } from '../widgets/vaultTypes';

interface VaultStatusCardProps {
  vault: PanelVaultManifest;
  /** Tint the card washes itself with (the vault's accent). */
  accent: string;
  /** Per-spine counts — emptying names what it destroys BEFORE the second click. */
  spineStats?: SpineStatRow[];
  onRefresh: () => void;
}

/**
 * Renders the provisional/permanent status of a vault and the human-only gestures
 * that change it.
 */
export default function VaultStatusCard({ vault, accent, spineStats, onRefresh }: VaultStatusCardProps) {
  const { t } = useI18n();
  const tip = useHoverTip();

  const isApp = Boolean(vault.appSandbox);
  const walled = isProvisional(vault);
  // A demo vault (doc 149 §21) wears its own words and offers no promotion:
  // its documents are fiction, they never become memory.
  const isDemo = isDemoVault(vault);

  // Two-step confirms, no native dialog — the Settings page used window.confirm()
  // and alert() for the same act the Pad confirmed inline, which is how one gesture
  // ended up with two vocabularies.
  const [confirmingUnlock, setConfirmingUnlock] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const unlockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [confirmingEmpty, setConfirmingEmpty] = useState(false);
  const [emptying, setEmptying] = useState(false);
  const [emptyResult, setEmptyResult] = useState<string | null>(null);
  const emptyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (unlockTimer.current) clearTimeout(unlockTimer.current);
    if (emptyTimer.current) clearTimeout(emptyTimer.current);
  }, []);

  /** Chronicles emptying would destroy — same source as the tile's count. */
  const heldCount = (spineStats ?? []).reduce((sum, s) => sum + s.total, 0);
  /** Live watched folders refill the vault at the next census — say so. */
  const liveSources = vault.docWatchTargets.filter(target => target.enabled).length;

  /** Promotion: same act, two proofs — an app tested, or scratch work kept. */
  async function onPromoteClick() {
    if (!confirmingUnlock) {
      setConfirmingUnlock(true);
      unlockTimer.current = setTimeout(() => setConfirmingUnlock(false), 4000);
      return;
    }
    if (unlockTimer.current) clearTimeout(unlockTimer.current);
    setConfirmingUnlock(false);
    setUnlocking(true);
    try {
      const res = isApp
        ? await window.mnemo.vault.unlockSandbox(vault.absolutePath)
        : await window.mnemo.vault.promoteProvisional(vault.absolutePath);
      if (!res?.success) {
        console.error('[VaultStatusCard] promotion failed:', res?.error);
      } else {
        // Promotion flips visibleInNeuralMap — the map must re-fetch, not wait
        // for the next manual reload to show a vault that is now real memory.
        emitVaultTreeChanged({ reason: 'promoted', vaultId: vault.id });
      }
      onRefresh();
    } catch (err) {
      console.error('[VaultStatusCard] promotion error:', err);
    } finally {
      setUnlocking(false);
    }
  }

  /** Emptying keeps the vault — destroying it lives in the danger zone. */
  async function onEmptyClick() {
    if (!confirmingEmpty) {
      setConfirmingEmpty(true);
      emptyTimer.current = setTimeout(() => setConfirmingEmpty(false), 4000);
      return;
    }
    if (emptyTimer.current) clearTimeout(emptyTimer.current);
    setConfirmingEmpty(false);
    setEmptying(true);
    setEmptyResult(null);
    try {
      const res = await window.mnemo.vault.purgeMemory(vault.id);
      if (!res?.success) {
        console.error('[VaultStatusCard] purgeMemory failed:', res?.error);
        setEmptyResult(t('vaultPanel.emptyFailed'));
        return;
      }
      // The count comes from main, not from the stats the panel happened to hold:
      // an emptied vault must report what it actually destroyed.
      setEmptyResult(`${res.purged ?? 0} ${t('vaultPanel.emptyDone')}`);
      onRefresh();
    } catch (err) {
      console.error('[VaultStatusCard] purgeMemory error:', err);
      setEmptyResult(t('vaultPanel.emptyFailed'));
    } finally {
      setEmptying(false);
    }
  }

  return (
    <div style={{
      display: 'flex', flexDirection: 'column', gap: '4px',
      padding: '8px 10px', borderRadius: '10px',
      background: accent.replace('1)', '0.05)'),
      border: `1px solid ${accent.replace('1)', '0.25)')}`,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        {/* Same vocabulary as the tile: a tinted glyph while walled (no loud emoji),
            the 🔓 once permanence is unlocked. */}
        <span style={{ fontSize: '10px', flexShrink: 0, ...(walled ? { color: accent, opacity: 0.75 } : {}) }}>
          {walled ? '▨' : '🔓'}
        </span>
        <span
          style={{
            flex: 1, minWidth: 0, fontSize: '10px', color: 'var(--text-secondary)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}
          onMouseEnter={e => { if (isApp) tip.show(e, vault.appSandbox?.appId ?? '', 'bottom'); }}
          onMouseLeave={tip.hide}
        >
          {isDemo ? t('vaultPanel.demoState') : walled ? t('vaultWidget.walled') : t('vaultWidget.unlockedState')}
          {isApp && ` — ${vault.appSandbox?.appId}`}
        </span>

        {walled && !isDemo && (
          <>
            <button
              onMouseEnter={e => tip.show(e, t('vaultWidget.unlockWhyTip'), 'bottom')}
              onMouseLeave={tip.hide}
              style={{
                width: 16, height: 16, borderRadius: '50%', flexShrink: 0, padding: 0,
                background: 'transparent', border: '1px solid var(--border-active)',
                color: 'var(--text-muted)', fontSize: '9px', fontWeight: 700,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'help', transition: 'color 140ms, border-color 140ms',
              }}
            >?</button>
            {/* The unlock is THE action of this card — accent wash + ring (doc 59),
                never a muted hairline that disappears next to the purge. */}
            <button
              onClick={onPromoteClick}
              disabled={unlocking}
              style={{
                background: confirmingUnlock
                  ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 28%, transparent)'
                  : 'color-mix(in srgb, var(--accent-violet, #7c4dff) 14%, transparent)',
                border: 'none',
                boxShadow: `inset 0 0 0 1px color-mix(in srgb, var(--accent-violet, #7c4dff) ${confirmingUnlock ? '70%' : '40%'}, transparent)`,
                borderRadius: '8px', padding: '4px 11px', flexShrink: 0,
                cursor: unlocking ? 'wait' : 'pointer',
                color: 'var(--accent-violet, #7c4dff)',
                fontSize: '9.5px', fontWeight: 600,
                transition: 'background 140ms, box-shadow 140ms, color 140ms',
              }}
            >
              {confirmingUnlock
                ? t('vaultWidget.confirmUnlock')
                : isApp ? t('vaultWidget.unlockPermanence') : t('vaultPanel.makePermanent')}
            </button>
          </>
        )}
      </div>

      {/* What the walls actually cover — so the human validates knowingly */}
      <div style={{ fontSize: '9px', lineHeight: 1.4, color: 'var(--text-muted)', paddingLeft: '18px' }}>
        {isDemo ? t('vaultPanel.demoDetail') : walled ? t('vaultWidget.walledDetail') : t('vaultWidget.unlockedDetail')}
      </div>

      {/* Empty — the gesture "provisional" is FOR. It keeps the vault: destroying
          it lives in the danger zone, whichever origin it has. Muted until armed,
          so it never competes with the promotion for attention. */}
      {walled && (
        <div style={{ paddingLeft: '18px', marginTop: '2px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              onClick={onEmptyClick}
              disabled={emptying || heldCount === 0}
              onMouseEnter={e => tip.show(e, t('vaultPanel.emptyHint'), 'bottom')}
              onMouseLeave={tip.hide}
              style={{
                background: confirmingEmpty ? 'var(--accent-danger-bg)' : 'transparent',
                border: `1px solid ${confirmingEmpty ? 'var(--accent-danger-text)' : 'var(--border-subtle)'}`,
                borderRadius: '8px', padding: '3px 9px',
                cursor: emptying ? 'wait' : heldCount === 0 ? 'not-allowed' : 'pointer',
                color: confirmingEmpty ? 'var(--accent-danger-text)' : 'var(--text-muted)',
                fontSize: '9.5px', opacity: heldCount === 0 ? 0.5 : 1,
                transition: 'background 140ms, border-color 140ms, color 140ms',
              }}
            >
              {/* t() takes a key only — no interpolation — so the count leads the
                  sentence, which reads naturally in every locale:
                  "3 chronicles will be erased — confirm?" */}
              {confirmingEmpty
                ? `${heldCount} ${t('vaultWidget.confirmPurgeAppMemory')}`
                : t('vaultPanel.empty')}
            </button>
            {emptyResult && (
              <span style={{ fontSize: '9px', color: 'var(--text-secondary)' }}>{emptyResult}</span>
            )}
          </div>
          {/* The trap, stated where the button is: purging clears the source
              registry, so watched files are re-ingestible — which also means they
              come BACK on the next census. Detaching the folders is in Sources. */}
          {liveSources > 0 && (
            <div style={{ fontSize: '9px', lineHeight: 1.4, color: 'var(--text-muted)' }}>
              ⚠ {t('vaultPanel.emptyWatchedWarning')}
            </div>
          )}
        </div>
      )}
      {tip.node}
    </div>
  );
}
