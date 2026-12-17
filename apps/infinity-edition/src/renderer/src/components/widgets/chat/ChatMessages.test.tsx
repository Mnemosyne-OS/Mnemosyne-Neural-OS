// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatMessages.test.tsx — the read-aloud button had zero coverage despite a
 * confirmed bug: `tts.speak`/`tts.toggle` were keyed on the raw message index
 * (`String(i)`) while `seenStreamingRef`/`autoSpokenRef` in this same file were
 * already conversation-scoped (`${convId}:${i}`) — a deliberate fix noted in
 * their own comment. Switching conversations while TTS was playing left the
 * OLD audio running and made a message at the SAME index in the NEW
 * conversation show as "currently speaking", a UI lie.
 *
 * Mocks useTextToSpeech entirely — the audio pipeline itself is covered by
 * useTextToSpeech.test.ts; this file only exercises the KEY ChatMessages hands
 * it and what happens on a conversation switch.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ChatMessages } from './ChatMessages';
import type { Message, ChatVaultEntry } from './chatTypes';

const speak = vi.fn();
const toggle = vi.fn();
const stop = vi.fn();
let activeKey: string | null = null;
let loadingKey: string | null = null;

vi.mock('./useTextToSpeech', () => ({
  useTextToSpeech: () => ({
    available: true,
    get activeKey() { return activeKey; },
    get loadingKey() { return loadingKey; },
    speak,
    toggle,
    stop,
  }),
}));

// The waking line's engine wait stays pending here: its own test drives it.
vi.mock('./imagesWakeFill', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./imagesWakeFill')>()),
  liveWakeFillDeps: {
    status: () => new Promise(() => {}),
    search: async () => null,
    sleep: () => new Promise(() => {}),
    now: () => 0,
  },
}));

const reply = (content: string): Message => ({ role: 'mnemosyne', content });

function renderMessages(messages: Message[], convId: string) {
  return render(
    <ChatMessages
      messages={messages}
      vaultList={[] as ChatVaultEntry[]}
      lang="en"
      isStreaming={false}
      scrollRef={{ current: null }}
      onSwitchTab={vi.fn()}
      convId={convId}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  activeKey = null;
  loadingKey = null;
});

describe('🚨 the read-aloud key is conversation-scoped, not a bare message index', () => {
  it('clicking the speaker button toggles with a `${convId}:${index}` key, not the bare index', () => {
    renderMessages([reply('hello there')], 'conv-A');
    const btn = screen.getByTitle('Read aloud');
    fireEvent.click(btn);
    expect(toggle).toHaveBeenCalledWith('conv-A:0', 'hello there', 'en', undefined);
  });

  it('a message at the SAME index in a DIFFERENT conversation does not read as active', () => {
    // The bug: tts.activeKey held a bare "0" from conv-A's message 0, and
    // conv-B's own message 0 would then ALSO show as playing.
    activeKey = '0'; // simulates the OLD (unfixed) key shape leaking in
    renderMessages([reply('unrelated content in conv B')], 'conv-B');
    // The fixed key for this bubble is "conv-B:0", never "0" — so it must not
    // read as the active (currently-speaking) one.
    expect(screen.getByTitle('Read aloud')).toBeInTheDocument();
    expect(screen.queryByTitle('Stop')).not.toBeInTheDocument();
  });

  it('the button shows as active only when activeKey matches the conv-scoped key', () => {
    activeKey = 'conv-A:0';
    renderMessages([reply('speaking now')], 'conv-A');
    expect(screen.getByTitle('Stop')).toBeInTheDocument();
  });
});

describe('🚨 switching conversations stops whatever was playing', () => {
  it('calls tts.stop() when convId changes', () => {
    const { rerender } = renderMessages([reply('a')], 'conv-A');
    expect(stop).not.toHaveBeenCalled();

    rerender(
      <ChatMessages
        messages={[reply('b')]}
        vaultList={[] as ChatVaultEntry[]}
        lang="en"
        isStreaming={false}
        scrollRef={{ current: null }}
        onSwitchTab={vi.fn()}
        convId="conv-B"
      />,
    );
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('does NOT call stop() on a re-render with the SAME convId (e.g. a streamed token arriving)', () => {
    const { rerender } = renderMessages([reply('a')], 'conv-A');
    rerender(
      <ChatMessages
        messages={[reply('a longer answer now')]}
        vaultList={[] as ChatVaultEntry[]}
        lang="en"
        isStreaming={false}
        scrollRef={{ current: null }}
        onSwitchTab={vi.fn()}
        convId="conv-A"
      />,
    );
    expect(stop).not.toHaveBeenCalled();
  });
});

describe('doc 178 §10 — what left the graphics card for the local model is said under the answer', () => {
  it('names the engines: a product name when there is one, the panel label otherwise', () => {
    renderMessages([{
      ...reply('Hello'),
      gpuFreed: [
        { id: 'tts-qwen3', kind: 'tts-neural', detail: 'Qwen3-TTS' },
        { id: 'stt-gpu', kind: 'stt-gpu', detail: null },
      ],
    }], 'conv-A');
    const line = screen.getByTestId('chat-gpu-freed');
    expect(line.textContent).toContain('Qwen3-TTS');
    expect(line.textContent).toContain('Speech recognition (GPU)');
    expect(line.textContent).toMatch(/local model/i);
    expect(line.getAttribute('title')).toMatch(/graphics card/i);
  });

  it('is shown while the model loads, not only once the answer is whole', () => {
    renderMessages([{ ...reply(''), streaming: true, gpuFreed: [{ id: 'tts-qwen3', kind: 'tts-neural', detail: 'Qwen3-TTS' }] }], 'conv-A');
    expect(screen.getByTestId('chat-gpu-freed')).toBeInTheDocument();
  });

  it('nothing when nothing had to leave', () => {
    renderMessages([reply('a'), { ...reply('b'), gpuFreed: [] }], 'conv-A');
    expect(screen.queryByTestId('chat-gpu-freed')).not.toBeInTheDocument();
  });
});

describe('G21 — an answer the provider cut says so under the bubble', () => {
  it('a length cut renders the notice with the provider\'s word in the hint', () => {
    renderMessages([{ ...reply('Half a'), cut: { kind: 'length', reason: 'MAX_TOKENS' } }], 'conv-A');
    const line = screen.getByTestId('chat-cut-by-provider');
    expect(line.textContent).toMatch(/cut short/i);
    expect(line.textContent).toMatch(/budget/i);
    expect(line.getAttribute('title')).toContain('MAX_TOKENS');
  });

  it('a safety cut and an unclassified one read differently, and the unknown word is shown', () => {
    renderMessages([
      { ...reply('a'), cut: { kind: 'safety', reason: 'SAFETY' } },
      { ...reply('b'), cut: { kind: 'other', reason: 'MALFORMED_FUNCTION_CALL' } },
    ], 'conv-A');
    const lines = screen.getAllByTestId('chat-cut-by-provider');
    expect(lines).toHaveLength(2);
    expect(lines[0]!.textContent).toMatch(/withheld/i);
    expect(lines[1]!.textContent).toContain('MALFORMED_FUNCTION_CALL');
  });

  it('nothing while the words are still arriving, nothing on a whole answer', () => {
    renderMessages([
      { ...reply('still…'), streaming: true, cut: { kind: 'length', reason: 'MAX_TOKENS' } },
      reply('whole'),
    ], 'conv-A');
    expect(screen.queryByTestId('chat-cut-by-provider')).not.toBeInTheDocument();
  });
});

describe('doc 134 — a reply that read a local ordinance carries the fixed legal line', () => {
  const law = { vault: 'APP-MNEMOSYNE-PLUGINS-MNEMO-LAW', text: 'Austin, TX · § 8-1-51', spineType: 'LAW_ARTICLE' };
  const note = { vault: 'NOTES', text: 'a note', spineType: 'NOTE' };

  it('shows the line when one of the sources is an ordinance, whatever the model wrote', () => {
    renderMessages([{ ...reply('The limit is 85 dB.'), ragSources: [note, law] }], 'conv-A');
    expect(screen.getByTestId('law-notice').textContent).toMatch(/not legal advice/i);
  });

  it('nothing without an ordinance, and nothing while the reply is still streaming', () => {
    renderMessages([
      { ...reply('plain'), ragSources: [note] },
      { ...reply('still…'), streaming: true, ragSources: [law] },
    ], 'conv-A');
    expect(screen.queryByTestId('law-notice')).not.toBeInTheDocument();
  });
});

describe('doc 134 — a source card names an app vault and a law the way a person reads them', () => {
  it('shows "MnemoLaw" and "Local ordinance", not the folder slug and the spine id', () => {
    const vaultList = [{
      id: 'v-law', name: 'MnemoLaw', slug: 'app-mnemosyne-plugins-mnemo-law',
      type: 'CUSTOM', state: 'ACTIVE', chronicleCount: null,
    }] as unknown as ChatVaultEntry[];
    render(
      <ChatMessages
        messages={[{ ...reply('The text says restraint.'), ragSources: [
          { vault: 'app-mnemosyne-plugins-mnemo-law', text: '# Austin, TX · § 3-4-1', spineType: 'LAW_ARTICLE' },
        ] }]}
        vaultList={vaultList}
        lang="en"
        isStreaming={false}
        scrollRef={{ current: null }}
        onSwitchTab={vi.fn()}
        convId="conv-A"
      />,
    );
    fireEvent.click(screen.getByText(/memory source/));
    expect(screen.getByText('MnemoLaw')).toBeInTheDocument();
    expect(screen.queryByText('app-mnemosyne-plugins-mnemo-law')).not.toBeInTheDocument();
    expect(screen.getByText('Local ordinance')).toBeInTheDocument();
  });
});

describe('the assistant name is worn on its replies, never mistaken for the vault badge', () => {
  const user = (content: string): Message => ({ role: 'user', content });
  const renderNamed = (messages: Message[], assistantName?: string) => render(
    <ChatMessages
      messages={messages}
      vaultList={[] as ChatVaultEntry[]}
      lang="en"
      isStreaming={false}
      scrollRef={{ current: null }}
      onSwitchTab={vi.fn()}
      convId="conv-N"
      assistantName={assistantName}
    />,
  );

  it('a reply carries the name the person gave their assistant', () => {
    renderNamed([user('hi'), reply('hello')], 'Athena');
    const pills = screen.getAllByTestId('assistant-name-pill');
    expect(pills).toHaveLength(1);
    expect(pills[0]).toHaveTextContent('Athena');
  });

  it('a user turn never wears it', () => {
    renderNamed([user('hi')], 'Athena');
    expect(screen.queryByTestId('assistant-name-pill')).not.toBeInTheDocument();
  });

  it('a spoken reply shows the name AND the voice pill', () => {
    renderNamed([{ ...reply('said aloud'), spoken: true }], 'Athena');
    expect(screen.getByTestId('assistant-name-pill')).toHaveTextContent('Athena');
    expect(screen.getByTestId('voice-pill')).toBeInTheDocument();
  });

  it('no name passed = no pill', () => {
    renderNamed([reply('hello')]);
    expect(screen.queryByTestId('assistant-name-pill')).not.toBeInTheDocument();
  });
});

describe('the verdict sits under the checked version only (doc 129, M71)', () => {
  const checked = (activeTab: 'current' | 'alt'): Message => ({
    role: 'mnemosyne', content: 'the checked answer', altContent: 'another take', activeTab,
    verification: { status: 'failed', code: 'VERIFY_TIMEOUT' },
  });
  it('shows it under the answer that was checked', () => {
    renderMessages([checked('current')], 'c');
    expect(screen.queryByTestId('chat-verification')).not.toBeNull();
  });
  it('hides it under the alternative tab, which it never read', () => {
    renderMessages([checked('alt')], 'c');
    expect(screen.queryByTestId('chat-verification')).toBeNull();
  });
});

describe('memories cut to fit the window are said under the answer (field 2026-10-17)', () => {
  it('says how many were read, of how many found, and in which window', () => {
    renderMessages([{ ...reply('No note on that.'), memoryTrimmed: { kept: 1, found: 5, windowTokens: 4096, declared: true } }], 'conv-A');
    const line = screen.getByTestId('chat-memory-trimmed');
    expect(line.textContent).toContain('1 of 5 memories read');
    expect(line.textContent).toContain('4096');
    // A declared window sends the person to the field they typed it in.
    expect(line.getAttribute('title')).toContain('OLLAMA_CONTEXT_LENGTH');
    // ...and says so ON the line, not only in a tooltip nobody hovers (field 2026-10-18).
    const action = screen.getByTestId('chat-memory-trimmed-action');
    expect(line.contains(action)).toBe(true);
    expect(action.textContent).toContain('OLLAMA_CONTEXT_LENGTH');
    expect(action.textContent).toContain('Self-hosted server');
  });

  it('a measured local window gets the other hint, and an uncut answer no line', () => {
    renderMessages([
      { ...reply('a'), memoryTrimmed: { kept: 0, found: 3, windowTokens: 4096, declared: false } },
      reply('b'),
    ], 'conv-A');
    const lines = screen.getAllByTestId('chat-memory-trimmed');
    expect(lines).toHaveLength(1);
    expect(lines[0]!.getAttribute('title')).not.toContain('OLLAMA_CONTEXT_LENGTH');
    // A local model has no server to resize: the step it CAN take is printed.
    const action = screen.getByTestId('chat-memory-trimmed-action');
    expect(action.textContent).not.toContain('OLLAMA_CONTEXT_LENGTH');
    expect(action.textContent).toContain('new conversation');
  });
});

describe('doc 174 §18 — « Write into Obsidian » under a reply, fed by THIS reply', () => {
  it('sends the closest question above and the files of this reply\'s sources', async () => {
    const { resetObsidianVaultsCache } = await import('./obsidianVaults');
    resetObsidianVaultsCache();
    vi.mocked(window.mnemo.profile.get).mockResolvedValueOnce({ obsidianUser: true });
    vi.mocked(window.mnemo.obsidian.vaults).mockResolvedValueOnce({ success: true, data: { vaults: [{ path: 'C:/Obs/V', name: 'V' }] } });
    vi.mocked(window.mnemo.obsidian.exportNote).mockResolvedValueOnce({ success: true, data: { path: 'p', name: 'n.md' } });
    renderMessages([
      { role: 'user', content: 'First question' },
      { ...reply('first answer'), ragSources: [{ vault: 'NOTES', text: 'x', filePath: 'C:/Obs/V/Old.md' }] },
      { role: 'user', content: 'Second question' },
      { ...reply('second answer'), ragSources: [
        { vault: 'NOTES', text: 'a', filePath: 'C:/Obs/V/Plan.md' },
        { vault: 'NOTES', text: 'no file' },
      ] },
    ], 'conv-A');
    const buttons = await screen.findAllByRole('button', { name: 'Write into Obsidian' });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[1]!);
    await vi.waitFor(() => expect(window.mnemo.obsidian.exportNote).toHaveBeenCalledWith({
      vault: 'C:/Obs/V', answer: 'second answer', question: 'Second question',
      sourcePaths: ['C:/Obs/V/Plan.md'], sourcesHeading: 'Sources',
    }));
  });
});

describe('a turn the credit gate refused (field 2026-12-10)', () => {
  it('draws the three ways on under the bubble', () => {
    renderMessages([{ ...reply('no credit'), error: true, creditBlock: { reason: 'no_account' } }], 'conv-C');
    expect(screen.getByTestId('chat-credit-doors')).toBeInTheDocument();
  });

  it('an alternative refused: the doors follow its tab, not the first answer', () => {
    const msg = { ...reply('a fine first answer'), altContent: '⚠ no credit', altCreditBlock: { reason: 'exhausted' as const } };
    const first = renderMessages([{ ...msg, activeTab: 'current' as const }], 'conv-F');
    expect(screen.queryByTestId('chat-credit-doors'), 'the first answer went through').toBeNull();
    first.unmount();
    renderMessages([{ ...msg, activeTab: 'alt' as const }], 'conv-G');
    expect(screen.getByTestId('chat-credit-doors')).toBeInTheDocument();
  });

  it('draws nothing under an ordinary error, nor while the turn streams', () => {
    renderMessages([{ ...reply('quota'), error: true }], 'conv-D');
    expect(screen.queryByTestId('chat-credit-doors')).toBeNull();
    renderMessages([{ ...reply(''), streaming: true, creditBlock: { reason: 'exhausted' } }], 'conv-E');
    expect(screen.queryByTestId('chat-credit-doors')).toBeNull();
  });
});

describe('field 2026-12-11 — an image memory still loading says so under the answer', () => {
  const waking = (reason: 'warming' | 'indexing') => ({ reason, query: 'where is the emergency stop', workspaceIds: ['w'] });

  it('loading and indexing each name their own cause', () => {
    renderMessages([
      { ...reply('a'), imagesWaking: waking('warming') },
      { ...reply('b'), imagesWaking: waking('indexing') },
    ], 'conv-A');
    const lines = screen.getAllByTestId('chat-images-waking');
    expect(lines).toHaveLength(2);
    expect(lines[0]!.textContent).toMatch(/is loading/i);
    expect(lines[1]!.textContent).toMatch(/is indexing/i);
    expect(lines[0]!.textContent).toMatch(/will appear here/i);
  });

  it('nothing while the words arrive, nothing once thumbnails are there, nothing on an ordinary answer', () => {
    renderMessages([
      { ...reply('still…'), streaming: true, imagesWaking: waking('warming') },
      { ...reply('filled'), imagesWaking: waking('warming'), imageResults: [{ vault: 'V', workspaceId: 'w', chronicleId: 1, fileName: 'a.png', filePath: 'C:/a.png', score: 0.2, width: 1, height: 1, thumbDataUrl: null }] },
      reply('plain'),
    ], 'conv-A');
    expect(screen.queryByTestId('chat-images-waking')).not.toBeInTheDocument();
  });
});
