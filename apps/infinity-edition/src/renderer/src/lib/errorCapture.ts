// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * errorCapture — what the renderer threw, kept where someone can read it.
 *
 * `logBus` already keeps 2000 lines of the MAIN process, writes them to a daily
 * file and streams them to the in-app Log viewer. The renderer reaches none of
 * that. So every `[MnemoHub] … failed`, every rejected promise, every React
 * crash lives in one place only: the DevTools of a machine we do not have open.
 * That is why a bug report can say `surface: mnemohub` and not one word about
 * what actually broke (doc 101 §10).
 *
 * This forwards them, and keeps a local ring so the window can show its own
 * recent failures without a round trip.
 *
 * ⚠️ THE ORIGINAL CONSOLE IS CALLED FIRST, ALWAYS. Capture is the second thing
 * that happens to an error, never a condition for the first. Same order, same
 * re-entrancy guard and same "never throws" rule as logBus main-side: a failure
 * in the reporting path must not become a failure in the path being reported.
 *
 * @module lib/errorCapture
 */

/** One captured failure. `ts` is the renderer's clock, not main's. */
export interface CapturedError {
  ts: number;
  text: string;
}

/**
 * How many failures to keep.
 *
 * Small on purpose: one broken render loop can throw sixty times a second, and
 * the interesting entry is the FIRST one, not the sixtieth. The ring keeps the
 * most recent — see `RECENT_WINDOW_MS` for how a burst is collapsed.
 */
const RING_MAX = 25;

/**
 * Longest single entry. A stack is worth keeping whole; a 40 000-character
 * serialized object dumped into console.error is not.
 *
 * ✂️ A cut ANNOUNCES itself. A stack silently ending mid-frame reads as a stack
 * that ended there, which sends a reader looking at the wrong function.
 */
const TEXT_MAX = 2000;
const TRUNCATION_MARK = '\n…[cut here, the entry was longer]';

/**
 * Two identical failures inside this window count as one repeat, not two entries.
 * Exported for the Log viewer, which has to say that a count of such entries is
 * a floor (lib/logTower/towerState, countIsFloor).
 */
export const DEDUP_WINDOW_MS = 3_000;

/**
 * A line a WebAssembly library printed on stderr at INFO level.
 *
 * MediaPipe's hand tracker (TensorFlow Lite, compiled to wasm) writes
 * « INFO: Created TensorFlow Lite XNNPACK delegate for CPU. » through
 * console.error every time the camera starts. It names its own level, so it
 * goes to the journal as a NOTE, never as an error: five of them made the Log
 * viewer show five errors on a camera that worked (2026-10-01).
 *
 * Narrow on purpose: only a line that STARTS with « INFO: ». Anything else
 * written to console.error stays an error.
 */
const WASM_INFO = /^INFO: /;

const ring: CapturedError[] = [];
let installed = false;
let capturing = false; // re-entrancy guard

function clamp(text: string): string {
  return text.length <= TEXT_MAX
    ? text
    : text.slice(0, TEXT_MAX - TRUNCATION_MARK.length) + TRUNCATION_MARK;
}

/** Readable text for anything console.error was handed. */
function stringify(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
  try {
    return typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value);
  } catch {
    // A circular or getter-throwing object still tells us its shape.
    return Object.prototype.toString.call(value);
  }
}

/**
 * The line the console would have printed for these arguments.
 *
 * React writes its warnings with a FORMAT string:
 * `console.error('… the same key, `%s`. …%s', key, stack)`. Joined with spaces,
 * the journal kept the placeholders and pushed the values to the end of the
 * line: « two children with the same key, `%s` » — 650 times in one week
 * (2026-11-13..18), the one word that names the problem being the hardest one
 * to find. DevTools substitutes; so does this.
 *
 * Same specifiers as the console: `%s %o %O` take the value as text, `%d %i` as
 * an integer, `%f` as a number, `%c` (a CSS style) is consumed and prints
 * nothing, `%%` is a percent sign. A placeholder with no value left stays as
 * written, and values the format did not ask for follow it, as before.
 *
 * ⚠️ One rule the console does not have, because this text is what a bug
 * report carries: A SPECIFIER NEVER MAKES A VALUE VANISH. A percent-encoded
 * path is full of accidental ones (`caf%c3%a9.png` holds a `%c`, a Cyrillic
 * name a `%d0`), and DevTools would swallow the Error logged after it as a CSS
 * style. Here `%c` takes only what looks like a style, `%d %i %f` only a
 * number; anything else stays where it was, appended, and the placeholder is
 * left as written.
 *
 * And a percent-ENCODED byte is no specifier at all, whatever follows it: the
 * status code logged after `GET /img/%d0%bf.png failed with` was a number, so
 * `%d` took it and the line read `/img/5000%bf.png` (isEncodedByte).
 */
export function formatConsoleArgs(args: readonly unknown[]): string {
  const [first, ...rest] = args;
  if (typeof first !== 'string' || !/%[sdifoOc]/.test(first)) return args.map(stringify).join(' ');
  let used = 0;
  const head = first.replace(/%([sdifoOc%])/g, (whole: string, spec: string, at: number) => {
    if (spec === '%') return '%';
    if (used >= rest.length) return whole;
    if (isEncodedByte(first, at)) return whole;
    const value = rest[used];
    if (spec === 'c') {
      if (!isCssStyle(value)) return whole;
      used++;
      return '';
    }
    if (spec === 'd' || spec === 'i' || spec === 'f') {
      const n = asNumber(value);
      if (n === null) return whole;
      used++;
      return String(spec === 'f' ? n : Math.trunc(n));
    }
    used++;
    return stringify(value);
  });
  return [head, ...rest.slice(used).map(stringify)].join(' ');
}

/**
 * Whether the `%x` at this index starts a percent-encoded CHARACTER (`%d0%bf`,
 * `%c3%a9`) rather than a specifier.
 *
 * Three specifier letters are also hex digits: c, d, f. They are exactly the
 * high half of a UTF-8 lead byte, and a lead byte is always followed by a
 * continuation byte (`%80` to `%bf`). That pair is the signature. `%cError`,
 * `%dB` and `%d0 ms` are hex pairs too, with nothing after them that continues
 * a character: they stay specifiers.
 */
function isEncodedByte(text: string, at: number): boolean {
  return /^%[cdf][0-9a-f]%[89ab][0-9a-f]/i.test(text.slice(at, at + 6));
}

/** What `%c` is given on purpose: a declaration (`color: red`), or `''` to end one. */
function isCssStyle(value: unknown): value is string {
  return typeof value === 'string' && (value.trim() === '' || /^\s*[\w-]+\s*:/.test(value));
}

/** A number, or a string that is one. An Error, an object or a word is not. */
function asNumber(value: unknown): number | null {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function record(text: string): void {
  if (capturing) return;
  capturing = true;
  try {
    const clean = clamp(text.trim());
    if (!clean) return;

    // A loop that throws every frame must not evict the twenty-four entries
    // that explain how it got there.
    const last = ring[ring.length - 1];
    if (last && last.text === clean && Date.now() - last.ts < DEDUP_WINDOW_MS) {
      last.ts = Date.now();
      return;
    }

    ring.push({ ts: Date.now(), text: clean });
    if (ring.length > RING_MAX) ring.shift();

    // Into main's journal, where it reaches the log file and the Log viewer.
    // Fire-and-forget: telemetry never delays the thing it describes. The ring
    // is written FIRST, so a bridge that is gone (a closing window, a preload
    // that never loaded) costs the forward and not the local history.
    window.mnemo?.logs?.error?.(clean);
  } catch {
    // ONE guard for the whole body, deliberately silent — including a bridge
    // that throws. It had its own try/catch until a mutation check showed the
    // two were indistinguishable: the push already happened, nothing followed
    // the call, and the inner one could not change an outcome. A second guard
    // that cannot fail differently is a comment pretending to be code.
    //
    // Silent because this IS the error handler: shouting from in here is how a
    // page ends up in a loop of its own making.
  } finally {
    capturing = false;
  }
}

/**
 * Start capturing. Idempotent — a second call is a no-op, not a second listener.
 *
 * Returns a teardown that restores the original console.error and removes the
 * listeners, for tests and for anything that unmounts a whole renderer.
 */
export function installErrorCapture(): () => void {
  if (installed) return () => {};
  installed = true;

  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    originalError.apply(console, args as never);
    const text = formatConsoleArgs(args);
    if (WASM_INFO.test(text)) {
      // Kept in the journal at its own level. A bridge that throws loses the
      // forward only: the line was already printed by the original console
      // just above, and reporting from inside the error handler is how a page
      // loops on itself (same rule as record()).
      try {
        window.mnemo?.logs?.note?.(text.trim());
      } catch {
        // Printed above; nothing else to do here.
      }
      return;
    }
    record(text);
  };

  const onError = (event: ErrorEvent) => {
    record(event.error instanceof Error
      ? (event.error.stack ?? `${event.error.name}: ${event.error.message}`)
      : `${event.message} (${event.filename}:${event.lineno}:${event.colno})`);
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    record(`Unhandled rejection: ${stringify(event.reason)}`);
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);

  return () => {
    console.error = originalError;
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    installed = false;
  };
}

/** The ring, oldest first. A copy — a caller must not be able to edit history. */
export function getCapturedErrors(): CapturedError[] {
  return ring.map((e) => ({ ...e }));
}

/** Test seam. Never called by the app: a report reads history, it does not clear it. */
export function __resetErrorCapture(): void {
  ring.length = 0;
  installed = false;
}
