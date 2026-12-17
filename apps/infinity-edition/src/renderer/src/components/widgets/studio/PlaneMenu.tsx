// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlaneMenu — right-click on a plane, and everything it can do is right there.
 *
 * The action bar under the board already carries these, but a bar is a place
 * you go and a right-click is a place you already are. Saving stays a CHOICE of
 * vault, every time, so the vaults are listed one by one rather than hidden
 * behind a default (doc 58).
 *
 * An error plane gets the short version: there is nothing to save, place or
 * duplicate when no picture was produced, and offering it would be a menu of
 * dead controls.
 */
import {
  ImagePlus, Save, Trash2, Copy, Eraser, Info, ChevronsUp, ChevronsDown, ChevronUp, ChevronDown, Download, LogOut,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import ContextMenuShell, { menuItemStyle } from '../../ui/ContextMenuShell';
import type { Artboard } from './studioBoardStore';

export interface PlaneMenuProps {
  board: Artboard;
  x: number;
  y: number;
  /**
   * Opens the vault picker (the capture flow's: search, « new vault »,
   * remembered choice) for this picture — doc 92 §27. It replaced one menu row
   * per vault, which at 560 vaults was a wall.
   */
  onSaveToVault: () => void;
  /** Saves this picture as a file wherever the person picks, at full resolution. */
  onExport: () => void;
  onToCanvas: () => void;
  onDuplicate: () => void;
  /** Opens the panel with the prompt, the rating, the remark and the facts. */
  onInfo: () => void;
  /** Where this plane sits in the stack. */
  onArrange: (how: 'front' | 'forward' | 'backward' | 'back') => void;
  /** Throws the picture away and keeps the words that asked for it. */
  onDiscard: () => void;
  /** Deletes the picture for good: off the board, and its file once Ctrl+Z can no longer bring it back. */
  onRemove: () => void;
  /** Takes it off this plan, and keeps its file in the generations folder. */
  onRemoveFromPlan: () => void;
  onClose: () => void;
}

export default function PlaneMenu({
  board, x, y, onSaveToVault, onExport, onToCanvas, onDuplicate, onInfo, onArrange, onDiscard, onRemove,
  onRemoveFromPlan, onClose,
}: PlaneMenuProps) {
  const { t } = useI18n();
  const hasPicture = !!board.path && board.status === 'ready';

  /** Every row closes the menu: an action taken is a menu finished. */
  const run = (fn: () => void) => () => { fn(); onClose(); };

  return (
    <ContextMenuShell x={x} y={y} title={board.prompt || t('imageStudio.title')} onClose={onClose}>
      {/* First, and offered on a failed plane too: the words that were asked
          are worth reading whether or not a picture came back. */}
      <button role="menuitem" onClick={run(onInfo)} style={menuItemStyle}>
        <Info size={13} strokeWidth={1.8} />
        {t('imageStudio.info')}
      </button>

      {/* Where it sits in the stack. Offered on every plane, because a failed
          one can cover a good one just as well. */}
      <div style={sectionStyle}>{t('imageStudio.arrange')}</div>
      <button role="menuitem" onClick={run(() => onArrange('front'))} style={menuItemStyle}>
        <ChevronsUp size={13} strokeWidth={1.8} />
        {t('imageStudio.bringToFront')}
      </button>
      <button role="menuitem" onClick={run(() => onArrange('forward'))} style={menuItemStyle}>
        <ChevronUp size={13} strokeWidth={1.8} />
        {t('imageStudio.bringForward')}
      </button>
      <button role="menuitem" onClick={run(() => onArrange('backward'))} style={menuItemStyle}>
        <ChevronDown size={13} strokeWidth={1.8} />
        {t('imageStudio.sendBackward')}
      </button>
      <button role="menuitem" onClick={run(() => onArrange('back'))} style={menuItemStyle}>
        <ChevronsDown size={13} strokeWidth={1.8} />
        {t('imageStudio.sendToBack')}
      </button>
      <div style={dividerStyle} />

      {hasPicture && (
        <>
          <button role="menuitem" onClick={run(onToCanvas)} style={menuItemStyle}>
            <ImagePlus size={13} strokeWidth={1.8} />
            {t('imageStudio.toCanvas')}
          </button>
          <button role="menuitem" onClick={run(onDuplicate)} style={menuItemStyle}>
            <Copy size={13} strokeWidth={1.8} />
            {t('imageStudio.duplicate')}
          </button>

          <button role="menuitem" onClick={run(onExport)} style={menuItemStyle}>
            <Download size={13} strokeWidth={1.8} />
            {t('imageStudio.menuExport')}
          </button>
          <button role="menuitem" onClick={run(onSaveToVault)} style={menuItemStyle}>
            <Save size={13} strokeWidth={1.8} />
            {t('imageStudio.menuSaveToVault')}
          </button>
          <div style={dividerStyle} />
        </>
      )}

      {/* Two removals, named apart: one keeps the words, the other keeps
          nothing. Offering only one of them under a single "delete" is how a
          board fills up with planes nobody can get rid of. */}
      {hasPicture && (
        <button role="menuitem" onClick={run(onDiscard)} style={menuItemStyle}>
          <Eraser size={13} strokeWidth={1.8} />
          {t('imageStudio.menuDiscard')}
        </button>
      )}
      <button role="menuitem" onClick={run(onRemoveFromPlan)} style={menuItemStyle}>
        <LogOut size={13} strokeWidth={1.8} />
        {t('imageStudio.menuRemoveFromPlan')}
      </button>
      <button
        role="menuitem"
        onClick={run(onRemove)}
        style={{ ...menuItemStyle, color: 'var(--accent-danger-text, #ef4444)' }}
      >
        <Trash2 size={13} strokeWidth={1.8} />
        {board.text ? t('imageStudio.menuDeleteText') : t('imageStudio.menuDeleteImage')}
      </button>
    </ContextMenuShell>
  );
}

const sectionStyle: React.CSSProperties = {
  margin: '6px 8px 2px', fontSize: 9.5, letterSpacing: '0.1em',
  textTransform: 'uppercase', color: 'var(--text-muted)',
};

const dividerStyle: React.CSSProperties = {
  height: 1, margin: '4px 6px', background: 'var(--border-subtle)',
};
