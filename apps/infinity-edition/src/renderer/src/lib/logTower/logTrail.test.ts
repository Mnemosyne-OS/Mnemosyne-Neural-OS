// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * logTrail.test.ts — a thirty-line stack becomes the two or three places a
 * person needs: the component that failed, and where in it.
 */
import { describe, it, expect } from 'vitest';
import { parseTrail, messageOf, wasCut } from './logTrail';
import { attributeLogText } from './logSource';
import { ingest, emptyTower } from './towerState';
import {
  REVIEW_DUPLICATE_KEY, EXPLORER_DUPLICATE_KEY, CUT_BEFORE_ANY_WINDOW, VOICE_RENDER_FAILED, FREEZE,
  SETTINGS_PAGE_CRASH_CUT, RENDERER_CALL_STACK, NODE_CORE_STACK,
} from './logFixtures';

const bodyOf = (text: string) => attributeLogText(text).body;

describe('parseTrail', () => {
  it('keeps the failing component and its innermost element, the failure last', () => {
    const trail = parseTrail(bodyOf(REVIEW_DUPLICATE_KEY));
    expect(trail.frames).toEqual([
      { name: 'FilmPage', file: 'components/widgets/review/FilmPage.tsx', line: 138, element: false },
      { name: 'div', element: true },
    ]);
    // The window frame was reached: nothing is missing between it and the failure.
    expect(trail.open).toBe(false);
  });

  it('drops library frames and layout elements between two components', () => {
    const names = parseTrail(bodyOf(REVIEW_DUPLICATE_KEY)).frames.map(f => f.name);
    expect(names).not.toContain('MotionComponent');
    expect(names.filter(n => n === 'div')).toHaveLength(1);
  });

  it('drops a library frame whatever it is called, and plumbing between two components', () => {
    const body = [
      'Warning: x',
      '    at Row (http://localhost:5175/src/components/widgets/mail/Row.tsx:7:3)',
      '    at Virtuoso (http://localhost:5175/@fs/C:/x/node_modules/.vite/deps/react-virtuoso.js?v=1:99:1)',
      '    at ThemeProvider (http://localhost:5175/src/theme/useTheme.tsx:4:1)',
      '    at MailList (http://localhost:5175/src/components/widgets/mail/MailList.tsx:21:9)',
      '    at MailWidget (http://localhost:5175/src/components/widgets/MailWidget.tsx:40:2)',
    ].join('\n');
    expect(parseTrail(body).frames.map(f => f.name)).toEqual(['MailList', 'Row']);
  });

  it('reaches the window frame of the Explorer warning, which is cut only after it', () => {
    const trail = parseTrail(bodyOf(EXPLORER_DUPLICATE_KEY));
    expect(trail.frames.map(f => f.name)).toEqual(['ExplorerSidebar', 'section']);
    expect(trail.open).toBe(false);
  });

  it('says so when the stack stops before the window frame', () => {
    expect(parseTrail(bodyOf(CUT_BEFORE_ANY_WINDOW)).open).toBe(true);
    // A call stack never had a window frame to reach: open too, cut or not.
    expect(parseTrail(bodyOf(RENDERER_CALL_STACK))).toEqual({
      frames: [{ name: 'frame', file: 'components/canvas/brain/BrainBackdrop.tsx', line: 310, element: false }],
      open: true,
    });
  });

  it('reads a real crash cut before any window: call stack, then components, the cut name kept without a place', () => {
    const trail = parseTrail(bodyOf(SETTINGS_PAGE_CRASH_CUT));
    expect(trail.open).toBe(true);
    expect(trail.frames.map(f => f.name)).toEqual([
      'SettingsCard', 'FaceThumb', 'components/settings/pages/AiFaceCard.tsx', 'Object.load [as current]', 'builtInMap',
    ]);
    // `SettingsCard (http://localhost:` is where the cut fell: its name is whole, its address is not.
    expect(trail.frames[0]).toEqual({ name: 'SettingsCard', element: false });
    expect(trail.frames[4]).toMatchObject({ file: 'components/settings/pages/AiFaceCard.tsx', line: 43 });
  });

  it('does not draw an address cut mid-path as a place', () => {
    // The shape of the tail of 2 of the 133 chains drawn from 25 days of this journal.
    const body = [
      '[ErrorBoundary] profile crashed: TypeError: PORTRAIT_MODULES[face] is not a function',
      '    at builtInMap (http://localhost:5175/src/components/settings/pages/AiFaceCard.tsx?t=1792964532523:40:52)',
      '    at http://localhost:5175/src/components/sett',
      '…[cut here, the entry was longer]',
    ].join('\n');
    expect(parseTrail(body).frames.map(f => f.name)).toEqual(['builtInMap']);
  });

  it("drops every frame of Node's own modules, and keeps the two that are ours", () => {
    const trail = parseTrail(NODE_CORE_STACK);
    expect(trail.frames.map(f => f.name)).toEqual(['index-CXsLKHh9.js', 'PluginManager.stopDevServer']);
    expect(trail.frames.some(f => f.file?.startsWith('node:'))).toBe(false);
  });

  it('has no frame, and nothing missing, for a line without a stack', () => {
    expect(parseTrail(VOICE_RENDER_FAILED)).toEqual({ frames: [], open: false });
  });

  it("reads the watchdog's stack once it is folded back into its warning", () => {
    const state = ingest(emptyTower(), FREEZE.map((text, i) => ({ ts: 1000 + i, level: 'warn' as const, text })));
    const [freeze] = [...state.problems.values()];
    const names = parseTrail(freeze?.body ?? '').frames.map(f => f.name);
    // Outermost first, the recursion counted once, the nameless frames gone.
    expect(names).toEqual(['runDocImageBackfill', 'walkDirSync', 'statSync', 'getStatsFromBinding']);
  });
});

describe('messageOf', () => {
  it('is the entry without its stack', () => {
    const message = messageOf(bodyOf(REVIEW_DUPLICATE_KEY));
    expect(message.startsWith('Warning: Encountered two children')).toBe(true);
    expect(message).not.toContain('\n    at ');
  });

  it('removes the cut mark from a message that was itself cut, and reports the cut', () => {
    const cut = 'Error: a very long payload\n…[cut here, the entry was longer]';
    expect(messageOf(cut)).toBe('Error: a very long payload');
    expect(wasCut(cut)).toBe(true);
    expect(wasCut(VOICE_RENDER_FAILED)).toBe(false);
  });
});
