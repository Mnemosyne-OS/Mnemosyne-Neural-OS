// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The image gallery's context menu, near and far (doc 86 §13), and its
 * delete confirm. Up close the menu sits inside the widget (the canvas plane
 * is transformed); far away it is portaled to the screen (ContextMenuShell),
 * because a menu drawn at the board's zoom is a grey smudge (doc 59 §6.7).
 * Drawn by ImageGalleryWidget, which owns the selection and every operation.
 */
import type { MouseEvent, RefObject } from 'react';
import { createPortal } from 'react-dom';
import ContextMenuShell, { MENU_Z, menuItemStyle } from '../../ui/ContextMenuShell';
import { menuBtnStyle, surfaceBtn, type GalleryMenuState, type GalleryVault } from './galleryTypes';

type T = (key: string) => string;

/** The operations the menu offers; each one is the widget's own. */
export interface MenuOps {
  onOpenFirst: () => void;
  onSendToChat: () => void;
  onEdit: () => void;
  onCopyPaths: () => Promise<void>;
  onReveal: () => Promise<void>;
  onToggleMove: () => void;
  onMove: (toWorkspaceId: string) => Promise<void>;
  onDelete: () => void;
}

// The dock context menu's hover recipe — imperative on purpose, no state churn.
const menuHoverOn = (e: MouseEvent) => { (e.currentTarget as HTMLElement).style.background = 'var(--nav-btn-hover)'; };
const menuHoverOff = (e: MouseEvent) => { (e.currentTarget as HTMLElement).style.background = 'transparent'; };

/** The near menu's « move to » rows. */
function NearMoveRows({ moveOpen, otherVaults, ops, t }: { moveOpen: boolean; otherVaults: GalleryVault[]; ops: MenuOps; t: T }) {
  return (
    <>
      <button style={menuBtnStyle} onMouseEnter={menuHoverOn} onMouseLeave={menuHoverOff} onClick={ops.onToggleMove}>
        {t('theia.gallery.ctxMoveTo')}
      </button>
      {moveOpen && otherVaults.map(v => (
        <button
          key={v.workspaceId}
          style={{ ...menuBtnStyle, paddingLeft: 26, color: 'var(--text-secondary)' }} onMouseEnter={menuHoverOn} onMouseLeave={menuHoverOff}
          onClick={() => { void ops.onMove(v.workspaceId); }}
        >{v.name}</button>
      ))}
    </>
  );
}

/** Context menu — positioned inside the widget (transform-safe). */
export function GalleryNearMenu({ menu, menuRef, pickedCount, otherVaults, ops, t }: {
  menu: GalleryMenuState; menuRef: RefObject<HTMLDivElement>; pickedCount: number; otherVaults: GalleryVault[]; ops: MenuOps; t: T;
}) {
  return (
    <div
      data-gallery-menu
      ref={menuRef}
      style={{
        position: 'absolute', left: Math.max(4, menu.x), top: Math.max(4, menu.y), zIndex: 30,
        minWidth: 190, padding: 4, borderRadius: 10,
        // The MENU token, not --bg-surface: surfaces are translucent by
        // design (widgets add their own backdrop blur) and the menu was
        // see-through over the thumbnails (field 2026-08-24). The dock
        // context menu's recipe, verbatim.
        background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
        boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
      }}
    >
      <button style={menuBtnStyle} onMouseEnter={menuHoverOn} onMouseLeave={menuHoverOff} onClick={ops.onOpenFirst}>{t('theia.gallery.ctxOpen')}</button>
      <button style={menuBtnStyle} onMouseEnter={menuHoverOn} onMouseLeave={menuHoverOff} onClick={ops.onSendToChat}>
        {t('theia.gallery.ctxSendChat')}
      </button>
      <button style={menuBtnStyle} onMouseEnter={menuHoverOn} onMouseLeave={menuHoverOff} onClick={ops.onEdit}>
        {t('theia.gallery.ctxEdit')}
      </button>
      <button style={menuBtnStyle} onMouseEnter={menuHoverOn} onMouseLeave={menuHoverOff} onClick={() => { void ops.onCopyPaths(); }}>
        {t('theia.gallery.ctxCopyPath')}
      </button>
      {pickedCount === 1 && (
        <button style={menuBtnStyle} onMouseEnter={menuHoverOn} onMouseLeave={menuHoverOff} onClick={() => { void ops.onReveal(); }}>
          {t('theia.gallery.ctxReveal')}
        </button>
      )}
      {otherVaults.length > 0 && <NearMoveRows moveOpen={menu.moveOpen} otherVaults={otherVaults} ops={ops} t={t} />}
      <button
        style={{ ...menuBtnStyle, color: 'var(--accent-danger-text, #e58b8b)' }} onMouseEnter={menuHoverOn} onMouseLeave={menuHoverOff}
        onClick={ops.onDelete}
      >{t('theia.gallery.ctxDelete')}</button>
    </div>
  );
}

/** The far menu's « move to » rows. */
function FarMoveRows({ moveOpen, otherVaults, ops, t }: { moveOpen: boolean; otherVaults: GalleryVault[]; ops: MenuOps; t: T }) {
  return (
    <>
      <button role="menuitem" style={menuItemStyle} onClick={ops.onToggleMove}>
        {t('theia.gallery.ctxMoveTo')}
      </button>
      {moveOpen && otherVaults.map(v => (
        <button
          key={v.workspaceId}
          role="menuitem"
          style={{ ...menuItemStyle, paddingLeft: 24, color: 'var(--text-secondary)' }}
          onClick={() => { void ops.onMove(v.workspaceId); }}
        >{v.name}</button>
      ))}
    </>
  );
}

/** The near view's menu, same rows, same operations — portaled to the
 *  screen so it reads at any zoom (ContextMenuShell). */
export function GalleryFarMenu({ menu, title, onClose, pickedCount, otherVaults, ops, t }: {
  menu: GalleryMenuState; title: string; onClose: () => void; pickedCount: number; otherVaults: GalleryVault[]; ops: MenuOps; t: T;
}) {
  return (
    <ContextMenuShell x={menu.x} y={menu.y} title={title} onClose={onClose}>
      <button role="menuitem" style={menuItemStyle} onClick={ops.onOpenFirst}>{t('theia.gallery.ctxOpen')}</button>
      <button role="menuitem" style={menuItemStyle} onClick={ops.onSendToChat}>{t('theia.gallery.ctxSendChat')}</button>
      <button role="menuitem" style={menuItemStyle} onClick={ops.onEdit}>{t('theia.gallery.ctxEdit')}</button>
      <button role="menuitem" style={menuItemStyle} onClick={() => { void ops.onCopyPaths(); }}>{t('theia.gallery.ctxCopyPath')}</button>
      {pickedCount === 1 && (
        <button role="menuitem" style={menuItemStyle} onClick={() => { void ops.onReveal(); }}>{t('theia.gallery.ctxReveal')}</button>
      )}
      {otherVaults.length > 0 && <FarMoveRows moveOpen={menu.moveOpen} otherVaults={otherVaults} ops={ops} t={t} />}
      <button
        role="menuitem"
        style={{ ...menuItemStyle, color: 'var(--accent-danger-text, #e58b8b)' }}
        onClick={ops.onDelete}
      >{t('theia.gallery.ctxDelete')}</button>
    </ContextMenuShell>
  );
}

/**
 * The delete confirm, in either view. Up close it covers the widget; far
 * away it is portaled to the screen, for the same reason as the far menu:
 * inside the plane it would be drawn at the board's zoom.
 */
export function DeleteConfirm({ where, count, onCancel, onConfirm, t }: {
  where: 'widget' | 'screen'; count: number; onCancel: () => void; onConfirm: () => Promise<void>; t: T;
}) {
  const panel = (
    <div
      data-gallery-menu
      onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}
      style={{
        position: where === 'widget' ? 'absolute' : 'fixed', inset: 0,
        zIndex: where === 'widget' ? 40 : MENU_Z,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'color-mix(in srgb, var(--bg-void, #000) 45%, transparent)',
      }}
    >
      <div style={{
        minWidth: 300, maxWidth: 440, padding: '16px 18px', borderRadius: 12,
        background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
        boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
      }}>
        <div style={{ fontSize: 12.5, lineHeight: 1.6, color: 'var(--text-primary)' }}>
          {t('theia.gallery.deleteConfirm').replace('{n}', String(count))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
          <button onClick={onCancel} style={surfaceBtn}>{t('common.cancel')}</button>
          <button
            onClick={() => { void onConfirm(); }}
            style={{ ...surfaceBtn, color: 'var(--accent-danger-text, #e58b8b)', border: '1px solid var(--accent-danger-text, #e58b8b)' }}
          >{t('theia.gallery.confirmYes')}</button>
        </div>
      </div>
    </div>
  );
  return where === 'widget' ? panel : createPortal(panel, document.body);
}
