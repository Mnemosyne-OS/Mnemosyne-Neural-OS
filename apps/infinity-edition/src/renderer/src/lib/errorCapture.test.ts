// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * errorCapture — the rules that keep a reporting path from becoming a fault.
 *
 * What is worth a test is not "it records": it is that the original console
 * still runs first, that a throwing bridge cannot take the app with it, and
 * that a loop throwing sixty times a second does not evict the entries that
 * explain how it started.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { installErrorCapture, getCapturedErrors, formatConsoleArgs, __resetErrorCapture } from './errorCapture';

let teardown: () => void = () => {};

beforeEach(() => {
  __resetErrorCapture();
  vi.useRealTimers();
  (window.mnemo.logs.error as ReturnType<typeof vi.fn>).mockClear();
});

afterEach(() => {
  teardown();
  __resetErrorCapture();
});

describe('capturing what the renderer threw', () => {
  it('calls the original console.error first, with the same arguments', () => {
    const original = console.error;
    const seen: unknown[][] = [];
    console.error = (...args: unknown[]) => { seen.push(args); };
    teardown = installErrorCapture();

    console.error('[MnemoHub] appSandboxInfo failed', new Error('ipc dead'));

    expect(seen).toHaveLength(1);
    expect(seen[0]![0]).toBe('[MnemoHub] appSandboxInfo failed');
    teardown();
    console.error = original;
  });

  it('keeps the stack, not just the message', () => {
    teardown = installErrorCapture();
    const err = new Error('ipc dead');
    console.error(err);
    expect(getCapturedErrors()[0]!.text).toContain('Error: ipc dead');
    expect(getCapturedErrors()[0]!.text).toContain('errorCapture.test');
  });

  it('forwards each failure to the main journal', () => {
    teardown = installErrorCapture();
    console.error('something broke');
    expect(window.mnemo.logs.error).toHaveBeenCalledWith('something broke');
  });

  it('survives a bridge that throws, and still keeps the entry locally', () => {
    // A closed window, or a preload that never loaded. The window still needs
    // its own history — losing it is losing the report.
    (window.mnemo.logs.error as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('bridge gone');
    });
    teardown = installErrorCapture();
    expect(() => console.error('after the bridge died')).not.toThrow();
    expect(getCapturedErrors()[0]!.text).toBe('after the bridge died');
  });

  it('collapses a burst of the identical failure instead of evicting history', () => {
    teardown = installErrorCapture();
    console.error('first, the interesting one');
    for (let i = 0; i < 60; i++) console.error('render loop threw');

    const texts = getCapturedErrors().map((e) => e.text);
    expect(texts[0]).toBe('first, the interesting one');
    expect(texts.filter((t) => t === 'render loop threw')).toHaveLength(1);
  });

  it('keeps at most 25 distinct entries, dropping the oldest', () => {
    teardown = installErrorCapture();
    for (let i = 0; i < 30; i++) console.error(`failure ${i}`);
    const texts = getCapturedErrors().map((e) => e.text);
    expect(texts).toHaveLength(25);
    expect(texts[0]).toBe('failure 5');
    expect(texts[24]).toBe('failure 29');
  });

  it('announces a cut instead of ending mid-stack', () => {
    // ✂️ A stack that just stops reads as a stack that ended there, and sends
    // whoever reads it looking at the wrong function.
    teardown = installErrorCapture();
    console.error('x'.repeat(5000));
    const text = getCapturedErrors()[0]!.text;
    expect(text.length).toBeLessThanOrEqual(2000);
    expect(text).toContain('[cut here, the entry was longer]');
  });

  it('catches an uncaught error and a rejected promise', () => {
    teardown = installErrorCapture();
    window.dispatchEvent(new ErrorEvent('error', {
      message: 'boom', filename: 'app.js', lineno: 12, colno: 3,
    }));
    window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: 'no vault' }));

    const texts = getCapturedErrors().map((e) => e.text);
    expect(texts.some((t) => t.includes('boom') && t.includes('app.js:12:3'))).toBe(true);
    expect(texts.some((t) => t.includes('Unhandled rejection: no vault'))).toBe(true);
  });

  it('installs once, however many times it is called', () => {
    teardown = installErrorCapture();
    const second = installErrorCapture();
    console.error('one press, one entry');
    expect(getCapturedErrors()).toHaveLength(1);
    second();
  });

  it('hands out a copy, so a reader cannot rewrite history', () => {
    teardown = installErrorCapture();
    console.error('as it happened');
    getCapturedErrors()[0]!.text = 'as someone would prefer';
    expect(getCapturedErrors()[0]!.text).toBe('as it happened');
  });

  it('restores the original console when torn down', () => {
    const before = console.error;
    const stop = installErrorCapture();
    expect(console.error).not.toBe(before);
    stop();
    expect(console.error).toBe(before);
  });
});

describe('an INFO line printed on stderr by a wasm library (2026-10-01)', () => {
  it('goes to the journal as a note, never as an error', () => {
    (window.mnemo.logs.note as ReturnType<typeof vi.fn>).mockClear();
    teardown = installErrorCapture();
    console.error('INFO: Created TensorFlow Lite XNNPACK delegate for CPU.');
    expect(window.mnemo.logs.error).not.toHaveBeenCalled();
    expect(window.mnemo.logs.note).toHaveBeenCalledWith('INFO: Created TensorFlow Lite XNNPACK delegate for CPU.');
    expect(getCapturedErrors()).toEqual([]);
  });

  it('only a line that STARTS with « INFO: »: anything else stays an error', () => {
    teardown = installErrorCapture();
    console.error('[GESTURE ENGINE] camera failed. INFO: device busy');
    expect(window.mnemo.logs.error).toHaveBeenCalledTimes(1);
  });
});

describe('a format string is filled in, as the console prints it (2026-11-18)', () => {
  // React's own call, verbatim: the key and the component stack are ARGUMENTS.
  const FORMAT = 'Warning: Encountered two children with the same key, `%s`. Keys should be unique so that components maintain their identity across updates.%s';
  const STACK = '\n    at div\n    at FilmPage (http://localhost:5175/src/components/widgets/review/FilmPage.tsx:138:11)';

  it('puts the key where the message names it, and the stack right after the message', () => {
    teardown = installErrorCapture();
    console.error(FORMAT, 'rv_0mwfnnlrvoz5tx68', STACK);
    const text = getCapturedErrors()[0]!.text;
    // The journal used to keep « the same key, `%s` » and push the key to the
    // end of the line: 650 warnings in a week, none saying which key.
    expect(text).toContain('the same key, `rv_0mwfnnlrvoz5tx68`.');
    expect(text).not.toContain('%s');
    expect(text).toContain('across updates.\n    at div\n    at FilmPage');
    expect(window.mnemo.logs.error).toHaveBeenCalledWith(text);
  });

  it('reads %d, %i, %f, %o, drops a %c style, and keeps a literal %%', () => {
    expect(formatConsoleArgs(['%d of %i at %f', 3.9, '12', '0.5'])).toBe('3 of 12 at 0.5');
    expect(formatConsoleArgs(['got %o', { a: 1 }])).toBe('got {"a":1}');
    expect(formatConsoleArgs(['%cstyled%c plain', 'color: red', ''])).toBe('styled plain');
    expect(formatConsoleArgs(['100%% of %s', 'it'])).toBe('100% of it');
  });

  it('leaves a placeholder nobody filled, and appends what the format did not ask for', () => {
    expect(formatConsoleArgs(['%s then %s', 'one'])).toBe('one then %s');
    expect(formatConsoleArgs(['%s', 'one', 'two', new Error('three')])).toMatch(/^one two Error: three/);
  });

  it('never makes a value vanish: an accidental specifier leaves it where it was', () => {
    // A percent-encoded path holds a `%c` (é is %c3%a9) and DevTools would eat
    // the Error after it as a CSS style. This text is what a bug report carries.
    const eaten = formatConsoleArgs(['saved caf%c3%a9.png', new Error('boom')]);
    expect(eaten).toMatch(/^saved caf%c3%a9\.png Error: boom/);
    // `100%done` holds a `%d`: an Error is not a number.
    expect(formatConsoleArgs(['at 100%done', new Error('boom')])).toMatch(/^at 100%done Error: boom/);
    // `50%complete` holds a `%c` that is no encoded character: an Error is not a style.
    expect(formatConsoleArgs(['at 50%complete', new Error('boom')])).toMatch(/^at 50%complete Error: boom/);
    // And plain words are neither a style nor a number.
    expect(formatConsoleArgs(['caf%c3%a9.png', 'to disk'])).toBe('caf%c3%a9.png to disk');
    expect(formatConsoleArgs(['%d rows', 'many'])).toBe('%d rows many');
    expect(formatConsoleArgs(['%f', {}])).toBe('%f {}');
  });

  it('reads a percent-encoded character as text, even when the value after it could fill it', () => {
    // `%d0%bf` is « п ». The status code after it IS a number: `%d` took it,
    // and the journal read `/img/5000%bf.png`.
    expect(formatConsoleArgs(['GET /img/%d0%bf.png failed with', 500])).toBe('GET /img/%d0%bf.png failed with 500');
    // `%c3%a9` is « é », and the next argument does look like a style.
    expect(formatConsoleArgs(['saved caf%c3%a9.png', 'color: red'])).toBe('saved caf%c3%a9.png color: red');
    // The first byte of an emoji, at the start of a word.
    expect(formatConsoleArgs(['sent %f0%9f%98%80 in', 0.5])).toBe('sent %f0%9f%98%80 in 0.5');
  });

  it('still fills a specifier that only LOOKS like a byte: no continuation byte follows it', () => {
    // `%cE…`, `%dB`, `%d0`, `%db` are hex pairs too, and specifiers all the same.
    expect(formatConsoleArgs(['%cError: disk full', 'color: red'])).toBe('Error: disk full');
    expect(formatConsoleArgs(['level %dB', 30])).toBe('level 30B');
    expect(formatConsoleArgs(['%d0 ms', 12])).toBe('120 ms');
    expect(formatConsoleArgs(['size:%dbytes, took %dms', 512, 9])).toBe('size:512bytes, took 9ms');
  });

  it('changes nothing for a call that is not a format', () => {
    // No specifier, a first argument that is not a string, a bare percent.
    expect(formatConsoleArgs(['[MnemoHub] failed', 'ipc dead'])).toBe('[MnemoHub] failed ipc dead');
    expect(formatConsoleArgs([{ code: 7 }, '%s'])).toBe('{"code":7} %s');
    expect(formatConsoleArgs(['load at 50%', 'x'])).toBe('load at 50% x');
  });
});

