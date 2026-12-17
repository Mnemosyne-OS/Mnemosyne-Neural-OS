// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OcrSettings.engineRow, pinned before it is split (CONVENTIONS §4.3).
 *
 * The page is rendered with engines that light every part of a row: ready
 * and active, ready and not active (with an update waiting), active but not
 * installed, a machine that cannot run it, CPU and GPU, every blurb, one
 * installing (a known stage, no stage, a stage the page does not know, and an
 * install over a ready engine). Then the rows are clicked: a ready one, one
 * not installed, an install button, the installing one's button, a remove
 * button once (armed). Recorded: the page's HTML after each step, and every
 * call made to `window.mnemo.ocr`, in order.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach } from 'vitest';
import { join } from 'node:path';
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react';
import { checkGolden, playTwice } from '../../../testing/goldenKit';
import { setLang } from '../../../i18n/useI18n';

vi.mock('./OcrCompareCard', () => ({ OcrCompareCard: () => null }));
vi.mock('./VisionReaderCard', () => ({ VisionReaderCard: () => null }));
vi.mock('../EngineUpdateNotice', () => ({
  EngineUpdateNotice: (p: { update: unknown; onUpdate: () => void }) => (
    <button type="button" data-update={JSON.stringify(p.update ?? null)} onClick={p.onUpdate}>update</button>
  ),
}));

import OcrSettings from './OcrSettings';

type Fn = ReturnType<typeof vi.fn>;
const ocr = () => window.mnemo.ocr as unknown as Record<'engines' | 'status' | 'setActive' | 'deleteEngine' | 'installState' | 'onDownloadProgress' | 'download', Fn>;

interface Engine { id: string; label: string; gpu: boolean; blurb?: 'light' | 'heavy' | 'glm' | 'lighton'; available?: boolean; reason?: 'PLATFORM' }

const ENGINES: Engine[] = [
  { id: 'rapidocr', label: 'RapidOCR', gpu: false },
  { id: 'mineru', label: 'MinerU', gpu: true },
  { id: 'glm', label: 'GLM-OCR', gpu: true, blurb: 'glm', available: false, reason: 'PLATFORM' },
  { id: 'lighton', label: 'LightOn', gpu: true, blurb: 'lighton', available: true },
  { id: 'paddle', label: 'Paddle', gpu: false, blurb: 'light' },
  { id: 'surya', label: 'Surya', gpu: false, blurb: 'heavy' },
];
const READY = new Set(['rapidocr', 'mineru', 'surya']);
const UPDATES: Record<string, unknown> = { mineru: { from: '1.2.0', to: '1.3.0' } };

interface Scenario { name: string; active: string; dl: { engine: string; pct?: number; stage?: string } | null }

const SCENARIOS: Scenario[] = [
  { name: 'installing with a known stage', active: 'rapidocr', dl: { engine: 'paddle', pct: 42, stage: 'pip' } },
  { name: 'installing with no stage nor percent', active: 'mineru', dl: { engine: 'lighton' } },
  { name: 'installing with a stage the page does not know', active: 'rapidocr', dl: { engine: 'paddle', pct: 7, stage: 'weird' } },
  { name: 'an install over a ready engine', active: 'rapidocr', dl: { engine: 'mineru', pct: 88, stage: 'models' } },
  { name: 'nothing installing, the active engine not installed', active: 'lighton', dl: null },
];

const journal: unknown[][] = [];

beforeEach(() => {
  setLang('en');
});

async function play(s: Scenario): Promise<unknown> {
  journal.length = 0;
  const logged = (name: string, answer: (...a: unknown[]) => unknown) => (...a: unknown[]) => { journal.push([name, ...a]); return answer(...a); };
  ocr().engines.mockImplementation(logged('engines', async () => ({ success: true, data: { engines: ENGINES, active: s.active, pendingPdfs: 0 } })));
  ocr().status.mockImplementation(logged('status', async (id) => ({ success: true, data: { ready: READY.has(id as string), update: UPDATES[id as string] ?? null } })));
  ocr().setActive.mockImplementation(logged('setActive', async () => ({ success: true })));
  ocr().deleteEngine.mockImplementation(logged('deleteEngine', async () => ({ success: true })));
  ocr().download.mockImplementation(logged('download', () => new Promise(() => {})));
  ocr().installState.mockImplementation(logged('installState', async () => ({ success: true, data: s.dl })));
  ocr().onDownloadProgress.mockImplementation(() => () => {});
  const { container } = render(<OcrSettings />);
  await waitFor(() => { if (!screen.queryAllByText('Surya').length) throw new Error('engines not loaded'); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const steps: Record<string, string> = { loaded: container.innerHTML };
  const step = async (name: string, el: Element | null | undefined) => {
    journal.push([`→ ${name}`]);
    if (el) fireEvent.click(el);
    else journal.push(['absent']);
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    steps[name] = container.innerHTML;
  };
  const rowOf = (label: string) => screen.getAllByText(label)[0]?.closest('div[style*="padding: 14px 16px"]');
  await step('click a ready row', rowOf('MinerU'));
  await step('click a row not installed', rowOf('Paddle'));
  const installs = [...container.querySelectorAll('button')].filter((b) => /Install/.test(b.textContent ?? ''));
  await step('install the first engine not installed', installs[0]);
  await step('remove armed', container.querySelector('[data-testid="ocr-remove-surya"]'));
  cleanup();
  return { steps, journal: JSON.parse(JSON.stringify(journal)) };
}

describe('OcrSettings.engineRow, pinned (golden)', () => {
  it('every engine row reads and acts exactly as before the split', async () => {
    checkGolden(join(__dirname, 'OcrSettings.engineRow.golden.json'), await playTwice(SCENARIOS, play));
  });
});
