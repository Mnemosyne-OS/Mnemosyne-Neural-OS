// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceCloneControls — the voice-sample controls: record / stop, import from a
 * file, the script to read while recording, and what is on disk. Stateless:
 * the recorder itself lives in LocalTtsSection, because ONE sample is shared
 * by every cloning engine.
 *
 * 2026-11-14 (voix-clone-cache): drawn ONCE by LocalTtsSection, whatever
 * engine reads aloud, instead of under each installed cloning engine's card.
 *
 * @module settings/pages/voice/VoiceCloneControls
 */
import { Mic, Square, FolderOpen, ChevronRight } from 'lucide-react';
import { openSettingsAt } from '../../../../lib/settingsDeepLink';
import { CLONE_MAX_SECONDS, CLONE_MIN_SECONDS } from './localTtsModel';

interface VoiceCloneControlsProps {
  t: (key: string) => string;
  lang?: string;
  engineId: string;
  /** What is capturing (this block's id, or the file-import marker), null when nothing. */
  recordingFor: string | null;
  savingClone: boolean;
  recSecs: number;
  /**
   * The sample on disk; `null` = main said there is none; `undefined` = not
   * read yet. Only `null` may be shown as « No voice recorded ».
   */
  voiceSample: { at: string; seconds: number } | null | undefined;
  /** Nothing could read the sample: said as such, never as « none ». */
  sampleUnreadable?: boolean;
  onToggleRecord: (engine: string) => void;
  onPickFile: () => void;
}

export function VoiceCloneControls({
  t, lang, engineId, recordingFor, savingClone, recSecs, voiceSample, sampleUnreadable = false, onToggleRecord, onPickFile,
}: VoiceCloneControlsProps) {
  const mine = recordingFor === engineId;      // THIS block is recording
  const busy = recordingFor !== null;        // a recording or a file import runs
  /**
   * The sample is not known yet: recording or importing would write over a
   * file nobody has looked at, so both wait (review 2026-11-14).
   */
  const unread = voiceSample === undefined;
  /** 🎭 Read off the file on disk, like the line above it. */
  const short = !!voiceSample && voiceSample.seconds < CLONE_MIN_SECONDS;
  return (
    <>
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button
          data-testid="clone-record"
          onClick={() => onToggleRecord(engineId)}
          disabled={savingClone || (busy && !mine) || (unread && !mine)}
          style={{ flex: 1, padding: '8px 10px', borderRadius: 8, cursor: (busy || unread) && !mine ? 'default' : 'pointer', fontSize: 12, background: mine ? 'var(--accent-danger-bg)' : 'var(--bg-surface)', border: `1px solid ${mine ? 'var(--accent-danger-hover)' : 'var(--border-subtle)'}`, color: 'var(--text-primary)', opacity: (busy || unread) && !mine ? 0.5 : 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
        >
          {savingClone
            ? <>{t('voice.cloneSaving')}</>
            : mine
              ? <><Square size={11} /> {`${recSecs}s / ${CLONE_MAX_SECONDS}s · ${t('voice.cloneStop')}`}</>
              : <><Mic size={12} /> {voiceSample ? (t('voice.cloneRedo')) : (t('voice.clone'))}</>}
        </button>
        <button
          data-testid="clone-import"
          onClick={onPickFile}
          disabled={busy || savingClone || unread}
          style={{ flex: 1, padding: '8px 10px', borderRadius: 8, cursor: busy || unread ? 'default' : 'pointer', fontSize: 12, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', opacity: busy || unread ? 0.5 : 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
        >
          <FolderOpen size={12} /> {t('voice.cloneFromFile')}
        </button>
      </div>
      {/* 🚨 Something to READ, while the microphone is open.
          The card asked for "a few sentences read aloud" and
          handed over nothing, so the gesture was: improvise
          out loud, alone, for up to a minute. Field report:
          « y a des textes à lire pour calibrer, je sais pas
          comment ». Shown only while THIS card is recording —
          it is the one moment it is needed, and printed the
          rest of the time it is four sentences of clutter on
          every cloning engine. */}
      {mine && (
        <div
          data-testid="clone-script"
          style={{
            marginTop: 8, padding: '8px 10px', borderRadius: 8,
            border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
          }}
        >
          {/* The how-to (« read this, 15 to 60 s ») heads the text: it is
              only needed while the microphone is open. */}
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 4 }}>
            {t('voice.cloneHint')}
          </div>
          {t('voice.cloneScript').split('\n').map(sentence => (
            <div key={sentence} style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--text-primary)' }}>
              {sentence}
            </div>
          ))}
        </div>
      )}
      {/* What is ON DISK, with its date. "It worked" has to be
          something the user can read, not something they infer
          from a button flipping back. --text-muted is decorative:
          this line is informative, so it takes a real colour. */}
      {/* 2026-11-14 (voix-texte-10px): every line of this block is read before
          or after recording a voice, so none is under 12 px any more. */}
      <div data-testid="clone-sample-line" style={{ fontSize: 12, marginTop: 6, color: voiceSample ? 'var(--accent)' : 'var(--text-secondary)' }}>
        {voiceSample
          ? `✓ ${t('voice.cloneSaved')} · ${voiceSample.seconds}s · ${new Date(voiceSample.at).toLocaleString(lang)}`
          : voiceSample === null
            ? t('voice.cloneNone')
            : sampleUnreadable ? t('voice.statusUnknown') : t('voice.checking')}
      </div>
      {/* 🎭 A four-second sample was reported exactly like a
          forty-second one. The tick stays true — it IS saved —
          and the length it was saved at is now said out loud. */}
      {short && (
        <div data-testid="clone-short" style={{ fontSize: 12, marginTop: 3, color: 'var(--text-secondary)' }}>
          {t('voice.cloneShort').replace('{s}', String(voiceSample?.seconds ?? 0))}
        </div>
      )}
      {/* 🚨 What the recording IS, and where it will be heard.
          Nothing said either, so the answer to "what did that
          create" was a tick and a date. */}
      {/* One sample for all of them rides in the tooltip: the line itself
          already says « the cloning engines », plural. */}
      <div title={t('voice.cloneShared')} style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6, lineHeight: 1.45 }}>
        {t('voice.cloneWhat')}
      </div>
      {/* ⚖️ The neighbour it is confused with: recognising who speaks (the
          recorder, the orb) uses another recording, the one of the « My voice »
          tab. 2026-11-14 (voix-phrase-perimee): this line said the sample
          also verified the speaker and that « My voice » was in the Recorder;
          neither is true since 2026-10-23 (enrolment moved to that tab, and
          only the engines that speak read this file). The tab is named by
          its own label, so a rename keeps the line true. */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)', marginTop: 4, lineHeight: 1.45 }}>
        {t('voice.cloneAlsoUsed')}
        <button
          type="button"
          onClick={() => openSettingsAt({ page: 'voice', tab: 'voiceprint' })}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 10px', borderRadius: 6, cursor: 'pointer',
            fontSize: 12, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
          }}
        >
          {t('voice.tab.voiceprint')}
          <ChevronRight size={13} aria-hidden />
        </button>
      </div>
    </>
  );
}
