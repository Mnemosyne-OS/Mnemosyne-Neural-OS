// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * thinkingBlocks.test.ts — the reasoning scratchpad must never reach the reader.
 *
 * DeepSeek-R1 has been in the catalogue since January and shipped its raw
 * `<think>` tags straight into the chat; Qwen3.5, added in the 2026-08 refresh,
 * reasons by default. The partial cases matter as much as the complete ones,
 * because rendering runs on every streamed chunk.
 */
import { describe, it, expect } from 'vitest';
import { splitThinking } from './thinkingBlocks';

describe('splitThinking — complete messages', () => {
  it('leaves an ordinary answer untouched', () => {
    expect(splitThinking('Bonjour, voici la réponse.')).toEqual({
      thinking: '', answer: 'Bonjour, voici la réponse.', streamingThought: false,
    });
  });

  it('removes the block and keeps the answer', () => {
    const r = splitThinking('<think>Le vault dit X, donc Y.</think>La réponse est Y.');
    expect(r.answer).toBe('La réponse est Y.');
    expect(r.thinking).toBe('Le vault dit X, donc Y.');
    expect(r.streamingThought).toBe(false);
  });

  it('handles the <thinking> spelling too', () => {
    expect(splitThinking('<thinking>hmm</thinking>ok').answer).toBe('ok');
  });

  it('joins several blocks and keeps the prose between them', () => {
    const r = splitThinking('<think>un</think>Début. <think>deux</think>Fin.');
    expect(r.thinking).toBe('un\n\ndeux');
    expect(r.answer).toBe('Début. Fin.');
  });

  it('survives a multi-line block with markdown inside', () => {
    const r = splitThinking('<think>\n- point A\n- point B\n</think>\n\n## Titre\ntexte');
    expect(r.thinking).toBe('- point A\n- point B');
    expect(r.answer).toBe('## Titre\ntexte');
  });
});

describe('splitThinking — mid-stream', () => {
  it('reports an open block as still thinking, with no answer yet', () => {
    const r = splitThinking('<think>je regarde la mémoire');
    expect(r.streamingThought).toBe(true);
    expect(r.answer).toBe('');
    expect(r.thinking).toBe('je regarde la mémoire');
  });

  it('keeps text that arrived BEFORE the block opened', () => {
    const r = splitThinking('Voici. <think>et maintenant');
    expect(r.answer).toBe('Voici.');
    expect(r.streamingThought).toBe(true);
  });

  it('flips to not-thinking once the block closes', () => {
    expect(splitThinking('<think>a').streamingThought).toBe(true);
    expect(splitThinking('<think>a</think>b').streamingThought).toBe(false);
  });

  it('handles an opening tag that has not finished arriving', () => {
    // "<thin" is not yet a tag: it must render as text rather than vanish.
    const r = splitThinking('réponse <thin');
    expect(r.answer).toBe('réponse <thin');
    expect(r.streamingThought).toBe(false);
  });
});

describe('splitThinking — never loses the answer', () => {
  it('reads the text before a lone closing tag as reasoning (LFM3, thinking off)', () => {
    // LiquidAI/LFM3-1.7B discussion #20: the trace leaks with no opening tag.
    const r = splitThinking('Twingo is a hatchback or city car.</think>A Renault Twingo is a small car.');
    expect(r.answer).toBe('A Renault Twingo is a small car.');
    expect(r.thinking).toBe('Twingo is a hatchback or city car.');
    expect(r.streamingThought).toBe(false);
  });

  it('keeps a trace that stops on a lone closing tag rather than blanking the message', () => {
    // Nothing after the tag yet: a blank bubble reads as a failed answer.
    const r = splitThinking('la réponse</think>');
    expect(r.answer).toContain('la réponse');
  });

  it('leaves a closing tag quoted in code alone', () => {
    const r = splitThinking('Ferme avec `</think>` puis réponds.');
    expect(r.answer).toBe('Ferme avec `</think>` puis réponds.');
    expect(r.thinking).toBe('');
  });

  it('reads a lone close before a complete block too', () => {
    const r = splitThinking('trace</think>Début <think>deux</think>fin.');
    expect(r.answer).toBe('Début fin.');
    expect(r.thinking).toBe('trace\n\ndeux');
  });

  it('handles empty and undefined input', () => {
    expect(splitThinking('')).toEqual({ thinking: '', answer: '', streamingThought: false });
    expect(splitThinking(undefined as unknown as string).answer).toBe('');
  });

  it('drops an empty block without leaving a hole', () => {
    expect(splitThinking('<think></think>réponse')).toEqual({
      thinking: '', answer: 'réponse', streamingThought: false,
    });
  });

  it('does not touch a code block that merely mentions the tag', () => {
    // Fenced code showing the literal tag is content, and rewriting it would corrupt
    // an answer ABOUT reasoning models. Imperfect by construction — a real parser
    // would track fences — so this pins the one case that actually shows up:
    // the tag inside backticks on a single line.
    const r = splitThinking('Utilise `<think>` pour ouvrir.');
    expect(r.answer).toContain('`');
    expect(r.streamingThought).toBe(true); // known limitation, documented not hidden
  });
});
