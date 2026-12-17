// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * logTrail — where, inside a window, a failure happened.
 *
 * A stack as the journal keeps it is thirty lines, innermost first, most of
 * them library frames and host elements, and its last readable line is always
 * the canvas. The viewer showed that tail, so every failure looked like the
 * same place. This turns a stack into the short chain a person can follow:
 * the components between the window and the failure, the failing one last.
 *
 * It stops at the window's own frame: WHICH window is `logSource`'s answer,
 * drawn with the window's icon, and repeating it here as a component name
 * would say the same thing twice.
 *
 * Pure. Never invents a frame: what a cut entry no longer carries is reported
 * as `open`, not filled in.
 *
 * @module lib/logTower/logTrail
 */
import { CUT_MARK, WIDGET_COMPONENT_OWNER } from './logSource';

export interface TrailFrame {
  /** Component, function or element name, as logged. */
  name: string;
  /** Path under the renderer's `src/` (or the file name, for a main-side frame). */
  file?: string;
  line?: number;
  /** A host element (`div`, `section`): where in the component, not which one. */
  element: boolean;
}

export interface LogTrail {
  /** Outermost first, the failing frame last. Empty when the entry has no stack. */
  frames: TrailFrame[];
  /**
   * The chain does not reach the window's frame: the entry was cut before it,
   * or the stack never had one. What is left of the frames is still true.
   */
  open: boolean;
}

/** How many components the chain keeps, counted from the failure outwards. */
const TRAIL_MAX = 5;

/** Frames that are the window's frame or the board around it: the walk ends there. */
const STOP_NAMES: ReadonlySet<string> = new Set([
  'WidgetShell', 'FramedWidgetShell', 'CanvasWidgets', 'SpatialCanvas', 'PluginWidget',
  'PluginStandaloneHost', 'App',
]);

/** Frames that carry no place: plumbing between two real components. */
const CHROME_NAMES: ReadonlySet<string> = new Set([
  'ErrorBoundary', 'Suspense', 'PresenceChild', 'AnimatePresence', 'MotionComponent',
  'Fragment', 'StrictMode',
]);

interface RawFrame {
  name: string;
  location?: string;
}

function isStackLine(line: string): boolean {
  return /^\s*at\s/.test(line);
}

/** One `at …` line → its name and its location, or null when it is not one. */
function readFrame(line: string): RawFrame | null {
  const m = /^\s*at (.+?)\s*$/.exec(line);
  if (!m) return null;
  const rest = m[1] ?? '';
  const paren = /^(.*?) \((.+)\)$/.exec(rest);
  if (paren) return { name: (paren[1] ?? '').replace(/^(?:async |new )/, ''), location: paren[2] };
  // No parentheses: a bare name (`at div`) or a bare location (`at http://…:1:2`).
  if (/[\\/]/.test(rest) && /:\d+/.test(rest)) return { name: '', location: rest };
  return { name: rest };
}

function isLibrary(location: string): boolean {
  // Every `node:` module is Node's own code, not only `node:internal`: a chain
  // that ended on `Socket.emit [node:events]` pointed at nobody's bug.
  return location.startsWith('node:') || /node_modules|\/@fs\/|\.vite\/deps|electron\/js2c/.test(location);
}

/**
 * The frame on the line an entry was cut in.
 *
 * The cut falls anywhere, so what follows the name is half a location. A name
 * that is followed by its parenthesis is whole and is kept, without a place;
 * a line with no parenthesis may be half a name or half an address, and is
 * dropped: `at http://localhost:5175/src/components/sett` was drawn as a
 * component called `components/sett`.
 */
function readCutFrame(line: string): RawFrame | null {
  const m = /^\s*at (?:async |new )?(\S+) \(/.exec(line);
  return m ? { name: m[1] ?? '' } : null;
}

/** `http://host/src/a/b.tsx?t=1:138:11` → `{ file: 'a/b.tsx', line: 138 }`. */
function readLocation(location: string): { file?: string; line?: number } {
  const pos = /:(\d+):\d+$/.exec(location) ?? /:(\d+)$/.exec(location);
  const line = pos ? Number(pos[1]) : undefined;
  const bare = (pos ? location.slice(0, pos.index) : location).replace(/\?.*$/, '');
  const inSrc = /\/src\/(?:renderer\/src\/)?(.+)$/.exec(bare.replace(/\\/g, '/'));
  const file = inSrc ? inSrc[1] : bare.replace(/\\/g, '/').split('/').slice(-1)[0];
  // The freeze watchdog samples the main thread without a script name and
  // prints `?:551:3`: a line in an unknown file places nothing.
  if (!file || file === '?') return {};
  return { file, ...(line !== undefined && Number.isFinite(line) ? { line } : {}) };
}

/** V8's names for a function that has none. */
function isAnonymous(name: string): boolean {
  return name === '' || name === '(anonymous)' || name === '<anonymous>' || name === 'Object.<anonymous>';
}

function isElementName(name: string): boolean {
  return /^[a-z][a-z0-9-]*$/.test(name);
}

function isStop(name: string): boolean {
  return STOP_NAMES.has(name) || name.startsWith('LazyRetry(') || WIDGET_COMPONENT_OWNER[name] !== undefined;
}

/** The message of an entry: everything before its stack. */
export function messageOf(body: string): string {
  const lines = body.split('\n');
  const first = lines.findIndex(isStackLine);
  const head = (first === -1 ? lines : lines.slice(0, first)).join('\n').trim();
  return head.endsWith(CUT_MARK) ? head.slice(0, -CUT_MARK.length).replace(/…\s*$/, '').trim() : head;
}

/** Whether the entry was shortened on its way to the journal. */
export function wasCut(body: string): boolean {
  return body.includes(CUT_MARK);
}

/**
 * The chain from the window down to the failure.
 *
 * Reads innermost-first (how React and V8 print), keeps the innermost element
 * (it is what a "two children with the same key" warning is about), every
 * component up to the window, and drops library frames and plumbing.
 */
export function parseTrail(body: string): LogTrail {
  const inner: TrailFrame[] = [];
  let reachedWindow = false;
  let components = 0;
  let sawStack = false;

  const lines = body.split('\n');
  const mark = lines.findIndex(l => l.includes(CUT_MARK));
  const cutLine = mark > 0 ? mark - 1 : -1;

  for (const [i, line] of lines.entries()) {
    if (!isStackLine(line)) continue;
    const raw = i === cutLine ? readCutFrame(line) : readFrame(line);
    if (!raw) continue;
    sawStack = true;
    if (isStop(raw.name)) { reachedWindow = true; break; }
    if (raw.location && isLibrary(raw.location)) continue;
    if (CHROME_NAMES.has(raw.name) || raw.name.endsWith('Provider')) continue;

    if (!raw.location && isElementName(raw.name)) {
      // Only the innermost element says anything: the ones between two
      // components are layout.
      if (inner.length === 0) inner.push({ name: raw.name, element: true });
      continue;
    }
    if (components >= TRAIL_MAX) continue;
    const where = raw.location ? readLocation(raw.location) : {};
    // A nameless function is placed by its file, or not at all.
    const name = isAnonymous(raw.name) ? (where.file ?? '') : raw.name;
    if (!name) continue;
    // A recursion (`walkDirSync` eight frames deep) is one place, not eight.
    const previous = inner[inner.length - 1];
    if (previous && !previous.element && previous.name === name) continue;
    inner.push({ name, ...where, element: false });
    components++;
  }

  return { frames: inner.reverse(), open: sawStack && !reachedWindow };
}
