// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatSidebarRow — one conversation in the history list: its colour dot, its
 * title (editable in place), the pin, the colour picker and the delete
 * confirmation.
 *
 * Deleting asks a second question the row must carry: whether the memories
 * VECTORIZED from that conversation go with it. A conversation is a file;
 * what it taught the memory is not, and deleting one silently is the kind of
 * loss that cannot be undone — so the choice is explicit, on the row, every
 * time.
 */
import type { useHoverTip } from './useHoverTip';
import { convLockText } from './vaultNotice';
import { currentLang } from '../../../i18n/useI18n';
import { GlyphLock } from './ChatGlyphs';

/** Palette offered when recolouring a conversation. */
export const COLOR_PALETTE = ['#7c4dff', '#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#ec4899'];

/** Shared style factory for the small per-row action icon buttons. */
export function iconBtnStyle(baseOpacity: number, fontSize = '13px'): React.CSSProperties {
  return {
    width: '22px',
    height: '22px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'transparent',
    border: 'none',
    color: 'var(--text-muted)',
    opacity: baseOpacity,
    cursor: 'pointer',
    fontSize,
    borderRadius: '4px',
    transition: 'opacity 140ms, color 140ms',
  };
}

export interface ChatSidebarRowProps {
  c: ConversationMeta;
  isActive: boolean;
  /**
   * The delete control is switched off (the active conversation is still
   * streaming). The hook refuses that deletion silently AFTER the
   * confirmation — so the control says so BEFORE the question is asked.
   */
  deleteDisabled?: boolean;
  editingId: string | null;
  setEditingId: React.Dispatch<React.SetStateAction<string | null>>;
  editTitle: string;
  setEditTitle: (v: string) => void;
  colorPickerId: string | null;
  setColorPickerId: React.Dispatch<React.SetStateAction<string | null>>;
  setConfirmDeleteId: React.Dispatch<React.SetStateAction<string | null>>;
  /** Reset of the "also forget what it taught the memory" choice when the row
   *  opens the confirmation, so a previous answer never carries over. */
  setDeleteForgetMemory: (v: boolean) => void;
  onLoadConversation: (id: string) => void;
  onRenameConversation: (id: string, title: string) => void;
  onSetColor: (id: string, color: string | undefined) => void;
  onTogglePin: (id: string) => void;
  /** Hover-tip helpers from the parent's useHoverTip. */
  /** The parent's hover-tip helpers, passed whole so the row cannot drift from it. */
  tip: ReturnType<typeof useHoverTip>;
  t: (key: string, vars?: Record<string, string | number>) => string;
  /**
   * What follows the message count. The written list shows the date; the
   * voice timeline already has the day as a header above the row, so it
   * passes the time the exchange started instead.
   */
  dateLabel?: string;
}

export default function ChatSidebarRow({
  c, isActive, deleteDisabled = false, editingId, setEditingId, editTitle, setEditTitle,
  colorPickerId, setColorPickerId, setConfirmDeleteId, setDeleteForgetMemory,
  onLoadConversation, onRenameConversation, onSetColor, onTogglePin, tip, t, dateLabel,
}: ChatSidebarRowProps) {
  const when = dateLabel ?? new Date(c.updatedAt).toLocaleDateString();
  return (
    <div
      className="conv-row"
      onClick={() => {
        if (editingId !== c.id) onLoadConversation(c.id);
      }}
      style={{
        padding: '6px 8px',
        borderRadius: '6px',
        cursor: 'pointer',
        position: 'relative',
        background: isActive ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 8%, transparent)' : 'transparent',
        border: isActive ? '1px solid color-mix(in srgb, var(--accent-violet, #7c4dff) 15%, transparent)' : '1px solid transparent',
        borderLeft: c.color ? `3px solid ${c.color}` : (isActive ? '1px solid color-mix(in srgb, var(--accent-violet, #7c4dff) 15%, transparent)' : '1px solid transparent'),
        transition: 'background 150ms',
        marginBottom: '2px',
        display: 'flex',
        alignItems: 'flex-start',
        gap: '4px',
      }}
      onMouseEnter={e => {
        if (!isActive && editingId !== c.id) e.currentTarget.style.background = 'rgba(255,255,255,0.03)';
      }}
      onMouseLeave={e => {
        if (!isActive && editingId !== c.id) e.currentTarget.style.background = 'transparent';
      }}
    >
      {editingId === c.id ? (
        <div style={{ flex: 1, minWidth: 0 }} onClick={e => e.stopPropagation()}>
          <RenameInput c={c} editTitle={editTitle} setEditTitle={setEditTitle} setEditingId={setEditingId} onRenameConversation={onRenameConversation} />
          <div style={{ fontSize: '9px', color: 'var(--text-muted)', marginTop: '2px' }}>
            {t('chat.sidebarMsgCount', { n: c.messageCount })} · {when}
          </div>
        </div>
      ) : (
        <>
          <div style={{ flex: 1, minWidth: 0 }}>
            <TitleLine c={c} isActive={isActive} t={t} />
            <div style={{ fontSize: '9px', color: 'var(--text-muted)', marginTop: '2px', display: 'flex', alignItems: 'center', gap: 4 }}>
              <span>{t('chat.sidebarMsgCount', { n: c.messageCount })} · {when}</span>
              {/* [VAULT-GOV] This conversation is grounded in protected memory
                  and therefore stays local. Shown HERE, not only once it is
                  open, because the choice of which conversation to continue is
                  made from this list — finding out after asking is finding out
                  too late. */}
              {c.protectedLock && c.protectedLock.vaults.length > 0 && (
                <span
                  title={convLockText(c.protectedLock, t, currentLang())}
                  style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0, color: 'var(--text-muted)' }}
                >
                  <GlyphLock size={9} />
                </span>
              )}
            </div>

            {/* Color picker popover */}
            {colorPickerId === c.id && (
              <ColorPicker c={c} onSetColor={onSetColor} setColorPickerId={setColorPickerId} tip={tip} t={t} />
            )}
          </div>
          <RowActions c={c} deleteDisabled={deleteDisabled} setEditingId={setEditingId} setEditTitle={setEditTitle} setColorPickerId={setColorPickerId} setConfirmDeleteId={setConfirmDeleteId} setDeleteForgetMemory={setDeleteForgetMemory} onTogglePin={onTogglePin} tip={tip} t={t} />
        </>
      )}
    </div>
  );
}

/** The title being renamed: Enter or leaving the field keeps it, Escape drops it. */
function RenameInput({ c, editTitle, setEditTitle, setEditingId, onRenameConversation }: {
  c: ChatSidebarRowProps['c'];
  editTitle: string;
  setEditTitle: ChatSidebarRowProps['setEditTitle'];
  setEditingId: ChatSidebarRowProps['setEditingId'];
  onRenameConversation: ChatSidebarRowProps['onRenameConversation'];
}) {
  return (
    <input
      type="text"
      value={editTitle}
      onChange={e => setEditTitle(e.target.value)}
      onBlur={() => {
        onRenameConversation(c.id, editTitle);
        setEditingId(null);
      }}
      onKeyDown={e => {
        if (e.key === 'Enter') {
          onRenameConversation(c.id, editTitle);
          setEditingId(null);
        } else if (e.key === 'Escape') {
          setEditingId(null);
        }
      }}
      autoFocus
      style={{
        width: '100%',
        background: 'var(--bg-input, rgba(0,0,0,0.2))',
        border: '1px solid var(--accent-violet, #7c4dff)',
        borderRadius: '4px',
        color: 'var(--text-primary)',
        fontSize: '10.5px',
        padding: '2px 4px',
        outline: 'none',
      }}
    />
  );
}

/** The pin and the title of a conversation. */
function TitleLine({ c, isActive, t }: {
  c: ChatSidebarRowProps['c'];
  isActive: boolean;
  t: ChatSidebarRowProps['t'];
}) {
  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      gap: '4px',
    }}>
      {c.pinned && (
        <span style={{ fontSize: '11px', color: c.color || 'var(--accent-violet, #7c4dff)', flexShrink: 0 }}>📌</span>
      )}
      <div style={{
        fontSize: '10.5px',
        fontWeight: 500,
        lineHeight: 1.3,
        color: isActive ? 'var(--accent-violet, #7c4dff)' : 'var(--text-primary)',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        display: '-webkit-box',
        WebkitLineClamp: 2,
        WebkitBoxOrient: 'vertical',
      }}>
        {c.title || t('chat.untitled')}
      </div>
    </div>
  );
}

/** The colours a conversation can wear, and the clear. */
function ColorPicker({ c, onSetColor, setColorPickerId, tip, t }: {
  c: ChatSidebarRowProps['c'];
  onSetColor: ChatSidebarRowProps['onSetColor'];
  setColorPickerId: ChatSidebarRowProps['setColorPickerId'];
  tip: ChatSidebarRowProps['tip'];
  t: ChatSidebarRowProps['t'];
}) {
  return (
    <div
      onClick={e => e.stopPropagation()}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '4px',
        marginTop: '6px',
        flexWrap: 'wrap',
      }}
    >
      {COLOR_PALETTE.map(col => (
        <button
          key={col}
          onClick={e => {
            e.stopPropagation();
            onSetColor(c.id, col);
            setColorPickerId(null);
          }}
          onMouseEnter={e => tip.show(e, t('chat.color'), 'top')}
          onMouseLeave={tip.hide}
          style={{
            width: '14px',
            height: '14px',
            borderRadius: '50%',
            background: col,
            border: c.color === col ? '2px solid var(--text-primary)' : '1px solid rgba(255,255,255,0.2)',
            cursor: 'pointer',
            padding: 0,
          }}
        />
      ))}
      <button
        onClick={e => {
          e.stopPropagation();
          onSetColor(c.id, undefined);
          setColorPickerId(null);
        }}
        onMouseEnter={e => tip.show(e, t('chat.colorClear'), 'top')}
        onMouseLeave={tip.hide}
        style={{
          width: '14px',
          height: '14px',
          borderRadius: '50%',
          background: 'transparent',
          border: '1px solid var(--text-muted)',
          color: 'var(--text-muted)',
          fontSize: '9px',
          lineHeight: 1,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 0,
        }}
      >×</button>
    </div>
  );
}

/** Pin, colour, rename, delete: the row's icon buttons, shown on hover. */
function RowActions({ c, deleteDisabled, setEditingId, setEditTitle, setColorPickerId, setConfirmDeleteId, setDeleteForgetMemory, onTogglePin, tip, t }: {
  c: ChatSidebarRowProps['c'];
  deleteDisabled: boolean;
  setEditingId: ChatSidebarRowProps['setEditingId'];
  setEditTitle: ChatSidebarRowProps['setEditTitle'];
  setColorPickerId: ChatSidebarRowProps['setColorPickerId'];
  setConfirmDeleteId: ChatSidebarRowProps['setConfirmDeleteId'];
  setDeleteForgetMemory: ChatSidebarRowProps['setDeleteForgetMemory'];
  onTogglePin: ChatSidebarRowProps['onTogglePin'];
  tip: ChatSidebarRowProps['tip'];
  t: ChatSidebarRowProps['t'];
}) {
  return (
    <div style={{ display: 'flex', gap: '3px', alignSelf: 'center', flexShrink: 0 }}>
      {/* Pin */}
      <button
        className="conv-del"
        onClick={e => {
          e.stopPropagation();
          onTogglePin(c.id);
        }}
        style={iconBtnStyle(c.pinned ? 1 : 0)}
        onMouseEnter={e => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.color = 'var(--accent-violet, #7c4dff)'; tip.show(e, c.pinned ? t('chat.unpin') : t('chat.pin')); }}
        onMouseLeave={e => { e.currentTarget.style.opacity = c.pinned ? '1' : '0'; e.currentTarget.style.color = c.pinned ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)'; tip.hide(); }}
      >{c.pinned ? '📌' : '⇧'}</button>
      {/* Color */}
      <button
        className="conv-del"
        onClick={e => {
          e.stopPropagation();
          setColorPickerId(prev => (prev === c.id ? null : c.id));
        }}
        style={iconBtnStyle(0)}
        onMouseEnter={e => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.color = c.color || 'var(--accent-violet, #7c4dff)'; tip.show(e, t('chat.color')); }}
        onMouseLeave={e => { e.currentTarget.style.opacity = '0'; e.currentTarget.style.color = 'var(--text-muted)'; tip.hide(); }}
      >●</button>
      {/* Rename */}
      <button
        className="conv-del"
        onClick={e => {
          e.stopPropagation();
          setEditingId(c.id);
          setEditTitle(c.title || '');
        }}
        style={iconBtnStyle(0)}
        onMouseEnter={e => { e.currentTarget.style.opacity = '1'; e.currentTarget.style.color = 'var(--accent-violet, #7c4dff)'; tip.show(e, t('chat.rename')); }}
        onMouseLeave={e => { e.currentTarget.style.opacity = '0'; e.currentTarget.style.color = 'var(--text-muted)'; tip.hide(); }}
      >✎</button>
      {/* Delete */}
      <button
        className="conv-del"
        // aria-disabled rather than `disabled`: React drops every mouse
        // event on a natively disabled button, which would (a) hide the
        // tip that explains WHY the control is off and (b) let the click
        // bubble to the row and open the conversation instead.
        aria-disabled={deleteDisabled}
        aria-label={t(deleteDisabled ? 'chat.deleteWhileStreaming' : 'chat.delete')}
        onClick={e => {
          e.stopPropagation();
          if (deleteDisabled) return;
          tip.hide();
          setDeleteForgetMemory(false);
          setConfirmDeleteId(c.id);
        }}
        style={{ ...iconBtnStyle(0, '15px'), ...(deleteDisabled ? { cursor: 'not-allowed' } : {}) }}
        onMouseEnter={e => {
          e.currentTarget.style.opacity = '1';
          e.currentTarget.style.color = deleteDisabled ? 'var(--text-muted)' : 'hsla(0,70%,65%,1)';
          tip.show(e, t(deleteDisabled ? 'chat.deleteWhileStreaming' : 'chat.delete'));
        }}
        onMouseLeave={e => { e.currentTarget.style.opacity = '0'; e.currentTarget.style.color = 'var(--text-muted)'; tip.hide(); }}
      >×</button>
    </div>
  );
}
