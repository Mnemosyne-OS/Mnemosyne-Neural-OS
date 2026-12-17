// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultShareDialog — what you are about to hand someone, before you hand it.
 *
 * Giving a peer a vault is the one gesture in this feature that cannot be
 * taken back after the fact (what they read, they have read), so it does not
 * happen behind a toggle. The dialog says, in plain words and in this order:
 *
 *   1. what the person will be able to do, and what they will NOT;
 *   2. what a scan of this vault actually found — a MEASURED report, with the
 *      number of chronicles it read and the number it could not;
 *   3. the words the human wants held back on top of what the shapes catch.
 *
 * 🎭 The scan is never the promise. Its own copy says the guard runs again on
 * every chronicle served, because a chronicle ingested after the scan has
 * never been scanned and the human must not read "nothing found" as "nothing
 * will ever leave".
 *
 * Closing with Escape or Cancel grants nothing. A blocklist edit is saved on
 * its own button, so leaving without granting still keeps the words.
 *
 * An APP sandbox (doc 58) asks one more thing (field 2026-09-14: "the app's
 * vault can be shared for real — compare what an app produced — so more
 * authorisation, an alert"): a warning block naming the cartridge, and a box
 * the human ticks before the button gives anything. The person did not write
 * that vault and may never have read it; the secret check does not know what
 * the app chose to keep. A person's own vault shows none of this.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { AlertTriangle, Check, Loader, Search, ShieldCheck, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { panelBtn, panelField } from '../panelStyles';
import { blocklistToInput, parseBlocklistInput, scanVerdict, scanVerdictKey, secretKindKey, shortId, vaultLabel } from './synapticP2PModel';

const overlayStyle: React.CSSProperties = {
  position: 'fixed', inset: 0, zIndex: 350,
  background: 'var(--overlay-scrim, rgba(0, 0, 0, 0.75))', backdropFilter: 'blur(5px)',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
};

// Overlays sit on the OPAQUE panel background (doc 59 §1.5) — --bg-surface is
// a 4%-alpha wash and lets the page bleed through.
const modalStyle: React.CSSProperties = {
  background: 'var(--bg-panel, #1e1e1e)',
  border: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
  borderRadius: 14, padding: 24, width: 560, maxWidth: '92vw', maxHeight: '86vh',
  boxShadow: 'var(--shadow-widget, 0 8px 32px rgba(0, 0, 0, 0.4))',
  display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto',
};

const line: React.CSSProperties = { fontSize: 12, color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 };
const fine: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 };
const mono: React.CSSProperties = { fontFamily: 'var(--font-mono, monospace)', fontSize: 10, color: 'var(--text-muted)' };
const warn: React.CSSProperties = { ...fine, color: 'var(--accent-warning-text, #f59e0b)' };

export interface VaultShareDialogProps {
  vault: P2PShareableVault;
  /** Trusted peers, so the human picks a name rather than a key. */
  peers: P2PTrustedPeer[];
  /** Peers that already read this vault — they are not offered again. */
  alreadyGranted: string[];
  /** Advanced screen: the raw codes are shown beside the sentences. */
  pro: boolean;
  onGrant: (peerId: string) => Promise<string | null>;
  onClose: () => void;
}

type ScanState =
  | { phase: 'running' }
  | { phase: 'done'; report: P2PScanReport }
  | { phase: 'failed'; error: string };

export default function VaultShareDialog({ vault, peers, alreadyGranted, pro, onGrant, onClose }: VaultShareDialogProps): JSX.Element {
  const { t } = useI18n();
  const mounted = useRef(true);
  const candidates = peers.filter((p) => !alreadyGranted.includes(p.peerId));
  const [peerId, setPeerId] = useState(candidates[0]?.peerId ?? '');
  const [scan, setScan] = useState<ScanState>({ phase: 'running' });
  const [words, setWords] = useState('');
  const [wordsNote, setWordsNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<'grant' | 'words' | 'scan' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The extra "yes" an app sandbox needs. Never pre-ticked, never remembered.
  const needsAck = vault.kind === 'APP';
  const [appAck, setAppAck] = useState(false);
  const label = vaultLabel(vault);

  // 🚨 RE-ARMED at the top, not only cleared in the cleanup. A cleanup does not
  // only run when a component is destroyed: React tears an effect down and
  // builds it back when it hides and reveals a subtree, and double-invokes it
  // under StrictMode. Written the other way, `mounted` stays false for a dialog
  // that is on screen, and from then on the scan's answer, the blocklist and
  // the grant's verdict are all discarded without a word — the spinner never
  // clears and the button never closes (doc 119 §14, aliveRefDrift).
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const runScan = useCallback(async () => {
    setScan({ phase: 'running' });
    const res = await window.mnemo.p2p.scanVault(vault.workspaceId);
    if (!mounted.current) return;
    setScan(res.success ? { phase: 'done', report: res.data } : { phase: 'failed', error: res.error });
  }, [vault.workspaceId]);

  // The scan and the current blocklist are read when the dialog opens: the
  // human is about to decide, and a stale list would describe a different rule
  // than the one that will run.
  useEffect(() => {
    void (async () => {
      const list = await window.mnemo.p2p.blocklist();
      if (mounted.current && list.success) setWords(blocklistToInput(list.data));
      await runScan();
    })();
  }, [runScan]);

  // Escape closes. A click on the backdrop does NOT: this dialog holds a
  // decision and an edit, and both are lost by a stray click (doc 105).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const saveWords = async () => {
    setBusy('words');
    setWordsNote(null);
    const res = await window.mnemo.p2p.setBlocklist(parseBlocklistInput(words));
    if (!mounted.current) return;
    setBusy(null);
    if (!res.success) { setError(res.error); return; }
    // What comes back is what will be ENFORCED, so that is what the box shows.
    setWords(blocklistToInput(res.data));
    setWordsNote(t('p2p.share.wordsSaved', { n: res.data.length }));
    await runScan();
  };

  const grant = async () => {
    if (!peerId || (needsAck && !appAck)) return;
    setBusy('grant');
    setError(null);
    const failure = await onGrant(peerId);
    if (!mounted.current) return;
    setBusy(null);
    if (failure) { setError(failure); return; }
    onClose();
  };

  const report = scan.phase === 'done' ? scan.report : null;
  const verdict = report ? scanVerdict(report) : null;

  return createPortal(
    <div style={overlayStyle}>
      <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} style={modalStyle} role="dialog" aria-modal="true" aria-label={t('p2p.share.dialogTitle', { vault: label.primary })}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, borderBottom: '1px solid var(--border-subtle)', paddingBottom: 12 }}>
          <ShieldCheck size={16} style={{ color: 'var(--synapse-cyan, #22d3ee)' }} />
          <h3 style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>
            {t('p2p.share.dialogTitle', { vault: label.primary })}
          </h3>
          <span style={{ flex: 1 }} />
          <button type="button" aria-label={t('p2p.share.cancel')} onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}>
            <X size={16} />
          </button>
        </div>

        {/* 1. What this gives, and what it does not. */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <p style={line}>{t('p2p.share.whatTheyCan')}</p>
          <p style={line}>{t('p2p.share.whatTheyCannot')}</p>
          <p style={fine}>{t('p2p.share.revocable')}</p>
        </div>

        {/* 1b. An app wrote this vault: said, and acknowledged, before anything is given. */}
        {needsAck && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 12px', border: '1px solid var(--accent-warning-text, #f59e0b)', borderRadius: 8 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: 'var(--accent-warning-text, #f59e0b)' }}>
              <AlertTriangle size={13} /> {t('p2p.share.appTitle')}
            </span>
            {/* 🎭 A cartridge no longer installed is said as such, never named from its id. */}
            <p style={line}>{vault.app?.name ? t('p2p.share.appBodyNamed', { app: vault.app.name }) : t('p2p.share.appBody')}</p>
            <p style={fine}>{t('p2p.share.appWhy')}</p>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12, color: 'var(--text-primary)', cursor: 'pointer' }}>
              <input type="checkbox" checked={appAck} onChange={(e) => setAppAck(e.target.checked)} style={{ marginTop: 2 }} />
              <span>{t('p2p.share.appAck')}</span>
            </label>
          </div>
        )}

        {/* 2. The scan — a measurement, with its own limits said out loud. */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Search size={13} style={{ color: 'var(--text-muted)' }} />
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>{t('p2p.share.scanTitle')}</span>
            <span style={{ flex: 1 }} />
            {scan.phase !== 'running' && (
              <button type="button" style={panelBtn} disabled={busy !== null} onClick={() => { void runScan(); }}>
                {t('p2p.share.rescan')}
              </button>
            )}
          </div>

          {scan.phase === 'running' && (
            <span style={{ ...fine, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Loader size={12} className="animate-spin" /> {t('p2p.share.scanning')}
            </span>
          )}

          {scan.phase === 'failed' && (
            <span style={warn}>
              <AlertTriangle size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
              {t('p2p.share.scanFailed')} <span style={mono}>{scan.error}</span>
            </span>
          )}

          {report && verdict && (
            <>
              <p style={{ ...line, color: verdict === 'FOUND' ? 'var(--accent-warning-text, #f59e0b)' : 'var(--text-secondary)' }}>
                {t(scanVerdictKey(verdict), { held: report.held, scanned: report.scanned })}
              </p>
              {/* 🎭 A count nobody could read is a dash, never a zero. */}
              <p style={fine}>{t('p2p.share.scanCounts', { scanned: report.scanned, total: report.total ?? '—' })}</p>
              {report.partial && <p style={warn}>{t('p2p.share.scanPartial')}</p>}
              {report.findings.length > 0 && (
                <ul style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 2, maxHeight: 160, overflowY: 'auto' }}>
                  {report.findings.map((f, i) => (
                    <li key={`${f.ref}:${i}`} style={fine}>
                      <span style={{ color: 'var(--text-secondary)' }}>{f.ref || t('p2p.share.noSource')}</span>
                      {' · '}
                      {[
                        ...f.secrets.map((s) => t(secretKindKey(s))),
                        ...f.words.map((w) => t('p2p.share.blockedWord', { word: w })),
                      ].join(', ')}
                      {/* The prefixes, so the human can find the thing in their
                          own file: `ghp_… (40)` names a token without being one.
                          Four characters is what makes it recognisable, and it
                          is not enough of it to use. */}
                      {f.samples.length > 0 && <span style={mono}> · {f.samples.join(' ')}</span>}
                      {pro && f.secrets.length > 0 && <span style={mono}> · {f.secrets.join(' ')}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {report.held > report.findings.length && (
                <p style={fine}>{t('p2p.share.moreHeld', { n: report.held - report.findings.length })}</p>
              )}
              <p style={fine}>{t('p2p.share.guardAlways')}</p>
            </>
          )}
        </div>

        {/* 3. The words the human adds on top of the shapes. */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>{t('p2p.share.wordsTitle')}</span>
          <p style={fine}>{t('p2p.share.wordsHint')}</p>
          <textarea
            aria-label={t('p2p.share.wordsTitle')}
            placeholder={t('p2p.share.wordsPlaceholder')}
            value={words}
            rows={3}
            onChange={(e) => { setWords(e.target.value); setWordsNote(null); }}
            style={{ ...panelField, resize: 'vertical', fontSize: 12 }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" style={panelBtn} disabled={busy !== null} onClick={() => { void saveWords(); }}>
              {busy === 'words' ? t('p2p.share.wordsSaving') : t('p2p.share.wordsSave')}
            </button>
            {wordsNote && <span style={{ ...fine, display: 'inline-flex', alignItems: 'center', gap: 4 }}><Check size={11} /> {wordsNote}</span>}
          </div>
        </div>

        {/* 4. Who. */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
          {candidates.length === 0 ? (
            <p style={fine}>{t(peers.length === 0 ? 'p2p.share.noContacts' : 'p2p.share.allGranted')}</p>
          ) : (
            <>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }} htmlFor="p2p-share-peer">{t('p2p.share.whoLabel')}</label>
              <select id="p2p-share-peer" value={peerId} onChange={(e) => setPeerId(e.target.value)} style={panelField}>
                {candidates.map((p) => (
                  <option key={p.peerId} value={p.peerId}>{p.label || shortId(p.peerId)}</option>
                ))}
              </select>
            </>
          )}
          {error && <span style={{ ...fine, color: 'var(--accent-danger-text, #ff5555)' }}>{error}</span>}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" style={panelBtn} onClick={onClose}>{t('p2p.share.cancel')}</button>
            <button
              type="button"
              style={{ ...panelBtn, borderColor: 'var(--synapse-cyan, #22d3ee)', color: 'var(--synapse-cyan, #22d3ee)' }}
              disabled={busy !== null || !peerId || (needsAck && !appAck)}
              onClick={() => { void grant(); }}
            >
              {busy === 'grant' ? t('p2p.share.granting') : t('p2p.share.grant')}
            </button>
          </div>
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}
