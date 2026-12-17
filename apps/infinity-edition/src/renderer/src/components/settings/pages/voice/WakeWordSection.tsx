// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WakeWordSection — Settings › Voice › Wake word (doc 165).
 *
 * The switch of a microphone that stays open all day, so it carries what the
 * camera's switch carries (doc 106 §6): the state read from main and never
 * assumed, a live test that proves the switch does something (a speech light,
 * then « name heard »), one sentence per refusal, and today's counts. The
 * engine is installed from here, with its size said before the click.
 *
 * Three states, like every data component: reading, unreadable, read.
 *
 * @module settings/pages/voice/WakeWordSection
 */
import { Loader2 } from 'lucide-react';
import { Toggle } from './voiceShared';
import { WAKE_REFRESH_EVENT, type useWakeListenerState } from '../../../../lib/wake/wakeStateStore';
import { SPOKEN_AS_MAX } from '../../../../../../shared/wake/wakeSettingsModel';
import { formatElapsed, type ElapsedUnits } from '../../../../lib/formatElapsed';
import { useWakeSection, type WakeSection } from './useWakeSection';

interface WakeWordSectionProps {
  t: (key: string, vars?: Record<string, string | number>) => string;
}

/** The refusals and failures the section can name; anything else is shown as its code. */
const KNOWN_CODES = new Set([
  'MIC_REFUSED', 'NO_MIC', 'MIC_BUSY', 'MIC_FAILED', 'NO_TRACK_PROCESSOR', 'ENGINE_EXITED', 'ENGINE_UNLOADED',
  'BOOT_TIMEOUT', 'BOOT_FAILED', 'MODEL_LOAD', 'STALE_SCRIPT', 'SPAWN_BLOCKED', 'WAKE_CHECKSUM', 'WAKE_UNPACK',
  'NOT_INSTALLED', 'CONFIGURE_TIMEOUT', 'START_FAILED', 'NOT_RUNNING', 'WRITE_FAILED', 'EXITED',
]);

const muted = { fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 } as const;

export function WakeWordSection({ t }: WakeWordSectionProps) {
  const w = useWakeSection(t);
  const { status, live } = w;

  const units: ElapsedUnits = { s: t('cockpit.unit.s'), m: t('cockpit.unit.m'), h: t('cockpit.unit.h'), d: t('cockpit.unit.d') };
  const codeText = (code: string): string => (KNOWN_CODES.has(code) ? t(`voice.wake.err.${code}`) : code);

  if (status === null) return <WakeReading t={t} readError={w.readError} read={w.read} />;

  const name = status.name;
  const enabled = status.settings.enabled;
  // The listener of THIS window knows what the engine kept the moment it
  // starts; main's status is only re-read on a push. Live wins when it exists.
  const nameMissing = live?.block === 'noName' || (status.configured !== null && status.configured.names.length === 0);
  const missingWords = live?.missing.length ? live.missing : (status.configured?.missing ?? []);
  const showSpelling = nameMissing || status.settings.spokenAs !== '' || missingWords.length > 0;

  return (
    <div data-testid="wake-section" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <p style={muted}>{t('voice.wake.intro', { name })}</p>

      <WakeInstallOrSwitch t={t} w={w} status={status} />

      {status.installed && enabled && (
        <WakeLivePanel t={t} live={live} status={status} name={name} now={w.now} units={units} codeText={codeText} />
      )}

      {status.installed && showSpelling && (
        <WakeSpelling t={t} w={w} status={status} name={name} missingWords={missingWords} />
      )}

      {w.actionError && <p role="alert" style={{ ...muted, color: 'var(--accent-red)' }}>{codeText(w.actionError)}</p>}
    </div>
  );
}

/** Before main has answered: reading, or unreadable with a retry. */
function WakeReading({ t, readError, read }: { t: WakeWordSectionProps['t']; readError: string | null; read: () => void }) {
  return (
    <div data-testid="wake-section">
      {readError ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <p role="alert" style={{ ...muted, color: 'var(--accent-red)' }}>{t('voice.wake.unreadable')} {readError}</p>
          <button type="button" onClick={read} style={{ alignSelf: 'flex-start', fontSize: 11, padding: '4px 10px', borderRadius: 6, cursor: 'pointer' }}>
            {t('voice.wake.retry')}
          </button>
        </div>
      ) : <p style={muted}>{t('voice.wake.reading')}</p>}
    </div>
  );
}

interface WakePartProps { t: WakeWordSectionProps['t']; w: WakeSection; status: WakeStatusDTO }

/** The engine to install (with its progress and Cancel), or the switch once it is there. */
function WakeInstallOrSwitch({ t, w, status }: WakePartProps) {
  const { install } = w;
  const name = status.name;
  const enabled = status.settings.enabled;
  if (status.installed) {
    return (
      <Toggle
        label={t('voice.wake.toggle', { name })}
        sub={t('voice.wake.toggleSub')}
        on={enabled}
        onToggle={() => { void w.save({ ...status.settings, enabled: !enabled }); }}
      />
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <p style={muted}>{t('voice.wake.notInstalled')}</p>
      {install ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Loader2 size={14} className="mnemo-spin" aria-hidden />
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t(`voice.wake.stage.${install.stage}`)} · {install.pct}%</span>
          <button type="button" onClick={() => { window.mnemo.wake.cancelInstall().catch((err: unknown) => w.setActionError(err instanceof Error ? err.message : String(err))); }} style={{ fontSize: 11 }}>
            {t('common.cancel')}
          </button>
        </div>
      ) : (
        <button type="button" data-testid="wake-install" onClick={() => { void w.runInstall(); }}
          style={{ alignSelf: 'flex-start', padding: '6px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12 }}>
          {t('voice.wake.install')}
        </button>
      )}
    </div>
  );
}

interface WakeLivePanelProps {
  t: WakeWordSectionProps['t'];
  live: ReturnType<typeof useWakeListenerState>;
  status: WakeStatusDTO;
  name: string;
  now: number;
  units: ElapsedUnits;
  codeText: (code: string) => string;
}

/** The live test: what the listener does, the speech light, the last wake, today's counts. */
function WakeLivePanel({ t, live, status, name, now, units, codeText }: WakeLivePanelProps) {
  return (
    <div data-testid="wake-live" style={{ padding: '10px 14px', borderRadius: 8, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <LiveLine t={t} live={live} name={name} codeText={codeText} />
      {/* No listener in this window: main's own last error is the one diagnosis left. */}
      {!live && status.lastError && <p role="alert" style={{ ...muted, color: 'var(--accent-red)' }}>{status.lastError}</p>}
      {live?.phase === 'listening' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-secondary)' }}>
          <span aria-hidden style={{
            width: 10, height: 10, borderRadius: '50%',
            background: live.speech ? 'var(--accent-green)' : 'var(--border-subtle)',
          }} />
          {live.speech ? t('voice.wake.speechOn') : t('voice.wake.speechOff')}
        </div>
      )}
      {live?.lastWake && (
        <p style={muted}>
          {t(`voice.wake.last.${live.lastWake.outcome}`)} · {t('voice.wake.ago', { elapsed: formatElapsed(now - live.lastWake.at, units) })}
        </p>
      )}
      <p style={muted}>
        {t('voice.wake.today', { wakes: status.today.wakes, confirmed: status.today.confirmed, falseWakes: status.today.falseWakes })}
      </p>
      {live?.phase === 'failed' && (
        <button type="button" onClick={() => window.dispatchEvent(new Event(WAKE_REFRESH_EVENT))}
          style={{ alignSelf: 'flex-start', fontSize: 11, padding: '4px 10px', borderRadius: 6, cursor: 'pointer' }}>
          {t('voice.wake.retry')}
        </button>
      )}
    </div>
  );
}

/** How the name is spelled for the engine, committed on blur, and the words it lacks. */
function WakeSpelling({ t, w, status, name, missingWords }: WakePartProps & { name: string; missingWords: string[] }) {
  const { spelling, setSpelling } = w;
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t('voice.wake.spelling', { name })}</span>
      <input
        type="text" value={spelling} maxLength={SPOKEN_AS_MAX}
        placeholder={t('voice.wake.spellingPlaceholder')}
        onChange={(e) => setSpelling(e.target.value)}
        // Committed when the typing ends, never per key: each save rebuilds the grammar.
        onBlur={() => { if (spelling.trim() !== status.settings.spokenAs) void w.save({ ...status.settings, spokenAs: spelling }); }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'var(--bg-input, var(--bg-surface))', color: 'var(--text-primary)' }}
      />
      {missingWords.length > 0 && (
        <span style={muted}>{t('voice.wake.missing', { words: missingWords.join(', ') })}</span>
      )}
    </label>
  );
}

/** One sentence: what the listener is doing, or the first thing in its way. */
function LiveLine({ t, live, name, codeText }: {
  t: WakeWordSectionProps['t'];
  live: ReturnType<typeof useWakeListenerState>;
  name: string;
  codeText: (code: string) => string;
}) {
  // 🎭 No listener in this window (Settings opened on another display): say so,
  // never draw a speech light this page cannot measure.
  if (!live) return <p style={muted}>{t('voice.wake.noListenerHere')}</p>;
  if (live.phase === 'failed') return <p role="alert" style={{ ...muted, color: 'var(--accent-red)' }}>{codeText(live.error ?? 'MIC_FAILED')}</p>;
  if (live.phase === 'listening') return <p style={{ ...muted, color: 'var(--text-secondary)' }}>{t('voice.wake.listening', { name: live.names?.join(' / ') ?? name })}</p>;
  if (live.phase === 'confirming') return <p style={muted}>{t('voice.wake.confirming')}</p>;
  if (live.phase === 'starting' || live.block === 'pending') return <p style={muted}>{t('voice.wake.starting')}</p>;
  if (live.block) return <p style={muted}>{t(`voice.wake.block.${live.block}`, { name })}</p>;
  return <p style={muted}>{t('voice.wake.starting')}</p>;
}
