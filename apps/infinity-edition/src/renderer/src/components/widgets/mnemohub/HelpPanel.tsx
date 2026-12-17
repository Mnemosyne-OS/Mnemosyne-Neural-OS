// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HelpPanel — an in-store "how it works" overlay for MnemoHub.
 *
 * Explains the store model (free vs premium / Engramm license), how installs work
 * (the license gate), the tabs, ratings & favorites, the creator flow, and how to
 * run a cartridge you just built without publishing it. Opened by the "?" button
 * in the store header.
 *
 * Deliberately has NO founder section: a founder already knows what founder access
 * means, and everyone else has no use for the note.
 *
 * @module widgets/mnemohub/HelpPanel
 */
import { useI18n } from '../../../i18n/useI18n';
import { OPAQUE_PANEL_BG } from '../widgetShellStyles';

interface Props {
  onClose: () => void;
}

export function HelpPanel({ onClose }: Props) {
  const { t } = useI18n();

  const sections: Array<{ icon: string; title: string; body: string }> = [
    { icon: '🛍️', title: t('hub.help.s1Title'), body: t('hub.help.s1Body') },
    { icon: '🔓', title: t('hub.help.s2Title'), body: t('hub.help.s2Body') },
    { icon: '⬇️', title: t('hub.help.s3Title'), body: t('hub.help.s3Body') },
    { icon: '🗂️', title: t('hub.help.s4Title'), body: t('hub.help.s4Body') },
    { icon: '★', title: t('hub.help.s5Title'), body: t('hub.help.s5Body') },
    { icon: '🛠️', title: t('hub.help.s6Title'), body: t('hub.help.s6Body') },
    { icon: '🔌', title: t('hub.help.s7Title'), body: t('hub.help.s7Body') },
  ];

  return (
    <div style={{ position: 'absolute', inset: 0, background: OPAQUE_PANEL_BG, zIndex: 40, display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
      <div style={{ padding: '24px 28px', maxWidth: '760px', width: '100%', margin: '0 auto', boxSizing: 'border-box' }}>

        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '18px' }}>
          <div>
            <h1 style={{ margin: '0 0 4px 0', fontSize: '1.3rem', fontWeight: 500, color: 'var(--text-primary)' }}>{t('hub.help.title')}</h1>
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{t('hub.help.subtitle')}</p>
          </div>
          <button onClick={onClose} className="hub-action-btn" style={{ background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', borderRadius: '6px', padding: '7px 14px', fontSize: '0.8rem', cursor: 'pointer', outline: 'none' }}>
            {t('hub.help.close')}
          </button>
        </div>

        {/* Sections */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {sections.map((s, i) => (
            <div key={i} style={{ display: 'flex', gap: '14px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '14px 16px' }}>
              <div style={{ width: '34px', height: '34px', borderRadius: '8px', background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.05rem', flexShrink: 0 }}>{s.icon}</div>
              <div>
                <div style={{ fontSize: '0.88rem', fontWeight: 500, color: 'var(--text-primary)', marginBottom: '3px' }}>{s.title}</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>{s.body}</div>
              </div>
            </div>
          ))}
        </div>

        {/* Footer note */}
        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '16px', lineHeight: 1.5 }}>
          ℹ️ {t('hub.help.footer')}
        </div>
      </div>
    </div>
  );
}
