// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RemoteAgentsBadge — the remote agents door, always in sight (doc 167 §15).
 *
 * In the title bar, beside the Guard. Closed: a grey pill once the door has
 * served on this machine (its write vault exists), whose panel reopens it in
 * one click; nothing for a door never set up. Open: a lit pill with the connected agents (their name when there is
 * one, their count otherwise), which flashes once at each call. A click
 * unfolds the list: each agent with its level and its last call, a button to
 * cut that agent alone, one to close the whole door, a link to its Settings.
 *
 * It reads the same status the Settings page reads (`remoteAgents:changed`,
 * pushed by main): nothing new is computed or stored here.
 *
 * @module components/shell/RemoteAgentsBadge
 */
import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { Bot } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { openSettingsAt } from '../../lib/settingsDeepLink';
import { driveLevelOf } from '../settings/pages/agents/remoteDriveLevel';

type Status = NonNullable<Awaited<ReturnType<Window['mnemo']['remoteAgents']['status']>>['data']>;

/** How long the pill stays bright after a call. */
const FLASH_MS = 1_500;

/** Opening reads Tailscale and waits for the door to be ready: the Settings page allows the same. */
const ENABLE_TIMEOUT_MS = 60_000;

/** The gap kept between the panel and the window edges, in px. */
const PANEL_MARGIN = 8;

const LEVEL_KEYS = {
  none: 'remoteAgents.badge.levelMemory',
  see: 'remoteAgents.badge.levelSee',
  propose: 'remoteAgents.badge.levelPropose',
  drive: 'remoteAgents.badge.levelDrive',
} as const;

function ago(at: string, now: number, t: (k: string, v?: Record<string, string>) => string): string {
  const ms = now - Date.parse(at);
  if (!Number.isFinite(ms)) return '';
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return t('remoteAgents.badge.agoSeconds', { n: String(s) });
  const m = Math.round(s / 60);
  if (m < 60) return t('remoteAgents.badge.agoMinutes', { n: String(m) });
  return t('remoteAgents.badge.agoHours', { n: String(Math.round(m / 60)) });
}

/** @param compact Icons mode (titleBarMode): a robot and the count, the sentence in the tooltip. */
export default function RemoteAgentsBadge({ compact = false }: { compact?: boolean } = {}) {
  const { t } = useI18n();
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(false);
  const [flash, setFlash] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const lastSeen = useRef<string | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  /** Where the panel opens: under the pill, in window coordinates, kept inside the window. */
  const [anchor, setAnchor] = useState<{ top: number; left: number } | null>(null);
  const clientCount = status?.clients.length ?? 0;

  // Placed once the panel is drawn, from its real width: right-aligned on the pill
  // when that fits, slid back inside the window when the pill sits near an edge.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const pill = boxRef.current?.getBoundingClientRect();
      if (!pill) return;
      const width = panelRef.current?.offsetWidth ?? 280;
      const maxLeft = window.innerWidth - width - PANEL_MARGIN;
      const left = Math.max(PANEL_MARGIN, Math.min(pill.right - width, maxLeft));
      setAnchor({ top: pill.bottom + 6, left });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, clientCount, error]);

  // The status: read once, then follow what main pushes (rule 10: unsubscribed on unmount).
  useEffect(() => {
    let alive = true;
    withIpcTimeout(window.mnemo.remoteAgents.status(), 'remoteAgents.status')
      .then((r) => { if (alive && r?.success && r.data) setStatus(r.data); })
      .catch((err: unknown) => console.warn('[remote-agents badge] status unread:', err));
    const off = window.mnemo.remoteAgents.onChanged((s) => setStatus(s));
    return () => { alive = false; off(); };
  }, []);

  // One flash per new call (rule 13: the timer is cleared).
  useEffect(() => flashOnCall(status?.lastCall?.at ?? null, lastSeen, setFlash), [status?.lastCall?.at]);

  // The ages in the open list tick; nothing ticks while it is folded.
  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(id);
  }, [open]);

  // A click outside folds the list.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (boxRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!status) return null;
  const lit = status.door === 'on';
  const starting = status.door === 'starting';
  // A closed door stays in sight, greyed, once it has served on this machine
  // (its write vault exists), so it reopens in one click after a restart.
  // A door never set up shows nothing: it is opened from Settings.
  if (!lit && !starting && status.writeVaultExists !== true) return null;

  const { clients, label, hint, tone, shownError } = pillWords(t, status, error, lit, starting);

  const run = async (what: () => Promise<{ success: boolean; error?: string }>, name: string, timeoutMs?: number): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const r = await withIpcTimeout(what(), name, timeoutMs);
      if (!r?.success) setError(r?.error ?? 'FAILED');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const lastCallOf = (clientId: string) => status.journal.find((c) => c.clientId === clientId) ?? null;
  const groupsOf = (clientId: string) => status.agents?.[clientId]?.groups ?? status.groups;

  const view: BadgeView = {
    t, status, compact, open, setOpen, flash, busy, now, anchor, panelRef, lit, starting, clients, label, hint, tone, shownError, run,
    lastCallOf, groupsOf,
  };

  return (
    <div ref={boxRef} style={{ display: 'flex', alignItems: 'center', flexShrink: 0, marginLeft: 10, WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
      {pillButton(view)}

      {open && createPortal(panel(view), document.body)}
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];
type Client = Status['clients'][number];

/** Everything the pill and the panel read. */
interface BadgeView {
  t: Translate;
  status: Status;
  compact: boolean;
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  flash: boolean;
  busy: boolean;
  now: number;
  anchor: { top: number; left: number } | null;
  panelRef: MutableRefObject<HTMLDivElement | null>;
  lit: boolean;
  starting: boolean;
  clients: Client[];
  label: string;
  hint: string;
  tone: string;
  shownError: string | null;
  run: (what: () => Promise<{ success: boolean; error?: string }>, name: string, timeoutMs?: number) => Promise<void>;
  lastCallOf: (clientId: string) => Status['journal'][number] | null;
  groupsOf: (clientId: string) => string[];
}

/** One flash per new call, never for the first one seen; the timer is cleared. */
function flashOnCall(at: string | null, lastSeen: MutableRefObject<string | null>, setFlash: (v: boolean) => void): (() => void) | undefined {
  if (!at || at === lastSeen.current) return;
  const first = lastSeen.current === null;
  lastSeen.current = at;
  if (first) return;
  setFlash(true);
  const id = setTimeout(() => setFlash(false), FLASH_MS);
  return () => clearTimeout(id);
}

/** What the pill says: the agents of a lit door, its label, its hint, its tone, the error shown. */
function pillWords(t: Translate, status: Status, error: string | null, lit: boolean, starting: boolean) {
  const clients = lit ? status.clients : [];
  const label = starting
    ? t('remoteAgents.opening')
    : !lit
      ? t('remoteAgents.badge.closed')
      : clients.length === 0
        ? t('remoteAgents.badge.none')
        : clients.length === 1
          ? (clients[0]?.clientName ?? t('remoteAgents.badge.one'))
          : t('remoteAgents.badge.many', { n: String(clients.length) });
  const hint = lit ? t('remoteAgents.badge.title') : t('remoteAgents.badge.closedHint');
  const tone = lit ? 'var(--success)' : 'var(--text-muted)';
  const shownError = error ?? (status.door === 'failed' ? status.error : null);
  return { clients, label, hint, tone, shownError };
}

/** The pill: a robot and the count in icons mode, the dot and the label otherwise. */
function pillButton(view: BadgeView): JSX.Element {
  const { status, compact, open, setOpen, flash, lit, clients, label, hint, tone } = view;
  return (
    <button
      type="button"
      data-testid="remote-agents-badge"
      aria-expanded={open}
      data-door={status.door}
      title={compact ? `${label}\n${hint}` : hint}
      aria-label={compact ? label : undefined}
      onClick={() => {
        // The title bar clips what overflows it: the panel is drawn on the page, under the pill.
        setOpen((o) => !o);
      }}
      style={{
        display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', borderRadius: 6, whiteSpace: 'nowrap',
        padding: compact ? '2px 6px' : '2px 8px', fontSize: 11, lineHeight: 'normal', fontVariantNumeric: 'tabular-nums', border: `1px solid ${lit ? tone : 'var(--border-subtle)'}`,
        background: flash && lit ? tone : 'none',
        color: flash && lit ? 'var(--bg-void)' : tone,
        transition: 'background 0.3s, color 0.3s',
      }}
    >
      {compact ? (
        <>
          <Bot size={13} aria-hidden data-testid="remote-agents-badge-icon" />
          {clients.length > 0 && <span>{clients.length}</span>}
        </>
      ) : (
        <>
          <span style={{ width: 6, height: 6, borderRadius: 3, background: flash && lit ? 'var(--bg-void)' : tone }} />
          {lit ? '🌐 ' : ''}{label}
        </>
      )}
    </button>
  );
}

/** The unfolded list: each agent, the Settings link, the door closed or opened, the error. */
function panel(view: BadgeView): JSX.Element {
  const { t, setOpen, busy, anchor, panelRef, lit, starting, clients, shownError, run } = view;
  return (
    <div
      ref={panelRef}
      data-testid="remote-agents-badge-panel"
      role="dialog"
      style={{
        position: 'fixed', top: anchor?.top ?? 40, left: anchor?.left ?? PANEL_MARGIN, zIndex: 100000,
        minWidth: 280, maxWidth: `min(360px, calc(100vw - ${PANEL_MARGIN * 2}px))`, boxSizing: 'border-box',
        visibility: anchor ? 'visible' : 'hidden',
        padding: 10, borderRadius: 8, background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
        boxShadow: 'var(--shadow-panel)', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 11.5,
        color: 'var(--text-secondary)',
      }}
    >
      <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{t(lit ? 'remoteAgents.badge.panelTitle' : 'remoteAgents.badge.closedTitle')}</span>
      {lit && clients.length === 0 && <span>{t('remoteAgents.badge.noAgents')}</span>}
      {clients.map((c) => agentRow(view, c))}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }}>
        <button
          type="button"
          data-testid="remote-agents-badge-settings"
          onClick={() => { setOpen(false); openSettingsAt({ page: 'agents' }); }}
          style={{ fontSize: 10.5, padding: 0, border: 'none', background: 'none', color: 'var(--accent)', cursor: 'pointer' }}
        >
          {t('remoteAgents.badge.settings')}
        </button>
        {lit ? (
          <button
            type="button"
            data-testid="remote-agents-badge-close"
            disabled={busy}
            onClick={() => { void run(() => window.mnemo.remoteAgents.disable(), 'remoteAgents.disable'); }}
            style={{ fontSize: 10.5, padding: '2px 8px', borderRadius: 6, border: '1px solid var(--accent-warning)', background: 'none', color: 'var(--accent-warning-text)', cursor: 'pointer' }}
          >
            {t('remoteAgents.badge.closeDoor')}
          </button>
        ) : (
          <button
            type="button"
            data-testid="remote-agents-badge-open"
            disabled={busy || starting}
            onClick={() => { void run(() => window.mnemo.remoteAgents.enable(), 'remoteAgents.enable', ENABLE_TIMEOUT_MS); }}
            style={{ fontSize: 10.5, padding: '2px 8px', borderRadius: 6, border: '1px solid var(--success)', background: 'none', color: 'var(--success)', cursor: 'pointer' }}
          >
            {starting || busy ? t('remoteAgents.opening') : t('remoteAgents.open')}
          </button>
        )}
      </div>
      {shownError && <span style={{ color: 'var(--accent-warning-text)' }} data-testid="remote-agents-badge-error">{t('remoteAgents.badge.failed')} <code>{shownError}</code></span>}
    </div>
  );
}

/** One connected agent: its name, its level and last call, and the button that cuts it. */
function agentRow(view: BadgeView, c: Client): JSX.Element {
  const { t, busy, now, run, lastCallOf, groupsOf } = view;
  const last = lastCallOf(c.clientId);
  return (
    <div key={c.clientId} data-testid={`remote-agents-badge-row-${c.clientId}`} style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{c.clientName ?? c.clientId.slice(0, 8)}</span>
        <span style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>
          {t(LEVEL_KEYS[driveLevelOf(groupsOf(c.clientId))])}
          {last ? ` · ${last.tool} ${ago(last.at, now, t)}` : ''}
        </span>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => { void run(() => window.mnemo.remoteAgents.revokeClient(c.clientId), 'remoteAgents.revokeClient'); }}
        style={{ fontSize: 10.5, padding: '2px 8px', borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'none', color: 'var(--text-primary)', cursor: 'pointer' }}
      >
        {t('remoteAgents.badge.cut')}
      </button>
    </div>
  );
}
