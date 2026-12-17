// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatAttachMenu — a single "+" button that unfolds the attach options
 * (image / video / document) to save room in the composer. Options the active
 * model can't interpret are greyed out with a reason.
 */
import { useRef, useState } from 'react';
import { Plus, Image as ImageIcon, Film, Paperclip } from 'lucide-react';
import type { ModelCapabilities } from './modelCapabilities';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';

interface ChatAttachMenuProps {
  t: (key: string) => string;
  caps: ModelCapabilities;
  onImage: () => void;
  onVideo: () => void;
  onDocument: () => void;
}

export function ChatAttachMenu({ t, caps, onImage, onVideo, onDocument }: ChatAttachMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useDismissOnOutside(open, () => setOpen(false), [rootRef]);

  const row = (
    icon: React.ReactNode,
    label: string,
    hint: string | null,
    enabled: boolean,
    onClick: () => void,
  ) => (
    <button
      onClick={() => { if (enabled) { onClick(); setOpen(false); } }}
      disabled={!enabled}
      style={{
        display: 'flex', alignItems: 'center', gap: 9, width: '100%',
        padding: '7px 10px', borderRadius: 7, cursor: enabled ? 'pointer' : 'not-allowed',
        background: 'transparent', border: 'none', textAlign: 'left',
        color: enabled ? 'var(--text-secondary)' : 'var(--text-muted)',
        opacity: enabled ? 1 : 0.5, transition: 'background 120ms',
      }}
      onMouseEnter={e => { if (enabled) e.currentTarget.style.background = 'var(--bg-surface-hover)'; }}
      onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
    >
      <span style={{ flexShrink: 0, display: 'flex' }}>{icon}</span>
      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <span style={{ fontSize: 12 }}>{label}</span>
        {hint && <span style={{ fontSize: 9.5, color: 'var(--text-muted)', lineHeight: 1.3 }}>{hint}</span>}
      </span>
    </button>
  );

  return (
    <div ref={rootRef} style={{ position: 'relative', flexShrink: 0 }}>
      <button
        onClick={() => setOpen(o => !o)}
        title={t('chat.attach')}
        style={{
          width: 30, height: 30, borderRadius: 8, cursor: 'pointer',
          background: open ? 'var(--bg-surface-hover)' : 'transparent', border: 'none',
          color: open ? 'var(--text-primary)' : 'var(--text-muted)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          transition: 'all 150ms',
        }}
        onMouseEnter={e => { if (!open) e.currentTarget.style.color = 'var(--text-primary)'; }}
        onMouseLeave={e => { if (!open) e.currentTarget.style.color = 'var(--text-muted)'; }}
      >
        <Plus size={18} style={{ transform: open ? 'rotate(45deg)' : 'none', transition: 'transform 150ms' }} />
      </button>

      {open && (
        <div
          onPointerDown={e => e.stopPropagation()}
          style={{
            position: 'absolute', bottom: 'calc(100% + 6px)', left: 0, zIndex: 60,
            minWidth: 190, padding: 4, borderRadius: 10,
            background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
            boxShadow: '0 12px 40px rgba(0,0,0,0.45)',
          }}
        >
          {row(<ImageIcon size={16} />, t('chat.attachImage'), caps.canImage ? null : t('chat.visionNeedsCloud'), caps.canImage, onImage)}
          {row(<Film size={16} />, t('chat.attachVideo'), caps.canVideo ? null : t('chat.videoNeedsGemini'), caps.canVideo, onVideo)}
          {row(<Paperclip size={16} />, t('chat.attachDocument'), null, true, onDocument)}
        </div>
      )}
    </div>
  );
}
