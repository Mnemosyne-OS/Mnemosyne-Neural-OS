// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MASCOT_RIGHTS,
  MASCOT_RIGHTS_EVENT,
  MASCOT_RIGHTS_KEY,
  levelFor,
  readMascotRights,
  resetMascotRights,
  writeMascotRight,
} from './mascotRights';

beforeEach(() => {
  window.localStorage.removeItem(MASCOT_RIGHTS_KEY);
  resetMascotRights();
});

describe('readMascotRights', () => {
  it('gives the defaults when nothing is stored', () => {
    expect(readMascotRights()).toEqual(DEFAULT_MASCOT_RIGHTS);
  });

  it('keeps valid levels and replaces unknown ones by the default', () => {
    window.localStorage.setItem(MASCOT_RIGHTS_KEY, JSON.stringify({ 'agent-done': 'off', 'agent-waiting': 'scream' }));
    expect(readMascotRights()).toEqual({ ...DEFAULT_MASCOT_RIGHTS, 'agent-done': 'off' });
  });

  it('survives unreadable JSON', () => {
    window.localStorage.setItem(MASCOT_RIGHTS_KEY, '{nope');
    expect(readMascotRights()).toEqual(DEFAULT_MASCOT_RIGHTS);
  });

  it('reads the lot-0 levels as their nearest new level, and off stays off', () => {
    window.localStorage.setItem(MASCOT_RIGHTS_KEY, JSON.stringify({ 'agent-done': 'interrupt', 'agent-waiting': 'discreet' }));
    expect(readMascotRights()).toEqual({ ...DEFAULT_MASCOT_RIGHTS, 'agent-done': 'single', 'agent-waiting': 'single' });
    resetMascotRights();
    window.localStorage.setItem(MASCOT_RIGHTS_KEY, JSON.stringify({ 'agent-waiting': 'off' }));
    expect(readMascotRights()['agent-waiting']).toBe('off');
  });
});

describe('levelFor', () => {
  it('only lets a waiting agent swarm', () => {
    expect(levelFor('agent-waiting', 'swarm')).toBe('swarm');
    expect(levelFor('agent-done', 'swarm')).toBe('single');
    expect(levelFor('agent-working', 'ask')).toBe('single');
    expect(levelFor('agent-working', 42)).toBeNull();
  });
});

describe('writeMascotRight', () => {
  it('stores, updates the snapshot and announces the change', () => {
    const spy = vi.fn();
    window.addEventListener(MASCOT_RIGHTS_EVENT, spy);
    writeMascotRight('agent-done', 'off');
    window.removeEventListener(MASCOT_RIGHTS_EVENT, spy);
    expect(readMascotRights()['agent-done']).toBe('off');
    expect(JSON.parse(window.localStorage.getItem(MASCOT_RIGHTS_KEY) ?? '{}')['agent-done']).toBe('off');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('refuses a level the source does not offer', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    writeMascotRight('agent-done', 'swarm');
    expect(readMascotRights()['agent-done']).toBe(DEFAULT_MASCOT_RIGHTS['agent-done']);
  });
});
