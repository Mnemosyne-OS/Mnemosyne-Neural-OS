// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * « Modèle » on the orb's ring, on a real list (doc 31 §14.16-§14.18).
 * Started as the cold logic review's probe (2026-11-08):
 * the inputs the first suite never gave the ring.
 *
 *  - a REAL list (5 ready chat GGUFs, one embedder, one chat model not
 *    ready) with a real config (local, lfm25-8b-a1b-q4).
 *  - an EMPTY list, an UNREADABLE config: greyed, with the reason.
 *  - a model change announced elsewhere: by the app (`mnemo:modelChanged`)
 *    and by main (Settings › Models, `model.onConfigChanged`): re-read.
 *  - a configured model the list cannot show (cloud, provider mnemo, credits
 *    off): the icon names it, « no row » is not « no model ».
 *  - a row's rate and balance in its tooltip; a failed switch said.
 *  - the called orb wears the icon right after the gear.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../voice/VoiceAssistant', () => ({ VoiceAssistant: () => <div data-testid="session" /> }));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
vi.mock('../voice/useConversationListen', () => ({ resolveEngine: async () => 'stream' }));

import ScreenOrb from './ScreenOrb';
import SummonedOrb from './SummonedOrb';
import { writeScreenOrb } from './screenOrbStore';
import { writeOrbHelpClosed } from './orbHelpStore';
import { resetOrbListenForTests } from './orbListenStore';

type Fn = ReturnType<typeof vi.fn>;
const model = () => window.mnemo.model as unknown as { getConfig: Fn; getInstalled: Fn; isReady: Fn; saveConfig: Fn; getCloudKeyStatus: Fn; onConfigChanged: Fn };
const credits = () => window.mnemo.credits as unknown as { status: Fn };
const tool = (key: string) => screen.getByTestId(`orb-ring-tool-${key}`);
const press = (key: string) => {
  fireEvent.pointerDown(tool(key), { button: 0 });
  fireEvent.pointerUp(tool(key), { button: 0 });
};

function pinned() {
  writeScreenOrb({ open: true, cx: 400, cy: 400 });
  render(<ScreenOrb />);
  fireEvent.pointerEnter(screen.getByTestId('orb-ring'));
}

/** A real model-config.json on 2026-11-08, the fields loadModelOptions reads. */
const REAL_CONFIG = {
  mode: 'local',
  cloud: { provider: 'mnemo', model: 'gemini-3.1-flash-lite', serviceAccountJsonPath: 'C:\\Users\\ada\\Downloads\\service-account.json' },
  local: { gpuBackend: 'auto', endpoint: 'http://localhost:11434', activeModel: 'lfm25-8b-a1b-q4', engine: 'node-llama-cpp' },
};
/** The registry entries whose GGUF is on his disk (scratchpad/real-models.mjs), plus what the hub also lists. */
const REAL_INSTALLED = [
  { id: 'gemma4-e2b-q4', label: 'Gemma 4 E2B (Q4)', task: 'chat', sizeBytes: 3106738272, minRamGb: 6 },
  { id: 'lfm3-1.7b-q4', label: 'LFM3 1.7B (Q4)', task: 'chat', sizeBytes: 1099627808, minRamGb: 3 },
  { id: 'lfm25-8b-a1b-q4', label: 'LFM2.5 8B-A1B (Q4)', task: 'chat', sizeBytes: 5155564768, minRamGb: 10 },
  { id: 'lfm25-24b-a2b-q4', label: 'LFM2.5 24B-A2B (Q4)', task: 'chat', sizeBytes: 14526258464, minRamGb: 24 },
  { id: 'qwen35-2b-q4', label: 'Qwen3.5 2B (Q4)', task: 'chat', sizeBytes: 1280835840, minRamGb: 4 },
  // Installed too, but not a model that answers: the embedder (xenova-cache).
  { id: 'multilingual-e5-base', label: 'Multilingual E5 Base', task: 'embedding', sizeBytes: 1_100_000_000 },
  // A chat entry the hub knows but whose file is not on disk (a .part, say).
  { id: 'qwen35-9b-q4', label: 'Qwen3.5 9B (Q4)', task: 'chat', sizeBytes: 5_000_000_000, minRamGb: 10 },
];
// On disk and whole: the 5 chat GGUFs AND the embedder (the hub says ready for it too); only the 9B is missing.
const READY = new Set(REAL_INSTALLED.filter(m => m.id !== 'qwen35-9b-q4').map(m => m.id));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo:orb_bare', 'false');
  writeOrbHelpClosed(false);
  resetOrbListenForTests();
  model().getConfig.mockReset().mockResolvedValue(REAL_CONFIG);
  model().getInstalled.mockReset().mockResolvedValue(REAL_INSTALLED);
  model().isReady.mockReset().mockImplementation(async (id: string) => READY.has(id));
  model().saveConfig.mockClear();
  credits().status.mockReset().mockResolvedValue({
    success: true,
    data: { wallet: '0x' + '1'.repeat(40), status: 'active', grantedUsdMicro: 5_000_000, usedUsdMicro: 0 },
  });
});

describe('Tony\'s real list on the ring', () => {
  it('names his active model, offers the 5 ready chat GGUFs and the two Mnemosyne rows, hides the embedder and the unready one, one heading per group', async () => {
    pinned();
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).toContain('LFM2.5 8B-A1B (Q4)'));
    expect(tool('model').getAttribute('aria-disabled')).toBeNull();
    press('model');
    const menu = await screen.findByTestId('orb-ring-menu-model');
    const keys = Array.from(menu.querySelectorAll('[data-testid^="orb-ring-variant-"]'))
      .map(el => el.getAttribute('data-testid')!.replace('orb-ring-variant-', ''));
    expect(keys).toEqual([
      'mnemo-cloud', 'mnemo-cloud-deep',
      'gemma4-e2b-q4', 'lfm3-1.7b-q4', 'lfm25-8b-a1b-q4', 'lfm25-24b-a2b-q4', 'qwen35-2b-q4',
    ]);
    expect(screen.getByTestId('orb-ring-variant-lfm25-8b-a1b-q4').getAttribute('aria-current')).toBe('true');
    // Exactly two headings: « Cloud » over the first cloud row, « Local » over the first local row.
    const headings = Array.from(menu.querySelectorAll('[role="presentation"]')).map(el => el.textContent);
    expect(headings).toEqual(['Cloud', 'Local']);
  });
});

describe('greyed with the reason', () => {
  it('no credits, no key, no local model: the icon is greyed and says there is no model, and a press opens nothing', async () => {
    model().getInstalled.mockResolvedValue([]);
    credits().status.mockResolvedValue({ success: true, data: { wallet: '0x' + '1'.repeat(40), status: 'suspended', grantedUsdMicro: 0, usedUsdMicro: 0 } });
    pinned();
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).toMatch(/No model available/));
    expect(tool('model').getAttribute('aria-disabled')).toBe('true');
    press('model');
    expect(screen.queryByTestId('orb-ring-menu-model')).toBeNull();
  });

  it('an unreadable config: greyed, and the label says the models could not be read', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    model().getConfig.mockReset().mockRejectedValue(new Error('IPC down'));
    pinned();
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).toMatch(/could not be read/));
    expect(tool('model').getAttribute('aria-disabled')).toBe('true');
    quiet.mockRestore();
  });
});

describe('the list follows the app\'s model', () => {
  it('a model change announced elsewhere (mnemo:modelChanged) re-reads the list and renames the icon', async () => {
    pinned();
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).toContain('LFM2.5 8B-A1B (Q4)'));
    model().getConfig.mockResolvedValue({ ...REAL_CONFIG, local: { ...REAL_CONFIG.local, activeModel: 'qwen35-2b-q4' } });
    act(() => { window.dispatchEvent(new CustomEvent('mnemo:modelChanged', { detail: { llmModel: 'qwen35-2b-q4' } })); });
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).toContain('Qwen3.5 2B (Q4)'));
  });

  it('a cloud pick on the ring announces the change (mnemo:modelChanged), so the chat and the other orbs follow', async () => {
    const heard = vi.fn();
    window.addEventListener('mnemo:modelChanged', heard);
    pinned();
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).toContain('LFM2.5 8B-A1B (Q4)'));
    press('model');
    fireEvent.click(await screen.findByTestId('orb-ring-variant-mnemo-cloud'));
    await waitFor(() => expect(heard).toHaveBeenCalled());
    expect((heard.mock.calls[0]![0] as CustomEvent).detail).toMatchObject({ llmModel: 'mnemo-cloud' });
    window.removeEventListener('mnemo:modelChanged', heard);
  });

  it('a configured model the list cannot show (cloud, mnemo, credits off) is still named, never « Choose the model »', async () => {
    model().getConfig.mockResolvedValue({ mode: 'cloud', cloud: { provider: 'mnemo', model: 'gemini-3.1-flash-lite' }, local: REAL_CONFIG.local });
    credits().status.mockResolvedValue({ success: false, error: 'WALLET_LOCKED' });
    pinned();
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).not.toMatch(/Reading/));
    expect(tool('model').getAttribute('aria-label')).toBe('Model: Mnemosyne');
  });

  it('a change made in Settings (main announces the config) re-reads the list and renames the icon', async () => {
    let announce: (() => void) | null = null;
    model().onConfigChanged.mockImplementation((cb: () => void) => { announce = cb; return () => { announce = null; }; });
    pinned();
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).toContain('LFM2.5 8B-A1B (Q4)'));
    model().getConfig.mockResolvedValue({ ...REAL_CONFIG, local: { ...REAL_CONFIG.local, activeModel: 'qwen35-2b-q4' } });
    act(() => { announce?.(); });
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).toContain('Qwen3.5 2B (Q4)'));
    model().onConfigChanged.mockReset().mockReturnValue(() => {});
  });

  it('a cloud switch that fails is said under the row, and the icon keeps the model that answers', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    model().saveConfig.mockRejectedValueOnce(new Error('GATE_DOWN'));
    pinned();
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).toContain('LFM2.5 8B-A1B (Q4)'));
    press('model');
    fireEvent.click(await screen.findByTestId('orb-ring-variant-mnemo-cloud'));
    expect((await screen.findByTestId('orb-ring-note')).textContent).toMatch(/did not change: GATE_DOWN/);
    expect(tool('model').getAttribute('aria-label')).toContain('LFM2.5 8B-A1B (Q4)');
    quiet.mockRestore();
  });
});

describe('what a row costs, read before the click', () => {
  it('the Mnemosyne rows carry what they are for, their rate and the balance in their tooltip', async () => {
    pinned();
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).toContain('LFM2.5 8B-A1B (Q4)'));
    press('model');
    const deep = await screen.findByTestId('orb-ring-variant-mnemo-cloud-deep');
    expect(deep.getAttribute('title')).toContain('$5.00');
    expect(screen.getByTestId('orb-ring-variant-mnemo-cloud').getAttribute('title')).toContain('$5.00');
  });

  it('a click on a group heading keeps the list open', async () => {
    pinned();
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).toContain('LFM2.5 8B-A1B (Q4)'));
    press('model');
    const menu = await screen.findByTestId('orb-ring-menu-model');
    fireEvent.click(menu.querySelector('[role="presentation"]') as Element);
    expect(screen.queryByTestId('orb-ring-menu-model')).not.toBeNull();
  });
});

describe('where the icon lives', () => {
  it('the called orb wears « Modèle » right after the gear', async () => {
    render(<SummonedOrb summoned={false} atRest centred onSummon={vi.fn()} onDismiss={vi.fn()} />);
    fireEvent.pointerEnter(screen.getByTestId('orb-ring'));
    await waitFor(() => expect(tool('model').getAttribute('aria-label')).toContain('LFM2.5 8B-A1B (Q4)'));
    const keys = Array.from(document.querySelectorAll('[data-testid^="orb-ring-tool-"]'))
      .map(el => el.getAttribute('data-testid')!.replace('orb-ring-tool-', ''));
    expect(keys.indexOf('model')).toBe(keys.indexOf('customize') + 1);
  });
});
