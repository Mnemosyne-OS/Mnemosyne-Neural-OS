// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FolderMoveMenu — « Move to ▾ » in the selection bar (doc 112 §18).
 *
 * The route that needs no pointer: the drag is the quick gesture, this one is
 * reachable from the keyboard, and it moves thirty selected recordings as
 * easily as one.
 *
 * @module widgets/recorder/FolderMoveMenu
 */
import { useRef, useState } from 'react';
import { ChevronDown, Folder, FolderInput, Library } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';

interface Props {
  /** The folders, in the order the sidebar shows them. */
  folders: RecorderBatch[];
  titleOf: (batch: RecorderBatch) => string;
  disabled: boolean;
  /** `null` = outside every folder. */
  onMove: (folderId: string | null) => void;
}

export default function FolderMoveMenu({ folders, titleOf, disabled, onMove }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  useDismissOnOutside(open, () => setOpen(false), [menuRef, triggerRef]);

  const pick = (id: string | null) => { setOpen(false); onMove(id); };

  return (
    <div className="rec-menu-anchor">
      <button
        ref={triggerRef}
        type="button"
        className="rec-glass"
        data-testid="bulk-move"
        aria-expanded={open}
        aria-haspopup="menu"
        disabled={disabled}
        onClick={() => setOpen(o => !o)}
      >
        <FolderInput size={12} /> {t('recorder.folder.moveTo')} <ChevronDown size={11} />
      </button>
      {open && (
        <div ref={menuRef} className="rec-menu rec-glass" role="menu" data-testid="bulk-move-menu">
          <button type="button" role="menuitem" className="rec-menu-item" data-testid="move-to-root" onClick={() => pick(null)}>
            <Library size={13} /> {t('recorder.folder.outOfFolder')}
          </button>
          {folders.length > 0 && <div className="rec-menu-sep" />}
          {folders.map(b => (
            <button key={b.id} type="button" role="menuitem" className="rec-menu-item" data-testid={`move-to-${b.id}`}
              onClick={() => pick(b.id)}>
              <Folder size={13} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{titleOf(b)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
