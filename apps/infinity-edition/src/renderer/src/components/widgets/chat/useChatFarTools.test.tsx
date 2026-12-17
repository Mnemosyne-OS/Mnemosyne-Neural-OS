// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useChatFarTools — the chat's far icons write through the chat's own setters,
 * name the scope the way the pill does, and say why when they cannot act
 * (doc 59 §6.11).
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const t = (k: string, p?: Record<string, string | number>) => (p ? `${k}:${JSON.stringify(p)}` : k);
vi.mock('../../../i18n/useI18n', () => ({ useI18n: () => ({ t }) }));

import { useChatFarTools, type ChatFarToolsOptions } from './useChatFarTools';
import { SCOPE_AUTO, SCOPE_OFF } from './chatScopeSelection';
import { getThinkingMode } from './thinkingModes';
import type { ChatVaultEntry } from './chatTypes';
import { orbListenState, resetOrbListenForTests } from '../../shell/floatingOrb/orbListenStore';

const vault = (id: string, state = 'ACTIVE'): ChatVaultEntry => ({ id, name: id.toUpperCase(), type: 'DEV', state, chronicleCount: 0 });

function setup(over: Partial<ChatFarToolsOptions> = {}) {
  const opts: ChatFarToolsOptions = {
    fresh: false, streaming: false, newConversation: vi.fn(),
    scopeIds: [], onScope: vi.fn(), vaultList: [vault('a'), vault('b')],
    thinkingMode: 'balanced', onThinkingMode: vi.fn(), ...over,
  };
  const { result } = renderHook(() => useChatFarTools(opts));
  const get = (key: string) => {
    const tool = result.current.find(x => x.key === key);
    if (!tool) throw new Error(`no ${key} tool`);
    return tool;
  };
  return { opts, tools: result.current, get };
}

describe('useChatFarTools', () => {
  it("lays the icons in their order on the arc, the orb's listen last", () => {
    // [doc 31 §14.17] The gear and « Modèle » of every orb come before the listen.
    expect(setup().tools.map(x => x.key)).toEqual(['new', 'scope', 'thinking', 'customize', 'model', 'listen']);
  });

  it('the gear opens the orb studio over the board', () => {
    const heard = vi.fn();
    window.addEventListener('mnemo:orb-studio-open', heard);
    setup().get('customize').onPress();
    expect(heard).toHaveBeenCalledOnce();
    window.removeEventListener('mnemo:orb-studio-open', heard);
  });

  it("the listen is the orb's own switch: a press turns the shared listen on", () => {
    resetOrbListenForTests();
    setup().get('listen').onPress();
    expect(orbListenState().phase).not.toBe('off');
    resetOrbListenForTests();
  });

  it('« nouvelle conversation » runs the chat\'s own newConversation', () => {
    const { opts, get } = setup();
    expect(get('new').disabled).toBeFalsy();
    get('new').onPress();
    expect(opts.newConversation).toHaveBeenCalledTimes(1);
  });

  it('says why instead of acting when nothing was said yet, and while an answer is written', () => {
    expect(setup({ fresh: true }).get('new')).toMatchObject({ disabled: true, label: 'chat.farTools.newConversationFresh' });
    expect(setup({ streaming: true }).get('new')).toMatchObject({ disabled: true, label: 'chat.farTools.newConversationBusy' });
  });

  it('a short press on the scope moves to the next one, written as the pill writes it', () => {
    const { opts, get } = setup({ scopeIds: [] });
    get('scope').onPress();
    expect(opts.onScope).toHaveBeenCalledWith([SCOPE_AUTO]);
  });

  it('a chosen scope variant writes that scope, and the current one is the face', () => {
    const { opts, get } = setup({ scopeIds: [SCOPE_AUTO] });
    expect(get('scope').variants?.chosen).toBe('auto');
    get('scope').variants?.onChoose('off');
    expect(opts.onScope).toHaveBeenCalledWith([SCOPE_OFF]);
  });

  it('names « all » honestly when vaults are muted, like the pill', () => {
    const { get } = setup({ scopeIds: [], vaultList: [vault('a'), vault('b', 'SUSPENDED')] });
    expect(get('scope').label).toBe('chat.farTools.scope:{"mode":"chat.scopeAllBut:{\\"n\\":1}"}');
  });

  it('names a hand-picked vault by its name', () => {
    const { get } = setup({ scopeIds: ['a'] });
    expect(get('scope').label).toBe('chat.farTools.scope:{"mode":"A"}');
  });

  it('the thinking mode moves to the next one with that mode\'s own lambda', () => {
    const { opts, get } = setup({ thinkingMode: 'balanced' });
    get('thinking').onPress();
    expect(opts.onThinkingMode).toHaveBeenCalledWith('visionary', getThinkingMode('visionary').lambda);
    get('thinking').variants?.onChoose('rigorous');
    expect(opts.onThinkingMode).toHaveBeenLastCalledWith('rigorous', getThinkingMode('rigorous').lambda);
    expect(get('thinking').variants?.chosen).toBe('balanced');
  });
});
