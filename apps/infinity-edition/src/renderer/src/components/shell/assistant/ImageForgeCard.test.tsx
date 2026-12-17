// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageForgeCard.test.tsx — a picture asked for in words goes to the forge,
 * asks HOW first, draws on what was chosen, shows the steps of its own job
 * only, and tells its outcome once.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { AssistantConfirmCard, resetAnsweredRequestsForTests, type AssistantOutcome } from './AssistantConfirmCard';
import { TRUST_STORAGE_KEY } from '../../../lib/assistantDelegate';
import { IMAGE_DEFAULT_KEY, readImageDefault } from '../../../lib/imageDefault';
import { resetImageJobsForTests } from '../../../lib/imageJobs';

const t = (k: string, v?: Record<string, string | number>) => (v ? `${k}:${Object.values(v).join('|')}` : k);

const ROUTES = [
  { route: 'mnemo', available: true, models: [{ id: 'gemini-3.1-flash-lite-image', label: 'Flash Lite', method: 'generateContent', route: 'mnemo', supportsMask: false }] },
  { route: 'openai', available: false, reason: 'NO_API_KEY', models: [] },
  {
    route: 'local', available: true, models: [
      { id: 'sdxl-turbo', label: 'SDXL Turbo', method: 'generateContent', route: 'local', supportsMask: false },
      { id: 'nitrofusion2', label: 'NitroFusion2', method: 'generateContent', route: 'local', supportsMask: false },
    ],
  },
];

type ProgressCb = (p: { kind: string; pct: number; jobId?: string; preview?: string }) => void;

function setupDoors() {
  let progress: ProgressCb | null = null;
  let finish: (r: unknown) => void = () => {};
  const theia = window.mnemo.theia as unknown as Record<string, ReturnType<typeof vi.fn>>;
  theia.imageRoutes = vi.fn().mockResolvedValue({ success: true, data: { routes: ROUTES } });
  theia.generateImage = vi.fn(() => new Promise(res => { finish = res; }));
  theia.onProgress = vi.fn((cb: ProgressCb) => { progress = cb; return () => { progress = null; }; });
  (window.mnemo.stickers as unknown as Record<string, unknown>).imageData = vi.fn().mockResolvedValue({ success: true, data: 'data:image/png;base64,AAAA' });
  const hermes = {
    status: vi.fn(), gatewayStart: vi.fn(), runStart: vi.fn(), managedInstall: vi.fn(), managedInstallStatus: vi.fn(),
  };
  return {
    theia, hermes,
    step: (p: Parameters<ProgressCb>[0]) => act(() => { progress?.(p); }),
    finish: (r: unknown) => act(async () => { finish(r); await Promise.resolve(); }),
  };
}

function renderCard(request: string, doors: ReturnType<typeof setupDoors>, requestId = 1) {
  const outcomes: AssistantOutcome[] = [];
  render(<AssistantConfirmCard name="Irina" request={request} requestId={requestId} t={t} onOutcome={o => outcomes.push(o)} doors={doors.hermes as never} />);
  return outcomes;
}

describe('ImageForgeCard (through AssistantConfirmCard)', () => {
  beforeEach(() => {
    window.localStorage.removeItem(TRUST_STORAGE_KEY);
    window.localStorage.removeItem(IMAGE_DEFAULT_KEY);
    resetAnsweredRequestsForTests();
    resetImageJobsForTests();
  });

  it('a picture never reaches the agent engine, and asks how before drawing', async () => {
    const d = setupDoors();
    renderCard('crée une image de chat', d);
    expect(await screen.findByRole('radiogroup')).toBeTruthy();
    expect(screen.getByText('chat')).toBeTruthy();
    expect(d.hermes.status).not.toHaveBeenCalled();
    expect(d.hermes.runStart).not.toHaveBeenCalled();
    expect(d.theia.generateImage).not.toHaveBeenCalled();
    // Only the doors that can draw are offered.
    expect(screen.queryByText('imageStudio.routeOpenai')).toBeNull();
  });

  it('draws on the door and model chosen, with the subject as the prompt, and keeps the choice as default', async () => {
    const d = setupDoors();
    renderCard('crée une image de chat', d);
    fireEvent.click(await screen.findByText('imageStudio.routeLocal'));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'nitrofusion2' } });
    fireEvent.click(screen.getByText('assistant.image.draw'));
    await waitFor(() => expect(d.theia.generateImage).toHaveBeenCalledTimes(1));
    expect(d.theia.generateImage).toHaveBeenCalledWith(expect.objectContaining({
      prompt: 'chat', route: 'local', model: { id: 'nitrofusion2', method: 'generateContent' }, preview: true, jobId: 'chat-1',
    }));
    expect(readImageDefault()).toEqual({ route: 'local', modelId: 'nitrofusion2' });
  });

  it('preselects the saved default', async () => {
    window.localStorage.setItem(IMAGE_DEFAULT_KEY, JSON.stringify({ route: 'local', modelId: 'nitrofusion2' }));
    const d = setupDoors();
    renderCard('dessine un chat', d);
    await screen.findByRole('radiogroup');
    expect(screen.getByText('imageStudio.routeLocal').getAttribute('aria-checked')).toBe('true');
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('nitrofusion2');
  });

  it('shows the steps and the preview of ITS job only, then tells the picture once', async () => {
    window.localStorage.setItem(IMAGE_DEFAULT_KEY, JSON.stringify({ route: 'local', modelId: 'sdxl-turbo' }));
    const d = setupDoors();
    const outcomes = renderCard('crée une image de chat', d);
    fireEvent.click(await screen.findByText('assistant.image.draw'));
    await waitFor(() => expect(d.theia.generateImage).toHaveBeenCalled());
    d.step({ kind: 'generate', pct: 40, jobId: 'studio-other', preview: 'data:image/jpeg;base64,OTHER' });
    expect(screen.queryByText(/40 %/)).toBeNull();
    d.step({ kind: 'generate', pct: 55, jobId: 'chat-1', preview: 'data:image/jpeg;base64,MINE' });
    expect(screen.getByText(/55 %/)).toBeTruthy();
    expect((screen.getByAltText('assistant.image.forming') as HTMLImageElement).src).toContain('MINE');
    await d.finish({ success: true, data: { path: 'C:/gen/chat.png', model: 'SDXL Turbo', savedTo: null } });
    await waitFor(() => expect(outcomes).toEqual([{ kind: 'image', path: 'C:/gen/chat.png', model: 'SDXL Turbo', requestId: 1 }]));
  });

  it('a trusted kind with a saved default draws without asking', async () => {
    window.localStorage.setItem(TRUST_STORAGE_KEY, JSON.stringify(['image']));
    window.localStorage.setItem(IMAGE_DEFAULT_KEY, JSON.stringify({ route: 'mnemo', modelId: 'gemini-3.1-flash-lite-image' }));
    const d = setupDoors();
    renderCard('crée une image de chat', d);
    await waitFor(() => expect(d.theia.generateImage).toHaveBeenCalledWith(expect.objectContaining({ route: 'mnemo' })));
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('a picture that lands after its card left still reaches the conversation, once', async () => {
    window.localStorage.setItem(IMAGE_DEFAULT_KEY, JSON.stringify({ route: 'mnemo' }));
    const d = setupDoors();
    const outcomes = renderCard('crée une image de chat', d);
    fireEvent.click(await screen.findByText('assistant.image.draw'));
    await waitFor(() => expect(d.theia.generateImage).toHaveBeenCalled());
    cleanup(); // the chat replaced the card with the next request
    await d.finish({ success: true, data: { path: 'C:/gen/chat.png', model: 'Flash Lite', savedTo: null } });
    await waitFor(() => expect(outcomes).toEqual([{ kind: 'image', path: 'C:/gen/chat.png', model: 'Flash Lite', requestId: 1 }]));
  });

  it('a refusal survives a remount: the question does not come back', async () => {
    const d = setupDoors();
    const outcomes = renderCard('crée une image de chat', d);
    fireEvent.click(await screen.findByText('assistant.image.cancel'));
    cleanup();
    renderCard('crée une image de chat', d);
    expect(await screen.findByText('assistant.refused')).toBeTruthy();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(outcomes).toEqual([{ kind: 'refused', requestId: 1 }]);
  });

  it('a search for a photo is NOT drawn: it stays with the agent card', async () => {
    const d = setupDoors();
    renderCard('cherche une photo de Paris sur le web', d);
    expect(screen.getByText('assistant.willDo:Irina')).toBeTruthy();
    await new Promise(r => setTimeout(r, 20));
    expect(d.theia.imageRoutes).not.toHaveBeenCalled();
  });

  it('a failed drawing is told as a failure', async () => {
    window.localStorage.setItem(IMAGE_DEFAULT_KEY, JSON.stringify({ route: 'mnemo' }));
    const d = setupDoors();
    const outcomes = renderCard('crée une image de chat', d);
    fireEvent.click(await screen.findByText('assistant.image.draw'));
    await waitFor(() => expect(d.theia.generateImage).toHaveBeenCalled());
    await d.finish({ success: false, error: 'WALLET_LOCKED' });
    await waitFor(() => expect(outcomes[0]?.kind).toBe('failed'));
  });

  it('a drawing refused for want of credit shows the packs under its line; another failure does not', async () => {
    const credits = window.mnemo.credits as unknown as { purchaseOptions: ReturnType<typeof vi.fn> };
    credits.purchaseOptions.mockResolvedValue({
      success: true, data: { enabled: true, packs: [{ id: 'p5', usdMicro: 5_000_000, url: 'https://checkout.example/p5' }], license: null },
    });
    try {
      window.localStorage.setItem(IMAGE_DEFAULT_KEY, JSON.stringify({ route: 'mnemo' }));
      const d = setupDoors();
      renderCard('crée une image de chat', d);
      fireEvent.click(await screen.findByText('assistant.image.draw'));
      await waitFor(() => expect(d.theia.generateImage).toHaveBeenCalled());
      await d.finish({ success: false, error: 'CREDITS_NO_ACCOUNT' });
      expect(await screen.findByRole('button', { name: '$5' })).toBeInTheDocument();

      cleanup(); resetAnsweredRequestsForTests(); resetImageJobsForTests();
      const e = setupDoors();
      renderCard('crée une image de chien', e, 2);
      fireEvent.click(await screen.findByText('assistant.image.draw'));
      await waitFor(() => expect(e.theia.generateImage).toHaveBeenCalled());
      await e.finish({ success: false, error: 'WALLET_LOCKED' });
      await screen.findByText(/assistant\.image\.failed/);
      expect(screen.queryByRole('button', { name: '$5' }), 'packs under a failure buying does not fix').toBeNull();
    } finally {
      credits.purchaseOptions.mockResolvedValue({ success: true, data: { enabled: false, packs: [], license: null } });
    }
  });

  it('no door ready: says so, ENDS (the chat gets its line) and draws nothing', async () => {
    const d = setupDoors();
    d.theia.imageRoutes = vi.fn().mockResolvedValue({ success: true, data: { routes: [{ route: 'openai', available: false, models: [] }] } });
    const outcomes = renderCard('crée une image de chat', d);
    expect(await screen.findByText('assistant.image.noDoor')).toBeTruthy();
    await waitFor(() => expect(outcomes).toEqual([{ kind: 'failed', error: 'NO_IMAGE_DOOR', line: 'assistant.image.noDoor', requestId: 1 }]));
    expect(d.theia.generateImage).not.toHaveBeenCalled();
  });

  it('an unreadable door list ENDS too, with a readable line', async () => {
    const d = setupDoors();
    d.theia.imageRoutes = vi.fn().mockResolvedValue({ success: false, error: 'THEIA_DOWN' });
    const outcomes = renderCard('crée une image de chat', d);
    await waitFor(() => expect(outcomes[0]?.kind).toBe('failed'));
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('trusted, but the saved model is gone: the question comes back (nobody chose the other model)', async () => {
    window.localStorage.setItem(TRUST_STORAGE_KEY, JSON.stringify(['image']));
    window.localStorage.setItem(IMAGE_DEFAULT_KEY, JSON.stringify({ route: 'local', modelId: 'deleted-model' }));
    const d = setupDoors();
    renderCard('crée une image de chat', d);
    expect(await screen.findByRole('radiogroup')).toBeTruthy();
    await new Promise(r => setTimeout(r, 20));
    expect(d.theia.generateImage).not.toHaveBeenCalled();
    expect(readImageDefault()).toEqual({ route: 'local', modelId: 'deleted-model' });
  });

  it('trusted, without a saved default: asks (the first door is the credits, a paid one)', async () => {
    window.localStorage.setItem(TRUST_STORAGE_KEY, JSON.stringify(['image']));
    const d = setupDoors();
    renderCard('crée une image de chat', d);
    expect(await screen.findByRole('radiogroup')).toBeTruthy();
    expect(d.theia.generateImage).not.toHaveBeenCalled();
  });

  it('two cards for one request (the orb remounting) tell the end ONCE and draw once', async () => {
    window.localStorage.setItem(IMAGE_DEFAULT_KEY, JSON.stringify({ route: 'mnemo' }));
    const d = setupDoors();
    const outcomes = renderCard('crée une image de chat', d);
    fireEvent.click(await screen.findByText('assistant.image.draw'));
    await waitFor(() => expect(d.theia.generateImage).toHaveBeenCalledTimes(1));
    render(<AssistantConfirmCard name="Irina" request="crée une image de chat" requestId={1} t={t} onOutcome={o => outcomes.push(o)} doors={d.hermes as never} />);
    await d.finish({ success: true, data: { path: 'C:/gen/chat.png', model: 'Flash Lite', savedTo: null } });
    await waitFor(() => expect(outcomes).toHaveLength(1));
    await new Promise(r => setTimeout(r, 20));
    expect(outcomes).toHaveLength(1);
    expect(d.theia.generateImage).toHaveBeenCalledTimes(1);
  });

  it('« dessine un paysage » reaches the forge, not the agent (« pay… » is not a payment)', async () => {
    const d = setupDoors();
    renderCard('dessine un paysage de montagne', d);
    expect(await screen.findByRole('radiogroup')).toBeTruthy();
    expect(d.hermes.status).not.toHaveBeenCalled();
  });
});
