// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  DEFAULT_LISTEN_SOURCES, LISTEN_SOURCE_NAME_MAX, cleanSourceName, coerceListenSources, readListenSources, useListenSources,
} from './orbListenSources';

describe('orbListenSources (doc 31 §14.7)', () => {
  beforeEach(() => { localStorage.clear(); });

  it('nothing stored: the four Tony named', () => {
    expect(readListenSources().map(s => s.name)).toEqual(['YouTube', 'Instagram', 'Facebook', 'Meet']);
  });

  it('garbage stored: the defaults; a list keeps only its readable entries', () => {
    localStorage.setItem('mnemo:orb_listen_sources', '{not json');
    expect(readListenSources()).toEqual([...DEFAULT_LISTEN_SOURCES]);
    expect(coerceListenSources([
      { id: 'a', name: 'A', icon: 'radio' },
      { id: 'b', name: '   ', icon: 'radio' },
      { id: 'a', name: 'twice', icon: 'radio' },
      { name: 'no id', icon: 'radio' },
      { id: 'c', name: 'C', icon: 'not-an-icon' },
    ])).toEqual([{ id: 'a', name: 'A', icon: 'radio' }, { id: 'c', name: 'C', icon: 'youtube' }]);
  });

  it('a name: one line, trimmed, bounded', () => {
    expect(cleanSourceName('  Cours\n de  maths ')).toBe('Cours de maths');
    expect(cleanSourceName('x'.repeat(100))).toHaveLength(LISTEN_SOURCE_NAME_MAX);
  });

  it('added: kept, with an id no other source has; an empty name adds nothing', () => {
    const { result } = renderHook(() => useListenSources());
    let added: ReturnType<typeof result.current.add> = null;
    act(() => { added = result.current.add('YouTube', 'tv'); });
    expect(added).toMatchObject({ name: 'YouTube', icon: 'tv' });
    expect(added!.id).not.toBe('youtube');
    expect(readListenSources().map(s => s.id)).toContain(added!.id);
    act(() => { expect(result.current.add('   ', 'tv')).toBeNull(); });
  });

  it('the choice is kept; one that no longer exists reads as « no source »', () => {
    const a = renderHook(() => useListenSources());
    const b = renderHook(() => useListenSources());
    act(() => { a.result.current.choose('meet'); });
    expect(b.result.current.chosen?.name).toBe('Meet');
    act(() => { a.result.current.choose('gone'); });
    expect(a.result.current.chosen).toBeNull();
  });
});
