// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteFileActions — the inspector's "File actions" screen: open the note in
 * the OS, copy its absolute path, export it to PDF, and the status line under
 * the buttons.
 *
 * Moved out of NoteEditorInspector as one block, byte-identical apart from
 * indentation: the section owns its own state (the status line) and reads
 * nothing of the inspector's but `path`, `title` and `getEditorHtml` — a
 * component in disguise, 155 lines of a 630-line file.
 *
 * @module components/widgets/notes/NoteFileActions
 */
import React, { useState } from 'react';
import { ExternalLink, Copy } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { copyToClipboard } from '../../../utils/clipboard';
import { useNotify } from './useNotesNotices';

export interface NoteFileActionsProps {
  /** Absolute file path of the note. */
  path: string;
  /** Title of the note — the PDF's name. */
  title?: string;
  /** The editor's live HTML, for the PDF export. */
  getEditorHtml?: () => string;
}

export default function NoteFileActions({ path, title, getEditorHtml }: NoteFileActionsProps) {
  const { t } = useI18n();
  const notify = useNotify();

  const [fileActionStatus, setFileActionStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const handleOpenInOS = async () => {
    if (!path) return;
    try {
      const res = await window.mnemo.dialog.openInOS(path);
      if (!res.success) {
        notify('error', t('notes.openInOSError').replace('{error}', res.error || 'unknown'));
      }
    } catch (err) {
      notify('error', t('notes.openInOSError').replace('{error}', String(err)));
    }
  };

  const handleCopyAbsolutePath = async () => {
    if (!path) return;
    const normPath = path.replace(/\\/g, '/');
    const ok = await copyToClipboard(normPath);
    setFileActionStatus(ok
      ? { type: 'success', message: t('notes.absolutePathCopied') }
      : { type: 'error', message: t('notes.absolutePathCopyFailed') });
    setTimeout(() => setFileActionStatus(null), 3000);
  };

  return (
    <>
      <div style={{ fontSize: '12px', color: 'var(--text-primary)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '1px solid rgba(255,255,255,0.05)', paddingBottom: '4px', marginTop: '12px' }}>
        {t('notes.fileActions')}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', gap: '8px', width: '100%' }}>
          <button
            onClick={handleOpenInOS}
            title={t('notes.openInOS')}
            style={{
              flex: 1,
              minWidth: 0,
              background: 'var(--accent-info-bg, rgba(100, 160, 255, 0.08))',
              border: '1px solid var(--accent-info-border, rgba(100, 160, 255, 0.18))',
              borderRadius: '6px',
              color: 'var(--text-primary)',
              fontSize: '11px',
              padding: '8px 4px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
              transition: 'all 120ms',
              fontWeight: 500,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis'
            }}
            onMouseEnter={e => {
              e.currentTarget.style.background = 'var(--accent-info-bg-hover, rgba(100, 160, 255, 0.15))';
              e.currentTarget.style.borderColor = 'var(--accent-info-border-hover, rgba(100, 160, 255, 0.3))';
            }}
            onMouseLeave={e => {
              e.currentTarget.style.background = 'var(--accent-info-bg, rgba(100, 160, 255, 0.08))';
              e.currentTarget.style.borderColor = 'var(--accent-info-border, rgba(100, 160, 255, 0.18))';
            }}
          >
            <ExternalLink size={12} style={{ color: 'var(--accent-info-text, #007a8c)', flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {t('notes.openInOS')}
            </span>
          </button>

          <button
            onClick={handleCopyAbsolutePath}
            title={t('notes.copyAbsolutePath')}
            style={{
              flex: 1,
              minWidth: 0,
              background: 'var(--accent-info-bg, rgba(100, 160, 255, 0.08))',
              border: '1px solid var(--accent-info-border, rgba(100, 160, 255, 0.18))',
              borderRadius: '6px',
              color: 'var(--text-primary)',
              fontSize: '11px',
              padding: '8px 4px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
              transition: 'all 120ms',
              fontWeight: 500,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis'
            }}
            onMouseEnter={e => {
              e.currentTarget.style.background = 'var(--accent-info-bg-hover, rgba(100, 160, 255, 0.15))';
              e.currentTarget.style.borderColor = 'var(--accent-info-border-hover, rgba(100, 160, 255, 0.3))';
            }}
            onMouseLeave={e => {
              e.currentTarget.style.background = 'var(--accent-info-bg, rgba(100, 160, 255, 0.08))';
              e.currentTarget.style.borderColor = 'var(--accent-info-border, rgba(100, 160, 255, 0.18))';
            }}
          >
            <Copy size={12} style={{ color: 'var(--accent-info-text, #007a8c)', flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {t('notes.copyAbsolutePath')}
            </span>
          </button>
        </div>

        <button
          onClick={async () => {
            if (!title || !getEditorHtml) return;
            const html = getEditorHtml();
            try {
              const res = await window.mnemo.dialog.exportPdf(title, html);
              if (res.canceled) return;
              if (!res.success) throw new Error(res.error);
              
              setFileActionStatus({
                type: 'success',
                message: t('notes.exportPdfSuccess')
              });
              setTimeout(() => setFileActionStatus(null), 3000);
            } catch (err) {
              setFileActionStatus({
                type: 'error',
                message: t('notes.exportPdfError', { error: String(err) })
              });
              setTimeout(() => setFileActionStatus(null), 3000);
            }
          }}
          title={t('notes.exportToPdf')}
          style={{
            width: '100%',
            background: 'var(--accent-info-bg, rgba(100, 160, 255, 0.08))',
            border: '1px solid var(--accent-info-border, rgba(100, 160, 255, 0.18))',
            borderRadius: '6px',
            color: 'var(--text-primary)',
            fontSize: '11px',
            padding: '8px 4px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '4px',
            transition: 'all 120ms',
            fontWeight: 500
          }}
          onMouseEnter={e => {
            e.currentTarget.style.background = 'var(--accent-info-bg-hover, rgba(100, 160, 255, 0.15))';
            e.currentTarget.style.borderColor = 'var(--accent-info-border-hover, rgba(100, 160, 255, 0.3))';
          }}
          onMouseLeave={e => {
            e.currentTarget.style.background = 'var(--accent-info-bg, rgba(100, 160, 255, 0.08))';
            e.currentTarget.style.borderColor = 'var(--accent-info-border, rgba(100, 160, 255, 0.18))';
          }}
        >
          <span style={{ fontWeight: 600 }}>PDF</span>
          <span>{t('notes.exportToPdf')}</span>
        </button>

        {/* Status Message */}
        {fileActionStatus && (
          <div style={{
            fontSize: '11px',
            color: fileActionStatus.type === 'success' ? 'var(--accent-success-text)' : 'var(--accent-danger-text)',
            padding: '4px 6px',
            borderRadius: '4px',
            background: 'var(--bg-void)',
            textAlign: 'center',
            marginTop: '2px',
            border: fileActionStatus.type === 'success' ? '1px solid var(--accent-success-border)' : '1px solid var(--accent-danger-border)'
          }}>
            {fileActionStatus.message}
          </div>
        )}
      </div>
    </>
  );
}
