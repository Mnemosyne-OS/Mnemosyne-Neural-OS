// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepEmbeddingCloud — the cloud half of the onboarding embedding step: pick a
 * provider, paste (or browse for) its key.
 *
 * Collapses to nothing unless the chosen mode actually reaches a cloud embedder,
 * which is why the guard travels WITH the section rather than staying at the
 * call site: the animated collapse is part of what this block is.
 *
 * Vertex is the odd one out on purpose — a service-account file is PICKED from
 * disk, never pasted, the same control as StepLlm and Settings › Intelligence.
 */
import { motion, AnimatePresence } from 'framer-motion';
import { useI18n } from '../../../i18n/useI18n';
import { ProviderLogo } from '../../settings/api/providerLogos';
import { EMBED_CLOUD_PROVIDERS, type CloudEmbedProviderId } from './stepEmbeddingCatalog';

export interface StepEmbeddingCloudProps {
  /** Renders only when the mode actually uses a cloud embedder. */
  visible: boolean;
  cloudProvider: CloudEmbedProviderId;
  setCloudProvider: (id: CloudEmbedProviderId) => void;
  apiKey: string;
  setApiKey: (key: string) => void;
  keyVisible: boolean;
  setKeyVisible: (fn: (v: boolean) => boolean) => void;
  /** Accessibility text scale, chosen at the top of the step. */
  scale: number;
}

export default function StepEmbeddingCloud({
  visible, cloudProvider, setCloudProvider, apiKey, setApiKey,
  keyVisible, setKeyVisible, scale,
}: StepEmbeddingCloudProps) {
  const { t } = useI18n();
  return (

  <AnimatePresence>
    {visible && (
      <motion.div
        initial={{ opacity: 0, height: 0 }}
        animate={{ opacity: 1, height: 'auto' }}
        exit={{ opacity: 0, height: 0 }}
        transition={{ duration: 0.22, ease: 'easeOut' }}
        style={{ overflow: 'hidden' }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '2px' }}>

          {/* Provider logo row */}
          <p style={{
            fontSize: `${0.5625 * scale}rem`, fontWeight: 700, letterSpacing: '0.1em',
            textTransform: 'uppercase', color: 'var(--text-muted)',
          }}>{t('onboarding.embedding.providerHeading')}</p>

          <div style={{ display: 'flex', gap: '6px' }}>
            {EMBED_CLOUD_PROVIDERS.map(p => {
              const isActive = cloudProvider === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => setCloudProvider(p.id)}
                  style={{
                    flex: 1, padding: '9px 6px',
                    borderRadius: '10px', cursor: 'pointer',
                    textAlign: 'center',
                    border: `1px solid ${isActive ? 'var(--infinity-flow-a)' : 'var(--border-subtle)'}`,
                    background: isActive ? 'var(--active-bg)' : 'var(--bg-surface)',
                    boxShadow: isActive ? '0 0 0 1px var(--infinity-flow-a), 0 0 10px -3px var(--infinity-glow)' : 'none',
                    transition: 'all 180ms ease-out',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px',
                    filter: isActive ? 'none' : 'saturate(0) opacity(0.5)',
                  }}
                >
                  <ProviderLogo id={p.logoId} size={22} />
                  <span style={{
                    fontSize: `${0.5625 * scale}rem`,
                    fontWeight: isActive ? 600 : 400,
                    color: isActive ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}>
                    {p.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* API key input */}
          {(() => {
            const prov = EMBED_CLOUD_PROVIDERS.find(p => p.id === cloudProvider);
            if (!prov) return null;
            const isVertex = cloudProvider === 'vertex-embed';
            return (
              <div style={{ position: 'relative' }}>
                {isVertex ? (
                  /* A path, picked from disk — never pasted JSON. Same reason
                     and same control as StepLlm and Settings › Intelligence. */
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    <div style={{
                      flex: 1, minWidth: 0, padding: '9px 12px', borderRadius: '9px',
                      fontSize: `${0.625 * scale}rem`, fontFamily: 'monospace',
                      background: 'var(--bg-panel)',
                      border: apiKey ? '1px solid var(--infinity-flow-a)' : '1px solid var(--border-subtle)',
                      color: apiKey ? 'var(--text-secondary)' : 'var(--text-muted)',
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}>
                      {apiKey || t('llm.vertexNoFile')}
                    </div>
                    <button
                      onClick={async () => {
                        const p = await window.mnemo?.dialog?.selectFile?.([{ name: 'JSON', extensions: ['json'] }]);
                        if (p) setApiKey(p);
                      }}
                      style={{
                        padding: '9px 12px', borderRadius: '9px', flexShrink: 0,
                        background: 'var(--bg-panel)', border: '1px solid var(--border-focus)',
                        color: 'var(--text-secondary)', fontSize: `${0.625 * scale}rem`,
                        cursor: 'pointer', whiteSpace: 'nowrap',
                      }}
                    >
                      {t('llm.vertexBrowse')}
                    </button>
                  </div>
                ) : (
                  <input
                    type={keyVisible ? 'text' : 'password'}
                    value={apiKey}
                    onChange={e => setApiKey(e.target.value)}
                    placeholder={prov.placeholder}
                    style={{
                      width: '100%', padding: '9px 38px 9px 12px',
                      borderRadius: '9px',
                      fontSize: `${0.625 * scale}rem`, fontFamily: 'monospace',
                      background: 'var(--bg-panel)',
                      border: apiKey ? '1px solid var(--infinity-flow-a)' : '1px solid var(--border-subtle)',
                      color: 'var(--text-secondary)',
                      outline: 'none',
                      transition: 'border-color 150ms ease-out',
                      boxSizing: 'border-box',
                    }}
                  />
                )}
                {/* Show/hide toggle for non-JSON key */}
                {!isVertex && (
                  <button
                    onClick={() => setKeyVisible(v => !v)}
                    style={{
                      position: 'absolute', right: '10px',
                      top: '50%', transform: 'translateY(-50%)',
                      background: 'none', border: 'none', cursor: 'pointer',
                      fontSize: '12px', color: 'var(--text-muted)', padding: '2px',
                    }}
                    title={keyVisible ? t('onboarding.embedding.hideKey') : t('onboarding.embedding.showKey')}
                  >
                    {keyVisible ? '🙈' : '👁️'}
                  </button>
                )}
                {/* Hint */}
                <p style={{
                  fontSize: `${0.5 * scale}rem`, color: 'var(--text-muted)',
                  marginTop: '4px', lineHeight: 1.4,
                }}>
                  {t(prov.hintKey as Parameters<typeof t>[0])} · {t('onboarding.embedding.keyStored')}
                </p>
              </div>
            );
          })()}
        </div>
      </motion.div>
    )}
  </AnimatePresence>
  );
}
