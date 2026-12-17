// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerNoteWidget — a file of a place, in a window of its own on the board.
 *
 * The shell around the explorer's own editor (`explorer/ExplorerNote`, or
 * `explorer/ExplorerPdf` for a PDF), opened by `OPEN_FILE_NOTE_EVENT`. Same
 * promises as the panel inside the explorer: saved by itself, YAML header kept
 * byte for byte, a file changed on disk never overwritten silently. Being a
 * window, it stays open beside whatever the note is about, and the explorer
 * can pull away to its far view without taking the note with it.
 *
 * The title bar carries the file's name: three notes on a board must be told
 * apart from a distance.
 *
 * @module widgets/ExplorerNoteWidget
 */
import { Suspense, useCallback, useRef, useState, type RefObject } from 'react';
import { Loader2 } from 'lucide-react';
import WidgetShell from './WidgetShell';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { requestFileNoteWindow } from '../../lib/noteDeepLink';
import { useI18n } from '../../i18n/useI18n';
import { docPanelKind } from './explorer/noteText';
import { sayError } from './explorer/explorerView';
import OpenWithKeep from './explorer/OpenWithKeep';
import { guardedLeave, type PdfLeaveGuard } from './explorer/pdfLeaveGuard';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';

const ExplorerNote = lazyWithRetry(() => import('./explorer/ExplorerNote'), { name: 'ExplorerNote' });
const ExplorerPdf = lazyWithRetry(() => import('./explorer/ExplorerPdf'), { name: 'ExplorerPdf' });

interface Props {
  id: WidgetId;
  initialX: number;
  initialY: number;
  zIndex: number;
  canvasRef: RefObject<HTMLDivElement | null>;
  others: WidgetRect[];
  onFocus: () => void;
  onClose: () => void;
  onDragEnd: (x: number, y: number) => void;
  onResizeEnd: (w: number, h: number) => void;
  onGuide: (gx: number | null, gy: number | null) => void;
  /** The file this window holds. */
  path: string;
  /** Its file name, carried in the open request. */
  name?: string;
}

export default function ExplorerNoteWidget({ path, name: given, ...props }: Props) {
  const { t } = useI18n();
  const name = given || (path.split(/[\\/]/).pop() ?? path);
  // The FILE says what it is, never the title: a report titled « Mnemosyne OS abo » is still a PDF
  // (doc 248, `ui.openPdf` passes the project's name as the title).
  const kind = docPanelKind(path.split(/[\\/]/).pop() ?? path) ?? docPanelKind(name) ?? 'note';
  const [notice, setNotice] = useState<string | null>(null);

  const openWith = useCallback(async () => {
    try {
      const res = await withIpcTimeout(window.mnemo.explorer.openFile({ path }), 'explorer.openFile');
      setNotice(res?.success ? null : sayError(t, res?.error));
    } catch (err) {
      console.error('[ExplorerNoteWidget] openFile failed:', err);
      setNotice(sayError(t, err instanceof Error ? err.message : String(err)));
    }
  }, [path, t]);

  const leaveGuard: PdfLeaveGuard = useRef(null);

  const onOpenNote = useCallback((p: string) => {
    requestFileNoteWindow(p, p.split(/[\\/]/).pop() ?? p);
  }, []);

  return (
    <WidgetShell
      {...props}
      icon="✎"
      title={name}
      initW={720}
      initH={620}
      minW={360}
      minH={260}
      canMaximize={true}
      canResize={true}
      // Opaque: a page of text, the canvas must not read through it.
      opaque
      // A PDF with annotations not saved asks before the window goes (doc 248 §3 rule 6).
      beforeClose={(proceed) => guardedLeave(leaveGuard, proceed)}
    >
      <div style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0, padding: 10, boxSizing: 'border-box', gap: 8 }}>
        {notice && <div role="status" style={{ fontSize: 12, color: 'var(--accent-warning-text)' }}>{notice}</div>}
        {/* « Mémoriser » for a file the OS handed over; renders nothing otherwise. */}
        <OpenWithKeep path={path} t={t} />

        <div style={{ flex: 1, minHeight: 0 }}>
          <Suspense fallback={<div style={{ padding: 16, color: 'var(--text-muted)' }}><Loader2 size={16} className="mnemo-spin" /></div>}>
            <ErrorBoundary fallbackLabel={name} surface="explorer:note-window">
              {kind === 'pdf' ? (
                <ExplorerPdf path={path} name={name} t={t} onClose={props.onClose} onOpenWith={() => { void openWith(); }} leaveGuard={leaveGuard} />
              ) : (
                <ExplorerNote
                  path={path}
                  name={name}
                  t={t}
                  onClose={props.onClose}
                  onOpenWith={() => { void openWith(); }}
                  onOpenNote={onOpenNote}
                  plain={kind === 'text'}
                />
              )}
            </ErrorBoundary>
          </Suspense>
        </div>
      </div>
    </WidgetShell>
  );
}
