// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetOrbAudioForTests, isOrbAudioActive, orbAudioActive, orbAudioIdle,
  CARTRIDGE_FRAME_ATTR, ORB_STATE_MESSAGE, SAFETY_MS,
} from './orbAudioState';

/** A frame on the board; `cartridge: false` = an iframe that is not a cartridge (a background). */
function frame(cartridge = true): { el: HTMLIFrameElement; sent: unknown[] } {
  const el = document.createElement('iframe');
  el.src = 'http://127.0.0.1:5314/index.html';
  if (cartridge) el.setAttribute(CARTRIDGE_FRAME_ATTR, '');
  document.body.appendChild(el);
  const sent: unknown[] = [];
  vi.spyOn(el.contentWindow!, 'postMessage').mockImplementation((msg: unknown) => { sent.push(msg); });
  return { el, sent };
}

const state = (active: boolean) => ({ type: ORB_STATE_MESSAGE, active });

describe('orbAudioState', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => {
    __resetOrbAudioForTests();
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('tells every cartridge frame, and only cartridge frames', () => {
    const a = frame();
    const b = frame();
    const bg = frame(false);
    orbAudioActive('overlay');
    expect(a.sent).toEqual([state(true)]);
    expect(b.sent).toEqual([state(true)]);
    expect(bg.sent).toEqual([]);
    orbAudioIdle('overlay');
    expect(a.sent).toEqual([state(true), state(false)]);
    expect(isOrbAudioActive()).toBe(false);
  });

  it('posts to the frame origin, never to "*"', () => {
    const a = frame();
    orbAudioActive('overlay');
    expect(a.el.contentWindow!.postMessage).toHaveBeenCalledWith(state(true), 'http://127.0.0.1:5314');
  });

  it('a frame added during a long conversation is lowered at the next turn', () => {
    orbAudioActive('overlay');
    const late = frame();
    orbAudioActive('overlay'); // next turn: the mic opens again
    expect(late.sent).toEqual([state(true)]);
  });

  it('stays lowered while another orb is still active', () => {
    const a = frame();
    orbAudioActive('overlay');
    orbAudioActive('chat-1');
    orbAudioIdle('chat-1');
    expect(a.sent.at(-1)).toEqual(state(true));
    expect(isOrbAudioActive()).toBe(true);
    orbAudioIdle('overlay');
    expect(a.sent.at(-1)).toEqual(state(false));
  });

  it('a redundant idle is still posted (it heals a lost or kept "true")', () => {
    const a = frame();
    orbAudioIdle('overlay');
    expect(a.sent).toEqual([state(false)]);
  });

  it('never leaves a cartridge lowered for ever: the safety timer releases it', () => {
    const a = frame();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    orbAudioActive('overlay');
    vi.advanceTimersByTime(SAFETY_MS - 1);
    expect(isOrbAudioActive()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(isOrbAudioActive()).toBe(false);
    expect(a.sent.at(-1)).toEqual(state(false));
  });

  it('each new turn re-arms the safety timer', () => {
    frame();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    orbAudioActive('overlay');
    vi.advanceTimersByTime(SAFETY_MS - 1000);
    orbAudioActive('overlay');
    vi.advanceTimersByTime(SAFETY_MS - 1000);
    expect(isOrbAudioActive()).toBe(true);
  });

  it('one frame refusing does not stop the others', () => {
    const bad = frame();
    const good = frame();
    vi.mocked(bad.el.contentWindow!.postMessage).mockImplementation(() => { throw new Error('gone'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    orbAudioActive('overlay');
    expect(good.sent).toEqual([state(true)]);
    expect(warn).toHaveBeenCalled();
  });
});
