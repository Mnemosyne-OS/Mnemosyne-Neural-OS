// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatReplyBody.test.tsx — live thinking: the thought is written out while the
 * model thinks, folds when the answer starts, and never takes the answer with it.
 *
 * The stream already carried `<think>` token by token (reasoningRelay, the
 * llama-server protocol, the cloud routes); only the fold hid it. These tests
 * replay a stream chunk by chunk through the real component.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ReplyBody } from './ChatReplyBody';

vi.mock('../MiniMarkdown', () => ({ default: ({ text }: { text: string }) => <div data-testid="answer">{text}</div> }));
vi.mock('../../../lib/noteDeepLink', () => ({ previewNote: vi.fn() }));

const t = (k: string): string => k;
const thought = (): HTMLElement | null => screen.queryByTestId('reply-thought');

afterEach(cleanup);

describe('ReplyBody — live thinking ON', () => {
  it('writes the thought out as it streams, token after token', () => {
    const { rerender } = render(<ReplyBody text="<think>Let" streaming liveThinking t={t} />);
    expect(thought()?.textContent).toBe('Let');
    rerender(<ReplyBody text="<think>Let me check the" streaming liveThinking t={t} />);
    expect(thought()?.textContent).toBe('Let me check the');
    expect(screen.getByText('chat.thinkingInProgress')).toBeTruthy();
  });

  it('folds the thought when the answer starts, and the answer shows', () => {
    const { rerender } = render(<ReplyBody text="<think>Let me check" streaming liveThinking t={t} />);
    expect(thought()).not.toBeNull();
    // The first answer token, still mid-stream: the fold closes right here.
    rerender(<ReplyBody text="<think>Let me check</think>It" streaming liveThinking t={t} />);
    expect(thought()).toBeNull();
    rerender(<ReplyBody text="<think>Let me check</think>It is Y." streaming={false} liveThinking t={t} />);
    expect(thought()).toBeNull();
    expect(screen.getByTestId('answer').textContent).toBe('It is Y.');
    expect(screen.getByText('chat.thinkingDone')).toBeTruthy();
  });

  it('a click on the fold wins over the automatic state', () => {
    const { rerender } = render(<ReplyBody text="<think>Hmm" streaming liveThinking t={t} />);
    fireEvent.click(screen.getByRole('button'));
    expect(thought()).toBeNull();
    rerender(<ReplyBody text="<think>Hmm, so" streaming liveThinking t={t} />);
    expect(thought()).toBeNull();
  });

  it('a stream that stopped mid-thought says so and keeps the thought open', () => {
    render(<ReplyBody text="<think>I was about to" streaming={false} liveThinking t={t} />);
    expect(screen.getByText('chat.thinkingCut')).toBeTruthy();
    expect(screen.queryByText('chat.thinkingInProgress')).toBeNull();
    expect(thought()?.textContent).toBe('I was about to');
  });
});

describe('ReplyBody — live thinking OFF', () => {
  it('keeps the thought behind its fold while the model thinks', () => {
    render(<ReplyBody text="<think>Let me check the" streaming liveThinking={false} t={t} />);
    expect(thought()).toBeNull();
    expect(screen.getByText('chat.thinkingInProgress')).toBeTruthy();
  });

  it('still opens on a click', () => {
    render(<ReplyBody text="<think>Let me check</think>It is Y." streaming={false} liveThinking={false} t={t} />);
    fireEvent.click(screen.getByRole('button'));
    expect(thought()?.textContent).toBe('Let me check');
    expect(screen.getByTestId('answer').textContent).toBe('It is Y.');
  });
});

describe('ReplyBody — the answer is never swallowed', () => {
  it('an answer after a closed thought renders in full, setting on or off', () => {
    for (const liveThinking of [true, false]) {
      render(<ReplyBody text="<think>a</think>The answer." streaming={false} liveThinking={liveThinking} t={t} />);
      expect(screen.getByTestId('answer').textContent).toBe('The answer.');
      cleanup();
    }
  });

  it('a reply with no thought renders as plain text, no fold', () => {
    render(<ReplyBody text="Just the answer." streaming={false} liveThinking t={t} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByTestId('answer').textContent).toBe('Just the answer.');
  });
});
