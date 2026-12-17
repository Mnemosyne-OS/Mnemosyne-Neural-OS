// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * [DOC-214] The doors the Translator 2.0 calls: the loading ritual, what is
 * resident and freeing it, a whole web page, a document into the chat.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cartridgeActions } from './pluginCartridgeActions';
import { MODEL_LOAD_RITUAL_EVENT, type LoadRitualDetail } from '../../lib/modelLoadRitual';
import { ATTACH_DOCUMENT_EVENT, type AttachDocumentDetail } from '../../lib/chatDocumentDoor';

const run = (action: string, payload: unknown, fromFocusedFrame?: boolean) =>
  cartridgeActions[action]!.handler({ pluginId: '@mnemosyne-plugins/translator', payload, fromFocusedFrame });

let stop: (() => void) | null = null;
afterEach(() => { stop?.(); stop = null; });

function listen<T>(name: string, answer?: (d: T) => void): T[] {
  const seen: T[] = [];
  const on = (e: Event) => { const d = (e as CustomEvent<T>).detail; seen.push(d); answer?.(d); };
  window.addEventListener(name, on);
  stop = () => window.removeEventListener(name, on);
  return seen;
}

describe('chat.attachDocument', () => {
  it('refuses without a click in the frame, before anything reaches the chat', async () => {
    const seen = listen<AttachDocumentDetail>(ATTACH_DOCUMENT_EVENT);
    await expect(Promise.resolve().then(() => run('chat.attachDocument', { name: 'a.md', text: 'x' }))).rejects.toThrow('NOT_FROM_A_GESTURE');
    expect(seen).toHaveLength(0);
  });

  it('hands the document to the router, unrouted, with its draft', async () => {
    const seen = listen<AttachDocumentDetail>(ATTACH_DOCUMENT_EVENT, (d) => { d.heard = true; });
    await expect(Promise.resolve(run('chat.attachDocument', { name: 'a.md', text: '# A', draft: 'Summarize' }, true)))
      .resolves.toEqual({ attached: true, truncated: false });
    expect(seen).toMatchObject([{ document: { name: 'a.md', text: '# A', truncated: false }, draft: 'Summarize' }]);
    expect(seen[0]!.targetId).toBeUndefined();
  });

  it('says CHAT_UNHEARD when no board took it (a cartridge in its own window), never « attached »', async () => {
    const seen = listen<AttachDocumentDetail>(ATTACH_DOCUMENT_EVENT);
    await expect(Promise.resolve().then(() => run('chat.attachDocument', { name: 'a.md', text: '# A' }, true))).rejects.toThrow('CHAT_UNHEARD');
    expect(seen).toHaveLength(1);
  });

  it('refuses an empty text', async () => {
    await expect(Promise.resolve().then(() => run('chat.attachDocument', { name: 'a.md', text: ' ' }, true))).rejects.toThrow(/non-empty/);
  });

  it('is not gated by a permission (the gesture is the gate)', () => {
    expect(cartridgeActions['chat.attachDocument']!.permission).toBeUndefined();
  });
});

describe('model.loadRitual', () => {
  it('refuses without a click in the frame', async () => {
    await expect(run('model.loadRitual', { id: 'm' })).rejects.toThrow('NOT_FROM_A_GESTURE');
  });

  it('refuses a model that is not installed, before any dialog', async () => {
    vi.mocked(window.mnemo.model.getInstalled).mockResolvedValueOnce([{ id: 'other' }] as never);
    const seen = listen<LoadRitualDetail>(MODEL_LOAD_RITUAL_EVENT);
    await expect(run('model.loadRitual', { id: 'm' }, true)).rejects.toThrow('MODEL_NOT_INSTALLED');
    expect(seen).toHaveLength(0);
  });

  it('opens the ritual for the installed model with its weight, and returns the host answer', async () => {
    vi.mocked(window.mnemo.model.getInstalled).mockResolvedValueOnce([{ id: 'm', label: 'Model M', sizeBytes: 3 * 1024 ** 3 }] as never);
    const seen = listen<LoadRitualDetail>(MODEL_LOAD_RITUAL_EVENT, (d) => { d.heard = true; d.settle({ loaded: true, cancelled: false, error: null }); });
    await expect(run('model.loadRitual', { id: 'm' }, true)).resolves.toEqual({ loaded: true, cancelled: false, error: null });
    expect(seen[0]!.option).toMatchObject({ id: 'm', label: 'Model M', group: 'local', weightsGb: 3 });
  });

  it('is gated by model:infer', () => {
    expect(cartridgeActions['model.loadRitual']!.permission).toBe('model:infer');
  });
});

describe('runtime.*', () => {
  it('unloadLlm asks for the language model WITHOUT force (a busy one stays)', async () => {
    await run('runtime.unloadLlm', {});
    expect(window.mnemo.runtime.unload).toHaveBeenCalledWith('llm', false);
  });
  it('unloadIdle and list go straight to the host, gated by model:infer', async () => {
    await run('runtime.unloadIdle', {});
    await run('runtime.list', {});
    expect(window.mnemo.runtime.unloadIdle).toHaveBeenCalled();
    expect(window.mnemo.runtime.list).toHaveBeenCalled();
    for (const a of ['runtime.list', 'runtime.unloadIdle', 'runtime.unloadLlm']) expect(cartridgeActions[a]!.permission).toBe('model:infer');
  });
  it('list hands a cartridge the engines, never the remote models the person is calling', async () => {
    const engine = { id: 'llm', kind: 'llm', detail: null, busy: false, approxBytes: null, device: null };
    vi.mocked(window.mnemo.runtime.list).mockResolvedValueOnce({
      success: true,
      data: {
        runtimes: [engine as never],
        cloudCalls: [{ provider: 'anthropic', model: 'claude-fable-5-2', route: 'byok', endedAt: null }],
      },
    });
    await expect(run('runtime.list', {})).resolves.toEqual({ success: true, data: { runtimes: [engine] } });
    // A refusal goes through as it is.
    vi.mocked(window.mnemo.runtime.list).mockResolvedValueOnce({ success: false, error: 'locked' });
    await expect(run('runtime.list', {})).resolves.toEqual({ success: false, error: 'locked' });
  });
});

describe('web.readPage', () => {
  it('passes the trimmed address and returns the host answer', async () => {
    await expect(run('web.readPage', { url: '  https://example.org/a  ' })).resolves.toMatchObject({ success: true });
    // With the caller's id: the strict mode judges the page against ITS manifest (doc 284 §12.6).
    expect(window.mnemo.web.readPage).toHaveBeenCalledWith('https://example.org/a', '@mnemosyne-plugins/translator');
  });
  it('names the caller, never the id a payload claims', async () => {
    vi.mocked(window.mnemo.web.readPage).mockClear();
    await run('web.readPage', { url: 'https://example.org/a', appId: '@mnemosyne-plugins/other' });
    expect(window.mnemo.web.readPage).toHaveBeenCalledWith('https://example.org/a', '@mnemosyne-plugins/translator');
  });
  it('refuses an empty address', async () => {
    await expect(run('web.readPage', {})).rejects.toThrow(/requires a url/);
  });
  it('is gated like social.fetch (vault:read, decision C8)', () => {
    expect(cartridgeActions['web.readPage']!.permission).toBe('vault:read');
  });
});
