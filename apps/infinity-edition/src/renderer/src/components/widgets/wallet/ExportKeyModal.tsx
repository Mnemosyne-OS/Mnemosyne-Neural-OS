// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Export-private-key overlay — reveal, copy, and safety warnings.
 */

interface ExportKeyModalProps {
  privateKey: string;
  isKeyRevealed: boolean;
  keyCopied: boolean;
  onReveal: () => void;
  onCopyKey: () => void;
  onClose: () => void;
  t: (key: string) => string;
}

/**
 * Renders the export-key overlay (caller controls visibility).
 */
export function ExportKeyModal({ privateKey, isKeyRevealed, keyCopied, onReveal, onCopyKey, onClose, t }: ExportKeyModalProps) {
  return (
              <div role="dialog" aria-modal="true" aria-label={t('wallet.exportKeyTitle')} style={{
                position: 'absolute',
                inset: 0,
                zIndex: 100,
                background: 'var(--bg-panel)',
                borderRadius: '12px',
                padding: '12px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: 'var(--shadow-widget)',
                boxSizing: 'border-box'
              }}>
                {/* Header */}
                <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-primary)', fontFamily: 'var(--font-mono, monospace)', textTransform: 'uppercase' }}>
                    🔑 {t('wallet.exportKeyTitle')}
                  </span>
                  <button
                    onClick={onClose}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--text-muted)',
                      cursor: 'pointer',
                      fontSize: '12px',
                      padding: '2px'
                    }}
                  >
                    ✕
                  </button>
                </div>

                {/* Warning Banner */}
                <div style={{
                  background: 'rgba(255, 59, 48, 0.05)',
                  border: '1px solid rgba(255, 59, 48, 0.25)',
                  borderRadius: '8px',
                  padding: '8px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                  margin: '4px 0'
                }}>
                  <span style={{ fontSize: '8px', fontWeight: 700, color: '#ff3b30', fontFamily: 'var(--font-mono, monospace)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    {t('wallet.exportCriticalTitle')}
                  </span>
                  <span style={{ fontSize: '8px', color: 'var(--text-secondary)', lineHeight: 1.3 }}>
                    {t('wallet.exportWarning')}
                  </span>
                </div>

                {/* Reveal/Display area */}
                <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'center', flex: 1, justifyContent: 'center' }}>
                  {!isKeyRevealed ? (
                    <button
                      onClick={onReveal}
                      style={{
                        padding: '8px 16px',
                        borderRadius: '8px',
                        border: 'none',
                        background: 'var(--accent)',
                        color: '#000000',
                        fontSize: '10px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        transition: 'background 0.2s'
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = '#00ffc8'}
                      onMouseLeave={e => e.currentTarget.style.background = 'var(--accent)'}
                    >
                      👁️ {t('wallet.revealKey')}
                    </button>
                  ) : (
                    <div style={{
                      background: 'var(--bg-void)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: '6px',
                      padding: '6px',
                      width: '100%',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      boxSizing: 'border-box'
                    }}>
                      <span style={{
                        fontSize: '8px',
                        fontFamily: 'var(--font-mono, monospace)',
                        color: 'var(--text-primary)',
                        wordBreak: 'break-all',
                        userSelect: 'all',
                        textAlign: 'center',
                        flex: 1
                      }}>
                        {privateKey}
                      </span>
                      <button
                        onClick={onCopyKey}
                        style={{
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          color: keyCopied ? 'var(--accent)' : 'var(--text-muted)',
                          fontSize: '11px',
                          paddingLeft: '4px'
                        }}
                        title={t('wallet.copyKey')}
                      >
                        {keyCopied ? '✓' : '⎘'}
                      </button>
                    </div>
                  )}
                </div>

                <span style={{ fontSize: '7px', color: 'var(--text-muted)', textAlign: 'center', display: 'block', marginTop: '4px' }}>
                  {t('wallet.exportKeyFooter')}
                </span>
              </div>
  );
}
