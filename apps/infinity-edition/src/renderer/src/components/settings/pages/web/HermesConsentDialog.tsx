// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HermesConsentDialog — "your searches will go somewhere", said before, not after.
 *
 * The Hermes route is the one-click web: no key, no Docker. The price is that
 * the search query leaves the machine for free third-party services, one of
 * which (Exa) keeps a perpetual licence on what it receives. That trade is
 * fine for most searches and wrong for some, and only the person knows which
 * they will make — so the dialog names where the data goes, names the
 * alternative, and will not switch until a box saying "I understood" is ticked.
 *
 * This dialog is the explanation, not the lock: main refuses the provider
 * without a recorded consent (webSearch.ts `normalizeWebPatch`).
 *
 * @module settings/pages/web/HermesConsentDialog
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../../i18n/useI18n';

interface Props {
  onCancel: () => void;
  onConfirm: () => void;
}

export function HermesConsentDialog({ onCancel, onConfirm }: Props): JSX.Element {
  const { t } = useI18n();
  const [understood, setUnderstood] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const points = ['web.consentWhere', 'web.consentKeep', 'web.consentVaults', 'web.consentAlternative'];

  return createPortal(
    <div
      onClick={onCancel}
      style={{
        position: 'fixed', inset: 0, zIndex: 13600,
        background: 'color-mix(in srgb, var(--bg-void, #121212) 70%, transparent)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="hermes-consent-title"
        data-testid="hermes-consent-dialog"
        onClick={e => e.stopPropagation()}
        style={{
          width: 'min(460px, 92vw)',
          background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
          borderRadius: 12, padding: '20px 20px 16px',
          boxShadow: 'var(--shadow-widget)', fontFamily: 'var(--font-family)',
        }}
      >
        <div id="hermes-consent-title" style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('web.consentTitle')}
        </div>
        <ul style={{ margin: '12px 0 0', paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {points.map(k => (
            <li key={k} style={{ fontSize: 12, lineHeight: 1.55, color: 'var(--text-secondary)' }}>{t(k)}</li>
          ))}
        </ul>

        <label style={{
          display: 'flex', alignItems: 'flex-start', gap: 8, marginTop: 16, padding: '10px 12px',
          borderRadius: 8, border: '1px solid var(--accent-warning-border)', background: 'var(--accent-warning-bg)',
          fontSize: 12, color: 'var(--text-primary)', cursor: 'pointer', userSelect: 'none',
        }}>
          <input
            type="checkbox"
            data-testid="hermes-consent-check"
            checked={understood}
            onChange={e => setUnderstood(e.target.checked)}
            style={{ marginTop: 2, accentColor: 'var(--accent)', cursor: 'pointer' }}
          />
          {t('web.consentCheck')}
        </label>

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
          <button type="button" onClick={onCancel} style={btn}>{t('web.consentCancel')}</button>
          <button
            type="button"
            data-testid="hermes-consent-confirm"
            disabled={!understood}
            onClick={onConfirm}
            style={{
              ...btn,
              borderColor: understood ? 'var(--accent)' : 'var(--border-subtle)',
              color: understood ? 'var(--text-primary)' : 'var(--text-muted)',
              cursor: understood ? 'pointer' : 'not-allowed',
            }}
          >
            {t('web.consentConfirm')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const btn: React.CSSProperties = {
  padding: '8px 14px', borderRadius: 8,
  background: 'transparent', border: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)', fontSize: 12,
  fontFamily: 'var(--font-family)', cursor: 'pointer',
};
