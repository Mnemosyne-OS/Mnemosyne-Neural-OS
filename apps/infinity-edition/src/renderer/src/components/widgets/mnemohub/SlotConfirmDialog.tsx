// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SlotConfirmDialog — "are you sure you want to spend it?", asked before the
 * only free external-cartridge slot on this machine goes.
 *
 * The notice above the grid states the rule; this asks the question. Both exist
 * because they answer different moments: one is read while browsing, the other
 * stands in front of the press. A quota of ONE, spent by a press that looked
 * like every other install button, is the kind of thing a person finds out
 * about when they try to add a second cartridge.
 *
 * 🚨 It is only raised when something is actually being spent. With a license
 * the limit is lifted and there is nothing to confirm — asking anyway would put
 * "your one free slot" in front of someone it is not true of, which is how a
 * confirmation becomes a thing people click through without reading. The caller
 * decides that from main's MEASURED answer (`slotVerdict`), and an unread quota
 * still asks, in its own words.
 *
 * The Hub's « Add a cartridge » button asks it too, before ANY cartridge is
 * named (`app: null`): it then says what can come in and that nobody reviewed
 * it. A slot already TAKEN is said as such, with nothing to confirm (main would
 * refuse the install; a dialog offering it would be a door painted on a wall).
 *
 * ⛔ No "don't ask again". The resource is one per machine, and a single control
 * that means "forever" is how an irreversible choice gets made by accident
 * (doc 39 §8, the security advisory that could be closed for good).
 *
 * @module mnemohub/SlotConfirmDialog
 */
import { HubDialog } from './HubDialog';
import type { AppItem } from './appCatalog';
import type { SlotVerdict } from './offCatalog';
import { requestLicensePurchase } from '../../../lib/licensePurchaseIntent';

interface Props {
  t: (key: string, params?: Record<string, string | number>) => string;
  /** The announced cartridge the press was about; null for the Hub's « Add a cartridge » button. */
  app: AppItem | null;
  /** 'free' or 'unknown', or 'taken' for the button (said, nothing to confirm). */
  verdict: SlotVerdict;
  /** External cartridges already added, as main counted them (the « taken » line names it). */
  count?: number | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export function SlotConfirmDialog({ t, app, verdict, count, onCancel, onConfirm }: Props) {
  const taken = verdict === 'taken';
  const body = taken ? t('hub.offCatalog.slotTaken', { n: count ?? '—' })
    : app ? t(verdict === 'unknown' ? 'hub.slotConfirm.bodyUnknown' : 'hub.slotConfirm.body', { app: app.displayName })
    : t(verdict === 'unknown' ? 'hub.slotConfirm.bodyAnyUnknown' : 'hub.slotConfirm.bodyAny');
  /**
   * Escape cancels, which is the house rule for a portaled dialog (doc 87 §7:
   * Escape or Cancel, never a click outside). It matters more here than
   * elsewhere: the safe answer has to be the reachable one, and a confirmation
   * you cannot back out of with the key every other dialog answers to is one
   * people learn to click through.
   */

  return (
    <HubDialog
      label={t(taken ? 'hub.slotConfirm.takenTitle' : 'hub.slotConfirm.title')}
      onCancel={onCancel}
      panelStyle={{ border: '1px solid var(--accent-warning-border)' }}
    >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '1.5rem' }} aria-hidden="true">⚠️</span>
          <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            {t(taken ? 'hub.slotConfirm.takenTitle' : 'hub.slotConfirm.title')}
          </span>
        </div>

        {/* What is being spent, and on what. The cartridge is NAMED: a warning
            about "an external cartridge" leaves the person to work out which
            press they are answering for. */}
        <p style={{ margin: 0, fontSize: '0.84rem', lineHeight: 1.5, color: 'var(--text-primary)' }}>
          {body}
        </p>
        {!app && (
          <>
            <p style={{ margin: 0, fontSize: '0.78rem', lineHeight: 1.5, color: 'var(--text-secondary)' }}>{t('hub.slotConfirm.doors')}</p>
            <p style={{ margin: 0, fontSize: '0.78rem', lineHeight: 1.5, color: 'var(--accent-warning-text)' }}>{t('hub.slotConfirm.trust')}</p>
          </>
        )}
        {/* The consequence, said before the press and not discovered at the
            second one: after this cartridge, the door stays shut without a license. */}
        {!taken && (
          <p style={{
            margin: 0, padding: '9px 11px', borderRadius: '10px', fontSize: '0.8rem', lineHeight: 1.5, fontWeight: 600,
            color: 'var(--accent-warning-text)', background: 'var(--accent-warning-bg)',
            border: '1px solid var(--accent-warning-border)',
          }}>
            🔒 {t('hub.slotConfirm.blocksNext')}
          </p>
        )}
        {!taken && (
          <p style={{ margin: 0, fontSize: '0.78rem', lineHeight: 1.5, color: 'var(--text-muted)' }}>
            {t('hub.slotConfirm.hint')}
          </p>
        )}

        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: '4px' }}>
          {/* Cancel first and plain: the safe answer is the easy one. */}
          <button
            className="hub-action-btn"
            onClick={onCancel}
            style={{
              borderRadius: '999px', padding: '8px 16px', fontSize: '0.8rem', fontWeight: 500,
              cursor: 'pointer', outline: 'none', background: 'transparent',
              border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
            }}
          >
            {t(taken ? 'hub.slotConfirm.close' : 'hub.slotConfirm.cancel')}
          </button>
          {!taken && <button
            className="hub-action-btn"
            onClick={onConfirm}
            style={{
              borderRadius: '999px', padding: '8px 16px', fontSize: '0.8rem', fontWeight: 600,
              cursor: 'pointer', outline: 'none',
              background: 'var(--accent-warning-bg)',
              border: '1px solid var(--accent-warning-border)',
              color: 'var(--accent-warning-text)',
            }}
          >
            {t('hub.slotConfirm.confirm')}
          </button>}
          {/* Taken: the only way through is a license, so the press goes to the
              wallet with the purchase already open — never a bare wallet to search. */}
          {taken && <button
            className="hub-action-btn"
            onClick={() => { requestLicensePurchase(); onCancel(); }}
            style={{
              borderRadius: '999px', padding: '8px 16px', fontSize: '0.8rem', fontWeight: 700,
              cursor: 'pointer', outline: 'none',
              background: 'var(--accent-obsidian-bg)',
              border: '1px solid var(--accent-obsidian-border)',
              color: 'var(--accent-obsidian-text)',
            }}
          >
            🔑 {t('hub.slotConfirm.getLicense')}
          </button>}
        </div>
    </HubDialog>
  );
}
