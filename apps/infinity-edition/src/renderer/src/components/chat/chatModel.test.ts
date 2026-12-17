// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The chat module's decisions (doc 101 §18.4): list order, search, days.
 */
import { describe, it, expect } from 'vitest';
import { byDay, dayOf, filterConversations, fold, sortConversations } from './chatModel';
import type { ChatConversation, ChatMessage } from './chatTypes';

function conv(over: Partial<ChatConversation> & { id: string }): ChatConversation {
  return { title: over.id, at: '2026-11-13T10:00:00.000Z', unread: 0, messages: [], ...over };
}
function msg(at: string, text = 'x'): ChatMessage {
  return { key: at, side: 'them', author: 'A', at, text };
}

describe('the list order', () => {
  it('pinned first, then the latest activity, stable on equal times', () => {
    const list = [
      conv({ id: 'old', at: '2026-11-01T00:00:00.000Z' }),
      conv({ id: 'a', at: '2026-11-13T10:00:00.000Z' }),
      conv({ id: 'pin', at: '2020-01-01T00:00:00.000Z', pinned: true }),
      conv({ id: 'b', at: '2026-11-13T10:00:00.000Z' }),
      conv({ id: 'new', at: '2026-11-14T00:00:00.000Z' }),
    ];
    expect(sortConversations(list).map((c) => c.id)).toEqual(['pin', 'new', 'a', 'b', 'old']);
  });
});

describe('the search', () => {
  const list = [
    conv({ id: '1', title: 'Your SplitShift app', tag: 'From the founder' }),
    conv({ id: '2', title: 'canvas is slow', messages: [msg('2026-11-13T10:00:00.000Z', 'Élise said hello')] }),
    conv({ id: '3', title: 'Pricing', searchText: 'licence question' }),
  ];

  it('keeps everything on an empty query', () => {
    expect(filterConversations(list, '   ')).toHaveLength(3);
  });

  it('every word must be found, in the title, the tag, the messages or the extra text', () => {
    expect(filterConversations(list, 'splitshift founder').map((c) => c.id)).toEqual(['1']);
    expect(filterConversations(list, 'elise').map((c) => c.id)).toEqual(['2']);
    expect(filterConversations(list, 'LICENCE').map((c) => c.id)).toEqual(['3']);
    expect(filterConversations(list, 'splitshift pricing')).toEqual([]);
  });

  it('folds accents and case', () => {
    expect(fold('Élise ÇA')).toBe('elise ca');
  });
});

describe('days', () => {
  it('cuts messages at each local day, and an undated one joins the day before it', () => {
    const d1 = new Date(2026, 10, 12, 23, 0).toISOString();
    const d2a = new Date(2026, 10, 13, 9, 0).toISOString();
    const d2b = new Date(2026, 10, 13, 18, 0).toISOString();
    const groups = byDay([msg(d1), msg(d2a), msg('not a date'), msg(d2b)]);
    expect(groups.map((g) => [g.day, g.messages.length])).toEqual([['2026-11-12', 1], ['2026-11-13', 3]]);
  });

  it('an unreadable time has no day', () => {
    expect(dayOf('nope')).toBe('');
  });
});
