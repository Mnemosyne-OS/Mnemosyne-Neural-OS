// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ResourcesPanel — the "Resources" segment of the creator flow.
 *
 * Two blocks:
 *  1. Hub announcements — messages PUSHED through the signed catalog
 *     (catalog/notices.json → sign-catalog.mjs → CATALOG_JSON). They are
 *     verified in main against the sovereign signer (catalogClient), so a
 *     tampered notice never reaches this component. Update the message,
 *     re-sign, redeploy: every install shows it on next store load.
 *  2. Creator resources — deep links into the public open-core repo.
 *
 * @module widgets/mnemohub/ResourcesPanel
 */
import { useEffect, useState } from 'react';
import { useI18n, type LangCode } from '../../../i18n/useI18n';

interface HubNotice {
  id: string;
  level: 'info' | 'warn';
  // Server-pushed: EN is guaranteed, any shell language may be provided.
  text: { en: string } & Partial<Record<LangCode, string>>;
}

/**
 * Creator resource links → the PUBLIC open-core repo (Mnemosyne-OS/Mnemosyne-Neural-OS).
 * Deep-linked to verified paths; update if the repo layout changes.
 */
const PUBLIC_REPO = 'https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS';
const RES_URLS = {
  template: `${PUBLIC_REPO}/tree/main/examples/cartridge-boilerplate`,
  sdk: `${PUBLIC_REPO}/tree/main/packages/sdk`,
  mcp: `${PUBLIC_REPO}/blob/main/packages/sdk/docs/BRIDGE_API.md`,
  manifest: `${PUBLIC_REPO}/blob/main/packages/sdk/docs/MANIFEST.md`,
};

const RESOURCES = [
  { id: 'template', icon: '📦', titleKey: 'hub.submit.res.templateTitle', descKey: 'hub.submit.res.templateDesc', url: RES_URLS.template },
  { id: 'sdk', icon: '🧰', titleKey: 'hub.submit.res.sdkTitle', descKey: 'hub.submit.res.sdkDesc', url: RES_URLS.sdk },
  { id: 'mcp', icon: '🔌', titleKey: 'hub.submit.res.mcpTitle', descKey: 'hub.submit.res.mcpDesc', url: RES_URLS.mcp },
  { id: 'manifest', icon: '📄', titleKey: 'hub.submit.res.manifestTitle', descKey: 'hub.submit.res.manifestDesc', url: RES_URLS.manifest },
] as const;

const noticeStyles = {
  warn: { border: '1px solid color-mix(in srgb, var(--hub-amber) 35%, transparent)', background: 'color-mix(in srgb, var(--hub-amber) 7%, transparent)', icon: '⚠️' },
  info: { border: '1px solid color-mix(in srgb, var(--hub-accent) 30%, transparent)', background: 'color-mix(in srgb, var(--hub-accent) 6%, transparent)', icon: '📢' },
} as const;

export function ResourcesPanel() {
  const { t, lang } = useI18n();
  const [notices, setNotices] = useState<HubNotice[] | null>(null); // null = loading
  const [noticesError, setNoticesError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await window.mnemo.catalog.get();
        if (!alive) return;
        if (res.success && res.data && typeof res.data === 'object') {
          const data = res.data as { notices?: HubNotice[] };
          setNotices(Array.isArray(data.notices) ? data.notices : []);
        } else {
          setNoticesError(res.error ?? 'unknown');
        }
      } catch (err) {
        if (alive) setNoticesError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => { alive = false; };
  }, []);

  const openExt = (url: string) => {
    try {
      window.mnemo?.openExternal?.(url);
    } catch (err) {
      console.error('[MnemoHub] openExternal failed:', err);
    }
  };

  const noticeText = (n: HubNotice): string => n.text[lang] ?? n.text.en;

  return (
    <div style={{ marginTop: '4px' }}>
      {/* Hub announcements (server-pushed, signature-verified in main) */}
      <div style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '10px' }}>
        📡 {t('hub.resources.noticesTitle')}
      </div>

      {notices === null && !noticesError && (
        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', padding: '6px 2px' }}>{t('hub.resources.noticesLoading')}</div>
      )}
      {noticesError && (
        <div style={{ padding: '10px 14px', borderRadius: '10px', border: '1px solid color-mix(in srgb, var(--hub-red) 25%, transparent)', background: 'color-mix(in srgb, var(--hub-red) 8%, transparent)', color: 'var(--hub-red)', fontSize: '0.76rem' }}>
          ⚠️ {t('hub.resources.noticesError')} {noticesError}
        </div>
      )}
      {notices !== null && !noticesError && notices.length === 0 && (
        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', padding: '6px 2px' }}>{t('hub.resources.noticesEmpty')}</div>
      )}
      {notices !== null && notices.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {notices.map((n) => {
            const s = noticeStyles[n.level] ?? noticeStyles.info;
            return (
              <div key={n.id} className="mnemo-eco-card" style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', padding: '12px 16px', borderRadius: '10px', border: s.border, background: s.background }}>
                <span style={{ fontSize: '1.1rem', flexShrink: 0 }}>{s.icon}</span>
                <span style={{ fontSize: '0.78rem', lineHeight: 1.55, color: 'var(--text-primary)' }}>{noticeText(n)}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Creator resources */}
      <div style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--text-primary)', margin: '24px 0 10px' }}>
        🧭 {t('hub.submit.resTitle')}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '12px' }}>
        {RESOURCES.map((r, i) => (
          <button
            key={r.id}
            type="button"
            onClick={() => openExt(r.url)}
            className="mnemo-eco-card hub-action-btn"
            style={{
              display: 'flex', alignItems: 'flex-start', gap: '12px', textAlign: 'left',
              background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
              borderRadius: '12px', padding: '14px', cursor: 'pointer', outline: 'none',
              animationDelay: `${0.06 * i}s`,
            }}
          >
            <span style={{ fontSize: '1.3rem', flexShrink: 0 }}>{r.icon}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '3px' }}>{t(r.titleKey)} ↗</span>
              <span style={{ display: 'block', fontSize: '0.74rem', lineHeight: 1.45, color: 'var(--text-muted)' }}>{t(r.descKey)}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
