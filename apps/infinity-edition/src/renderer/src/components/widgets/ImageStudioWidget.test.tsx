// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The studio spends a metered credential and then must NOT quietly decide where
 * the result belongs. These tests hold the moments where it could lie: what it
 * says when no door can draw, what a picture goes through between arriving and
 * being kept, and whether a plane's lineage survives a reload.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, cleanup, within } from '@testing-library/react';
import ImageStudioWidget from './ImageStudioWidget';
import { STORAGE_KEY } from './studio/studioBoardStore';
import { mockMnemo } from '../../../../test/setup';
import { KIT_STORAGE_KEY } from './studio/brandKit';

const resolveKitRefs = vi.fn();
vi.mock('./studio/brandKitResolve', async () => {
  const actual = await vi.importActual<typeof import('./studio/brandKitResolve')>('./studio/brandKitResolve');
  return { ...actual, resolveKitRefs: (...a: unknown[]) => resolveKitRefs(...a) };
});

const shell = {
  id: 'image-studio' as never,
  initialX: 0, initialY: 0, zIndex: 1,
  canvasRef: { current: null },
  others: [],
  onFocus: () => {}, onClose: () => {}, onDragEnd: () => {}, onResizeEnd: () => {}, onGuide: () => {},
};

const IMAGE_MODEL = {
  id: 'gemini-3.5-flash-image', label: 'Flash Image', method: 'generateContent' as const,
  route: 'gemini', supportsMask: false,
};

const ROUTES = [
  { route: 'gemini' as const, available: true, models: [IMAGE_MODEL] },
  { route: 'vertex' as const, available: false, reason: 'NO_SERVICE_ACCOUNT', models: [] },
  { route: 'mnemo' as const, available: false, reason: 'WALLET_LOCKED', models: [] },
  { route: 'local' as const, available: false, reason: 'LOCAL_ENGINE_NOT_INSTALLED', models: [] },
];

/** A paste event as Chromium sends it, with nothing in it but text. */
function pasteEvent(text = ''): Event {
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { getData: () => text, items: [] } });
  document.body.dispatchEvent(e);
  return e;
}

/** The right-click row that removes a plane. */
const DELETE_PLANE = 'Delete the image';

async function mountStudio() {
  await act(async () => { render(<ImageStudioWidget {...shell} />); });
}

async function type(text: string) {
  const box = screen.getByPlaceholderText('Describe the image you want…');
  fireEvent.change(box, { target: { value: text } });
  await act(async () => { fireEvent.keyDown(box, { key: 'Enter' }); });
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
  mockMnemo.theia.galleryVaults.mockResolvedValue({
    success: true, data: { vaults: [{ workspaceId: 'w1', name: 'Photos', count: 3 }] },
  });
  mockMnemo.stickers.imageData.mockResolvedValue({ success: true, data: 'data:image/png;base64,AAA' });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('what a refusal says', () => {
  it('turns the provider own word into what to do about it', async () => {
    // 🪤 "finishReason: IMAGE_PROHIBITED_CONTENT" is accurate and useless: it
    // does not say that naming a real person and a protected character is what
    // the filter caught, nor that the same prompt passes and fails on
    // different days (field 2026-08-27: it worked once, then stopped).
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: false,
      error: 'NO_IMAGE_RETURNED: finishReason: IMAGE_PROHIBITED_CONTENT',
    });
    await mountStudio();
    const box = screen.getByPlaceholderText(/describe|what/i);
    fireEvent.change(box, { target: { value: 'einstein as a simpson' } });
    await act(async () => { fireEvent.keyDown(box, { key: 'Enter' }); });
    expect(await screen.findByText(/real person, or a protected character/i)).toBeInTheDocument();
    expect(screen.queryByText(/IMAGE_PROHIBITED_CONTENT/)).not.toBeInTheDocument();
  });
});

describe('which doors are offered', () => {
  it('says why a CONFIGURED route cannot draw, instead of hiding it', async () => {
    // A key that reaches no image model is a setup someone made on purpose:
    // that door keeps its place and its reason. (A provider nothing was ever
    // set up for is a different thing, and is not listed at all — the rule
    // changed on 2026-08-29, on Tony's call.)
    mockMnemo.theia.imageRoutes.mockResolvedValue({
      success: true,
      data: { routes: ROUTES.map(r => (r.route === 'gemini' ? { ...r, available: false, reason: 'NO_IMAGE_MODEL', models: [] } : r)) },
    });
    await mountStudio();
    await waitFor(() => { expect(screen.getByText(/no image model/i)).toBeInTheDocument(); });
    // …and the composer is closed: an input that cannot produce anything is a
    // promise the studio cannot keep.
    expect((screen.getByPlaceholderText('Describe the image you want…') as HTMLTextAreaElement).disabled).toBe(true);
    expect(screen.getByRole('option', { name: /Gemini/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /My Vertex project/ })).not.toBeInTheDocument();
  });

  it('opens on the first door that can actually draw', async () => {
    await mountStudio();
    await waitFor(() => {
      expect((screen.getByLabelText('Draw with') as HTMLSelectElement).value).toBe('gemini');
    });
    expect((screen.getByLabelText('Model') as HTMLSelectElement).value).toBe(IMAGE_MODEL.id);
  });
});

describe('drawing on the board', () => {
  it('puts the picture on a plane, with the words that produced it', async () => {
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/gen-1-a.png', model: IMAGE_MODEL.id, savedTo: null },
    });
    await mountStudio();
    await type('a cat wearing a hat');

    await waitFor(() => { expect(screen.getByRole('img')).toBeInTheDocument(); });
    // The prompt is no longer painted under the plane — it covered the picture
    // it describes. It stays the picture's description, and its full text is
    // one right-click away, in the details panel.
    expect(screen.getByAltText('a cat wearing a hat')).toBeInTheDocument();
    expect(mockMnemo.theia.generateImage).toHaveBeenCalledWith(expect.objectContaining({
      prompt: 'a cat wearing a hat',
      route: 'gemini',
      model: { id: IMAGE_MODEL.id, method: 'generateContent' },
    }));
    // Nothing was kept: no vault was named.
    expect(mockMnemo.theia.generateImage.mock.calls[0][0]).not.toHaveProperty('workspaceId');
  });

  it('does not show a picture it could not read back', async () => {
    // The host named a file; the bytes did not come. An <img> that cannot load
    // is worse than an error line.
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/gen-2-b.png', model: IMAGE_MODEL.id, savedTo: null },
    });
    mockMnemo.stickers.imageData.mockResolvedValue({ success: false, error: 'READ_FAILED' });
    await mountStudio();
    await type('something');
    await waitFor(() => {
      expect(screen.getByText('The model answered without an image.')).toBeInTheDocument();
    });
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('keeps a failed attempt on the board rather than hiding it', async () => {
    mockMnemo.theia.generateImage.mockResolvedValue({ success: false, error: 'NO_IMAGE_RETURNED' });
    await mountStudio();
    await type('a thing it refuses');
    await waitFor(() => {
      expect(screen.getByText('The model answered without an image.')).toBeInTheDocument();
    });
    // The words survive: the same prompt must not look untried.
    // A plane that produced nothing has no picture to describe, so its words
    // are what the plane shows.
    // The palette is open by default now, so the failed attempt reads BOTH on
    // the plane and in the layer list. Both are the point: it is not hidden.
    expect(screen.getAllByText(/a thing it refuses/).length).toBeGreaterThan(0);
  });

  it('a picture refused for want of credit shows the packs; any other failure does not', async () => {
    mockMnemo.theia.generateImage.mockResolvedValue({ success: false, error: 'NO_IMAGE_RETURNED' });
    await mountStudio();
    await type('first try');
    await waitFor(() => expect(screen.getByText('The model answered without an image.')).toBeInTheDocument());
    expect(screen.queryByTestId('studio-credit-packs'), 'packs drawn under a failure buying does not fix').toBeNull();

    mockMnemo.theia.generateImage.mockResolvedValue({ success: false, error: 'CREDITS_EXHAUSTED' });
    await type('second try');
    expect(await screen.findByTestId('studio-credit-packs')).toBeInTheDocument();
  });

  it('copies each arrival into the vault chosen upfront, and only then', async () => {
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/g.png', model: IMAGE_MODEL.id, savedTo: 'C:/vault/g.png' },
    });
    await mountStudio();
    await waitFor(() => { expect(screen.getByLabelText('Keep every image in')).toBeInTheDocument(); });
    fireEvent.change(screen.getByLabelText('Keep every image in'), { target: { value: 'w1' } });
    await type('a keeper');
    await waitFor(() => {
      expect(mockMnemo.theia.generateImage).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: 'w1' }));
    });
  });
});

describe('the board itself', () => {
  it('reads a picture back through the host when a board is restored', async () => {
    // The CSP forbids file://, so a plane restored from a previous session is
    // only a path until the host hands over the bytes.
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{
      id: 'ab-1', x: 0, y: 0, w: 320, prompt: 'from yesterday', path: 'C:/gen/old.png',
      model: 'm', route: 'gemini', aspect: '', parentId: null, status: 'ready', error: null,
      savedTo: null, at: 1,
    }]));
    await mountStudio();
    await waitFor(() => { expect(screen.getByRole('img')).toBeInTheDocument(); });
    expect(mockMnemo.stickers.imageData).toHaveBeenCalledWith('C:/gen/old.png');
    expect(screen.getByAltText('from yesterday')).toBeInTheDocument();
  });

  it('never leaves a restored plane spinning for a call nobody is making', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{
      id: 'ab-2', x: 0, y: 0, w: 320, prompt: 'was drawing', path: null,
      model: '', route: 'gemini', aspect: '', parentId: null, status: 'pending', error: null,
      savedTo: null, at: 1,
    }]));
    await mountStudio();
    await waitFor(() => {
      expect(screen.getByText('Interrupted when the studio closed.')).toBeInTheDocument();
    });
  });

  it('keeps the board across a remount', async () => {
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/keep.png', model: IMAGE_MODEL.id, savedTo: null },
    });
    await mountStudio();
    await type('remember me');
    await waitFor(() => { expect(screen.getByRole('img')).toBeInTheDocument(); });
    cleanup();
    await mountStudio();
    await waitFor(() => { expect(screen.getByAltText('remember me')).toBeInTheDocument(); });
  });
});

describe('the tool rail', () => {
  it('refuses every tool until a plane is picked, and says why', async () => {
    await mountStudio();
    await waitFor(() => { expect(screen.getByTestId('tool-rail')).toBeInTheDocument(); });
    const frame = screen.getByTestId('tool-frame') as HTMLButtonElement;
    expect(frame.disabled).toBe(true);
    // A greyed button with no reason is indistinguishable from a broken one.
    expect(frame.title).toContain('Pick a plane first');
  });

  it('changes the picture ON the plane, instead of hanging a copy beside it', async () => {
    // 🚨 It used to land the result as a CHILD. Three passes on one drawing
    // left a queue of near-identical rectangles, and the picture being edited
    // was never the picture being looked at (field 2026-08-28: « faut changer
    // la photo qui est en demande de modif, la créé une autre ça va pas »).
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/src.png', model: IMAGE_MODEL.id, savedTo: null },
    });
    mockMnemo.theia.removeBackground.mockResolvedValue({ success: true, data: { path: 'C:/gen/cut.png' } });
    await mountStudio();
    await type('a subject');
    await waitFor(() => { expect(screen.getByRole('img')).toBeInTheDocument(); });

    const cut = screen.getByTestId('tool-cut');
    await act(async () => {
      fireEvent.pointerDown(cut);
      fireEvent.pointerUp(cut);
    });
    await waitFor(() => {
      expect(mockMnemo.theia.removeBackground).toHaveBeenCalledWith('C:/gen/src.png');
    });
    // Still ONE plane, and it is the cut-out that is on it.
    await waitFor(() => { expect(screen.getAllByRole('img')).toHaveLength(1); });
  });

  it('offers the way back, named after the edit it would take back', async () => {
    // "Undo" alone, on a board of forty planes, is a button nobody dares press.
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/src.png', model: IMAGE_MODEL.id, savedTo: null },
    });
    mockMnemo.theia.removeBackground.mockResolvedValue({ success: true, data: { path: 'C:/gen/cut.png' } });
    await mountStudio();
    await type('a subject');
    await waitFor(() => { expect(screen.getByRole('img')).toBeInTheDocument(); });
    // Nothing edited yet: no control at all, rather than a grey one.
    expect(screen.queryByLabelText(/^Undo/)).not.toBeInTheDocument();

    const cut = screen.getByTestId('tool-cut');
    await act(async () => { fireEvent.pointerDown(cut); fireEvent.pointerUp(cut); });
    const undoBtn = await screen.findByLabelText(/^Undo · /);
    expect(undoBtn.getAttribute('aria-label')).toContain('Remove background');
  });

  it('puts the picture back on Ctrl+Z, and forward again on Ctrl+Shift+Z', async () => {
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/src.png', model: IMAGE_MODEL.id, savedTo: null },
    });
    mockMnemo.theia.removeBackground.mockResolvedValue({ success: true, data: { path: 'C:/gen/cut.png' } });
    mockMnemo.stickers.imageData.mockImplementation(async (p: string) => ({
      success: true, data: `data:image/png;base64,${p === 'C:/gen/cut.png' ? 'CUT' : 'SRC'}`,
    }));
    await mountStudio();
    await type('a subject');
    await waitFor(() => { expect(screen.getByRole('img')).toBeInTheDocument(); });

    const cut = screen.getByTestId('tool-cut');
    await act(async () => { fireEvent.pointerDown(cut); fireEvent.pointerUp(cut); });
    await waitFor(() => {
      expect((screen.getByRole('img') as HTMLImageElement).src).toContain('CUT');
    });

    await act(async () => { fireEvent.keyDown(window, { key: 'z', ctrlKey: true }); });
    await waitFor(() => {
      expect((screen.getByRole('img') as HTMLImageElement).src).toContain('SRC');
    });

    await act(async () => { fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true }); });
    await waitFor(() => {
      expect((screen.getByRole('img') as HTMLImageElement).src).toContain('CUT');
    });
  });

  it('leaves a text box its own undo', async () => {
    // 🪤 Stealing Ctrl+Z from the prompt would make typing in this window worse
    // than typing anywhere else.
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/src.png', model: IMAGE_MODEL.id, savedTo: null },
    });
    mockMnemo.theia.removeBackground.mockResolvedValue({ success: true, data: { path: 'C:/gen/cut.png' } });
    await mountStudio();
    await type('a subject');
    await waitFor(() => { expect(screen.getByRole('img')).toBeInTheDocument(); });
    const cut = screen.getByTestId('tool-cut');
    await act(async () => { fireEvent.pointerDown(cut); fireEvent.pointerUp(cut); });
    await screen.findByLabelText(/^Undo · /);

    const box = screen.getByPlaceholderText('Describe the image you want…');
    await act(async () => { fireEvent.keyDown(box, { key: 'z', ctrlKey: true }); });
    // The edit is still undone-able: the studio did not consume that keystroke.
    expect(screen.getByLabelText(/^Undo · /)).toBeInTheDocument();
  });

  it('keeps the picture when an edit fails, rather than emptying the plane', async () => {
    // 🚨 In place, a failure is not an empty new plane you can ignore — it is
    // the picture you had, gone.
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/src.png', model: IMAGE_MODEL.id, savedTo: null },
    });
    mockMnemo.theia.removeBackground.mockResolvedValue({ success: false, error: 'ENGINE_COLD' });
    await mountStudio();
    await type('a subject');
    await waitFor(() => { expect(screen.getByRole('img')).toBeInTheDocument(); });

    const cut = screen.getByTestId('tool-cut');
    await act(async () => { fireEvent.pointerDown(cut); fireEvent.pointerUp(cut); });

    await waitFor(() => { expect(screen.getByRole('img')).toBeInTheDocument(); });
    // And nothing to undo: an edit that never happened leaves no step.
    expect(screen.queryByLabelText(/^Undo · /)).not.toBeInTheDocument();
  });
});

describe('picking the machine must not cost you the board', () => {
  /**
   * The route selector, by its own label.
   *
   * 🪤 It used to be found as "the first select in the bar", which quietly
   * became the PLAN selector the day plans were added. A label is what the
   * component promises; DOM order is not.
   */
  async function chooseLocal() {
    const select = screen.getByLabelText('Draw with') as HTMLSelectElement;
    await act(async () => { fireEvent.change(select, { target: { value: 'local' } }); });
  }

  it('keeps the prompt bar and the board when the model list opens', async () => {
    // 🚨 Field 2026-08-28: the panel had no ceiling and rootStyle has no
    // overflow, so sixteen model rows pushed the board to zero height and the
    // prompt bar off the bottom edge. It read as "local REPLACED the canvas",
    // and there was no way back to it.
    mockMnemo.forge.catalogue.mockResolvedValue({
      success: true,
      data: {
        machine: { totalRamGb: 31, vramGb: 6 },
        models: Array.from({ length: 16 }, (_, i) => ({
          id: `m${i}`, label: `Model ${i}`, license: 'mit', category: 'general',
          approxBytes: 2e9, fit: 'comfortable', ready: false, gated: false,
        })),
        recommended: null, custom: [], excluded: [],
        engineInstalled: true, depsReady: true, warm: false, device: 'cpu',
        activeJob: null, lastFailure: null,
      },
    });
    await mountStudio();
    await chooseLocal();
    expect(await screen.findByTestId('local-engine-panel')).toBeInTheDocument();
    // Both survivors: the place you type, and the place the pictures land.
    expect(screen.getByPlaceholderText('Describe the image you want…')).toBeInTheDocument();
    expect(screen.getByTestId('studio-board')).toBeInTheDocument();
  });

  it('folds the list away in one click, which is the way back', async () => {
    mockMnemo.forge.catalogue.mockResolvedValue({
      success: true,
      data: {
        machine: { totalRamGb: 31, vramGb: 6 },
        models: [{
          id: 'm0', label: 'Model Zero', license: 'mit', category: 'general',
          approxBytes: 2e9, fit: 'comfortable', ready: false, gated: false,
        }],
        recommended: null, custom: [], excluded: [],
        engineInstalled: true, depsReady: true, warm: false, device: 'cpu',
        activeJob: null, lastFailure: null,
      },
    });
    await mountStudio();
    await chooseLocal();
    expect(await screen.findByText('Model Zero')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Generate on this machine'));
    expect(screen.queryByText('Model Zero')).not.toBeInTheDocument();
    expect(screen.getByTestId('studio-board')).toBeInTheDocument();
  });
});

/**
 * The brand kit (doc 92 §M) — what a generation is told to honour.
 *
 * The failure worth testing is silent: a charter that is switched on, does not
 * travel, and returns a picture that looks perfectly good. Every path here ends
 * in something the human can READ.
 */
describe('the brand kit', () => {
  const KIT = {
    kits: [{
      id: 'k1',
      name: 'Mnemosyne',
      picks: [{ filePath: 'C:\\v\\logo.png', name: 'logo.png' }],
      browse: { workspaceId: 'w1', spine: '', pinnedOnly: false },
    }],
    activeId: 'k1',
    enabled: true,
  };

  const withRefs = (refsMax: number) => ({
    success: true,
    data: { routes: [{ route: 'gemini' as const, available: true, models: [{ ...IMAGE_MODEL, refsMax }] }] },
  });

  it('blocks the send on a route that carries no references, and says why', async () => {
    // ⛔ Not "draw it anyway without the logo": that costs money and comes back
    // looking right. The message names the way out.
    localStorage.setItem(KIT_STORAGE_KEY, JSON.stringify(KIT));
    mockMnemo.theia.imageRoutes.mockResolvedValue(withRefs(0));
    await mountStudio();
    expect(await screen.findByText(/kit is on and this route carries no references/i)).toBeInTheDocument();
    await type('an instagram post');
    expect(mockMnemo.theia.generateImage).not.toHaveBeenCalled();
  });

  it('offers the model that takes the kit, one click, and then the kit rides (doc 92 §24)', async () => {
    localStorage.setItem(KIT_STORAGE_KEY, JSON.stringify(KIT));
    mockMnemo.theia.imageRoutes.mockResolvedValue({
      success: true,
      data: { routes: [{ route: 'gemini' as const, available: true, models: [
        { ...IMAGE_MODEL, refsMax: 0 },
        { ...IMAGE_MODEL, id: 'm-takes-refs', refsMax: 4 },
      ] }] },
    });
    resolveKitRefs.mockResolvedValue([{ data: 'TE9HTw==', mimeType: 'image/png', filePath: 'C:\\v\\logo.png' }]);
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/a.png', model: 'm', savedTo: null, ratioApplied: null, refsApplied: true },
    });
    await mountStudio();
    await act(async () => { fireEvent.click(await screen.findByTestId('kit-switch-model')); });
    expect(screen.queryByTestId('kit-switch-model')).toBeNull();
    await type('an instagram post');
    await waitFor(() => expect(mockMnemo.theia.generateImage).toHaveBeenCalled());
    const call = mockMnemo.theia.generateImage.mock.calls[0][0];
    expect(call.model.id).toBe('m-takes-refs');
    expect(call.refs).toEqual([{ data: 'TE9HTw==', mimeType: 'image/png' }]);
  });

  it('no model anywhere takes the kit: no button that leads nowhere', async () => {
    localStorage.setItem(KIT_STORAGE_KEY, JSON.stringify(KIT));
    mockMnemo.theia.imageRoutes.mockResolvedValue(withRefs(0));
    await mountStudio();
    expect(await screen.findByText(/kit is on and this route carries no references/i)).toBeInTheDocument();
    expect(screen.queryByTestId('kit-switch-model')).toBeNull();
  });

  it('a model with no pictures still gets the written charter; the pictures stay home and it says so (doc 92 §24)', async () => {
    localStorage.setItem(KIT_STORAGE_KEY, JSON.stringify({
      ...KIT, kits: [{ ...KIT.kits[0], charterVaultId: 'v-notes' }],
    }));
    mockMnemo.theia.imageRoutes.mockResolvedValue(withRefs(0));
    mockMnemo.model.infer.mockResolvedValue({ success: true, text: 'A poster in ink blue', ragSources: [{}] });
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/a.png', model: 'm', savedTo: null, ratioApplied: null },
    });
    await mountStudio();
    expect(await screen.findByText(/pictures stay home/i)).toBeInTheDocument();
    await type('post pour la v2');
    await waitFor(() => expect(mockMnemo.model.infer).toHaveBeenCalled());
    expect(mockMnemo.model.infer.mock.calls[0][0]).toMatchObject({ vaultIds: ['v-notes'] });
    await act(async () => { fireEvent.click(await screen.findByLabelText('Draw this')); });
    await waitFor(() => expect(mockMnemo.theia.generateImage).toHaveBeenCalled());
    expect(mockMnemo.theia.generateImage.mock.calls[0][0].refs).toBeUndefined();
    expect(resolveKitRefs).not.toHaveBeenCalled();
  });

  it('improves the prompt with no charter at all: memory off, shown before drawing, and said (doc 92 §24)', async () => {
    mockMnemo.theia.imageRoutes.mockResolvedValue(withRefs(4));
    mockMnemo.model.infer.mockResolvedValue({ success: true, text: 'A moon over a still lake, soft dawn light', ragSources: [] });
    await mountStudio();
    fireEvent.change(screen.getByPlaceholderText('Describe the image you want…'), { target: { value: 'a moon' } });
    await act(async () => { fireEvent.click(screen.getByTestId('prompt-improve')); });
    await waitFor(() => expect(mockMnemo.model.infer).toHaveBeenCalled());
    expect(mockMnemo.model.infer.mock.calls[0][0]).toMatchObject({ disableRAG: true });
    expect(await screen.findByDisplayValue(/soft dawn light/)).toBeInTheDocument();
    expect(screen.getByText(/improved from your words alone/i)).toBeInTheDocument();
    expect(mockMnemo.theia.generateImage).not.toHaveBeenCalled();
  });

  it('sends the kit pictures when the route carries them', async () => {
    localStorage.setItem(KIT_STORAGE_KEY, JSON.stringify(KIT));
    mockMnemo.theia.imageRoutes.mockResolvedValue(withRefs(4));
    resolveKitRefs.mockResolvedValue([{ data: 'TE9HTw==', mimeType: 'image/png', filePath: 'C:\\v\\logo.png' }]);
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/a.png', model: 'm', savedTo: null, ratioApplied: null, refsApplied: true },
    });
    await mountStudio();
    await type('an instagram post');
    await waitFor(() => expect(mockMnemo.theia.generateImage).toHaveBeenCalled());
    expect(mockMnemo.theia.generateImage.mock.calls[0][0].refs)
      .toEqual([{ data: 'TE9HTw==', mimeType: 'image/png' }]);
  });

  it('stamps the charter on the plane it produced', async () => {
    // On a board of forty tries, a plane made WITH the kit and one made
    // without are otherwise indistinguishable, which is the exact question
    // being asked when comparing them.
    localStorage.setItem(KIT_STORAGE_KEY, JSON.stringify(KIT));
    mockMnemo.theia.imageRoutes.mockResolvedValue(withRefs(4));
    resolveKitRefs.mockResolvedValue([{ data: 'TE9HTw==', mimeType: 'image/png', filePath: 'C:\v\logo.png' }]);
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/a.png', model: 'm', savedTo: null, ratioApplied: null, refsApplied: true },
    });
    await mountStudio();
    await type('an instagram post');
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
      expect(stored[0]?.kit).toBe('Mnemosyne');
    });
  });

  it('sends nothing extra when no kit is switched on', async () => {
    mockMnemo.theia.imageRoutes.mockResolvedValue(withRefs(4));
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/a.png', model: 'm', savedTo: null, ratioApplied: null },
    });
    await mountStudio();
    await type('a moon');
    await waitFor(() => expect(mockMnemo.theia.generateImage).toHaveBeenCalled());
    expect(mockMnemo.theia.generateImage.mock.calls[0][0].refs).toBeUndefined();
    expect(resolveKitRefs).not.toHaveBeenCalled();
  });

  it('says out loud when a billed picture was drawn WITHOUT the references', async () => {
    // 🚨 The whole point. A gate that stripped them answers a perfectly good
    // 200, and the result is indistinguishable from a branded one.
    localStorage.setItem(KIT_STORAGE_KEY, JSON.stringify(KIT));
    mockMnemo.theia.imageRoutes.mockResolvedValue(withRefs(4));
    resolveKitRefs.mockResolvedValue([{ data: 'TE9HTw==', mimeType: 'image/png', filePath: 'C:\\v\\logo.png' }]);
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/a.png', model: 'm', savedTo: null, ratioApplied: null, refsApplied: false },
    });
    await mountStudio();
    await type('an instagram post');
    expect(await screen.findByText(/drawn WITHOUT your references/i)).toBeInTheDocument();
  });

  it('names the file when a reference has moved, instead of blaming the model', async () => {
    localStorage.setItem(KIT_STORAGE_KEY, JSON.stringify(KIT));
    mockMnemo.theia.imageRoutes.mockResolvedValue(withRefs(4));
    // The strip reads the same files and would name it too: let it read
    // them fine, so the assertion below can only come from the FAILED call.
    mockMnemo.stickers.fileThumb.mockResolvedValue({ success: true, data: 'data:image/png;base64,AAA' });
    const { KitResolveError } = await import('./studio/brandKitResolve');
    resolveKitRefs.mockRejectedValue(new KitResolveError('C:\\v\\logo.png', 'REFERENCE_UNREADABLE'));
    await mountStudio();
    await type('an instagram post');
    expect(await screen.findByText(/logo\.png/)).toBeInTheDocument();
    expect(mockMnemo.theia.generateImage).not.toHaveBeenCalled();
  });
});

/**
 * The composer (doc 92 §11.6) — Mnemosyne writes the prompt from memory.
 *
 * The failure to guard is the one that looks like success: a composition that
 * did not happen, followed by a perfectly good picture built from none of the
 * charter. Nothing here lets that pass silently.
 */
describe('writing the prompt from memory', () => {
  const CHARTER_KIT = {
    kits: [{
      id: 'k1',
      name: 'Mnemosyne',
      picks: [],
      browse: { workspaceId: 'w1', spine: '', pinnedOnly: false },
      charterVaultId: 'v-notes',
    }],
    activeId: 'k1',
    enabled: true,
  };

  const ROUTE_OK = {
    success: true,
    data: { routes: [{ route: 'gemini' as const, available: true, models: [{ ...IMAGE_MODEL, refsMax: 4 }] }] },
  };

  it('shows what it wrote and draws NOTHING until a human confirms', async () => {
    // 🚨 An image is billed and built from this text. A person who never read
    // it cannot be said to have asked for what came back.
    localStorage.setItem(KIT_STORAGE_KEY, JSON.stringify(CHARTER_KIT));
    mockMnemo.theia.imageRoutes.mockResolvedValue(ROUTE_OK);
    mockMnemo.model.infer.mockResolvedValue({
      success: true, text: 'A poster in ink blue with the wordmark', ragSources: [{}, {}],
    });
    await mountStudio();
    await type('post pour la v2');
    expect(await screen.findByText(/prompt Mnemosyne wrote/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue(/ink blue/)).toBeInTheDocument();
    expect(mockMnemo.theia.generateImage).not.toHaveBeenCalled();
  });

  it('announces the wait where the answer will appear', async () => {
    // 🪤 Field 2026-08-29: pressing send spun a 13px icon and changed nothing
    // else for several seconds, so Tony went looking for the picture.
    localStorage.setItem(KIT_STORAGE_KEY, JSON.stringify(CHARTER_KIT));
    mockMnemo.theia.imageRoutes.mockResolvedValue(ROUTE_OK);
    let settle: (v: unknown) => void = () => {};
    mockMnemo.model.infer.mockReturnValue(new Promise(r => { settle = r; }));
    await mountStudio();
    await type('post pour la v2');
    expect(screen.getByTestId('compose-waiting')).toBeInTheDocument();
    await act(async () => { settle({ success: true, text: 'A poster', ragSources: [{}] }); });
    // …and the wait is REPLACED by the answer, in the same box.
    expect(screen.queryByTestId('compose-waiting')).not.toBeInTheDocument();
    expect(screen.getByTestId('compose-preview')).toBeInTheDocument();
  });

  it('says how many excerpts fed it, and says zero when none did', async () => {
    localStorage.setItem(KIT_STORAGE_KEY, JSON.stringify(CHARTER_KIT));
    mockMnemo.theia.imageRoutes.mockResolvedValue(ROUTE_OK);
    mockMnemo.model.infer.mockResolvedValue({ success: true, text: 'A poster' });
    await mountStudio();
    await type('post pour la v2');
    // Not silence: "written from your memory" over nothing is a claim about a
    // corpus nobody read.
    expect(await screen.findByText(/nothing found in/i)).toBeInTheDocument();
  });

  it('draws the composed text, and labels the plane with what was ASKED', async () => {
    localStorage.setItem(KIT_STORAGE_KEY, JSON.stringify(CHARTER_KIT));
    mockMnemo.theia.imageRoutes.mockResolvedValue(ROUTE_OK);
    mockMnemo.model.infer.mockResolvedValue({ success: true, text: 'A poster in ink blue', ragSources: [{}] });
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/a.png', model: 'm', savedTo: null, ratioApplied: null },
    });
    await mountStudio();
    await type('post pour la v2');
    fireEvent.click(await screen.findByLabelText('Draw this'));
    await waitFor(() => expect(mockMnemo.theia.generateImage).toHaveBeenCalled());
    expect(mockMnemo.theia.generateImage.mock.calls[0][0].prompt).toBe('A poster in ink blue');
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
      // A board of forty tries stays readable by the human's own sentence, and
      // the paragraph that was really sent is kept next to it rather than
      // existing nowhere.
      expect(stored[0]?.prompt).toBe('post pour la v2');
      expect(stored[0]?.sentPrompt).toBe('A poster in ink blue');
    });
  });

  it('never falls back to the raw words when the writing failed', async () => {
    // 🚨 That would draw a fine picture built from none of the charter, under a
    // feature that promised the charter.
    localStorage.setItem(KIT_STORAGE_KEY, JSON.stringify(CHARTER_KIT));
    mockMnemo.theia.imageRoutes.mockResolvedValue(ROUTE_OK);
    mockMnemo.model.infer.mockResolvedValue({ success: false, error: 'NO_API_KEY' });
    await mountStudio();
    await type('post pour la v2');
    expect(await screen.findByText(/prompt could not be written/i)).toBeInTheDocument();
    expect(mockMnemo.theia.generateImage).not.toHaveBeenCalled();
  });

  it('gives the words back when the draft is cancelled', async () => {
    localStorage.setItem(KIT_STORAGE_KEY, JSON.stringify(CHARTER_KIT));
    mockMnemo.theia.imageRoutes.mockResolvedValue(ROUTE_OK);
    mockMnemo.model.infer.mockResolvedValue({ success: true, text: 'A poster', ragSources: [{}] });
    await mountStudio();
    await type('post pour la v2');
    fireEvent.click(await screen.findByLabelText('Cancel'));
    expect(screen.getByDisplayValue('post pour la v2')).toBeInTheDocument();
    expect(mockMnemo.theia.generateImage).not.toHaveBeenCalled();
  });

  it('sends the typed words untouched when no charter vault is named', async () => {
    // The path everyone had before this existed must stay byte-identical.
    mockMnemo.theia.imageRoutes.mockResolvedValue(ROUTE_OK);
    mockMnemo.theia.generateImage.mockResolvedValue({
      success: true, data: { path: 'C:/gen/a.png', model: 'm', savedTo: null, ratioApplied: null },
    });
    await mountStudio();
    await type('a moon');
    await waitFor(() => expect(mockMnemo.theia.generateImage).toHaveBeenCalled());
    expect(mockMnemo.theia.generateImage.mock.calls[0][0].prompt).toBe('a moon');
    expect(mockMnemo.model.infer).not.toHaveBeenCalled();
  });
});

/**
 * Several plans, and a size to compose for (2026-08-29).
 *
 * The dangerous moment is the first load: someone has a board under the old
 * key and the new one holds nothing. An empty studio there reads as deletion.
 */
describe('plans', () => {
  const legacyBoard = JSON.stringify([{
    id: 'old-1', prompt: 'a moon', path: 'C:/gen/a.png', model: 'm', device: '',
    route: 'gemini', aspect: '', parentId: null, status: 'ready', error: null,
    savedTo: null, stars: 0, remark: '', rot: 0, flipX: false, flipY: false,
    adjust: {}, x: 10, y: 20, w: 320, at: 1,
  }]);

  it('adopts the board that was there before plans existed', async () => {
    // 🚨 Their work is one key away. Showing an empty studio would read as
    // "my board is gone".
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('mnemo:studio_docs') ?? '{}');
      expect(stored.docs?.[0]?.boards?.[0]?.id).toBe('old-1');
    });
    // The plan menu is not a <select> any more: it names the open plan on its
    // own trigger, which is where the tidy-away action had to live.
    expect(screen.getByLabelText('Open plan')).toHaveTextContent('My plan');
  });

  it('opens a new plan empty, and keeps the first one intact', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    await act(async () => { fireEvent.click(screen.getByLabelText('New plan')); });
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('mnemo:studio_docs') ?? '{}');
      expect(stored.docs).toHaveLength(2);
      // The plan being left keeps its planes; the new one starts empty.
      expect(stored.docs[0].boards).toHaveLength(1);
      expect(stored.docs[1].boards).toHaveLength(0);
      expect(stored.activeId).toBe(stored.docs[1].id);
    });
  });

  it('🚨 a Ctrl+Z on a new plan never brings the layers of the last plan onto it', async () => {
    // A layers step holds the planes of the plan it was taken on (doc 92 §17.3).
    const two = JSON.stringify([
      JSON.parse(legacyBoard)[0],
      { ...JSON.parse(legacyBoard)[0], id: 'old-2', prompt: 'a sun', x: 400 },
    ]);
    localStorage.setItem(STORAGE_KEY, two);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    // Right-click the back plane, bring it to the front: one layers step.
    await act(async () => { fireEvent.contextMenu(screen.getByTestId('artboard-old-1')); });
    await act(async () => { fireEvent.click(screen.getByText('Bring to front')); });
    await act(async () => { fireEvent.click(screen.getByLabelText('New plan')); });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
    });
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('mnemo:studio_docs') ?? '{}');
      expect(stored.docs).toHaveLength(2);
      expect(stored.docs[1].boards).toHaveLength(0);
      // And the plan left behind kept the order it was given.
      expect(stored.docs[0].boards.map((b: { id: string }) => b.id)).toEqual(['old-2', 'old-1']);
    });
  });

  it('a removed plane comes back with Ctrl+Z, and its file is not deleted meanwhile (doc 92 §17.4)', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    mockMnemo.theia.generationDiscard.mockClear();
    await mountStudio();
    await act(async () => { fireEvent.contextMenu(screen.getByTestId('artboard-old-1')); });
    await act(async () => { fireEvent.click(screen.getByText(DELETE_PLANE)); });
    expect(screen.queryByTestId('artboard-old-1')).toBeNull();
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true })); });
    expect(screen.getByTestId('artboard-old-1')).toBeInTheDocument();
    expect(mockMnemo.theia.generationDiscard).not.toHaveBeenCalled();
    // Removed again, then another plan: now nothing can bring it back.
    await act(async () => { fireEvent.contextMenu(screen.getByTestId('artboard-old-1')); });
    await act(async () => { fireEvent.click(screen.getByText(DELETE_PLANE)); });
    await act(async () => { fireEvent.click(screen.getByLabelText('New plan')); });
    await waitFor(() => expect(mockMnemo.theia.generationDiscard).toHaveBeenCalledWith('C:/gen/a.png'));
  });

  it('« Remove from the plan » takes the plane off and keeps its file for good (doc 92 §27)', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    mockMnemo.theia.generationDiscard.mockClear();
    await mountStudio();
    await act(async () => { fireEvent.contextMenu(screen.getByTestId('artboard-old-1')); });
    await act(async () => { fireEvent.click(screen.getByText('Remove from the plan')); });
    expect(screen.queryByTestId('artboard-old-1')).toBeNull();
    // Another plan: the step can no longer be undone, and the file still stays.
    await act(async () => { fireEvent.click(screen.getByLabelText('New plan')); });
    await new Promise(r => setTimeout(r, 30));
    expect(mockMnemo.theia.generationDiscard).not.toHaveBeenCalled();
  });

  it('« Save to a vault… » hands the picture to the capture picker under the studio door (doc 92 §27)', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    mockMnemo.stickers.imageData.mockResolvedValue({ success: true, data: 'data:image/png;base64,QUJD' });
    const seen: unknown[] = [];
    const listen = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener('mnemo:capture-items', listen);
    try {
      await mountStudio();
      await act(async () => { fireEvent.contextMenu(screen.getByTestId('artboard-old-1')); });
      await act(async () => { fireEvent.click(screen.getByText('Save to a vault…')); });
      await waitFor(() => expect(seen).toHaveLength(1));
      expect(seen[0]).toEqual({
        door: 'studio',
        items: [{ bytesBase64: 'QUJD', mime: 'image/png', suggestedName: 'a.png', hint: 'image' }],
      });
    } finally {
      window.removeEventListener('mnemo:capture-items', listen);
      mockMnemo.stickers.imageData.mockResolvedValue({ success: false, error: 'MOCK_NO_IMAGE' });
    }
  });

  it('« Save to a vault… » on a picture it cannot read SAYS so and opens nothing', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    mockMnemo.stickers.imageData.mockResolvedValue({ success: false, error: 'MOCK_NO_IMAGE' });
    const listen = vi.fn();
    window.addEventListener('mnemo:capture-items', listen);
    try {
      await mountStudio();
      await act(async () => { fireEvent.contextMenu(screen.getByTestId('artboard-old-1')); });
      await act(async () => { fireEvent.click(screen.getByText('Save to a vault…')); });
      await screen.findByText('Could not read this image to save it.');
      expect(listen).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('mnemo:capture-items', listen);
    }
  });

  it('a kit picture dropped on the board is read from its path and never reaches the capture flow (doc 92 §28)', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    mockMnemo.stickers.imageData.mockClear();
    mockMnemo.stickers.imageData.mockResolvedValue({ success: false, error: 'MOCK_NO_IMAGE' });
    const above = vi.fn();
    document.addEventListener('drop', above);
    try {
      await mountStudio();
      const store = new Map([['application/x-mnemo-kit-image', 'C:/v/logo.png']]);
      const dt = { types: Array.from(store.keys()), getData: (k: string) => store.get(k) ?? '', dropEffect: 'none' };
      const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
      Object.defineProperty(e, 'dataTransfer', { value: dt });
      await act(async () => { screen.getByTestId('studio-board').dispatchEvent(e); });
      expect(e.defaultPrevented).toBe(true);
      expect(above).not.toHaveBeenCalled();
      await waitFor(() => expect(mockMnemo.stickers.imageData).toHaveBeenCalledWith('C:/v/logo.png'));
      // Unreadable here (the mock says so): the board SAYS it, and gains nothing.
      await screen.findByText('Could not read this kit image to put it on the board.');
    } finally {
      document.removeEventListener('drop', above);
    }
  });

  it('a drop that is not a kit picture is left to go on', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    const above = vi.fn();
    document.addEventListener('drop', above);
    try {
      await mountStudio();
      const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
      Object.defineProperty(e, 'dataTransfer', { value: { types: ['Files'], getData: () => '' } });
      await act(async () => { screen.getByTestId('studio-board').dispatchEvent(e); });
      expect(above).toHaveBeenCalled();
    } finally {
      document.removeEventListener('drop', above);
    }
  });

  it('a detached brand kit floats over the board and goes back with one press (doc 92 §30)', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    localStorage.setItem('mnemo_studio_kit_floating', '1');
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    const win = screen.getByRole('dialog', { name: 'Brand kit' });
    expect(win).toBeInTheDocument();
    await act(async () => { fireEvent.click(within(win).getByLabelText('Back into the palette')); });
    expect(screen.queryByRole('dialog', { name: 'Brand kit' })).toBeNull();
    expect(localStorage.getItem('mnemo_studio_kit_floating')).toBe('0');
  });

  it('another window asks for the kits: the panel comes out; a saved kit is announced to the windows that offer it', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    const changed = vi.fn();
    window.addEventListener('mnemo:brand-kits-changed', changed);
    try {
      await mountStudio();
      expect(screen.queryByRole('dialog', { name: 'Brand kit' })).toBeNull();
      // The review's "Manage kits".
      await act(async () => { window.dispatchEvent(new Event('mnemo:image-studio-show-kits')); });
      expect(screen.getByRole('dialog', { name: 'Brand kit' })).toBeInTheDocument();
      // Every save of the kits is said (the mount writes them once).
      expect(changed).toHaveBeenCalled();
    } finally {
      window.removeEventListener('mnemo:brand-kits-changed', changed);
    }
  });

  it('a kit an agent pushed is merged and saved by the studio, never made the active one, and not twice', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    const row = { id: 'agent-brand', name: 'Brand', by: 'Cursor', at: 10, picks: [{ filePath: 'C:/k/agent-brand/1.png', name: 'logo.png' }] };
    mockMnemo.theia.pushedKits.mockResolvedValue({ success: true, data: [row] });
    try {
      await mountStudio();
      await waitFor(() => expect(JSON.parse(localStorage.getItem('mnemo:studio_brand_kits') ?? '{}').kits?.map((k: { id: string }) => k.id)).toEqual(['agent-brand']));
      const saved = JSON.parse(localStorage.getItem('mnemo:studio_brand_kits') ?? '{}');
      expect(saved.enabled).toBe(false);
      expect(saved.pushedSeen).toEqual({ 'agent-brand': 10 });
    } finally {
      mockMnemo.theia.pushedKits.mockResolvedValue({ success: true, data: [] });
    }
  });

  it('a dragged plane goes back where it was with Ctrl+Z, in one press', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    const board = screen.getByTestId('studio-board');
    const plane = screen.getByTestId('artboard-old-1');
    const left0 = plane.style.left;
    await act(async () => { fireEvent.pointerDown(plane, { button: 0, clientX: 100, clientY: 100 }); });
    for (const x of [120, 140, 160]) {
      await act(async () => { fireEvent.pointerMove(board, { clientX: x, clientY: 100 }); });
      await act(async () => { await new Promise(r => setTimeout(r, 20)); });
    }
    await act(async () => { fireEvent.pointerUp(board, { clientX: 160, clientY: 100 }); });
    expect(screen.getByTestId('artboard-old-1').style.left).not.toBe(left0);
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true })); });
    expect(screen.getByTestId('artboard-old-1').style.left).toBe(left0);
  });

  it('Ctrl+X in one plan, Ctrl+V in another: the plane moves, and its file is never deleted (doc 92 §17.5)', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    mockMnemo.theia.generationDiscard.mockClear();
    await mountStudio();
    const ctrl = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, cancelable: true }));
    // A press on the plane picks it and makes the studio the place being worked in.
    await act(async () => { fireEvent.pointerDown(screen.getByTestId('artboard-old-1'), { button: 0 }); });
    await act(async () => { fireEvent.pointerUp(screen.getByTestId('studio-board')); });
    await act(async () => { ctrl('x'); });
    expect(screen.queryByTestId('artboard-old-1')).toBeNull();
    await act(async () => { fireEvent.click(screen.getByLabelText('New plan')); });
    // Ctrl+V is the paste event itself (the system clipboard has no marker in jsdom).
    await act(async () => { pasteEvent(); });
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('mnemo:studio_docs') ?? '{}');
      expect(stored.docs[0].boards).toHaveLength(0);
      expect(stored.docs[1].boards).toHaveLength(1);
      expect(stored.docs[1].boards[0].path).toBe('C:/gen/a.png');
    });
    expect(mockMnemo.theia.generationDiscard).not.toHaveBeenCalled();
  });

  it('a Ctrl+Z pressed while working in another window is left to that window', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    await act(async () => { fireEvent.contextMenu(screen.getByTestId('artboard-old-1')); });
    await act(async () => { fireEvent.click(screen.getByText(DELETE_PLANE)); });
    // Another window of the canvas takes the hand.
    const other = document.createElement('div');
    other.setAttribute('data-widget-id', 'notes-1');
    document.body.appendChild(other);
    await act(async () => { fireEvent.pointerDown(other); });
    const e = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true });
    await act(async () => { window.dispatchEvent(e); });
    expect(e.defaultPrevented).toBe(false);
    expect(screen.queryByTestId('artboard-old-1')).toBeNull();
    other.remove();
  });

  it('Ctrl+A picks every plane, Suppr removes them, Ctrl+Z brings them back (doc 92 §17.6)', async () => {
    const two = JSON.stringify([
      JSON.parse(legacyBoard)[0],
      { ...JSON.parse(legacyBoard)[0], id: 'old-2', prompt: 'a sun', x: 400, y: 90 },
    ]);
    localStorage.setItem(STORAGE_KEY, two);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    const k = (key: string, init: KeyboardEventInit = {}) =>
      window.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true, ...init }));
    await act(async () => { fireEvent.pointerDown(screen.getByTestId('studio-board'), { button: 0 }); });
    await act(async () => { fireEvent.pointerUp(screen.getByTestId('studio-board')); });
    await act(async () => { k('a', { ctrlKey: true }); });
    // Two picked: the bar that acts on several appears.
    expect(screen.getByTestId('align-bar')).toBeInTheDocument();
    await act(async () => { k('Delete'); });
    expect(screen.queryByTestId('artboard-old-1')).toBeNull();
    expect(screen.queryByTestId('artboard-old-2')).toBeNull();
    await act(async () => { k('z', { ctrlKey: true }); });
    expect(screen.getByTestId('artboard-old-1')).toBeInTheDocument();
    expect(screen.getByTestId('artboard-old-2')).toBeInTheDocument();
  });

  it('arrows nudge the picked plane, and a run of presses is one Ctrl+Z', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    const plane = () => screen.getByTestId('artboard-old-1');
    const left0 = plane().style.left;
    await act(async () => { fireEvent.pointerDown(plane(), { button: 0 }); });
    await act(async () => { fireEvent.pointerUp(screen.getByTestId('studio-board')); });
    for (let i = 0; i < 3; i++) {
      await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, cancelable: true })); });
    }
    expect(plane().style.left).not.toBe(left0);
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true })); });
    expect(plane().style.left).toBe(left0);
  });

  it('reads the text of a picture, frames each line on it, and hands a line to the zone tool (doc 92 §20)', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    mockMnemo.theia.textLines.mockResolvedValueOnce({
      success: true,
      data: { lines: [{ text: 'SOLDES -50%', score: 0.96, box: [[60, 85], [663, 85], [663, 155], [60, 155]] }], w: 900, h: 360 },
    });
    await mountStudio();
    await act(async () => { fireEvent.pointerDown(screen.getByTestId('artboard-old-1'), { button: 0 }); });
    await act(async () => { fireEvent.pointerUp(screen.getByTestId('studio-board')); });
    // The rail acts on press and release (a long press opens its variants).
    await act(async () => { fireEvent.pointerDown(screen.getByLabelText('Read the text')); });
    await act(async () => { fireEvent.pointerUp(screen.getByLabelText('Read the text')); });
    expect(mockMnemo.theia.textLines).toHaveBeenCalledWith('C:/gen/a.png');
    await waitFor(() => expect(screen.getByTestId('text-scan')).toHaveTextContent('SOLDES -50%'));
    // The line is framed ON the picture, where it is.
    await act(async () => { fireEvent.click(screen.getByTestId('text-box-0')); });
    fireEvent.change(screen.getByLabelText('New text'), { target: { value: 'PROMO -30%' } });
    await act(async () => { fireEvent.click(screen.getByTestId('text-edit-ai')); });
    // The zone tool, already drawn over the line and already worded.
    expect(screen.getByTestId('crop-overlay')).toBeInTheDocument();
    const promptBox = screen.getByPlaceholderText('Describe the image you want…') as HTMLTextAreaElement;
    expect(promptBox.value).toContain('SOLDES -50%');
    expect(promptBox.value).toContain('PROMO -30%');
  });

  it('locally: the line is erased into a new file and the new words land as a text layer, both undoable', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    mockMnemo.theia.textLines.mockResolvedValueOnce({
      success: true,
      data: { lines: [{ text: 'SOLDES', score: 0.96, box: [[60, 85], [663, 85], [663, 155], [60, 155]] }], w: 900, h: 360 },
    });
    mockMnemo.theia.textErase.mockResolvedValueOnce({ success: true, data: { path: 'C:/gen/untext.png' } });
    // jsdom never decodes a picture: this one does, so the colour read settles (on white: no canvas here).
    vi.stubGlobal('Image', class {
      naturalWidth = 900; naturalHeight = 360; onload: (() => void) | null = null; onerror: (() => void) | null = null;
      set src(_v: string) { setTimeout(() => this.onload?.(), 0); }
    });
    await mountStudio();
    await act(async () => { fireEvent.pointerDown(screen.getByTestId('artboard-old-1'), { button: 0 }); });
    await act(async () => { fireEvent.pointerUp(screen.getByTestId('studio-board')); });
    await act(async () => { fireEvent.pointerDown(screen.getByLabelText('Read the text')); });
    await act(async () => { fireEvent.pointerUp(screen.getByLabelText('Read the text')); });
    await waitFor(() => expect(screen.getByTestId('text-line-0')).toBeInTheDocument());
    await act(async () => { fireEvent.click(screen.getByTestId('text-box-0')); });
    fireEvent.change(screen.getByLabelText('New text'), { target: { value: 'PROMO' } });
    await act(async () => { fireEvent.click(screen.getByTestId('text-edit-local')); });
    // The eraser got the OCR's own quad for that line, on the plane's file.
    await waitFor(() => expect(mockMnemo.theia.textErase)
      .toHaveBeenCalledWith('C:/gen/a.png', [[[60, 85], [663, 85], [663, 155], [60, 155]]]));
    await waitFor(() => expect(screen.getByDisplayValue('PROMO')).toBeInTheDocument());
    const stored = () => JSON.parse(localStorage.getItem('mnemo:studio_docs') ?? '{}');
    await waitFor(() => expect(stored().docs[0].boards.find((b: { id: string }) => b.id === 'old-1').path).toBe('C:/gen/untext.png'));
    // Ctrl+Z twice: the text layer goes, then the original picture comes back.
    const z = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true }));
    await act(async () => { z(); });
    expect(screen.queryByDisplayValue('PROMO')).toBeNull();
    await act(async () => { z(); });
    await waitFor(() => expect(stored().docs[0].boards.find((b: { id: string }) => b.id === 'old-1').path).toBe('C:/gen/a.png'));    vi.unstubAllGlobals();
  });

  it('without the OCR engine, says so and offers the settings, never "no text"', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    await act(async () => { fireEvent.pointerDown(screen.getByTestId('artboard-old-1'), { button: 0 }); });
    await act(async () => { fireEvent.pointerUp(screen.getByTestId('studio-board')); });
    // The rail acts on press and release (a long press opens its variants).
    await act(async () => { fireEvent.pointerDown(screen.getByLabelText('Read the text')); });
    await act(async () => { fireEvent.pointerUp(screen.getByLabelText('Read the text')); });
    await waitFor(() => expect(screen.getByTestId('text-open-settings')).toBeInTheDocument());
    expect(screen.queryByText('No text found in this picture.')).toBeNull();
  });

  it('the rail writes a text with nothing picked, styled in italic, and Ctrl+Z takes it away (doc 92 §22)', async () => {
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    const add = screen.getByLabelText('Add text');
    expect(add).not.toBeDisabled();
    await act(async () => { fireEvent.pointerDown(add); });
    await act(async () => { fireEvent.pointerUp(add); });
    const box = await screen.findByPlaceholderText('Type here…');
    // The type floats over the board beside the text; the palette keeps its shape.
    expect(screen.getByTestId('text-toolbar')).toBeInTheDocument();
    expect(within(screen.getByTestId('studio-palette')).queryByTestId('text-style-italic')).toBeNull();
    fireEvent.change(box, { target: { value: 'Grand titre' } });
    await act(async () => { fireEvent.click(screen.getByTestId('text-style-italic')); });
    expect((screen.getByDisplayValue('Grand titre') as HTMLTextAreaElement).style.fontStyle).toBe('italic');
    // Opacity from the same bar, onto the plane's one filter (doc 92 §23).
    const bar = screen.getByTestId('text-toolbar');
    fireEvent.change(within(bar).getByLabelText('Opacity'), { target: { value: '40' } });
    const picture = screen.getByDisplayValue('Grand titre').closest('[data-testid^="picture-"]') as HTMLElement;
    expect(picture.style.filter).toBe('opacity(40%)');
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true })); });
    expect(picture.style.filter).toBe('');
    // Undo the italic, the typing, then the text itself.
    const z = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true }));
    await act(async () => { z(); });
    await act(async () => { z(); });
    await act(async () => { z(); });
    expect(screen.queryByPlaceholderText('Type here…')).toBeNull();
  });

  it('the text bar is for ONE picked text: never on a picture, never on a group', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    await act(async () => { fireEvent.pointerDown(screen.getByTestId('artboard-old-1'), { button: 0 }); });
    await act(async () => { fireEvent.pointerUp(screen.getByTestId('studio-board')); });
    expect(screen.queryByTestId('text-toolbar')).toBeNull();
    const add = screen.getByLabelText('Add text');
    await act(async () => { fireEvent.pointerDown(add); });
    await act(async () => { fireEvent.pointerUp(add); });
    expect(screen.getByTestId('text-toolbar')).toBeInTheDocument();
    // Ctrl+A picks both planes: the bar goes, the group bar comes.
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, cancelable: true })); });
    expect(screen.queryByTestId('text-toolbar')).toBeNull();
    expect(screen.getByTestId('align-bar')).toBeInTheDocument();
  });

  it('a split lands with the background at the BOTTOM of the stack (doc 92 §25)', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({
      success: true,
      data: { routes: [{ route: 'openrouter' as const, available: true, layers: true, models: [{ ...IMAGE_MODEL, refsMax: 0 }] }] },
    });
    mockMnemo.stickers.imageData.mockResolvedValue({ success: true, data: 'data:image/png;base64,AAAA' });
    // As the model answers: front first, the background last.
    mockMnemo.theia.decomposeLayers.mockResolvedValueOnce({
      success: true, data: { paths: ['C:/gen/l-1.png', 'C:/gen/l-2.png', 'C:/gen/l-bg.png'], model: 'ming-layer' },
    });
    await mountStudio();
    await act(async () => { fireEvent.pointerDown(screen.getByTestId('artboard-old-1'), { button: 0 }); });
    await act(async () => { fireEvent.pointerUp(screen.getByTestId('studio-board')); });
    await waitFor(() => expect(screen.getByTestId('layers-split')).not.toBeDisabled());
    await act(async () => { fireEvent.click(screen.getByTestId('layers-split')); });
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('mnemo:studio_docs') ?? '{}');
      const paths = stored.docs[0].boards.map((b: { path: string | null }) => b.path);
      // Back first: the source, then the background, then the layers up to the front one.
      expect(paths).toEqual(['C:/gen/a.png', 'C:/gen/l-bg.png', 'C:/gen/l-2.png', 'C:/gen/l-1.png']);
    });
    mockMnemo.stickers.imageData.mockResolvedValue({ success: false, error: 'MOCK_NO_IMAGE' });
  });

  it('comes back to a plan with its planes still on it', async () => {
    localStorage.setItem(STORAGE_KEY, legacyBoard);
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    await act(async () => { fireEvent.click(screen.getByLabelText('New plan')); });
    await act(async () => { fireEvent.click(screen.getByLabelText('Open plan')); });
    await act(async () => { fireEvent.click(screen.getByText('My plan')); });
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('mnemo:studio_docs') ?? '{}');
      expect(stored.activeId).toBe(stored.docs[0].id);
      expect(stored.docs[0].boards).toHaveLength(1);
    });
  });

  it('renames from the bar, where the name is', async () => {
    // 🪤 It lived only in the palette, behind a fold, and Tony went looking for
    // it in the bar. A control you have to be told about is not there.
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    await act(async () => { fireEvent.click(screen.getByLabelText('Rename this plan')); });
    const box = screen.getByLabelText('Plan name') as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'Campagne v2' } });
    await act(async () => { fireEvent.keyDown(box, { key: 'Enter' }); });
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('mnemo:studio_docs') ?? '{}');
      expect(stored.docs[0].name).toBe('Campagne v2');
    });
  });

  it('gives the old name back when a rename is escaped', async () => {
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    await act(async () => { fireEvent.click(screen.getByLabelText('Rename this plan')); });
    const box = screen.getByLabelText('Plan name') as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'oops' } });
    await act(async () => { fireEvent.keyDown(box, { key: 'Escape' }); });
    // Looking away must not commit a rename someone changed their mind about.
    expect(screen.getByLabelText('Open plan')).toBeInTheDocument();
    // The plans are written once the board has been still for a moment.
    await waitFor(() => expect(localStorage.getItem('mnemo:studio_docs')).not.toBeNull());
    const stored = JSON.parse(localStorage.getItem('mnemo:studio_docs') ?? '{}');
    expect(stored.docs[0].name).not.toBe('oops');
  });

  it('writes the plans after a pause, not on every change', async () => {
    // 🪤 A drag changes the board on every pointer move, and serialising every
    // plan that often made moving a plane stutter (field 2026-09-29).
    vi.useFakeTimers();
    try {
      await mountStudio();
      expect(localStorage.getItem('mnemo:studio_docs')).toBeNull();
      await act(async () => { vi.advanceTimersByTime(450); });
      expect(localStorage.getItem('mnemo:studio_docs')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not lose a pending write when the studio closes', async () => {
    vi.useFakeTimers();
    try {
      await mountStudio();
      expect(localStorage.getItem('mnemo:studio_docs')).toBeNull();
      cleanup();
      expect(localStorage.getItem('mnemo:studio_docs')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says what a size actually produces, in the selector itself', async () => {
    // 🚨 "A4" alone is not a pixel size. Someone picks it for the centimetres
    // and gets pixels; both are on the row.
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    const sizes = screen.getByLabelText('Plan size') as HTMLSelectElement;
    const labels = [...sizes.options].map(o => o.textContent);
    expect(labels).toContain('A4 · 21 × 29.7 cm · 2480 × 3508 px');
    expect(labels[0]).toBe('Infinite plane');
  });

  it('draws the frame only once a size is chosen', async () => {
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    // The infinite plane has no frame: an empty rectangle on it would be a
    // boundary that does not exist.
    expect(screen.queryByTestId('studio-frame')).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Plan size'), { target: { value: 'a4' } });
    });
    expect(screen.getByTestId('studio-frame')).toBeInTheDocument();
  });

  it('keeps the size with the plan it belongs to', async () => {
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Plan size'), { target: { value: 'a4' } });
    });
    await act(async () => { fireEvent.click(screen.getByLabelText('New plan')); });
    // A new plan is its own document: it does not inherit the last one's paper.
    expect((screen.getByLabelText('Plan size') as HTMLSelectElement).value).toBe('free');
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('mnemo:studio_docs') ?? '{}');
      expect(stored.docs[0].formatId).toBe('a4');
      expect(stored.docs[1].formatId).toBe('free');
    });
  });
});

describe('turning the working plane', () => {
  it('turns the eye by a quarter, and says so', async () => {
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    // Straight by default: no transform is not the same as rotate(0deg).
    expect(screen.getByTestId('studio-world').style.transform).toBe('');
    await act(async () => { fireEvent.click(screen.getByLabelText('Turn the working plane')); });
    expect(screen.getByTestId('studio-world').style.transform).toBe('rotate(90deg)');
  });

  it('puts it straight on a double click, which is the way back', async () => {
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    const btn = screen.getByLabelText('Turn the working plane');
    await act(async () => { fireEvent.click(btn); });
    await act(async () => { fireEvent.doubleClick(btn); });
    expect(screen.getByTestId('studio-world').style.transform).toBe('');
  });

  it('keeps the angle with the plan it belongs to', async () => {
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    await act(async () => { fireEvent.click(screen.getByLabelText('Turn the working plane')); });
    await act(async () => { fireEvent.click(screen.getByLabelText('New plan')); });
    // A new plan is its own document: it does not inherit a tilted head.
    expect(screen.getByTestId('studio-world').style.transform).toBe('');
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('mnemo:studio_docs') ?? '{}');
      expect(stored.docs[0].view.rot).toBe(90);
      expect(stored.docs[1].view.rot).toBe(0);
    });
  });

  it('opens the tools by default, because that is the point of the room', async () => {
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    expect(screen.getByTestId('studio-palette')).toBeInTheDocument();
  });
});

describe('the plan menu', () => {
  it('puts a plan away from the row that names it', async () => {
    // A native <select> cannot carry a button in a row, which is why this menu
    // is its own component.
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{
      id: 'old-1', prompt: 'a moon', path: 'C:/gen/a.png', model: 'm', device: '',
      route: 'gemini', aspect: '', parentId: null, status: 'ready', error: null,
      savedTo: null, stars: 0, remark: '', rot: 0, flipX: false, flipY: false,
      adjust: {}, x: 10, y: 20, w: 320, at: 1,
    }]));
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    await act(async () => { fireEvent.click(screen.getByLabelText('New plan')); });
    await act(async () => { fireEvent.click(screen.getByLabelText('Open plan')); });
    await act(async () => { fireEvent.click(screen.getByLabelText('Put this plan away · My plan')); });
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('mnemo:studio_docs') ?? '{}');
      // Put away, NOT deleted: it is still in the file, with its plane.
      expect(stored.docs[0].archived).toBe(true);
      expect(stored.docs[0].boards).toHaveLength(1);
    });
  });

  it('offers no way to put the last open plan away', async () => {
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    await act(async () => { fireEvent.click(screen.getByLabelText('Open plan')); });
    // One plan open: a studio with nothing open has nothing to draw into, so
    // the action is absent rather than present and refusing.
    expect(screen.queryByLabelText(/Put this plan away ·/)).not.toBeInTheDocument();
  });
});

describe('words on the board', () => {
  it('drops a text plane you can type into straight away', async () => {
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    await act(async () => { fireEvent.click(screen.getByLabelText('Add a text')); });
    const box = screen.getByLabelText('Text') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'MNEMOSYNE' } });
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('mnemo:studio_docs') ?? '{}');
      expect(stored.docs[0].boards[0].text.value).toBe('MNEMOSYNE');
    });
  });

  it('refuses the picture tools on it, by name', async () => {
    // ⛔ A text plane has no file. Acting on it would fail somewhere far from
    // the click that asked.
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    await act(async () => { fireEvent.click(screen.getByLabelText('Add a text')); });
    // The rail carries the reason on the control it disables: a refusal far
    // from the button it concerns is a refusal nobody connects to anything.
    await waitFor(() => {
      const titled = [...document.querySelectorAll('[title]')]
        .map(el => el.getAttribute('title') ?? '');
      expect(titled.some(x => /picture tools need a picture/i.test(x))).toBe(true);
    });
  });

  it('opens its type panel on the plane you picked', async () => {
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    await act(async () => { fireEvent.click(screen.getByLabelText('Add a text')); });
    // 🪤 The palette seeds its folded state ONCE, on mount. A module that
    // appears later never got seeded, so openByDefault did nothing and the
    // panel rendered as a header with no body.
    expect(screen.getByLabelText('Size')).toBeInTheDocument();
    expect(screen.getByLabelText('Typeface')).toBeInTheDocument();
  });
});

/**
 * Which doors are worth listing (2026-08-29).
 *
 * ⛔ A provider you never configured is not a broken door, it is a door you do
 * not have. And a reason that names the wrong provider sends someone to
 * configure something they were not using.
 */
describe('the doors on offer', () => {
  const withKeys = {
    success: true,
    data: {
      routes: [
        { route: 'gemini' as const, available: true, models: [IMAGE_MODEL] },
        { route: 'xai' as const, available: false, reason: 'NO_API_KEY', models: [] },
        { route: 'vertex' as const, available: false, reason: 'NO_SERVICE_ACCOUNT', models: [] },
        { route: 'local' as const, available: false, reason: 'LOCAL_ENGINE_NOT_INSTALLED', models: [] },
      ],
    },
  };

  it('leaves out the providers nothing was ever set up for', async () => {
    mockMnemo.theia.imageRoutes.mockResolvedValue(withKeys);
    await mountStudio();
    const picker = screen.getByLabelText('Draw with') as HTMLSelectElement;
    const values = [...picker.options].map(o => o.value);
    expect(values).toContain('gemini');
    expect(values).not.toContain('xai');
    expect(values).not.toContain('vertex');
    // Not configured is one thing; not INSTALLED is another, and its panel is
    // how you install it.
    expect(values).toContain('local');
  });

  it('shows every door when nothing at all is configured', async () => {
    // 🚨 An empty selector would be a studio with no way to learn what exists.
    mockMnemo.theia.imageRoutes.mockResolvedValue({
      success: true,
      data: {
        routes: [
          { route: 'gemini' as const, available: false, reason: 'NO_API_KEY', models: [] },
          { route: 'xai' as const, available: false, reason: 'NO_API_KEY', models: [] },
        ],
      },
    });
    await mountStudio();
    const picker = screen.getByLabelText('Draw with') as HTMLSelectElement;
    expect([...picker.options].map(o => o.value)).toEqual(['gemini', 'xai']);
  });

  it('names the door you picked, not the one it used to name', async () => {
    // 🚨 Choosing Grok answered "no Gemini key yet".
    mockMnemo.theia.imageRoutes.mockResolvedValue({
      success: true,
      data: {
        routes: [
          { route: 'gemini' as const, available: false, reason: 'NO_API_KEY', models: [] },
          { route: 'xai' as const, available: false, reason: 'NO_API_KEY', models: [] },
        ],
      },
    });
    await mountStudio();
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Draw with'), { target: { value: 'xai' } });
    });
    expect(await screen.findByText(/Grok.*no key configured yet/i)).toBeInTheDocument();
    // 🚨 The old sentence named Gemini whatever door you picked. The claim is
    // about the SENTENCE, not the picker, which legitimately lists Gemini.
    expect(screen.queryByText(/Gemini.*no key configured yet/i)).not.toBeInTheDocument();
  });
});

/**
 * The distance view (2026-08-29).
 *
 * 🚨 The studio is mostly TOOL, and all of it stops being legible long before
 * the pictures do. From far away it is what covers the only thing worth looking
 * at from there.
 */
describe('seen from far away', () => {
  it('keeps the plane and drops the workshop', async () => {
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    // Near: the bench is there.
    expect(screen.getByLabelText('Draw with')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Describe the image you want…')).toBeInTheDocument();

    // The canvas keeps the zoom in a module, and the event only says it
    // changed: setting it is what the hook reads back.
    const { setCanvasZoom } = await import('../canvas/canvasPan');
    await act(async () => { setCanvasZoom(0.2); });
    await act(async () => { await new Promise(r => requestAnimationFrame(() => r(null))); });

    // Far: the board, and nothing around it.
    expect(screen.getByTestId('studio-board')).toBeInTheDocument();
    expect(screen.queryByLabelText('Draw with')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Describe the image you want…')).not.toBeInTheDocument();

    // 🪤 The zoom lives in a MODULE, not in this component: leaving it far would
    // put every test that runs after this one in the distance view.
    await act(async () => { setCanvasZoom(1); });
  });

  it('🚨 an EMPTY studio keeps a surface — scenery with no picture is a disappearance', async () => {
    // Nothing seeded: no plane, no page. Bare window + bare board + nothing to
    // paint = a window that is still on the plane, still takes the clicks, and
    // shows nothing at all (field 2026-08-30).
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    const { setCanvasZoom } = await import('../canvas/canvasPan');
    await act(async () => { setCanvasZoom(0.2); });
    await act(async () => { await new Promise(r => requestAnimationFrame(() => r(null))); });

    const board = screen.getByTestId('studio-board');
    expect(board.style.background).toContain('--bg-surface');
    expect(board.style.background).not.toBe('transparent');

    await act(async () => { setCanvasZoom(1); });
  });

  it('drops that surface again as soon as there IS a picture to stand there', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{
      id: 'ab-far', x: 0, y: 0, w: 320, prompt: 'a moon', path: 'C:/gen/moon.png',
      model: 'm', route: 'gemini', aspect: '', parentId: null, status: 'ready', error: null,
      savedTo: null, at: 1,
    }]));
    mockMnemo.theia.imageRoutes.mockResolvedValue({ success: true, data: { routes: ROUTES } });
    await mountStudio();
    const { setCanvasZoom } = await import('../canvas/canvasPan');
    await act(async () => { setCanvasZoom(0.2); });
    await act(async () => { await new Promise(r => requestAnimationFrame(() => r(null))); });

    expect(screen.getByTestId('studio-board').style.background).toBe('transparent');

    await act(async () => { setCanvasZoom(1); });
  });
});
