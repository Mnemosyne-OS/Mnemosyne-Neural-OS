// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React from 'react';
import { WysiwygCommand } from './NoteWysiwygEditorHelpers';

interface SlashMenuProps {
  open: boolean;
  position: { top: number; left: number };
  selectedIndex: number;
  onSelect: (cmd: WysiwygCommand) => void;
  commands: WysiwygCommand[];
  t: (key: string) => string;
}

export default function SlashMenu({
  open,
  position,
  selectedIndex,
  onSelect,
  commands,
  t
}: SlashMenuProps) {
  if (!open) return null;
  return (
    <div
      className="slash-menu-container"
      style={{
        position: 'fixed',
        top: `${position.top}px`,
        left: `${position.left}px`,
        zIndex: 10000,
        background: 'var(--bg-menu, #1c1c22)',
        border: '1px solid var(--border-subtle)',
        borderRadius: '8px',
        boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
        display: 'flex',
        flexDirection: 'column',
        padding: '4px 0',
        minWidth: '220px',
        maxHeight: '240px',
        overflowY: 'auto'
      }}
    >
      <div
        style={{
          padding: '6px 10px',
          fontSize: '9px',
          fontWeight: 600,
          color: 'var(--text-muted)',
          textTransform: 'uppercase',
          letterSpacing: '0.08em',
          borderBottom: '1px solid var(--border-subtle)',
          marginBottom: '4px'
        }}
      >
        {t('notes.markdownBlocks')}
      </div>
      {commands.map((cmd, idx) => {
        const isSelected = idx === selectedIndex;
        return (
          <div
            key={cmd.name}
            onClick={() => onSelect(cmd)}
            className={`slash-menu-item ${isSelected ? 'selected' : ''}`}
            style={{
              display: 'flex',
              flexDirection: 'column',
              padding: '6px 12px',
              cursor: 'pointer',
              transition: 'background 120ms',
              background: isSelected ? 'var(--bg-surface-hover)' : 'transparent'
            }}
          >
            <span
              style={{
                fontSize: '11px',
                fontWeight: 600,
                color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)'
              }}
            >
              {cmd.name}
            </span>
          </div>
        );
      })}
    </div>
  );
}
