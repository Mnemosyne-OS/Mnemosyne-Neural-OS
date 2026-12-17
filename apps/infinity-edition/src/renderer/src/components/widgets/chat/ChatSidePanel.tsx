// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatSidePanel — what an answer stands on, beside the conversation.
 *
 * Only drawn when the chat fills the screen. Under each bubble the sources and
 * the verification are folded lines, because in a 460px window there is no
 * room for more; full screen there is a whole column of it, so the answer the
 * reader is on gets its proof laid open on the right: the verification pass
 * first (when it ran), then the memory it read, the web pages, the images.
 *
 * Which answer: the one the reader clicked, else the latest (see
 * `sideAnswerIndex`). The panel never shows sources under an answer that did
 * not read them: the alt tab has its own list, and a verdict belongs to the
 * current tab's text only, as under the bubble.
 */
import { useMemo } from 'react';
import RagSourcesPanel from '../RagSourcesPanel';
import WebSourcesPanel from '../WebSourcesPanel';
import { TheiaImagesPanel } from '../TheiaImagesPanel';
import { VerificationPanel } from './VerificationPanel';
import { splitThinking } from './thinkingBlocks';
import { hasLawArticle } from '../../../../../shared/retrieval/lawSpine';
import {
  displayedSourcesOf, findNotesVault, vaultLabelFrom,
  type ChatVaultEntry, type Message,
} from './chatTypes';
import ClioMomentChips from './ClioMomentChips';
import SplatObjectChips from './SplatObjectChips';

/** The panel's width, px: wide enough for a quoted passage, narrow next to the reading column. */
const SIDE_PANEL_PX = 360;

interface ChatSidePanelProps {
  messages: Message[];
  /** The answer described, from `sideAnswerIndex`. null = no answer yet. */
  index: number | null;
  vaultList: ChatVaultEntry[];
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export function ChatSidePanel({ messages, index, vaultList, t }: ChatSidePanelProps) {
  const vaultLabel = useMemo(() => vaultLabelFrom(vaultList), [vaultList]);
  const notesVaultId = findNotesVault(vaultList)?.id;
  const msg = index !== null ? messages[index] : undefined;

  const shell = (body: React.ReactNode) => (
    <aside
      data-testid="chat-side-panel"
      onPointerDown={e => e.stopPropagation()}
      style={{
        width: SIDE_PANEL_PX, flexShrink: 0, minHeight: 0,
        display: 'flex', flexDirection: 'column',
        borderLeft: '1px solid var(--border-subtle)', background: 'var(--bg-panel)',
      }}
    >
      <div style={{
        padding: '12px 16px', fontSize: 11, fontWeight: 600, letterSpacing: '0.5px',
        textTransform: 'uppercase', color: 'var(--text-muted)',
        borderBottom: '1px solid var(--border-subtle)', flexShrink: 0,
      }}>
        {t('chat.side.title')}
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {body}
      </div>
    </aside>
  );

  const muted = (text: string) => (
    <div style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--text-muted)' }}>{text}</div>
  );

  if (!msg) return shell(muted(t('chat.side.empty')));
  if (msg.streaming || msg.isGeneratingAlt) return shell(muted(t('chat.side.writing')));

  const { question, sources, showVerification, hasSources, hasImages, web } = sideFacts(messages, index, msg, notesVaultId);

  const section = (label: string, child: React.ReactNode) => (
    <section>
      <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 2 }}>{label}</div>
      {child}
    </section>
  );

  return shell(
    <>
      {question && (
        <div
          title={question}
          style={{
            fontSize: 12, lineHeight: 1.45, color: 'var(--text-secondary)',
            display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
          }}
        >
          {t('chat.side.answerTo', { question })}
        </div>
      )}

      {showVerification && msg.verification && section(t('chat.side.verification'), (
        <VerificationPanel
          verification={msg.verification}
          answer={splitThinking(msg.content).answer}
          question={question}
          defaultOpen
        />
      ))}

      {hasSources && sources && section(t('chat.side.memory'), (
        <MemoryBlock sources={sources} images={msg.imageResults} vaultLabel={vaultLabel} t={t} />
      ))}

      {hasImages && msg.imageResults && section(t('chat.side.images'), (
        <TheiaImagesPanel images={msg.imageResults} allPaths={msg.imageAllPaths} />
      ))}

      {web && section(t('chat.side.web'), (
        <WebSourcesPanel
          query={web.query}
          originalQuery={web.originalQuery}
          results={web.results}
          error={web.error}
          decision={web.decision}
          defaultOpen
        />
      ))}

      {!showVerification && !hasSources && !hasImages && !web && muted(t('chat.side.none'))}

      {muted(t('chat.side.pickHint'))}
    </>,
  );
}

/** What the panel shows for one answer: the question it replies to, and which sections it has. */
function sideFacts(messages: Message[], index: number | null, msg: Message, notesVaultId: string | undefined) {
  const question = [...messages.slice(0, index ?? 0)].reverse().find(m => m.role === 'user')?.content ?? '';
  const sources = displayedSourcesOf(msg, notesVaultId);
  const showVerification = !!msg.verification && (msg.activeTab ?? 'current') === 'current';
  const hasSources = !!sources && sources.length > 0;
  const hasImages = !!msg.imageResults && msg.imageResults.length > 0;
  const web = msg.webSearch && (msg.webSearch.results.length > 0 || msg.webSearch.error || msg.webSearch.decision)
    ? msg.webSearch : undefined;
  return { question, sources, showVerification, hasSources, hasImages, web };
}

/** The memory the answer read: the sources, the law notice, the chips. */
function MemoryBlock({ sources, images, vaultLabel, t }: {
  sources: NonNullable<ReturnType<typeof displayedSourcesOf>>;
  images: Message['imageResults'];
  vaultLabel: (key: string) => string;
  t: ChatSidePanelProps['t'];
}) {
  return (
    <>
      <RagSourcesPanel sources={sources.map(s => ({ ...s, vault: vaultLabel(s.vault) }))} defaultOpen />
      {hasLawArticle(sources.map(s => s.spineType)) && (
        <div style={{ marginTop: 6, fontSize: 10.5, color: 'var(--text-muted)' }}>⚖️ {t('chat.lawNotice')}</div>
      )}
      <ClioMomentChips sources={sources} />
      <SplatObjectChips sources={sources} images={images} />
    </>
  );
}
