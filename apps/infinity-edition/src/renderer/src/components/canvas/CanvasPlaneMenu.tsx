// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CanvasPlaneMenu — what a right-click on the EMPTY plane offers.
 *
 * Until now that gesture did nothing at all: every other surface in the app has
 * a context menu (an ornament, a node of the graph, a dock item, an artboard, a
 * task) and the board itself was the one place a right-click fell through. This
 * is that menu, and its first entry is the one thing that needs a spot on the
 * board to exist: a shortcut.
 *
 * 🚨 The press already answered "where". The menu is opened AT a point, so the
 * chip lands there and the placement crosshair (doc 87 §6.4b) is not needed —
 * the question was asked before anything was written, which is the rule, and
 * here it was asked by the gesture itself.
 *
 * 🚨 At the cap it does not hide the entry, it disables it WITH the count. A
 * feature that disappears reads as a feature that is not there; a refusal that
 * says "24 of 24" reads as a limit, which is what it is.
 */
import { useState, useCallback } from 'react';
import { Link2, LayoutGrid, XSquare, LayoutDashboard, Wrench, Atom, Eye } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import ContextMenuShell, { menuItemStyle } from '../ui/ContextMenuShell';
import LinkDialog, { type LinkDraft } from './ornaments/LinkDialog';
import TemplateLibrary from '../widgets/dataWidget/TemplateLibrary';
import { addLinkItem, updateLinkItem, readOrnaments, ITEM_CAPS } from './ornaments/useOrnaments';
import type { PlaneMenuAt } from './planeMenuTarget';
import { readLayers } from '../../theme/useBackground';
import { setPhysicsPlaying, isPhysicsBackdropMounted } from './physics/physicsPlay';

export default function CanvasPlaneMenu({ at, onClose, onOrganize, onCloseAll, onOpenDevDesktop, devDesktop }: {
  at: PlaneMenuAt;
  onClose: () => void;
  /**
   * "Tidy everything" — the rail's ⛶, offered where the person is looking
   * (the field asked for it from the board, not from the rail). Absent = the
   * host offers no such gesture and no item is drawn.
   */
  onOrganize?: () => void;
  /**
   * « Close every window » of this board. The count is in the label: a
   * gesture that closes twelve windows says twelve before it is pressed.
   * Absent = no item.
   */
  onCloseAll?: () => void;
  /**
   * « Open the Dev desktop » (doc 131). `devDesktop` says what the press will
   * do: go to the board that exists, create it, or nothing because the pager
   * is full, or two boards already carry the name — then the item is DISABLED
   * and says why, never hidden.
   */
  onOpenDevDesktop?: () => void;
  devDesktop?: 'open' | 'ambiguous' | 'create' | 'full';
}) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  // The dashboard library (doc 130 lot 5): a dialog, like the shortcut form.
  const [library, setLibrary] = useState(false);

  // Read at open, not at render-of-every-frame: the menu is short-lived and the
  // count it shows is the count at the moment the human asked.
  const [used] = useState(() => readOrnaments().links.length);
  const full = used >= ITEM_CAPS.links;
  // Whether there is anything to tidy — a window or a cockpit card on this
  // board. Read from the DOM at open, like the count above: the windows'
  // store and the cards' store are two modules this menu has no reason to
  // import, and what is painted is what a tidy would move. An empty board
  // gets no item: tidying nothing is not a gesture.
  const [tidyable] = useState(() => (
    document.querySelectorAll('[data-widget-id], [data-ornament-id^="cockpit-"]').length > 0
  ));

  // EXPERIMENTAL: the physics background can be played with only when it is
  // the background. Read at open, like the counts here.
  // On screen, not merely chosen: the light mode strips the layer.
  const [physicsOn] = useState(() => readLayers().has('physics') && isPhysicsBackdropMounted());

  // Open windows on this board, read at open like the counts above.
  const [openWindows] = useState(() => document.querySelectorAll('[data-widget-id]').length);

  const submit = useCallback((draft: LinkDraft) => {
    const id = addLinkItem(draft.url, draft.label, draft.target, at.world, {
      iconPath: draft.iconPath,
      cadenceMs: draft.cadenceMs,
    });
    // A brand-new shortcut carries no cut history of its own; if the human cut a
    // background while filling the form, the original is remembered right after.
    // 🪤 The store NAMES the chip it made: finding it by reading the list back
    // and taking the last one is only true while `addLinkItem` appends.
    if (id && draft.iconOrigPath) updateLinkItem(id, { iconOrigPath: draft.iconOrigPath });
    // The store refuses for two reasons and the dialog has a line for each; a
    // null here after a URL the dialog itself normalized means the cap.
    return id ? null : 'appearance.linkCapReached';
  }, [at.world]);

  if (library) {
    return <TemplateLibrary onClose={() => { setLibrary(false); onClose(); }} />;
  }

  if (adding) {
    return (
      <LinkDialog
        onSubmit={submit}
        onClose={() => { setAdding(false); onClose(); }}
      />
    );
  }

  return (
    <ContextMenuShell
      x={at.screen.x}
      y={at.screen.y}
      title={t('appearance.planeMenuTitle')}
      onClose={onClose}
    >
      <button
        role="menuitem"
        onClick={() => setAdding(true)}
        disabled={full}
        style={{ ...menuItemStyle, opacity: full ? 0.45 : 1, cursor: full ? 'default' : 'pointer' }}
      >
        <Link2 size={13} strokeWidth={1.8} />
        {full
          ? t('appearance.linkCapReachedShort', { used: String(used), cap: String(ITEM_CAPS.links) })
          : t('appearance.linkAdd')}
      </button>
      <button
        role="menuitem"
        onClick={() => setLibrary(true)}
        style={menuItemStyle}
      >
        <LayoutDashboard size={13} strokeWidth={1.8} />
        {t('dataWidget.lib.menu')}
      </button>
      {/* « Qu'est-ce que je regarde ? » (doc 154 lot 7): one picture of the
          screen, shown in a dialog before anything leaves. The press is the gesture. */}
      <button
        role="menuitem"
        data-testid="plane-menu-screen-look"
        onClick={() => {
          onClose();
          void import('../../lib/screenLook')
            .then((m) => m.openScreenLook())
            .catch((err: unknown) => console.error('[PLANE MENU] screen dialog not opened:', err));
        }}
        style={menuItemStyle}
      >
        <Eye size={13} strokeWidth={1.8} />
        {t('screenLook.menu')}
      </button>
      {onOpenDevDesktop && devDesktop && (
        <button
          role="menuitem"
          disabled={devDesktop === 'full' || devDesktop === 'ambiguous'}
          onClick={() => { onOpenDevDesktop(); onClose(); }}
          style={{ ...menuItemStyle, opacity: devDesktop === 'full' || devDesktop === 'ambiguous' ? 0.45 : 1, cursor: devDesktop === 'full' || devDesktop === 'ambiguous' ? 'default' : 'pointer' }}
        >
          <Wrench size={13} strokeWidth={1.8} />
          {t(devDesktop === 'open' ? 'nav.devDesktopOpen' : devDesktop === 'create' ? 'nav.devDesktopCreate' : devDesktop === 'ambiguous' ? 'nav.devDesktopAmbiguous' : 'nav.devDesktopFull')}
        </button>
      )}
      {physicsOn && (
        <button
          role="menuitem"
          onClick={() => { setPhysicsPlaying(true); onClose(); }}
          style={menuItemStyle}
        >
          <Atom size={13} strokeWidth={1.8} />
          {t('physics.play')}
        </button>
      )}
      {onOrganize && tidyable && (
        <button
          role="menuitem"
          onClick={() => { onOrganize(); onClose(); }}
          style={menuItemStyle}
        >
          <LayoutGrid size={13} strokeWidth={1.8} />
          {t('nav.organizeGrid')}
        </button>
      )}
      {onCloseAll && openWindows > 0 && (
        <button
          role="menuitem"
          onClick={() => { onCloseAll(); onClose(); }}
          style={menuItemStyle}
        >
          <XSquare size={13} strokeWidth={1.8} />
          {t('nav.closeAll', { count: String(openWindows) })}
        </button>
      )}
    </ContextMenuShell>
  );
}
