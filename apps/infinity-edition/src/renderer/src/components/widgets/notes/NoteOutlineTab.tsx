// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React from 'react';

export interface NoteOutlineTabProps {
  /** The outline heading list of the note. */
  outline: Array<{ level: number; text: string }>;
  /** Callback to scroll the editor viewport to a heading's text content. */
  scrollToHeading: (text: string) => void;
  /** Localization function. */
  t: (key: string) => string;
}

/**
 * Renders the outline/headings tree of the active note.
 */
export default function NoteOutlineTab({ outline, scrollToHeading, t }: NoteOutlineTabProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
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
        {t('notes.documentOutline')}
      </div>
      {outline.length === 0 ? (
        <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
          {t('notes.noHeadingsFound')}
        </span>
      ) : (
        outline.map((item, idx) => (
          <div 
            key={idx}
            onClick={() => scrollToHeading(item.text)}
            style={{
              paddingLeft: `${(item.level - 1) * 12}px`,
              fontSize: item.level === 1 ? '12px' : '11px',
              fontWeight: item.level === 1 ? 600 : 400,
              color: item.level === 1 ? 'var(--text-primary)' : 'var(--text-secondary)',
              cursor: 'pointer',
              padding: '4px 0',
              transition: 'color 120ms',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap'
            }}
            onMouseEnter={e => e.currentTarget.style.color = 'var(--synapse-pink, #ff007f)'}
            onMouseLeave={e => e.currentTarget.style.color = item.level === 1 ? 'var(--text-primary)' : 'var(--text-secondary)'}
          >
            {item.text}
          </div>
        ))
      )}
    </div>
  );
}
