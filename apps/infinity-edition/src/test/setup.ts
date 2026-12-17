// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * setup.ts — Global test setup for Vitest
 *
 * Provides complete mocks of:
 * - window.mnemo (Electron preload API — all 12 namespaces)
 * - framer-motion (animations disabled in tests)
 * - localStorage (in-memory implementation)
 *
 * IMPORTANT: Keep this file in sync with `preload/index.ts`.
 * When adding new IPC methods to the preload, add corresponding mocks here.
 *
 * @module test/setup
 */

import '@testing-library/jest-dom';
import { vi, afterAll, beforeEach } from 'vitest';
import { installHomeWriteGuard, takeHomeWriteAttempts } from './homeWriteGuard';
import { configureBrainPaths } from '@mnemosyne-workspace/brain';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acceptForTests as acceptOrbConsentForTests } from '../renderer/src/components/shell/voice/orbConsentModel';
import { buildMockMnemo } from '../renderer/src/preview/mockBridgeTable';

// ── No test writes into the real ~/.mnemosyne (homeWriteGuard.ts) ───────────
// The write is refused AND the file fails here: the code under test usually
// swallows the refusal, and a refusal nobody sees is a silent no-op.
installHomeWriteGuard();
afterAll(() => {
  const attempts = takeHomeWriteAttempts();
  if (attempts.length > 0) {
    throw new Error(`[homeWriteGuard] this test file tried to write the REAL ~/.mnemosyne ${attempts.length} time(s):\n  ${attempts.slice(0, 5).join('\n  ')}`);
  }
});

// ── The brain package writes into a scratch folder (doc 255 lot 1) ───────────
// The call journal moved to @mnemosyne-workspace/brain, which takes its data
// directory from configureBrainPaths instead of importing ../paths. A test that
// mocks ../paths no longer steers it, so without this it would fall back to the
// real ~/.mnemosyne. The real main/paths.ts, when a test loads it, re-points the
// brain at its own resolvers, exactly as the app does.
// Created on first use only: most test files never reach the brain's disk.
let brainScratch: string | null = null;
configureBrainPaths({ dataDir: () => (brainScratch ??= mkdtempSync(join(tmpdir(), 'mnemo-brain-test-'))) });

// ── The REST gateway's HMAC secret lives in a scratch file ───────────────────
// mnemosync-ipc creates ~/.mnemosyne/gateway-secret.key on first use. On a
// machine that already has one the tests silently read the person's real
// secret; on a fresh one (the Linux release clone) they write it and the guard
// above fails the file. A test that sets its own path or env secret still wins.
process.env.MNEMO_GATEWAY_SECRET_FILE ??= join(tmpdir(), `mnemo-test-gateway-secret-${process.pid}.key`);

// ── Mock window.mnemo (complete preload API surface) ─────────────────────────

export const mockMnemo: Record<string, any> = buildMockMnemo((impl) => vi.fn(impl));

// DOM-environment mocks below are skipped for main-process test files that opt
// into `// @vitest-environment node` (no window there, and none of them apply).
const hasDom = typeof window !== 'undefined';

if (hasDom) {
  Object.defineProperty(window, 'mnemo', {
    value: mockMnemo,
    writable: true,
    configurable: true,
  });

  // The founder bridge's mock lives in the founder folder (open interface prep,
  // lot 4): found by a glob, absent from the public interface's setup.
  const founderMock = Object.values(import.meta.glob<{ mockMnemoFounder: Record<string, unknown> }>(
    '../renderer/src/founder/founderMock.ts',
    { eager: true },
  ))[0]?.mockMnemoFounder;
  if (founderMock) {
    Object.defineProperty(window, 'mnemoFounder', {
      value: founderMock,
      writable: true,
      configurable: true,
    });
  }

  /**
   * Testing Library's async utilities run on their OWN clock, and its default is
   * ONE SECOND of wall time. `testTimeout: 15_000` above does not govern it, and
   * nothing configured it — so a `waitFor` gave up after a second on a loaded
   * machine while the test it belonged to still had fourteen seconds left.
   *
   * Measured 2026-09-04: **853 of this suite's 902 `waitFor`/`findBy` calls, in
   * 107 files, carry no budget of their own** (94 %). Two consecutive runs of the
   * same commit gave 7 failures then 0 with identical totals — the load, not the
   * documented file collision.
   *
   * 🪤 The objection this was parked on ("a test that really hangs then takes
   * five times longer to fail") does not survive the arithmetic: `testTimeout`
   * still kills the test at 15 s, so the worst case is four extra seconds on a
   * call that was never going to pass anyway.
   *
   * 🚨 Inside `hasDom`, and imported DYNAMICALLY, on purpose. Loading it at the
   * top of this file made all 287 main-process files pull in the React testing
   * stack they will never use: measured 57 s → 92 s on `vitest run src/main`
   * alone, +61 % for a setting none of them can reach.
   *
   * 🪤 Not `@testing-library/dom`, where `configure` actually lives: pnpm keeps
   * it as a transitive dependency and Vite refuses to resolve it from here.
   * Reaching it through the declared package costs nothing extra — this line
   * only runs where that package was going to be loaded anyway.
   *
   * ⚠️ Does NOT cover the second mechanism found the same day — a spy reset
   * landing inside a mount whose background work has not settled. Nothing global
   * fixes that one; see H4 in QUALITY_SWEEP_DECISIONS.md.
   */
  const { configure } = await import('@testing-library/react');
  configure({ asyncUtilTimeout: 5000 });
}

// ── Mock framer-motion (no animations in tests) ──────────────────────────────
vi.mock('framer-motion', async () => {
  const React = await import('react');

  const MotionDiv = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
    ({ children, ...props }, ref) => React.createElement('div', { ...props, ref }, children)
  );
  MotionDiv.displayName = 'motion.div';

  const MotionSpan = React.forwardRef<HTMLSpanElement, React.HTMLAttributes<HTMLSpanElement>>(
    ({ children, ...props }, ref) => React.createElement('span', { ...props, ref }, children)
  );
  MotionSpan.displayName = 'motion.span';

  // SVG tags need their REAL tag name: rendering a <circle> as a <div> puts a
  // block element inside an <svg>, which jsdom accepts and a browser does not.
  const MotionCircle = React.forwardRef<SVGCircleElement, React.SVGAttributes<SVGCircleElement>>(
    ({ children, ...props }, ref) => React.createElement('circle', { ...props, ref }, children)
  );
  MotionCircle.displayName = 'motion.circle';

  /** The smallest thing that is honestly a MotionValue: a value plus listeners. */
  function motionValue(initial: number) {
    let current = initial;
    const listeners = new Set<(v: number) => void>();
    return {
      get: () => current,
      set: (v: number) => {
        if (Object.is(v, current)) return;
        current = v;
        for (const l of [...listeners]) l(v);
      },
      on: (event: string, cb: (v: number) => void) => {
        if (event !== 'change') return () => {};
        listeners.add(cb);
        return () => { listeners.delete(cb); };
      },
      /** Legacy alias some call sites still use. */
      onChange: (cb: (v: number) => void) => {
        listeners.add(cb);
        return () => { listeners.delete(cb); };
      },
      getVelocity: () => 0,
      destroy: () => { listeners.clear(); },
    };
  }

  return {
    // Every tag the app actually reaches for. `aside` was missing while two
    // components used it, and the failure is not a bad render: the tag is
    // `undefined`, React throws "Element type is invalid", and the whole
    // component tree refuses to mount. Keep this in step with the codebase
    // (`grep -o '<motion\.[a-z]*'`).
    motion: {
      div: MotionDiv, span: MotionSpan, p: MotionDiv, button: MotionDiv, aside: MotionDiv,
      circle: MotionCircle,
    },
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
    // The pass-through above never keeps a leaving child: everything drawn is
    // present. A test about exits unmocks framer-motion (PluginWidget.reopen).
    useIsPresent: () => true,
    useAnimation: () => ({ start: vi.fn(), stop: vi.fn() }),
    useReducedMotion: () => false,

    // 🚨 A REAL (tiny) motion value, not an inert stub. The previous mock had a
    // `set` that did nothing and no `on` at all, so anything driven by a motion
    // value was untestable: the canvas's pan, zoom and the readouts that follow
    // them all read back their initial value forever. Components legitimately
    // subscribe with `.on('change')` and keep React state from it — that IS
    // observable in jsdom, unlike a motion value written straight into `style`.
    motionValue,
    useMotionValue: (initial: number) => {
      // Stable across renders, exactly like the real hook.
      const ref = React.useRef<ReturnType<typeof motionValue> | null>(null);
      if (!ref.current) ref.current = motionValue(initial);
      return ref.current;
    },
    useMotionValueEvent: (
      value: ReturnType<typeof motionValue>,
      event: string,
      cb: (v: number) => void,
    ) => {
      React.useEffect(() => (event === 'change' ? value.on('change', cb) : undefined));
    },
    // Tests must not wait on a tween: land on the target and report done.
    animate: (from: unknown, to: number, opts?: { onUpdate?: (v: number) => void; onComplete?: () => void }) => {
      if (from && typeof (from as { set?: unknown }).set === 'function') {
        (from as { set: (v: number) => void }).set(to);
      }
      opts?.onUpdate?.(to);
      opts?.onComplete?.();
      return { stop: vi.fn(), then: (r: () => void) => { r(); return Promise.resolve(); } };
    },
    useSpring: (val: number) => ({
      get: () => val,
      set: vi.fn(),
    }),
    useTransform: (_val: unknown, _range: unknown, _output: unknown) => ({
      get: () => 0,
      set: vi.fn(),
    }),
  };
});

// ── localStorage mock (in-memory) ────────────────────────────────────────────
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => { store[key] = value; },
    removeItem: (key: string) => { delete store[key]; },
    clear: () => { store = {}; },
    get length() { return Object.keys(store).length; },
    key: (i: number) => Object.keys(store)[i] ?? null,
  };
})();

if (hasDom) Object.defineProperty(window, 'localStorage', { value: localStorageMock });

// [DOC-184] Every test runs as an install whose person accepted the orb's text;
// the consent's own tests start with forgetSessionConsent(). Held by the model's
// session state, not by localStorage, which many tests clear.
beforeEach(() => { acceptOrbConsentForTests(); });

// ── ResizeObserver mock ──────────────────────────────────────────────────────
class ResizeObserverMock {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}
// Configurable: a test that must REPORT a size swaps in an observer that keeps its callback.
if (hasDom) Object.defineProperty(window, 'ResizeObserver', { value: ResizeObserverMock, configurable: true });

// ── MutationObserver mock ────────────────────────────────────────────────────
class MutationObserverMock {
  observe = vi.fn();
  disconnect = vi.fn();
  takeRecords = vi.fn().mockReturnValue([]);
}
if (hasDom) Object.defineProperty(window, 'MutationObserver', { value: MutationObserverMock });

// ── Canvas context mock (for NeuralGraph) ────────────────────────────────────
if (hasDom) HTMLCanvasElement.prototype.getContext = vi.fn().mockReturnValue({
  clearRect: vi.fn(),
  fillRect: vi.fn(),
  // handDraw's prepareCanvas (the hand overlay and the gesture studio).
  setTransform: vi.fn(),
  // strokeRect / rect / clip are the atlas frame's (plot outlines and the
  // clipped title strip); a missing method here throws inside a rAF callback,
  // which is the least readable place a test can fail.
  strokeRect: vi.fn(),
  rect: vi.fn(),
  clip: vi.fn(),
  quadraticCurveTo: vi.fn(),
  beginPath: vi.fn(),
  arc: vi.fn(),
  fill: vi.fn(),
  stroke: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  closePath: vi.fn(),
  setLineDash: vi.fn(),
  measureText: vi.fn().mockReturnValue({ width: 50 }),
  fillText: vi.fn(),
  save: vi.fn(),
  restore: vi.fn(),
  roundRect: vi.fn(),
  // The constellation's star pilot: the ship (translate / rotate), the
  // minimap's cached image (drawImage) and the vault names' rim (strokeText).
  drawImage: vi.fn(),
  translate: vi.fn(),
  rotate: vi.fn(),
  strokeText: vi.fn(),
  // The arcade's isometric relief.
  transform: vi.fn(),
  // The light behind the voice orb (OrbAura): its glow sprites and flame
  // layers are radial gradients, and it blends additively.
  createRadialGradient: vi.fn().mockReturnValue({ addColorStop: vi.fn() }),
  createLinearGradient: vi.fn().mockReturnValue({ addColorStop: vi.fn() }),
  globalAlpha: 1,
  globalCompositeOperation: 'source-over',
  lineCap: 'butt',
  fillStyle: '',
  strokeStyle: '',
  lineWidth: 1,
  font: '',
  textAlign: 'start',
});
