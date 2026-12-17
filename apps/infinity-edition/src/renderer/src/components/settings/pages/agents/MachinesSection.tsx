// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MachinesSection — « Mes machines » in Réglages › Agents (doc 133 lot 5).
 *
 * The human's OWN machines, never peers (Tony, 2026-10-01: « entre mes
 * machines seulement »). A machine is paired once, by comparing a 6-digit
 * code shown on both screens (doc 122 §2.2: no code is typed). After that,
 * its herdr agents appear on this board, and this PC's on its board, read-only.
 * Letting a machine DRIVE this PC's agents is a checkbox per machine, off by
 * default (pentest 2026-12, P2P-01: any trusted contact can ask to pair).
 *
 * Every state says what it is: P2P off, no trusted peer yet, a proposal
 * waiting on the other screen, a proposal to accept here, paired and
 * connected or not. A refusal from main is shown with its code.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import { button, hint, panel } from '../web/webStyles';
import { machineErrorKey, spacedCode } from './machinesModel';
import MachineTasks from './MachineTasks';

type View = NonNullable<Awaited<ReturnType<Window['mnemo']['p2p']['machines']>> extends infer R
  ? R extends { success: true; data: infer D } ? D : never : never>;
type Peer = { peerId: string; label: string; walletAddress: string };

/** While a proposal waits, the page re-reads often: it expires in five minutes. */
const PENDING_POLL_MS = 5_000;
/** Otherwise, often enough to show a machine coming online. */
const IDLE_POLL_MS = 15_000;

export default function MachinesSection(): JSX.Element {
  const { t } = useI18n();
  const [view, setView] = useState<View | null>(null);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [readError, setReadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState('');
  const [armedUnpair, setArmedUnpair] = useState<string | null>(null);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const read = useCallback(async () => {
    try {
      const [m, p] = await Promise.all([window.mnemo.p2p.machines(), window.mnemo.p2p.peers()]);
      if (!aliveRef.current) return;
      if (!m?.success) { setReadError(m?.error ?? 'P2P_UNAVAILABLE'); setView(null); return; }
      setReadError(null);
      setView(m.data);
      if (p?.success) setPeers(p.data.map((x) => ({ peerId: x.peerId, label: x.label, walletAddress: x.walletAddress })));
    } catch (e) {
      console.warn('[MachinesSection] read failed:', e);
      if (aliveRef.current) setReadError(String(e));
    }
  }, []);

  const pending = (view?.incoming.length ?? 0) + (view?.outgoing.length ?? 0) > 0;
  useEffect(() => {
    void read();
    const off = window.mnemo.p2p.onMachinesChanged(() => { void read(); });
    const id = setInterval(() => { void read(); }, pending ? PENDING_POLL_MS : IDLE_POLL_MS);
    return () => { off(); clearInterval(id); };
  }, [read, pending]);

  const run = useCallback(async (fn: () => Promise<{ success: boolean; error?: string } | undefined>) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      if (aliveRef.current && r && !r.success) setError(r.error ?? 'FAILED');
    } catch (e) {
      console.error('[MachinesSection] action failed:', e);
      if (aliveRef.current) setError(String(e));
    } finally {
      if (aliveRef.current) { setBusy(false); setArmedUnpair(null); }
      void read();
    }
  }, [read]);

  const errorLine = (code: string) => {
    const key = machineErrorKey(code);
    return <>{key ? t(key) : t('agents.machineFailed')} <code>{code}</code></>;
  };

  const pairedPeers = new Set(view?.machines.map((m) => m.peerId) ?? []);
  const waitingPeers = new Set([...(view?.outgoing ?? []), ...(view?.incoming ?? [])].map((p) => p.peerId));
  const candidates = peers.filter((p) => !pairedPeers.has(p.peerId) && !waitingPeers.has(p.peerId));
  const chosen = candidates.some((c) => c.peerId === pick) ? pick : candidates[0]?.peerId ?? '';

  return (
    <div style={panel} data-testid="machines-section">
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{t('agents.machinesTitle')}</div>
      <div style={{ ...hint, marginTop: 4 }}>{t('agents.machinesWhat')}</div>

      {readError ? (
        <div style={{ ...hint, marginTop: 10 }} data-testid="machines-off">
          {readError === 'P2P_UNAVAILABLE' || readError.startsWith('BOOT') ? t('agents.machinesP2pOff') : errorLine(readError)}
        </div>
      ) : !view ? (
        <div style={{ ...hint, marginTop: 10 }}>{t('agents.checking')}</div>
      ) : (
        <>
          {view.incoming.map((p) => (
            <div key={p.id} style={{ marginTop: 10, fontSize: 12, color: 'var(--text-primary)' }} data-testid="machine-incoming">
              <div>{t('agents.machineIncoming', { label: p.label })}</div>
              <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: 2, margin: '6px 0' }} data-testid="machine-code">{spacedCode(p.code)}</div>
              <div style={hint}>{t('agents.machineCompare')}</div>
              <button type="button" disabled={busy} style={{ ...button, marginTop: 6, marginRight: 6 }} onClick={() => { void run(() => window.mnemo.p2p.acceptMachine(p.id)); }}>
                {t('agents.machineAccept')}
              </button>
              <button type="button" disabled={busy} style={{ ...button, marginTop: 6 }} onClick={() => { void run(() => window.mnemo.p2p.declineMachine(p.id)); }}>
                {t('agents.machineDecline')}
              </button>
            </div>
          ))}

          {view.outgoing.map((p) => (
            <div key={p.id} style={{ marginTop: 10, fontSize: 12, color: 'var(--text-primary)' }} data-testid="machine-outgoing">
              <div>{t('agents.machineOutgoing', { label: p.label })}</div>
              <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: 2, margin: '6px 0' }} data-testid="machine-code">{spacedCode(p.code)}</div>
              <button type="button" disabled={busy} style={button} onClick={() => { void run(() => window.mnemo.p2p.declineMachine(p.id)); }}>
                {t('agents.machineCancel')}
              </button>
            </div>
          ))}

          {view.machines.length > 0 && (
            <ul style={{ listStyle: 'none', padding: 0, margin: '10px 0 0' }} data-testid="machines-list">
              {view.machines.map((m) => (
                <li key={m.id} style={{ padding: '4px 0', fontSize: 12, color: 'var(--text-primary)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ flex: 1 }}>{m.label}</span>
                    {m.notPaired ? (
                      <span style={{ ...hint, color: 'var(--accent-warning-text)' }} data-testid="machine-not-paired">
                        {t('agents.machineNotPaired', { label: m.label })}
                      </span>
                    ) : (
                      <span style={hint} data-testid={m.online ? 'machine-online' : 'machine-offline'}>
                        {m.online ? t('agents.machineOnline') : t('agents.machineOffline')}
                      </span>
                    )}
                    {armedUnpair === m.id ? (
                      <button type="button" disabled={busy} style={{ ...button, color: 'var(--accent-warning-text)' }} onClick={() => { void run(() => window.mnemo.p2p.unpairMachine(m.id)); }}>
                        {t('agents.machineUnpairConfirm')}
                      </button>
                    ) : (
                      <button type="button" disabled={busy} style={button} onClick={() => setArmedUnpair(m.id)}>
                        {t('agents.machineUnpair')}
                      </button>
                    )}
                  </div>
                  {/* P2P-01: pairing shows the cards; driving this PC's agents is this separate yes, off by default. */}
                  <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 4 }}>
                    <input
                      type="checkbox"
                      checked={m.agentsControl}
                      disabled={busy}
                      onChange={(e) => { const on = e.target.checked; void run(() => window.mnemo.p2p.setMachineAgentsControl(m.id, on)); }}
                      data-testid="machine-agents-control"
                    />
                    <span>
                      {t('agents.machineAgentsControl')}
                      <span style={{ ...hint, display: 'block' }}>{t('agents.machineAgentsControlHint')}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}

          {candidates.length > 0 ? (
            <div style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'center' }}>
              <select value={chosen} onChange={(e) => setPick(e.target.value)} aria-label={t('agents.machinePick')} style={{ fontSize: 12 }}>
                {candidates.map((c) => <option key={c.peerId} value={c.peerId}>{c.label || c.peerId.slice(0, 12)}</option>)}
              </select>
              <button type="button" disabled={busy || !chosen} style={button} data-testid="machine-pair" onClick={() => { void run(() => window.mnemo.p2p.pairMachine(chosen)); }}>
                {t('agents.machinePair')}
              </button>
            </div>
          ) : view.machines.length === 0 && view.incoming.length === 0 && view.outgoing.length === 0 ? (
            <div style={{ ...hint, marginTop: 10 }} data-testid="machines-none">{t('agents.machinesNoPeer')}</div>
          ) : null}

          <MachineTasks view={view} busy={busy} run={run} />
          {error && <div style={{ marginTop: 8, fontSize: 11, color: 'var(--accent-warning-text)' }} data-testid="machine-error">{errorLine(error)}</div>}
          <div style={{ ...hint, marginTop: 10 }}>{t('agents.machinesCaveat')}</div>
        </>
      )}
    </div>
  );
}
