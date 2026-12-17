// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageGalleryWidget's `createAndIndex` (the one-shot « add an image folder »,
 * doc 86 §13), pinned before it is split (CONVENTIONS §4.3).
 *
 * Driven through the widget: the folder picked, the vault named, « Create and
 * index » pressed, on a scripted main (Theia status, enabling, vault config,
 * creation, DocWatch target, rollback, the gallery census), then the 10 s
 * census poll played on fake timers. After every step it records the ordered
 * journal (bridge calls with their arguments, vault-tree events, console
 * lines) and what the add panel and the pending pills show.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent, cleanup } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice } from '../../testing/goldenKit';

const h = vi.hoisted(() => ({ j: [] as unknown[][] }));
const rec = (...e: unknown[]) => { h.j.push(e); };

vi.mock('./WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('../ui/EngineSetupPanel', () => ({
  default: ({ onAllReady }: { onAllReady?: () => void }) => (
    <button data-testid="engine-ready" onClick={() => onAllReady?.()}>engine setup</button>
  ),
}));
vi.mock('../../lib/vaultEvents', () => ({
  emitVaultTreeChanged: (d: unknown) => { h.j.push(['emitVaultTreeChanged', d]); },
}));

class IOStub {
  observe(): void {}
  disconnect(): void {}
  unobserve(): void {}
}
(globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = IOStub;

import ImageGalleryWidget from './ImageGalleryWidget';

type Answer = unknown | { throws: unknown };
let answers: Record<string, unknown[]> = {};

function answer(channel: string): Promise<unknown> {
  const list = answers[channel] ?? [];
  const a = (list.length > 1 ? list.shift() : list[0]) as Answer;
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}

// ── The script ────────────────────────────────────────────────────────────────
const READY = { success: true, data: { engineReady: true, modelReady: true, config: { enabled: true } } };
const OFF = { success: true, data: { engineReady: true, modelReady: true, config: { enabled: false } } };
const CREATED = { success: true, manifest: { absolutePath: 'C:/ws/Holidays' } };
const census = (...v: Array<[string, string]>) => ({ success: true, data: { vaults: v.map(([workspaceId, name]) => ({ workspaceId, name, count: 1 })) } });
const BEFORE = census(['old', 'Holidays']);

const shell = {
  x: 0, y: 0, w: 760, h: 600, zIndex: 1,
  onClose: () => undefined, onFocus: () => undefined, onMove: () => undefined, onResize: () => undefined,
} as unknown as Parameters<typeof ImageGalleryWidget>[0];

type Step = { label: string; run: (c: HTMLElement) => unknown } | { label: string; unmount: true };
interface Scenario { name: string; set?: () => void; steps: Step[] }
const S = (label: string, run: (c: HTMLElement) => unknown): Step => ({ label, run });
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const UNMOUNT: Step = { label: 'unmount', unmount: true };
const addButton = (c: HTMLElement) => c.querySelector('button[title="Image folder"]') as HTMLElement;
const nameInput = (c: HTMLElement) => c.querySelector('input[placeholder="Vault name"]') as HTMLInputElement | null;
const createButton = (c: HTMLElement) => Array.from(c.querySelectorAll('button')).find(b => b.textContent?.includes('Create and index')) as HTMLElement | undefined;
const PICK = S('pick a folder', (c) => { fireEvent.click(addButton(c)); });
const name = (v: string): Step => S(`name ${JSON.stringify(v)}`, (c) => { fireEvent.change(nameInput(c)!, { target: { value: v } }); });
const CREATE = S('create', (c) => { fireEvent.click(createButton(c)!); });
const ENTER = S('enter', (c) => { fireEvent.keyDown(nameInput(c)!, { key: 'Enter' }); });

const SCENARIOS: Scenario[] = [
  { name: 'a blank name does nothing, by Enter or the button', steps: [PICK, name('   '), ENTER, CREATE] },
  {
    name: 'the engine status: refused, refused silently, thrown, not ready, then ready through the setup panel',
    set: () => { answers['status'] = [{ success: false, error: 'NO_ENGINE' }, { success: false }, { throws: new Error('bridge') }, { success: true, data: { engineReady: false, modelReady: true, config: { enabled: true } } }, READY]; },
    steps: [PICK, CREATE, CREATE, CREATE, CREATE, S('engine ready', (c) => { fireEvent.click(c.querySelector('[data-testid="engine-ready"]')!); }), ENTER],
  },
  {
    name: 'images switched off: switched on; a refusal to switch on is said',
    set: () => { answers['status'] = [OFF]; answers['setEnabled'] = [{ success: false, error: 'NO_MODEL' }, { success: false }, { success: true }]; answers['create'] = [{ success: false }]; },
    steps: [PICK, CREATE, CREATE, CREATE],
  },
  {
    name: 'no workspace root, then the vault refused, then created without a path',
    set: () => { answers['config'] = [{}, null, { rootPath: 'C:/ws' }]; answers['create'] = [{ success: false, error: 'EXISTS' }, { success: true }, { success: false }]; },
    steps: [PICK, CREATE, CREATE, CREATE, CREATE, CREATE],
  },
  {
    name: 'the folder already watched: the new vault rolled back; a rollback that fails; another refusal',
    set: () => {
      answers['docwatch'] = [{ success: false, error: 'TARGET_OVERLAP' }, { success: false, error: 'TARGET_OVERLAP' }, { success: false, error: 'BAD_PATH' }, { success: false }];
      answers['delete'] = [{ success: true }, { throws: new Error('locked') }, { success: true }];
    },
    steps: [PICK, name('Holidays'), CREATE, CREATE, CREATE, CREATE],
  },
  {
    name: 'created: pending pill, the census polled until the new vault (not the same-name old one) is counted',
    set: () => { answers['vaults'] = [BEFORE, BEFORE, { throws: new Error('census down') }, { success: false }, census(['old', 'Holidays'], ['new', 'Holidays'])]; },
    steps: [PICK, name(' Holidays '), CREATE, tick(10_000), tick(10_000), tick(10_000), tick(10_000), tick(10_000)],
  },
  {
    name: 'created under a new name, never counted: a pending pill, then after 18 polls it says it is still working',
    set: () => { answers['vaults'] = [BEFORE]; },
    steps: [PICK, name('Summer'), CREATE, tick(10_000), tick(160_000), tick(10_000), tick(10_000)],
  },
  {
    name: 'a second folder added while the first one is still polled replaces its poll',
    set: () => { answers['vaults'] = [BEFORE]; answers['pick'] = ['D:/Pics/Holidays', 'E:/Scans']; },
    steps: [PICK, name('Holidays'), CREATE, tick(10_000), S('close the panel', (c) => { fireEvent.click(addButton(c)); }), PICK, CREATE, tick(10_000), tick(10_000)],
  },
  {
    name: 'closed while the census is polled',
    set: () => { answers['vaults'] = [BEFORE]; },
    steps: [PICK, name('Holidays'), CREATE, tick(10_000), UNMOUNT, tick(30_000)],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
function bridge(): Record<string, unknown> {
  const m = window.mnemo as unknown as Record<string, Record<string, unknown>>;
  return {
    theia: {
      ...m['theia'],
      status: () => { rec('theia.status'); return answer('status'); },
      setEnabled: (on: boolean) => { rec('theia.setEnabled', on); return answer('setEnabled'); },
      galleryVaults: () => { rec('theia.galleryVaults'); return answer('vaults'); },
      galleryImages: (q: Record<string, unknown>) => { rec('theia.galleryImages', q['workspaceId']); return Promise.resolve({ success: true, data: { images: [], total: 0 } }); },
    },
    vault: {
      ...m['vault'],
      getConfig: () => { rec('vault.getConfig'); return answer('config'); },
      create: (q: unknown) => { rec('vault.create', q); return answer('create'); },
      setDocWatch: (p: string, w: unknown) => { rec('vault.setDocWatch', p, w); return answer('docwatch'); },
      delete: (q: unknown) => { rec('vault.delete', q); return answer('delete'); },
    },
    dialog: { ...m['dialog'], selectFolder: () => { rec('dialog.selectFolder'); return answer('pick'); } },
  };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 60; i++) await Promise.resolve();
}

function view(c: HTMLElement): unknown {
  const folder = c.querySelector('span[style*="direction: rtl"]');
  const panel = folder?.parentElement?.parentElement ?? null;
  return {
    panel: panel ? panel.textContent : null,
    name: nameInput(c)?.value ?? null,
    createDisabled: createButton(c) ? (createButton(c) as HTMLButtonElement).disabled : null,
    // The newborn pills (« Incoming, ingesting… »), not counted by the census yet.
    pending: Array.from(c.querySelectorAll('span[title="Incoming, ingesting…"]')).map(e => e.textContent?.trim()),
  };
}

const saved: Record<string, unknown> = {};

async function play(s: Scenario): Promise<unknown> {
  vi.setSystemTime(new Date('2026-12-11T09:00:00Z'));
  h.j.length = 0;
  localStorage.clear();
  answers = {
    status: [READY], setEnabled: [{ success: true }], config: [{ rootPath: 'C:/ws' }], create: [CREATED],
    docwatch: [{ success: true }], delete: [{ success: true }], vaults: [BEFORE], pick: ['D:/Pics/Holidays'],
  };
  s.set?.();
  Object.assign(window.mnemo as unknown as Record<string, unknown>, bridge());
  const out: unknown[] = [];
  const r = render(<ImageGalleryWidget {...shell} />);
  await act(async () => { await settle(); });
  let mounted = true;
  out.push({ step: 'mount', view: view(r.container), journal: h.j.splice(0) });
  for (const step of s.steps) {
    if ('unmount' in step) {
      r.unmount();
      mounted = false;
      await act(async () => { await settle(); });
    } else {
      await act(async () => {
        await step.run(r.container);
        await settle();
      });
    }
    out.push(mounted ? { step: step.label, view: view(r.container), journal: h.j.splice(0) } : { step: step.label, journal: h.j.splice(0) });
  }
  if (mounted) r.unmount();
  cleanup();
  return out;
}

const GOLDEN = join(__dirname, 'ImageGalleryWidget.createAndIndex.golden.json');

describe('ImageGalleryWidget.createAndIndex, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-11T09:00:00Z') });
    const m = window.mnemo as unknown as Record<string, unknown>;
    for (const k of ['theia', 'vault', 'dialog']) saved[k] = m[k];
  });
  afterEach(() => {
    vi.useRealTimers();
    Object.assign(window.mnemo as unknown as Record<string, unknown>, saved);
  });

  it('every scripted folder add does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      // Only these two spies are put back: restoreAllMocks would also strip the
      // setup's mocked listeners (onIndexed, onAllMounted) of their return value.
      const warn = vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      const error = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { rec('console.error', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      try {
        return await play(s);
      } finally {
        warn.mockRestore();
        error.mockRestore();
      }
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
