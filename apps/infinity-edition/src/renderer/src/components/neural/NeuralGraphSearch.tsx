// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralGraphSearch — find a memory by name and fly the camera to it.
 *
 * A floating field over the canvas, at most eight matches, each carrying its
 * spine colour and three-letter badge so the result reads like the node it will
 * select. Enter takes the first match, Escape clears; keystrokes stop
 * propagating because the shell listens for single-key widget shortcuts and
 * would otherwise act on every letter typed here.
 *
 * Owns nothing but its own field: the parent holds the graph and performs the
 * focus.
 */
import { SPINE_COLORS_DEFAULT, normalizeSpineType } from '../../lib/spineColors';
import type { GraphNode } from './neuralTypes';

export interface NeuralGraphSearchProps {
  query: string;
  setQuery: (q: string) => void;
  /** Up to eight nodes whose label contains the query. */
  matches: GraphNode[];
  onPick: (node: GraphNode) => void;
  /** Three-letter badge for a spine type. */
  getAbbr: (s: string) => string;
  t: (key: string) => string;
}

export default function NeuralGraphSearch({
  query, setQuery, matches, onPick, getAbbr, t,
}: NeuralGraphSearchProps) {
  return (
    <div style={{
      position: 'absolute', top: 10, left: '50%', transform: 'translateX(-50%)',
      zIndex: 12, width: 'min(340px, 60%)',
    }}>
      <input
        value={query}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={e => {
          e.stopPropagation(); // don't trigger global widget shortcuts while typing
          if (e.key === 'Enter' && matches[0]) onPick(matches[0]);
          if (e.key === 'Escape') setQuery('');
        }}
        placeholder={t('neural.searchPlaceholder')}
        style={{
          width: '100%', boxSizing: 'border-box',
          padding: '6px 10px', fontSize: 11, fontFamily: 'monospace',
          color: 'var(--text-secondary)', background: 'var(--bg-panel)',
          border: '1px solid var(--border-subtle)', borderRadius: 8,
          outline: 'none', backdropFilter: 'blur(12px)',
        }}
      />
      {query.trim() !== '' && (
        <div style={{
          marginTop: 4, background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
          borderRadius: 8, overflow: 'hidden', backdropFilter: 'blur(12px)',
          boxShadow: '0 12px 40px rgba(0,0,0,0.5)',
        }}>
          {matches.length === 0 ? (
            <div style={{ padding: '8px 10px', fontSize: 10, fontFamily: 'monospace', color: 'var(--text-muted)' }}>
              {t('neural.searchNoResults')}
            </div>
          ) : matches.map(n => (
            <button
              key={n.id}
              onClick={() => onPick(n)}
              style={{
                display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left',
                background: 'none', border: 'none', cursor: 'pointer', padding: '7px 10px',
                fontFamily: 'monospace', fontSize: 11, color: 'var(--text-secondary)',
              }}
              onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-surface)')}
              onMouseLeave={e => (e.currentTarget.style.background = 'none')}
            >
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: SPINE_COLORS_DEFAULT[normalizeSpineType(n.spineType)] ?? 'var(--text-muted)', flexShrink: 0 }} />
              <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{n.label || n.spineType}</span>
              <span style={{ fontSize: 9, color: 'var(--text-muted)' }}>{getAbbr(n.spineType)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
