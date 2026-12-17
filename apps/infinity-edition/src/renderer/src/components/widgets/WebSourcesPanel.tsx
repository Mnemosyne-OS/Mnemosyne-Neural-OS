// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState } from 'react';
import { useI18n } from '../../i18n/useI18n';

/** A single web result attached to a message (mirrors the web:search payload). */
export interface WebSource {
  title: string;
  url: string;
  snippet: string;
  content?: string;
  engine?: string;
}

interface WebSourcesPanelProps {
  /** The exact query the agent sent (transparency — may differ from the user's wording). */
  query: string;
  /** The user's original wording, shown when the query was reformulated. */
  originalQuery?: string;
  results: WebSource[];
  /** Failure reason when the search didn't return results (surfaced, never silent). */
  error?: string;
  /** Auto-mode routing decision (e.g. "memory sufficient (0.78)"), for transparency. */
  decision?: string;
  /** Start unfolded (the full-screen side panel). An error unfolds it anyway. */
  defaultOpen?: boolean;
}

/**
 * Collapsible "web searches & sources" panel under an assistant message.
 * Surfaces what left the machine: the literal query sent + the pages used, with
 * clickable links. Web access is opt-in, so showing it is part of the governance
 * contract (the user sees exactly what was searched).
 */
export default function WebSourcesPanel({ query, originalQuery, results, error, decision, defaultOpen = false }: WebSourcesPanelProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(defaultOpen || !!error); // expand by default when something went wrong

  return (
    <div style={{ marginTop: '6px' }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          background: 'none', border: 'none', cursor: 'pointer',
          color: error ? 'var(--accent-danger-text, #ff6b6b)' : 'var(--text-muted)', fontSize: '10px',
          display: 'flex', alignItems: 'center', gap: '4px', padding: '2px 0',
          transition: 'color 150ms',
        }}
        onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-secondary)')}
        onMouseLeave={e => (e.currentTarget.style.color = error ? 'var(--accent-danger-text, #ff6b6b)' : 'var(--text-muted)')}
      >
        <span style={{
          display: 'inline-block', transition: 'transform 150ms',
          transform: open ? 'rotate(90deg)' : 'rotate(0deg)', fontSize: '8px',
        }}>▶</span>
        🌐 {error
          ? t('chat.webFailed')
          : results.length > 0
            ? t('chat.webSourcesCount').replace('{count}', String(results.length))
            : (decision ?? t('chat.webSourcesCount').replace('{count}', '0'))}
      </button>

      {open && (
        <div style={{
          marginTop: '4px', padding: '6px 8px',
          background: 'rgba(80,140,200,0.07)', borderRadius: '6px',
          border: '1px solid var(--border-subtle)',
          display: 'flex', flexDirection: 'column', gap: '8px',
        }}>
          {/* The literal query sent — the transparency anchor. */}
          <div style={{ fontSize: '10px', color: 'var(--text-secondary)' }}>
            <span style={{ color: 'var(--text-muted)' }}>{t('chat.webQueryLabel')} </span>
            <span style={{ fontStyle: 'italic' }}>“{query}”</span>
            {originalQuery && originalQuery !== query && (
              <span style={{ color: 'var(--text-muted)' }}> {t('chat.webReformulatedFrom')} “{originalQuery}”</span>
            )}
          </div>

          {decision && results.length > 0 && (
            <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontStyle: 'italic' }}>{decision}</div>
          )}

          {error && (
            <div style={{ fontSize: '10px', color: 'var(--accent-danger-text, #ff6b6b)', wordBreak: 'break-word', lineHeight: 1.4 }}>
              {error}
            </div>
          )}

          {results.map((s, i) => (
            <div key={i} style={{ fontSize: '10px', lineHeight: 1.5 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                <button
                  // A link that the external-URL gate refuses (or that the OS
                  // fails to open) did nothing and said nothing — the click
                  // read as a dead control. Rule 7: it is logged at least.
                  onClick={() => {
                    window.mnemo.openExternal(s.url).catch((err: unknown) => {
                      console.error('[WebSources] could not open', s.url, err);
                    });
                  }}
                  title={s.url}
                  style={{
                    background: 'none', border: 'none', padding: 0, cursor: 'pointer',
                    color: 'var(--accent-link, #4ea1ff)', fontSize: '10px', fontWeight: 600,
                    textAlign: 'left', textDecoration: 'underline', wordBreak: 'break-word',
                  }}
                >{s.title}</button>
                {s.engine && (
                  <span style={{ color: 'var(--text-muted)', fontSize: '9px' }}>· {s.engine}</span>
                )}
              </div>
              <div style={{ color: 'var(--text-muted)', fontSize: '9px', wordBreak: 'break-all' }}>{s.url}</div>
              {s.snippet && (
                <div style={{ color: 'var(--text-muted)', marginTop: '2px', wordBreak: 'break-word' }}>{s.snippet}</div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
