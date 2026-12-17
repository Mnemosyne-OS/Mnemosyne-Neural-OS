// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * logSource.test.ts — a journal line is given to the app that wrote it.
 *
 * Every fixture is a line this machine really wrote (logFixtures). The field
 * fact behind the module: the week's 650 duplicate-key warnings all END on
 * SpatialCanvas, and came from two windows.
 */
import { describe, it, expect } from 'vitest';
import { attributeLogText, leadingTag, windowOfWidgetId } from './logSource';
import {
  REVIEW_DUPLICATE_KEY, EXPLORER_DUPLICATE_KEY, CUT_BEFORE_ANY_WINDOW, VOICE_RENDER_FAILED,
  DEV_SERVER_EXITED, CARTRIDGE_VITE_READY, VOICE_COMMANDS_CENSUS, BRIDGE_ERROR, BRAIN_PAUSED,
  EMBED_GPU_IDLE, VAULT_MOUNT_FAILED, EXPLORER_THUMB, UNMAPPED_TAG, FREEZE, SDK_HANDLER_TIMEOUT,
  SETTINGS_PAGE_CRASH_CUT, RENDERER_CALL_STACK,
} from './logFixtures';

const idOf = (text: string, ctx = {}) => attributeLogText(text, ctx).source.id;

describe('a renderer stack names the window whose code is in it', () => {
  it('gives the Review warning to Review, not to the canvas its stack ends on', () => {
    const a = attributeLogText(REVIEW_DUPLICATE_KEY);
    expect(a.source).toEqual({ id: 'window:review', kind: 'window', ref: 'review' });
    expect(a.side).toBe('renderer');
    expect(a.body.startsWith('Warning: Encountered')).toBe(true);
  });

  it('gives the same warning, from another window, to that window', () => {
    expect(idOf(EXPLORER_DUPLICATE_KEY)).toBe('window:explorer');
  });

  it('reads the first frame in a window, so a cut that ate the XxxWidget frame changes nothing', () => {
    const cutEarly = REVIEW_DUPLICATE_KEY.split('\n').slice(0, 5).join('\n');
    expect(cutEarly).not.toContain('ReviewWidget');
    expect(idOf(cutEarly)).toBe('window:review');
  });

  it('falls back to the LazyRetry display name when no file path survived', () => {
    const packaged = '[renderer] Warning: something\n    at a\n    at LazyRetry(AgendaWidget)\n    at b';
    expect(idOf(packaged)).toBe('window:agenda');
  });

  it('does not blame shared code: a stack with no window frame is unattributed', () => {
    expect(idOf(CUT_BEFORE_ANY_WINDOW)).toBe('unknown');
  });

  it('gives a failure in the board itself to the board', () => {
    const board = '[renderer] TypeError: x is undefined\n    at pan (http://localhost:5175/src/components/canvas/canvasPan.ts:12:3)';
    expect(idOf(board)).toBe('engine:board');
  });

  it('skips the shell around a window (WidgetShell) to reach the window', () => {
    const shellFirst = '[renderer] Warning: x\n    at Header (http://localhost:5175/src/components/widgets/WidgetShellHeader.tsx:5:1)\n    at VaultTile (http://localhost:5175/src/components/widgets/VaultTile.tsx:9:2)';
    expect(idOf(shellFirst)).toBe('window:vault');
  });

  it('walks past a shared component (a button, a modal frame) to the window that used it', () => {
    const sharedFirst = '[renderer] Warning: x\n    at Button (http://localhost:5175/src/components/ui/Button.tsx:5:1)\n    at MailList (http://localhost:5175/src/components/mail/MailList.tsx:9:2)';
    expect(idOf(sharedFirst)).toBe('window:mail');
    // And a folder of components nobody listed blames nobody.
    const unlisted = '[renderer] Warning: x\n    at Gift (http://localhost:5175/src/components/gifts/Gift.tsx:5:1)';
    expect(idOf(unlisted)).toBe('unknown');
  });

  it('tells the three dev windows apart by file, since they share a folder', () => {
    const at = (file: string) => `[renderer] Warning: x\n    at C (http://localhost:5175/src/components/widgets/dev/${file}:1:1)`;
    expect(idOf(at('DevLogsFar.tsx'))).toBe('window:dev-logs');
    expect(idOf(at('DevDiagnosticsStorage.tsx'))).toBe('window:dev-diagnostics');
    expect(idOf(at('RacingGauge.tsx'))).toBe('window:dev-diagnostics');
    expect(idOf(at('DevDeskWidgets.tsx'))).toBe('window:dev-station');
    // This viewer's own files sit one folder down, under names that say nothing.
    expect(idOf(at('logTower/ProblemPanel.tsx'))).toBe('window:dev-logs');
  });

  it('gives a whole call stack to whoever its one frame is in', () => {
    expect(idOf(RENDERER_CALL_STACK)).toBe('engine:board');
  });

  it('reads nothing off the line an entry was cut in: half a path names nobody', () => {
    // `widgets/DevDia…` would be the Dev station by its prefix; it was the Diagnostics window.
    const cut = [
      '[renderer] Warning: x',
      '    at div',
      '    at Gauge (http://localhost:5175/src/components/widgets/DevDia',
      '…[cut here, the entry was longer]',
    ].join('\n');
    expect(idOf(cut)).toBe('unknown');
    // The same half path on a line that was NOT cut is read as it always was.
    expect(idOf(cut.split('\n').slice(0, 3).join('\n'))).toBe('window:dev-station');
  });
});

describe('an error boundary names its window when the stack does not', () => {
  it('reads the widget id the canvas labels its boundary with', () => {
    expect(idOf('[renderer] [ErrorBoundary] review crashed: Error: boom')).toBe('window:review');
    expect(idOf('[renderer] [ErrorBoundary] chat-1731900000000 crashed: Error: boom')).toBe('window:chat');
  });

  it('reads a cartridge by the name its manifest gave the boundary', () => {
    const ctx = { cartridgeNames: new Map([['mnemoresto', '@mnemosyne-plugins/mnemo-resto']]) };
    expect(idOf('[renderer] [ErrorBoundary] MnemoResto crashed: Error: boom', ctx))
      .toBe('cartridge:@mnemosyne-plugins/mnemo-resto');
  });

  it("keeps a cartridge its crash when the stack stops at the host's own frame", () => {
    // PluginWidget names the cartridge ENGINE: the label is what says which cartridge.
    const ctx = { cartridgeNames: new Map([['mnemoresto', '@mnemosyne-plugins/mnemo-resto']]) };
    const text = [
      '[renderer] [ErrorBoundary] MnemoResto crashed: Error: boom',
      '    at PluginWidget (http://localhost:5175/src/components/widgets/PluginWidget.tsx:88:3)',
      '    at CanvasWidgets (http://localhost:5175/src/components/canvas/CanvasWidgets.tsx:259:3)',
    ].join('\n');
    expect(idOf(text, ctx)).toBe('cartridge:@mnemosyne-plugins/mnemo-resto');
    // Without the list, the host is all that can be named.
    expect(idOf(text)).toBe('engine:cartridges');
  });

  it('leaves a label it does not know unattributed rather than inventing a source', () => {
    expect(idOf('[renderer] [ErrorBoundary] Mystery crashed: Error: boom')).toBe('unknown');
  });

  it('never reads a label with a space in it as a widget id', () => {
    expect(idOf('[renderer] [ErrorBoundary] chat-gpt vs claude crashed: Error: boom')).toBe('unknown');
  });

  it('gives a crash caught around the whole app to the app, or to the engine its stack names', () => {
    // Both verbatim, main-2026-10-14.log and main-2026-10-16.log.
    expect(idOf("[renderer] [ErrorBoundary] Mnemosyne crashed: NotFoundError: Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node."))
      .toBe('engine:system');
    expect(idOf("[renderer] [ErrorBoundary] Mnemosyne crashed: SyntaxError: The requested module '/src/components/shell/floatingOrb/orbRingTools.ts' does not provide an export named 'default' "))
      .toBe('engine:shell');
  });
});

describe('a boundary is labelled with whatever its owner had at hand, so the stack speaks first', () => {
  // SettingsContent labels each page's boundary with the page id, and three
  // page ids are also window ids: mail, p2p, governance.
  const settingsPage = (page: string, component: string) => [
    `[renderer] [ErrorBoundary] ${page} crashed: TypeError: Cannot read properties of undefined (reading 'map')`,
    `    at ${component} (http://localhost:5175/src/components/settings/pages/${component}.tsx:88:21)`,
    '    at ErrorBoundary (http://localhost:5175/src/components/ui/ErrorBoundary.tsx:10:8)',
    '    at Suspense',
    '    at SettingsContent (http://localhost:5175/src/components/settings/SettingsContent.tsx:132:43)',
    '    at SettingsWidget (http://localhost:5175/src/components/widgets/SettingsWidget.tsx:22:42)',
  ].join('\n');

  it('gives a crash of a Settings page to Settings, whatever window its page is named after', () => {
    expect(idOf(settingsPage('mail', 'MailSettings'))).toBe('window:settings');
    expect(idOf(settingsPage('p2p', 'P2PSettings'))).toBe('window:settings');
    expect(idOf(settingsPage('governance', 'GovernanceSettings'))).toBe('window:settings');
  });

  it('reads the real crash of the profile page, cut before any window frame, as Settings', () => {
    expect(idOf(SETTINGS_PAGE_CRASH_CUT)).toBe('window:settings');
  });

  it('gives a detached note to Notes, whatever its title is', () => {
    // DetachedNoteWidget labels its boundary with the note's TITLE.
    const note = (title: string) => [
      `[renderer] [ErrorBoundary] ${title} crashed: Error: boom`,
      '    at DetachedNoteContent (http://localhost:5175/src/components/widgets/notes/DetachedNoteContent.tsx:30:3)',
      '    at ErrorBoundary (http://localhost:5175/src/components/ui/ErrorBoundary.tsx:10:8)',
      '    at DetachedNoteWidget (http://localhost:5175/src/components/widgets/DetachedNoteWidget.tsx:44:46)',
    ].join('\n');
    expect(idOf(note('todo'))).toBe('window:notes');
    expect(idOf(note('chat-gpt vs claude'))).toBe('window:notes');
  });

  it('gives a crash to the window whose CODE failed, even inside another window, as a warning from there already is', () => {
    // The price of reading the stack first, pinned on purpose: the Explorer
    // opens a note in the Notes' own reader. The boundary says `explorer`, the
    // failing file is the Notes'. A warning logged from that file always went
    // to Notes; a crash now does too, instead of following its label.
    const crash = [
      '[renderer] [ErrorBoundary] explorer crashed: Error: boom',
      '    at NoteBody (http://localhost:5175/src/components/widgets/notes/NoteBody.tsx:12:5)',
      '    at ExplorerNoteWidget (http://localhost:5175/src/components/widgets/ExplorerNoteWidget.tsx:90:11)',
    ].join('\n');
    expect(idOf(crash)).toBe('window:notes');
    expect(idOf(crash.replace('[ErrorBoundary] explorer crashed: Error: boom', 'Warning: boom'))).toBe('window:notes');
  });
});

describe('the leading tag names an engine, a window or a cartridge', () => {
  it('maps the tags counted in the journal', () => {
    expect(idOf(VOICE_RENDER_FAILED)).toBe('engine:voice');
    expect(idOf(EMBED_GPU_IDLE)).toBe('engine:models');
    expect(idOf(VAULT_MOUNT_FAILED)).toBe('engine:vault');
    expect(idOf(FREEZE[0])).toBe('engine:system');
    expect(idOf(SDK_HANDLER_TIMEOUT)).toBe('engine:cartridges');
    expect(idOf('[DocWatch] [LEXICAL-ONLY] 3 files')).toBe('engine:docwatch');
    expect(idOf('[DREAM∷WRITER] [GIT_HISTORY] skipped')).toBe('window:dream-state');
  });

  it("gives a window its main-side half (the thumbnailer is the Explorer's)", () => {
    expect(idOf(EXPLORER_THUMB)).toBe('window:explorer');
  });

  it('gives what this viewer says about itself to this viewer', () => {
    expect(idOf('[renderer] [DevLogs] getRecent failed: Error: logs.getRecent timed out')).toBe('window:dev-logs');
  });

  it('reads the tag after the renderer marker, and keeps which side wrote it', () => {
    const a = attributeLogText(BRAIN_PAUSED);
    expect(a.source.id).toBe('engine:board');
    expect(a.side).toBe('renderer');
    expect(attributeLogText(EMBED_GPU_IDLE).side).toBe('main');
  });

  it('keeps a tag nobody mapped as its own source, never as an anonymous bucket', () => {
    expect(attributeLogText(UNMAPPED_TAG).source).toEqual({ id: 'tag:LAW', kind: 'tag', ref: 'LAW' });
  });

  it('refuses a printed array or a clock as a tag', () => {
    expect(leadingTag('[1,2,3] rows')).toBeNull();
    expect(leadingTag('[21:31:33] reload')).toBeNull();
    expect(idOf('[1,2,3] rows')).toBe('unknown');
    expect(idOf('no tag at all')).toBe('unknown');
  });
});

describe('a cartridge is named by the line that names it alone', () => {
  it("reads the id out of the dev server's own tag", () => {
    expect(idOf(CARTRIDGE_VITE_READY)).toBe('cartridge:@mnemosyne-plugins/lab-3d');
  });

  it('gives a host line to the ONE cartridge it names', () => {
    expect(idOf(DEV_SERVER_EXITED)).toBe('cartridge:@local/benchq');
  });

  it('gives a host line that names two cartridges to neither', () => {
    expect(idOf('[PLUGIN-MANAGER] Stopping dev servers for @local/benchq and @mnemosyne-plugins/lab-3d'))
      .toBe('engine:cartridges');
  });

  it('keeps a host line that names no cartridge on the host', () => {
    expect(idOf(BRIDGE_ERROR)).toBe('engine:cartridges');
  });

  it('does not give a census of four cartridges to any of them', () => {
    expect(idOf(VOICE_COMMANDS_CENSUS)).toBe('engine:voice');
  });

  it('trusts the installed list over the house scopes when it has one', () => {
    const line = '[PLUGIN-MANAGER] Starting @acme/tool with @mnemosyne-workspace/core-engine';
    expect(idOf(line)).toBe('engine:cartridges');
    expect(idOf(line, { cartridgeIds: new Set(['@acme/tool']) })).toBe('cartridge:@acme/tool');
  });
});

describe('windowOfWidgetId', () => {
  it('resolves an instance to its window and refuses what is not a widget id', () => {
    expect(windowOfWidgetId('review')).toBe('review');
    expect(windowOfWidgetId('note-abc')).toBe('notes');
    expect(windowOfWidgetId('agendaday-2026-11-18')).toBe('agenda');
    expect(windowOfWidgetId('Mystery')).toBeNull();
    // A note's title, not an instance of the chat.
    expect(windowOfWidgetId('chat-gpt vs claude')).toBeNull();
  });
});
