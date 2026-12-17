// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * alertDrag.test.ts — where a dragged alert lands: the day and hour read from
 * what lies under the pointer, and the instant that makes.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { dropInstant, dropTargetAt } from './alertDrag';

/** A stand-in for the page: `elementsFromPoint` answers with these, topmost first. */
function pageWith(...els: Element[]): Document {
  return { elementsFromPoint: () => els } as unknown as Document;
}

function column(date: string, kind: 'slot' | 'day', top = 100, height = 1440): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('data-agenda-drop', kind);
  el.setAttribute('data-date', date);
  el.getBoundingClientRect = () => ({ top, height, left: 0, width: 100, right: 100, bottom: top + height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
  document.body.appendChild(el);
  return el;
}

afterEach(() => { document.body.innerHTML = ''; });

describe('dropTargetAt', () => {
  it('reads the day and the minute under the pointer from a week column, on the quarter hour', () => {
    const col = column('2026-11-12', 'slot');
    // 1 px a minute: y = 100 + 14 h 37 → 14:30.
    expect(dropTargetAt(10, 100 + 14 * 60 + 37, pageWith(col))).toEqual({ dayKey: '2026-11-12', minute: 14 * 60 + 30 });
  });

  it('follows the displayed size of the column: half the height is half the day', () => {
    const col = column('2026-11-12', 'slot', 0, 720);
    expect(dropTargetAt(10, 360, pageWith(col))).toEqual({ dayKey: '2026-11-12', minute: 12 * 60 });
  });

  it('finds the column through what is drawn inside it, and never lands past the last quarter', () => {
    const col = column('2026-11-12', 'slot');
    const block = document.createElement('div');
    col.appendChild(block);
    expect(dropTargetAt(10, 100 + 1440, pageWith(block, col))).toEqual({ dayKey: '2026-11-12', minute: 23 * 60 + 45 });
  });

  it('a whole-day target gives the day and no hour', () => {
    expect(dropTargetAt(10, 10, pageWith(column('2026-11-20', 'day')))).toEqual({ dayKey: '2026-11-20', minute: null });
  });

  it('is not a drop anywhere else, nor on a day that cannot be read', () => {
    const stray = document.createElement('div');
    stray.setAttribute('data-date', '2026-11-12');
    document.body.appendChild(stray);
    expect(dropTargetAt(10, 10, pageWith(stray))).toBeNull();
    expect(dropTargetAt(10, 10, pageWith(column('someday', 'day')))).toBeNull();
    expect(dropTargetAt(10, 10, pageWith())).toBeNull();
  });
});

describe('dropInstant', () => {
  const local = (d: number, h: number, mi: number) => new Date(2026, 10, d, h, mi, 0, 0).getTime();

  it('a slot is that day at that minute', () => {
    expect(dropInstant({ dayKey: '2026-11-12', minute: 14 * 60 + 30 }, local(9, 15, 0))).toBe(local(12, 14, 30));
  });

  it('a whole day keeps the hour the thing already had, or 09:00 when it had none', () => {
    expect(dropInstant({ dayKey: '2026-11-20', minute: null }, local(9, 15, 0))).toBe(local(20, 15, 0));
    expect(dropInstant({ dayKey: '2026-11-20', minute: null }, null)).toBe(local(20, 9, 0));
  });

  it('refuses a day it cannot read', () => {
    expect(dropInstant({ dayKey: 'someday', minute: 0 }, null)).toBeNull();
  });
});
