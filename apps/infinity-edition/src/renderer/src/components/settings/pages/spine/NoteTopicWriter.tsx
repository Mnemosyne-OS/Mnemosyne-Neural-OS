// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteTopicWriter — on a filed card of the topic studio, the note's topic
 * written into the note itself, as one `mnemo-spine:` line of its header
 * (doc 174 §19). Only for a note inside an Obsidian vault, and only for who
 * declared Obsidian at onboarding (the vault list is empty otherwise).
 *
 * One note at a time, in two clicks: the first asks main for the exact line
 * (and the line it replaces), the second writes it, naming the modification
 * time the first one read. A note changed in between is refused, never
 * overwritten.
 *
 * @module components/settings/pages/spine/NoteTopicWriter
 */
import { useState } from 'react';
import { withDeadlineCode } from '../../../../lib/ipcTimeout';
import type { ObsidianVault } from '../../../widgets/chat/obsidianVaults';
import { isInside } from '../../../widgets/todo/todoAttachmentModel';

/** The sentence for a refusal main can give; an unknown code is shown as is. */
const ERROR_KEYS: Record<string, string> = {
  CHANGED_ON_DISK: 'spineTopics.noteTopic.errChanged',
  NOTE_DECLARES_SPINE: 'spineTopics.noteTopic.errTheirSpine',
  BAD_FRONTMATTER: 'spineTopics.noteTopic.errFrontmatter',
};

type T = (k: string, p?: Record<string, string | number>) => string;

type Step =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'confirm'; line: string; previous: string | null; mtimeMs: number }
  | { kind: 'done'; already: boolean }
  | { kind: 'failed'; code: string };

export function NoteTopicWriter({ t, filePath, topic, vaults }: {
  t: T; filePath: string; topic: string; vaults: ObsidianVault[];
}): JSX.Element | null {
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  if (!/\.md$/i.test(filePath) || !vaults.some(v => isInside(v.path, filePath))) return null;

  const run = async (op: 'preview' | 'write', mtimeMs?: number): Promise<void> => {
    setStep({ kind: 'busy' });
    try {
      const res = await withDeadlineCode(
        window.mnemo.obsidian.noteTopic({ op, path: filePath, topic, ...(mtimeMs !== undefined ? { mtimeMs } : {}) }),
        'TOPIC_TIMEOUT',
      );
      if (!res.success || !res.data) { setStep({ kind: 'failed', code: res.error ?? 'UNKNOWN' }); return; }
      const d = res.data;
      if (op === 'preview' && d.changed) setStep({ kind: 'confirm', line: d.line, previous: d.previous, mtimeMs: d.mtimeMs });
      else setStep({ kind: 'done', already: !d.changed });
    } catch (err) {
      console.error('[TOPIC-STUDIO] note topic failed:', err);
      setStep({ kind: 'failed', code: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="ts-note-topic" data-testid="note-topic">
      {(step.kind === 'idle' || step.kind === 'busy') && (
        <button className="ts-glass ts-mini" disabled={step.kind === 'busy'} onClick={() => void run('preview')}
          title={t('spineTopics.noteTopic.title')}>
          {t('spineTopics.noteTopic.write')}
        </button>
      )}
      {step.kind === 'confirm' && (
        <>
          <span className="ts-muted">
            {step.previous
              ? t('spineTopics.noteTopic.confirmReplace', { previous: step.previous, line: step.line })
              : t('spineTopics.noteTopic.confirmAdd', { line: step.line })}
          </span>
          <button className="ts-glass ts-mini" onClick={() => void run('write', step.mtimeMs)}>{t('spineTopics.noteTopic.confirm')}</button>
          <button className="ts-glass ts-mini" onClick={() => setStep({ kind: 'idle' })}
            aria-label={t('spineTopics.noteTopic.cancel')} title={t('spineTopics.noteTopic.cancel')}>✕</button>
        </>
      )}
      {step.kind === 'done' && (
        <span className="ts-muted">{t(step.already ? 'spineTopics.noteTopic.already' : 'spineTopics.noteTopic.written')}</span>
      )}
      {step.kind === 'failed' && (
        <span className="ts-muted" data-testid="note-topic-failed">
          {(() => { const key = ERROR_KEYS[step.code]; return key ? t(key) : t('spineTopics.noteTopic.errOther', { code: step.code }); })()}
        </span>
      )}
    </div>
  );
}
