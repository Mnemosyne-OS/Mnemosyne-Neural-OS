// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatComposer — the box a message is written in (doc 101 §18.4).
 *
 * Controlled: the source keeps the words, so a failed send keeps them too.
 * Ctrl/⌘ + Enter sends. A subject line appears only when the source asks for
 * one (a new conversation), never under a reply.
 *
 * @module components/chat/ChatComposer
 */
import type { ReactNode } from 'react';
import { Send } from 'lucide-react';

/** A controlled composer: the source owns the words, so a failed send keeps them. */
export interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder: string;
  sendLabel: string;
  sendingLabel: string;
  sending: boolean;
  maxLength: number;
  rows?: number;
  /** A subject field above the text. Absent = no subject. */
  subject?: { value: string; onChange: (value: string) => void; placeholder: string; maxLength: number };
  /** The line beside the button: what happened to the last send, or a promise. */
  status?: string;
  statusTone?: 'muted' | 'danger' | 'warning';
  /** Under everything (a recovery form for a key that will not open). */
  extra?: ReactNode;
  /** A reply sits under a conversation; a new message fills its pane. */
  mode: 'reply' | 'new';
}

/** The text box, its optional subject, and the send button. */
export default function ChatComposer({
  value, onChange, onSubmit, placeholder, sendLabel, sendingLabel, sending, maxLength, rows,
  subject, status, statusTone = 'muted', extra, mode,
}: ChatComposerProps): JSX.Element {
  const empty = value.trim() === '';
  return (
    <div className={`chat-composer chat-composer--${mode}`}>
      {subject && (
        <input
          className="chat-subject"
          value={subject.value}
          onChange={(e) => subject.onChange(e.target.value.slice(0, subject.maxLength))}
          placeholder={subject.placeholder}
          aria-label={subject.placeholder}
          disabled={sending}
          maxLength={subject.maxLength}
        />
      )}
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value.slice(0, maxLength))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            if (!sending && !empty) onSubmit();
          }
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        rows={rows ?? (mode === 'new' ? 6 : 3)}
        disabled={sending}
      />
      <div className="chat-composer-row">
        <span className={`chat-status chat-status--${statusTone}`}>{status ?? ''}</span>
        <button type="button" className="primary" onClick={onSubmit} disabled={sending || empty}>
          <Send size={13} aria-hidden />
          {sending ? sendingLabel : sendLabel}
        </button>
      </div>
      {extra}
    </div>
  );
}
