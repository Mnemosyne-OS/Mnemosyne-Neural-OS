// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ResetSettings — "Return to setup" action, moved out of the NavBar.
 *
 * Reset only sends the app back to the initial onboarding wizard
 * (App.handleReset → hasProfile=false). It does NOT delete vaults, memories
 * or notes — this page spells that out and gates the action behind a confirm.
 */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ShieldCheck } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';

export default function ResetSettings({ onReset }: { onReset?: () => void }) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);

  // ── Factory wipe ("grand nettoyage global") — type-to-confirm gated ──────────
  const [wipeInput, setWipeInput] = useState('');
  const [wiping, setWiping] = useState(false);
  const [wipeError, setWipeError] = useState<string | null>(null);
  const wipeWord = t('reset.wipeConfirmWord');
  const wipeArmed = wipeInput.trim().toUpperCase() === wipeWord.toUpperCase();

  const handleWipe = async () => {
    if (!wipeArmed || wiping) return;
    setWiping(true);
    setWipeError(null);
    try {
      // On the happy path the app schedules the wipe, relaunches and exits, so
      // this never resolves. But `system:factoryWipe` is an ipcMain.handle like
      // every other: it REPORTS a refusal as `{ success: false }` and never
      // throws, so the catch below only ever sees a broken bridge. Without the
      // check, a marker file it could not write left this button reading
      // "Erasing — the app will restart…" for as long as the page stayed open,
      // for a wipe that never started.
      const res = await window.mnemo.system.factoryWipe();
      if (res && res.success === false) {
        setWipeError(res.error?.trim() || t('common.errNoReason'));
        setWiping(false);
      }
    } catch (err) {
      console.error('[Reset] factory wipe failed:', err);
      setWipeError(err instanceof Error ? err.message : String(err));
      setWiping(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <SettingsPageHeader title={t('reset.title')} subtitle={t('reset.subtitle')} />

      {/* What happens */}
      <div style={{
        padding: '16px 18px', borderRadius: '12px',
        background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
        display: 'flex', flexDirection: 'column', gap: '12px',
      }}>
        <p style={{ fontSize: '11px', color: 'var(--text-muted)', letterSpacing: '0.12em', textTransform: 'uppercase' }}>
          {t('reset.whatHappens')}
        </p>
        <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <li style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{t('reset.point1')}</li>
          <li style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{t('reset.point2')}</li>
          <li style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{t('reset.point3')}</li>
        </ul>
      </div>

      {/* Reassurance — nothing is deleted */}
      <div style={{
        padding: '12px 14px', borderRadius: '8px',
        background: 'var(--accent-info-bg, rgba(100,160,255,0.08))',
        border: '1px solid var(--accent-info-border, rgba(100,160,255,0.18))',
        color: 'var(--accent-info-text, #8cbeff)',
        fontSize: '12px', lineHeight: 1.5,
      }}>
        ✓ {t('reset.notDeleted')}
      </div>

      {/* Action */}
      <div>
        <button
          onClick={() => setConfirming(true)}
          style={{
            padding: '10px 18px', borderRadius: '8px', cursor: 'pointer',
            fontSize: '13px', fontWeight: 500,
            background: 'var(--accent-danger-bg, rgba(255,68,68,0.08))',
            border: '1px solid var(--accent-danger-border, rgba(255,68,68,0.25))',
            color: 'var(--accent-danger-text, #ff5555)',
            transition: 'all 150ms ease-out',
          }}
          onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,68,68,0.14)'; }}
          onMouseLeave={e => { e.currentTarget.style.background = 'var(--accent-danger-bg, rgba(255,68,68,0.08))'; }}
        >
          {t('reset.button')}
        </button>
      </div>

      {/* ── Danger zone — factory wipe ──────────────────────────────────────── */}
      <div style={{
        marginTop: '12px', padding: '18px 20px', borderRadius: '12px',
        background: 'var(--accent-danger-bg, rgba(255,68,68,0.05))',
        border: '1px solid var(--accent-danger-border, rgba(255,68,68,0.3))',
        display: 'flex', flexDirection: 'column', gap: '14px',
      }}>
        <div>
          <h3 style={{ fontSize: '14px', fontWeight: 500, color: 'var(--accent-danger-text, #ff5555)', margin: 0, marginBottom: '4px' }}>
            ⚠ {t('reset.wipeTitle')}
          </h3>
          <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>
            {t('reset.wipeSubtitle')}
          </p>
        </div>

        <div>
          <p style={{ fontSize: '11px', color: 'var(--text-muted)', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: '6px' }}>
            {t('reset.wipeWhat')}
          </p>
          <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <li style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{t('reset.wipePoint1')}</li>
            <li style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{t('reset.wipePoint2')}</li>
            <li style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{t('reset.wipePoint3')}</li>
          </ul>
        </div>

        <p style={{
          fontSize: '12px', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5,
          padding: '8px 10px', borderRadius: '6px', background: 'var(--bg-surface)',
          display: 'flex', alignItems: 'flex-start', gap: '7px',
        }}>
          <ShieldCheck size={13} style={{ flexShrink: 0, marginTop: '2px' }} /> {t('reset.wipeKept')}
        </p>

        <p style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-danger-text, #ff5555)', margin: 0 }}>
          {t('reset.wipeIrreversible')}
        </p>

        {/* Type-to-confirm */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <label style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
            {t('reset.wipeConfirmLabel')}{' '}
            <span style={{ fontFamily: 'monospace', fontWeight: 700, color: 'var(--accent-danger-text, #ff5555)', letterSpacing: '0.08em' }}>
              {wipeWord}
            </span>
          </label>
          <input
            value={wipeInput}
            onChange={e => setWipeInput(e.target.value)}
            disabled={wiping}
            spellCheck={false}
            autoComplete="off"
            placeholder={wipeWord}
            style={{
              width: '200px', background: 'var(--bg-void, #141416)',
              border: `1px solid ${wipeArmed ? 'var(--accent-danger-border, rgba(255,68,68,0.5))' : 'var(--border-subtle)'}`,
              borderRadius: '8px', padding: '9px 12px',
              color: 'var(--text-primary)', fontSize: '13px', outline: 'none',
              fontFamily: 'monospace', letterSpacing: '0.08em',
            }}
          />
        </div>

        <div>
          <button
            onClick={handleWipe}
            disabled={!wipeArmed || wiping}
            style={{
              padding: '10px 18px', borderRadius: '8px',
              cursor: wipeArmed && !wiping ? 'pointer' : 'not-allowed',
              fontSize: '13px', fontWeight: 600,
              background: wipeArmed ? 'var(--accent-danger-text, #ff5555)' : 'var(--bg-surface)',
              border: '1px solid var(--accent-danger-border, rgba(255,68,68,0.3))',
              color: wipeArmed ? '#fff' : 'var(--text-muted)',
              opacity: wiping ? 0.7 : 1,
              transition: 'all 150ms ease-out',
            }}
          >
            {wiping ? t('reset.wiping') : t('reset.wipeButton')}
          </button>
        </div>

        {/* The refusal, in its own words. The raw code is kept next to the
            sentence: a wipe that will not start is exactly when the reason
            matters most, and flattening it into "an error" loses it. */}
        {wipeError && (
          <div
            data-testid="wipe-error"
            style={{
              padding: '10px 12px', borderRadius: '8px', fontSize: '12px', lineHeight: 1.5,
              background: 'var(--accent-danger-bg, rgba(255,68,68,0.08))',
              border: '1px solid var(--accent-danger-border, rgba(255,68,68,0.3))',
              color: 'var(--accent-danger-text, #ff5555)',
            }}
          >
            {t('reset.wipeFailed')} {wipeError}
          </div>
        )}
      </div>

      {/* Confirmation modal — PORTALED to body: on the canvas plane, a
          transformed ancestor turns `position: fixed` into plane-relative
          placement (see CreateVaultModal). */}
      {confirming && createPortal(
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 9999,
            background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(6px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
          onClick={() => setConfirming(false)}
        >
          <div
            style={{
              background: 'var(--bg-panel, #1e1e1e)',
              border: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
              borderRadius: '16px', padding: '24px', width: '440px', maxWidth: '90vw',
              boxShadow: '0 12px 40px rgba(0,0,0,0.5)',
              display: 'flex', flexDirection: 'column', gap: '16px',
            }}
            onClick={e => e.stopPropagation()}
          >
            <h3 style={{ fontSize: '16px', fontWeight: 500, color: 'var(--text-primary)', margin: 0 }}>
              {t('reset.confirmTitle')}
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.6, margin: 0 }}>
              {t('reset.confirmBody')}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px' }}>
              <button
                onClick={() => setConfirming(false)}
                style={{
                  padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontSize: '13px',
                  background: 'var(--bg-surface-hover)', border: '1px solid var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                {t('reset.cancel')}
              </button>
              <button
                onClick={() => { setConfirming(false); onReset?.(); }}
                style={{
                  padding: '8px 18px', borderRadius: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: 600,
                  background: 'var(--accent-danger-text, #ff5555)', border: 'none', color: '#fff',
                }}
              >
                {t('reset.confirmYes')}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
