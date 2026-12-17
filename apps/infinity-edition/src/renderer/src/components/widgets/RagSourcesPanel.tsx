// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState } from 'react';
import { getSpineColor, normalizeSpineType, spineDisplayName } from '../../lib/spineColors';
import { useI18n } from '../../i18n/useI18n';

export interface RagSource {
  vault: string;
  text: string;
  score?: number;
  spineType?: string;
  /** Source file on disk, when the chronicle is file-backed. Lets the user locate the document. */
  filePath?: string;
  /** [ORG-SERVER] A passage of the organisation's server: its file is on the server, never opened here (doc 271). */
  origin?: 'org-server';
  /** The tag its writer gave it (`mnemo-clio:Q142:1780`): MnemoClio's moments get a chip (ClioMomentChips). */
  sourceRef?: string;
}

interface RagSourcesPanelProps {
  sources: RagSource[];
  /** Start unfolded (the full-screen side panel, which exists to show them). */
  defaultOpen?: boolean;
}

export default function RagSourcesPanel({ sources, defaultOpen = false }: RagSourcesPanelProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{ marginTop: '6px' }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          color: 'var(--text-muted)',
          fontSize: '10px',
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          padding: '2px 0',
          transition: 'color 150ms',
        }}
        onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-secondary)')}
        onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}
      >
        <span style={{
          display: 'inline-block',
          transition: 'transform 150ms',
          transform: open ? 'rotate(90deg)' : 'rotate(0deg)',
          fontSize: '8px',
        }}>▶</span>
        {t(sources.length > 1 ? 'chat.sourcesUsedMany' : 'chat.sourcesUsedOne', { n: sources.length })}
      </button>

      {open && (
        <div style={{
          marginTop: '4px',
          padding: '6px 8px',
          background: 'rgba(120,120,160,0.06)',
          borderRadius: '6px',
          border: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}>
          {sources.map((s, i) => {
            const spineNorm = s.spineType ? normalizeSpineType(s.spineType) : null;
            const spineColor = spineNorm ? getSpineColor(spineNorm) : null;
            const spineName = spineNorm
              ? spineDisplayName(spineNorm, t)
              : null;

            return (
              <div key={i} style={{ fontSize: '10px', lineHeight: 1.5 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                  {/* Spine type badge with dynamic color */}
                  {spineColor && spineName && (
                    <span style={{
                      background: `${spineColor}18`,
                      color: spineColor,
                      padding: '1px 6px',
                      borderRadius: '4px',
                      fontSize: '9px',
                      fontWeight: 600,
                      border: `1px solid ${spineColor}40`,
                      letterSpacing: '0.02em',
                    }}>{spineName}</span>
                  )}
                  {/* Vault badge */}
                  <span style={{
                    background: 'var(--bg-input, rgba(120,120,160,0.08))',
                    padding: '1px 5px',
                    borderRadius: '4px',
                    fontSize: '9px',
                    fontWeight: 500,
                    color: 'var(--text-secondary)',
                    border: '1px solid var(--border-subtle)',
                  }}>{s.vault}</span>
                  {/* Score */}
                  {s.score != null && (
                    <span style={{ color: 'var(--text-muted)', fontSize: '9px' }}>
                      {(s.score * 100).toFixed(0)}%
                    </span>
                  )}
                </div>
                <div style={{ color: 'var(--text-muted)', marginTop: '3px', wordBreak: 'break-word' }}>
                  {s.text}
                </div>
                {s.filePath && s.origin === 'org-server' && (
                  <div title={s.filePath} style={{ color: 'var(--text-secondary)', marginTop: '3px', fontSize: '9px', fontFamily: 'monospace', opacity: 0.85, wordBreak: 'break-all' }}>
                    📄 {s.filePath}
                  </div>
                )}
                {s.filePath && s.origin !== 'org-server' && (
                  <button
                    type="button"
                    title={s.filePath}
                    onClick={() => { const p = s.filePath; if (p) window.mnemo?.dialog?.openInOS?.(p); }}
                    style={{
                      display: 'block', textAlign: 'left', width: '100%',
                      background: 'none', border: 'none', padding: 0, cursor: 'pointer',
                      color: 'var(--text-secondary)', marginTop: '3px', fontSize: '9px',
                      fontFamily: 'monospace', opacity: 0.85, wordBreak: 'break-all',
                    }}
                    onMouseEnter={e => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.textDecoration = 'underline'; }}
                    onMouseLeave={e => { e.currentTarget.style.opacity = '0.85'; e.currentTarget.style.textDecoration = 'none'; }}
                  >
                    📄 {s.filePath}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
