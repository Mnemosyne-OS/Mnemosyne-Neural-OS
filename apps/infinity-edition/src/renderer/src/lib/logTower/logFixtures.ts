// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * logFixtures — journal lines copied from this machine's own log files
 * (`main-2026-10-25.log` .. `main-2026-11-18.log`), for the tower's tests.
 *
 * Verbatim on purpose, cut mark and `%s` placeholders included: the rules under
 * test were written against these exact shapes, and a tidied-up fixture would
 * test a journal that does not exist. The one that is NOT a copy says so
 * (CUT_BEFORE_ANY_WINDOW).
 *
 * ⚠️ The two duplicate-key warnings predate lot 3: they carry `%s` and the key
 * after the text, as the journal wrote them until errorCapture filled the
 * format string. What the journal writes NOW is these same args through
 * `formatConsoleArgs`, and the tests of the problem key build that form.
 *
 * @module lib/logTower/logFixtures
 */

/** 456 of the week's 650 duplicate-key warnings: the Review window, `FilmPage`. */
export const REVIEW_DUPLICATE_KEY = [
  '[renderer] Warning: Encountered two children with the same key, `%s`. Keys should be unique so that components maintain their identity across updates. Non-unique keys may cause children to be duplicated and/or omitted — the behavior is unsupported and could change in a future version.%s rv_0mwfnnlrvoz5tx68 ',
  '    at div',
  '    at div',
  '    at FilmPage (http://localhost:5175/src/components/widgets/review/FilmPage.tsx:138:11)',
  '    at div',
  '    at div',
  '    at div',
  '    at MotionComponent (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/framer-motion.js?v=c0fd582d:945:40)',
  '    at div',
  '    at MotionComponent (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/framer-motion.js?v=c0fd582d:945:40)',
  '    at FramedWidgetShell (http://localhost:5175/src/components/widgets/WidgetShell.tsx:79:3)',
  '    at WidgetShell (http://localhost:5175/src/components/widgets/WidgetShell.tsx:56:13)',
  '    at ReviewWidget (http://localhost:5175/src/components/widgets/ReviewWidget.tsx:91:23)',
  '    at LazyRetry(ReviewWidget)',
  '    at ErrorBoundary (http://localhost:5175/src/components/ui/ErrorBoundary.tsx:10:8)',
  '    at Suspense',
  '    at PresenceChild (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/framer-motion.js?v=c0fd582d:121:24)',
  '    at AnimatePresence (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/framer-motion.js?v=c0fd582d:210:26)',
  '    at CanvasWidgets (http://localhost:5175/src/components/canvas/CanvasWidgets.tsx:259:3)',
  '    at div',
  '    at MotionComponent (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/framer-motion.js?v=c0fd582d:945:40)',
  '    at div',
  '    at div',
  '    at SpatialCanvas (http://localhost:5175/src/components/canvas/SpatialCanvas.t',
  '…[cut here, the entry was longer]',
].join('\n');

/**
 * The other 194: the Explorer's sidebar. Same warning, another window, and a
 * key that is a FOLDER PATH with a space in it (main-2026-11-18.log, 00:32:36).
 */
export const EXPLORER_DUPLICATE_KEY = [
  '[renderer] Warning: Encountered two children with the same key, `%s`. Keys should be unique so that components maintain their identity across updates. Non-unique keys may cause children to be duplicated and/or omitted — the behavior is unsupported and could change in a future version.%s C:\\Users\\ada\\Documents\\Projects\\_MNEMOSYNE OS\\docs\\architecture ',
  '    at section',
  '    at nav',
  '    at ExplorerSidebar (http://localhost:5175/src/components/widgets/explorer/ExplorerSidebar.tsx:40:43)',
  '    at div',
  '    at div',
  '    at div',
  '    at div',
  '    at div',
  '    at div',
  '    at div',
  '    at MotionComponent (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/framer-motion.js?v=80e12420:945:40)',
  '    at div',
  '    at MotionComponent (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/framer-motion.js?v=80e12420:945:40)',
  '    at FramedWidgetShell (http://localhost:5175/src/components/widgets/WidgetShell.tsx:79:3)',
  '    at WidgetShell (http://localhost:5175/src/components/widgets/WidgetShell.tsx:56:13)',
  '    at ExplorerWidget (http://localhost:5175/src/components/widgets/ExplorerWidget.tsx:114:23)',
  '    at LazyRetry(ExplorerWidget)',
  '    at ErrorBoundary (http://localhost:5175/src/components/ui/ErrorBoundary.tsx:10:8)',
  '    at Suspense',
  '    at PresenceChild (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/framer-motion.js?v=80e12420:121:24)',
  '    at AnimatePresence (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/framer-motion.js?v=80e12420:210:26)',
  '    at CanvasWidgets (http://localhost:5175/src/components/canvas/CanvasWidgets.tsx:259:3)',
  '    at div',
  '    at MotionComponent (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/framer-motion.js?v=80e12',
  '…[cut here, the entry was longer]',
].join('\n');

/** The Explorer's other real key that week: another folder, the same warning. */
export const EXPLORER_OTHER_KEY = 'C:\\Users\\ada\\Documents\\INFINITY\\notes\\architecture';

/**
 * A crash on a Settings page, caught by a boundary labelled with the PAGE id
 * (`profile`), and cut before any window frame (main-2026-10-26.log, 22:13:26).
 * A call stack first, then the component stack, cut inside `SettingsCard (`.
 */
export const SETTINGS_PAGE_CRASH_CUT = [
  '[renderer] [ErrorBoundary] profile crashed: TypeError: PORTRAIT_MODULES[face] is not a function',
  '    at builtInMap (http://localhost:5175/src/components/settings/pages/AiFaceCard.tsx?t=1793052804576:43:52)',
  '    at Object.load [as current] (http://localhost:5175/src/components/settings/pages/AiFaceCard.tsx?t=1793052804576:307:71)',
  '    at http://localhost:5175/src/components/settings/pages/AiFaceCard.tsx?t=1793052804576:60:13',
  '    at commitHookEffectListMount (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/chunk-GR4IE3VO.js?v=49383994:16915:34)',
  '    at commitPassiveMountOnFiber (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/chunk-GR4IE3VO.js?v=49383994:18156:19)',
  '    at commitPassiveMountEffects_complete (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/chunk-GR4IE3VO.js?v=49383994:18129:17)',
  '    at commitPassiveMountEffects_begin (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/chunk-GR4IE3VO.js?v=49383994:18119:15)',
  '    at commitPassiveMountEffects (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/chunk-GR4IE3VO.js?v=49383994:18109:11)',
  '    at flushPassiveEffectsImpl (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/chunk-GR4IE3VO.js?v=49383994:19490:11)',
  '    at flushPassiveEffects (http://localhost:5175/@fs/C:/Users/ada/Documents/Projects/_MNEMOSYNE%20OS/apps/infinity-edition/node_modules/.vite/deps/chunk-GR4IE3VO.js?v=49383994:19447:22) ',
  '    at FaceThumb (http://localhost:5175/src/components/settings/pages/AiFaceCard.tsx?t=1793052804576:52:22)',
  '    at button',
  '    at div',
  '    at section',
  '    at SettingsCard (http://localhost:',
  '…[cut here, the entry was longer]',
].join('\n');

/**
 * A whole call stack from the renderer, one frame, nothing cut
 * (main-2026-10-25.log). A call stack never has a window frame to reach.
 */
export const RENDERER_CALL_STACK = [
  '[renderer] ReferenceError: getTtsLevel is not defined',
  '    at frame (http://localhost:5175/src/components/canvas/brain/BrainBackdrop.tsx?t=1792945218533:310:23)',
].join('\n');

/**
 * A main-side stack that runs through Node's own modules: two frames of ours
 * among seven of Node and Electron (main-2026-10-01.log, 16:24:07).
 */
export const NODE_CORE_STACK = [
  '[PLUGIN-MANAGER] Error stopping dev server process 38332: Error: Command failed: taskkill /pid 38332 /T /F',
  '    at genericNodeError (node:internal/errors:984:15)',
  '    at wrappedFn (node:internal/errors:538:14)',
  '    at checkExecSyncError (node:child_process:906:11)',
  '    at Object.execSync (node:child_process:978:15)',
  '    at Object.execSync (node:electron/js2c/node_init:2:16318)',
  '    at PluginManager.stopDevServer (C:\\Users\\ada\\Documents\\Projects\\_MNEMOSYNE OS\\apps\\infinity-edition\\dist-electron\\main\\index-CXsLKHh9.js:55003:30)',
  '    at C:\\Users\\ada\\Documents\\Projects\\_MNEMOSYNE OS\\apps\\infinity-edition\\dist-electron\\main\\index-CXsLKHh9.js:55608:22',
  '    at WebContents.<anonymous> (node:electron/js2c/browser_init:2:83740)',
  '    at WebContents.emit (node:events:519:28)',
].join('\n');

/**
 * A stack cut BEFORE any window frame: only shared and library code is left.
 * SHAPED, not copied: the library path is shortened to `C:/x`.
 */
export const CUT_BEFORE_ANY_WINDOW = [
  '[renderer] Warning: Each child in a list should have a unique "key" prop.',
  '    at div',
  '    at MotionComponent (http://localhost:5175/@fs/C:/x/node_modules/.vite/deps/framer-motion.js?v=c0fd582d:945:40)',
  '…[cut here, the entry was longer]',
].join('\n');

export const VOICE_RENDER_FAILED =
  '[voice] render 5433899f-4129-4636-a911-8ebaeec9c41d FAILED at segment 1/1: Voice not downloaded: fr';
export const VOICE_RENDER_FAILED_AGAIN =
  '[voice] render 12ce9bae-7fb4-4b2b-aade-2200f7e961c4 FAILED at segment 1/1: Voice not downloaded: fr';

export const DEV_SERVER_EXITED = '[PLUGIN-MANAGER] Dev server for @local/benchq exited with code 1';
export const CARTRIDGE_VITE_READY = '[CARTRIDGE-@mnemosyne-plugins/lab-3d] VITE v5.4.1  ready in 1016 ms';
/** A CENSUS of cartridges: four ids on one line, nobody's line. */
export const VOICE_COMMANDS_CENSUS =
  '[renderer] [voice-commands] fr @mnemosyne-plugins/founders-console:0, @mnemosyne-plugins/mnemo-budget:7 hidden, @local/benchq:0, @mnemosyne-plugins/mnemo-crm:7 hidden';
export const BRIDGE_ERROR = '[renderer] [PLUGIN-BRIDGE] Error processing splat.resume: Error: ALREADY_RUNNING';
export const SDK_HANDLER_TIMEOUT = '[SDK-WS] Handler error [sdk.review.wait]: TIMEOUT';

export const BRAIN_PAUSED = '[renderer] [brain] paused while a window moves';
export const EMBED_GPU_IDLE = '[EMBED-GPU] idle 10 min — stopping the card encoder (frees its VRAM)';
export const VAULT_MOUNT_FAILED =
  '[LAZY-VAULT] First-access mount failed for app-god-s-eye-view: SubVaultError: Failed to mount workspace "app-god-s-eye-view": DevVaultCore.boot failed: disk I/O error';
export const EXPLORER_THUMB = '[EXPLORER-THUMB] thumbnail failed for a.mp3';
export const UNMAPPED_TAG = '[LAW] 2 regulations indexed';

/** The freeze watchdog: one warning, then its stack as one warning PER FRAME. */
export const FREEZE = [
  '[FREEZE-WATCHDOG] main loop silent for 5217 ms (stack 1 of this freeze), main thread was in:',
  '[FREEZE-WATCHDOG]     at getStatsFromBinding (?:551:3)',
  '[FREEZE-WATCHDOG]     at statSync (?:1803:10)',
  '[FREEZE-WATCHDOG]     at (anonymous) (?:2:5584)',
  '[FREEZE-WATCHDOG]     at walkDirSync (?:138:44)',
  '[FREEZE-WATCHDOG]     at walkDirSync (?:146:33)',
  '[FREEZE-WATCHDOG]     at walkDirSync (?:146:33)',
  '[FREEZE-WATCHDOG]     at runDocImageBackfill (?:760:41)',
  '[FREEZE-WATCHDOG]     at (anonymous) (?:88221:19)',
] as const;
