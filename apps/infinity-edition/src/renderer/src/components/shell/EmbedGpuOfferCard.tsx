// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EmbedGpuOfferCard — « your NVIDIA card can encode your memory » (doc 160 §10.4).
 *
 * Main pushes `embedSpace:offer` at two moments of a DocWatch wave: no vector
 * exists yet (the move re-encodes nothing), or a folder above the governance
 * gate is about to go to the CPU. This card is that question. Non-modal like
 * TheiaGpuPrompt and IngestWavePrompt, and it arrives after the repo triage of
 * doc 204, never as a second modal: the wave runs on the CPU whatever the answer.
 *
 * It says counts, never a speed: the card's speed is measured in Settings
 * (« Measure the card »), never written here (doc 160 §5.2).
 *
 * ⛔ Nothing downloads before the person presses the main button, which names
 * the size. Three exits: install and switch, later (this session), never
 * (kept in embed-space.json; the switch stays in Settings › Vaults).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Cpu, Loader2 } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { openSettingsAt } from '../../lib/settingsDeepLink';
import { withDeadlineCode } from '../../lib/ipcTimeout';
import { fmtGb, sayCode } from '../settings/pages/embedSpaceWords';

/** `doneNoSwitch`: the engine is proven, but main did not start the pass (its refusal is in Settings). */
type Phase = 'ask' | 'installing' | 'done' | 'doneNoSwitch' | 'failed';
type InstallTick = { pct: number; stage: string; received?: number; total?: number };

const btn = (accent: boolean): React.CSSProperties => ({
  flex: accent ? 1.4 : 1,
  padding: '6px 8px', borderRadius: 7, cursor: 'pointer',
  fontSize: 11, fontWeight: accent ? 600 : 400, whiteSpace: 'nowrap',
  background: accent ? 'color-mix(in srgb, var(--brand-nvidia) 16%, transparent)' : 'var(--bg-surface)',
  border: accent ? '1px solid var(--brand-nvidia)' : '1px solid var(--border-subtle)',
  color: accent ? 'var(--text-primary)' : 'var(--text-secondary)',
});
const line: React.CSSProperties = { fontSize: 11.5, lineHeight: 1.5, color: 'var(--text-secondary)', margin: 0 };

/** What accepting reads and writes. */
interface AcceptDeps {
  offer: EmbedSpaceCardOffer | null;
  t: ReturnType<typeof useI18n>['t'];
  alive: { current: boolean };
  setPhase: (v: Phase) => void;
  setError: (v: string | null) => void;
  setTick: (v: InstallTick | null) => void;
  setOffer: (v: EmbedSpaceCardOffer | null) => void;
}

/** Installed already: the switch alone. Otherwise the install, which switches once the card is proven. */
async function runAccept(d: AcceptDeps): Promise<void> {
  const { offer, t, alive, setPhase, setError, setTick, setOffer } = d;
  if (!offer) return;
  setPhase('installing'); setError(null); setTick(null);
  try {
    // Installed already: the switch alone. Otherwise the install, which
    // switches by itself once the card is proven (`thenSwitch`).
    if (offer.installed) {
      const res = await withDeadlineCode(window.mnemo.embedSpace.migrate('fp32'), 'IPC_TIMEOUT');
      if (!alive.current) return;
      if (res.success) setPhase('done');
      else { setPhase('failed'); setError(sayCode(t, res.error ?? '?')); }
      return;
    }
    const res = await window.mnemo.embedSpace.install({ thenSwitch: true });
    if (!alive.current) return;
    if (!res.success) { setPhase('failed'); setError(sayCode(t, res.error ?? '?')); return; }
    // Said from what main reports, never assumed: a cancelled install also
    // answers success, and a switch main refused leaves the target in q8.
    const data = res.data;
    const stillToInstall = data?.refusal.fp32 === 'ENGINE_NOT_INSTALLED' || data?.refusal.fp32 === 'MODEL_FILE_MISSING';
    if (data?.state.target === 'fp32') setPhase('done');
    else if (stillToInstall) setOffer(null); // cancelled: the Cancel button already closed it
    else setPhase('doneNoSwitch');
  } catch (err) {
    if (!alive.current) return;
    setPhase('failed');
    setError(sayCode(t, err instanceof Error ? err.message : String(err)));
  }
}

/** « Never »: kept in embed-space.json when main can; the card closes either way. */
async function runNever(setOffer: (v: EmbedSpaceCardOffer | null) => void): Promise<void> {
  try {
    const res = await withDeadlineCode(window.mnemo.embedSpace.declineOffer(), 'IPC_TIMEOUT');
    if (!res.success) console.warn('[EMBED-OFFER] decline not kept:', res.error);
  } catch (err) {
    console.warn('[EMBED-OFFER] decline not kept:', err);
  }
  setOffer(null);
}

/** What pressing the main button downloads, in words. */
function downloadLine(t: ReturnType<typeof useI18n>['t'], offer: EmbedSpaceCardOffer): string {
  return offer.installed
    ? t('embedOffer.noDownload')
    : offer.engineBytesMax > 0
      ? t('embedOffer.download', { model: fmtGb(offer.modelBytes), engine: fmtGb(offer.engineBytesMax) })
      : t('embedOffer.downloadModel', { model: fmtGb(offer.modelBytes) });
}

/** What the parts of the card read. */
interface OfferView {
  t: ReturnType<typeof useI18n>['t'];
  offer: EmbedSpaceCardOffer;
  phase: Phase;
  tick: InstallTick | null;
  download: string;
  accept: () => Promise<void>;
  never: () => Promise<void>;
  cancel: () => void;
  seeSettings: () => void;
  setOffer: (v: EmbedSpaceCardOffer | null) => void;
}

/** The question: why, what it downloads, and the three exits. */
function askBlock(view: OfferView): JSX.Element {
  const { t, offer, download, accept, never, seeSettings, setOffer } = view;
  return (
    <>
      <p style={line} data-testid="embed-offer-why">
        {offer.reason === 'empty'
          ? t('embedOffer.bodyEmpty', { vault: offer.vaultName, files: offer.files })
          : t('embedOffer.bodyBig', { vault: offer.vaultName, files: offer.files, rows: offer.rows })}
      </p>
      <p style={line} data-testid="embed-offer-download">{download}</p>
      <p style={{ ...line, color: 'var(--text-muted)', fontSize: 10.5 }}>{t('embedOffer.meanwhile')}</p>
      <div style={{ display: 'flex', gap: 6 }}>
        <button onClick={() => { void accept(); }} style={btn(true)} data-testid="embed-offer-accept">
          {offer.installed ? t('embedOffer.switch') : t('embedOffer.install')}
        </button>
        <button onClick={() => setOffer(null)} style={btn(false)}>{t('embedOffer.later')}</button>
        <button onClick={() => { void never(); }} style={btn(false)} data-testid="embed-offer-never">{t('embedOffer.never')}</button>
      </div>
      <button onClick={seeSettings} style={{ ...btn(false), flex: 'none', alignSelf: 'flex-start', fontSize: 10.5 }}>
        {t('embedOffer.seeSettings')}
      </button>
    </>
  );
}

/** The install or the switch under way. */
function installingBlock(view: OfferView): JSX.Element {
  const { t, offer, tick, cancel } = view;
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, ...line }} data-testid="embed-offer-installing">
        <Loader2 size={12} className="mnemo-spin" />
        {tick ? t(`nvidia.embed.stage.${tick.stage}` as Parameters<typeof t>[0]) : t('embedOffer.starting')}
        {tick?.received !== undefined && tick.total
          ? ` · ${t('nvidia.embed.bytes', { done: fmtGb(tick.received), total: fmtGb(tick.total) })}`
          : ''}
        {tick ? ` · ${t('nvidia.embed.pct', { pct: tick.pct })}` : ''}
      </div>
      {!offer.installed && (
        <button onClick={cancel} style={{ ...btn(false), flex: 'none', alignSelf: 'flex-start' }}>{t('nvidia.embed.cancel')}</button>
      )}
    </>
  );
}

/** Done: switched, or proven but not switched. */
function doneBlock(view: OfferView): JSX.Element {
  const { t, phase, seeSettings } = view;
  return (
    <>
      <p style={{ ...line, color: phase === 'done' ? 'var(--accent-success-text)' : 'var(--text-secondary)' }} data-testid="embed-offer-done">
        {t(phase === 'done' ? 'embedOffer.done' : 'embedOffer.doneNoSwitch')}
      </p>
      <button onClick={seeSettings} style={{ ...btn(false), flex: 'none', alignSelf: 'flex-start' }}>{t('embedOffer.seeSettings')}</button>
    </>
  );
}

export default function EmbedGpuOfferCard() {
  const { t } = useI18n();
  const [offer, setOffer] = useState<EmbedSpaceCardOffer | null>(null);
  const [phase, setPhase] = useState<Phase>('ask');
  const [tick, setTick] = useState<InstallTick | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const offOffer = window.mnemo.embedSpace.onOffer((o) => {
      if (!alive.current) return;
      setOffer(o); setPhase('ask'); setTick(null); setError(null);
    });
    const offTick = window.mnemo.embedSpace.onInstallProgress((p) => { if (alive.current) setTick(p); });
    return () => { alive.current = false; offOffer(); offTick(); };
  }, []);

  const accept = useCallback(
    () => runAccept({ offer, t, alive, setPhase, setError, setTick, setOffer }),
    [offer, t],
  );

  const never = useCallback(() => runNever(setOffer), []);

  const cancel = useCallback(() => {
    void window.mnemo.embedSpace.cancelInstall();
    setOffer(null);
  }, []);

  const seeSettings = useCallback(() => {
    openSettingsAt({ page: 'vaults', tab: 'vaults' });
  }, []);

  if (!offer) return null;

  const download = downloadLine(t, offer);
  const view: OfferView = { t, offer, phase, tick, download, accept, never, cancel, seeSettings, setOffer };

  return (
    <div data-testid="embed-offer" style={{
      // Placement belongs to ShellCardStack; `pointerEvents` opts back in over its `none`.
      pointerEvents: 'auto',
      width: 360, maxWidth: '86vw',
      background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
      borderRadius: 12, padding: '13px 14px',
      boxShadow: '0 10px 32px rgba(0,0,0,0.45)',
      display: 'flex', flexDirection: 'column', gap: 8,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Cpu size={15} style={{ color: 'var(--brand-nvidia, var(--accent))', flexShrink: 0 }} />
        <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('embedOffer.title', { name: offer.gpuName })}
        </span>
        {phase !== 'installing' && (
          <button
            onClick={() => setOffer(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14, padding: 2 }}
            aria-label={t('embedOffer.later')}
          >×</button>
        )}
      </div>

      {phase === 'ask' && askBlock(view)}

      {phase === 'installing' && installingBlock(view)}

      {(phase === 'done' || phase === 'doneNoSwitch') && doneBlock(view)}

      {phase === 'failed' && (
        <p role="alert" style={{ ...line, color: 'var(--accent-danger)' }} data-testid="embed-offer-failed">
          {t('nvidia.embed.err', { code: error ?? '?' })}
        </p>
      )}
    </div>
  );
}
