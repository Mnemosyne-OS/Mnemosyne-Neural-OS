// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbPassThrough — the bare orb's window lets the clicks around her through
 * (doc 156 §6). Pinned: only a change is sent; it starts clickable; a pointer
 * that leaves the window lets go; Linux, which cannot hand the pointer back,
 * stops it for good; and stopping always takes the clicks back.
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { startOrbPassThrough } from './orbPassThrough';

const ok = (supported = true) => vi.fn((ignore: boolean) => Promise.resolve({ success: true, data: { supported, ignoring: ignore } }));
const centre = () => ({ clientX: window.innerWidth / 2, clientY: window.innerHeight / 2 });
const flush = () => new Promise(r => setTimeout(r, 0));

describe('startOrbPassThrough', () => {
  // [DOC-31 §14.14] Her ring row's icons sit outside her disc: the window must keep their clicks.
  it('keeps the clicks over a ring icon, outside her disc', () => {
    const send = ok();
    const icon = document.createElement('button');
    icon.setAttribute('data-orb-tool', '');
    document.body.appendChild(icon);
    const prev = document.elementFromPoint;
    document.elementFromPoint = ((x: number) => (x === 5 ? icon : document.body)) as typeof document.elementFromPoint;
    const stop = startOrbPassThrough(send);
    fireEvent.mouseMove(document, { clientX: 5, clientY: 5 });
    expect(send).not.toHaveBeenCalled();
    fireEvent.mouseMove(document, { clientX: 3, clientY: 3 });
    expect(send).toHaveBeenLastCalledWith(true);
    stop();
    document.elementFromPoint = prev;
    icon.remove();
  });

  it('starts clickable and sends only a change', () => {
    const send = ok();
    const stop = startOrbPassThrough(send);
    fireEvent.mouseMove(document, centre());
    expect(send).not.toHaveBeenCalled(); // already clickable
    fireEvent.mouseMove(document, { clientX: 3, clientY: 3 });
    fireEvent.mouseMove(document, { clientX: 4, clientY: 4 });
    expect(send.mock.calls).toEqual([[true]]);
    stop();
  });

  it('lets go when the pointer leaves the window, unless a button is held', () => {
    const send = ok();
    const stop = startOrbPassThrough(send);
    fireEvent.mouseLeave(document.documentElement, { buttons: 1 });
    expect(send).not.toHaveBeenCalled();
    fireEvent.mouseLeave(document.documentElement, { buttons: 0 });
    expect(send).toHaveBeenLastCalledWith(true);
    stop();
  });

  it('takes the clicks back when it stops, and listens no more', () => {
    const send = ok();
    const stop = startOrbPassThrough(send);
    fireEvent.mouseMove(document, { clientX: 3, clientY: 3 });
    stop();
    expect(send).toHaveBeenLastCalledWith(false);
    send.mockClear();
    fireEvent.mouseMove(document, { clientX: 3, clientY: 3 });
    expect(send).not.toHaveBeenCalled();
  });

  it('stops asking where the window cannot hand the pointer back (Linux)', async () => {
    const send = ok(false);
    const stop = startOrbPassThrough(send);
    fireEvent.mouseMove(document, { clientX: 3, clientY: 3 });
    await flush();
    fireEvent.mouseMove(document, centre());
    fireEvent.mouseMove(document, { clientX: 3, clientY: 3 });
    stop();
    expect(send.mock.calls).toEqual([[true]]);
  });

  it('says a refusal instead of swallowing it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const stop = startOrbPassThrough(() => Promise.resolve({ success: false, error: 'NOT_THE_ORB' }));
    fireEvent.mouseMove(document, { clientX: 3, clientY: 3 });
    await flush();
    expect(warn).toHaveBeenCalledWith('[orb] click-through refused:', 'NOT_THE_ORB');
    stop();
    warn.mockRestore();
  });
});
