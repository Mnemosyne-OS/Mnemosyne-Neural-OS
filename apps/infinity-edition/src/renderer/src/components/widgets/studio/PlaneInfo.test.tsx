// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlaneInfo.test.tsx — the two kinds of fact must not blur.
 *
 * What the machine reported (route, model, device, when) is measured and shown
 * as read-only. What the human thinks (a rating, a remark) is theirs, and
 * nothing writes it but a person. A panel that let one look like the other
 * would make the board's own history untrustworthy.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import PlaneInfo from './PlaneInfo';
import { makeBoard, type Artboard } from './studioBoardStore';

const VAULTS = [{ workspaceId: 'w1', name: 'Studio' }];

const board = (over: Partial<Artboard> = {}): Artboard => ({
  ...makeBoard({ prompt: 'a very long prompt that would never fit on the plane itself', route: 'vertex', at: 1 }),
  path: 'C:/gen/a.png',
  status: 'ready',
  model: 'gemini-3-pro-image',
  device: 'cuda',
  aspect: '16:9',
  ...over,
});

function show(b = board(), h = {
  onStars: vi.fn(), onTransform: vi.fn(), onRemark: vi.fn(), onSave: vi.fn(), onClose: vi.fn(),
}) {
  render(<PlaneInfo board={b} vaults={VAULTS} {...h} />);
  return h;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(cleanup);

describe('what the machine reported', () => {
  it('shows the whole prompt, which is why the panel exists', () => {
    show();
    expect(screen.getByText(/a very long prompt that would never fit/)).toBeInTheDocument();
  });

  it('names the route, the model and where it drew', () => {
    show();
    expect(screen.getByText('vertex')).toBeInTheDocument();
    expect(screen.getByText('gemini-3-pro-image')).toBeInTheDocument();
    expect(screen.getByText('cuda')).toBeInTheDocument();
  });

  it('says nothing about a device when the route has none', () => {
    // A cloud call has no device, and inventing one would be a fact nobody
    // measured.
    show(board({ device: '' }));
    expect(screen.queryByText('Drawn on')).not.toBeInTheDocument();
  });
});

describe('what the picture cost', () => {
  it('shows the bill OpenRouter reported', () => {
    show(board({ route: 'openrouter', costUsd: 0.04 }));
    expect(screen.getByText('Cost of the call')).toBeInTheDocument();
    expect(screen.getByText(/0[.,]04/)).toBeInTheDocument();
  });

  it('says a dash on OpenRouter when no bill came back, never 0', () => {
    show(board({ route: 'openrouter', costUsd: null }));
    expect(screen.getByText('Cost of the call')).toBeInTheDocument();
    expect(screen.queryByText(/0[.,]00/)).not.toBeInTheDocument();
  });

  it('does not ask the question on a route that never reports one', () => {
    show(board({ route: 'vertex', costUsd: null }));
    expect(screen.queryByText('Cost of the call')).not.toBeInTheDocument();
  });
});

describe('what the human thinks', () => {
  it('rates on a click, and clears when the same star is pressed again', () => {
    const h = show(board({ stars: 0 }));
    fireEvent.click(screen.getByRole('radio', { name: '4' }));
    expect(h.onStars).toHaveBeenCalledWith(4);

    cleanup();
    const h2 = show(board({ stars: 4 }));
    fireEvent.click(screen.getByRole('radio', { name: '4' }));
    expect(h2.onStars).toHaveBeenCalledWith(0);
  });

  it('commits a remark when the box is left, not on every letter', () => {
    // The board is written to storage on every change; a save per keystroke
    // would rewrite the whole board forty times a sentence.
    const h = show();
    const box = screen.getByPlaceholderText(/what to keep/i);
    fireEvent.change(box, { target: { value: 'the hands are wrong' } });
    expect(h.onRemark).not.toHaveBeenCalled();
    fireEvent.blur(box);
    expect(h.onRemark).toHaveBeenCalledWith('the hands are wrong');
  });

  it('does not write a remark that did not change', () => {
    const h = show(board({ remark: 'same' }));
    fireEvent.blur(screen.getByPlaceholderText(/what to keep/i));
    expect(h.onRemark).not.toHaveBeenCalled();
  });
});

describe('how the plane sits', () => {
  it('turns by quarters and comes back to zero', () => {
    const h = show(board({ rot: 0 }));
    fireEvent.click(screen.getByRole('button', { name: 'Turn right' }));
    expect(h.onTransform).toHaveBeenCalledWith({ rot: 90 });

    cleanup();
    const h2 = show(board({ rot: 180 }));
    // 🪤 270 is not a value this store keeps: angles live in (-180, 180].
    fireEvent.click(screen.getByRole('button', { name: 'Turn right' }));
    expect(h2.onTransform).toHaveBeenCalledWith({ rot: -90 });
  });

  it('mirrors, and says which mirrors are on', () => {
    const h = show(board({ flipX: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Mirror across' }));
    expect(h.onTransform).toHaveBeenCalledWith({ flipX: true });
  });

  it('offers to straighten only when something is turned', () => {
    show(board({ rot: 0, flipX: false, flipY: false }));
    expect(screen.queryByRole('button', { name: 'Straighten' })).not.toBeInTheDocument();
    cleanup();
    const h = show(board({ rot: 12 }));
    fireEvent.click(screen.getByRole('button', { name: 'Straighten' }));
    expect(h.onTransform).toHaveBeenCalledWith({ rot: 0, flipX: false, flipY: false });
  });

  it('says the file is not the thing being turned', () => {
    // ⚠️ The promise this panel must not break: what you save is the picture
    // that was made, whatever angle the plane sits at on the board.
    show(board({ rot: 90 }));
    expect(screen.getByText(/file itself is never changed/i)).toBeInTheDocument();
  });
});

describe('the vault', () => {
  it('offers the choice while the plane is unsaved', () => {
    const h = show();
    fireEvent.change(screen.getByLabelText('Save to…'), { target: { value: 'w1' } });
    expect(h.onSave).toHaveBeenCalledWith('w1');
  });

  it('says it is kept once it has been, instead of offering it again', () => {
    show(board({ savedTo: 'C:/vault/a.png' }));
    expect(screen.getByText("Kept in the vault")).toBeInTheDocument();
    expect(screen.queryByLabelText('Save to…')).not.toBeInTheDocument();
  });
});

describe('the way out of the layout promise', () => {
  const handlers = () => ({
    onStars: vi.fn(), onTransform: vi.fn(), onRemark: vi.fn(), onSave: vi.fn(),
    onClose: vi.fn(), onBake: vi.fn(),
  });

  it('offers nothing to bake on a plane nobody arranged', () => {
    // A button that would write a second copy of a file that already exists.
    const h = handlers();
    render(<PlaneInfo board={board()} vaults={VAULTS} {...h} />);
    expect(screen.queryByText('Bake into a picture')).not.toBeInTheDocument();
  });

  it('appears once the plane has been turned, and says it makes a new picture', () => {
    const h = handlers();
    render(<PlaneInfo board={board({ rot: 90 })} vaults={VAULTS} {...h} />);
    const btn = screen.getByText('Bake into a picture');
    // The tooltip has to carry the whole promise: a NEW picture, original kept.
    expect(btn.closest('button')?.getAttribute('title') ?? '').toContain('NEW picture');
    fireEvent.click(btn);
    expect(h.onBake).toHaveBeenCalled();
  });

  it('appears for an adjustment alone, not only for a turn', () => {
    const h = handlers();
    render(<PlaneInfo board={board({ adjust: { contrast: 130 } })} vaults={VAULTS} {...h} />);
    expect(screen.getByText('Bake into a picture')).toBeInTheDocument();
  });

  it('stays absent on a plane with no picture to bake', () => {
    const h = handlers();
    render(<PlaneInfo board={board({ rot: 90, path: null })} vaults={VAULTS} {...h} />);
    expect(screen.queryByText('Bake into a picture')).not.toBeInTheDocument();
  });

  it('is absent entirely when the panel was given no way to bake', () => {
    render(<PlaneInfo board={board({ rot: 90 })} vaults={VAULTS} {...{
      onStars: vi.fn(), onTransform: vi.fn(), onRemark: vi.fn(), onSave: vi.fn(), onClose: vi.fn(),
    }} />);
    expect(screen.queryByText('Bake into a picture')).not.toBeInTheDocument();
  });
});
