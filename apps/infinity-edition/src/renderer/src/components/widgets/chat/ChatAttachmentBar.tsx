// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatAttachmentBar — preview strip of pending attachments above the chat input.
 * Image thumbnails + document chips, each removable. Purely presentational.
 */
import type { ChatAttachment } from './chatTypes';
import { useI18n } from '../../../i18n/useI18n';

interface ChatAttachmentBarProps {
  attachments: ChatAttachment[];
  onRemove: (index: number) => void;
}

export function ChatAttachmentBar({ attachments, onRemove }: ChatAttachmentBarProps) {
  const { t } = useI18n();
  if (attachments.length === 0) return null;
  return (
    <div style={{
      display: 'flex', flexWrap: 'wrap', gap: 6, padding: '8px 12px 0',
      flexShrink: 0,
    }}>
      {attachments.map((a, i) => (
        <div
          key={`${a.name}-${i}`}
          style={{
            position: 'relative', display: 'flex', alignItems: 'center', gap: 6,
            background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
            borderRadius: 8, padding: (a.kind === 'image' || a.kind === 'video') ? 0 : '4px 8px 4px 6px',
            maxWidth: 180, overflow: 'hidden',
          }}
        >
          {a.kind === 'image' && a.dataBase64 ? (
            <img
              src={`data:${a.mimeType};base64,${a.dataBase64}`}
              alt={a.name}
              style={{ width: 46, height: 46, objectFit: 'cover', display: 'block' }}
            />
          ) : a.kind === 'video' && a.dataBase64 ? (
            <video
              src={`data:${a.mimeType};base64,${a.dataBase64}`}
              muted
              preload="metadata"
              style={{ width: 46, height: 46, objectFit: 'cover', display: 'block', background: '#000' }}
            />
          ) : (
            <>
              <span style={{ fontSize: 13 }}>📄</span>
              <span style={{
                fontSize: 11, color: 'var(--text-secondary)',
                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 120,
              }}>{a.name}</span>
            </>
          )}
          <button
            onClick={() => onRemove(i)}
            title={t('chat.attachRemove')}
            style={{
              position: (a.kind === 'image' || a.kind === 'video') ? 'absolute' : 'static',
              top: 2, right: 2,
              width: 16, height: 16, borderRadius: '50%', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 11, lineHeight: 1, padding: 0,
              background: (a.kind === 'image' || a.kind === 'video') ? 'rgba(0,0,0,0.55)' : 'transparent',
              border: 'none', color: (a.kind === 'image' || a.kind === 'video') ? '#fff' : 'var(--text-muted)',
              flexShrink: 0,
            }}
          >×</button>
        </div>
      ))}
    </div>
  );
}
