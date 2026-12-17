// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DesksPanel — where an avatar is shown (doc 181 §2, §13.4): one switch row
 * per desktop of the board, and on top « Every other desktop », the default.
 *
 * A desktop's switch is on when the desktop was given this avatar, and a
 * click always turns it the other way: off, the desktop goes back to the
 * default avatar. The default is its own row, not a tick on every desktop:
 * shown as ticked-and-locked on each free desktop, the default avatar could
 * never be unticked anywhere (field 2026-10-28). Under each desktop, who it
 * shows now, so a switch off never hides which face is there.
 *
 * The same panel in the workshop's Desktops node and the catalogue's selection.
 *
 * @module widgets/avatarStudio/DesksPanel
 */
import { useI18n } from '../../../i18n/useI18n';
import { avatarForDesktop, type Avatar, type AvatarBook } from '../../../theme/useAvatars';
import { useActiveDesktop } from '../../../lib/useActiveDesktop';
import { HairlineToggleVisual } from '../../ui/HairlineToggle';
import { deskWear } from './catalogueModel';

interface DeskSwitchProps {
  label: string;
  sub: string;
  on: boolean;
  disabled?: boolean;
  title?: string;
  onToggle: () => void;
}

/** One row: the desktop's name, who it shows, and its switch. */
function DeskSwitch({ label, sub, on, disabled = false, title, onToggle }: DeskSwitchProps) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} title={title} onClick={onToggle} className="as-desk-row">
      <span className="as-desk-row-text">
        <span className="as-desk-row-name">{label}</span>
        {sub && <span className="as-desk-row-sub">{sub}</span>}
      </span>
      <HairlineToggleVisual on={on} disabled={disabled} />
    </button>
  );
}

interface DesksPanelProps {
  book: AvatarBook;
  avatar: Avatar;
  nameOf: (a: Avatar) => string;
  /** A desktop given to the avatar, or taken back (null: the default avatar). */
  onAssign: (desktopId: string, avatarId: string | null) => void;
  /** The avatar becomes the default: every desktop with none of its own shows it. */
  onMakeDefault: (avatarId: string) => void;
}

export function DesksPanel({ book, avatar, nameOf, onAssign, onMakeDefault }: DesksPanelProps) {
  const { t } = useI18n();
  const board = useActiveDesktop();
  const isDefault = avatar.id === book.defaultId;

  return (
    <div role="group" aria-label={t('avatarStudio.tab.desks')} className="as-desk-rows">
      {/* There is always a default: this one is taken back by making another the default. */}
      <DeskSwitch
        label={t('avatarStudio.deskRows.others')} sub={t('avatarStudio.deskRows.othersSub')}
        on={isDefault} disabled={isDefault} title={isDefault ? t('avatarStudio.deskRows.defaultStays') : undefined}
        onToggle={() => onMakeDefault(avatar.id)}
      />
      {!board || board.desktops.length === 0 ? (
        <span className="as-desk-row-sub">{t('avatarStudio.noDesktops')}</span>
      ) : board.desktops.map((d, i) => {
        const own = deskWear(book, d.id, avatar.id) === 'own';
        const shown = avatarForDesktop(book, d.id);
        const sub = own ? '' : book.byDesktop[d.id] === shown.id
          ? t('avatarStudio.wornBy', { name: nameOf(shown) })
          : t('avatarStudio.deskRows.byDefault', { name: nameOf(shown) });
        return (
          <DeskSwitch
            key={d.id}
            label={`${d.name || t('avatarStudio.desktopN', { n: i + 1 })}${d.id === board.id ? ` · ${t('avatarStudio.shown')}` : ''}`}
            sub={sub} on={own}
            onToggle={() => onAssign(d.id, own ? null : avatar.id)}
          />
        );
      })}
    </div>
  );
}
