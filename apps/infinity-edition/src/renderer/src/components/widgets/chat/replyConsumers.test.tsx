// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * replyConsumers.test.tsx — what LEAVES a reply must be the answer, not the scratchpad.
 *
 * `splitThinking` had exactly one caller: `ReplyBody`, which folds `<think>` blocks
 * away on screen. Every other consumer of the same text bypassed rendering and got
 * the raw string:
 *
 *   - read-aloud (button and voice mode) spoke the model's deliberation, tags
 *     included;
 *   - "save to vault" wrote it into a note, which DocWatch then indexes — so the
 *     scratchpad became retrievable memory, permanently;
 *   - the document archiver wrote it into a file the user reopens and shares.
 *
 * thinkingBlocks.test.ts covers the splitter itself and is structurally unable to
 * see any of that: it tests a pure function nobody was calling. These tests drive
 * the real component and assert on what the consumers RECEIVE.
 *
 * Qwen3.5 is the catalogue default and reasons by default, so this is the ordinary
 * case rather than an edge one.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ChatMessages } from './ChatMessages';
import type { Message } from './chatTypes';

const tts = vi.hoisted(() => ({
  available: true,
  activeKey: null as string | null,
  loadingKey: null as string | null,
  speak: vi.fn(),
  speakStream: vi.fn(),
  stop: vi.fn(),
  toggle: vi.fn(),
}));

vi.mock('./useTextToSpeech', () => ({ useTextToSpeech: () => tts }));
// `t` returns the KEY, so the queries below do not silently depend on en.json
// wording — a copy edit must never turn one of these assertions red.
vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));
// The markdown renderer is not under test; render text verbatim so assertions can
// look for the raw tags a leak would produce.
vi.mock('../MiniMarkdown', () => ({ default: ({ text }: { text: string }) => <div>{text}</div> }));
vi.mock('../RagSourcesPanel', () => ({ default: () => null }));
vi.mock('../WebSourcesPanel', () => ({ default: () => null }));

const REPLY = '<think>The journal says X, so the answer must be Y.</think>The answer is Y.';
const THOUGHT = 'The journal says X, so the answer must be Y.';
const ANSWER = 'The answer is Y.';

function show(msg: Partial<Message>, props: Record<string, unknown> = {}) {
  const messages: Message[] = [{ role: 'mnemosyne', content: REPLY, ...msg } as Message];
  return render(
    <ChatMessages
      messages={messages}
      vaultList={[]}
      lang="en"
      isStreaming={false}
      scrollRef={{ current: null }}
      onSwitchTab={vi.fn()}
      {...props}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  tts.available = true;
  tts.activeKey = null;
});
afterEach(() => { cleanup(); });

describe('read aloud', () => {
  it('speaks the answer, never the reasoning', () => {
    show({});
    fireEvent.click(screen.getByTitle('chat.readAloud'));
    expect(tts.toggle).toHaveBeenCalledOnce();
    const spoken = tts.toggle.mock.calls[0]?.[1] as string;
    expect(spoken).toBe(ANSWER);
    expect(spoken, 'the scratchpad was read out loud').not.toContain(THOUGHT);
    expect(spoken).not.toContain('<think>');
  });

  it('voice mode auto-speak strips it too', () => {
    // Auto-speak only fires for a message SEEN streaming in this session, so the
    // bubble has to settle: render streaming, then re-render finished.
    const view = show({ streaming: true }, { voiceMode: true, convId: 'c1' });
    view.rerender(
      <ChatMessages
        messages={[{ role: 'mnemosyne', content: REPLY }]}
        vaultList={[]}
        lang="en"
        isStreaming={false}
        scrollRef={{ current: null }}
        onSwitchTab={vi.fn()}
        voiceMode
        convId="c1"
      />,
    );
    expect(tts.speak).toHaveBeenCalledOnce();
    expect(tts.speak.mock.calls[0]?.[1]).toBe(ANSWER);
  });
});

describe('save to vault', () => {
  it('writes the answer, never the reasoning', () => {
    // The one that lasts: a note lands in a watched folder and gets indexed, so a
    // leak here becomes a chronicle the model retrieves later as if it were memory.
    const onSaveToVault = vi.fn();
    show({}, { onSaveToVault });
    fireEvent.click(screen.getByTitle('chat.saveToVaultTitle'));
    expect(onSaveToVault).toHaveBeenCalledWith(ANSWER);
  });
});

describe('the alternative-response tab is not a second, unfolded path', () => {
  const dual = {
    role: 'mnemosyne' as const,
    content: 'global answer',
    altContent: REPLY,
    activeTab: 'alt' as const,
    ragScope: { vaultId: undefined },
  };

  it('folds the reasoning on the alt tab as well', () => {
    show(dual, { vaultList: [{ id: 'notes', name: 'Notes', type: 'CUSTOM', state: 'ACTIVE', chronicleCount: 1 }] });
    expect(screen.queryByText(/<think>/)).toBeNull();
    expect(screen.getByText(ANSWER)).toBeTruthy();
  });

  it('speaks and saves the alt tab answer, not its scratchpad', () => {
    const onSaveToVault = vi.fn();
    show(dual, {
      onSaveToVault,
      vaultList: [{ id: 'notes', name: 'Notes', type: 'CUSTOM', state: 'ACTIVE', chronicleCount: 1 }],
    });
    fireEvent.click(screen.getByTitle('chat.saveToVaultTitle'));
    expect(onSaveToVault).toHaveBeenCalledWith(ANSWER);
  });
});

describe('a reply that is still inside its scratchpad', () => {
  it('offers no read-aloud or save until there is an answer', () => {
    // Mid-stream, everything after an unterminated <think> is reasoning. Speaking or
    // saving "nothing" is worse than not offering the action.
    show({ content: '<think>still working on it' });
    expect(screen.queryByTitle('chat.readAloud')).toBeNull();
    expect(screen.queryByTitle('chat.saveToVaultTitle')).toBeNull();
  });
});

describe('[VAULT-GOV] a reply kept local is not read aloud by a cloud voice', () => {
  const LOCK = { vaults: ['Journal Personnel'], since: '2026-08-09T10:00:00.000Z' };

  it('hands the lock to the speech engine on the read-aloud button', () => {
    // The route guard stops protected memory reaching a MODEL. It had nothing to say
    // about the answer then being POSTed, in full, to a cloud voice.
    show({}, { protectedLock: LOCK });
    fireEvent.click(screen.getByTitle('chat.readAloud'));
    expect(tts.toggle.mock.calls[0]?.[3]).toEqual({ protectedVaults: ['Journal Personnel'] });
  });

  it('hands it to voice-mode auto-speak too', () => {
    const view = show({ streaming: true }, { voiceMode: true, convId: 'c1', protectedLock: LOCK });
    view.rerender(
      <ChatMessages
        messages={[{ role: 'mnemosyne', content: REPLY }]}
        vaultList={[]} lang="en" isStreaming={false}
        scrollRef={{ current: null }} onSwitchTab={vi.fn()}
        voiceMode convId="c1" protectedLock={LOCK}
      />,
    );
    expect(tts.speak.mock.calls[0]?.[3]).toEqual({ protectedVaults: ['Journal Personnel'] });
  });

  it('passes nothing when the conversation is not locked', () => {
    show({});
    fireEvent.click(screen.getByTitle('chat.readAloud'));
    expect(tts.toggle.mock.calls[0]?.[3]).toBeUndefined();
  });
});
