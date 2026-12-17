// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AlertDragGhost — what follows the pointer while an alert is dragged towards
 * the Agenda: the thing's title, and where it would land if released now.
 *
 * `pointer-events: none`, or the ghost itself would be what lies under the
 * pointer and no day could ever be found beneath it (alertDrag.dropTargetAt).
 */
import { createPortal } from 'react-dom';
import { useI18n } from '../../../i18n/useI18n';
import { dropInstant, type AlertDropTarget } from './alertDrag';

/** Above both alert rails. */
const GHOST_Z = 9800;

export interface AlertDragGhostProps {
  x: number;
  y: number;
  title: string;
  target: AlertDropTarget | null;
  /** The instant the thing has now, whose hour a whole-day drop keeps. */
  currentAt: number | null;
}

export default function AlertDragGhost({ x, y, title, target, currentAt }: AlertDragGhostProps) {
  const { t, lang } = useI18n();
  const at = target ? dropInstant(target, currentAt) : null;
  const where = at !== null
    ? new Date(at).toLocaleString(lang, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : null;
  if (typeof document === 'undefined') return null;
  // Portalled: the To-do rail is centred with a transform, and a transformed
  // ancestor becomes the containing block of its `fixed` children (doc 96 §7).
  return createPortal(
    <div
      data-testid="alert-drag-ghost"
      data-over={where ? 'true' : 'false'}
      style={{
        position: 'fixed', left: x + 12, top: y + 12, zIndex: GHOST_Z, pointerEvents: 'none',
        maxWidth: 260, padding: '6px 10px', borderRadius: 8,
        background: 'var(--bg-panel)',
        border: `1px solid ${where ? 'var(--accent)' : 'var(--border-subtle)'}`,
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
        color: 'var(--text-primary)', fontSize: 11,
      }}
    >
      <div style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</div>
      <div style={{ marginTop: 2, fontSize: 10, fontFamily: 'var(--font-mono)', color: where ? 'var(--accent)' : 'var(--text-muted)' }}>
        {where ? t('agenda.drag.dropOn', { when: where }) : t('agenda.drag.hint')}
      </div>
    </div>,
    document.body,
  );
}
