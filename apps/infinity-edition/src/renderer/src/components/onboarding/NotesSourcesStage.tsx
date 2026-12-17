// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NotesSourcesStage — on the stage of « Ton usage », what Mnemosyne OS does with
 * Logseq, AFFiNE and Notion when the person says they come from them (Tony, 30/10).
 * Beside the Obsidian track, or alone when Obsidian is not ticked.
 *
 * - AFFiNE: the app's own import (AffineImportSection, the one of Settings ›
 *   Vaults): Node is inside the app, nothing to install, AFFiNE never written.
 *   The folder it writes is declared to the vault step. The open-source command
 *   stays, folded, for someone without Mnemosyne OS.
 * - Notion: its notes are not on the machine. Two ways in: the app's own import
 *   (NotionImportSection, a token pasted once, doc 197), or Notion's Markdown
 *   export watched as a folder. Either folder is declared to the vault step.
 *
 * - Logseq, AFFiNE, Notion: « choose the folder » declares it now
 *   (declaredNoteFolders); the vault step lists it already linked.
 *
 * - graphify (doc 208 §5.11, developers only): the projects it already mapped,
 *   found in the folders the person points at (GraphifyStageCard).
 *
 * Loading, error, not installed and empty are each said.
 *
 * @module components/onboarding/NotesSourcesStage
 */
import { Suspense, useState } from 'react';
import { Check, Copy, ExternalLink, FolderPlus, X } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import BrandMark from './BrandMark';
import { addNoteFolder, readNoteFolders, removeNoteFolder, type DeclaredFolder, type NoteSource } from './declaredNoteFolders';
import GraphifyStageCard from './GraphifyStageCard';

const AFFINE_READER_URL = 'https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/tree/main/packages/affine-reader';
const AFFINE_COMMAND = 'npx @mnemosyne_os/affine-reader ./out';
const AffineImportSection = lazyWithRetry(() => import('../settings/pages/AffineImportSection'), { name: 'AffineImportSection' });
const NotionImportSection = lazyWithRetry(() => import('../settings/pages/NotionImportSection'), { name: 'NotionImportSection' });

interface Props {
  affine: boolean;
  notion: boolean;
  logseq?: boolean;
  /** A developer who uses graphify: the projects it mapped. */
  graphify?: boolean;
  /** Inside the Obsidian track: no section of its own, no top padding. */
  embedded?: boolean;
}

export default function NotesSourcesStage({ affine, notion, logseq = false, graphify = false, embedded = false }: Props) {
  const { t } = useI18n();
  const [folders, setFolders] = useState<DeclaredFolder[]>(readNoteFolders);
  const [copied, setCopied] = useState(false);

  const declare = async (source: NoteSource) => {
    try {
      const path = await window.mnemo.dialog.selectFolder();
      if (path) setFolders(addNoteFolder(path, source));
    } catch (err) {
      console.error('[NotesSourcesStage] folder picker failed:', err);
    }
  };
  const copyCommand = () => {
    navigator.clipboard.writeText(AFFINE_COMMAND).then(
      () => { setCopied(true); setTimeout(() => setCopied(false), 1800); },
      (err: unknown) => console.warn('[NotesSourcesStage] copy failed:', err),
    );
  };
  const openReader = () => {
    window.mnemo.openExternal(AFFINE_READER_URL).catch((err: unknown) => console.warn('[NotesSourcesStage] link failed:', err));
  };


  const card = { padding: '14px 16px', borderRadius: 12, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 6 } as const;
  const head = { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' } as const;
  const body = { margin: 0, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 } as const;
  const pill = { alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 999, cursor: 'pointer', fontSize: 11.5, fontWeight: 600, color: 'var(--text-primary)', background: 'var(--bg-void)', border: '1px solid var(--accent)' } as const;

  /** The folders declared for `source`, then the button that declares one more. */
  const declared = (source: NoteSource, labelKey: string) => (
    <>
      {folders.filter(f => f.source === source).map(f => (
        <div key={f.path} data-testid={`declared-${source}`} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, color: 'var(--accent-success-text)' }}>
          <Check size={13} aria-hidden />
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: 'var(--font-mono)' }} title={f.path}>{f.path}</span>
          <button type="button" aria-label={t('onboarding.notesSources.removeFolder')} title={t('onboarding.notesSources.removeFolder')} onClick={() => setFolders(removeNoteFolder(f.path))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 2 }}>
            <X size={13} />
          </button>
        </div>
      ))}
      <button type="button" data-testid={`declare-${source}`} onClick={() => { void declare(source); }} style={pill}>
        <FolderPlus size={13} aria-hidden />{t(labelKey as Parameters<typeof t>[0])}
      </button>
    </>
  );

  const cards = (
    <>
      {logseq && (
        <div data-testid="notes-source-logseq" style={card}>
          <div style={head}><span style={{ color: 'var(--accent-success-text)' }}><BrandMark name="logseq" size={15} /></span>{t('onboarding.notesSources.logseqTitle')}</div>
          <p style={body}>{t('onboarding.notesSources.logseqBody')}</p>
          {declared('logseq', 'onboarding.notesSources.declareLogseq')}
        </div>
      )}
      {affine && (
        <div data-testid="notes-source-affine" style={card}>
          <div style={head}><span style={{ color: 'var(--accent-info-text)' }}><BrandMark name="affine" size={15} /></span>{t('onboarding.notesSources.affineTitle')}</div>
          <p style={body}>{t('onboarding.notesSources.affineBody')}</p>
          {/* The app's own import (Settings › Vaults): Node is inside the app,
              nothing to install. The folder written is declared to the vault step. */}
          <ErrorBoundary fallbackLabel="AffineImportSection" surface="onboarding:affine-import">
            <Suspense fallback={null}>
              <AffineImportSection onImported={dir => setFolders(addNoteFolder(dir, 'affine'))} />
            </Suspense>
          </ErrorBoundary>
          {declared('affine', 'onboarding.notesSources.declareAffine')}
          {/* Without Mnemosyne OS: the same reader as an open-source command. */}
          <details style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            <summary style={{ cursor: 'pointer' }}>{t('onboarding.notesSources.affineOutside')}</summary>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <code data-testid="affine-command" style={{ flex: 1, padding: '8px 10px', borderRadius: 8, fontSize: 12, background: 'var(--bg-void)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', fontFamily: 'var(--font-mono)' }}>{AFFINE_COMMAND}</code>
                <button type="button" onClick={copyCommand} aria-label={t('onboarding.agentStage.copy')} title={t('onboarding.agentStage.copy')} style={{ padding: 7, borderRadius: 8, cursor: 'pointer', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: copied ? 'var(--accent-success-text)' : 'var(--text-secondary)' }}>
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
              <button type="button" onClick={openReader} style={{ ...pill, border: '1px solid var(--border-subtle)' }}>
                <ExternalLink size={13} aria-hidden />{t('onboarding.notesSources.affineGithub')}
              </button>
            </div>
          </details>
        </div>
      )}
      {notion && (
        <div data-testid="notes-source-notion" style={card}>
          <div style={head}><span style={{ color: 'var(--text-primary)' }}><BrandMark name="notion" size={15} /></span>{t('onboarding.notesSources.notionTitle')}</div>
          <p style={body}>{t('onboarding.notesSources.notionBody')}</p>
          {/* The direct import (doc 197): a token pasted once, the folder it
              writes declared to the vault step. The export stays below. */}
          <ErrorBoundary fallbackLabel="NotionImportSection" surface="onboarding:notion-import">
            <Suspense fallback={null}>
              <NotionImportSection onImported={dir => setFolders(addNoteFolder(dir, 'notion'))} />
            </Suspense>
          </ErrorBoundary>
          {declared('notion', 'onboarding.notesSources.declareNotion')}
        </div>
      )}
      {graphify && <GraphifyStageCard />}
    </>
  );

  if (embedded) return cards;
  return (
    <section data-testid="onboarding-notes-sources-stage" style={{ position: 'relative', zIndex: 5, flex: 1, minWidth: 0, height: '100%', overflowY: 'auto', padding: '48px 40px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'var(--accent)' }}>{t('onboarding.notesSources.eyebrow')}</div>
      {cards}
    </section>
  );
}
