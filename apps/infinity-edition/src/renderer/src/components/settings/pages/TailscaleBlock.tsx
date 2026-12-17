// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TailscaleBlock — "not on the same network?" in the P2P screen.
 *
 * Two installs on two different networks cannot dial each other: the node
 * listens behind each box and there is no relay of ours (doc 107). Tailscale
 * on both machines gives each a 100.x address the other can reach, and that
 * address goes on the invite card by itself (main puts it first). So this
 * block only has to get Tailscale installed and signed in, and say where that
 * stands — one sentence per state, because each has a different next step.
 *
 * It re-reads the state every few seconds while Tailscale is not running: the
 * installer and the sign-in happen in OTHER windows, and a block that only
 * updated on a click here would look stuck after the human did the work.
 *
 * @module settings/pages/TailscaleBlock
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader, Download, LogIn, RefreshCw, ExternalLink } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { panelBtn } from '../panelStyles';
import { tailscaleOnCard, tailscaleErrorKey } from './synapticP2PModel';

const POLL_WAITING_MS = 4_000;
const POLL_RUNNING_MS = 30_000;
/** Where a machine is shared from — Tailscale's own admin page, never a URL from a payload. */
const TAILSCALE_MACHINES_URL = 'https://login.tailscale.com/admin/machines';
const fine: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)' };
const line: React.CSSProperties = { fontSize: 12, lineHeight: 1.5, color: 'var(--text-secondary)' };
const good: React.CSSProperties = { ...line, color: 'var(--accent-success-text, #22c55e)' };
const warn: React.CSSProperties = { ...fine, color: 'var(--accent-orange, #f59e0b)' };
const danger: React.CSSProperties = { ...fine, color: 'var(--accent-danger-text, #ff5555)' };
const mono: React.CSSProperties = { fontFamily: 'var(--font-mono, monospace)', fontSize: 11 };
const btn: React.CSSProperties = { ...panelBtn, display: 'inline-flex', alignItems: 'center', gap: 4, alignSelf: 'flex-start' };
const linkBtn: React.CSSProperties = { background: 'none', border: 'none', padding: 0, fontSize: 11, color: 'var(--text-muted)', textDecoration: 'underline', cursor: 'pointer', alignSelf: 'flex-start' };

/** What the parts of the block read. */
interface TailscaleView {
  t: ReturnType<typeof useI18n>['t'];
  ts: P2PTailscaleStatus;
  pro: boolean;
  busy: 'install' | 'connect' | null;
  install: () => Promise<void>;
  connect: () => Promise<void>;
  read: () => Promise<void>;
  running: boolean;
  needsConnect: boolean;
  online: boolean;
  missingFromCard: boolean;
  shareOpen: boolean;
  setShareOpen: React.Dispatch<React.SetStateAction<boolean>>;
  openConsole: () => Promise<void>;
  consoleFailed: boolean;
}

/** Reads the state once; an answer after unmount changes nothing. */
async function readStatus(
  alive: { current: boolean },
  setTs: (v: P2PTailscaleStatus) => void,
  setReadError: (v: string | null) => void,
): Promise<void> {
  try {
    const res = await window.mnemo.p2p.tailscaleStatus();
    if (!alive.current) return;
    if (res.success) { setTs(res.data); setReadError(null); } else setReadError(res.error);
  } catch (err) {
    if (alive.current) setReadError(err instanceof Error ? err.message : String(err));
  }
}

/** Before the first answer: reading, or why it could not be read. */
function loadingView(t: ReturnType<typeof useI18n>['t'], readError: string | null, pro: boolean): JSX.Element {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <p style={fine}>{t('p2p.tailscale.hint')}</p>
      {readError
        ? <span style={danger}>{t('p2p.tailscale.state.unreadable')}{pro && <span style={mono}> · {readError}</span>}</span>
        : <span style={fine}><Loader size={11} className="animate-spin" /> {t('p2p.tailscale.reading')}</span>}
    </div>
  );
}

/** One sentence for the state, with its detail in pro. */
function stateLine(view: TailscaleView): JSX.Element {
  const { t, ts, pro, running } = view;
  // No fragment: the span takes the place of the loading line, as it did inline.
  return running
    ? <span style={good}>{t('p2p.tailscale.running', { ip: ts.ipv4 ?? '—' })}{pro && ts.hostName && <span style={mono}> · {ts.hostName}</span>}</span>
    : <span style={ts.state === 'unreadable' ? danger : line}>{t(`p2p.tailscale.state.${ts.state}`)}{pro && ts.error && <span style={mono}> · {ts.error}</span>}</span>;
}

/** The one step this state needs: install, sign in, or read again. */
function actionButtons(view: TailscaleView): JSX.Element {
  const { t, ts, busy, install, connect, read, needsConnect } = view;
  return (
    <>
      {ts.state === 'not-installed' && (
        <button type="button" style={btn} disabled={busy !== null} onClick={() => { void install(); }}>
          {busy === 'install' ? <Loader size={12} className="animate-spin" /> : <Download size={12} />}
          {busy === 'install' ? t('p2p.tailscale.installing') : ts.oneClickInstall ? t('p2p.tailscale.install') : t('p2p.tailscale.download')}
        </button>
      )}
      {needsConnect && (
        <button type="button" style={btn} disabled={busy !== null} onClick={() => { void connect(); }}>
          {busy === 'connect' ? <Loader size={12} className="animate-spin" /> : <LogIn size={12} />}
          {t('p2p.tailscale.connect')}
        </button>
      )}
      {ts.state === 'unreadable' && (
        <button type="button" style={btn} disabled={busy !== null} onClick={() => { void read(); }}>
          <RefreshCw size={12} /> {t('p2p.tailscale.retry')}
        </button>
      )}
    </>
  );
}

/** Running: the same account, the share steps, and what the card says. */
function runningBlock(view: TailscaleView): JSX.Element {
  const { t, ts, running, online, missingFromCard, shareOpen, setShareOpen, openConsole, consoleFailed } = view;
  return (
    <>
      {running && <p style={fine}>{t('p2p.tailscale.sameAccount')}</p>}
      {running && (
        <button type="button" style={linkBtn} aria-expanded={shareOpen} onClick={() => setShareOpen((o) => !o)}>
          {shareOpen ? t('p2p.tailscale.shareToggleClose') : t('p2p.tailscale.shareToggleOpen')}
        </button>
      )}
      {running && shareOpen && (
        <div data-testid="tailscale-share-steps" style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '6px 8px', border: '1px solid var(--border-subtle)', borderRadius: 8 }}>
          <p style={line}>{t('p2p.tailscale.shareIntro')}</p>
          <ol style={{ ...line, margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <li>
              {t('p2p.tailscale.shareStep1')}{' '}
              <button type="button" style={{ ...btn, marginTop: 4 }} onClick={() => { void openConsole(); }}>
                <ExternalLink size={12} /> {t('p2p.tailscale.shareOpenConsole')}
              </button>
              {consoleFailed && <span style={{ ...danger, display: 'block' }}>{t('p2p.tailscale.consoleFailed')}</span>}
            </li>
            <li>{t('p2p.tailscale.shareStep2', { name: ts.hostName ?? t('p2p.tailscale.thisComputer') })}</li>
            <li>{t('p2p.tailscale.shareStep3')}</li>
            <li>{t('p2p.tailscale.shareStep4')}</li>
          </ol>
          <p style={fine}>{t('p2p.tailscale.shareScope')}</p>
        </div>
      )}
      {running && !online && <p style={warn}>{t('p2p.tailscale.goOnline')}</p>}
      {missingFromCard && <p style={warn}>{t('p2p.tailscale.notOnCard')}</p>}
      {running && online && !missingFromCard && <p style={fine}>{t('p2p.tailscale.resendInvite')}</p>}
    </>
  );
}

export function TailscaleBlock({ card, online, pro }: { card: P2PCard | null; online: boolean; pro: boolean }): JSX.Element {
  const { t } = useI18n();
  const [ts, setTs] = useState<P2PTailscaleStatus | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'install' | 'connect' | null>(null);
  const [note, setNote] = useState<{ key: string; raw: string | null; bad: boolean } | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [consoleFailed, setConsoleFailed] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const read = useCallback(() => readStatus(alive, setTs, setReadError), []);

  useEffect(() => { void read(); }, [read]);

  // Rule 10/13: one timer, cleared on every state change and on unmount.
  const state = ts?.state ?? null;
  useEffect(() => {
    if (state === null) return;
    const timer = setInterval(() => { void read(); }, state === 'running' ? POLL_RUNNING_MS : POLL_WAITING_MS);
    return () => clearInterval(timer);
  }, [state, read]);

  const install = async () => {
    setBusy('install');
    setNote(null);
    try {
      const res = await window.mnemo.p2p.tailscaleInstall();
      if (!alive.current) return;
      if (res.success) setNote({ key: res.data.mode === 'installer-launched' ? 'p2p.tailscale.installerLaunched' : 'p2p.tailscale.downloadPage', raw: null, bad: false });
      else setNote({ key: tailscaleErrorKey(res.error), raw: res.error, bad: true });
    } catch (err) {
      if (alive.current) setNote({ key: 'p2p.tailscale.failed', raw: err instanceof Error ? err.message : String(err), bad: true });
    } finally {
      if (alive.current) setBusy(null);
      void read();
    }
  };

  const connect = async () => {
    setBusy('connect');
    setNote(null);
    try {
      const res = await window.mnemo.p2p.tailscaleConnect();
      if (!alive.current) return;
      if (res.success) setNote(res.data.mode === 'login-page' ? { key: 'p2p.tailscale.loginPage', raw: null, bad: false } : null);
      else setNote({ key: tailscaleErrorKey(res.error), raw: res.error, bad: true });
    } catch (err) {
      if (alive.current) setNote({ key: 'p2p.tailscale.failed', raw: err instanceof Error ? err.message : String(err), bad: true });
    } finally {
      if (alive.current) setBusy(null);
      void read();
    }
  };

  const openConsole = async () => {
    setConsoleFailed(false);
    try {
      const res = await window.mnemo.openExternal(TAILSCALE_MACHINES_URL);
      // An old preload answers `undefined`: an unknown, never a failure.
      if (alive.current && res && res.success === false) setConsoleFailed(true);
    } catch (err) {
      console.warn('[TailscaleBlock] opening the Tailscale console failed:', err);
      if (alive.current) setConsoleFailed(true);
    }
  };

  // Rule 11: loading, error, data.
  if (!ts) return loadingView(t, readError, pro);

  const running = ts.state === 'running';
  // Not 'daemon-down': `tailscale up` talks TO the service and cannot start it —
  // a button there would only produce a second error under the first sentence.
  const needsConnect = ts.state === 'needs-login' || ts.state === 'stopped';
  // Online and running, yet the card has no 100.x address. libp2p re-reads the
  // interfaces on every card read, so this is normally the ≤ 5 s before the next
  // card poll — kept as a safety net, because an invite sent WITHOUT the address
  // is the one failure the other person cannot diagnose from their side.
  const missingFromCard = running && online && card !== null && !tailscaleOnCard(card.addresses);
  const view: TailscaleView = {
    t, ts, pro, busy, install, connect, read, running, needsConnect, online, missingFromCard, shareOpen, setShareOpen, openConsole, consoleFailed,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <p style={fine}>{t('p2p.tailscale.hint')}</p>

      {stateLine(view)}

      {actionButtons(view)}

      {note && <span style={note.bad ? danger : fine}>{t(note.key)}{pro && note.raw && <span style={mono}> · {note.raw}</span>}</span>}

      {runningBlock(view)}
    </div>
  );
}
