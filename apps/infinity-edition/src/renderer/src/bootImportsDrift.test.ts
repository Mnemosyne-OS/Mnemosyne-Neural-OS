// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * bootImportsDrift.test.ts — what the shell loads before it draws anything.
 *
 * 🪤 **Everything `App.tsx` reaches through STATIC imports is in the first
 * paint of every window.** The renderer was code-split in June 2026 (boot JS
 * 1.1 MB); by September it was 3.1 MB and nobody had seen it happen, because
 * no `React.lazy` was broken: a static import in a host that only mounts in a
 * standalone window pulled the whole notes app — KaTeX, DOMPurify, the WYSIWYG
 * editor — into the main shell's boot, where it never mounts. The full build
 * measures that (see the memory note on the code split); this test catches
 * the edge that causes it, in milliseconds, on every run.
 *
 * It walks the eager import graph from the app root (static `import`/`export
 * … from`, type-only imports skipped, dynamic `import()` NOT followed — that
 * is the point of a lazy boundary) and refuses two things: a named heavy
 * module or package in the graph, and a graph that grew past its ceiling.
 * A regex walk, not a bundler: it follows relative specifiers only and records
 * bare ones as packages. That is enough for the failure it exists for.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const ROOT = __dirname;

/**
 * Source modules that must never be reachable without a lazy boundary. Each
 * one is either a whole widget, a surface that mounts only on a gesture, or
 * the door to a heavy package.
 */
const DENIED_MODULES = [
  'components/widgets/NotesAppContent.tsx',
  'components/widgets/ChatWidget.tsx',
  'components/widgets/NotesWidget.tsx',
  'components/widgets/VaultWidget.tsx',
  'components/widgets/NeuralMapWidget.tsx',
  'components/widgets/SettingsWidget.tsx',
  'components/widgets/ImageStudioWidget.tsx',
  'components/widgets/chat/useTextToSpeech.ts',
  'components/widgets/chat/useChatAttachments.ts',
  // Renders nothing while both assistance rules are off (doc 221): lazy in TodoWidget.
  'components/widgets/todo/TodoAssistCard.tsx',
  'components/widgets/todo/TodoAlarmEditor.tsx',
  'components/widgets/todo/TodoListsPanel.tsx',
  'components/widgets/todo/TodoHistoryPanel.tsx',
  'components/widgets/todo/TodoQuickAdd.tsx',
  'components/widgets/agenda/AlertDragGhost.tsx',
  'components/shell/voice/VoiceAssistant.tsx',
  'components/onboarding/Onboarding.tsx',
  'components/canvas/PluginStandaloneHost.tsx',
];
/** Directory prefixes with the same rule. */
const DENIED_PREFIXES = [
  'components/neural/',
  'components/settings/pages/',
  'components/widgets/notes/',
];
/** Packages whose weight has no business in a first paint. */
const DENIED_PACKAGES = new Set([
  'katex', 'dompurify', 'three', '@react-three/fiber', '@react-three/drei',
  'pdfjs-dist', 'react-markdown', 'mermaid', 'highlight.js', 'wavesurfer.js',
]);

/**
 * How many source files the eager graph may hold. Measured at 143 on
 * 2026-09-02, right after the notes app, the voice assistant and the To-do's
 * gesture panels left it; raised to 185 the same evening when the gesture
 * CHANNEL (doc 106) landed at 169 — GestureEngineHost/GestureHud/
 * GestureCursor are app-wide singletons by the SAME rule as FeedbackNudge/
 * GiftHost/WhatsNewHost (lib/shellWindow.ts), and everything they pull in
 * (gestureIntent, twoHandZoom, twoHandSwipe, holdToConfirm, dockHitTest,
 * gestureSmoothing, …) is many small pure, dependency-free modules — the
 * "reaches no heavy package" test below is what actually guards against the
 * failure this ceiling exists for; a pile of small files is not it. The
 * margin past 169 is for ordinary shell growth; a jump past THAT is a widget
 * or a surface that lost its lazy boundary, and the offender is whatever the
 * failing run's diff added to the list this test prints.
 *
 * 186 on 2026-09-06: `frameOwner.ts` (doc 106 §24 — which gesture owns a
 * camera frame, pulled out of gestureEngine so it could be exercised without
 * a camera). One file, pure, no imports of its own, and the eager count is
 * exactly the ceiling again — the raise buys back the file, not fresh margin.
 * `handSkeleton.ts` and `GestureImmersiveTutorial.tsx` (now GestureStudio.tsx) from the same pass are
 * NOT here: they hang off Settings, behind the `components/settings/pages/`
 * lazy boundary this test already denies.
 *
 * 188 on 2026-09-06: `SecurityAdvisoryCard.tsx` + `lib/hubDeepLink.ts` (doc 39
 * §8 — the one cartridge signal allowed to speak outside MnemoHub). An
 * app-wide singleton by the same `lib/shellWindow.ts` rule as FeedbackNudge and
 * WhatsNewHost, and it must be eager for the reason it exists: a lazy boundary
 * here would mean the security advisory only loads once something already
 * decided to show it, and the deciding is the part that has to happen. Two
 * small files, no new package (lucide-react and useI18n are already in the
 * graph) and `hubDeepLink` imports nothing at all — the raise buys back the
 * two files, not fresh margin.
 */
/*
 * 190 on 2026-09-07: the change/removal doors for the To-do and the Agenda.
 * FOUR files, and the graph was measured at 186 before them, so this uses the
 * two of margin the last raise left and adds two.
 *
 * Two of the four are pure SPLITS, not new weight: `todoPlanCore` and
 * `agendaPlanCore` hold the arithmetic that already lived in `todoPlan` and
 * `agendaPlan`, moved out so the MAIN process can import it without dragging
 * React and `window` into the main bundle. Same bytes, two more files.
 *
 * The other two are `todoOpBridge` and `agendaOpBridge`, which must be eager
 * for the reason they exist: they answer the host, and a door that only
 * answered once something had already decided to open it is not a door. Their
 * WEIGHT is not eager — the ops and snapshot modules behind them are pulled
 * with `import()` when a request actually arrives, which is why this is +4 and
 * not +8.
 */
/*
 * 191 on 2026-09-07: `todoVaultSync`, the switch and the hook for the To-do's
 * own vault (Tony's "on pose un coffre au widget").
 *
 * ONE file, and it has to be eager: the widget reads the switch to draw it, and
 * the canvas mounts the hook so the document follows changes made from the
 * pinned cards and the agent doors too, not only while the To-do window is
 * open. Its WEIGHT is not eager - `todoVaultMirror`, the document renderer, is
 * pulled with `import()` and only when the switch is on, which is why this is
 * +1 and not +2.
 */
/*
 * 193 on 2026-09-08: `shell/nav/dockActiveState.ts` (the To-do tab strip
 * reads which dock entry is active) and `ui/contextMenuPlacement.ts` (a
 * right-click menu near the bottom edge stays whole). Two pure modules with
 * NO imports of their own, 72 and 53 lines, reached from `NavBar` and
 * `ContextMenuShell` — both shell singletons that are eager by construction.
 * Nothing behind them: +2 files, no package, no widget. The raise buys back
 * the two files, not fresh margin.
 */
/*
 * 195 on 2026-09-11: `canvas/ornaments/analogClockAngles.ts` (the dial's hand
 * angles) and `shell/shellCardStackTop.ts` (where the card stack starts under
 * the chrome). Two pure modules with NO imports of their own, 33 and 32 lines,
 * carved OUT of `AnalogClock.tsx` and `ShellCardStack.tsx` during the sweep
 * because each was exporting a plain value beside its component — the pair
 * React Fast Refresh refuses, which made every save above them reload the whole
 * tree.
 *
 * So the split is the fix, and the two files are its price: the code was
 * already in the boot graph, it just lived inside two components that are eager
 * by construction. Nothing new is REACHED — no package, no widget, no weight,
 * only two more module records. Same shape as the +2 on 2026-09-08, and the
 * raise buys back these two files, not fresh margin.
 *
 * 🪤 Worth knowing for the next sweep: extracting a pure module to fix a Fast
 * Refresh boundary ADDS a node to this graph. Three more extractions landed the
 * same day (`neuralTopologyInsight.ts`, `neuralDrawerState.ts`,
 * `dockActiveState.ts` gaining a constant) and cost NOTHING here, because they
 * sit behind a lazy boundary. Check which side of the boundary you are on
 * before assuming a split is free.
 */
/*
 * 196 on 2026-09-11: `canvas/desktops/desktopProject.ts`, which decides which
 * desktop answers for a session's project (« un dashboard un projet »).
 *
 * ONE pure module, 116 lines, NO imports of its own, reached from `useDesktops`
 * — a hook the shell mounts by construction, so there was never a lazy boundary
 * to put it behind. Nothing new is reached through it: no package, no widget,
 * no weight, one more module record. The raise buys back that one file, not
 * fresh margin.
 *
 * 🪤 It is the layer's siblings that cost NOTHING here: `cockpitStack.ts` is
 * reached only from `CockpitHudLayer`, which is lazy, so it never appears in
 * this list. Same feature, same day, two modules, and only one of them lands in
 * the boot — which side of the boundary a module sits on is worth checking
 * before assuming a split is free.
 */
/*
 * 197 on 2026-09-11: `lib/plannerDeepLink.ts`, the two event names that let the
 * agent-arrival card open the backlog or the calendar it is telling you about.
 *
 * ONE module, four exports, NO imports of its own — the same shape as
 * `hubDeepLink` and `settingsDeepLink`, which are already in this list for the
 * same reason: both ends are eager (the canvas listens, the shell's card
 * sends), so there is no lazy boundary to hide behind. It is a module rather
 * than a string typed twice precisely because a mistyped event name is a button
 * that silently does nothing, which is the failure the card exists to end. The
 * raise buys back that one file, not fresh margin.
 *
 * 198 on 2026-09-12: `components/canvas/widgetCrashSurface.ts`, which names the
 * surface a crashed window files its bug report under.
 *
 * ONE module, one function, NO imports of its own, and no lazy boundary to hide
 * behind: it is called from the widget render loop, which is eager by
 * definition. It is a module rather than four lines inside CanvasWidgets
 * because the rule it holds is the kind a later reader "simplifies" into a bug
 * — cutting an id at the first hyphen looks identical and merges dev-logs with
 * dev-diagnostics — and a test that pins it should not have to mount React.
 * The raise buys back that one file, not fresh margin.
 */
/*
 * 202 on 2026-09-15: the shortcut chips on the plane (doc 119) —
 * `ornaments/LinkOrnament.tsx`, `ornaments/linkOpen.ts`,
 * `ornaments/linkOrnamentModel.ts` and `planeMenuTarget.ts`.
 *
 * FOUR files, and the two gesture-only surfaces of that feature are NOT among
 * them: `CanvasPlaneMenu` (the plane's right-click menu) and `LinkDialog` (the
 * add/edit form) are behind `lazyWithRetry`, by the same rule that already
 * denies TodoQuickAdd and the To-do's other gesture panels below.
 *
 * Why each of the four has to be eager:
 *  - `linkOrnamentModel` is reached from `useOrnaments`, which re-normalizes
 *    every stored address on every READ (a hand-edited store must not be able
 *    to park a `javascript:` URL on the plane). The store is the decor, so it
 *    is eager by definition.
 *  - `LinkOrnament` and `linkOpen` paint shortcuts that are ALREADY on the
 *    board. Behind a lazy boundary, a chunk that failed to fetch would leave
 *    the board silently missing them, which is the "absent feature" failure
 *    this codebase refuses — and the other ornaments are all eager with it.
 *  - `planeMenuTarget` holds the one line that decides whether every widget in
 *    the app keeps its own right-click. It is a module rather than three lines
 *    inside SpatialCanvas for the same reason `widgetCrashSurface` is: a test
 *    should not have to mount the canvas to pin it.
 *
 * No new package (lucide-react, react-dom and useI18n are already in the graph)
 * and `linkOrnamentModel` / `planeMenuTarget` import nothing at all. The raise
 * buys back those four files, not fresh margin.
 */
/*
 * 204 on 2026-09-15: `lib/formatElapsed.ts` and
 * `canvas/ornaments/linkIcon.ts`, for the link chips' "details" view and their
 * picture badge (doc 119 §9).
 *
 * TWO files, and the two surfaces of that pass that mount on a gesture are NOT
 * among them: `LinkIconField` (the drop zone) rides inside `LinkDialog`, which is
 * already behind a lazy boundary.
 *
 *  - `formatElapsed` was MOVED here out of `cockpit/cockpitModel.ts` rather than
 *    copied: two implementations of "how long ago" drift, and then two surfaces
 *    of the same app round the same instant differently — a bug CockpitCardView
 *    already carries a note about. It is 24 lines and imports nothing. The
 *    cockpit's own copy was lazy, so this is the one file the move adds.
 *  - `linkIcon` is the hook that turns a stored path into pixels. It has to be
 *    eager for the reason ImageOrnament is: it draws a badge that is ALREADY on
 *    the board, and behind a lazy boundary a chunk that failed to fetch would
 *    leave the shortcuts silently wearing the wrong face.
 *
 * No new package; both import nothing but React (linkIcon) or nothing at all.
 * The raise buys back those two files, not fresh margin.
 */
/*
 * 205 on 2026-09-15: `canvas/dropItems.ts` — the reading of a drop (files, else
 * dragged http(s) URLs), lifted out of `CanvasCapture.tsx` so the link chips'
 * icon field shares it instead of growing a second, narrower copy (doc 119 §11).
 *
 * ONE file, and no new WEIGHT at all: those same lines were already eager
 * inside CanvasCapture, which App reaches statically. The count moved, the bytes
 * did not. It imports nothing.
 */
/*
 * 206 on 2026-09-15: `shell/nav/navToolsFold.ts` — which property the rail's
 * system-tools group folds along, and how wide it may open.
 *
 * ONE file. The rail is eager by definition, and the fold's arithmetic is a
 * module rather than twelve lines inside NavBar for the reason `planeMenuTarget`
 * is one: NavBar is 700 lines that nothing mounts, so the alternative is code
 * that can only be checked by reading it — and what was wrong (a `max-height`
 * on a horizontal rail, hiding the buttons while keeping their width) is exactly
 * a one-line reading mistake.
 *
 * No new package: it imports a React TYPE, which is erased at compile time, and
 * nothing else. The raise buys back the file, not fresh margin.
 */
/*
 * 207 on 2026-09-16: `lib/vaultAttention.ts` — the attention broadcast.
 *
 * ONE file, and it imports NOTHING (it exports a constant, a type and two
 * functions over `window`). It has to be eager because the attention now has an
 * editor OUTSIDE this window — the capture browser's Ask panel runs from main —
 * and `startAttentionBridge` is what turns that push into the event the pad,
 * the chat pill and the neural map already listen to. Arming it inside those
 * surfaces instead would mean three copies of one subscription, each armed only
 * while its surface happens to be mounted.
 *
 * The raise buys back the file, not fresh margin.
 */
// 2026-09-17: 207 -> 208. TitleBar now reads `widgets/chat/micDevice`, the one
// registry every microphone goes through, so the title bar can say who is
// listening. One small dependency-free module, and the indicator has to be
// in the shell to be true of the whole app.
// 2026-09-23: 208 -> 209. `lib/formatClock.ts` — the close-time chrono, shared
// by the consolidation modal and the closing screen the silent pass runs behind.
// One pure dependency-free file, and it is shared rather than copied because two
// readings of one instant rounding differently is the debt doc 119 §9 named.
// 2026-09-23: 209 -> 210. `canvas/captureDoorEvent.ts` — the capture flow's
// fourth door, the one CODE opens (a Hermes run handing over what it produced,
// doc 123 lot 5). One event name and one type, no imports: the orb dispatches
// it from far away without dragging the capture flow into its own graph, and
// a mirrored string literal on each side is how a door goes dead in silence.
// 2026-09-24: 210 -> 211. `shared/models/voiceLexicon.ts` — the pronunciation
// rule, now shared by the window's read-aloud and the agents' voice door in
// main (an agent's voice-over said "os" under a lexicon that said "Ô Esse").
// One pure file, no imports; a second copy is two voices that disagree.
// 2026-09-27: 211 -> 212. `lib/dataWidgetDeepLink.ts` — the event and id
// prefix of data widgets (doc 130). One pure file, no imports: the canvas
// reads the prefix to pick the renderer and the open hook reads the event,
// and a string literal mirrored on both sides is a window that never opens.
// 2026-10-14: 212 -> 213. `lib/utf8Base64.ts` — the one UTF-8/base64 encoder
// (doc 154 lot 6 verifier pass): the capture review, the reader's speech, the
// orb and the journal each had a copy, and `btoa` alone writes mojibake with no
// error. One pure file, no imports; a second copy is two doors that encode the
// same text differently.
// 2026-10-14: 213 -> 214. `shared/setup/setupPages.ts` — the closed list of
// Settings pages an agent may open (doc 155 lot 1). One pure file, no imports:
// main refuses a page outside it before asking the window, and the canvas
// checks the same list when the request arrives. A second copy is two doors
// that disagree on which page an agent may show.
// 2026-10-15: 214 -> 216. `lib/voiceTurnStatus.ts` (doc 31 §13) — what the
// orb's turn is doing, read by the title bar's pill, which said « listening »
// through a 45 s voice load — and `components/shell/voice/turnStages.ts`, the
// stage labels it shares with the orb's own readout. Both pure; the only
// import is formatClock, already here. A lazy pill would load once something
// already decided to show it, and the deciding is the title bar's job.
// 2026-10-16: 216 -> 217. `components/shell/floatingOrb/orbListenStore.ts`
// (doc 31 §14) — whether the orb's continuous listen is on. The board reads it
// to keep the called orb on screen while it runs, in the SAME render as the
// call that ends: a flag reported by the lazy engine came one render late and
// unmounted her for a frame. One file, React's useSyncExternalStore only; the
// engine itself stays lazy and is mounted only while the listen is asked for.
// 2026-10-16: 217 -> 218. `components/shell/floatingOrb/summonedOrbModel.ts`
// (doc 31 §14.5) — the rule that says whether the called orb is on the board
// (a stopped listen kept her there, « Ranger » puts her away), now a pure
// function the board calls and a test holds. Its only import, floatingOrbModel,
// was already here; the component it belongs to stays lazy.
// 2026-10-21: 218 -> 219. `lib/createWatchedVault.ts` (doc 112 §13) — the
// « + New vault » recipe (create, watch a folder, roll back our own vault on
// refusal) that CanvasCapture held TWICE and the recorder's batches needed a
// third time. One file; its imports (ipcTimeout, vaultEvents) were already
// here, and CanvasCapture is eager because it listens for drops on the board.
// 2026-10-23: 219 -> 220. `components/canvas/farViewIntroStore.ts` (doc 63
// §16) — the far view's introduction queue. The free licence offer now goes
// to a new profile too, and must see that introduction pending AT MOUNT or the
// two come up on top of each other; App queues it synchronously before the
// profile flips (a dynamic import raced the offer's status call). One file,
// no imports; the introduction itself stays lazy.
// 2026-10-23: 220 -> 221. `components/widgets/todo/todoUndo.ts` — the way back
// from a tick (field report: two tasks ticked by mistake, then archived while
// looking for the undo that did not exist). The « mark as done? » question and
// the undo stack share ONE file on purpose: toggleComplete, eager in the To-do,
// reads both on every tick. Its imports were already here; the dialog and the
// undo bar stay lazy.
// 2026-10-31: 221 -> 245, measured against 3a4f5803c (the 221 commit) by the
// same walk, before the 2.0 release. No heavy package came in. What did:
//  - 15 for the backdrop's face (docs 180-181): BackgroundLayer, eager, picks
//    the figure, so useAiFace, useAvatars, useCustomFaces, aiFaceConfig,
//    mbtiLens, usePortraitMap and brain/{portraitFigure, portraitIds,
//    portraitMaps, faceShapes, shapeKit, brainCloud, robotRecipes, robotSpec},
//    plus lib/activeDesktop (the face follows the desktop). The next place
//    to cut a lazy boundary is there, between BackgroundLayer and the face.
//  - 4 for the first-launch cards: GestureLearnCard, gestureLearnOffer,
//    firstBoardClock, settingsDeepLink.
//  - 4 one-shot flags and gates read by App and the canvas: onboardingTour,
//    useLicensed (the 3-desktop cap), walletAfterOnboarding,
//    avatarStudioAfterOnboarding.
//  - 3 small ones: titleBarBottom (the desktop menu's placement), SnoozeWheel
//    (the Agenda's alert rail) and shared/models/retiredVoiceEngines (XTTS
//    retired, read by localTtsEngines).
//  - EmbeddingBanner left the graph.
// 2026-11-02: 245 -> 246. `lib/deskPrefs.ts` (doc 194): the desk settings
// localStorage lost come back from the layout file BEFORE the first render,
// so main.tsx and useLayoutPersistence import it statically. No imports.
// 2026-11-06: 246 -> 247. `components/vault/repoTriage/useRepoTriage.tsx`
// (doc 204): the gate CanvasCapture asks before watching a dropped git repo.
// A hook cannot be lazy; the modal it shows is, and so is everything it pulls.
// 2026-11-10: 247 -> 249. Two files with no lazy boundary to sit behind:
//  - `lib/chatDocumentDoor.ts` (doc 214 D9): the event name and the bounds of a
//    text handed to the chat. The canvas router (useCanvasOpenEvents, mounted
//    by SpatialCanvas) listens for it, so it is eager like plannerDeepLink and
//    captureDoorEvent: a string mirrored on each side is a door that goes dead
//    in silence. No imports.
//  - `components/widgets/agenda/alertDrag.ts`: dragging a ringing card onto a
//    day of the Agenda. Both alert rails call `useAlertDrag` on every render,
//    and a hook cannot be lazy; its one import, agendaShared, was already here.
// `AlertDragGhost.tsx`, from the same pass, is NOT here: it is drawn only while
// a card is dragged, so both rails load it with lazyWithRetry (denied above).
// 2026-11-10: 249 -> 248. CanvasCapture imported the chat's whole
// `useChatAttachments` hook (and `attachmentUtils` behind it) for ONE constant,
// the gallery's drag MIME. That MIME and its type now live in
// `lib/mnemoImagesDrag.ts` (no imports), so two files left and one came in;
// the hook is denied above so it cannot come back the same way.
// 2026-11-10: 248 -> 249. `components/shell/titleBarMode.ts` (words or icons
// in the title bar, 3d46115df): TitleBar calls `useTitleBarMode` on every
// render and the bar is drawn at boot, so the hook cannot be lazy. Its one
// import is React, so it brings no other file.
// 2026-11-11: 249 -> 250. The to-do assistance (doc 221, b1a44eabc,
// f246b23ee) had brought two files and left main at 251. Its card,
// `todo/TodoAssistCard.tsx`, renders nothing while both rules are off: it
// is lazy now, and denied above. Its logic, `todo/todoAssist.ts` (a re-export
// of widget-docs), stays: `todoActions.ts` gates every add with the cap, and
// the to-do widget is on the board at boot.
// 2026-11-14: 250 -> 251. `components/shell/buildCloseGuard.ts` (805799f71): the close
// button asks before it stops a running 3D build. Made lazy, the extra tick of
// the dynamic import broke the close flow of TitleBar.test (22 tests), so it
// stays eager. It imports nothing, so it brings no other file.
// 2026-11-16: 251 -> 254. Three files:
//  - `components/canvas/windowBlankSpot.ts` (6f594d73d, a double-click on a
//    window's blank space frames it) had already put main at 252 without
//    raising this line, so main was red here. Recorded, not judged: it came in
//    with the canvas, which is eager.
//  - the dock lens (doc 59 §8.1), the icons that swell under the pointer:
//    `components/shell/nav/dockLens.ts` (the maths, no imports) and
//    `nav/useDockLens.ts` (the paint loop, React + dockLens). NavBar is drawn
//    at boot and calls the hook on every render, so neither can be lazy.
// 2026-11-16: 254 -> 255. `components/shell/nav/dockLensPrefs.ts`, the dock
// lens setting (off / magnify / elastic, blur, halo) that NavBar reads at boot.
// Its one import is React. Its Settings card (DockLensSection) is behind the
// settings pages' lazy boundary.
// 2026-11-17: 255 -> 257, recorded at the merge of the dock lens, not judged:
// `components/shell/nav/FoldChevron.tsx` and `nav/railFoldDirection.ts` (the
// rail's fold arrows follow its edge, merge ca06c603d) had put main at 257
// without raising this line, so main was red here. Both are drawn by NavBar.
// 2026-11-18: 257 -> 265, recorded at the check-up of main, not judged: six
// merges of 17/11 had put main at 265 without raising this line, so this
// test failed. Six new files, all under 120 lines and all loaded at boot:
//  - `components/shell/PaletteChip.tsx` (the command palette chip; TitleBar
//    imports it statically and shows it on the board window) ;
//  - `components/shell/nav/dockAlign.ts` (the spacers that put the dock's
//    icons at the centre or the end, read by NavBar) ;
//  - `nav/railMenuSurface.ts`, `nav/railPopupAnchor.ts` and
//    `nav/folderPopupPlacement.ts` (the rail menus' surface and where they
//    open, read by the menus NavBar imports) ;
//  - `lib/useShortcutRecorder.ts` (bind a shortcut from the palette; reached
//    through CommandPalette, which SpatialCanvas already imported statically).
// Two files that existed are now reached statically:
// `components/canvas/brain/brainColors.ts`, from which BackgroundLayer reads
// BOARD_IMAGE_ATTR, and `packages/avatar/src/brainBackdropModel.ts` behind it.
// CommandPalette behind a lazy boundary has not been tried.
// 2026-11-19: 265 -> 268, judged this time. Three files of the merges of 18/11,
// 196 lines together, none with an import of its own:
//  - `components/shell/nav/justAdded.ts` (6 lines, one constant NavBar reads
//    to show the app just added to the dock) ;
//  - `components/widgets/chatimport/exportHandoff.ts` (85 lines): its event
//    name is listened for by useCanvasOpenEvents from the first render, and
//    CanvasCapture asks it on every drop whether a file is an export ;
//  - `lib/openedFiles.ts` (105 lines): the plugin bridge hands a cartridge
//    the file that was opened for it, and the bridge is up at boot.
// A lazy boundary was weighed and left: each is read by a listener that
// exists from the first frame, and a chunk per file costs a request each.
// 269 on 2026-11-25: `components/shell/voice/orbQuestion.ts` (~130 lines, pure,
// one import already in the graph). The typed chat routes the day block on a
// short reply to its own question, as the orb does (doc 31 §19, Tony's
// decision); ChatWidget is eager, so its send path reads it at boot. The raise
// buys back the file, not fresh margin.
// 271 on 2026-12-02: `hooks/useCreditBalance.ts` (~120 lines) and the
// `lib/ipcTimeout.ts` it reads (~40 lines, pure). Main now owns the credit
// balance and pushes it (doc 284 §10 line 3); the gift watcher, mounted on the
// canvas from the first frame, subscribes to it there instead of polling the
// gate. The raise buys back the two files, not fresh margin.
// 273 on 2026-12-02: `shared/plugins/cartridgeOrigin.ts` (~90 lines, pure, no
// imports) and `lib/cartridgeOriginCopy.ts` (~160 lines, imports only that and
// `shared/lib/withDeadline`). One origin per cartridge (doc 287, pentest C-01):
// the URL builder computes each cartridge's host, and PluginWidget must run the
// storage copy BEFORE the frame loads, so neither can sit behind a lazy chunk.
// The raise buys back the two files, not fresh margin.
// 274 on 2026-12-03: `lib/cartridgeLaunchTiming.ts` (~170 lines, pure, one
// type import). PluginWidget dates each step of a cartridge's opening from its
// mount and writes the [CARTRIDGE-LAUNCH] line; a lazy chunk would load after
// the mount it has to date. The raise buys back the file, not fresh margin.
const BOOT_FILE_CEILING = 274;

const IMPORT_RE = /^\s*(?:import|export)\s+(?:(type)\s+)?(?:([\s\S]*?)\s+from\s+)?['"]([^'"]+)['"]/gm;

function resolveRelative(fromFile: string, spec: string): string | null {
  const base = resolve(dirname(fromFile), spec);
  const candidates = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')];
  for (const c of candidates) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

function packageName(spec: string): string {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? spec);
}

/**
 * Workspace packages shipped as TypeScript source are part of the app's own
 * graph: the avatar engine left `components/canvas/brain/` for `packages/avatar`
 * (doc 203 lot 1), and a walk that stopped at its name would no longer see
 * `three` behind `brainScene`, nor count the face modules the backdrop pulls.
 */
const SOURCE_PACKAGES: Record<string, string> = {
  '@mnemosyne_os/avatar': resolve(ROOT, '../../../../../packages/avatar/src'),
};

function resolveSourcePackage(spec: string): string | null {
  const name = packageName(spec);
  const dir = SOURCE_PACKAGES[name];
  if (!dir) return null;
  const sub = spec.slice(name.length).replace(/^\//, '') || 'index';
  return resolveRelative(join(dir, 'index.ts'), `./${sub}`);
}

/** Walks static imports from the roots; returns the eager files and packages. */
function eagerGraph(roots: string[]): { files: Set<string>; packages: Set<string> } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [...roots];
  while (queue.length) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(IMPORT_RE)) {
      const [, typeKw, clause, spec] = m;
      if (typeKw || !spec) continue;
      // `import { type A, type B } from` is elided by the compiler like `import type`.
      if (clause && /^\{[\s\S]*\}$/.test(clause.trim())) {
        const names = clause.trim().slice(1, -1).split(',').map(s => s.trim()).filter(Boolean);
        if (names.length > 0 && names.every(n => n.startsWith('type '))) continue;
      }
      if (/\.(css|svg|png|jpg|webp|json)$/.test(spec)) continue;
      if (spec.startsWith('.')) {
        const target = resolveRelative(file, spec);
        if (target && !files.has(target)) queue.push(target);
      } else if (SOURCE_PACKAGES[packageName(spec)]) {
        const target = resolveSourcePackage(spec);
        // An unresolvable door into a source package is a broken import, not a package to skip.
        if (!target) throw new Error(`[bootImportsDrift] ${spec} (from ${file}) resolves to no source file`);
        if (!files.has(target)) queue.push(target);
      } else {
        packages.add(packageName(spec));
      }
    }
  }
  return { files, packages };
}

describe('the boot import graph', () => {
  const roots = ['App.tsx', 'index.tsx', 'main.tsx']
    .map(n => join(ROOT, n))
    .filter(existsSync);
  const graph = eagerGraph(roots);
  const rel = (f: string) => relative(ROOT, f).replace(/\\/g, '/');
  const eager = [...graph.files].map(rel).sort();

  it('starts from the real app root', () => {
    // A walk from nothing passes forever.
    expect(roots.length).toBeGreaterThan(0);
    expect(eager.length).toBeGreaterThan(50);
  });

  it('reaches no lazy-only module through a static import', () => {
    const offenders = eager.filter(f =>
      DENIED_MODULES.includes(f) || DENIED_PREFIXES.some(p => f.startsWith(p)));
    expect(offenders).toEqual([]);
  });

  it('reaches no heavy package', () => {
    const offenders = [...graph.packages].filter(p => DENIED_PACKAGES.has(p)).sort();
    expect(offenders).toEqual([]);
  });

  it('has not outgrown its ceiling', () => {
    if (eager.length > BOOT_FILE_CEILING) {
      // The list is the diagnosis: diff it against a green run.
      console.error(`[bootImportsDrift] ${eager.length} eager files:\n${eager.join('\n')}`);
    }
    expect(eager.length).toBeLessThanOrEqual(BOOT_FILE_CEILING);
  });
});
