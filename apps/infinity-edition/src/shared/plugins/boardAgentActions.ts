// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * boardAgentActions — the board itself on the agent door (doc 149 §11).
 *
 * Tony, 2026-10-12: the agent composes the person's workspace. The board is
 * not a cartridge, but it rides the SAME door as one: a built-in declaration
 * here, served by the primary window's canvas (BoardAgentActions.tsx), so the
 * catalog, the argument check, the scopes and the license gate are the ones
 * every cartridge action already goes through. No channel of its own.
 *
 * ⚠️ Import-free: main reads it (list, check) and the renderer reads it (which
 * actions it serves). One list for both sides.
 *
 * ⛔ Left out on purpose: removing a desktop (it closes its windows and the
 * person confirms with the count).
 *
 * The decor (shortcuts, photos, stickers, world clocks) uses the store calls
 * the right-click menu of the plane already makes (doc 119).
 *
 * @module shared/plugins/boardAgentActions
 */

export const BOARD_CARTRIDGE_ID = '@mnemosyne/board';
export const BOARD_DISPLAY_NAME = 'Mnemosyne board';

/**
 * What showMedia opens, one list for main's grant (board/agentMedia) and the
 * canvas' viewer choice: pictures and films in a viewer window, PDF in the
 * PDF reader. `media` lists these only, plus sounds, flagged as not shown.
 */
export const SHOW_MEDIA_EXTENSIONS = {
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif'],
  video: ['mp4', 'webm', 'mov'],
  pdf: ['pdf'],
} as const;
/** The sounds `media` lists (the explorer's own audio kinds); showMedia does not play them. */
export const LISTED_AUDIO_EXTENSIONS = ['mp3', 'm4a', 'wav', 'ogg', 'oga', 'opus', 'flac', 'aac'] as const;

const WINDOW_ID = { type: 'string', description: 'A window id from windows, a built-in window id from windows.openable, or an app’s name.', maxLength: 200 } as const;
const DESKTOP = { type: 'string', description: 'A desktop id or its name, from desktops.', maxLength: 80 } as const;

export const BOARD_MANIFEST = {
  displayName: BOARD_DISPLAY_NAME,
  agentGuide: [
    'Compose a desktop: createDesktop, then openWindow for each window, then arrange. If createDesktop is refused (DESKTOP_LIMIT, 9 desktops), STOP and say it, or switchDesktop to an existing one: never open windows after a refusal, they would land on the desktop on screen.',
    'A window id can be its id, its app id, or its name (Atlas). An app opened with openWindow lands on the desktop on screen.',
    'Decor (addLink, addImage, addClock) lands on a free spot of the view, never under a window.',
    'Chain board steps in one cartridge.steps call.',
  ],
  agentActions: [
    {
      id: 'windows',
      summary: 'The windows open on the desktop on screen (front first), and the built-in windows that can be opened.',
      details: 'A cartridge window is named by its app. To open a cartridge, call openWindow with its cartridgeId, or cartridge.run on it (that opens it too).',
      effect: 'read',
    },
    {
      id: 'desktops',
      summary: 'The desktops, which one is on screen, and how many windows each has.',
      effect: 'read',
    },
    {
      id: 'openWindow',
      summary: 'Open a window on the desktop on screen and bring the view to it.',
      details: 'id is a built-in window id (notes, todo, agenda, chat…) or an installed cartridge id. An open window is brought to the front, never opened twice.',
      effect: 'write',
      params: { id: WINDOW_ID },
      required: ['id'],
    },
    {
      id: 'closeWindow',
      summary: 'Close a window of the desktop on screen.',
      effect: 'write',
      params: { id: WINDOW_ID },
      required: ['id'],
    },
    {
      id: 'showNote',
      summary: 'Show one note file in its own reading window on the board (read-only), without opening the Notes app.',
      details: 'path is the full path of a .md, .mdx, .txt, .rst or .adoc file. One window per file: a note already shown is brought to the front.',
      effect: 'write',
      params: {
        path: { type: 'string', description: 'The full path of the note file.', maxLength: 1000 },
        title: { type: 'string', description: 'The window title (default: the file name).', maxLength: 120 },
      },
      required: ['path'],
    },
    {
      id: 'sortByProperties',
      summary: 'Open « sort for me » of the topic studio on one vault, where the person sorts its notes by their properties (Status, Type…) or tags.',
      details: 'vault is the vault as the person names it, or its id. Opens Settings › Spine Studio on that vault: the person ticks the values and confirms there. Nothing is filed by this call. Refusals: NO_VAULT (with the names), AMBIGUOUS.',
      effect: 'write',
      params: {
        vault: { type: 'string', description: 'The vault, by its name (« Livres ») or id.', maxLength: 300 },
      },
      required: ['vault'],
    },
    {
      id: 'showMedia',
      summary: 'Show a picture, a video or a PDF in its own window on the board, read-only.',
      details: 'path is the full path of a .png, .jpg, .webp, .gif, .mp4, .webm, .mov or .pdf file, in a send folder (~/.mnemosyne generations, voiceovers, outbox: renders and files an agent deposited) or in a place Mnemosyne reads. A picture or a video opens in a viewer window, a PDF in the PDF reader. A remote agent passes the download link the door gave it instead of a path.',
      effect: 'write',
      params: {
        path: { type: 'string', description: 'The full path of the file (or, through the remote door, its download link).', maxLength: 1000 },
        title: { type: 'string', description: 'The window title (default: the file name).', maxLength: 120 },
      },
      required: ['path'],
    },
    {
      id: 'media',
      summary: 'Browse the person\'s pictures, videos, sounds and PDF files in the places Mnemosyne reads (its watched folders and the explorer\'s places), newest first.',
      details: 'Without folder: the places, as folders. With folder (a folder path from an answer): its files and its subfolders, and parent to go up. Each file has the exact path showMedia takes; a sound has show: false (showMedia does not play sounds). kind keeps one kind, query the names holding every word. At most 50 files per answer; more: true when the folder holds others. The send folders (generations, voiceovers, outbox) are not listed here.',
      effect: 'read',
      params: {
        folder: { type: 'string', description: 'A folder path from a previous answer; empty = the places.', maxLength: 1000 },
        kind: { type: 'string', description: 'Keep one kind of file.', enum: ['image', 'video', 'audio', 'pdf'] },
        query: { type: 'string', description: 'Words the file name must hold.', maxLength: 120 },
        limit: { type: 'number', description: 'How many files, 1-50 (default 30).', minimum: 1, maximum: 50 },
      },
    },
    {
      id: 'focusWindow',
      summary: 'Bring the view to an open window.',
      effect: 'write',
      params: { id: WINDOW_ID },
      required: ['id'],
    },
    {
      id: 'setWindowMode',
      summary: 'Put a window full screen, or back to its size. Full screen opens an app that is not open yet first.',
      details: 'With mode fullscreen and an app that is not open, the app is opened as openWindow opens it, then its window goes full screen once it is on the board (up to 10 s).',
      effect: 'write',
      params: { id: WINDOW_ID, mode: { type: 'string', description: 'fullscreen or normal.', enum: ['fullscreen', 'normal'] } },
      required: ['id', 'mode'],
    },
    {
      id: 'arrange',
      summary: 'Arrange every open window of the desktop on screen in a grid, and frame them.',
      effect: 'write',
    },
    {
      id: 'fitAll',
      summary: 'Move the view so every open window is in sight.',
      effect: 'write',
    },
    {
      id: 'pan',
      summary: 'Move the view a step up, down, left or right, as dragging the plane does.',
      details: 'direction is where the view goes: right shows what is right of the screen. One step is a quarter of the screen; steps (1 to 4) repeats it.',
      effect: 'write',
      params: {
        direction: { type: 'string', description: 'up, down, left or right.', enum: ['up', 'down', 'left', 'right'] },
        steps: { type: 'number', description: 'How many quarter-screen steps, 1 to 4. Default 1.', minimum: 1, maximum: 4 },
      },
      required: ['direction'],
    },
    {
      id: 'zoom',
      summary: 'Zoom the view in or out around the centre of the screen, as the + and - buttons do. Out far enough, the windows show their far faces.',
      effect: 'write',
      params: {
        direction: { type: 'string', description: 'in or out.', enum: ['in', 'out'] },
        steps: { type: 'number', description: 'How many button steps, 1 to 4. Default 1.', minimum: 1, maximum: 4 },
      },
      required: ['direction'],
    },
    {
      id: 'panBy',
      summary: 'Move the view by a share of the screen, as a finger dragging the plane does: for a remote that follows a finger.',
      details: 'x and y move the plane with the finger: x 0.1 slides the windows right by a tenth of the screen, y -0.25 slides them up a quarter. Call it as often as the finger moves; the view is kept once the moves stop.',
      effect: 'write',
      params: {
        x: { type: 'number', description: 'Share of the screen width, -1 to 1. Positive moves the plane right. Default 0.', minimum: -1, maximum: 1 },
        y: { type: 'number', description: 'Share of the screen height, -1 to 1. Positive moves the plane down. Default 0.', minimum: -1, maximum: 1 },
      },
    },
    {
      id: 'zoomBy',
      summary: 'Zoom the view by a factor around the centre of the screen, as two fingers pinching do: for a remote that follows a pinch.',
      details: 'factor 1.1 zooms in by ten percent, 0.9 zooms out. From 0.5 to 2 per call.',
      effect: 'write',
      params: { factor: { type: 'number', description: 'From 0.5 (out) to 2 (in).', minimum: 0.5, maximum: 2 } },
      required: ['factor'],
    },
    {
      id: 'distance',
      summary: 'Set how far the view stands from the board, around the centre of the screen: 0 is the normal view (1:1), 100 the farthest. The windows show their far faces from about 15.',
      details: 'The scale is even to the eye: each step multiplies the zoom by the same amount.',
      effect: 'write',
      params: { distance: { type: 'number', description: 'From 0 (1:1) to 100 (the farthest).', minimum: 0, maximum: 100 } },
      required: ['distance'],
    },
    {
      id: 'stepDesktop',
      summary: 'Show the next or the previous desktop, as the pager arrows do.',
      effect: 'write',
      params: { direction: { type: 'string', description: 'next or previous.', enum: ['next', 'previous'] } },
      required: ['direction'],
    },
    {
      id: 'switchDesktop',
      summary: 'Show another desktop.',
      effect: 'write',
      params: { desktop: DESKTOP },
      required: ['desktop'],
    },
    {
      id: 'createDesktop',
      summary: 'Create an empty desktop and show it.',
      details: 'Then open its windows with openWindow and arrange them. Refused when the desktops are all used (DESKTOP_LIMIT) or the name is already a desktop’s.',
      effect: 'write',
      params: { name: { type: 'string', description: 'Its name, as the person will read it.', maxLength: 40 } },
      required: ['name'],
    },
    {
      id: 'renameDesktop',
      summary: 'Rename a desktop.',
      effect: 'write',
      params: { desktop: DESKTOP, name: { type: 'string', description: 'The new name.', maxLength: 40 } },
      required: ['desktop', 'name'],
    },
    {
      id: 'decor',
      summary: 'The decor of the desktop on screen: shortcuts, photos, stickers and world clocks, with their ids.',
      effect: 'read',
    },
    {
      id: 'addLink',
      summary: 'Pin a shortcut to a web page on the desktop on screen.',
      effect: 'write',
      params: {
        url: { type: 'string', description: 'The web address.', maxLength: 2000 },
        label: { type: 'string', description: 'Its name on the chip; empty shows the site.', maxLength: 60 },
        browser: { type: 'string', description: 'os = the person’s browser (default), capture = the capture browser that saves pages to memory.', enum: ['os', 'capture'] },
      },
      required: ['url'],
    },
    {
      id: 'addImage',
      summary: 'Put a picture from this computer on the desktop on screen, as a framed photo or a sticker.',
      effect: 'write',
      params: {
        path: { type: 'string', description: 'The absolute path of a .png, .jpg, .webp, .gif or .avif file.', maxLength: 1000 },
        kind: { type: 'string', description: 'photo (framed) or sticker (default).', enum: ['photo', 'sticker'] },
      },
      required: ['path'],
    },
    {
      id: 'addClock',
      summary: 'Put a world clock on the desktop on screen.',
      effect: 'write',
      params: {
        timezone: { type: 'string', description: 'An IANA time zone, e.g. Europe/Paris, America/New_York.', maxLength: 60 },
        label: { type: 'string', description: 'Its name; default the city of the zone.', maxLength: 40 },
      },
      required: ['timezone'],
    },
    {
      id: 'removeDecor',
      summary: 'Remove a shortcut, photo, sticker or clock from the desktop on screen. A frozen one is refused.',
      details: 'The picture file itself is never touched.',
      effect: 'write',
      params: { id: { type: 'string', description: 'The item id, from decor.', maxLength: 80 } },
      required: ['id'],
    },
  ],
} as const;

/** The ids the board serves, in declaration order. */
export const BOARD_ACTION_IDS: readonly string[] = BOARD_MANIFEST.agentActions.map((a) => a.id);
