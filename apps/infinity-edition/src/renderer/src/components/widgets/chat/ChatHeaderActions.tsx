// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatHeaderActions — the chat widget's header: the state indicator, and only it.
 *
 * It used to carry new-chat / new-window / history buttons plus the ChatToolbox.
 * All four moved into the settings rail on the right, because the toolbox and the
 * rail exposed the SAME controls (thinking mode, RAG mode, web, open mind) from
 * two different corners of one widget. Consolidating cost the header its buttons;
 * what it bought is that there is now one place to look.
 *
 * What stayed is what is not a control: a dot reporting what the widget is doing
 * right now (searching the web, streaming, vectorising). A status belongs where
 * the eye already rests — the title bar — not in a panel that folds away.
 *
 * @module chat/ChatHeaderActions
 */
import type { useHoverTip } from './useHoverTip';

interface ChatHeaderActionsProps {
  t: (key: string) => string;
  headerTip: ReturnType<typeof useHoverTip>;
  isVectorizing: boolean;
  isStreaming: boolean;
  webSearching: boolean;
}

export function ChatHeaderActions({
  t, headerTip, isVectorizing, isStreaming, webSearching,
}: ChatHeaderActionsProps) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
      {/* Streaming indicator (blue = web searching, green = streaming, orange = vectorizing) */}
      <div
        onMouseEnter={e => headerTip.show(e, webSearching ? (t('chat.webSearching') || 'Searching the web…') : '', 'bottom')}
        onMouseLeave={headerTip.hide}
        style={{
          width: 6, height: 6, borderRadius: '50%',
          background: webSearching ? 'var(--accent-link, #4ea1ff)' : isStreaming ? 'var(--accent-green, #00e676)' : isVectorizing ? 'var(--accent-orange, #f59e0b)' : 'var(--text-muted)',
          boxShadow: webSearching ? '0 0 6px var(--accent-link, #4ea1ff)' : isStreaming ? '0 0 6px var(--accent-green, #00e676)' : isVectorizing ? '0 0 6px var(--accent-orange, #f59e0b)' : 'none',
          transition: 'all 300ms ease-out',
        }}
      />
    </div>
  );
}
