// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ApiSettingsKeysColumn — the Access tab of Settings › Intelligence: the API
 * keys and credentials for whichever cloud routes the chosen modes actually
 * need. Its card (ApiSettings) carries the title.
 *
 * Its first line changes with that need — a local-only setup is told it needs
 * no key rather than being shown an empty form it might read as broken.
 */
import { GlyphLock } from '../../ui/Glyphs';
import { inputStyle } from './shared.styles';
import { CLOUD_PROVIDERS } from './models.catalog';

export interface ApiSettingsKeysColumnProps {
  /** Which providers the current modes require a key from; empty = local only. */
  neededKeys: Set<string>;
  apiKeys: Record<string, string>;
  setApiKeys: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  /** Writes one key and marks the page dirty. */
  setKey_: (id: string, v: string) => void;
  markDirty: () => void;
  /** How the shared Vertex credentials are currently used, in words. */
  vertexUsageLabel: React.ReactNode;
  t: (key: string, vars?: Record<string, string | number>) => string;
  /**
   * The answering model is Mnemosyne Cloud: no key, and not local either.
   * 2026-11-14, INT-01: the page now shows the model main runs, so every
   * credits user reaches this tab with it; « 100% Local, everything runs on
   * this machine » would be said to all of them (the INT-05 sentence).
   */
  mnemoCloud?: boolean;
}

export default function ApiSettingsKeysColumn({
  neededKeys, apiKeys, setApiKeys, setKey_, markDirty, vertexUsageLabel, t, mnemoCloud = false,
}: ApiSettingsKeysColumnProps) {
  const keyless = neededKeys.size === 0;
  return (
  <>
    <div data-testid="api-keys-subtitle" style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
      {!keyless ? t('api.col03.subtitle_cloud') : mnemoCloud ? t('api.credits.hint') : t('api.col03.subtitle_local')}
    </div>
    {keyless && mnemoCloud ? null : keyless ? (
      <div style={{ padding: '20px', textAlign: 'center' }}>
        <div style={{ marginBottom: '8px', display: 'flex', justifyContent: 'center', color: 'var(--text-muted)' }}><GlyphLock size={24} /></div>
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '4px' }}>{t('api.col03.local_title')}</p>
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>{t('api.col03.local_desc')}</p>
      </div>
    ) : (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>

        {/* Vertex shared credentials */}
        {neededKeys.has('vertex-shared') && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 500 }}>▲ Vertex AI</span>
              <span style={{ fontSize: '11px', padding: '2px 7px', borderRadius: '10px', background: 'var(--accent-success-bg)', color: 'var(--accent-success-text)', border: '1px solid var(--accent-success-border)' }}>
                {vertexUsageLabel}
              </span>
            </div>
            <label style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '5px' }}>{t('api.col03.serviceAccountJson')}</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <div style={{ flex: 1, padding: '9px 12px', background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: '8px', fontSize: '12px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {apiKeys['vertex-shared'] || `— ${t('api.col03.vertex_selected')}`}
              </div>
              <button onClick={async () => {
                // `selectFile` was called without `?.` and with no catch, so a
                // preload that predates the channel threw a TypeError inside an
                // async click handler — an unhandled rejection, and a Browse
                // button that does nothing at all and says nothing either.
                try {
                  const p = await window.mnemo?.dialog?.selectFile?.([{ name: 'JSON', extensions: ['json'] }]);
                  if (p) { setApiKeys(prev => ({ ...prev, 'vertex-shared': p })); markDirty(); }
                } catch (e) {
                  console.error('[ApiSettingsKeysColumn] the credentials picker failed:', e);
                }
              }} style={{ padding: '8px 12px', borderRadius: '7px', background: 'var(--bg-surface-hover)', border: '1px solid var(--border-focus)', color: 'var(--text-secondary)', fontSize: '12px', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                {t('api.browse')}
              </button>
              {/* Removing the credential had no gesture at all: the path
                  could be replaced, never taken back, so it outlived the
                  account it named and kept Vertex on offer. An EMPTY value
                  is what tells the main process to delete the field. */}
              {apiKeys['vertex-shared'] && (
                <button
                  onClick={() => { setApiKeys(prev => ({ ...prev, 'vertex-shared': '' })); markDirty(); }}
                  title={t('api.col03.vertex_clear')}
                  style={{ padding: '8px 12px', borderRadius: '7px', background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--accent-danger-text)', fontSize: '12px', cursor: 'pointer', whiteSpace: 'nowrap' }}
                >
                  {t('api.col03.vertex_clear')}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Other cloud providers (non-Vertex) */}
        {[...neededKeys].filter(k => k !== 'vertex-shared').map(modelKey => {
          const prov = CLOUD_PROVIDERS[modelKey];
          if (!prov) return null;
          return (
            <div key={modelKey}>
              <label style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '5px' }}>
                {prov.label}
              </label>
              <input
                type="password"
                value={apiKeys[modelKey] ?? ''}
                onChange={e => setKey_(modelKey, e.target.value)}
                placeholder={prov.prefix ? `${prov.prefix}…` : `${t('api.apiKey')}…`}
                style={inputStyle}
              />
            </div>
          );
        })}

        <p style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5, marginTop: '4px', display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
          <span style={{ marginTop: '2px' }}><GlyphLock size={10} /></span>
          <span>{t('api.keysEncrypted')}</span>
        </p>
      </div>
    )}
  </>
  );
}
