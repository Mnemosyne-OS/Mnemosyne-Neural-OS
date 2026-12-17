// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ReplyBody — how one assistant reply is rendered: the reasoning block (folded
 * by default, live while the model is still thinking) and the answer under it.
 *
 * The typewriter is not decoration. Providers send coarse chunks — Gemini pauses
 * to think, then dumps a block — so the raw stream reads as if the answer
 * arrived all at once. Draining the buffer at a steady per-frame rate is what
 * makes a stream LOOK like a stream; on done it snaps to the full text, so
 * nothing is ever left half-revealed.
 */
import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import MiniMarkdown from '../MiniMarkdown';
import { splitThinking } from './thinkingBlocks';

import { previewNote } from '../../../lib/noteDeepLink';
/**
 * Smooth "typewriter" reveal over the streamed text. Providers (e.g. Gemini)
 * often send coarse chunks — or pause to "think" then dump a block — so the raw
 * stream looks like it arrives all at once. This drains the buffered text at a
 * steady per-frame rate so it always reads as smooth streaming; on done it snaps
 * to the full text. Not streaming → renders the full text immediately.
 */
function TypewriterMarkdown({ text, streaming }: { text: string; streaming: boolean }) {
  const [shown, setShown] = useState(streaming ? 0 : text.length);
  const textRef = useRef(text);
  textRef.current = text;
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!streaming) { setShown(textRef.current.length); return; }
    const tick = () => {
      setShown(prev => {
        const full = textRef.current.length;
        if (prev >= full) return prev;
        return Math.min(full, prev + Math.max(2, Math.ceil((full - prev) * 0.12))); // catch up fast when far behind
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [streaming]);

  return <MiniMarkdown
              onNoteLink={(p) => { void previewNote(p); }} text={streaming ? text.slice(0, shown) : text} />;
}

/**
 * Renders a reply, folding away a reasoning model's scratchpad.
 *
 * Reasoning models put their working in `<think>…</think>` before the answer.
 * Nothing used to strip it, so DeepSeek-R1 — in the catalogue since January —
 * showed raw tags and hundreds of tokens of deliberation where the answer belongs.
 * Qwen3.5, added in the 2026-08 refresh, reasons by default, so this is now the
 * common case rather than an oddity.
 *
 * The reasoning is not thrown away, only collapsed: on a memory-grounded answer it
 * is often the most interesting part, and hiding it entirely would be its own kind
 * of dishonesty.
 *
 * With `liveThinking` the block opens by itself while the model thinks, so the
 * thought is read as it is written, and folds by itself when the answer starts.
 * A click on the fold is the reader's choice and wins over both. A stream that
 * stopped inside the thought (cut, aborted) says so instead of "Thinking…"
 * forever, and keeps the thought open: it is all the reply there is.
 */
export function ReplyBody({ text, streaming, liveThinking = false, t }: { text: string; streaming: boolean; liveThinking?: boolean; t: (k: string) => string }) {
  // null = follow the automatic state; a boolean = the reader clicked the fold.
  const [picked, setPicked] = useState<boolean | null>(null);
  const { thinking, answer, streamingThought } = splitThinking(text);
  const live = streamingThought && streaming;
  const cut = streamingThought && !streaming;
  const open = picked ?? (liveThinking && (live || cut));

  // Pins the live thought to its newest line, inside its own capped box, so a
  // long deliberation does not push the conversation off screen.
  const thoughtRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = thoughtRef.current;
    if (el && live) el.scrollTop = el.scrollHeight;
  }, [thinking, live]);

  if (!thinking && !streamingThought) return <TypewriterMarkdown text={answer} streaming={streaming} />;

  const label = live ? t('chat.thinkingInProgress') : cut ? t('chat.thinkingCut') : t('chat.thinkingDone');

  return (
    <>
      <button
        onClick={() => setPicked(!open)}
        aria-expanded={open}
        style={{
          display: 'flex', alignItems: 'center', gap: 5, marginBottom: 6,
          padding: '2px 0', background: 'transparent', border: 'none', cursor: 'pointer',
          fontSize: 11, color: 'var(--text-muted)',
        }}
      >
        <ChevronDown size={11} style={{ transform: open ? 'none' : 'rotate(-90deg)', transition: 'transform 150ms' }} />
        {label}
      </button>
      {open && thinking && (
        <div
          ref={thoughtRef}
          data-testid="reply-thought"
          style={{
            fontSize: 11, lineHeight: 1.5, color: 'var(--text-muted)',
            borderLeft: `2px solid ${live ? 'var(--accent)' : 'var(--border-subtle)'}`,
            paddingLeft: 10, marginBottom: 8,
            whiteSpace: 'pre-wrap', maxHeight: 220, overflowY: 'auto',
          }}
        >
          {thinking}
          {live && <span className="chat-thought-caret" aria-hidden="true" />}
        </div>
      )}
      {answer && <TypewriterMarkdown text={answer} streaming={streaming} />}
    </>
  );
}
