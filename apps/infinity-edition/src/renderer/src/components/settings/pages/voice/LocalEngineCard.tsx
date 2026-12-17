// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalEngineCard — one local neural engine (Piper / Qwen3-TTS / …): its install
 * state and download, load/unload, "use", voice pick + test, and the tuning
 * block it honours. Stateless: every value and every action comes from
 * LocalTtsSection, which owns the engine state for all the cards.
 *
 * 2026-11-14 (voix-pastilles-10px): choosing the engine that speaks went
 * through a 10 px pill glued to the name. « Use » is now a 12 px button on the
 * right of a ready card, where « Downloaded » sat (a « Use » button already
 * says the engine is there), and the chosen card wears the app accent with a
 * tick. Load / Unload, the description and the status words are 12 px, and
 * Piper's « ↻ voices » says « Update voices ».
 * 2026-11-14 (voix-clone-cache): the voice-clone block left the card: it is
 * drawn once by LocalTtsSection, whatever engine is installed or chosen.
 *
 * @module settings/pages/voice/LocalEngineCard
 */
import type { ReactNode } from 'react';
import CustomSelect from '../../../ui/CustomSelect';
import { Loader2, Check, X, Lock } from 'lucide-react';
import { LOCAL_TTS_ENGINES, engineRunsHere } from '../../../widgets/chat/localTtsEngines';
import type { useLocalTtsInstall } from '../../../widgets/chat/localTtsInstalls';
import { runtimeIdOf } from './localTtsModel';

interface LocalEngineCardProps {
  t: (key: string) => string;
  eng: (typeof LOCAL_TTS_ENGINES)[number];
  /** undefined = NOT ANSWERED YET, never "not installed". */
  readyState: boolean | undefined;
  active: boolean;
  localDl: ReturnType<typeof useLocalTtsInstall>;
  cancelling: boolean;
  locked: boolean;
  warm: boolean;
  busyEngine: string | null;
  testingLocal: string | null;
  warming: boolean;
  voice: string;
  voiceOptions: { id: string; label: string }[];
  setLocalErr: (msg: string | null) => void;
  onPickEngine: (id: string) => void;
  onDownload: (id: string) => void;
  onCancelDownload: (id: string) => void;
  onLoad: (id: string) => void;
  onUnload: (id: string) => void;
  onPickVoice: (id: string, v: string) => void;
  onTest: (id: string) => void;
  onBrowse: () => void;
  /** The pacing / expressivity sliders, drawn under a ready engine. */
  tuning: ReactNode;
}

export function LocalEngineCard(p: LocalEngineCardProps) {
  const { t, eng, readyState, active, localDl, locked } = p;
  const ready = readyState === true;
  const statusUnknown = readyState === undefined;
  // Installs on this OS? Qwen3-TTS is Windows only for now (doc 31 §13.6).
  const runsHere = engineRunsHere(eng);
  const dlPct = localDl?.engine === eng.id ? localDl.pct : null;
  const dlStage = localDl?.engine === eng.id ? localDl.stage : undefined;
  // The stop button is the only way out of a crawling multi-GB install:
  // the main-side guard only fires on total silence, not on slowness.
  const c: CardCtx = {
    ...p, ready, statusUnknown, runsHere, dlPct, dlStage,
    stopBtn: dlPct === null ? null : stopButton(p),
  };
  const chosen = active && eng.available;
  return (
    <div
      data-testid={`local-engine-${eng.id}`}
      onClick={() => clickCard(c)}
      style={cardStyle(chosen, eng.available, runsHere, ready)}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
            {eng.name} <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-muted)' }}>· {eng.size}</span>
            {ready && eng.available && runtimeIdOf(eng.id) !== null && loadButton(c)}
            {locked && eng.available && lockBadge(t)}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{t(eng.descKey) || eng.desc}</div>
        </div>
        {statusArea(c)}
      </div>
      {eng.available && ready && readyBlock(c)}
    </div>
  );
}

/** What the card's pieces read: its props, and what the card derived from them. */
interface CardCtx extends LocalEngineCardProps {
  ready: boolean;
  statusUnknown: boolean;
  runsHere: boolean;
  dlPct: number | null;
  dlStage: string | undefined;
  stopBtn: JSX.Element | null;
}

/** The stop button: the only way out of a crawling multi-GB install. */
function stopButton(p: LocalEngineCardProps): JSX.Element {
  const { t, eng, cancelling, onCancelDownload } = p;
  return (
    <button
      onClick={(e) => { e.stopPropagation(); void onCancelDownload(eng.id); }}
      disabled={cancelling}
      title={t('voice.stopDownload')}
      aria-label={t('voice.stopDownload')}
      style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        width: 26, height: 26, borderRadius: 7, flexShrink: 0,
        cursor: cancelling ? 'default' : 'pointer',
        background: 'var(--bg-void, rgba(0,0,0,0.25))',
        border: '1px solid var(--border-subtle)',
        color: cancelling ? 'var(--text-muted)' : 'var(--accent-danger, #ef4444)',
      }}
    >
      <X size={13} />
    </button>
  );
}

/** A click on the card: chosen when installed here, otherwise said why not. */
function clickCard(c: CardCtx): void {
  const { t, eng, runsHere, ready, setLocalErr, onPickEngine } = c;
  if (!eng.available) return;
  // Not on this OS: say where it runs, never "download it first".
  if (!runsHere && !ready) { setLocalErr(t('voice.qwen3WindowsOnly')); return; }
  // Not installed: say so. A dead click is indistinguishable
  // from a click that worked, and that is exactly how the
  // selection stayed on Piper through a whole session.
  if (!ready) {
    setLocalErr((t('voice.pickNeedsDownload'))
      .replace('{engine}', eng.name));
    return;
  }
  setLocalErr(null);
  onPickEngine(eng.id);
}

/** The card's frame: the chosen engine wears the app accent. */
function cardStyle(chosen: boolean, available: boolean, runsHere: boolean, ready: boolean): React.CSSProperties {
  return {
    padding: '10px 12px', borderRadius: 8,
    // The chosen engine wears the app accent, as every chosen item of Settings.
    background: chosen ? 'var(--accent-soft)' : 'var(--bg-surface)',
    border: `1px solid ${chosen ? 'var(--accent)' : 'var(--border-subtle)'}`,
    opacity: available && (runsHere || ready) ? 1 : 0.5, cursor: available && ready ? 'pointer' : 'default',
  };
}

/** Load or unload the engine's resident model. */
function loadButton(c: CardCtx): JSX.Element {
  const { t, eng, warm, busyEngine, onUnload, onLoad } = c;
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        void (warm ? onUnload(eng.id) : onLoad(eng.id));
      }}
      disabled={busyEngine !== null}
      title={warm
        ? (t('voice.unloadHint'))
        : (t('voice.loadHint'))}
      style={{
        fontSize: 12, fontWeight: 400, padding: '3px 10px', borderRadius: 7,
        cursor: busyEngine !== null ? 'default' : 'pointer',
        opacity: busyEngine !== null && busyEngine !== eng.id ? 0.5 : 1,
        background: 'var(--bg-void, rgba(0,0,0,0.25))',
        border: `1px solid ${warm ? 'var(--accent-positive, #39d98a)' : 'var(--border-subtle)'}`,
        color: warm ? 'var(--accent-positive, #39d98a)' : 'var(--text-secondary)',
      }}
    >
      {busyEngine === eng.id
        ? (t('voice.loadingModel'))
        : warm
          ? `● ${t('voice.unloadModel')}`
          : (t('voice.loadModel'))}
    </button>
  );
}

/** The padlock: local voices are locked on this licence. */
function lockBadge(t: LocalEngineCardProps['t']): JSX.Element {
  return (
    <span
      title={t('voice.ttsLocalLockedHint')}
      // The warning palette, not --text-muted: a padlock the
      // same grey as the file size is a padlock nobody sees.
      style={{
        display: 'flex', alignItems: 'center', gap: 4,
        fontSize: 11, fontWeight: 600, letterSpacing: 0.2,
        padding: '2px 8px', borderRadius: 999,
        background: 'var(--accent-warning-bg)',
        border: '1px solid var(--accent-warning-border)',
        color: 'var(--accent-warning-text)',
      }}
    >
      <Lock size={11} /> {t('voice.ttsLocalLocked')}
    </span>
  );
}

/** What the card says on the right: coming soon, Windows only, checking, its actions, or download. */
function statusArea(c: CardCtx): JSX.Element {
  const { t, eng, runsHere, ready, statusUnknown, dlPct } = c;
  if (!eng.available) return (
    <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>{t('voice.comingSoon')}</span>
  );
  if (!runsHere && !ready) return (
    <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>{t('voice.windowsOnly')}</span>
  );
  if (statusUnknown && dlPct === null) return (
    // Neither "installed" nor "not installed" — say nothing yet.
    <span style={{ fontSize: 12, color: 'var(--text-secondary)', flexShrink: 0 }}>
      {t('voice.checking')}
    </span>
  );
  if (ready) return readyActions(c);
  return installButton(c);
}

/** A ready engine: use (or the chosen tick), more voices for Piper, stop. */
function readyActions(c: CardCtx): JSX.Element {
  const { t, eng, active, locked, localDl, dlPct, stopBtn, setLocalErr, onPickEngine, onDownload } = c;
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
      {/* An explicit "Use" button. Selecting used to mean clicking the
          card itself — undiscoverable next to a "Test voice" button
          that speaks THIS engine whatever is selected. So testing
          Chatterbox while Piper kept reading aloud looked like one
          engine behaving in two different ways. The chosen card says
          so with a tick instead. */}
      {active ? (
        <span data-testid={`local-engine-${eng.id}-chosen`} style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: 4 }}>
          <Check size={13} aria-hidden />
          <span>{t('voice.active')}</span>
        </span>
      ) : (
        <button
          onClick={(e) => { e.stopPropagation(); setLocalErr(null); onPickEngine(eng.id); }}
          style={{
            fontSize: 12, padding: '5px 12px', borderRadius: 7, cursor: 'pointer',
            background: 'var(--accent-soft)', border: '1px solid var(--accent)', color: 'var(--text-primary)',
          }}
        >
          {t('voice.useEngine')}
        </button>
      )}
      {eng.id === 'piper' && (
        <button
          onClick={(e) => { e.stopPropagation(); onDownload(eng.id); }}
          disabled={localDl !== null}
          title={locked ? (t('voice.ttsLocalLockedHint')) : undefined}
          style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: locked ? 600 : undefined, padding: '5px 10px', borderRadius: 7, cursor: localDl !== null ? 'default' : 'pointer', background: locked ? 'var(--accent-warning-bg)' : 'var(--bg-void, rgba(0,0,0,0.25))', border: `1px solid ${locked ? 'var(--accent-warning-border)' : 'var(--border-subtle)'}`, color: locked ? 'var(--accent-warning-text)' : 'var(--text-secondary)' }}
        >
          {dlPct === null && locked ? <Lock size={11} /> : null}
          {/* The label says what it does; « ↻ voices » left it to the tooltip. */}
          {dlPct !== null ? `${dlPct}%` : t('voice.getMoreVoices')}
        </button>
      )}
      {stopBtn}
    </span>
  );
}

/** An engine not installed: download (with its progress), stop. */
function installButton(c: CardCtx): JSX.Element {
  const { t, eng, locked, localDl, dlPct, dlStage, cancelling, stopBtn, onDownload } = c;
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
      <button
        onClick={(e) => { e.stopPropagation(); onDownload(eng.id); }}
        disabled={localDl !== null}
        // Still clickable when locked: the click is what explains
        // WHY, and a dead button with no reason is worse than the
        // plain one this replaces.
        title={locked ? (t('voice.ttsLocalLockedHint')) : undefined}
        style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, cursor: localDl !== null ? 'default' : 'pointer', fontSize: 12, fontWeight: locked ? 600 : undefined, background: locked ? 'var(--accent-warning-bg)' : 'var(--accent-soft)', border: `1px solid ${locked ? 'var(--accent-warning-border)' : 'var(--accent)'}`, color: locked ? 'var(--accent-warning-text)' : 'var(--text-primary)', flexShrink: 0 }}
      >
        {dlPct !== null ? <Loader2 size={13} className="mnemo-spin" /> : locked ? <Lock size={12} /> : null}
        {dlPct !== null
          ? `${cancelling ? (t('voice.stopping')) : (t('voice.downloading'))} ${dlPct}%${dlStage ? ` · ${dlStage}` : ''}`
          : (t('voice.download'))}
      </button>
      {stopBtn}
    </span>
  );
}

/** A ready engine's voice, test, Piper's browse, its tuning, and the warm-up line. */
function readyBlock(c: CardCtx): JSX.Element {
  const { t, eng, voice, voiceOptions, testingLocal, warming, tuning, onPickVoice, onTest, onBrowse } = c;
  return (
    <div onClick={e => e.stopPropagation()}>
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <CustomSelect
            value={voice}
            onChange={v => onPickVoice(eng.id, v)}
            options={voiceOptions.map(v => ({ value: v.id, label: v.label }))}
          />
        </div>
        <button
          onClick={() => onTest(eng.id)}
          disabled={testingLocal !== null}
          style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, cursor: testingLocal !== null ? 'default' : 'pointer', fontSize: 12, background: 'var(--accent-soft)', border: '1px solid var(--accent)', color: 'var(--text-primary)', flexShrink: 0 }}
        >
          {testingLocal === eng.id ? <Loader2 size={13} className="mnemo-spin" /> : null}
          {t('voice.elevenTest')}
        </button>
      </div>
      {eng.id === 'piper' && (
        <button
          onClick={onBrowse}
          style={{ marginTop: 8, width: '100%', padding: '8px 10px', borderRadius: 8, cursor: 'pointer', fontSize: 12, background: 'var(--bg-surface)', border: '1px dashed var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          {t('voice.piperBrowse')}
        </button>
      )}
      {tuning}
      {warming && testingLocal === eng.id && (
        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>
          {t('voice.engineWarming')}
        </div>
      )}
    </div>
  );
}
