// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The distant layout's job is to be readable AND honest at a glance: at this
 * size every value is the biggest thing on the widget, so an unmeasured counter
 * printed as 0 would be the most convincing lie the panel can tell.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import DevDiagnosticsFar from './DevDiagnosticsFar';
import type { LoadedRuntime } from './devDiagnosticsTypes';

/**
 * Identity translator: the test asserts on VALUES, not on locale wording. The
 * one exception is the error line, which carries a {error} placeholder in every
 * locale — an identity string there would hide the message the band exists for.
 */
const t = (key: string) => (key === 'devDiagnostics.error' ? 'Sampling failed: {error}' : key);

const runtime = (
  kind: LoadedRuntime['kind'],
  busy = false,
  extra: Partial<Pick<LoadedRuntime, 'approxBytes' | 'device'>> = {},
): LoadedRuntime => ({
  id: `${kind}-1`, kind, detail: null, busy, approxBytes: null, device: null, ...extra,
});

// jsdom never lays elements out, so clientWidth/clientHeight are stubbed
// directly on the prototype for the duration of a test — the same technique
// widgets elsewhere in this codebase use to exercise a ResizeObserver-driven
// layout without a real browser. Both the panel root and the metrics wrapper
// pick up the same stubbed numbers (there is no real nested layout in jsdom
// to tell them apart), which is fine for these tests: each one only cares
// about the density that number lands in, not the exact wrapper/panel split.
const stubBox = (width: number, height: number) => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: width });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: height });
};
afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight');
});

const base = {
  cpuPct: 41, memPct: 68, memLabel: '21 / 32 GB',
  gpuPct: 12, vramLabel: '3.1 / 8 GB', hasGpu: true,
  runtimes: [] as LoadedRuntime[] | null,
  docWatchActive: true, error: null as string | null, skin: 'bars' as const, t,
  memTotalBytes: 32 * 1024 ** 3, vramTotalBytes: 8 * 1024 ** 3,
};

describe('DevDiagnosticsFar', () => {
  it('shows the sampled percentages as big numbers', () => {
    render(<DevDiagnosticsFar {...base} />);
    expect(screen.getByText('41%')).toBeTruthy();
    expect(screen.getByText('68%')).toBeTruthy();
    expect(screen.getByText('21 / 32 GB')).toBeTruthy();
  });

  it('prints "—" rather than 0 for anything unsampled', () => {
    render(
      <DevDiagnosticsFar
        {...base}
        cpuPct={null}
        memPct={null}
        memLabel={null}
        gpuPct={null}
        vramLabel="—"
        runtimes={null}
      />,
    );
    // Three dashes: CPU, memory, GPU load. Plus the model count below.
    expect(screen.getAllByText('—').length).toBe(4);
    expect(screen.queryByText('0%')).toBeNull();
    expect(screen.queryByText('0')).toBeNull();
  });

  it('counts loaded models and groups repeats of one kind', () => {
    render(
      <DevDiagnosticsFar
        {...base}
        runtimes={[runtime('embed'), runtime('llm'), runtime('llm')]}
      />,
    );
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('×2')).toBeTruthy();
    // One chip per KIND, titled with its own label.
    expect(screen.getByTitle('devDiagnostics.runtime.kind.embed')).toBeTruthy();
    expect(screen.getByTitle('devDiagnostics.runtime.kind.llm')).toBeTruthy();
  });

  it('draws each kind of engine with its own glyph, not one glyph for all', () => {
    render(<DevDiagnosticsFar {...base} runtimes={[runtime('embed'), runtime('llm'), runtime('ocr')]} />);
    const glyph = (kind: string) => screen.getByTitle(`devDiagnostics.runtime.kind.${kind}`).querySelector('svg')?.getAttribute('class');
    expect(new Set([glyph('embed'), glyph('llm'), glyph('ocr')]).size).toBe(3);
  });

  it('says 0 models only once a list has come back', () => {
    render(<DevDiagnosticsFar {...base} runtimes={[]} />);
    expect(screen.getByText('0')).toBeTruthy();
  });

  it('marks a busy engine apart from an idle one', () => {
    render(<DevDiagnosticsFar {...base} runtimes={[runtime('tts-neural', true)]} />);
    expect(
      screen.getByTitle('devDiagnostics.runtime.kind.tts-neural · devDiagnostics.runtime.inUse'),
    ).toBeTruthy();
  });

  it('drops the GPU row on a machine that reports no card', () => {
    render(<DevDiagnosticsFar {...base} hasGpu={false} gpuPct={null} vramLabel="—" />);
    expect(screen.queryByText('devDiagnostics.gpu')).toBeNull();
  });

  it('surfaces a sampling error instead of a calm frozen face', () => {
    const { container } = render(<DevDiagnosticsFar {...base} error="ETIMEDOUT" />);
    expect(container.querySelector('[title*="ETIMEDOUT"]')).toBeTruthy();
  });

  it('names its glyphs for something other than an eye', () => {
    // A state carried only by a colour and a hover tooltip is a state half the
    // people using it cannot reach.
    render(<DevDiagnosticsFar {...base} runtimes={[runtime('embed')]} docWatchActive={false} />);
    expect(screen.getByRole('img', { name: 'devDiagnostics.runtime.kind.embed' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'devDiagnostics.disabled' })).toBeTruthy();
  });

  it('draws a dial next to each sampled number when the gauge skin is chosen', () => {
    render(<DevDiagnosticsFar {...base} skin="gauge" />);
    // CPU + memory + GPU, all sampled in `base`.
    expect(screen.getAllByTestId('racing-gauge').length).toBe(3);
  });

  it('bakes the metric name and the value into the dial itself, with no separate headline number', () => {
    render(<DevDiagnosticsFar {...base} skin="gauge" />);
    // The dial IS the read-out on this skin — value and short label both live
    // inside it as its accessible name, not as a standalone giant number.
    expect(screen.getByRole('img', { name: 'devDiagnostics.cpuShort 41%' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'devDiagnostics.memoryShort 68%' })).toBeTruthy();
    // The GB sub-line is real measured data, distinct from the dial — it stays.
    expect(screen.getByText('21 / 32 GB')).toBeTruthy();
  });

  it('keeps the plain icon for an unsampled value even on the gauge skin — a needle needs a value', () => {
    render(
      <DevDiagnosticsFar {...base} skin="gauge" cpuPct={null} memPct={null} gpuPct={null} vramLabel="—" />,
    );
    expect(screen.queryAllByTestId('racing-gauge').length).toBe(0);
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  describe('loaded-model weight (gauge skin)', () => {
    it('shows a weight gauge and its GB text once both the model size and a real capacity are known', () => {
      // 4 GiB LLM on the GPU, against an 8 GiB total VRAM → 50%.
      const bytes = 4 * 1024 ** 3;
      render(
        <DevDiagnosticsFar
          {...base}
          skin="gauge"
          runtimes={[runtime('llm', false, { approxBytes: bytes, device: 'cuda' })]}
        />,
      );
      // CPU + memory + GPU dials (3) + the weight dial (1).
      expect(screen.getAllByTestId('racing-gauge').length).toBe(4);
      expect(screen.getByText('4.00 GB')).toBeTruthy();
    });

    it('sums weight across repeats of the same kind', () => {
      const each = 1 * 1024 ** 3;
      render(
        <DevDiagnosticsFar
          {...base}
          skin="gauge"
          runtimes={[
            runtime('llm', false, { approxBytes: each, device: 'cpu' }),
            runtime('llm', false, { approxBytes: each, device: 'cpu' }),
          ]}
        />,
      );
      expect(screen.getByText('2.00 GB')).toBeTruthy();
    });

    it('shows nothing for weight when the size is unknown — never a fabricated figure', () => {
      render(
        <DevDiagnosticsFar {...base} skin="gauge" runtimes={[runtime('embed')]} />,
      );
      // Only the CPU/memory/GPU dials — no weight dial, no weight text.
      expect(screen.getAllByTestId('racing-gauge').length).toBe(3);
      expect(screen.queryByTitle('devDiagnostics.runtime.weight')).toBeNull();
    });

    it('shows the GB weight without a dial when the size is known but the matching capacity is not', () => {
      render(
        <DevDiagnosticsFar
          {...base}
          skin="gauge"
          vramTotalBytes={null}
          runtimes={[runtime('llm', false, { approxBytes: 2 * 1024 ** 3, device: 'cuda' })]}
        />,
      );
      // CPU + memory dials only (no GPU: base sets hasGpu true but with no
      // total VRAM the weight ratio, which needs VRAM here, is unmeasurable).
      expect(screen.getByText('2.00 GB')).toBeTruthy();
      expect(screen.getAllByTestId('racing-gauge').length).toBe(3);
    });

    it('never shows the weight block on the bars skin', () => {
      render(
        <DevDiagnosticsFar
          {...base}
          skin="bars"
          runtimes={[runtime('llm', false, { approxBytes: 4 * 1024 ** 3, device: 'cuda' })]}
        />,
      );
      expect(screen.queryByTitle('devDiagnostics.runtime.weight')).toBeNull();
    });
  });

  it('replaces a busy engine\'s glyph with a spinner instead of only tinting it', () => {
    render(<DevDiagnosticsFar {...base} runtimes={[runtime('tts-neural', true)]} />);
    // The busy chip's accessible name still says which engine — only the glyph changes.
    const busyChip = screen.getByTitle('devDiagnostics.runtime.kind.tts-neural · devDiagnostics.runtime.inUse');
    expect(busyChip.querySelector('svg')).toBeTruthy();
  });

  it('the spinner rides the global mnemo-spin keyframes — this file defines no `spin` of its own', () => {
    render(<DevDiagnosticsFar {...base} runtimes={[runtime('tts-neural', true), runtime('llm')]} />);
    const busyGlyph = screen
      .getByTitle('devDiagnostics.runtime.kind.tts-neural · devDiagnostics.runtime.inUse')
      .querySelector('svg') as SVGElement;
    // An inline `animation: spin …` only turned when some OTHER widget happened
    // to have injected a `@keyframes spin` into the document.
    expect(busyGlyph.classList.contains('mnemo-spin')).toBe(true);
    expect(busyGlyph.style.animation).toBe('');
    const idleGlyph = screen.getByTitle('devDiagnostics.runtime.kind.llm').querySelector('svg') as SVGElement;
    expect(idleGlyph.classList.contains('mnemo-spin')).toBe(false);
  });

  describe('wide layout (box.width >= box.height)', () => {
    it('stacks the CPU/RAM/GPU dials in a column by default (narrow/tall box)', () => {
      stubBox(300, 700);
      render(<DevDiagnosticsFar {...base} skin="gauge" />);
      expect(screen.getByTestId('diagnostics-far-metrics').style.flexDirection).toBe('column');
    });

    it('lines the dials up side by side once the box is wider than it is tall', () => {
      stubBox(900, 400);
      render(<DevDiagnosticsFar {...base} skin="gauge" />);
      expect(screen.getByTestId('diagnostics-far-metrics').style.flexDirection).toBe('row');
    });
  });

  /**
   * Field 2026-09-03: at a normal window the dials overlapped the tile below
   * them, and at a very short one the plain numbers did too — both skins
   * were computing their size from a fraction of the WHOLE panel rather than
   * the metrics wrapper's own measured space, so past a certain smallness
   * the forced-minimum content simply didn't fit. These tests pin the fix:
   * real measured space picks an explicit density, and each density drops
   * content rather than shrinking it below where it still fits.
   */
  describe('density degrades before it overlaps', () => {
    it('drops the sub GB line once the tile is snug but keeps the dial (gauge skin)', () => {
      // 3-way column split of a 270px-tall wrapper → 90px/tile: below the
      // 110px "roomy" floor, above the 68px "snug" one.
      stubBox(250, 270);
      render(<DevDiagnosticsFar {...base} skin="gauge" />);
      expect(screen.getAllByTestId('racing-gauge').length).toBe(3);
      expect(screen.queryByText('21 / 32 GB')).toBeNull();
    });

    it('falls back to a plain number once even a small dial would not fit (gauge skin)', () => {
      // Width < height so this stays in COLUMN mode (isWide requires
      // width ≥ height) — a 150px-tall wrapper split 3 ways is 50px/tile,
      // below the 68px "snug" floor.
      stubBox(100, 150);
      render(<DevDiagnosticsFar {...base} skin="gauge" />);
      expect(screen.queryAllByTestId('racing-gauge').length).toBe(0);
      expect(screen.getByText('41%')).toBeTruthy();
      expect(screen.getByText('68%')).toBeTruthy();
    });

    it('drops the sub line and the bar once the tile is snug but keeps the label (bars skin)', () => {
      // Column mode, 135px wrapper → 45px/tile: below the 60px "roomy"
      // floor, above the 36px "snug" one.
      stubBox(100, 135);
      render(<DevDiagnosticsFar {...base} skin="bars" />);
      expect(screen.getByText('devDiagnostics.cpuLoad')).toBeTruthy();
      expect(screen.queryByText('21 / 32 GB')).toBeNull();
    });

    it('drops the icon and the label once the tile is tight, keeping only the number (bars skin)', () => {
      // Column mode, 60px wrapper → 20px/tile, below the 36px "snug" floor.
      stubBox(40, 60);
      render(<DevDiagnosticsFar {...base} skin="bars" />);
      expect(screen.queryByText('devDiagnostics.cpuLoad')).toBeNull();
      expect(screen.getByText('41%')).toBeTruthy();
      expect(screen.getByText('68%')).toBeTruthy();
    });

    it('assumes room on the very first paint, before the wrapper has been measured', () => {
      // No stubBox call: clientWidth/clientHeight stay 0, same as a fresh mount.
      render(<DevDiagnosticsFar {...base} skin="gauge" />);
      expect(screen.getAllByTestId('racing-gauge').length).toBe(3);
    });
  });
});
