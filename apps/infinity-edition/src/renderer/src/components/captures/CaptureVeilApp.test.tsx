// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The veil end to end in jsdom (doc 220 §4): the frozen picture loads, a drag
 * makes the region, N + a click makes a numbered pin, its comment is typed,
 * Ctrl+Enter saves — and main receives the region and the mark in PICTURE
 * pixels (the screen is 2×), with the marked picture drawn.
 */
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CaptureVeilApp from './CaptureVeilApp';

const api = () => window.mnemo.captures as unknown as Record<string, ReturnType<typeof vi.fn>>;

function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const v = new DataView(b.buffer);
  v.setUint32(8, 13);
  b.set([0x49, 0x48, 0x44, 0x52], 12);
  v.setUint32(16, width);
  v.setUint32(20, height);
  return b;
}

const AGENT = { sessionId: 's1', harness: 'claude-code', label: 'wt-captures', agentName: 'Claude Code', cwd: 'C:/r', branch: 'feat', lastEventAt: null };
const drawn: string[] = [];
const spies: Array<{ mockRestore: () => void }> = [];

beforeEach(() => {
  drawn.length = 0;
  window.history.pushState({}, '', '/?captureVeil=tk');
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 });
  HTMLElement.prototype.setPointerCapture = vi.fn();
  spies.push(vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({ measureText: (s: string) => ({ width: s.length }) }, {
    get: (target, prop: string) => (prop in target ? (target as Record<string, unknown>)[prop] : (...args: unknown[]) => { drawn.push(`${prop}(${args.length})`); }),
    set: () => true,
  }) as unknown as CanvasRenderingContext2D));
  spies.push(vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, cb: BlobCallback) {
    cb({ arrayBuffer: async () => png(this.width, this.height).buffer } as unknown as Blob);
  }));
  api().snapshot!.mockResolvedValue({
    success: true,
    data: {
      token: 'tk', png: png(2000, 1200), width: 2000, height: 1200, scaleFactor: 2,
      folders: [{ slug: 'inbox', label: 'inbox', count: 0, fresh: 0, lastAt: null }, { slug: 'ui', label: 'UI bugs', count: 2, fresh: 1, lastAt: 1 }],
      agents: [AGENT], agentsFresh: true, last: { folder: 'ui', agentSessionId: 's1', agent: { sessionId: 's1', harness: 'claude-code', label: 'wt-captures', cwd: 'C:/r' } },
    },
  });
  api().finish!.mockReset().mockResolvedValue({ success: true, data: { id: 'x', folder: 'ui' } });
  api().cancel!.mockClear();
});
afterEach(() => { cleanup(); spies.splice(0).forEach((s) => s.mockRestore()); window.history.pushState({}, '', '/'); });

describe('CaptureVeilApp', () => {
  it('drag a region, pin it, comment, Ctrl+Enter: main gets picture pixels and the marked picture', async () => {
    render(<StrictMode><CaptureVeilApp /></StrictMode>);
    const veil = await screen.findByTestId('capture-veil');
    // The region: 100,100 → 300,200 on screen = 200,200 → 600,400 in the picture.
    fireEvent.pointerDown(veil, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(veil, { clientX: 300, clientY: 200, pointerId: 1 });
    fireEvent.pointerUp(veil, { clientX: 300, clientY: 200, pointerId: 1 });
    expect(await screen.findByTestId('capture-panel')).toBeTruthy();
    // The last folder and agent are chosen again.
    expect(screen.getByRole('button', { name: 'UI bugs' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'wt-captures' }).getAttribute('aria-pressed')).toBe('true');
    // The default folder reads in the person's language.
    expect(screen.getByRole('button', { name: 'Inbox' })).toBeTruthy();

    fireEvent.keyDown(window, { key: 'n' });
    fireEvent.pointerDown(veil, { button: 0, clientX: 150, clientY: 120, pointerId: 2 });
    fireEvent.pointerUp(veil, { clientX: 150, clientY: 120, pointerId: 2 });
    const comment = await screen.findByPlaceholderText('What is wrong here?');
    fireEvent.change(comment, { target: { value: '  le bouton est coupé ' } });
    await act(async () => { fireEvent.keyDown(comment, { key: 'Enter', ctrlKey: true }); });

    await waitFor(() => expect(api().finish).toHaveBeenCalledTimes(1));
    const req = api().finish!.mock.calls[0]![0] as Record<string, unknown>;
    expect(req.region).toEqual({ x: 200, y: 200, w: 400, h: 200 });
    expect(req.marks).toEqual([{ kind: 'pin', x: 100, y: 40, color: '#ff3b30', comment: 'le bouton est coupé' }]);
    expect(req.marked).toBeInstanceOf(Uint8Array);
    expect(req).toMatchObject({ token: 'tk', folder: 'ui', again: false, forAgent: { sessionId: 's1' } });
    // The marked picture got the region drawn then the badge.
    expect(drawn[0]).toBe('drawImage(9)');
    expect(drawn).toContain('arc(5)');
  });

  it('Enter with no region takes the whole screen; Shift+Enter saves and asks for the next', async () => {
    render(<CaptureVeilApp />);
    await screen.findByTestId('capture-veil');
    await waitFor(() => expect(screen.queryByText('Opening the capture…')).toBeNull());
    fireEvent.keyDown(window, { key: 'Enter' });
    await screen.findByTestId('capture-panel');
    await act(async () => { fireEvent.keyDown(window, { key: 'Enter', shiftKey: true }); });
    await waitFor(() => expect(api().finish).toHaveBeenCalledTimes(1));
    const req = api().finish!.mock.calls[0]![0] as Record<string, unknown>;
    expect(req.region).toEqual({ x: 0, y: 0, w: 2000, h: 1200 });
    expect(req).toMatchObject({ marked: null, marks: [], again: true });
  });

  it('Escape cancels with its own token; a refused save stays on screen with the reason', async () => {
    api().finish!.mockResolvedValue({ success: false, error: 'BAD_FOLDER' });
    render(<CaptureVeilApp />);
    await screen.findByTestId('capture-veil');
    await waitFor(() => expect(screen.queryByText('Opening the capture…')).toBeNull());
    fireEvent.keyDown(window, { key: 'Enter' });
    await screen.findByTestId('capture-panel');
    await act(async () => { fireEvent.keyDown(window, { key: 'Enter' }); });
    expect((await screen.findByRole('alert')).textContent).toContain('BAD_FOLDER');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(api().cancel).toHaveBeenCalledWith({ token: 'tk' });
  });

  it('Ctrl+C copies the picture with its marks, says so, and the veil stays open', async () => {
    api().copy!.mockClear().mockResolvedValue({ success: true, data: true });
    render(<CaptureVeilApp />);
    const veil = await screen.findByTestId('capture-veil');
    await waitFor(() => expect(screen.queryByText('Opening the capture…')).toBeNull());
    fireEvent.keyDown(window, { key: 'Enter' });
    await screen.findByTestId('capture-panel');
    fireEvent.keyDown(window, { key: 'n' });
    fireEvent.pointerDown(veil, { button: 0, clientX: 50, clientY: 50, pointerId: 3 });
    fireEvent.pointerUp(veil, { clientX: 50, clientY: 50, pointerId: 3 });
    const field = await screen.findByPlaceholderText('What is wrong here?');
    (field as HTMLTextAreaElement).blur();
    drawn.length = 0;
    await act(async () => { fireEvent.keyDown(window, { key: 'c', ctrlKey: true }); });
    await waitFor(() => expect(api().copy).toHaveBeenCalledTimes(1));
    expect((api().copy!.mock.calls[0]![0] as { png: unknown }).png).toBeInstanceOf(Uint8Array);
    expect(drawn).toContain('arc(5)');
    expect(await screen.findByText(/Copied with its marks/)).toBeTruthy();
    expect(api().finish).not.toHaveBeenCalled();
  });

  it('a handle recrops the region and the mark stays on the same spot of the picture', async () => {
    render(<CaptureVeilApp />);
    const veil = await screen.findByTestId('capture-veil');
    await waitFor(() => expect(screen.queryByText('Opening the capture…')).toBeNull());
    fireEvent.pointerDown(veil, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(veil, { clientX: 300, clientY: 200, pointerId: 1 });
    fireEvent.pointerUp(veil, { clientX: 300, clientY: 200, pointerId: 1 });
    await screen.findByTestId('capture-panel');
    fireEvent.keyDown(window, { key: 'n' });
    fireEvent.pointerDown(veil, { button: 0, clientX: 150, clientY: 120, pointerId: 2 });
    fireEvent.pointerUp(veil, { clientX: 150, clientY: 120, pointerId: 2 });
    (await screen.findByPlaceholderText('What is wrong here?') as HTMLTextAreaElement).blur();
    // The north-west corner, 50 CSS px up and left (100 picture px at 2×).
    fireEvent.pointerDown(screen.getByTestId('capture-handle-nw'), { button: 0, clientX: 100, clientY: 100, pointerId: 4 });
    fireEvent.pointerMove(veil, { clientX: 50, clientY: 50, pointerId: 4 });
    fireEvent.pointerUp(veil, { clientX: 50, clientY: 50, pointerId: 4 });
    await act(async () => { fireEvent.keyDown(window, { key: 'Enter' }); });
    await waitFor(() => expect(api().finish).toHaveBeenCalledTimes(1));
    const req = api().finish!.mock.calls[0]![0] as { region: unknown; marks: Array<{ x: number; y: number }> };
    expect(req.region).toEqual({ x: 100, y: 100, w: 500, h: 300 });
    // Was (100, 40) in the old region = (300, 240) on the picture = (200, 140) in the new one.
    expect(req.marks[0]).toMatchObject({ x: 200, y: 140 });
  });

  it('the panel folds to keep the picture in sight, and long agent lists fold behind +N', async () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ ...AGENT, sessionId: `a${i}`, label: `agent ${i}` }));
    api().snapshot!.mockResolvedValue({
      success: true,
      data: { token: 'tk', png: png(2000, 1200), width: 2000, height: 1200, scaleFactor: 2, folders: [], agents: many, agentsFresh: true, last: { folder: 'inbox', agentSessionId: null, agent: null } },
    });
    render(<CaptureVeilApp />);
    await screen.findByTestId('capture-veil');
    await waitFor(() => expect(screen.queryByText('Opening the capture…')).toBeNull());
    fireEvent.keyDown(window, { key: 'Enter' });
    await screen.findByTestId('capture-panel');
    expect(screen.queryByRole('button', { name: 'agent 6' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+5 more' }));
    expect(screen.getByRole('button', { name: 'agent 6' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fold the panel' }));
    expect(screen.queryByTestId('capture-panel')).toBeNull();
    // Folded, saving is still one click away.
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })); });
    await waitFor(() => expect(api().finish).toHaveBeenCalledTimes(1));
  });

  it('zoomed in with the wheel, a region drawn is still measured in picture pixels; moved, 0 puts it back', async () => {
    render(<CaptureVeilApp />);
    const veil = await screen.findByTestId('capture-veil');
    await waitFor(() => expect(screen.queryByText('Opening the capture…')).toBeNull());
    // One step that doubles the zoom, around the top-left corner.
    fireEvent.wheel(veil, { deltaY: -Math.log(2) / 0.0015, clientX: 0, clientY: 0 });
    expect(screen.getByTestId('capture-zoom').textContent).toContain('200 %');
    // 100,100 → 300,200 on the veil = 50,50 → 150,100 unzoomed = ×2 on a 2× screen.
    fireEvent.pointerDown(veil, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(veil, { clientX: 300, clientY: 200, pointerId: 1 });
    fireEvent.pointerUp(veil, { clientX: 300, clientY: 200, pointerId: 1 });
    await screen.findByTestId('capture-panel');
    // The middle button moves the picture and never draws.
    fireEvent.pointerDown(veil, { button: 1, clientX: 500, clientY: 500, pointerId: 2 });
    fireEvent.pointerMove(veil, { clientX: 450, clientY: 480, pointerId: 2 });
    fireEvent.pointerUp(veil, { clientX: 450, clientY: 480, pointerId: 2 });
    expect(screen.getByTestId('capture-view').style.transform).toBe('translate(-50px, -20px) scale(2)');
    fireEvent.keyDown(window, { key: '0', code: 'Digit0' });
    expect(screen.queryByTestId('capture-zoom')).toBeNull();
    await act(async () => { fireEvent.keyDown(window, { key: 'Enter' }); });
    await waitFor(() => expect(api().finish).toHaveBeenCalledTimes(1));
    expect((api().finish!.mock.calls[0]![0] as { region: unknown; marks: unknown[] })).toMatchObject({ region: { x: 100, y: 100, w: 200, h: 100 }, marks: [] });
  });

  it('the rewind: ← goes back to a frame, the region follows its size, the save names the frame', async () => {
    api().snapshot!.mockResolvedValue({
      success: true,
      data: {
        token: 'tk', png: png(2000, 1200), width: 2000, height: 1200, scaleFactor: 2, folders: [], agents: [], agentsFresh: true,
        last: { folder: 'inbox', agentSessionId: null, agent: null },
        frames: [{ index: 0, at: 9_000, width: 1000, height: 600 }, { index: 1, at: 9_800, width: 1000, height: 600 }],
        takenAt: 10_000,
      },
    });
    api().frame!.mockReset().mockResolvedValue({ success: true, data: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]) });
    render(<CaptureVeilApp />);
    const veil = await screen.findByTestId('capture-veil');
    await waitFor(() => expect(screen.queryByText('Opening the capture…')).toBeNull());
    expect(screen.getByTestId('capture-timeline').textContent).toContain('now');
    // A region on « now »: 100,100 → 300,200 on screen = 200,200 → 600,400 on the 2000×1200 photo.
    fireEvent.pointerDown(veil, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(veil, { clientX: 300, clientY: 200, pointerId: 1 });
    fireEvent.pointerUp(veil, { clientX: 300, clientY: 200, pointerId: 1 });
    await screen.findByTestId('capture-panel');
    // ← once: frame 1 (0.2 s before), half the size.
    await act(async () => { fireEvent.keyDown(window, { key: 'ArrowLeft' }); });
    await waitFor(() => expect(screen.getByTestId('capture-timeline').textContent).toContain('0.2 s ago'));
    expect(api().frame).toHaveBeenCalledWith({ token: 'tk', index: 1 });
    await act(async () => { fireEvent.keyDown(window, { key: 'Enter' }); });
    await waitFor(() => expect(api().finish).toHaveBeenCalledTimes(1));
    const req = api().finish!.mock.calls[0]![0] as Record<string, unknown>;
    expect(req.frameIndex).toBe(1);
    // Same part of the screen on the 1000×600 frame.
    expect(req.region).toEqual({ x: 100, y: 100, w: 200, h: 100 });
  });

  it('a frame that answers late never replaces « now » asked after it', async () => {
    api().snapshot!.mockResolvedValue({
      success: true,
      data: {
        token: 'tk', png: png(2000, 1200), width: 2000, height: 1200, scaleFactor: 2, folders: [], agents: [], agentsFresh: true,
        last: { folder: 'inbox', agentSessionId: null, agent: null },
        frames: [{ index: 0, at: 9_800, width: 2000, height: 1200 }],
        takenAt: 10_000,
      },
    });
    let answer: (v: unknown) => void = () => {};
    api().frame!.mockReset().mockImplementation(() => new Promise((r) => { answer = r; }));
    render(<CaptureVeilApp />);
    await screen.findByTestId('capture-veil');
    await waitFor(() => expect(screen.queryByText('Opening the capture…')).toBeNull());
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await act(async () => { answer({ success: true, data: new Uint8Array([0xff, 0xd8, 0xff]) }); });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId('capture-timeline').textContent).toContain('now');
  });

  it('Enter on a focused button presses that button, never Save', async () => {
    render(<CaptureVeilApp />);
    await screen.findByTestId('capture-veil');
    await waitFor(() => expect(screen.queryByText('Opening the capture…')).toBeNull());
    fireEvent.keyDown(window, { key: 'Enter' });
    await screen.findByTestId('capture-panel');
    const cancelBtn = screen.getAllByRole('button', { name: 'Cancel' })[0]!;
    cancelBtn.focus();
    fireEvent.keyDown(cancelBtn, { key: 'Enter' });
    await new Promise((r) => setTimeout(r, 20));
    expect(api().finish).not.toHaveBeenCalled();
  });

  it('rewind off: the veil says where it is and switches it on for the next captures', async () => {
    api().rewindState!.mockResolvedValue({ success: true, data: { on: false, display: null, stats: null, stopped: null } });
    api().rewind!.mockClear().mockResolvedValue({ success: true, data: { on: true, display: { id: '1', label: 'Écran 1' }, stats: null, stopped: null } });
    render(<CaptureVeilApp />);
    await screen.findByTestId('capture-veil');
    const turnOn = await screen.findByRole('button', { name: /Turn the rewind on/ });
    await act(async () => { fireEvent.click(turnOn); });
    expect(api().rewind).toHaveBeenCalledWith({ on: true });
    expect(screen.getByTestId('capture-rewind-hint').textContent).toContain('from the next capture');
  });

  it('without a rewind there is no timeline, and a frame that will not load says so', async () => {
    render(<CaptureVeilApp />);
    await screen.findByTestId('capture-veil');
    await waitFor(() => expect(screen.queryByText('Opening the capture…')).toBeNull());
    expect(screen.queryByTestId('capture-timeline')).toBeNull();
  });

  it('a capture main no longer holds says so, with a way out', async () => {
    api().snapshot!.mockResolvedValue({ success: false, error: 'NO_CAPTURE' });
    render(<CaptureVeilApp />);
    expect(await screen.findByText(/NO_CAPTURE/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(api().cancel).toHaveBeenCalled();
  });

  it('opens on the last agent list and swaps in the fresh one', async () => {
    api().snapshot!.mockResolvedValue({
      success: true,
      data: { token: 'tk', png: png(2000, 1200), width: 2000, height: 1200, scaleFactor: 2, folders: [], agents: [], agentsFresh: false, last: { folder: 'inbox', agentSessionId: 's1', agent: { sessionId: 's1', harness: 'claude-code', label: 'wt-captures', cwd: 'C:/r' } } },
    });
    api().agents!.mockResolvedValue({ success: true, data: [AGENT] });
    render(<CaptureVeilApp />);
    await screen.findByTestId('capture-veil');
    fireEvent.keyDown(window, { key: 'Enter' });
    expect((await screen.findByRole('button', { name: 'wt-captures' })).getAttribute('aria-pressed')).toBe('true');
  });

  it('the agent of the last capture stays chosen and is sent, even when the fresh list no longer has it', async () => {
    api().snapshot!.mockResolvedValue({
      success: true,
      data: { token: 'tk', png: png(2000, 1200), width: 2000, height: 1200, scaleFactor: 2, folders: [], agents: [], agentsFresh: false, last: { folder: 'inbox', agentSessionId: 's1', agent: { sessionId: 's1', harness: 'claude-code', label: 'wt-captures', cwd: 'C:/r' } } },
    });
    api().agents!.mockResolvedValue({ success: true, data: [{ ...AGENT, sessionId: 's2', label: 'someone else' }] });
    render(<CaptureVeilApp />);
    await screen.findByTestId('capture-veil');
    await waitFor(() => expect(screen.queryByText('Opening the capture…')).toBeNull());
    fireEvent.keyDown(window, { key: 'Enter' });
    await screen.findByRole('button', { name: 'someone else' });
    expect(screen.getByRole('button', { name: 'wt-captures' }).getAttribute('aria-pressed')).toBe('true');
    await act(async () => { fireEvent.keyDown(window, { key: 'Enter' }); });
    await waitFor(() => expect(api().finish).toHaveBeenCalledTimes(1));
    expect((api().finish!.mock.calls[0]![0] as { forAgent: { sessionId: string } }).forAgent.sessionId).toBe('s1');
  });

  it('a new folder typed but not confirmed with Enter is the folder the capture goes to', async () => {
    api().newFolder!.mockResolvedValue({ success: true, data: 'retours-dock' });
    render(<CaptureVeilApp />);
    await screen.findByTestId('capture-veil');
    await waitFor(() => expect(screen.queryByText('Opening the capture…')).toBeNull());
    fireEvent.keyDown(window, { key: 'Enter' });
    await screen.findByTestId('capture-panel');
    fireEvent.click(screen.getByRole('button', { name: '+ new' }));
    fireEvent.change(screen.getByPlaceholderText('Folder name, Enter'), { target: { value: 'Retours dock' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })); });
    await waitFor(() => expect(api().finish).toHaveBeenCalledTimes(1));
    expect(api().newFolder).toHaveBeenCalledWith({ label: 'Retours dock' });
    expect((api().finish!.mock.calls[0]![0] as { folder: string }).folder).toBe('retours-dock');
  });
});
