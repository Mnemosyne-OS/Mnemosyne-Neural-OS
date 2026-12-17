// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * P2PShared — the « Coffres partagés » tab: a vault written by several people
 * (doc 107 lot 7), the human side.
 *
 * ── What is on this screen ─────────────────────────────────────────────────
 *
 *   invites   what arrived and waits for a yes AND a where (a local vault
 *             whose watcher accepts `.md`, or a new one made by the capture
 *             recipe). Nothing is written before that.
 *   create    a local vault becomes the creator's replica; the creator
 *             invites trusted contacts; the invite leaves when a tunnel proves.
 *   vaults    one card each: the SYNC LINE of §7 (a count and its age, never a
 *             percentage), my replica against what members declared, the
 *             members with three states and their second-hand lines, the
 *             files with « chez N membres sur M », the retired marks, the
 *             forks, what the guard held — every number measured or absent.
 *
 * ── What this screen refuses to do ─────────────────────────────────────────
 *
 * - It never rounds silence up: a member never compared is « inconnu », with
 *   « jamais » — not « à jour », not « 0 en retard ».
 * - It never says « 80 % » of anything: the four states are not one axis.
 * - « Synchroniser maintenant » is the ONE gesture that dials; the tick and
 *   the proof of a tunnel never open a socket the human did not ask for.
 * - A file received is text written on another computer; its author is what
 *   the signature proved, shown by the contact's label from THIS trust list.
 *
 * Reads: status + contacts + vaults + invites + destinations at mount, vaults
 * and invites again on every `sharedChanged` push, and a light re-render
 * every AGE_TICK_MS so « il y a 4 min » stays true without a fetch.
 *
 * @module widgets/p2p/P2PShared
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { RefreshCw, UserPlus, UserMinus, LogOut, FolderPlus, Check, X, AlertTriangle } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { panelBtn, panelField } from '../../settings/panelStyles';
import { shortId } from '../../settings/pages/synapticP2PModel';
import { createWatchedVault } from './watchedVaultRecipe';
import { ExperimentalBadge } from './P2PBadges';
import {
  ago, agoKey, memberStateKey, memberDetail, headline, mineLine, holdersLine, inviteFrom, sharedRefusalKey,
  NEW_REPLICA_VAULT, FILES_SHOWN_MAX, heldReason, extensionOf, type HeldReason,
} from './p2pSharedModel';

const api = () => window.mnemo.p2p;

/** How often the ages on screen are recomputed — a re-render, not a fetch. */
const AGE_TICK_MS = 30_000;

const fine: CSSProperties = { fontSize: 11, color: 'var(--text-secondary)', margin: 0 };
const line: CSSProperties = { fontSize: 12, color: 'var(--text-primary)', margin: 0 };
const warn: CSSProperties = { fontSize: 11, color: 'var(--accent-warning-text, #f59e0b)', margin: 0 };
const mono: CSSProperties = { fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--text-secondary)', wordBreak: 'break-all' };
const heading: CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', margin: 0 };
const eyebrow: CSSProperties = { fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)', margin: 0 };
const card: CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 12px',
  border: '1px solid var(--border-subtle)', borderRadius: 8, background: 'var(--bg-surface)',
};
const iconBtn: CSSProperties = { ...panelBtn, padding: '3px 8px', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11 };
const chip = (state: P2PMemberSyncState): CSSProperties => ({
  fontSize: 10, padding: '0 6px', borderRadius: 9, border: '1px solid var(--border-subtle)',
  color: state === 'upToDate' ? 'var(--synapse-cyan, #22d3ee)' : state === 'behind' ? 'var(--accent-warning-text, #f59e0b)' : 'var(--text-muted)',
});

/** A vault a replica may live in: it declares a watched folder that accepts Markdown. */
interface Destination { workspaceId: string; name: string }

type Note = { kind: 'ok'; text: string } | { kind: 'refused'; key: string; raw: string } | { kind: 'cancelled' };

/** What a vault card reads from the tab: its translator, its state, its words and its actions. */
interface VaultCardContext {
  t: (key: string, vars?: Record<string, string | number>) => string;
  peers: P2PTrustedPeer[];
  expanded: Record<string, boolean>;
  setExpanded: (next: Record<string, boolean>) => void;
  invitee: Record<string, string>;
  setInvitee: (next: Record<string, string>) => void;
  busy: string | null;
  nameOf: (peerId: string | null, wallet?: string) => string;
  agoText: (ms: number) => string;
  heldText: (r: HeldReason) => string;
  syncNow: (v: P2PSharedVault) => Promise<void>;
  leave: (v: P2PSharedVault) => Promise<void>;
  invite: (v: P2PSharedVault) => Promise<void>;
  revoke: (v: P2PSharedVault, m: P2PMemberSync) => Promise<void>;
  answer: (v: P2PSharedVault, p: P2PSharedProposal, choice: 'accept' | 'refuse' | 'undo') => Promise<void>;
}

/** One shared vault: its title row, its sync line, what is not memory, members, files, proposals and marks. */
function vaultCard(v: P2PSharedVault, ctx: VaultCardContext) {
  const { peers, expanded } = ctx;
  const h = headline(v.line);
  const mine = mineLine(v.line.mine);
  const notMem = v.notMemory;
  const measured = v.line.headline.measuredAgoMs;
  const candidates = peers.filter((p) => !v.members.some((m) => m.walletAddress === p.walletAddress));
  const open = expanded[v.vaultId] ?? false;
  const files = open ? v.files : v.files.slice(0, FILES_SHOWN_MAX);
  return (
    <div key={v.vaultId} style={card} data-testid={`shared-vault-${v.vaultId}`}>
      {vaultTitleRow(v, ctx)}
      {vaultSyncLines(v, ctx, h, mine, measured)}
      {vaultNotMemory(notMem, ctx)}
      {vaultMembers(v, ctx)}
      {vaultInviteForm(v, ctx, candidates)}
      {vaultFiles(v, ctx, files, open)}
      {vaultProposals(v, ctx)}
      {vaultMarks(v, ctx)}
    </div>
  );
}

/** The vault's name, who made it, and its two gestures: sync now, leave. */
function vaultTitleRow(v: P2PSharedVault, ctx: VaultCardContext) {
  const { t, busy, nameOf, syncNow, leave } = ctx;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <span style={heading}>{v.name}</span>
      <span style={fine}>{v.isCreator ? t('p2p.shared.createdByYou') : t('p2p.shared.createdBy', { name: nameOf(null, v.createdBy) })}</span>
      <span style={{ flex: 1 }} />
      <button type="button" style={iconBtn} disabled={busy !== null} onClick={() => { void syncNow(v); }} title={t('p2p.shared.sync.button')}>
        <RefreshCw size={11} className={busy === `sync:${v.vaultId}` ? 'animate-spin' : undefined} /> {busy === `sync:${v.vaultId}` ? t('p2p.shared.sync.running') : t('p2p.shared.sync.button')}
      </button>
      <button type="button" style={iconBtn} disabled={busy !== null} onClick={() => { void leave(v); }} title={t('p2p.shared.leave')}>
        <LogOut size={11} />
      </button>
    </div>
  );
}

/** Removed or not, then the sync line (§7) and my copy against what members declared. */
function vaultSyncLines(v: P2PSharedVault, ctx: VaultCardContext, h: ReturnType<typeof headline>, mine: ReturnType<typeof mineLine>, measured: number | null) {
  const { t, nameOf, agoText } = ctx;
  return (
    <>
      {/* 🚨 Removed by the creator: said first, and in words — the lines below are what I last knew. */}
      {v.revokedAt !== null && <p style={warn} data-testid="shared-revoked">{t('p2p.shared.revokedMe', { name: nameOf(null, v.createdBy) })}</p>}

      {/* The sync line (§7): a count and its age. */}
      <p style={line} data-testid="shared-headline">
        {h.key === 'p2p.shared.headline.noMembers' && t(h.key)}
        {h.key === 'p2p.shared.headline.allUpToDate' && t(h.key, { n: h.n })}
        {h.key === 'p2p.shared.headline.shape' && t(h.key, { upToDate: h.upToDate, behind: h.behind, unknown: h.unknown, total: h.total })}
        {measured !== null && <span style={fine}> · {t('p2p.shared.measured', { ago: agoText(measured) })}</span>}
      </p>
      <p style={fine} data-testid="shared-mine">
        {mine.key === 'p2p.shared.mine.uncompared' && t(mine.key, { files: mine.files })}
        {mine.key === 'p2p.shared.mine.complete' && t(mine.key, { files: mine.files, members: mine.members })}
        {mine.key === 'p2p.shared.mine.missing' && t(mine.key, { n: mine.n, members: mine.members })}
        {' · '}{v.lastScanAt ? t('p2p.shared.lastScan', { ago: agoText(Math.max(0, Date.now() - Date.parse(v.lastScanAt))) }) : t('p2p.shared.neverScanned')}
      </p>
    </>
  );
}

/**
 * 🚨 Synced is not remembered: a file deeper than this folder's watcher
 * reads, or of a type it does not watch, sits on disk and makes no memory.
 * Nothing is said when it was not measured (null), never « all read ».
 */
function vaultNotMemory(notMem: P2PSharedVault['notMemory'], ctx: VaultCardContext) {
  const { t } = ctx;
  return notMem !== null && notMem.count > 0 && (
    <div data-testid="shared-not-memory">
      <p style={warn}><AlertTriangle size={10} style={{ verticalAlign: 'middle', marginRight: 4 }} />{t('p2p.shared.notMemory.line', { n: notMem.count })}</p>
      {notMem.sample.map((x) => (
        <p key={x.relPath} style={{ ...fine, paddingLeft: 6 }}>
          {x.reason === 'DEPTH'
            ? t('p2p.shared.notMemory.deep', { path: x.relPath, depth: notMem.depth })
            : t('p2p.shared.notMemory.ext', { path: x.relPath, ext: extensionOf(x.relPath) })}
        </p>
      ))}
      {notMem.count > notMem.sample.length && (
        <p style={{ ...fine, paddingLeft: 6 }}>{t('p2p.shared.notMemory.more', { n: notMem.count - notMem.sample.length })}</p>
      )}
    </div>
  );
}

/** Members: three states, never two. */
function vaultMembers(v: P2PSharedVault, ctx: VaultCardContext) {
  const { t } = ctx;
  return (
    <>
      <p style={eyebrow}>{t('p2p.shared.members.title', { n: v.members.length })}</p>
      {v.members.length === 0 && <p style={fine}>{t('p2p.shared.members.none')}</p>}
      {v.members.map((m) => vaultMemberRow(v, m, ctx))}
    </>
  );
}

/** One member: label, state, age, an invite not delivered, the creator's revoke, the detail and second-hand lines. */
function vaultMemberRow(v: P2PSharedVault, m: P2PMemberSync, ctx: VaultCardContext) {
  const { t, busy, agoText, revoke } = ctx;
  const d = memberDetail(m);
  return (
    <div key={m.walletAddress} style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingLeft: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span style={line}>{m.label}</span>
        <span style={chip(m.state)} data-testid="member-state">{t(memberStateKey(m.state))}</span>
        {m.ageMs !== null && <span style={fine}>{agoText(m.ageMs)}</span>}
        {m.inviteDeliveredAt === null && v.isCreator && <span style={warn}>{t('p2p.shared.inviteWaiting')}</span>}
        <span style={{ flex: 1 }} />
        {v.isCreator && (
          <button type="button" style={iconBtn} disabled={busy !== null} onClick={() => { void revoke(v, m); }} aria-label={t('p2p.shared.revoke', { name: m.label })}>
            <UserMinus size={11} />
          </button>
        )}
      </div>
      {d?.key === 'p2p.shared.detail.behind' && <p style={fine}>{t(d.key, { them: d.them, me: d.me, forks: d.forks })}</p>}
      {d?.key === 'p2p.shared.detail.never' && <p style={fine}>{t(d.key)}</p>}
      {d?.key === 'p2p.shared.detail.stale' && <p style={fine}>{t(d.key)}</p>}
      {/* Second-hand: who said it, and how old THAT report is — never merged with first-hand. */}
      {m.secondHand.map((sh) => (
        <p key={sh.via} style={fine}>
          {t('p2p.shared.secondHand', { via: sh.viaLabel, verdict: t(sh.matchesMine ? 'p2p.shared.secondHandMatch' : 'p2p.shared.secondHandDiffer'), ago: agoText(sh.ageMs) })}
        </p>
      ))}
    </div>
  );
}

/** The creator invites a trusted contact who is not a member yet. */
function vaultInviteForm(v: P2PSharedVault, ctx: VaultCardContext, candidates: P2PTrustedPeer[]) {
  const { t, busy, invitee, setInvitee, invite } = ctx;
  return v.isCreator && (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <select value={invitee[v.vaultId] ?? ''} onChange={(e) => setInvitee({ ...invitee, [v.vaultId]: e.target.value })} style={panelField} aria-label={t('p2p.shared.invite.select')}>
        <option value="">{candidates.length === 0 ? t('p2p.shared.invite.noPeers') : t('p2p.shared.invite.select')}</option>
        {candidates.map((p) => <option key={p.peerId} value={p.peerId}>{p.label || shortId(p.peerId)}</option>)}
      </select>
      <button type="button" style={iconBtn} disabled={busy !== null || !(invitee[v.vaultId])} onClick={() => { void invite(v); }}>
        <UserPlus size={11} /> {t('p2p.shared.invite.button')}
      </button>
    </div>
  );
}

/** Files: measured holders, or nothing when nobody was compared. */
function vaultFiles(v: P2PSharedVault, ctx: VaultCardContext, files: P2PSharedFile[], open: boolean) {
  const { t, expanded, setExpanded } = ctx;
  return (
    <>
      <p style={eyebrow}>{t('p2p.shared.files.title', { n: v.files.length })}</p>
      {v.files.length === 0 && <p style={fine}>{t('p2p.shared.files.none')}</p>}
      {files.map((f) => {
        const hl = holdersLine(f);
        return (
          <div key={f.relPath} style={{ display: 'flex', gap: 6, alignItems: 'baseline', paddingLeft: 6, flexWrap: 'wrap' }}>
            <span style={mono}>{f.relPath}</span>
            <span style={fine}>{f.authorLabel || t('p2p.shared.files.byMe')}</span>
            {f.fork && <span style={warn}>{t('p2p.shared.files.fork')}</span>}
            {hl && <span style={fine}>{t(hl.key, { n: hl.n, m: hl.m })}</span>}
          </div>
        );
      })}
      {!open && v.files.length > FILES_SHOWN_MAX && (
        <button type="button" style={{ ...iconBtn, alignSelf: 'flex-start' }} onClick={() => setExpanded({ ...expanded, [v.vaultId]: true })}>
          {t('p2p.shared.files.more', { n: v.files.length - FILES_SHOWN_MAX })}
        </button>
      )}
    </>
  );
}

/** Wipes other members sent (P2P-05): the pending ones with their answer, the decided ones with an undo while it holds. */
function vaultProposals(v: P2PSharedVault, ctx: VaultCardContext) {
  const { t, busy, answer } = ctx;
  return (v.proposals ?? []).length > 0 && (
    <div data-testid="shared-proposals">
      <p style={eyebrow}>{t('p2p.shared.proposals.title')}</p>
      {(v.proposals ?? []).some((p) => p.status === 'pending') && <p style={fine}>{t('p2p.shared.proposals.hint')}</p>}
      {(v.proposals ?? []).map((p) => (
        <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', paddingLeft: 6 }} data-testid={`proposal-${p.status}`}>
          <span style={p.status === 'pending' ? warn : fine}>
            {p.status === 'pending'
              ? t(p.kind === 'empty' ? 'p2p.shared.proposals.empty' : 'p2p.shared.proposals.shrink', { name: p.authorLabel, path: p.relPath, before: p.currentLength, after: p.bodyLength })
              : t(p.status === 'accepted' ? 'p2p.shared.proposals.accepted' : p.status === 'refused' ? 'p2p.shared.proposals.refused' : 'p2p.shared.proposals.undone', { path: p.relPath })}
          </span>
          {p.status === 'pending' && (
            <>
              <button type="button" style={iconBtn} disabled={busy !== null} onClick={() => { void answer(v, p, 'accept'); }}><Check size={11} /> {t('p2p.shared.proposals.accept')}</button>
              <button type="button" style={iconBtn} disabled={busy !== null} onClick={() => { void answer(v, p, 'refuse'); }}><X size={11} /> {t('p2p.shared.proposals.refuse')}</button>
            </>
          )}
          {p.canUndo && (
            <button type="button" style={iconBtn} disabled={busy !== null} onClick={() => { void answer(v, p, 'undo'); }}><RefreshCw size={11} /> {t('p2p.shared.proposals.undo')}</button>
          )}
        </div>
      ))}
    </div>
  );
}

/** What left the vault: retired files, forks kept apart, files the guard held. */
function vaultMarks(v: P2PSharedVault, ctx: VaultCardContext) {
  const { t, heldText } = ctx;
  return (
    <>
      {v.retired.length > 0 && (
        <>
          <p style={eyebrow}>{t('p2p.shared.retired.title')}</p>
          {v.retired.map((r) => <p key={r.relPath} style={{ ...fine, paddingLeft: 6 }}>{t('p2p.shared.retired.line', { path: r.relPath, name: r.byLabel || t('p2p.shared.files.byMe') })}</p>)}
        </>
      )}
      {v.forks.length > 0 && (
        <>
          <p style={eyebrow}>{t('p2p.shared.forks.title')}</p>
          {v.forks.map((f, i) => <p key={`${f.keptAs}:${i}`} style={{ ...warn, paddingLeft: 6 }}>{t('p2p.shared.forks.line', { path: f.relPath, keptAs: f.keptAs })}</p>)}
        </>
      )}
      {v.held.length > 0 && (
        <>
          <p style={eyebrow}>{t('p2p.shared.held.title')}</p>
          {v.held.map((x, i) => <p key={`${x.relPath}:${i}`} style={{ ...warn, paddingLeft: 6 }}><AlertTriangle size={10} style={{ verticalAlign: 'middle', marginRight: 4 }} />{t('p2p.shared.held.line', { path: x.relPath, reason: heldText(heldReason(x.reason)) })}</p>)}
        </>
      )}
    </>
  );
}

export default function P2PShared(): JSX.Element {
  const { t } = useI18n();
  const mounted = useRef(true);
  const [online, setOnline] = useState<boolean | null>(null);
  /** What the read of the shared-vaults file had to say: a quarantine or dropped records are SAID, never an emptier list. */
  const [fileNotes, setFileNotes] = useState<{ quarantined: string | null; dropped: number }>({ quarantined: null, dropped: 0 });
  /** Files a member sent past THEIR daily quota and this install refused, since start (§3: « the others must see it »). */
  const [quotaRefusals, setQuotaRefusals] = useState(0);
  const [peers, setPeers] = useState<P2PTrustedPeer[]>([]);
  const [vaults, setVaults] = useState<P2PSharedVault[] | null>(null);
  const [invites, setInvites] = useState<P2PSharedInvite[]>([]);
  const [destinations, setDestinations] = useState<Destination[] | null>(null);
  const [destinationsError, setDestinationsError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, setTick] = useState(0);
  // Create form.
  const [newName, setNewName] = useState('');
  const [newWhere, setNewWhere] = useState('');
  // Per-invite / per-vault choices.
  const [inviteWhere, setInviteWhere] = useState<Record<string, string>>({});
  const [invitee, setInvitee] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const load = useCallback(async function loadImpl() {
    try {
      const [s, p, v, i] = await Promise.all([api().status(), api().peers(), api().sharedVaults(), api().sharedInvites()]);
      if (!mounted.current) return;
      const failed: string[] = [];
      if (s.success) {
        setOnline(s.data.status === 'ONLINE');
        setFileNotes({ quarantined: s.data.sharedQuarantined ?? null, dropped: s.data.sharedDropped ?? 0 });
        setQuotaRefusals(s.data.sharedQuotaRefusals ?? 0);
      } else failed.push(s.error);
      if (p.success) setPeers(p.data); else failed.push(p.error);
      if (v.success) setVaults(v.data); else failed.push(v.error);
      if (i.success) setInvites(i.data); else failed.push(i.error);
      setError(failed.length ? failed.join(' · ') : null);
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  /** A failed read is SAID, never an empty list. */
  const loadDestinations = useCallback(async function loadDestinationsImpl() {
    try {
      const d = await window.mnemo.capture.destinations();
      if (!mounted.current) return;
      if (!d.success || !d.data) { setDestinationsError(d.error ?? 'unknown'); return; }
      setDestinations(d.data.vaults.filter((x) => x.extensions.includes('.md')).map((x) => ({ workspaceId: x.workspaceId, name: x.name })));
      setDestinationsError(null);
    } catch (err) {
      if (mounted.current) setDestinationsError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void load();
    void loadDestinations();
    const off = api().onSharedChanged(() => { void load(); });
    const timer = setInterval(() => { if (mounted.current) setTick((n) => n + 1); }, AGE_TICK_MS);
    return () => { off(); clearInterval(timer); };
  }, [load, loadDestinations]);

  const nameOf = (peerId: string | null, wallet?: string): string => {
    const p = peers.find((x) => x.peerId === peerId || (wallet && x.walletAddress === wallet));
    return p?.label || (peerId ? shortId(peerId) : wallet ? `${wallet.slice(0, 6)}…${wallet.slice(-4)}` : '?');
  };

  const refuse = (raw: string): void => setNote({ kind: 'refused', key: sharedRefusalKey(raw), raw });

  /** Where a replica lives: the chosen local vault, or a new one by the capture recipe (folder first, then vault, then watcher). */
  const resolveWhere = async (choice: string, displayName: string): Promise<string | null> => {
    if (choice !== NEW_REPLICA_VAULT) return choice;
    const folder = await window.mnemo.dialog.selectFolder();
    if (!folder) { setNote({ kind: 'cancelled' }); return null; }
    return createWatchedVault({ displayName, folder });
  };

  const run = async (key: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    setNote(null);
    try {
      await fn();
    } catch (err) {
      if (mounted.current) refuse(err instanceof Error ? err.message : String(err));
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const create = () => run('create', async () => {
    const name = newName.trim();
    if (!name || !newWhere) return;
    const where = await resolveWhere(newWhere, t('p2p.shared.create.newVaultName', { name }));
    if (!where) return;
    const r = await api().createSharedVault(name, where);
    if (!mounted.current) return;
    if (!r.success) { refuse(r.error); return; }
    setNewName(''); setNewWhere('');
    setNote({ kind: 'ok', text: t('p2p.shared.create.done', { name: r.data.name }) });
    await Promise.all([load(), loadDestinations()]);
  });

  const accept = (i: P2PSharedInvite) => run(`accept:${i.vaultId}`, async () => {
    const choice = inviteWhere[i.vaultId] ?? '';
    if (!choice) return;
    const where = await resolveWhere(choice, t('p2p.shared.create.newVaultName', { name: i.name }));
    if (!where) return;
    const r = await api().acceptSharedInvite(i.vaultId, where);
    if (!mounted.current) return;
    if (!r.success) { refuse(r.error); return; }
    setNote({ kind: 'ok', text: t('p2p.shared.invites.accepted', { name: i.name }) });
    await Promise.all([load(), loadDestinations()]);
  });

  const decline = (i: P2PSharedInvite) => run(`decline:${i.vaultId}`, async () => {
    const r = await api().declineSharedInvite(i.vaultId);
    if (!mounted.current) return;
    if (!r.success) { refuse(r.error); return; }
    await load();
  });

  const invite = (v: P2PSharedVault) => run(`invite:${v.vaultId}`, async () => {
    const peerId = invitee[v.vaultId] ?? '';
    if (!peerId) return;
    const r = await api().inviteToSharedVault(v.vaultId, peerId);
    if (!mounted.current) return;
    if (!r.success) { refuse(r.error); return; }
    setNote({ kind: 'ok', text: t('p2p.shared.invite.done', { name: nameOf(peerId) }) });
    await load();
  });

  const revoke = (v: P2PSharedVault, m: P2PMemberSync) => run(`revoke:${v.vaultId}:${m.walletAddress}`, async () => {
    if (!window.confirm(t('p2p.shared.revokeConfirm', { name: m.label, vault: v.name }))) return;
    const r = await api().revokeFromSharedVault(v.vaultId, m.walletAddress);
    if (!mounted.current) return;
    if (!r.success) { refuse(r.error); return; }
    await load();
  });

  const leave = (v: P2PSharedVault) => run(`leave:${v.vaultId}`, async () => {
    if (!window.confirm(t('p2p.shared.leaveConfirm', { vault: v.name }))) return;
    const r = await api().leaveSharedVault(v.vaultId);
    if (!mounted.current) return;
    if (!r.success) { refuse(r.error); return; }
    await load();
  });

  const syncNow = (v: P2PSharedVault) => run(`sync:${v.vaultId}`, async () => {
    if (online === false) { setNote({ kind: 'refused', key: 'p2p.shared.refusal.offline', raw: 'NODE_OFFLINE' }); return; }
    const r = await api().syncSharedNow(v.vaultId);
    if (!mounted.current) return;
    if (!r.success) { refuse(r.error); return; }
    const d = r.data;
    const text = t('p2p.shared.sync.report', { exchanged: d.exchanged, files: d.filesSent, held: d.held })
      + (d.unreachable.length ? ` · ${t('p2p.shared.sync.unreachable', { names: d.unreachable.join(', ') })}` : '')
      // A member who ANSWERED with a refusal is not unreachable: said apart, with the code.
      + (d.refused.length ? ` · ${t('p2p.shared.sync.refused', { names: d.refused.map((x) => `${x.name} (${x.code})`).join(', ') })}` : '')
      + (d.quotaReached.length ? ` · ${t('p2p.shared.sync.quotaReached', { names: d.quotaReached.join(', ') })}` : '')
      // P2P-05: a wipe I sent waits for, or was refused by, a member: said by name, never « sent ».
      + (d.awaitingApproval?.length ? ` · ${t('p2p.shared.sync.awaitingApproval', { names: d.awaitingApproval.join(', ') })}` : '')
      + (d.wipeRefused?.length ? ` · ${t('p2p.shared.sync.wipeRefused', { names: d.wipeRefused.join(', ') })}` : '')
      + (d.revoked.length ? ` · ${t('p2p.shared.sync.revoked')}` : '');
    setNote({ kind: 'ok', text });
    await load();
  });

  /** P2P-05: this member's answer to a wipe another member sent. Nothing changes here before it. */
  const answer = (v: P2PSharedVault, p: P2PSharedProposal, choice: 'accept' | 'refuse' | 'undo') => run(`proposal:${p.id}`, async () => {
    const r = await api().answerSharedProposal(v.vaultId, p.id, choice);
    if (!mounted.current) return;
    if (!r.success) { refuse(r.error); return; }
    const key = choice === 'accept' ? 'p2p.shared.proposals.accepted' : choice === 'refuse' ? 'p2p.shared.proposals.refused' : 'p2p.shared.proposals.undone';
    setNote({ kind: 'ok', text: t(key, { path: p.relPath }) });
    await load();
  });

  const agoText = (ms: number): string => { const a = ago(ms); return t(agoKey(a.key), { n: a.n }); };

  const heldText = (r: HeldReason): string => {
    switch (r.key) {
      case 'p2p.shared.heldReason.guard':
        return [r.secrets && t('p2p.shared.heldReason.guardSecrets', { what: r.secrets }), r.words > 0 && t('p2p.shared.heldReason.guardWords', { n: r.words })].filter(Boolean).join(' · ') || t(r.key);
      case 'p2p.shared.heldReason.tooLarge': return t(r.key, { size: r.size });
      case 'p2p.shared.heldReason.unknown': return `${t(r.key)} ${r.raw}`;
      default: return t(r.key);
    }
  };

  const whereSelect = (value: string, onChange: (v: string) => void, id: string) => (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} style={panelField} aria-label={t('p2p.shared.create.where')}>
      <option value="">{t('p2p.shared.create.where')}</option>
      {(destinations ?? []).map((d) => <option key={d.workspaceId} value={d.workspaceId}>{d.name}</option>)}
      <option value={NEW_REPLICA_VAULT}>{t('p2p.shared.create.newVault')}</option>
    </select>
  );

  const renderVault = (v: P2PSharedVault) => vaultCard(v, {
    t, peers, expanded, setExpanded, invitee, setInvitee, busy, nameOf, agoText, heldText, syncNow, leave, invite, revoke, answer,
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <p style={{ ...fine, display: 'flex', alignItems: 'center', gap: 8 }}><ExperimentalBadge /> <span>{t('p2p.shared.hint')}</span></p>
      {error && <p style={warn}>{error}</p>}
      {fileNotes.quarantined && <p style={warn} data-testid="shared-quarantined">{t('p2p.shared.quarantined', { path: fileNotes.quarantined })}</p>}
      {fileNotes.dropped > 0 && <p style={warn}>{t('p2p.shared.dropped', { n: fileNotes.dropped })}</p>}
      {quotaRefusals > 0 && <p style={warn} data-testid="shared-quota-refusals">{t('p2p.shared.quotaRefusals', { n: quotaRefusals })}</p>}
      {note?.kind === 'ok' && <p style={{ ...fine, display: 'inline-flex', alignItems: 'center', gap: 4 }}><Check size={11} /> {note.text}</p>}
      {note?.kind === 'cancelled' && <p style={fine}>{t('p2p.shared.cancelled')}</p>}
      {note?.kind === 'refused' && <p style={warn}>{t(note.key)} <span style={mono}>{note.raw}</span></p>}

      {/* Invites waiting for a yes and a where. */}
      {invites.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <p style={heading}>{t('p2p.shared.invites.title', { n: invites.length })}</p>
          {invites.map((i) => (
            <div key={i.vaultId} style={card} data-testid={`shared-invite-${i.vaultId}`}>
              <p style={line}>{t('p2p.shared.invites.from', { vault: i.name, name: inviteFrom(i), n: i.members.length })}</p>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                {whereSelect(inviteWhere[i.vaultId] ?? '', (val) => setInviteWhere({ ...inviteWhere, [i.vaultId]: val }), `p2p-invite-where-${i.vaultId}`)}
                <button type="button" style={iconBtn} disabled={busy !== null || !(inviteWhere[i.vaultId])} onClick={() => { void accept(i); }}>
                  <Check size={11} /> {busy === `accept:${i.vaultId}` ? t('p2p.shared.invites.accepting') : t('p2p.shared.invites.accept')}
                </button>
                <button type="button" style={iconBtn} disabled={busy !== null} onClick={() => { void decline(i); }}>
                  <X size={11} /> {t('p2p.shared.invites.decline')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <p style={heading}>{t('p2p.shared.create.title')}</p>
        {/* 🚨 Said before the choice: an existing vault's WHOLE watched folder becomes the replica. */}
        <p style={fine}>{t('p2p.shared.scopeHint')}</p>
        {destinationsError && <p style={warn}>{t('p2p.shared.destinationsFailed')} <span style={mono}>{destinationsError}</span></p>}
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            aria-label={t('p2p.shared.create.name')}
            placeholder={t('p2p.shared.create.name')}
            value={newName}
            maxLength={120}
            onChange={(e) => setNewName(e.target.value)}
            style={{ ...panelField, flex: 1, minWidth: 140 }}
          />
          {whereSelect(newWhere, setNewWhere, 'p2p-shared-new-where')}
          <button type="button" style={iconBtn} disabled={busy !== null || !newName.trim() || !newWhere} onClick={() => { void create(); }}>
            <FolderPlus size={11} /> {busy === 'create' ? t('p2p.shared.create.creating') : t('p2p.shared.create.button')}
          </button>
        </div>
      </div>

      {/* The vaults. */}
      {vaults === null && !error && <p style={fine}>{t('p2p.shared.loading')}</p>}
      {vaults !== null && vaults.length === 0 && <p style={fine}>{t('p2p.shared.list.empty')}</p>}
      {(vaults ?? []).map(renderVault)}
    </div>
  );
}
