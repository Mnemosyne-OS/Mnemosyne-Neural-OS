// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExportDialog — the export, said out loud.
 *
 * Writing a file is the one studio action whose result lives OUTSIDE the app,
 * so the app is the only thing that can say whether it happened. This box says
 * three things and nothing else: that it is working, that it worked and where,
 * or that it failed and why — with the two verbs that make a written file real,
 * which are opening it and finding it on the disk.
 *
 * 🪤 PORTALLED. The studio board is a transformed plane: a fixed overlay
 * rendered inside it is positioned against the transform, not the screen, and
 * lands somewhere off in the pan. Every dialog over the board goes to the body.
 *
 * ⛔ It does not close itself when the export succeeds. The whole complaint it
 * answers is that a result flashed past unread; a box that vanishes on its own
 * is the same failure with an animation.
 */
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Check, AlertTriangle, FolderOpen, ExternalLink, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { fileName, reasonKey, sizeLabel, type ExportReport } from './exportReport';

export interface ExportDialogProps {
  report: ExportReport;
  onClose: () => void;
  /** Opens the written file with the OS default application. */
  onOpenFile: (filePath: string) => void;
  /** Shows the written file in the OS file manager. */
  onRevealFile: (filePath: string) => void;
}

export default function ExportDialog({ report, onClose, onOpenFile, onRevealFile }: ExportDialogProps) {
  const { t } = useI18n();
  const running = report.phase === 'running';

  // Escape closes, once the work is over. Cutting a write in flight is not
  // something this dialog can actually do, so it does not pretend to.
  useEffect(() => {
    if (running) return;
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [running, onClose]);

  const skipped = report.skipped ?? [];
  const path = report.filePath;
  const key = report.phase === 'failed' && report.reason ? reasonKey(report.reason) : null;

  return createPortal(
    <div
      style={backdropStyle}
      // A click outside closes a finished export; during the write it does
      // nothing, because there is nothing to cancel.
      onClick={() => { if (!running) onClose(); }}
      data-testid="studio-export-dialog"
    >
      <div style={cardStyle} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true">
        <div style={headStyle}>
          {running && <Loader2 size={15} className="mnemo-spin" style={{ color: 'var(--text-muted)' }} />}
          {report.phase === 'done' && <Check size={15} style={{ color: 'var(--accent-success-text)' }} />}
          {report.phase === 'failed' && <AlertTriangle size={15} style={{ color: 'var(--accent-danger)' }} />}
          <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)', flex: 1 }}>
            {running
              ? t('imageStudio.exportRunning')
              : report.phase === 'done' ? t('imageStudio.exportDone') : t('imageStudio.exportFailed')}
          </span>
          <span style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            {report.format}
          </span>
        </div>

        {running && (
          <span style={lineStyle}>{t('imageStudio.exportRunningNote')}</span>
        )}

        {report.phase === 'done' && (
          <>
            {path && (
              <span style={{ ...lineStyle, color: 'var(--text-primary)', wordBreak: 'break-all' }}>
                {fileName(path)} · {sizeLabel(report.bytes)}
              </span>
            )}
            {path && <span style={{ ...lineStyle, fontSize: 9.5, wordBreak: 'break-all' }}>{path}</span>}
            <span style={lineStyle}>
              {t('imageStudio.exportDrawn').replace('{n}', String(report.drawn ?? 0))}
            </span>
          </>
        )}

        {report.phase === 'failed' && (
          <>
            {key && <span style={{ ...lineStyle, color: 'var(--text-primary)' }}>{t(key)}</span>}
            {/* The raw code, verbatim. It is what makes a report actionable,
                and translating it away would delete the only clue. */}
            {report.reason && (
              <code style={codeStyle}>{report.reason}</code>
            )}
          </>
        )}

        {/* 🚨 A skipped plane is not a rounding error. An export that dropped
            four pictures and said "Exported" is the failure this whole dialog
            exists to end. */}
        {skipped.length > 0 && (
          <div style={skipStyle}>
            <span style={{ fontWeight: 600 }}>
              {t('imageStudio.exportSkipped').replace('{n}', String(skipped.length))}
            </span>
            <ul style={{ margin: '3px 0 0', paddingLeft: 14 }}>
              {skipped.slice(0, 6).map((s, i) => (
                <li key={i}>
                  {s.label || t('imageStudio.text.title')} — {t(s.reason === 'pending'
                    ? 'imageStudio.exportSkipPending'
                    : 'imageStudio.exportSkipUnreadable')}
                </li>
              ))}
            </ul>
            {/* ✂️ A cut list under an exact count contradicts itself. */}
            {skipped.length > 6 && (
              <span>{t('imageStudio.exportSkipMore').replace('{n}', String(skipped.length - 6))}</span>
            )}
          </div>
        )}

        <div style={{ display: 'flex', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
          {report.phase === 'done' && path && (
            <>
              <button onClick={() => onOpenFile(path)} style={btnStyle}>
                <ExternalLink size={12} /> {t('imageStudio.exportOpen')}
              </button>
              <button onClick={() => onRevealFile(path)} style={btnStyle}>
                <FolderOpen size={12} /> {t('imageStudio.exportReveal')}
              </button>
            </>
          )}
          <button
            onClick={onClose}
            disabled={running}
            style={{ ...btnStyle, marginLeft: 'auto', opacity: running ? 0.45 : 1 }}
          >
            <X size={12} /> {t('imageStudio.close')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const backdropStyle: React.CSSProperties = {
  position: 'fixed', inset: 0, zIndex: 4000,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'rgba(0, 0, 0, 0.42)',
};

const cardStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 6,
  width: 'min(420px, calc(100vw - 32px))',
  maxHeight: 'calc(100vh - 48px)', overflowY: 'auto',
  padding: 14, borderRadius: 10,
  background: 'var(--bg-surface)',
  border: '1px solid var(--border-subtle)',
  boxShadow: '0 18px 48px rgba(0, 0, 0, 0.38)',
};

const headStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 7,
};

const lineStyle: React.CSSProperties = {
  fontSize: 10.5, color: 'var(--text-muted)', lineHeight: 1.45,
};

const codeStyle: React.CSSProperties = {
  fontSize: 9.5, fontFamily: 'var(--font-mono, monospace)',
  color: 'var(--text-secondary)', background: 'var(--bg-input)',
  border: '1px solid var(--border-subtle)', borderRadius: 6,
  padding: '4px 6px', wordBreak: 'break-all',
};

const skipStyle: React.CSSProperties = {
  fontSize: 10, color: 'var(--text-secondary)', lineHeight: 1.45,
  background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
  borderRadius: 6, padding: '5px 7px',
};

const btnStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5,
  padding: '5px 10px', borderRadius: 7, fontSize: 11, cursor: 'pointer',
  background: 'var(--bg-surface-hover)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)',
};
