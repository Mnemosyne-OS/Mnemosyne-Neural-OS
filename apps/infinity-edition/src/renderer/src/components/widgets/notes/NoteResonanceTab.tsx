// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { mindmapTitleOf } from './notesMindmap';

/**
 * Props for the NoteResonanceTab component.
 */
export interface NoteResonanceTabProps {
  /** Array of semantic resonance items containing paths, titles, and score values. */
  semanticResonance: Array<{
    /** Absolute path to the resonant note. */
    path: string;
    /** Title of the resonant note. */
    title: string;
    /** Semantic similarity score (percentage). */
    score: number;
  }>;
  /**
   * True when the semantic map itself is empty — nothing vectorised anywhere.
   * "This note has no close neighbour" and "there is no map to look in" have
   * the same appearance and different causes; only the second one is
   * actionable, and only by saying so.
   */
  semanticMapEmpty?: boolean;
  /**
   * True while the map is still loading (vaults mount lazily at boot, the
   * hook retries). Loading must not read as either of the two above.
   */
  semanticMapLoading?: boolean;
  /** The open note's path — what "search anyway" searches for. */
  notePath?: string | null;
  /** Callback to open a note by its absolute path. */
  openNote?: (path: string) => void;
  /** Localization function. */
  t: (key: string) => string;
}

/** Below the display threshold a connection is real but WEAK — say so. */
const WEAK_BELOW = 65;

/**
 * Renders the vector resonance list and scores.
 *
 * @param props - Component properties
 */
export default function NoteResonanceTab({
  semanticResonance,
  semanticMapEmpty = false,
  semanticMapLoading = false,
  notePath,
  openNote,
  t
}: NoteResonanceTabProps) {
  // [SEARCH-ANYWAY] "No connection" on these surfaces means "none above the
  // display threshold" — a different truth from "none at all". The button
  // asks memory for the closest neighbours WITHOUT the threshold; a note
  // with no chronicle yet gets told so instead of a fake empty result.
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState<Array<{ path: string; score: number }> | null>(null);
  const [notIndexed, setNotIndexed] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // A different note is a different question — clear the previous answer.
  useEffect(() => {
    setSearched(null);
    setNotIndexed(false);
    setSearchError(null);
  }, [notePath]);

  const handleSearchAnyway = async () => {
    if (!notePath || searching) return;
    setSearching(true);
    setSearchError(null);
    try {
      const res = await window.mnemo.notesSpines.findConnections(notePath);
      if (res.success && res.data) {
        setNotIndexed(!res.data.indexed);
        setSearched(res.data.neighbors ?? []);
      } else {
        setSearchError(res.error ?? 'unknown');
      }
    } catch (err) {
      setSearchError(String(err));
    } finally {
      setSearching(false);
    }
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '4px',
        fontSize: '12px',
        color: 'var(--text-primary)',
        fontWeight: 600,
        textTransform: 'uppercase',
        letterSpacing: '0.05em',
        borderBottom: '1px solid rgba(255,255,255,0.05)',
        paddingBottom: '4px',
        marginBottom: '8px'
      }}>
        <Sparkles size={11} style={{ color: 'var(--synapse-pink, #ff007f)' }} /> {t('notes.vectorResonance')}
      </div>
      
      {semanticResonance.length === 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <span style={{ fontSize: '11px', lineHeight: 1.5, color: 'var(--text-muted)', fontStyle: 'italic' }}>
            {semanticMapLoading
              ? t('notes.mapLoading')
              : semanticMapEmpty ? t('notes.noVectorIndex') : t('notes.noVectorConnections')}
          </span>

          {!semanticMapLoading && notePath && searched === null && !notIndexed && (
            <button
              onClick={handleSearchAnyway}
              disabled={searching}
              style={{
                alignSelf: 'flex-start',
                fontSize: '11px',
                padding: '4px 10px',
                borderRadius: '4px',
                border: '1px solid var(--border-subtle)',
                background: 'transparent',
                color: 'var(--text-secondary)',
                cursor: searching ? 'wait' : 'pointer',
              }}
            >
              {searching ? t('notes.findConnectionsBusy') : t('notes.findConnections')}
            </button>
          )}

          {searchError && (
            <span style={{ fontSize: '10px', color: 'var(--accent-danger, #ff1744)' }}>
              {t('notes.findConnectionsFailed')}: {searchError}
            </span>
          )}

          {notIndexed && (
            <span style={{ fontSize: '11px', lineHeight: 1.5, color: 'var(--text-muted)' }}>
              {t('notes.notIndexedYet')}
            </span>
          )}

          {searched !== null && !notIndexed && (
            searched.length === 0 ? (
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                {t('notes.findConnectionsNone')}
              </span>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {searched.map(res => {
                  const pct = Math.round(res.score * 100);
                  return (
                    <div
                      key={res.path}
                      onClick={() => openNote?.(res.path)}
                      style={{
                        background: 'rgba(255, 255, 255, 0.02)',
                        border: '1px dashed rgba(255, 255, 255, 0.08)',
                        borderRadius: '6px',
                        padding: '8px 10px',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                      }}
                    >
                      <span style={{
                        fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)',
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      }}>
                        {mindmapTitleOf(res.path)}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '9px', color: 'var(--text-muted)' }}>
                        <span>
                          {t('notes.similarity')}
                          {pct < WEAK_BELOW && (
                            <em style={{ marginLeft: '5px' }}>({t('notes.weakConnection')})</em>
                          )}
                        </span>
                        <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>{pct}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {semanticResonance.map(res => (
            <div
              key={res.path}
              onClick={() => openNote?.(res.path)}
              style={{
                background: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid rgba(255, 255, 255, 0.04)',
                borderRadius: '6px',
                padding: '8px 10px',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                transition: 'all 120ms'
              }}
              onMouseEnter={e => {
                e.currentTarget.style.background = 'rgba(255,255,255,0.05)';
                e.currentTarget.style.borderColor = 'var(--synapse-pink, #ff007f)';
              }}
              onMouseLeave={e => {
                e.currentTarget.style.background = 'rgba(255, 255, 255, 0.02)';
                e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.04)';
              }}
            >
              <span style={{
                fontSize: '12px',
                fontWeight: 600,
                color: 'var(--text-primary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap'
              }}>
                {res.title}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '9px', color: 'var(--text-muted)' }}>
                <span>{t('notes.similarity')}</span>
                <span style={{ color: 'var(--synapse-pink, #ff007f)', fontWeight: 600 }}>{res.score}%</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
