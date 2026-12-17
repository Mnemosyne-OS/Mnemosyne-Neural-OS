// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * menuTours — the tours of the rail, the first ground (doc 247 §5).
 *
 * The targets are stable handles, never translated labels: `data-tour` set on
 * the rail for these tours, plus the handles the rail already carried
 * (`data-nav-item`, `data-testid`, `data-dock-ctx`). `menuTours.test.ts`
 * refuses a handle that no source file sets.
 *
 * @module lib/tours/menuTours
 */
import type { Tour } from './tourMachine';

/** The rail itself. */
export const SEL_RAIL = '[data-testid="nav"]';
/** The orb button at the rail's start. */
export const SEL_ORB = '[data-tour="rail-orb"]';
/** The desktop pager. */
export const SEL_DESKTOPS = '[data-testid="desktop-switcher"]';
/** The dock: the person's apps and folders. */
export const SEL_DOCK = '[data-tour="rail-dock"]';
/** The dock's apps (draggable entries, never a system button); the first match is the first app. */
export const SEL_FIRST_APP = '[data-tour="rail-dock"] [data-nav-item][draggable="true"]';
/** The system tools' fold toggle. */
export const SEL_TOOLS = '[data-nav-item="sys-tools"]';
/** The rail's own fold button. */
export const SEL_COLLAPSE = '[data-nav-item="sys-collapse"]';
/** Any open right-click menu of the rail. */
export const SEL_DOCK_MENU = '[data-dock-ctx]';

/** The rail in six stops: what each part is for. */
export const MENU_BASICS: Tour = {
  id: 'menu-basics',
  titleKey: 'tour.menu.title',
  nextTourId: 'menu-right-click',
  steps: [
    { id: 'rail', targets: [SEL_RAIL], titleKey: 'tour.menu.rail.title', bodyKey: 'tour.menu.rail.body', ghost: 'point', rail: 'close-menu' },
    { id: 'orb', targets: [SEL_ORB], titleKey: 'tour.menu.orb.title', bodyKey: 'tour.menu.orb.body', ghost: 'point' },
    { id: 'desktops', targets: [SEL_DESKTOPS], titleKey: 'tour.menu.desktops.title', bodyKey: 'tour.menu.desktops.body', ghost: 'point' },
    { id: 'apps', targets: [SEL_FIRST_APP, SEL_DOCK], titleKey: 'tour.menu.apps.title', bodyKey: 'tour.menu.apps.body', ghost: 'click' },
    { id: 'tools', targets: [SEL_TOOLS], titleKey: 'tour.menu.tools.title', bodyKey: 'tour.menu.tools.body', ghost: 'point' },
    { id: 'collapse', targets: [SEL_COLLAPSE], titleKey: 'tour.menu.collapse.title', bodyKey: 'tour.menu.collapse.body', ghost: 'point' },
  ],
};

/** The right-click: the ghost opens the real menu, then the person does it. */
export const MENU_RIGHT_CLICK: Tour = {
  id: 'menu-right-click',
  titleKey: 'tour.rightClick.title',
  steps: [
    {
      id: 'app-menu', targets: [SEL_FIRST_APP, SEL_DOCK_MENU],
      titleKey: 'tour.rightClick.appMenu.title', bodyKey: 'tour.rightClick.appMenu.body',
      ghost: 'right-click', rail: 'open-item-menu',
    },
    {
      id: 'your-turn', targets: [SEL_DOCK, SEL_DOCK_MENU],
      titleKey: 'tour.rightClick.yourTurn.title', bodyKey: 'tour.rightClick.yourTurn.body',
      ghost: 'none', rail: 'close-menu', awaitSelector: SEL_DOCK_MENU,
    },
    {
      id: 'dock-menu', targets: [SEL_DOCK, SEL_DOCK_MENU],
      titleKey: 'tour.rightClick.dockMenu.title', bodyKey: 'tour.rightClick.dockMenu.body',
      ghost: 'right-click', aim: 'gap', rail: 'open-dock-menu',
    },
    {
      id: 'arrange', targets: [SEL_DOCK],
      titleKey: 'tour.rightClick.arrange.title', bodyKey: 'tour.rightClick.arrange.body',
      ghost: 'drag', dragTo: { selector: SEL_FIRST_APP, nth: 2 }, rail: 'close-menu',
    },
  ],
};

/** Every shipped tour, by id. */
export const TOURS: Readonly<Record<string, Tour>> = {
  [MENU_BASICS.id]: MENU_BASICS,
  [MENU_RIGHT_CLICK.id]: MENU_RIGHT_CLICK,
};
