// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React from 'react';

/**
 * Props for the NoteLinksTab component.
 */
export interface NoteLinksTabProps {
  /** List of file paths linking to the current note. */
  backlinks: string[];
  /**
   * Whether anyone actually LOOKED for backlinks.
   *
   * The scan reads every note in the tree, and a window that holds one note on
   * its own (notes/DetachedNoteContent) has no tree to walk. False makes the
   * panel say so; without it, "not scanned" and "none exist" render the same
   * sentence, and the second one is a claim this panel had no right to make.
   */
  backlinksKnown?: boolean;
  /** List of wiki-link target names found in the current note. */
  outgoingLinks: string[];
  /** Callback to open a note by its absolute path. */
  openNote?: (path: string) => void;
  /** Callback triggered when clicking a wiki link by name. */
  onLinkClick: (name: string) => void;
  /** Localization function. */
  t: (key: string) => string;
}

/**
 * Renders the Links tab containing backlinks and outgoing wiki-links.
 *
 * @param props - Component properties
 */
export default function NoteLinksTab({
  backlinks,
  backlinksKnown = true,
  outgoingLinks,
  openNote,
  onLinkClick,
  t
}: NoteLinksTabProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Backlinks */}
      <div>
        <div style={{
          fontSize: '11px',
          color: 'var(--text-secondary)',
          fontWeight: 600,
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          borderBottom: '1px solid rgba(255,255,255,0.05)',
          paddingBottom: '4px',
          marginBottom: '8px'
        }}>
          {backlinksKnown
            ? t('notes.backlinks').replace('{count}', backlinks.length.toString())
            : t('notes.backlinks').replace('{count}', '—')}
        </div>
        {!backlinksKnown ? (
          <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
            {t('notes.backlinksNotScanned')}
          </span>
        ) : backlinks.length === 0 ? (
          <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
            {t('notes.noBacklinks')}
          </span>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {backlinks.map(path => {
              const name = path.split(/[\\/]/).pop()?.replace('.md', '') || 'Note';
              return (
                <div
                  key={path}
                  onClick={() => openNote?.(path)}
                  style={{
                    fontSize: '12px',
                    color: 'var(--accent-info-text, #007a8c)',
                    textDecoration: 'underline',
                    cursor: 'pointer',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap'
                  }}
                >
                  {name}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Outgoing Links */}
      <div>
        <div style={{
          fontSize: '11px',
          color: 'var(--text-secondary)',
          fontWeight: 600,
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          borderBottom: '1px solid rgba(255,255,255,0.05)',
          paddingBottom: '4px',
          marginBottom: '8px'
        }}>
          {t('notes.outgoingLinks').replace('{count}', outgoingLinks.length.toString())}
        </div>
        {outgoingLinks.length === 0 ? (
          <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
            {t('notes.noWikiLinks')}
          </span>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {outgoingLinks.map(name => (
              <div
                key={name}
                onClick={() => onLinkClick(name)}
                style={{
                  fontSize: '12px',
                  color: 'var(--accent-info-text, #007a8c)',
                  textDecoration: 'underline',
                  cursor: 'pointer',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}
              >
                [[{name}]]
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
