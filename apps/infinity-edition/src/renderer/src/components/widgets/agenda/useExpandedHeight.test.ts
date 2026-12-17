// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useExpandedHeight.test.ts — the observer follows the ELEMENT, not the first
 * render. Exercised against a capturing observer because the shared setup pins
 * `window.ResizeObserver` as a non-configurable mock that records nothing.
 */
import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useExpandedHeight } from './useExpandedHeight';

interface Rec { cb: ResizeObserverCallback; targets: Element[]; disconnected: boolean }

function capturing(): { Observer: typeof ResizeObserver; records: Rec[] } {
  const records: Rec[] = [];
  class Capturing {
    private rec: Rec;
    constructor(cb: ResizeObserverCallback) {
      this.rec = { cb, targets: [], disconnected: false };
      records.push(this.rec);
    }
    observe(el: Element): void { this.rec.targets.push(el); }
    unobserve(): void { /* unused */ }
    disconnect(): void { this.rec.disconnected = true; }
  }
  return { Observer: Capturing as unknown as typeof ResizeObserver, records };
}

function report(rec: Rec, height: number): void {
  act(() => {
    rec.cb([{ contentRect: { height } } as unknown as ResizeObserverEntry], rec as unknown as ResizeObserver);
  });
}

describe('useExpandedHeight', () => {
  it('observes nothing while there is no element, and starts compact', () => {
    const { Observer, records } = capturing();
    const { result } = renderHook(() => useExpandedHeight(null, 520, Observer));
    expect(result.current).toBe(false);
    expect(records).toHaveLength(0);
  });

  it('flips on the threshold of the element it was given', () => {
    const { Observer, records } = capturing();
    const el = document.createElement('div');
    const { result } = renderHook(() => useExpandedHeight(el, 520, Observer));
    expect(records).toHaveLength(1);
    expect(records[0]!.targets).toEqual([el]);
    report(records[0]!, 519);
    expect(result.current).toBe(false);
    report(records[0]!, 520);
    expect(result.current).toBe(true);
  });

  // 🪤 The defect: mounted with no element (far view), the element arriving
  // LATER must be observed — a `[]`-keyed effect never looked again.
  it('an element that arrives after the first render is observed', () => {
    const { Observer, records } = capturing();
    const { result, rerender } = renderHook(
      ({ el }: { el: HTMLElement | null }) => useExpandedHeight(el, 520, Observer),
      { initialProps: { el: null as HTMLElement | null } },
    );
    expect(records).toHaveLength(0);
    const el = document.createElement('div');
    rerender({ el });
    expect(records).toHaveLength(1);
    expect(records[0]!.targets).toEqual([el]);
    report(records[0]!, 600);
    expect(result.current).toBe(true);
  });

  it('a replaced element gets its own observer, and the old one is disconnected', () => {
    const { Observer, records } = capturing();
    const first = document.createElement('div');
    const second = document.createElement('div');
    const { result, rerender } = renderHook(
      ({ el }: { el: HTMLElement | null }) => useExpandedHeight(el, 520, Observer),
      { initialProps: { el: first as HTMLElement | null } },
    );
    rerender({ el: null });
    expect(records[0]!.disconnected).toBe(true);
    rerender({ el: second });
    expect(records).toHaveLength(2);
    expect(records[1]!.targets).toEqual([second]);
    expect(records[1]!.disconnected).toBe(false);
    report(records[1]!, 700);
    expect(result.current).toBe(true);
  });
});
