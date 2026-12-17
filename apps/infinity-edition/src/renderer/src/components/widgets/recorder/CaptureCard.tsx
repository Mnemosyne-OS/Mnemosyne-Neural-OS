// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CaptureCard — the top of the Recorder: record, the other side, import
 * (doc 112 §14).
 *
 * At rest it is one row of controls. While recording it grows the two level
 * bars, the clock and the live view — the things that prove a capture runs.
 *
 * What must stay said (doc 112 §4): the other participants are recorded and
 * nothing tells them, and when the other side is NOT captured, why. Both are
 * one line now, never a paragraph.
 *
 * ## Two modes (doc 249 §6)
 *
 * Two tiles above the button choose what the next recording is: a
 * conversation, or a music take (the computer's sound alone). The tiles are
 * drawn only at rest: a recording keeps the kind it started with.
 *
 * 🚨 In music mode nothing here speaks of a microphone, because none is
 * opened: no « you » meter, no headset notice, no live transcript, no import,
 * no voice button. One meter (the sound), the clock, and one line that says
 * what is being captured and in which format, or why nothing can be.
 *
 * @module widgets/recorder/CaptureCard
 */
import { Suspense, useRef, useState, type MutableRefObject } from 'react';
import {
  AlertTriangle, FilePlus2, FolderPlus, Info, MessagesSquare, Music, Square, Upload, UserCheck, Volume2, VolumeX,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { elapsedMs, formatDuration, levelToBar, type RecorderMode } from './recorderModel';
import VoiceWave from './VoiceWave';
import { stop as stopSessionPlayer } from './sessionPlayer';
import type { UseRecorder } from './useRecorder';

/** « Suivre en direct » (doc 154 lot 9): only while recording, so its own chunk. */
const LiveToggle = lazyWithRetry(() => import('./LiveToggle'), { name: 'LiveToggle' });

type T = ReturnType<typeof useI18n>['t'];

interface Props {
  r: UseRecorder;
  now: number;
  /** What the system-audio line says right now; `warn` = a refusal with a reason. */
  sysLine: { text: string; warn: boolean };
  importBusy: boolean;
  onBrowseFiles: () => void;
  onBrowseFolder: () => void;
  /** The voice button: null while the voice status is still being read. */
  voice: { ready: boolean; samples: number } | null;
  onOpenVoice: () => void;
}

function Meter({ label, rms, live, testId }: { label: string; rms: number; live: boolean; testId: string }) {
  const pct = Math.round(levelToBar(rms) * 100);
  return (
    <>
      <span className="rec-meter-label">{label}</span>
      <div className="rec-meter">
        <div className="rec-meter-fill" data-testid={testId} style={{ width: `${live ? pct : 0}%` }} />
      </div>
    </>
  );
}

const MODES: [RecorderMode, typeof Music, string][] = [
  ['conversation', MessagesSquare, 'recorder.mode.conversation'],
  ['music', Music, 'recorder.mode.music'],
];

/** The choice is made BEFORE recording, and only then. */
function ModeTiles({ r, t }: { r: UseRecorder; t: T }) {
  return (
    <div className="rec-modes" role="radiogroup" aria-label={t('recorder.mode.label')}>
      {MODES.map(([m, Icon, key]) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={r.mode === m}
          className={`rec-glass rec-mode${r.mode === m ? ' rec-mode-chosen' : ''}`}
          data-testid={`mode-${m}`}
          disabled={r.busy}
          onClick={() => r.setMode(m)}
        >
          <Icon size={15} aria-hidden /> <span>{t(key)}</span>
        </button>
      ))}
    </div>
  );
}

function RecordButton({ r, running, cannotStart, t }: { r: UseRecorder; running: boolean; cannotStart: boolean; t: T }) {
  return (
    <button
      type="button"
      className={`rec-glass rec-record${running ? ' rec-danger' : ''}`}
      onClick={() => {
        if (running) { void r.stop(); return; }
        // The other side is recorded from the speakers: what plays now would be recorded.
        stopSessionPlayer();
        void r.start();
      }}
      disabled={r.busy || cannotStart}
      aria-pressed={running}
      data-testid="recorder-toggle"
      style={{ cursor: r.busy ? 'wait' : undefined }}
    >
      {running ? <Square size={13} /> : <span className="rec-record-dot" aria-hidden />}
      {running ? t('recorder.stop') : t('recorder.start')}
    </button>
  );
}

function SpeakersToggle({ r, speakersOn, t }: { r: UseRecorder; speakersOn: boolean; t: T }) {
  return (
    <button
      type="button"
      className={`rec-glass rec-icon-btn${speakersOn ? ' rec-chosen' : ''}`}
      aria-pressed={speakersOn}
      aria-label={t('recorder.captureSystemAudio')}
      title={t('recorder.captureSystemAudio')}
      data-testid="speakers-toggle"
      onClick={() => r.setWantSystemAudio(!r.wantSystemAudio)}
    >
      {speakersOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
    </button>
  );
}

interface ImportMenuProps {
  open: boolean;
  setOpen: (next: boolean | ((o: boolean) => boolean)) => void;
  busy: boolean;
  menuRef: MutableRefObject<HTMLDivElement | null>;
  triggerRef: MutableRefObject<HTMLButtonElement | null>;
  onBrowseFiles: () => void;
  onBrowseFolder: () => void;
  t: T;
}

/** Importing is for conversations: a file is decoded to be transcribed. */
function ImportMenu({ open, setOpen, busy, menuRef, triggerRef, onBrowseFiles, onBrowseFolder, t }: ImportMenuProps) {
  return (
    <div className="rec-menu-anchor">
      <button
        ref={triggerRef}
        type="button"
        className="rec-glass"
        data-testid="import-open"
        disabled={busy}
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
      >
        <Upload size={14} /> {t('recorder.ui.import')}
      </button>
      {open && (
        <div ref={menuRef} className="rec-menu rec-glass" role="menu">
          <button type="button" role="menuitem" className="rec-menu-item" data-testid="import-files"
            onClick={() => { setOpen(false); onBrowseFiles(); }}>
            <FilePlus2 size={13} /> {t('recorder.ui.importFiles')}
          </button>
          {/* A folder is its own dialog: Windows cannot offer files and folders in one. */}
          <button type="button" role="menuitem" className="rec-menu-item" data-testid="import-folder"
            onClick={() => { setOpen(false); onBrowseFolder(); }}>
            <FolderPlus size={13} /> {t('recorder.importFolder')}
          </button>
        </div>
      )}
    </div>
  );
}

function VoiceButton({ voice, onOpenVoice, t }: { voice: { ready: boolean; samples: number }; onOpenVoice: () => void; t: T }) {
  return (
    <button
      type="button"
      className={`rec-glass rec-icon-btn${voice.ready ? '' : ' rec-primary'}`}
      data-testid="open-voiceprint"
      aria-label={voice.ready ? t('voiceprint.open') : t('voiceprint.onboard', { n: String(voice.samples) })}
      title={voice.ready ? t('voiceprint.open') : t('voiceprint.onboard', { n: String(voice.samples) })}
      onClick={onOpenVoice}
    >
      <UserCheck size={15} />
    </button>
  );
}

/** The voice, live: the loudest of what is captured right now. The
 *  other side counts only once its stream is really flowing. There is
 *  nothing to PLAY here, the file is still being written. */
function LiveStage({ r, music }: { r: UseRecorder; music: boolean }) {
  return (
    <div className="rec-live-stage" data-testid="live-wave">
      <VoiceWave
        getLevel={() => levelToBar(music
          ? (r.systemAudioLive ? r.levels.mix ?? 0 : 0)
          : Math.max(r.levels.me, r.systemAudioLive ? r.levels.them : 0))}
        active
        width={420}
        height={56}
        className="rec-live-wave"
      />
    </div>
  );
}

/** The system-audio line: always while recording (it proves what is
 *  captured), and at rest only when it carries a refusal. In music mode
 *  it is always drawn: it is the one line that says what this mode
 *  records, or why it cannot. */
function SystemAudioLine({ sysLine }: { sysLine: { text: string; warn: boolean } }) {
  return (
    <div className={`rec-line${sysLine.warn ? ' rec-line-warn' : ''}`}>
      {sysLine.warn && <AlertTriangle size={12} />}
      <span data-testid="system-audio-line">{sysLine.text}</span>
    </div>
  );
}

/** What the card shows, decided once from the recorder's state. */
function cardView(r: UseRecorder) {
  const running = r.active !== null;
  const speakersOn = r.wantSystemAudio && r.caps?.systemAudio === true;
  /** What this card is showing: the recording in flight's kind, else the tile chosen. */
  const music = (running ? r.activeKind : r.mode) === 'music';
  /** A music take needs the system audio: asking (caps null) and cannot both keep the button off. */
  const cannotStart = music && !running && r.caps?.systemAudio !== true;
  return { running, speakersOn, music, cannotStart };
}

export default function CaptureCard({
  r, now, sysLine, importBusy, onBrowseFiles, onBrowseFolder, voice, onOpenVoice,
}: Props) {
  const { t } = useI18n();
  const running = r.active !== null;
  const [importOpen, setImportOpen] = useState(false);
  const importRef = useRef<HTMLDivElement | null>(null);
  const importTrigger = useRef<HTMLButtonElement | null>(null);
  useDismissOnOutside(importOpen, () => setImportOpen(false), [importRef, importTrigger]);

  const { speakersOn, music, cannotStart } = cardView(r);
  const conversation = !music;

  return (
    <section className={`rec-card rec-glass${running ? ' rec-recording' : ''}`} aria-label={t('recorder.widgetTitle')}>
      {!running && <ModeTiles r={r} t={t} />}

      <div className="rec-capture-head">
        <RecordButton r={r} running={running} cannotStart={cannotStart} t={t} />

        {running && (
          <span className="rec-clock" data-testid="recorder-elapsed">
            <span className="rec-record-dot" aria-hidden style={{ display: 'inline-block', marginRight: 8 }} />
            {formatDuration(elapsedMs(r.active?.startedAt, now))}
          </span>
        )}

        <span className="rec-spacer" />

        {/* Asking for the other side is a choice, offered only on a machine
            that can honour it: a toggle that does nothing is a lie. */}
        {conversation && r.caps?.systemAudio && !running && <SpeakersToggle r={r} speakersOn={speakersOn} t={t} />}

        {conversation && (
          <ImportMenu
            open={importOpen} setOpen={setImportOpen} busy={importBusy} menuRef={importRef} triggerRef={importTrigger}
            onBrowseFiles={onBrowseFiles} onBrowseFolder={onBrowseFolder} t={t}
          />
        )}

        {conversation && voice && <VoiceButton voice={voice} onOpenVoice={onOpenVoice} t={t} />}
      </div>

      {running && <LiveStage r={r} music={music} />}

      {running && conversation && (
        <div className="rec-meters">
          <Meter label={t('recorder.trackMe')} rms={r.levels.me} live testId={`level-${t('recorder.trackMe')}`} />
          <Meter label={t('recorder.trackThem')} rms={r.levels.them} live={r.systemAudioLive} testId={`level-${t('recorder.trackThem')}`} />
        </div>
      )}
      {/* A music take has ONE level: the computer's sound. No microphone meter,
          because no microphone is open. */}
      {running && music && (
        <div className="rec-meters">
          <Meter label={t('recorder.music.level')} rms={r.levels.mix ?? 0} live={r.systemAudioLive} testId="level-mix" />
        </div>
      )}

      {(running || sysLine.warn || music) && <SystemAudioLine sysLine={sysLine} />}

      {/* 🚨 Never for a music take: the live view is a Whisper transcription. */}
      {running && conversation && r.active && (
        <ErrorBoundary fallbackLabel="LiveToggle" surface="recorder:LiveToggle">
          <Suspense fallback={null}>
            <LiveToggle sessionId={r.active.id} />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* 🚨 MEASURED (doc 112 §2): with the speakers on, the room's audio lands
          on « you ». Said only when the other side is captured. */}
      {conversation && speakersOn && (
        <div className="rec-line" data-testid="headset-notice">
          <Info size={12} /> {t('recorder.headsetNotice')}
        </div>
      )}
      {/* ⚖️ Doc 112 §4: the one true thing, ALWAYS said, one line, in both
          modes. A music take records whatever the machine plays: started during
          a call, that is the other side of the call. (The line about the rights
          on somebody else's music is another matter, said at export in the
          cartridge, doc 249 §8.) */}
      <div className="rec-line" data-testid="consent-notice">
        <Info size={12} /> {t('recorder.consentNotice')}
      </div>
    </section>
  );
}
