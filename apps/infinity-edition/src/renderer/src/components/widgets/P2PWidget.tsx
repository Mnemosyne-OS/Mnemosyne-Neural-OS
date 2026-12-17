// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * P2PWidget — the Synaptic P2P bridge as a WINDOW on the canvas (doc 107).
 *
 * Réglages › P2P (2026-09-15) was built because "ya pas le menu": a door one
 * can name over the phone. But status, connections and giving someone a vault
 * are daily gestures, not settings — and a settings page is a room you leave.
 * This window is where a person LOOKS; Réglages keeps the same card for the
 * one-time setup (identity, first invite).
 *
 * ── Two tabs, one truth each ───────────────────────────────────────────────
 *
 *   Connection  `SynapticP2PSection`, the single truth for the bridge on
 *               screen (both surfaces call the same channels and paint the
 *               same state); a copy here would be two screens that disagree
 *               about who is connected. Mounted `inPage`: the shell paints
 *               the title, the card does not paint it again.
 *   Messages    `P2PMessages` (lots 3 and 8), the chat between two installs,
 *               live from main's push. Only in the WINDOW: Réglages is for
 *               setting up, not for reading what a contact wrote.
 *   Shared      `P2PShared` (lot 7), a vault written by several people —
 *               replicas, members, the sync line, invites.
 *
 * Only one tab is mounted at a time, so nothing a tab reads runs twice.
 * The unread count on the Messages tab comes from main's push
 * (`onInboxChanged`) plus one status read at mount — the tab is what tells a
 * person something arrived while they were on the other one.
 *
 * The card mounts OFFLINE and opens no socket on its own — opening this window
 * is a look, never a connection. The human gesture stays the toggle.
 *
 * ── The far view (2026-09-15, « tu me prévois une far view ») ─────────────
 *
 * The first version refused one: the bridge had no single measured line worth
 * painting at 40 %. It has several now, and `P2PFar` paints exactly those —
 * contacts PROVEN right now over contacts trusted (or the word « hors ligne »,
 * never « 0 / 5 »), what waits (unread, invitations, letters not left), and
 * whether the shared copies are in step — plus two doors that bring the
 * camera (doc 59 §6.7). While far and ONLINE the status is re-read every
 * LIVE_POLL_MS, because a proof or a lost tunnel has no push of its own.
 *
 * @module widgets/P2PWidget
 */
import { useEffect, useRef, useState, type RefObject, type CSSProperties } from 'react';
import WidgetShell from './WidgetShell';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';
import { useI18n } from '../../i18n/useI18n';
import SynapticP2PSection from '../settings/pages/SynapticP2PSection';
import P2PMessages from './p2p/P2PMessages';
import P2PShared from './p2p/P2PShared';
import P2PFar from './p2p/P2PFar';
import { BetaBadge, ExperimentalBadge } from './p2p/P2PBadges';
import { p2pFarFigures } from './p2p/p2pFarModel';
import { useFarView } from '../../hooks/useFarView';
import { requestWidgetFocus } from '../canvas/canvasPan';

/** Same cadence as the connection card's poll. */
const LIVE_POLL_MS = 5_000;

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
}

/** Default window: the card is a tall stack (status, four steps, vaults, peers). */
export const P2P_WIDGET_INIT_W = 440;
export const P2P_WIDGET_INIT_H = 640;

export type P2PTab = 'link' | 'mail' | 'shared';
const TAB_KEY = 'mnemo:p2p_tab';

/** A per-viewer convenience, never a fact: which tab was open last. */
function readTab(): P2PTab {
  try {
    const v = localStorage.getItem(TAB_KEY);
    return v === 'mail' || v === 'shared' ? v : 'link';
  } catch {
    return 'link';
  }
}

const tabBtn = (active: boolean): CSSProperties => ({
  all: 'unset',
  cursor: 'pointer',
  padding: '4px 10px',
  fontSize: 12,
  borderRadius: 6,
  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
  background: active ? 'var(--bg-surface)' : 'transparent',
  border: `1px solid ${active ? 'var(--border-subtle)' : 'transparent'}`,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
});

const badge: CSSProperties = {
  fontSize: 10,
  fontWeight: 700,
  minWidth: 16,
  height: 16,
  padding: '0 5px',
  borderRadius: 8,
  background: 'var(--accent, #a78bfa)',
  color: 'var(--bg-void)',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
};

export default function P2PWidget({
  id, initialX, initialY, zIndex, canvasRef, others,
  onFocus, onClose, onDragEnd, onResizeEnd, onGuide,
}: Props): JSX.Element {
  const { t } = useI18n();
  const [tab, setTab] = useState<P2PTab>(() => readTab());
  /** null = not read yet (absent, never zero). */
  const [unread, setUnread] = useState<number | null>(null);
  /** Invites to a replicated vault waiting for the human (lot 7). null = not read yet. */
  const [invites, setInvites] = useState<number | null>(null);
  /** The whole status and the replicas, for the far view. null = not read yet (absent, never zero). */
  const [farStatus, setFarStatus] = useState<P2PStatus | null>(null);
  const [farVaults, setFarVaults] = useState<P2PSharedVault[] | null>(null);
  const far = useFarView(id);
  const mounted = useRef(true);

  const pickTab = (next: P2PTab) => {
    setTab(next);
    try { localStorage.setItem(TAB_KEY, next); } catch (err) { console.warn('[P2PWidget] tab not remembered:', err); }
  };

  // One read at mount for the count, then main's push keeps it current.
  // Rule 10: the subscription is released on unmount.
  useEffect(() => {
    mounted.current = true;
    const readStatus = async () => {
      try {
        const s = await window.mnemo.p2p.status();
        if (mounted.current && s.success) {
          setUnread(s.data.unreadInbox);
          setInvites(s.data.sharedInvites ?? 0);
          setFarStatus(s.data);
        }
      } catch (err) {
        console.warn('[P2PWidget] status not read:', err);
      }
    };
    void readStatus();
    const off = window.mnemo.p2p.onInboxChanged(({ unread: n }) => { if (mounted.current) setUnread(n); });
    // A shared-vault change has no count in its push: the status is re-read for the invites badge.
    const offShared = window.mnemo.p2p.onSharedChanged(() => { void readStatus(); });
    return () => { mounted.current = false; off(); offShared(); };
  }, []);

  // Far view: the link changes without a push (a tunnel proves, a tunnel dies),
  // so while far the status and the replicas are re-read on the card's cadence.
  // Only while far: the near tabs run their own polls, never two at once.
  useEffect(() => {
    if (!far) return;
    let alive = true;
    const read = async () => {
      try {
        const [s, v] = await Promise.all([window.mnemo.p2p.status(), window.mnemo.p2p.sharedVaults()]);
        if (!alive) return;
        if (s.success) { setFarStatus(s.data); setUnread(s.data.unreadInbox); setInvites(s.data.sharedInvites ?? 0); }
        if (v.success) setFarVaults(v.data);
      } catch (err) {
        console.warn('[P2PWidget] far view not read:', err);
      }
    };
    void read();
    const timer = setInterval(() => { void read(); }, LIVE_POLL_MS);
    return () => { alive = false; clearInterval(timer); };
  }, [far]);

  /** A press from afar lands on the tab AND brings the camera (§6.7). */
  const openFromFar = (next: P2PTab) => {
    pickTab(next);
    requestWidgetFocus(id);
  };

  return (
    <WidgetShell
      id={id}
      title={t('p2p.title')}
      // The whole window is BETA: it works, it is watched, its shape may still move.
      headerActions={<BetaBadge />}
      icon="⇄"
      initialX={initialX}
      initialY={initialY}
      initW={P2P_WIDGET_INIT_W}
      initH={P2P_WIDGET_INIT_H}
      minW={360}
      minH={360}
      hasFarView
      bareFarView
      zIndex={zIndex}
      canvasRef={canvasRef}
      others={others}
      onFocus={onFocus}
      onClose={onClose}
      onDragEnd={onDragEnd}
      onResizeEnd={onResizeEnd}
      onGuide={onGuide}
    >
      {far ? (
        <P2PFar figures={p2pFarFigures(farStatus, farVaults)} onOpen={openFromFar} t={t} />
      ) : (
      <div
        data-testid="p2p-widget-body"
        style={{
          height: '100%',
          boxSizing: 'border-box',
          overflowY: 'auto',
          padding: 12,
          background: 'var(--bg-panel)',
          color: 'var(--text-primary)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div role="tablist" style={{ display: 'flex', gap: 4 }}>
          <button type="button" role="tab" aria-selected={tab === 'link'} style={tabBtn(tab === 'link')} onClick={() => pickTab('link')}>
            {t('p2p.mail.tabLink')}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'mail'} style={tabBtn(tab === 'mail')} onClick={() => pickTab('mail')}>
            {t('p2p.mail.tabMail')}
            {unread !== null && unread > 0 && (
              <span data-testid="p2p-unread-badge" style={badge} title={t('p2p.mail.unreadBadge', { n: unread })}>{unread}</span>
            )}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'shared'} style={tabBtn(tab === 'shared')} onClick={() => pickTab('shared')}>
            {t('p2p.shared.tab')}
            <ExperimentalBadge />
            {invites !== null && invites > 0 && (
              <span data-testid="p2p-invites-badge" style={badge} title={t('p2p.shared.invitesBadge', { n: invites })}>{invites}</span>
            )}
          </button>
        </div>
        {tab === 'link' && <SynapticP2PSection inPage />}
        {tab === 'mail' && <P2PMessages />}
        {tab === 'shared' && <P2PShared />}
      </div>
      )}
    </WidgetShell>
  );
}
