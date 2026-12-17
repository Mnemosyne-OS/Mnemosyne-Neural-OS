// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * thinkingBlocks.ts — folding away a reasoning model's scratchpad.
 *
 * Reasoning models emit their working before the answer, wrapped in `<think>…
 * </think>`. Nothing in the chat handled it, so DeepSeek-R1 — already in the
 * catalogue — showed users its raw tags and hundreds of tokens of deliberation
 * where an answer should be. The 2026-08 catalogue refresh adds Qwen3.5, which
 * reasons by DEFAULT, so this stops being an edge case.
 *
 * Handled at render time rather than in the stream: a streamed `<think>` arrives
 * token by token, so a stream-side filter has to buffer an unbounded amount of text
 * and decide when to give up. Rendering already re-runs on every chunk, and the
 * partial case ("the block has opened and not closed yet") is exactly the state
 * where showing "thinking…" is the right answer anyway.
 *
 * @module chat/thinkingBlocks
 */

/** A message split into the model's reasoning and its actual answer. */
export interface SplitMessage {
  /** The reasoning, joined when there were several blocks. '' when there was none. */
  thinking: string;
  /** What the user asked for. */
  answer: string;
  /** True while a block is open and unterminated — the model is still reasoning. */
  streamingThought: boolean;
}

// Both spellings occur in the wild: <think> (DeepSeek, Qwen) and <thinking>
// (Anthropic-style prompts some GGUF fine-tunes copy).
const OPEN = /<(think|thinking)>/i;
const CLOSE = /<\/(think|thinking)>/i;
const BLOCK = /<(think|thinking)>([\s\S]*?)<\/\1>/gi;

/**
 * Separates reasoning from answer.
 *
 * Never throws and never blanks a message: anything outside a complete block is
 * returned as the answer.
 *
 * A closing tag with no opening one is a reasoning trace whose opening tag lived in
 * the prompt (the chat template prefills it) or was never emitted: LFM3-1.7B does it
 * even with enable_thinking=False (LiquidAI/LFM3-1.7B discussion #20, 2026-11-02,
 * "…city car.</think>A Renault Twingo is…"). The text before it is reasoning, the
 * text after it the answer, as long as there IS text after it: a trace that stops on
 * the tag stays visible rather than leaving an empty bubble. A tag right after a
 * backtick is a mention in code, not a tag.
 *
 * @param content - The raw message text, possibly mid-stream
 * @returns The reasoning, the answer, and whether a block is still open
 */
export function splitThinking(content: string): SplitMessage {
  if (!content || !(OPEN.test(content) || CLOSE.test(content))) {
    return { thinking: '', answer: content ?? '', streamingThought: false };
  }

  const thoughts: string[] = [];
  let answer = content.replace(BLOCK, (_whole, _tag, inner: string) => {
    const t = inner.trim();
    if (t) thoughts.push(t);
    return '';
  });

  const lone = answer.search(CLOSE);
  if (lone !== -1 && answer[lone - 1] !== '`') {
    const after = answer.slice(lone).replace(CLOSE, '');
    if (after.trim()) {
      const before = answer.slice(0, lone).trim();
      if (before) thoughts.unshift(before);
      answer = after;
    }
  }

  // An opening tag with no matching close: the model is still inside its scratchpad.
  // Everything after it is reasoning-in-progress, not an answer.
  const openIdx = answer.search(OPEN);
  if (openIdx !== -1) {
    const before = answer.slice(0, openIdx);
    const partial = answer.slice(openIdx).replace(OPEN, '').trim();
    if (partial) thoughts.push(partial);
    return { thinking: thoughts.join('\n\n'), answer: before.trim(), streamingThought: true };
  }

  return { thinking: thoughts.join('\n\n'), answer: answer.trim(), streamingThought: false };
}
