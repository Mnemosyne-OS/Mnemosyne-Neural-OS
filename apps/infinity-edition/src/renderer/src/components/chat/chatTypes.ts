// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatTypes — the shapes the chat module speaks (doc 101 §18.4).
 *
 * The module draws conversations; it does not know where they come from. A
 * SOURCE (today the founder's Messages, tomorrow a conversation between two
 * Mnemosyne, doc 107) turns its own records into these and hands them over,
 * with the actions that make sense for it. Nothing here names the founder.
 *
 * Types only, so Fast Refresh keeps working on the components that import it.
 *
 * @module components/chat/chatTypes
 */
import type { ReactNode } from 'react';

/** Whose side a message sits on. `me` = the person at this screen. */
export type ChatSide = 'me' | 'them';

/** A control attached to a conversation or to one message. */
export interface ChatAction {
  key: string;
  /** Read by screen readers and shown on hover; also the visible text when `showLabel`. */
  label: string;
  icon: ReactNode;
  onClick: () => void;
  /** Print the label next to the icon (a two-press delete says what the next press does). */
  showLabel?: boolean;
  /** Destructive, or armed: drawn in the danger colour. */
  danger?: boolean;
  /** On the accent: a switch that is on. */
  pressed?: boolean;
  busy?: boolean;
  disabled?: boolean;
  /** Extra hover text when the label is not enough. */
  hint?: string;
}

export interface ChatMessage {
  /** Stable within its conversation. */
  key: string;
  side: ChatSide;
  /** Who wrote it, as the screen must say it ("You", "Founder", "Unverified signature"). */
  author: string;
  /** ISO time. */
  at: string;
  /** Plain text, shown as written (line breaks kept). Ignored when `body` is given. */
  text: string;
  /** A richer body (a Markdown page). The source decides; the module only places it. */
  body?: ReactNode;
  /** Something about it is not proven (an unverified signature): drawn with a warning. */
  warn?: boolean;
  actions?: ChatAction[];
}

export interface ChatConversation {
  id: string;
  /** What it is about: the subject, or the first words when there is none. */
  title: string;
  /** The title is not proven (an unverified subject): drawn with a warning. */
  titleWarn?: boolean;
  /** A short kind label above the title ("Bug", "From the founder"). */
  tag?: string;
  /** An icon in front of the tag. */
  icon?: ReactNode;
  /** One line under the title: who spoke last, or a state. */
  subtitle?: string;
  /** ISO time of the last activity: the list is sorted on it. */
  at: string;
  unread: number;
  /** Kept at the top whatever its time (the announcements). */
  pinned?: boolean;
  /** No reply box. */
  readOnly?: boolean;
  messages: ChatMessage[];
  /** Said in the conversation when it has no message yet. */
  emptyLabel?: string;
  /** Extra words the search matches on (the first message of a titled conversation). */
  searchText?: string;
}
