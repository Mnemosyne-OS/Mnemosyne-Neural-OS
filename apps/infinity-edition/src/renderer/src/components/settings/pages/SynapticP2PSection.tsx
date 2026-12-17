// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SynapticP2PSection — the human side of the Synaptic P2P bridge (doc 107 lot 0).
 *
 * ── Two screens over one truth ─────────────────────────────────────────────
 *
 * SIMPLE (default) is three numbered steps a person can follow without knowing
 * what a peer id is: send your invite, add the person, connect. It never says
 * "wallet", "PeerId" or "multiaddr"; it says "invite", "contact", "reachable".
 * PRO is the same facts with their names: ids, keys, addresses, categories,
 * raw codes. The mode is a per-viewer convenience in localStorage, never a
 * fact — both modes call the same eleven channels and show the same state.
 *
 * ── What this card refuses to do ───────────────────────────────────────────
 *
 * It does not render ONE state. Main answers with separate facts — the node's
 * state, whether this install can PROVE itself, who is trusted, who is
 * connected, who is VERIFIED — and each gets its own line, because each has a
 * different next step.
 *
 * It never opens a socket by itself. The toggle is the human gesture; the card
 * mounts OFFLINE and stays there until someone flips it.
 *
 * Every outcome of a connection attempt is a SENTENCE, with the raw code
 * beside it in pro mode (doc 92 §14). A pasted non-invite is refused with the
 * name of what is wrong before main is touched. A list that could not be read
 * is said, never left stale as if it were the list.
 *
 * @module settings/pages/SynapticP2PSection
 */
import { Suspense, useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type ReactNode, type SetStateAction } from 'react';
import { Radio, Copy, Check, Loader, AlertCircle, Trash2, PhoneCall, Send, Search, Database, Plus, ChevronRight, ChevronDown, FolderOpen } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { BetaBadge } from '../BetaBadge';
import { HairlineToggle } from '../../ui/HairlineToggle';
import { panelCard, panelBtn, panelField } from '../panelStyles';
import { copyToClipboard } from '../../../utils/clipboard';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import {
  parsePeerCard, encodeInvite, shortId, dialVerdictKey, stateKey, categoryKey,
  readScreenMode, writeScreenMode, PUBLIC_CATEGORIES,
  vaultBlockReasonKey, vaultBlockReasonShortKey, blockedSummary, BLOCKED_FOLD_THRESHOLD, peersWithAccess, entryKey,
  groupVaults, vaultGroupKey, filterVaults, vaultLabel, VAULT_FILTER_THRESHOLD,
  type PublicCategory, type P2PScreenMode,
} from './synapticP2PModel';
import { openVaultAt } from '../../../lib/vaultDeepLink';
import { ExperimentalBadge } from '../../widgets/p2p/P2PBadges';
import { TailscaleBlock } from './TailscaleBlock';
import { SettingsCard } from '../SettingsCard';
import { settingsCardGrid } from '../settingsLayout';

// The dialog carries the scan, the findings list and the blocklist editor, and
// it is only ever opened by a gesture: it has no business in the page's chunk.
// 🪤 `lazyWithRetry`, never a bare React.lazy — a chunk that failed to fetch
// once is cached as failed and never retried (`lazyImportDrift.test.ts`).
const VaultShareDialog = lazyWithRetry(() => import('./VaultShareDialog'), { name: 'VaultShareDialog' });

const api = () => window.mnemo.p2p;

/** How often the live facts (connected, verified, addresses) are re-read while ONLINE. */
const LIVE_POLL_MS = 5_000;

type Verdict = { key: string; raw: string | null };

/**
 * `inPage`: rendered under a SettingsPageHeader that already paints the title,
 * the beta badge and the one-line promise (Réglages › P2P). The card then
 * keeps only what the header cannot carry: the mode switch, and in simple
 * mode its plain-words hint. Default (no prop) is the self-contained card.
 *
 * `cards` (Settings › P2P only, 2026-10-23): each step is a card of its own in
 * the page's grid, like every other settings page. The P2P widget on the
 * board keeps the single card: a grid of 440 px cards is a column there.
 */
export default function SynapticP2PSection({ inPage = false, cards = false }: { inPage?: boolean; cards?: boolean } = {}): JSX.Element {
  const { t } = useI18n();
  const [mode, setMode] = useState<P2PScreenMode>(() => readScreenMode());
  const [status, setStatus] = useState<P2PStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [peers, setPeers] = useState<P2PTrustedPeer[]>([]);
  const [published, setPublished] = useState<P2PPublicEntry[]>([]);
  /** The card as MAIN builds it — the address count on screen is read off it, never recomputed here. */
  const [card, setCard] = useState<P2PCard | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const [details, setDetails] = useState(false);
  const [verdicts, setVerdicts] = useState<Record<string, Verdict>>({});
  // Shared vaults (lot 1). `vaults` is a VIEW: main decides eligibility again
  // at every query, so what is rendered here can never grant anything.
  const [vaults, setVaults] = useState<P2PShareableVault[]>([]);
  /** The blocked group, unfolded by the human (folded by default past BLOCKED_FOLD_THRESHOLD). */
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [grants, setGrants] = useState<P2PVaultGrant[]>([]);
  const [shareTarget, setShareTarget] = useState<P2PShareableVault | null>(null);
  const [vaultFilter, setVaultFilter] = useState('');
  // add-peer form
  const [inviteText, setInviteText] = useState('');
  const [label, setLabel] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  // publish form
  const [category, setCategory] = useState<PublicCategory>('TEAM_CHRONICLE');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [publishNote, setPublishNote] = useState<string | null>(null);
  // ask form
  const [askPeer, setAskPeer] = useState('');
  const [askQuery, setAskQuery] = useState('');
  const [askResult, setAskResult] = useState<P2PQueryResult | null>(null);
  const mounted = useRef(true);

  const switchMode = (next: P2PScreenMode) => { setMode(next); writeScreenMode(next); };

  /** The live facts only: what changes without a gesture on this side. */
  const loadStatus = useCallback((): Promise<boolean> => readStatus(mounted, setStatus, setError), []);

  /** Everything: status, the lists, the card. A list that could not be read is SAID, never left stale. */
  const load = useCallback(
    () => readAll(loadStatus, mounted, { setPeers, setPublished, setCard, setVaults, setGrants, setError }),
    [loadStatus],
  );

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => { mounted.current = false; };
  }, [load]);

  // Rule 13/10: the live poll runs only while ONLINE and is cleared on unmount
  // and on every state change. It re-reads the STATUS and the card; the lists
  // change only by a gesture here.
  useEffect(() => livePoll(status?.status, loadStatus, mounted, setCard), [status?.status, loadStatus]);

  const toggle = async () => {
    if (!status) return;
    setBusy('toggle');
    setError(null);
    try {
      const res = status.status === 'ONLINE' ? await api().stop() : await api().start();
      if (!mounted.current) return;
      if (res.success) { setStatus(res.data); await load(); }
      // The one refusal a person can act on gets a sentence (doc 107 lot 4);
      // every other code is shown raw, next to nothing it is not.
      else setError(res.error === 'LICENSE_REQUIRED' ? t('p2p.licenseRequired') : res.error);
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const copyInvite = async () => {
    const res = await api().card();
    if (!res.success) { setError(res.error); return; }
    setCard(res.data);
    // "Copied" only when the clipboard actually took it — the helper says so —
    // and a refusal is SAID: a button that did nothing looks like a dead one.
    const ok = await copyToClipboard(encodeInvite(res.data));
    if (!mounted.current) return;
    setCopied(ok ? 'yes' : 'no');
    setTimeout(() => { if (mounted.current) setCopied(null); }, ok ? 1800 : 4000);
  };

  const addPeer = async () => {
    const parsed = parsePeerCard(inviteText);
    if (!parsed.ok) { setAddError(t(`p2p.cardError.${parsed.reason}`)); return; }
    setBusy('add');
    setAddError(null);
    try {
      const res = await api().addPeer({ ...parsed.card, label: label.trim() });
      if (!mounted.current) return;
      if (!res.success) { setAddError(res.error); return; }
      setInviteText('');
      setLabel('');
      await load();
    } catch (err) {
      if (mounted.current) setAddError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const removePeer = async (peer: P2PTrustedPeer) => {
    if (!window.confirm(t('p2p.removeConfirm', { name: peer.label || shortId(peer.peerId) }))) return;
    setBusy(`remove:${peer.peerId}`);
    try {
      const res = await api().removePeer(peer.peerId);
      if (!mounted.current) return;
      if (!res.success) setError(res.error);
      await load();
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const dial = async (peer: P2PTrustedPeer) => {
    setBusy(`dial:${peer.peerId}`);
    try {
      const res = await api().dial(peer.peerId);
      if (!mounted.current) return;
      const outcome = res.success ? res.data : { success: false, peerId: peer.peerId, latencyMs: 0, error: res.error };
      setVerdicts((prev) => ({ ...prev, [peer.peerId]: dialVerdictKey(outcome) }));
      await load();
    } catch (err) {
      if (mounted.current) setVerdicts((prev) => ({ ...prev, [peer.peerId]: { key: 'p2p.verdict.failed', raw: err instanceof Error ? err.message : String(err) } }));
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  /**
   * Returns the failure to the dialog rather than setting it here: the dialog
   * is where the human is looking, and a refusal painted behind it reads as a
   * silent success.
   */
  const grantVault = async (peerId: string, workspaceId: string): Promise<string | null> => {
    try {
      const res = await api().grantVault(peerId, workspaceId);
      if (!res.success) return res.error;
      await load();
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  };

  const revokeVault = async (peerId: string, vault: P2PShareableVault) => {
    const name = peers.find((p) => p.peerId === peerId)?.label || shortId(peerId);
    if (!window.confirm(t('p2p.share.revokeConfirm', { name, vault: vaultLabel(vault).primary }))) return;
    setBusy(`revoke:${peerId}:${vault.workspaceId}`);
    try {
      const res = await api().revokeVault(peerId, vault.workspaceId);
      if (!mounted.current) return;
      if (!res.success) setError(res.error);
      await load();
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const publish = async () => {
    setBusy('publish');
    setPublishNote(null);
    try {
      const res = await api().publish({ category, title: title.trim(), content: content.trim() });
      if (!mounted.current) return;
      if (!res.success) { setPublishNote(res.error); return; }
      setTitle('');
      setContent('');
      setPublishNote(t('p2p.publishedOk'));
      await load();
    } catch (err) {
      if (mounted.current) setPublishNote(err instanceof Error ? err.message : String(err));
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const ask = async () => {
    if (!askPeer || !askQuery.trim()) return;
    setBusy('ask');
    setAskResult(null);
    try {
      const res = await api().query(askPeer, askQuery.trim());
      if (!mounted.current) return;
      setAskResult(res.success ? res.data : { success: false, peerId: askPeer, entries: [], latencyMs: 0, error: res.error });
    } catch (err) {
      if (mounted.current) setAskResult({ success: false, peerId: askPeer, entries: [], latencyMs: 0, error: err instanceof Error ? err.message : String(err) });
    } finally {
      if (mounted.current) setBusy(null);
    }
  };


  // Rule 11: loading, error, data — none of the three skipped. An error here is
  // the bridge's boot error BY NAME (an identity file that would not open is
  // not "P2P is off").
  if (!status) {
    return loadingCard(t, error);
  }

  const online = status.status === 'ONLINE';
  const simple = mode === 'simple';
  const verified = new Set(status.authenticatedPeers);
  const nameOf = (peerId: string) => peers.find((p) => p.peerId === peerId)?.label || shortId(peerId);
  const toggleDisabled = busy === 'toggle' || status.status === 'BOOTING' || status.status === 'SHUTTING_DOWN';
  const view: P2PView = {
    t, status, online, simple, verified, nameOf, card, busy, copied, details, setDetails, verdicts, peers, published,
    vaults, grants, vaultFilter, setVaultFilter, blockedOpen, setBlockedOpen, setShareTarget, inviteText, setInviteText,
    label, setLabel, addError, setAddError, category, setCategory, title, setTitle, content, setContent, publishNote,
    askPeer, setAskPeer, askQuery, setAskQuery, askResult, toggleDisabled, toggle, copyInvite, addPeer, removePeer, dial,
    revokeVault, publish, ask,
  };

  const modeLink = (
    <button type="button" style={linkBtn} onClick={() => switchMode(simple ? 'pro' : 'simple')}>
      {simple ? t('p2p.mode.pro') : t('p2p.mode.simple')}
    </button>
  );

  const errorLine = error && (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--accent-danger-text, #ff5555)' }}>
      <AlertCircle size={13} /> {error}
    </div>
  );

  const fileNotes = fileNotesOf(view);

  const inviteBlock = inviteBlockOf(view);

  const addBlock = addBlockOf(view);

  const peerRows = peerRowsOf(view);

  const vaultsBlock = vaultsBlockOf(view);

  const shareBlock = shareBlockOf(view);

  const askBlock = askBlockOf(view);

  // Rendered by BOTH screens: the decision it carries is the same one, and a
  // dialog that only existed in one of them would be a different feature in
  // each. Suspense has no fallback on purpose — the gesture already happened,
  // and a spinner over the page would be a second thing to read.
  const shareDialog = shareTarget && (
    // 🚨 Its OWN boundary, not the settings page's: a chunk that does not
    // arrive must cost the dialog and nothing else. Left to the page's
    // boundary, a failed fetch would replace the whole P2P screen — the vault
    // list included — because one dialog did not load (lazyBoundaryDrift, and
    // the Notes crash of 2026-09-12 that guard exists for).
    <ErrorBoundary fallbackLabel="VaultShareDialog" surface="settings:p2p:share">
      <Suspense fallback={null}>
        <VaultShareDialog
          vault={shareTarget}
          peers={peers}
          alreadyGranted={peersWithAccess(grants, shareTarget.workspaceId)}
          pro={!simple}
          onGrant={(peerId) => grantVault(peerId, shareTarget.workspaceId)}
          onClose={() => setShareTarget(null)}
        />
      </Suspense>
    </ErrorBoundary>
  );

  // One block of the section: a titled step inside the single card (the P2P
  // widget on the board, the tests), or a card of its own on the settings
  // page (`cards`, 2026-10-23). A FUNCTION, not a component: a component
  // declared in here would be a new type each render and remount its inputs.
  const block = (key: string, title: string, body: ReactNode, opts: { wide?: boolean; badge?: ReactNode } = {}) => (
    cards
      ? <SettingsCard key={key} title={title} wide={opts.wide} aside={opts.badge}>{body}</SettingsCard>
      : (
        <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <p style={{ ...(simple ? stepTitle : eyebrow), ...(opts.badge ? { display: 'flex', alignItems: 'center', gap: 8 } : {}) }}>
            {title}{opts.badge ? <> {opts.badge}</> : null}
          </p>
          {body}
        </div>
      )
  );

  const statusRow = statusRowOf(view);

  // Step 4 is the point of the whole feature: a VAULT, not a typed note. The
  // typed shelf (publish) stays, in the advanced screen only — it answered a
  // smaller question and reads like a message box in the simple one.
  const blocks = simple ? [
    block('invite', t('p2p.step1'), inviteBlock),
    block('add', t('p2p.step2'), addBlock),
    block('tailscale', t('p2p.tailscale.title'), <TailscaleBlock card={card} online={online} pro={false} />),
    block('peers', t('p2p.step3'), <><p style={fine}>{t('p2p.mutualHint')}</p>{peerRows}</>),
    block('vaults', t('p2p.share.step4'), vaultsBlock, { wide: true, badge: <ExperimentalBadge /> }),
    block('ask', t('p2p.ask'), askBlock),
  ] : [
    block('invite', t('p2p.myCard'), inviteBlock),
    block('tailscale', t('p2p.tailscale.title'), <TailscaleBlock card={card} online={online} pro />),
    block('peers', t('p2p.peers'), <>{peerRows}{addBlock}</>),
    block('vaults', t('p2p.share.step4'), vaultsBlock, { wide: true, badge: <ExperimentalBadge /> }),
    block('publish', t('p2p.publish'), shareBlock),
    block('ask', t('p2p.ask'), askBlock),
  ];

  // ── CARDS (Settings › P2P) ────────────────────────────────────────────────
  if (cards) {
    return (
      <div data-testid="synaptic-p2p" style={settingsCardGrid}>
        <SettingsCard wide title={t('p2p.card.status')} aside={modeLink}>
          {simple && <p style={{ ...line, margin: 0 }}>{t('p2p.simpleHint')}</p>}
          {errorLine}
          {statusRow}
          {fileNotes}
        </SettingsCard>
        {blocks}
        {shareDialog}
      </div>
    );
  }

  // ── SIMPLE ────────────────────────────────────────────────────────────────
  if (simple) {
    return (
      <div data-testid="synaptic-p2p" style={{ ...panelCard, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {!inPage && (<>
            <Radio size={14} style={{ color: 'var(--synapse-cyan, #22d3ee)' }} />
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{t('p2p.simpleTitle')}</span>
            <BetaBadge />
          </>)}
          <span style={{ flex: 1 }} />
          {modeLink}
        </div>
        <p style={line}>{t('p2p.simpleHint')}</p>
        {errorLine}
        {statusRow}
        {fileNotes}
        {blocks}
        {shareDialog}
      </div>
    );
  }

  // ── PRO ───────────────────────────────────────────────────────────────────
  return (
    <div data-testid="synaptic-p2p" style={{ ...panelCard, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {!inPage && (<>
          <Radio size={14} style={{ color: 'var(--synapse-cyan, #22d3ee)' }} />
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{t('p2p.title')}</span>
          <BetaBadge />
        </>)}
        <span style={{ flex: 1 }} />
        {modeLink}
      </div>
      {!inPage && <p style={line}>{t('p2p.hint')}</p>}
      {errorLine}
      {statusRow}
      {fileNotes}
      {blocks}
      {shareDialog}
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];

/** Everything the blocks read: the state, the derived facts and the gestures. */
interface P2PView {
  t: Translate;
  status: P2PStatus; online: boolean; simple: boolean; verified: Set<string>; nameOf: (peerId: string) => string;
  card: P2PCard | null; busy: string | null; copied: 'yes' | 'no' | null;
  details: boolean; setDetails: Dispatch<SetStateAction<boolean>>;
  verdicts: Record<string, Verdict>; peers: P2PTrustedPeer[]; published: P2PPublicEntry[];
  vaults: P2PShareableVault[]; grants: P2PVaultGrant[]; vaultFilter: string; setVaultFilter: (v: string) => void;
  blockedOpen: boolean; setBlockedOpen: Dispatch<SetStateAction<boolean>>; setShareTarget: (v: P2PShareableVault | null) => void;
  inviteText: string; setInviteText: (v: string) => void; label: string; setLabel: (v: string) => void;
  addError: string | null; setAddError: (v: string | null) => void;
  category: PublicCategory; setCategory: (v: PublicCategory) => void; title: string; setTitle: (v: string) => void;
  content: string; setContent: (v: string) => void; publishNote: string | null;
  askPeer: string; setAskPeer: (v: string) => void; askQuery: string; setAskQuery: (v: string) => void; askResult: P2PQueryResult | null;
  toggleDisabled: boolean;
  toggle: () => Promise<void>; copyInvite: () => Promise<void>; addPeer: () => Promise<void>;
  removePeer: (peer: P2PTrustedPeer) => Promise<void>; dial: (peer: P2PTrustedPeer) => Promise<void>;
  revokeVault: (peerId: string, vault: P2PShareableVault) => Promise<void>;
  publish: () => Promise<void>; ask: () => Promise<void>;
}

// 2026-11-14 (P2P-1): 12 px, no forced capitals (10 px uppercase was too small to read).
const eyebrow: React.CSSProperties = { fontSize: '12px', color: 'var(--text-muted)' };
const stepTitle: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' };
const line: React.CSSProperties = { fontSize: 12, lineHeight: 1.5, color: 'var(--text-secondary)' };
const fine: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)' };
const mono: React.CSSProperties = { fontFamily: 'var(--font-mono, monospace)', fontSize: 11, color: 'var(--text-primary)', wordBreak: 'break-all' };
const warn: React.CSSProperties = { ...fine, color: 'var(--accent-orange, #f59e0b)' };
const danger: React.CSSProperties = { ...fine, color: 'var(--accent-danger-text, #ff5555)' };
const good: React.CSSProperties = { ...fine, color: 'var(--accent-success-text, #22c55e)' };
const linkBtn: React.CSSProperties = { background: 'none', border: 'none', padding: 0, fontSize: 11, color: 'var(--text-muted)', textDecoration: 'underline', cursor: 'pointer' };

/** The live facts only: what changes without a gesture on this side. */
async function readStatus(
  mounted: MutableRefObject<boolean>,
  setStatus: (s: P2PStatus) => void,
  setError: (e: string | null) => void,
): Promise<boolean> {
  try {
    const s = await api().status();
    if (!mounted.current) return false;
    if (!s.success) { setError(s.error); return false; }
    setStatus(s.data);
    setError(null);
    return true;
  } catch (err) {
    if (mounted.current) setError(err instanceof Error ? err.message : String(err));
    return false;
  }
}

/** What one full read sets. */
interface ListSink {
  setPeers: (v: P2PTrustedPeer[]) => void;
  setPublished: (v: P2PPublicEntry[]) => void;
  setCard: (v: P2PCard) => void;
  setVaults: (v: P2PShareableVault[]) => void;
  setGrants: (v: P2PVaultGrant[]) => void;
  setError: (e: string | null) => void;
}

/** Everything: status, the lists, the card. A list that could not be read is SAID, never left stale. */
async function readAll(loadStatus: () => Promise<boolean>, mounted: MutableRefObject<boolean>, d: ListSink): Promise<void> {
  const { setPeers, setPublished, setCard, setVaults, setGrants, setError } = d;
  if (!(await loadStatus())) return;
  try {
    const [p, pub, c, v, g] = await Promise.all([api().peers(), api().published(), api().card(), api().vaults(), api().grants()]);
    if (!mounted.current) return;
    const failed: string[] = [];
    if (p.success) setPeers(p.data); else failed.push(p.error);
    if (pub.success) setPublished(pub.data); else failed.push(pub.error);
    if (c.success) setCard(c.data); else failed.push(c.error);
    if (v.success) setVaults(v.data); else failed.push(v.error);
    if (g.success) setGrants(g.data); else failed.push(g.error);
    if (failed.length) setError(failed.join(' · '));
  } catch (err) {
    if (mounted.current) setError(err instanceof Error ? err.message : String(err));
  }
}

/** The live poll while ONLINE; returns its cleanup. */
function livePoll(
  state: P2PStatus['status'] | undefined,
  loadStatus: () => Promise<boolean>,
  mounted: MutableRefObject<boolean>,
  setCard: (c: P2PCard) => void,
): (() => void) | undefined {
  if (state !== 'ONLINE') return undefined;
  const timer = setInterval(() => {
    void (async () => {
      if (!(await loadStatus())) return;
      const c = await api().card();
      if (mounted.current && c.success) setCard(c.data);
    })();
  }, LIVE_POLL_MS);
  return () => clearInterval(timer);
}

/** Loading, or the bridge's boot error BY NAME. */
function loadingCard(t: Translate, error: string | null): JSX.Element {
  return (
    <div data-testid="synaptic-p2p" style={{ ...panelCard, display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-muted)' }}>
      {error
        ? (<><AlertCircle size={13} style={{ color: 'var(--accent-danger-text, #ff5555)' }} /> {t('p2p.unavailable')} <span style={mono}>{error}</span></>)
        : (<><Loader size={13} className="animate-spin" /> {t('p2p.loading')}</>)}
    </div>
  );
}

/** What the files on disk told: no wallet, a contact list set aside, contacts dropped. */
function fileNotesOf(view: P2PView): JSX.Element {
  const { t, status } = view;
  return (
    <>
      {status.walletAddress === null && <p style={warn}>{t('p2p.noWallet')}</p>}
      {status.peersQuarantined && <p style={danger}>{t('p2p.peersQuarantined', { path: status.peersQuarantined })}</p>}
      {status.peersDropped > 0 && <p style={warn}>{t('p2p.peersDropped', { n: status.peersDropped })}</p>}
    </>
  );
}

/** Step 1: the invite to send, and in pro mode the card itself. */
function inviteBlockOf(view: P2PView): JSX.Element {
  const { t, status, online, simple, card, copied, details, setDetails, copyInvite } = view;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={{ ...panelBtn, display: 'inline-flex', alignItems: 'center', gap: 4 }} onClick={() => { void copyInvite(); }}>
          {copied === 'yes' ? <Check size={12} /> : <Copy size={12} />} {copied === 'yes' ? t('p2p.copied') : t('p2p.copyInvite')}
        </button>
        {copied === 'no' && <span style={danger}>{t('p2p.copyFailed')}</span>}
      </div>
      {!online && <p style={warn}>{t('p2p.inviteOffline')}</p>}
      {simple ? <p style={fine}>{t('p2p.inviteHint')}</p> : (online && card && <p style={fine}>{t('p2p.cardAddresses', { n: card.addresses.length })}</p>)}
      {!simple && (
        <>
          <button type="button" style={linkBtn} onClick={() => setDetails((d) => !d)}>{details ? t('p2p.hideDetails') : t('p2p.showDetails')}</button>
          {details && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={fine}>{t('p2p.peerIdLabel')}: <span style={mono}>{status.peerId}</span></span>
              <span style={fine}>{t('p2p.walletLabel')}: <span style={mono}>{status.walletAddress ?? '—'}</span></span>
              {status.identitySeal === 'plaintext' && <span style={warn}>{t('p2p.sealPlaintext')}</span>}
              <span style={fine}>{t('p2p.addressesLabel')}:</span>
              {(card?.addresses ?? []).map((a) => <span key={a} style={mono}>{a}</span>)}
              {(card?.addresses.length ?? 0) === 0 && <span style={mono}>—</span>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Step 2: the pasted invite and its name. */
function addBlockOf(view: P2PView): JSX.Element {
  const { t, busy, inviteText, setInviteText, label, setLabel, addError, setAddError, addPeer } = view;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <textarea
        aria-label={t('p2p.pasteInvite')}
        placeholder={t('p2p.pasteInvite')}
        value={inviteText}
        onChange={(e) => { setInviteText(e.target.value); setAddError(null); }}
        rows={2}
        style={{ ...panelField, resize: 'vertical', fontFamily: 'var(--font-mono, monospace)', fontSize: 11 }}
      />
      <div style={{ display: 'flex', gap: 6 }}>
        <input aria-label={t('p2p.label')} placeholder={t('p2p.label')} value={label} maxLength={64} onChange={(e) => setLabel(e.target.value)} style={{ ...panelField, flex: 1 }} />
        <button type="button" style={panelBtn} disabled={busy !== null || !inviteText.trim()} onClick={() => { void addPeer(); }}>
          {busy === 'add' ? t('p2p.adding') : t('p2p.add')}
        </button>
      </div>
      {addError && <span style={danger}>{addError}</span>}
    </div>
  );
}

/** The contacts, each with its proof, its dial and its removal. */
function peerRowsOf(view: P2PView): JSX.Element {
  const { t, online, simple, verified, busy, verdicts, peers, removePeer, dial } = view;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {peers.length === 0 && <p style={fine}>{t('p2p.noPeers')}</p>}
      {peers.map((peer) => {
        const v = verdicts[peer.peerId];
        const isVerified = verified.has(peer.peerId);
        return (
          <div key={peer.peerId} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '6px 8px', border: '1px solid var(--border-subtle)', borderRadius: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: isVerified ? 'var(--accent-success-text, #22c55e)' : 'var(--text-muted)', flexShrink: 0 }} />
              <span style={stepTitle}>{peer.label || t('p2p.unnamed')}</span>
              {simple
                ? <span style={isVerified ? good : fine}>{isVerified ? t('p2p.connectedDot') : t('p2p.notConnectedDot')}</span>
                : (<><span style={mono} title={peer.peerId}>{shortId(peer.peerId)}</span>{isVerified && <span style={good}>{t('p2p.proven')}</span>}</>)}
              <span style={{ flex: 1 }} />
              <button type="button" style={{ ...panelBtn, display: 'inline-flex', alignItems: 'center', gap: 4 }} disabled={!online || busy !== null} onClick={() => { void dial(peer); }}>
                {busy === `dial:${peer.peerId}` ? <Loader size={12} className="animate-spin" /> : <PhoneCall size={12} />} {t('p2p.dial')}
              </button>
              {/* P2P-1: the word, not the bin alone — removing a contact must be read, not guessed. */}
              <button type="button" aria-label={t('p2p.remove')} title={t('p2p.remove')} style={{ ...panelBtn, display: 'inline-flex', alignItems: 'center', gap: 4 }} disabled={busy !== null} onClick={() => { void removePeer(peer); }}>
                <Trash2 size={12} /> {t('p2p.remove')}
              </button>
            </div>
            {peer.addresses.length === 0 && <span style={fine}>{t('p2p.peerNoAddress')}</span>}
            {v && (
              <span style={v.key === 'p2p.verdict.ok' ? good : warn}>
                {t(v.key)}{!simple && v.raw ? <span style={mono}> · {v.raw}</span> : null}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * The heart of lot 1: a vault, and who may read it.
 *
 * 🎭 A vault that may NOT be shared stays in the list with its reason, so
 * the human sees their journal is walled off on purpose rather than missing.
 * Its count is a dash when it could not be read (absent ≠ zero).
 */
function vaultsBlockOf(view: P2PView): JSX.Element {
  const { t, status, peers, vaults, grants, vaultFilter, setVaultFilter, blockedOpen, setBlockedOpen } = view;
  const shown = filterVaults(vaults, vaultFilter);
  const groups = groupVaults(shown, grants);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <p style={fine}>{t('p2p.share.hint')}</p>
      {vaults.length === 0 && <p style={fine}>{t('p2p.share.noVaults')}</p>}

      {/* A filter only once the list is long enough to need one: below that
          it is a control the eye has to rule out on every visit. */}
      {vaults.length > VAULT_FILTER_THRESHOLD && (
        <input
          aria-label={t('p2p.share.filter')}
          placeholder={t('p2p.share.filter')}
          value={vaultFilter}
          onChange={(e) => setVaultFilter(e.target.value)}
          style={{ ...panelField, fontSize: 12 }}
        />
      )}
      {/* 🎭 Filtered to nothing is SAID. An empty list under a filter box
          reads as "you have no vaults", which is a different fact. */}
      {vaults.length > 0 && shown.length === 0 && <p style={fine}>{t('p2p.share.filterEmpty', { query: vaultFilter })}</p>}

      {groups.map((group) => {
        const folded = group.id === 'blocked' && group.vaults.length > BLOCKED_FOLD_THRESHOLD && !blockedOpen;
        return (
          <div key={group.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {group.id === 'blocked' && group.vaults.length > BLOCKED_FOLD_THRESHOLD ? (
              // Long blocked group: ONE line — the count and how many per reason —
              // and the rows one click away. Never a shorter list, a folded one.
              <button
                type="button"
                aria-expanded={!folded}
                onClick={() => setBlockedOpen((o) => !o)}
                style={{ ...eyebrow, marginTop: 4, background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 6 }}
              >
                {folded ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
                {t(vaultGroupKey(group.id), { n: group.vaults.length })}
                <span style={{ letterSpacing: 0, textTransform: 'none' }}>
                  {' · '}{blockedSummary(group.vaults).map((b) => `${b.n} ${t(vaultBlockReasonShortKey(b.reason))}`).join(' · ')}
                </span>
              </button>
            ) : (
              <p style={{ ...eyebrow, marginTop: 4 }}>{t(vaultGroupKey(group.id), { n: group.vaults.length })}</p>
            )}
            {!folded && group.vaults.map((v) => vaultRow(view, v))}
          </div>
        );
      })}

      {peers.length === 0 && vaults.some((v) => v.eligible) && <p style={fine}>{t('p2p.share.needContact')}</p>}
      {status.heldOutbound > 0 && <p style={fine}>{t('p2p.share.heldSoFar', { n: status.heldOutbound })}</p>}
    </div>
  );
}

/** One vault: its name, who reads it, and what can be done with it. */
function vaultRow(view: P2PView, v: P2PShareableVault): JSX.Element {
  const { t, nameOf, busy, peers, grants, setShareTarget, revokeVault } = view;
  const readers = peersWithAccess(grants, v.workspaceId);
  const label = vaultLabel(v);
  return (
    <div
      key={v.workspaceId}
      style={{
        display: 'grid', gridTemplateColumns: '14px minmax(0, 1fr) auto', alignItems: 'center', gap: 8,
        padding: '3px 6px', borderRadius: 6,
        background: readers.length > 0 ? 'var(--bg-surface, rgba(255,255,255,0.03))' : 'transparent',
        opacity: v.eligible ? 1 : 0.6,
      }}
    >
      <Database size={12} style={{ color: v.eligible ? 'var(--synapse-cyan, #22d3ee)' : 'var(--text-muted)' }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
        {/* The name line TRUNCATES: it is one line, whatever the slug's length. */}
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
          <span style={{ fontSize: 12, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={label.primary}>{label.primary}</span>
          {label.secondary && (
            <span style={{ ...fine, fontFamily: 'var(--font-mono, monospace)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flexShrink: 3, minWidth: 0 }} title={label.secondary}>{label.secondary}</span>
          )}
        </div>
        {/* 2026-11-14 (P2P-1): each reader on a line under the vault,
            with « Remove access » as a word. It was a grey 10 px bin
            inside the name pill, with nothing on hover: the gesture
            existed and nobody found it. */}
        {readers.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {readers.map((id) => (
              <span key={id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                {nameOf(id)}
                <button
                  type="button"
                  aria-label={t('p2p.share.revoke', { name: nameOf(id) })}
                  title={t('p2p.share.revoke', { name: nameOf(id) })}
                  style={{ ...panelBtn, padding: '2px 8px' }}
                  disabled={busy !== null}
                  onClick={() => { void revokeVault(id, v); }}
                >
                  {t('p2p.revokeAccess')}
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
        <span style={fine}>{t('p2p.share.chronicles', { n: v.chronicleCount ?? '—' })}</span>
        {v.eligible ? (
          <button
            type="button"
            // P2P-1: a command at the panel's own 12 px (it was squeezed to 11).
            style={{ ...panelBtn, display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px' }}
            disabled={busy !== null || peers.length === 0}
            onClick={() => setShareTarget(v)}
          >
            <Plus size={12} /> {t('p2p.share.give')}
          </button>
        ) : (
          <>
            {/* The refusal as a WORD; the sentence is one hover away. */}
            <span style={{ ...warn, padding: '0 6px', border: '1px solid var(--accent-orange, #f59e0b)', borderRadius: 9, fontSize: 10 }} title={t(vaultBlockReasonKey(v.reason))}>
              {t(vaultBlockReasonShortKey(v.reason))}
            </span>
            {/* The sentence names the door; this opens it, on THIS vault (field 2026-09-15). */}
            <button
              type="button"
              style={{ ...panelBtn, padding: '2px 5px', display: 'inline-flex' }}
              aria-label={t('p2p.share.openVaultFor', { vault: label.primary })}
              title={t('p2p.share.openVault')}
              onClick={() => openVaultAt({ vaultPath: v.workspaceId })}
            >
              <FolderOpen size={11} />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** The typed shelf (pro only in the steps): publish a note, the notes published. */
function shareBlockOf(view: P2PView): JSX.Element {
  const { t, simple, busy, published, category, setCategory, title, setTitle, content, setContent, publishNote, publish } = view;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <p style={fine}>{t('p2p.publishHint')}</p>
      <div style={{ display: 'flex', gap: 6 }}>
        {!simple && (
          <select aria-label={t('p2p.categoryLabel')} value={category} onChange={(e) => setCategory(e.target.value as PublicCategory)} style={panelField}>
            {PUBLIC_CATEGORIES.map((c) => <option key={c} value={c}>{t(categoryKey(c))}</option>)}
          </select>
        )}
        <input aria-label={t('p2p.titleField')} placeholder={t('p2p.titleField')} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} style={{ ...panelField, flex: 1 }} />
      </div>
      <textarea aria-label={t('p2p.contentField')} placeholder={t('p2p.contentField')} value={content} maxLength={4000} rows={3} onChange={(e) => setContent(e.target.value)} style={{ ...panelField, resize: 'vertical' }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button type="button" style={{ ...panelBtn, display: 'inline-flex', alignItems: 'center', gap: 4 }} disabled={busy !== null || !title.trim() || !content.trim()} onClick={() => { void publish(); }}>
          <Send size={12} /> {t('p2p.publishBtn')}
        </button>
        {publishNote && <span style={fine}>{publishNote}</span>}
      </div>
      {published.length > 0 && (
        <ul style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 2 }}>
          {published.map((e) => (
            <li key={e.id} style={fine}>
              <span style={{ color: 'var(--text-primary)' }}>{e.title}</span>{!simple && <> · {t(categoryKey(e.category))}</>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Asking a verified contact, and every answer it can give. */
function askBlockOf(view: P2PView): JSX.Element {
  const { t, status, simple, nameOf, busy, askPeer, setAskPeer, askQuery, setAskQuery, askResult, ask } = view;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {status.authenticatedPeers.length === 0
        ? <p style={fine}>{t('p2p.askNobody')}</p>
        : (
          <>
            <div style={{ display: 'flex', gap: 6 }}>
              <select aria-label={t('p2p.askPeer')} value={askPeer} onChange={(e) => setAskPeer(e.target.value)} style={panelField}>
                <option value="">{t('p2p.askPeer')}</option>
                {status.authenticatedPeers.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
              </select>
              <input aria-label={t('p2p.askQuery')} placeholder={t('p2p.askQuery')} value={askQuery} maxLength={512} onChange={(e) => setAskQuery(e.target.value)} style={{ ...panelField, flex: 1 }} />
              <button type="button" style={{ ...panelBtn, display: 'inline-flex', alignItems: 'center', gap: 4 }} disabled={busy !== null || !askPeer || !askQuery.trim()} onClick={() => { void ask(); }}>
                <Search size={12} /> {t('p2p.askBtn')}
              </button>
            </div>
            {askResult && !askResult.success && <span style={warn}>{t('p2p.askFailed')} <span style={mono}>{askResult.error}</span></span>}
            {askResult?.success && askResult.entries.length === 0 && <span style={fine}>{t('p2p.askEmpty')}</span>}
            {askResult?.success && askResult.entries.length > 0 && (
              <ul style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {/* 🪤 Keyed by hash, not by id: a chronicle id and a shelf id
                    are two counters, and one reply can carry both. */}
                {askResult.entries.map((e) => (
                  <li key={entryKey(e)} style={line}>
                    <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{e.title}</span>
                    <span style={fine}>
                      {' · '}{nameOf(e.shared_by)}
                      {/* Which vault of theirs it came from — the answer to "where does this come from?". */}
                      {e.vault && <> · {t('p2p.share.fromVault', { vault: e.vault })}</>}
                      {!simple && <> · {t(categoryKey(e.category))}</>}
                      {!simple && e.ref && <span style={mono}> · {e.ref}</span>}
                    </span>
                    <div style={{ ...fine, whiteSpace: 'pre-wrap' }}>{e.content}</div>
                    {/* ✂️ A truncation announces itself: 4 000 characters must never read as the whole. */}
                    {e.truncated && <span style={warn}>{t('p2p.share.entryTruncated')}</span>}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
    </div>
  );
}

/** Reachable or not, the live counts, the toggle. */
function statusRowOf(view: P2PView): JSX.Element {
  const { t, status, online, simple, toggleDisabled, toggle } = view;
  return simple ? (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ ...line, color: online ? 'var(--accent-success-text, #22c55e)' : 'var(--text-secondary)' }}>
          {online ? t('p2p.reachableOn') : t('p2p.reachableOff')}
        </span>
        {online && <span style={fine}>{t('p2p.liveCounts', { connected: status.connectedPeers.length, proven: status.authenticatedPeers.length })}</span>}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={fine}>{t('p2p.reachableLabel')}</span>
        <HairlineToggle on={online} disabled={toggleDisabled} onToggle={() => { void toggle(); }} />
      </div>
    </div>
  ) : (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ ...line, color: online ? 'var(--accent-success-text, #22c55e)' : 'var(--text-secondary)' }}>{t(stateKey(status.status))}</span>
        {online && <span style={fine}>{t('p2p.liveCounts', { connected: status.connectedPeers.length, proven: status.authenticatedPeers.length })}</span>}
      </div>
      <HairlineToggle on={online} disabled={toggleDisabled} onToggle={() => { void toggle(); }} />
    </div>
  );
}
