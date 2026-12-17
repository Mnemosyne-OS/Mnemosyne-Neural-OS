// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BetaNotice — a "Beta" pill that opens a short note: this feature is still
 * being built, its interface may change in the next version, and ideas are
 * welcome on GitHub (Discussions › Ideas).
 *
 * Two components, the host holds the `open` state. Each screen that carries it
 * (Création, My Day) already owns Escape: the screen's own listener must close
 * this note first and the screen only on the next press, so the screen needs
 * to know the note is open. The dialog also listens itself, for a host that
 * has no Escape of its own.
 *
 * Exports ONLY components (React Fast Refresh, docs/architecture/59).
 *
 * @module components/ui/BetaNotice
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';

/** The public repo's "Ideas" discussion category. */
const IDEAS_URL = 'https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/discussions/categories/ideas';

const ACCENT = 'var(--accent-violet, #7c4dff)';

/** The clickable pill. Same look as settings/BetaBadge, but a button. */
export function BetaNoticeBadge({ onOpen }: { onOpen: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      data-testid="beta-notice-badge"
      onClick={onOpen}
      title={t('betaNotice.open')}
      aria-label={t('betaNotice.open')}
      aria-haspopup="dialog"
      style={{
        fontSize: '9px',
        fontWeight: 700,
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        padding: '2px 6px',
        borderRadius: 4,
        border: 'none',
        cursor: 'pointer',
        color: ACCENT,
        background: `color-mix(in srgb, ${ACCENT} 14%, transparent)`,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${ACCENT} 40%, transparent)`,
        whiteSpace: 'nowrap',
        verticalAlign: 'middle',
        fontFamily: 'var(--font-family)',
        flexShrink: 0,
      }}
    >
      {t('common.beta')}
    </button>
  );
}

/** The note itself. `feature` is the already translated name of the screen. */
export function BetaNoticeDialog({ feature, onClose }: { feature: string; onClose: () => void }) {
  const { t } = useI18n();
  const [linkError, setLinkError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const openIdeas = async () => {
    setLinkError(null);
    try {
      const res = await withIpcTimeout(window.mnemo.openExternal(IDEAS_URL), 'openExternal');
      if (!res?.success) {
        console.warn('[BetaNotice] openExternal refused:', res?.error);
        setLinkError(IDEAS_URL);
      }
    } catch (err) {
      console.warn('[BetaNotice] openExternal failed:', err);
      setLinkError(IDEAS_URL);
    }
  };

  return createPortal(
    <div
      data-testid="beta-notice-backdrop"
      // React events bubble through a portal to the host's tree: a host that
      // closes on a click of its empty area must not see this one.
      onClick={e => { e.stopPropagation(); onClose(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 13600,
        background: 'color-mix(in srgb, var(--bg-base, #08080c) 55%, transparent)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        animation: 'mnemoTipFade 160ms ease',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="beta-notice-title"
        data-testid="beta-notice-dialog"
        onClick={e => e.stopPropagation()}
        style={{
          width: 'min(400px, 92vw)',
          background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
          borderRadius: 12, padding: '18px 18px 14px',
          boxShadow: 'var(--shadow-widget)', fontFamily: 'var(--font-family)',
        }}
      >
        <div id="beta-notice-title" style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('betaNotice.title', { feature })}
        </div>
        <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '10px 0 0', lineHeight: 1.5 }}>
          {t('betaNotice.body')}
        </p>
        <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '8px 0 0', lineHeight: 1.5 }}>
          {t('betaNotice.ideas')}
        </p>
        {linkError && (
          <p role="alert" style={{ fontSize: 11, color: 'var(--text-muted)', margin: '8px 0 0', userSelect: 'text', wordBreak: 'break-all' }}>
            {linkError}
          </p>
        )}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
          <button type="button" onClick={onClose} style={btnStyle}>{t('betaNotice.close')}</button>
          <button
            type="button"
            data-testid="beta-notice-github"
            onClick={() => { void openIdeas(); }}
            style={{ ...btnStyle, borderColor: ACCENT, color: 'var(--text-primary)' }}
          >
            {t('betaNotice.github')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const btnStyle: React.CSSProperties = {
  padding: '7px 14px', borderRadius: 8,
  background: 'transparent', border: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)', fontSize: 11.5,
  fontFamily: 'var(--font-family)', cursor: 'pointer',
};
