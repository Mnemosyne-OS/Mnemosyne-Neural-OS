// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatComposer — the chat input bar: attachment preview, vision warning, the
 * attach (+) menu, mic button, the auto-growing textarea, and the send/stop button.
 *
 * Extracted verbatim from ChatWidget's return. Purely presentational — every piece
 * of state (input, attachments, streaming) and every action (send, stop, attach)
 * is owned by ChatWidget / its hooks and threaded in as props.
 *
 * @module chat/ChatComposer
 */
import type { useHoverTip } from './useHoverTip';
import type { ModelCapabilities } from './modelCapabilities';
import type { ChatAttachment } from './chatTypes';
import { STAGE_LABELS } from './chatTypes';
import { ChatAttachmentBar } from './ChatAttachmentBar';
import { ChatAttachMenu } from './ChatAttachMenu';
import { ChatMicButton } from './ChatMicButton';

interface ChatComposerProps {
  t: (key: string) => string;
  lang: string | undefined;
  attachments: ChatAttachment[];
  onRemoveAttachment: (index: number) => void;
  showVisionWarn: boolean;
  caps: ModelCapabilities;
  mediaInputRef: React.RefObject<HTMLInputElement>;
  onMediaInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  openMediaPicker: (accept: 'image/*' | 'video/*') => void;
  attachDocument: () => void;
  input: string;
  setInput: React.Dispatch<React.SetStateAction<string>>;
  inputRef: React.RefObject<HTMLTextAreaElement>;
  onInputPaste: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onInputDrop: (e: React.DragEvent<HTMLTextAreaElement>) => void;
  send: (overrideText?: string) => void;
  isStreaming: boolean;
  stop: () => void;
  headerTip: ReturnType<typeof useHoverTip>;
}

export function ChatComposer({
  t, lang, attachments, onRemoveAttachment, showVisionWarn, caps,
  mediaInputRef, onMediaInputChange, openMediaPicker, attachDocument,
  input, setInput, inputRef, onInputPaste, onInputDrop, send, isStreaming, stop, headerTip,
}: ChatComposerProps) {
  return (
    <div style={{ borderTop: '1px solid var(--border-subtle)', background: 'var(--bg-surface)', flexShrink: 0 }}>
      <ChatAttachmentBar attachments={attachments} onRemove={onRemoveAttachment} />
      {showVisionWarn && (
        <div style={{ padding: '6px 12px 0', fontSize: 10.5, lineHeight: 1.4, color: 'var(--accent-warning-text, #e0a030)' }}>
          ⚠ {(attachments.some(a => a.kind === 'video') && !caps.canVideo) ? t('chat.videoNeedsGemini') : t('chat.visionNeedsCloud')}
        </div>
      )}
      <input
        ref={mediaInputRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={onMediaInputChange}
      />
      <div
        onPointerDown={e => e.stopPropagation()}
        style={{
          padding: '8px 10px',
          display: 'flex', gap: '6px', alignItems: 'flex-end',
        }}
      >
        {/* Attach: single "+" that unfolds image / video / document */}
        <ChatAttachMenu
          t={t}
          caps={caps}
          onImage={() => openMediaPicker('image/*')}
          onVideo={() => openMediaPicker('video/*')}
          onDocument={attachDocument}
        />
        {/* Voice input — hybrid STT. Cloud/worker batch auto-sends; live
            streaming (local GPU) fills the composer as you speak so you can
            review/edit before sending. */}
        <ChatMicButton
          t={t}
          lang={lang}
          onTranscript={(text) => {
            const combined = input.trim() ? `${input.trim()} ${text}` : text;
            send(combined);
          }}
          onPartial={(text) => setInput(text)}
        />
        <textarea
          ref={inputRef}
          value={input}
          rows={1}
          onPaste={onInputPaste}
          onDrop={onInputDrop}
          onDragOver={e => e.preventDefault()}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => {
            // Enter sends; Shift+Enter inserts a newline
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={isStreaming ? (STAGE_LABELS[lang ?? 'en'] ?? STAGE_LABELS['en'])?.['inference'] ?? '…' : t('chat.placeholder')}
          style={{
            flex: 1,
            background: 'var(--bg-input)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '8px',
            padding: '8px 12px',
            color: 'var(--text-primary)',
            fontSize: '12px',
            outline: 'none',
            resize: 'none',
            height: '36px',
            minHeight: '36px',
            maxHeight: '120px',
            boxSizing: 'border-box',
            lineHeight: 1.4,
            fontFamily: 'inherit',
            overflowY: 'auto',
            transition: 'opacity 200ms',
          }}
        />
        {/* Stop button during streaming, Send otherwise */}
        <SendButton t={t} input={input} attachments={attachments} send={send} isStreaming={isStreaming} stop={stop} headerTip={headerTip} />
      </div>{/* close input row */}
    </div>
  );
}

/** Stop during streaming, Send otherwise. */
function SendButton({ t, input, attachments, send, isStreaming, stop, headerTip }: Pick<ChatComposerProps,
  't' | 'input' | 'attachments' | 'send' | 'isStreaming' | 'stop' | 'headerTip'>) {
  return (
    <button
      onClick={() => (isStreaming ? stop() : send())}
      disabled={!isStreaming && !input.trim() && attachments.length === 0}
      onMouseEnter={e => headerTip.show(e, isStreaming ? t('chat.stop') : t('chat.send'), 'top')}
      onMouseLeave={headerTip.hide}
      style={{
        width: '32px', height: '32px',
        background: isStreaming
          ? 'rgba(255,68,81,0.12)'
          : (input.trim() || attachments.length) ? 'var(--active-bg)' : 'transparent',
        border: `1px solid ${
          isStreaming
            ? 'rgba(255,68,81,0.35)'
            : (input.trim() || attachments.length) ? 'var(--active-border)' : 'var(--border-subtle)'
        }`,
        borderRadius: '8px',
        color: isStreaming ? 'hsla(0,70%,65%,1)' : 'var(--text-secondary)',
        cursor: (isStreaming || input.trim() || attachments.length) ? 'pointer' : 'default',
        fontSize: isStreaming ? '12px' : '14px',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        transition: 'all 200ms ease-out', flexShrink: 0,
      }}
    >
      {isStreaming ? '■' : '↑'}
    </button>
  );
}
