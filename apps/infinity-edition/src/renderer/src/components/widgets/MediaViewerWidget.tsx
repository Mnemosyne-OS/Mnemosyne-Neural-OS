// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MediaViewerWidget — a picture or a video an agent asked the board to show
 * (board action showMedia, doc 149 §11; doc 167 §13 for a remote agent).
 *
 * Read-only, in its own window, like NoteReaderWidget for a note. The file is
 * streamed by `mnemo-media://`, which serves it because main granted that
 * exact file before the call reached the board (main/board/agentMedia.ts).
 * Three states: the key is being asked, the file cannot be shown, the file.
 *
 * @module widgets/MediaViewerWidget
 */
import { useState, type RefObject } from 'react';
import WidgetShell from './WidgetShell';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { useI18n } from '../../i18n/useI18n';
import { useMediaKey } from './explorer/useMediaKey';
import { mediaUrl } from './explorer/explorerView';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';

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
  /** The picture or the video this window shows. */
  path: string;
  initialTitle?: string;
}

const isVideoFile = (p: string): boolean => /\.(mp4|webm|mov)$/i.test(p);

function MediaBody({ path, title }: { path: string; title: string }) {
  const { t } = useI18n();
  const { key, error } = useMediaKey();
  const [failed, setFailed] = useState(false);
  const center = { display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', background: 'var(--bg-void)' } as const;

  if (error || failed) {
    return <div style={{ ...center, color: 'var(--text-muted)', fontSize: 12, padding: 16, textAlign: 'center' }}>{t('mediaViewer.unavailable')}</div>;
  }
  if (!key) return <div style={{ ...center, color: 'var(--text-muted)', fontSize: 12 }}>{t('mediaViewer.loading')}</div>;
  const src = mediaUrl(path, key);
  return (
    <div style={center}>
      {isVideoFile(path) ? (
        <video src={src} controls style={{ maxWidth: '100%', maxHeight: '100%' }} onError={() => setFailed(true)} />
      ) : (
        <img src={src} alt={title} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} onError={() => setFailed(true)} />
      )}
    </div>
  );
}

export default function MediaViewerWidget({ path, initialTitle, ...props }: Props) {
  const title = initialTitle || path.split(/[\\/]/).pop() || path;
  return (
    <WidgetShell
      {...props}
      icon={isVideoFile(path) ? '🎬' : '🖼️'}
      title={title}
      initW={640}
      initH={460}
      minW={260}
      minH={180}
      canMaximize={true}
      canResize={true}
      opaque
    >
      <ErrorBoundary fallbackLabel={title}>
        <MediaBody path={path} title={title} />
      </ErrorBoundary>
    </WidgetShell>
  );
}
