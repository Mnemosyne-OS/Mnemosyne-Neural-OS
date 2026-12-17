// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * [DOC-214 D9] A document handed to the chat (the Translator's reports) takes
 * the gallery images' road: the canvas routes the unrouted broadcast to ONE
 * chat (the top visible one, or a new one), and the dispatch happens once even
 * when React runs the state updater twice.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { WidgetState } from './CanvasWidgets';
import { useCanvasOpenEvents } from './useCanvasOpenEvents';
import { ATTACH_DOCUMENT_EVENT, attachDocumentToChat, type AttachDocumentDetail } from '../../lib/chatDocumentDoor';

const chat = (id: string, zIndex: number, visible = true): WidgetState => ({ id, x: 0, y: 0, w: 340, h: 440, visible, zIndex });
const doc: AttachDocumentDetail = { document: { name: 'page_en.md', text: '# Report', truncated: false }, draft: 'Summarize it' };

/** Mounts the hook over a fixture list; `doubleRun` replays every updater like StrictMode. */
function mount(existing: WidgetState[], doubleRun = false) {
  let list = existing;
  const setWidgets = ((updater: unknown) => {
    if (typeof updater !== 'function') { list = updater as WidgetState[]; return; }
    const fn = updater as (prev: WidgetState[]) => WidgetState[];
    if (doubleRun) fn(list);
    list = fn(list);
  }) as React.Dispatch<React.SetStateAction<WidgetState[]>>;
  const routed: AttachDocumentDetail[] = [];
  const on = (e: Event) => { const d = (e as CustomEvent<AttachDocumentDetail>).detail; if (d.targetId) routed.push(d); };
  window.addEventListener(ATTACH_DOCUMENT_EVENT, on);
  const hook = renderHook(() => useCanvasOpenEvents({ setWidgets, spawnChat: () => {} }));
  return {
    list: () => list,
    routed,
    stop: () => { window.removeEventListener(ATTACH_DOCUMENT_EVENT, on); hook.unmount(); },
  };
}

afterEach(() => { vi.useRealTimers(); });

describe('routing a document to the chat', () => {
  it('goes to the TOP visible chat only, fronted, with the draft', () => {
    vi.useFakeTimers();
    const m = mount([chat('chat', 2), chat('chat-2', 7), chat('chat-3', 9, false)]);
    attachDocumentToChat(doc);
    vi.runAllTimers();
    expect(m.routed).toHaveLength(1);
    expect(m.routed[0]).toMatchObject({ targetId: 'chat-2', draft: 'Summarize it', document: { name: 'page_en.md' } });
    const front = m.list().find((w) => w.id === 'chat-2')!;
    expect(front.zIndex).toBeGreaterThan(9);
    m.stop();
  });

  it('opens a chat when none is visible, and routes to THAT chat once, even when the updater runs twice', () => {
    vi.useFakeTimers();
    const m = mount([chat('chat', 2, false)], true);
    attachDocumentToChat(doc);
    vi.runAllTimers();
    const spawned = m.list().filter((w) => w.id.startsWith('chat-'));
    expect(spawned).toHaveLength(1);
    expect(m.routed).toHaveLength(1);
    expect(m.routed[0]!.targetId).toBe(spawned[0]!.id);
    m.stop();
  });

  it('tells the door a board took it, and nothing when no board is mounted', () => {
    vi.useFakeTimers();
    expect(attachDocumentToChat(doc)).toBe(false);
    const m = mount([chat('chat', 1)]);
    expect(attachDocumentToChat(doc)).toBe(true);
    vi.runAllTimers();
    expect(m.routed[0]).not.toHaveProperty('heard');
    m.stop();
  });

  it('ignores an empty document and an already-routed one', () => {
    vi.useFakeTimers();
    const m = mount([chat('chat', 1)]);
    window.dispatchEvent(new CustomEvent(ATTACH_DOCUMENT_EVENT, { detail: { document: { name: 'x', text: '  ', truncated: false } } }));
    window.dispatchEvent(new CustomEvent(ATTACH_DOCUMENT_EVENT, { detail: { ...doc, targetId: 'elsewhere' } }));
    vi.runAllTimers();
    // Only the pre-routed one reached a listener; the router added nothing.
    expect(m.routed.map((d) => d.targetId)).toEqual(['elsewhere']);
    m.stop();
  });
});
