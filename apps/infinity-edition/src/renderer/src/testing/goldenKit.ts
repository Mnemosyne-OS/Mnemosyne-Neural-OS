// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * goldenKit — the shared pieces of the renderer's golden references
 * (CONVENTIONS §4.3: a monolith is pinned by its unmodified code before it is
 * split, and the split must replay the reference exactly).
 *
 * - `recordingContext()`: a 2D context that paints nothing and writes every
 *   method call and every property set into one ordered journal. For a
 *   painter, that journal IS the reference: swapping two draw calls changes it.
 * - `plain()`: a value made JSON-stable (floats rounded to 6 decimals, Maps and
 *   Sets as arrays, functions dropped, NaN and infinities spelled out).
 * - `checkGolden()`: writes the reference under `MNEMO_WRITE_GOLDEN=1`, else
 *   compares every scenario against it.
 *
 * Test-only: imported by `*.golden.test.ts` files, never by the app.
 */
import { expect } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const round = (_k: string, v: unknown): unknown => {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : String(v);
  if (v instanceof Set) return [...v];
  if (v instanceof Map) return [...v.entries()];
  if (typeof v === 'function') return undefined;
  if (typeof v === 'bigint') return `${v}n`;
  return v;
};

/** A JSON-stable copy of a value: what a golden file records. */
export function plain(v: unknown): unknown {
  return v === undefined ? null : JSON.parse(JSON.stringify(v, round));
}

/** The canvas methods a recording context answers (everything else is a property). */
const METHODS = new Set([
  'arc', 'arcTo', 'beginPath', 'bezierCurveTo', 'clearRect', 'clip', 'closePath', 'createConicGradient',
  'createImageData', 'createLinearGradient', 'createPattern', 'createRadialGradient', 'drawFocusIfNeeded',
  'drawImage', 'ellipse', 'fill', 'fillRect', 'fillText', 'getContextAttributes', 'getImageData',
  'getLineDash', 'getTransform', 'isContextLost', 'isPointInPath', 'isPointInStroke', 'lineTo',
  'measureText', 'moveTo', 'putImageData', 'quadraticCurveTo', 'rect', 'reset', 'resetTransform',
  'restore', 'rotate', 'roundRect', 'save', 'scale', 'setLineDash', 'setTransform', 'stroke',
  'strokeRect', 'strokeText', 'transform', 'translate',
]);

/** What an untouched context reads back for a property nobody set. */
const DEFAULTS: Record<string, unknown> = {
  fillStyle: '#000000', strokeStyle: '#000000', lineWidth: 1, globalAlpha: 1, font: '10px sans-serif',
  textAlign: 'start', textBaseline: 'alphabetic', lineCap: 'butt', lineJoin: 'miter', shadowBlur: 0,
  shadowColor: 'rgba(0, 0, 0, 0)', shadowOffsetX: 0, shadowOffsetY: 0, globalCompositeOperation: 'source-over',
  lineDashOffset: 0, miterLimit: 10, imageSmoothingEnabled: true, filter: 'none',
};

export interface RecordingContext {
  /** Pass this where a `CanvasRenderingContext2D` is expected. */
  ctx: CanvasRenderingContext2D;
  /** Every call and property set, in order: `[op, ...args]`. */
  journal: unknown[][];
}

/**
 * A 2D context that journals instead of painting.
 *
 * Gradients and patterns come back as small recorders named `gradient#n`
 * (their `addColorStop` calls go into the same journal); setting one as a
 * style records its name. `measureText` answers 6 px per character, so a
 * layout that measures text stays deterministic.
 */
export function recordingContext(canvas: { width: number; height: number } = { width: 800, height: 600 }): RecordingContext {
  const journal: unknown[][] = [];
  const state: Record<string, unknown> = { canvas };
  let made = 0;
  const named = (v: unknown): unknown =>
    v && typeof v === 'object' && '__golden' in (v as object) ? (v as { __golden: string }).__golden : plain(v);
  const makeGradient = (kind: string) => {
    const name = `${kind}#${++made}`;
    return {
      __golden: name,
      addColorStop: (offset: number, color: string) => { journal.push([`${name}.addColorStop`, plain(offset), color]); },
    };
  };
  const answer = (op: string, args: unknown[]): unknown => {
    switch (op) {
      case 'createLinearGradient': case 'createRadialGradient': case 'createConicGradient':
        return makeGradient('gradient');
      case 'createPattern':
        return makeGradient('pattern');
      case 'measureText': {
        const text = String(args[0] ?? '');
        return { width: text.length * 6, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 };
      }
      case 'getImageData': case 'createImageData': {
        const w = Number(args[op === 'getImageData' ? 2 : 0]) || 1;
        const h = Number(args[op === 'getImageData' ? 3 : 1]) || 1;
        return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
      }
      case 'getTransform':
        return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
      case 'getLineDash':
        return [];
      case 'isPointInPath': case 'isPointInStroke': case 'isContextLost':
        return false;
      default:
        return undefined;
    }
  };
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (typeof prop !== 'string') return undefined;
      if (METHODS.has(prop)) {
        return (...args: unknown[]) => {
          journal.push([prop, ...args.map(named)]);
          return answer(prop, args);
        };
      }
      return prop in target ? target[prop] : DEFAULTS[prop];
    },
    set(target, prop, value) {
      if (typeof prop !== 'string') return false;
      journal.push(['set', prop, named(value)]);
      target[prop] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, journal };
}

/**
 * Compares one record per scenario against the golden file, or writes the file
 * under `MNEMO_WRITE_GOLDEN=1` (only ever on the unsplit code).
 */
export function checkGolden(file: string, record: Record<string, unknown>): void {
  if (process.env['MNEMO_WRITE_GOLDEN'] === '1') {
    writeFileSync(file, `${JSON.stringify(record, null, 1)}\n`);
    return;
  }
  expect(existsSync(file), 'no reference: generate it with MNEMO_WRITE_GOLDEN=1 on the unsplit code').toBe(true);
  const golden = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  expect(Object.keys(record)).toEqual(Object.keys(golden));
  for (const name of Object.keys(record)) expect(record[name], name).toEqual(golden[name]);
}

/** Plays each scenario twice (a reference that is not deterministic fails first) and returns the record. */
export async function playTwice<S extends { name: string }>(
  scenarios: readonly S[],
  play: (s: S) => unknown | Promise<unknown>,
): Promise<Record<string, unknown>> {
  const record: Record<string, unknown> = {};
  for (const s of scenarios) {
    const first = plain(await play(s));
    expect(plain(await play(s)), `${s.name} is not deterministic`).toEqual(first);
    if (s.name in record) throw new Error(`two scenarios named "${s.name}"`);
    record[s.name] = first;
  }
  return record;
}
