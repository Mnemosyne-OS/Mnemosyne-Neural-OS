// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceprintPanel — the enrolled voice of whoever owns this machine.
 *
 * Deliberately terse. An earlier version explained every decision on screen and
 * read as a lecture; the rules did not change, the paragraphs went. What is
 * left says the STATE and offers the action.
 *
 * 🚨 Terse turned into cryptic, and the whole screen was rewritten on
 * 2026-09-17. Field report: « refais tout le texte de ce widget, on comprend
 * rien », « code avant d'ajouter une voix ? quoi ? », « ajouter ta voix, bah
 * dis enregistrer échantillon ». Three things were wrong and only the third is
 * about wording. A title named a mechanism (`Code avant d'ajouter une voix`)
 * instead of saying what the option does. Two unrelated facts shared one line
 * (`0 échantillons sur 3. Rien n'est étiqueté`), and the second meant nothing
 * to the person reading it. And the setup for the code had no way OUT: once it
 * was open it held the panel. Every string now has a subject and a verb, one
 * idea per sentence — the `redaction` skill's Rule 0.
 *
 * What it shows:
 *
 *  - the model: installed, installing (with its bytes), paused, or absent;
 *  - the calibration: the floor, or which of the two gaps is in the way;
 *  - the samples, the near misses, the optional code, and starting over.
 *
 * 🚨 No vector ever arrives here. This panel sees dates, labels and scores.
 *
 * @module widgets/recorder/VoiceprintPanel
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle, Check, Download, Loader2, Mic, Pause, Trash2, UserCheck,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { humanBytes } from '../../../lib/humanBytes';
import QrCode from '../../ui/QrCode';
import CalibrateDialog from './CalibrateDialog';
import { VOICEPRINT_CHANGED_EVENT } from './recorderModel';

interface Props {
  /**
   * Recordings, so the person can enrol from one they made. Omitted (Settings
   * › Voice › Ma voix, the panel's one home since 2026-10-23), the panel asks
   * main for them itself.
   */
  sessions?: RecordingSession[];
}

/** Tells the recorder's « Ma voix » button that its count is stale. */
function announceChange(): void {
  window.dispatchEvent(new CustomEvent(VOICEPRINT_CHANGED_EVENT));
}

const CARD: React.CSSProperties = {
  border: '1px solid var(--border-subtle)', borderRadius: 8, padding: 10,
  display: 'flex', flexDirection: 'column', gap: 8,
};

const BTN: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 6,
  fontSize: 11, cursor: 'pointer', border: '1px solid var(--border-subtle)',
  background: 'var(--bg-surface)', color: 'var(--text-primary)',
};

const INPUT: React.CSSProperties = {
  fontSize: 11, padding: '4px 6px', borderRadius: 6, background: 'var(--bg-surface)',
  color: 'var(--text-primary)', border: '1px solid var(--border-subtle)',
};

function when(iso: string, lang: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(lang, { day: '2-digit', month: 'short' });
}

type T = ReturnType<typeof useI18n>['t'];
type Result = { success: boolean; error?: string };
type Act = (name: string, fn: () => Promise<Result>) => Promise<boolean>;
type Guarded = (id: string, run: (code: string) => Promise<Result>) => void;
type Confirm = 'forget' | 'model' | null;
type SetupPending = { secret: string; uri: string; recoveryCodes: string[] };
type CodePromptAt = (id: string) => ReactNode;

/**
 * The code prompt, drawn inside the card whose button asked for it.
 *
 * 🎭 The count of recovery codes appears HERE, once somebody has said they
 * cannot reach their phone. Standing on screen it was an answer to a question
 * nobody had asked.
 */
function CodePrompt({ useRecovery, code, setCode, busy, submitCode, setPending, setUseRecovery, recoveryLeft, t }: {
  useRecovery: boolean; code: string; setCode: (v: string) => void; busy: string | null; submitCode: () => void;
  setPending: (v: null) => void; setUseRecovery: (v: boolean) => void; recoveryLeft: number | undefined; t: T;
}) {
  return (
    <div
      data-testid="voiceprint-code-prompt"
      style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}
    >
      <span style={{ fontSize: 11 }}>
        {t(useRecovery ? 'voiceprint.codeRecovery' : 'voiceprint.codeAsk')}
      </span>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          autoFocus
          data-testid="voiceprint-code-input"
          value={code}
          onChange={e => setCode(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') submitCode();
            if (e.key === 'Escape') { setPending(null); setCode(''); }
          }}
          inputMode={useRecovery ? 'text' : 'numeric'}
          placeholder={useRecovery ? 'XXXX-XXXX' : '000000'}
          aria-label={t('voiceprint.codeLabel')}
          style={{ ...INPUT, width: useRecovery ? 120 : 80, fontFamily: 'var(--font-mono)' }}
        />
        <button
          type="button"
          data-testid="voiceprint-code-go"
          disabled={busy !== null || !code.trim()}
          onClick={submitCode}
          style={{ ...BTN, opacity: code.trim() ? 1 : 0.5 }}
        >{t('voiceprint.guardConfirm')}</button>
        <button
          type="button"
          onClick={() => { setPending(null); setCode(''); }}
          style={{ ...BTN, border: 'none', background: 'none', color: 'var(--text-muted)' }}
        >{t('voiceprint.cancel')}</button>
      </div>
      {useRecovery ? (
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
          {t('voiceprint.recoveryLeft', { n: String(recoveryLeft ?? 0) })}
        </span>
      ) : (
        <button
          type="button"
          data-testid="voiceprint-no-phone"
          onClick={() => { setUseRecovery(true); setCode(''); }}
          style={{
            alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0,
            fontSize: 10, color: 'var(--text-muted)', cursor: 'pointer',
            textDecoration: 'underline',
          }}
        >{t('voiceprint.codeNoPhone')}</button>
      )}
    </div>
  );
}

/** The model, as a STATE line rather than a paragraph. */
function ModelCard({ status, dl, running, confirm, setConfirm, busy, act, t }: {
  status: VoiceprintStatus; dl: VoiceprintStatus['download']; running: boolean; confirm: Confirm;
  setConfirm: (v: Confirm) => void; busy: string | null; act: Act; t: T;
}) {
  return (
    <div
      data-testid="voiceprint-model"
      style={{ ...CARD, flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
    >
      <span style={{ fontSize: 12, flex: 1, minWidth: 140 }}>
        {t('voiceprint.modelName')}
        <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', fontSize: 10 }}>
          {' · '}
          {dl && !status.modelReady
            // 🎭 Bytes, from the file on disk. A percentage on a total the
            // server never reported would be a number nobody measured.
            ? `${humanBytes(dl.have)} / ${humanBytes(dl.total || status.modelBytes)}`
            : humanBytes(status.modelBytes)}
        </span>
      </span>

      {status.modelReady ? (
        <>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('voiceprint.installed')}</span>
          {confirm === 'model' ? (
            <>
              <button
                type="button" style={{ ...BTN, color: 'var(--accent-danger)' }}
                onClick={() => void act('deleteModel', async () => {
                  const r = await window.mnemo.voiceprint.deleteModel();
                  if (r.success) setConfirm(null);
                  return r;
                })}
              >{t('voiceprint.deleteYes')}</button>
              <button
                type="button" onClick={() => setConfirm(null)}
                style={{ ...BTN, border: 'none', background: 'none', color: 'var(--text-muted)' }}
              >{t('voiceprint.cancel')}</button>
            </>
          ) : (
            <button
              type="button" data-testid="voiceprint-delete-model"
              onClick={() => setConfirm('model')} style={BTN}
            >
              <Trash2 size={12} /> {t('voiceprint.deleteModel')}
            </button>
          )}
        </>
      ) : running ? (
        <button
          type="button" data-testid="voiceprint-pause"
          disabled={busy !== null}
          onClick={() => void window.mnemo.voiceprint.pauseDownload()}
          style={BTN}
        >
          <Pause size={12} /> {t('voiceprint.pause')}
        </button>
      ) : (
        <>
          <button
            type="button" data-testid="voiceprint-install"
            disabled={busy !== null}
            onClick={() => void act('model', () => window.mnemo.voiceprint.downloadModel())}
            style={BTN}
          >
            <Download size={12} />
            {/* 🎭 "Resume" only when there are bytes to resume FROM. */}
            {dl && dl.have > 0 ? t('voiceprint.resume') : t('voiceprint.install')}
          </button>
          {dl && dl.have > 0 && (
            <button
              type="button" style={{ ...BTN, border: 'none', background: 'none', color: 'var(--text-muted)' }}
              onClick={() => void act('deleteModel', () => window.mnemo.voiceprint.deleteModel())}
            >{t('voiceprint.discard')}</button>
          )}
        </>
      )}

      {/* The bar only exists while something is moving toward a known end. */}
      {dl && !status.modelReady && (dl.total > 0) && (
        <div style={{
          width: '100%', height: 3, borderRadius: 2, overflow: 'hidden',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
        }}>
          <div
            data-testid="voiceprint-bar"
            style={{
              width: `${Math.min(100, Math.round((dl.have / dl.total) * 100))}%`,
              height: '100%', background: 'var(--accent)',
              opacity: running ? 1 : 0.4, transition: 'width 300ms linear',
            }}
          />
        </div>
      )}
    </div>
  );
}

/** What the machine can and cannot say yet. */
function CalibrationCard({ cal, t }: { cal: VoiceprintStatus['calibration'] | undefined; t: T }) {
  return (
    <div style={{ ...CARD, flexDirection: 'row', alignItems: 'center', gap: 6 }}
      data-testid="voiceprint-calibration">
      {cal?.measured ? (
        <>
          <UserCheck size={13} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <span style={{ fontSize: 12 }}>{t('voiceprint.calibrated', {
            samples: String(cal.samples), days: String(cal.days),
          })}</span>
          {/* 🎭 The number is SHOWN: it was measured on this person, and a
              threshold nobody can see is one nobody can argue with.
              🎭 And only when there IS one: `measured` and `floor` are two
              fields of the wire type, so nothing but this check proves the
              number exists. Absent, the line simply carries no figure —
              never a `!` that would print `undefined.toFixed` as a crash,
              and never a 0 nobody measured. */}
          {cal.floor !== null && (
            <span style={{
              marginLeft: 'auto', fontSize: 10, color: 'var(--text-muted)',
              fontFamily: 'var(--font-mono)',
            }}>
              {t('voiceprint.floor')} {cal.floor.toFixed(2)}
            </span>
          )}
        </>
      ) : (
        <>
          <AlertTriangle size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          {/* 🚨 Two gaps, two different next steps — never one sentence. */}
          {/* One sentence, and it names the next step. The line used to
              carry a second one about nothing being labelled, which is
              true, unrelated, and meaningless to the person reading. */}
          <span style={{ fontSize: 12 }}>
            {cal?.gap === 'one-day-only'
              ? t('voiceprint.gapOneDay')
              : t('voiceprint.gapTooFew', { samples: String(cal?.samples ?? 0) })}
          </span>
        </>
      )}
    </div>
  );
}

/** Adding a voice: by reading now, or out of a recording. */
function AddVoiceCard({
  status, busy, guarded, setCalibrating, label, setLabel, micSessions, pickedSession, setPickedSession, lang, codePrompt, t,
}: {
  status: VoiceprintStatus; busy: string | null; guarded: Guarded; setCalibrating: (v: { code?: string }) => void;
  label: string; setLabel: (v: string) => void; micSessions: RecordingSession[]; pickedSession: string;
  setPickedSession: (v: string) => void; lang: string; codePrompt: CodePromptAt; t: T;
}) {
  return (
    <div style={CARD}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <strong style={{ fontSize: 12 }}>{t('voiceprint.addTitle')}</strong>
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{t('voiceprint.addHelp')}</span>
      </div>

      {/* 🚨 The gesture people came for: read a few sentences, now. The
          panel could only take thirty seconds out of a recording somebody
          had already made — « je veux pas récupérer un enregistrement, je
          veux calibrer ma voix ». The note goes with it, so the field sits
          beside the button. */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          data-testid="voiceprint-calibrate"
          disabled={busy !== null || !status.modelReady}
          onClick={() => {
            // The code is asked BEFORE the reading, never after it — and
            // CHECKED then too: a TOTP code typed now is stale by the time
            // thirty seconds of reading reach main, so what travels with
            // the reading is a one-use pass (verifier pass, 2026-09-25).
            if (status.guardActive) {
              guarded('calibrate', async (typed) => {
                const res = await window.mnemo.voiceprint.guardPass(typed);
                if (!res.success || !res.data) return { success: false, error: res.error ?? 'CODE_REFUSED' };
                setCalibrating({ code: res.data.pass });
                return { success: true };
              });
              return;
            }
            setCalibrating({});
          }}
          style={{
            ...BTN, fontWeight: 600,
            opacity: status.modelReady ? 1 : 0.5,
            cursor: status.modelReady ? 'pointer' : 'default',
          }}
        >
          <Mic size={13} strokeWidth={1.7} /> {t('voiceprint.calibrateOpen')}
        </button>
        <input
          value={label}
          onChange={e => setLabel(e.target.value)}
          placeholder={t('voiceprint.labelPlaceholder')}
          style={{ ...INPUT, flex: 1, minWidth: 110 }}
        />
      </div>
      {codePrompt('calibrate')}

      <span style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
        {t('voiceprint.fromRecording')}
      </span>
      {micSessions.length === 0 ? (
        // 🎭 Not a disabled button: nothing is WRONG, there is simply no
        // microphone recording on this machine yet.
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          {t('voiceprint.noMicRecording')}
        </span>
      ) : (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            aria-label={t('voiceprint.pickRecording')}
            value={pickedSession}
            onChange={e => setPickedSession(e.target.value)}
            style={{ ...INPUT, maxWidth: 200, color: 'var(--text-secondary)' }}
          >
            <option value="">{t('voiceprint.pickRecording')}</option>
            {micSessions.map(s => (
              <option key={s.id} value={s.id}>{s.label || when(s.startedAt, lang)}</option>
            ))}
          </select>
          <button
            type="button"
            data-testid="voiceprint-enrol"
            disabled={!pickedSession || busy !== null || !status.modelReady}
            onClick={() => guarded('enrol', async (typed) => {
              const res = await window.mnemo.voiceprint.enrolFromSession({
                sessionId: pickedSession, label, code: typed || undefined,
              });
              if (res.success) setLabel('');
              return res;
            })}
            style={{
              ...BTN,
              cursor: !pickedSession || busy ? 'default' : 'pointer',
              opacity: !pickedSession || !status.modelReady ? 0.5 : 1,
            }}
          >
            {busy === 'enrol'
              ? <Loader2 className="mnemo-spin" size={12} />
              : <Mic size={12} strokeWidth={1.6} />}
            {t('voiceprint.add')}
          </button>
        </div>
      )}
      {codePrompt('enrol')}
    </div>
  );
}

/** The samples. */
function SamplesCard({ samples, busy, act, lang, t }: {
  samples: VoiceprintStatus['samples']; busy: string | null; act: Act; lang: string; t: T;
}) {
  return (
    <div style={CARD}>
      <strong style={{ fontSize: 12 }}>
        {t('voiceprint.samplesTitle', { n: String(samples.length) })}
      </strong>
      <ul data-testid="voiceprint-samples" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
        {samples.map(s => (
          <li key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11 }}>
            <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
              {when(s.addedAt, lang)}
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              {s.label || t('voiceprint.unlabelled')}
              {s.source === 'promoted' && (
                <span style={{ color: 'var(--text-muted)' }}> · {t('voiceprint.fromNearMiss')}</span>
              )}
            </span>
            {/* 🚨 No code asked for here, guard on or off: removing your
                own voice grants nothing, and it is the way back from a
                lost phone. */}
            <button
              type="button"
              aria-label={t('voiceprint.removeSample')}
              disabled={busy !== null}
              onClick={() => void act('remove', () => window.mnemo.voiceprint.removeSample(s.id))}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
            >
              <Trash2 size={13} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The voices that almost passed. */
function NearMissCard({ nearMisses, busy, guarded, act, label, lang, codePrompt, t }: {
  nearMisses: VoiceprintStatus['nearMisses']; busy: string | null; guarded: Guarded; act: Act;
  label: string; lang: string; codePrompt: CodePromptAt; t: T;
}) {
  return (
    <div style={CARD}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <strong style={{ fontSize: 12 }}>{t('voiceprint.nearTitle')}</strong>
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{t('voiceprint.nearHelp')}</span>
      </div>
      <ul data-testid="voiceprint-near" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {nearMisses.map(m => (
          <li key={m.id} style={{ display: 'flex', flexDirection: 'column', fontSize: 11 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', flexShrink: 0 }}>
              {when(m.seenAt, lang)} · {m.score.toFixed(2)}
            </span>
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {m.text}
            </span>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => guarded(`promote:${m.id}`, async (typed) => (
                window.mnemo.voiceprint.promote({
                  id: m.id, label: label || t('voiceprint.defaultPromotedLabel'),
                  code: typed || undefined,
                })
              ))}
              style={{ ...BTN, fontSize: 10, padding: '3px 8px' }}
            >
              <Check size={11} /> {t('voiceprint.wasMe')}
            </button>
            <button
              type="button"
              aria-label={t('voiceprint.dismissNear')}
              disabled={busy !== null}
              onClick={() => void act('dismiss', () => window.mnemo.voiceprint.dismissNearMiss(m.id))}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
            >
              <Trash2 size={13} />
            </button>
            </div>
            {codePrompt(`promote:${m.id}`)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The guard. */
function GuardCard({
  status, busy, guarded, act, setupPending, setSetupPending, code, setCode, setError, codePrompt, t,
}: {
  status: VoiceprintStatus; busy: string | null; guarded: Guarded; act: Act; setupPending: SetupPending | null;
  setSetupPending: (v: SetupPending | null) => void; code: string; setCode: (v: string) => void;
  setError: (v: string | null) => void; codePrompt: CodePromptAt; t: T;
}) {
  return (
    <div style={CARD} data-testid="voiceprint-guard">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 12, flex: 1, minWidth: 160 }}>{t('voiceprint.guardTitle')}</strong>
        {status.guardActive ? (
          <>
            <button
              type="button"
              data-testid="voiceprint-guard-off"
              disabled={busy !== null}
              onClick={() => guarded('guardOff', code => (
                window.mnemo.voiceprint.guardDisable(code)
              ))}
              style={BTN}
            >{t('voiceprint.guardOff')}</button>
          </>
        ) : !setupPending && (
          <button
            type="button"
            data-testid="voiceprint-guard-on"
            disabled={busy !== null}
            onClick={() => void act('guardSetup', async () => {
              const res = await window.mnemo.voiceprint.guardSetup();
              if (res.success && res.data) setSetupPending(res.data);
              return res;
            })}
            style={BTN}
          >{t('voiceprint.guardOn')}</button>
        )}
      </div>
      <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{t('voiceprint.guardWhat')}</span>
      {codePrompt('guardOff')}

      {setupPending && !status.guardActive && (
        <GuardSetup
          setupPending={setupPending} code={code} setCode={setCode} busy={busy} act={act}
          setSetupPending={setSetupPending} setError={setError} t={t}
        />
      )}
    </div>
  );
}

/** The setup of the guard, shown once, with its way out. */
function GuardSetup({ setupPending, code, setCode, busy, act, setSetupPending, setError, t }: {
  setupPending: SetupPending; code: string; setCode: (v: string) => void; busy: string | null; act: Act;
  setSetupPending: (v: SetupPending | null) => void; setError: (v: string | null) => void; t: T;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {/* 🚨 Drawn on this machine, never through a QR service: the
          string is the shared secret, and that request would publish
          it. See components/ui/QrCode. */}
      <span style={{ fontSize: 11 }}>{t('voiceprint.guardScan')}</span>
      <QrCode text={setupPending.uri} testId="voiceprint-qr" size={156} />
      <code style={{
        fontSize: 11, wordBreak: 'break-all', padding: 6, borderRadius: 6,
        background: 'var(--bg-surface)', fontFamily: 'var(--font-mono)',
      }}>{setupPending.secret}</code>
      <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
        {t('voiceprint.guardSecretAlt')}
      </span>
      <span style={{ fontSize: 11, color: 'var(--accent-danger)' }}>
        {t('voiceprint.guardCodesOnce')}
      </span>
      <code data-testid="voiceprint-recovery" style={{
        fontSize: 11, padding: 6, borderRadius: 6, background: 'var(--bg-surface)',
        fontFamily: 'var(--font-mono)', lineHeight: 1.6,
      }}>{setupPending.recoveryCodes.join('  ')}</code>
      {/* The field had no label and no instruction: six empty boxes
          under a wall of codes, and nothing saying where the digits
          come from. */}
      <span style={{ fontSize: 11 }}>{t('voiceprint.guardConfirmHelp')}</span>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input
          value={code}
          onChange={e => setCode(e.target.value)}
          inputMode="numeric"
          placeholder="000000"
          aria-label={t('voiceprint.codeLabel')}
          style={{ ...INPUT, width: 80, fontFamily: 'var(--font-mono)' }}
        />
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void act('guardConfirm', async () => {
            const res = await window.mnemo.voiceprint.guardConfirm(code);
            if (res.success && res.data?.active) { setSetupPending(null); setCode(''); }
            else if (res.success) return { success: false, error: 'CODE_REFUSED' };
            return res;
          })}
          style={BTN}
        >{t('voiceprint.guardConfirm')}</button>
        {/* 🚨 The way out. This screen had none: once the setup was
            open it held the panel, and the only readings left were
            "type a code" or "close the window". Nothing is armed
            until the code is confirmed, so leaving costs nothing —
            the guard stays off, and pressing Turn on again hands out
            a fresh key. */}
        <button
          type="button"
          data-testid="voiceprint-guard-cancel"
          onClick={() => { setSetupPending(null); setCode(''); setError(null); }}
          style={{ ...BTN, border: 'none', background: 'none', color: 'var(--text-muted)' }}
        >{t('voiceprint.guardCancel')}</button>
      </div>
    </div>
  );
}

/** Starting over, and the one line that has to be said. */
function StartOver({ status, confirm, setConfirm, act, t }: {
  status: VoiceprintStatus; confirm: Confirm; setConfirm: (v: Confirm) => void; act: Act; t: T;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      {/* ⚖️ Short, and at the bottom: it changes what the rest means, and
          it is one sentence rather than the lecture it used to be. */}
      <span style={{ fontSize: 10, color: 'var(--text-muted)', flex: 1, minWidth: 180 }}>
        {t('voiceprint.notSecurity')}
        {' '}
        {/* ⚖️ The other screen named after a voice. This one learns to
            RECOGNISE you from your own recordings; Settings › Voice takes
            a reference clip so the app can SPEAK with your voice. Both
            record you, neither said what the other was for. */}
        {t('voiceprint.notTts')}
      </span>
      {(status.samples.length > 0 || status.guardActive) && (
        confirm === 'forget' ? (
          <>
            <button
              type="button"
              onClick={() => void act('forget', async () => {
                const res = await window.mnemo.voiceprint.forget();
                if (res.success) setConfirm(null);
                return res;
              })}
              style={{ ...BTN, color: 'var(--accent-danger)' }}
            >{t('voiceprint.forgetConfirm', { n: String(status.samples.length) })}</button>
            <button
              type="button"
              onClick={() => setConfirm(null)}
              style={{ ...BTN, border: 'none', background: 'none', color: 'var(--text-muted)' }}
            >{t('voiceprint.cancel')}</button>
          </>
        ) : (
          <button
            type="button"
            data-testid="voiceprint-forget"
            onClick={() => setConfirm('forget')}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 11 }}
          >{t('voiceprint.forget')}</button>
        )
      )}
    </div>
  );
}

export default function VoiceprintPanel({ sessions: given }: Props) {
  const { t, lang } = useI18n();
  // 🚨 ONE enrolment for the whole app. Settings › Voice used to run its own,
  // on the cloning engine's encoder with an uncalibrated threshold, so a person
  // enrolled twice and the two disagreed (field report 2026-09-23: "link it,
  // so I don't do it 10 times in 10 places"). Both surfaces now mount THIS panel.
  const [fetched, setFetched] = useState<RecordingSession[]>([]);
  useEffect(function listRecordingsWhenNotGiven() {
    if (given) return undefined;
    let live = true;
    window.mnemo.recorder.list()
      // A voice is enrolled from a conversation: a music take holds no microphone track (doc 249 §6).
      .then(res => { if (live && res.success && res.data) setFetched(res.data.sessions.filter(s => s.kind !== 'music')); })
      .catch(err => { console.warn('[voiceprint] could not list the recordings:', err); });
    return () => { live = false; };
  }, [given]);
  const sessions = given ?? fetched;
  /** null = still asking. Rule 11: loading is a state, not the absence of one. */
  const [status, setStatus] = useState<VoiceprintStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('');
  const [pickedSession, setPickedSession] = useState('');
  /** Shown exactly once, at setup. Nothing can ever print them again. */
  const [setupPending, setSetupPending] = useState<
    { secret: string; uri: string; recoveryCodes: string[] } | null>(null);
  const [confirm, setConfirm] = useState<'forget' | 'model' | null>(null);
  /**
   * A guarded gesture, parked until the code is typed.
   *
   * 🚨 The code field used to sit at the top of the panel, always, with the
   * count of recovery codes beside it. Two things were wrong with that. It was
   * six digits nobody had been asked for yet, above everything else on the
   * screen — and pressing Turn off silently used whatever was in it, which is
   * nothing, so the button answered `CODE_REQUIRED`. Field report: « désactiver
   * doit demander le 2FA », « les codes de secours pourquoi c'est en haut ? et
   * pourquoi visible si j'ai pas besoin ». The gesture now asks, where the
   * gesture is.
   *
   * The closure is captured at the CLICK, so it carries the label and the
   * session that were chosen then, not whatever the fields hold when the code
   * finally arrives.
   */
  const [pending, setPending] = useState<
    { id: string; run: (code: string) => Promise<{ success: boolean; error?: string }> } | null>(null);
  /** The recovery door, opened on purpose and never standing open. */
  const [useRecovery, setUseRecovery] = useState(false);
  const [calibrating, setCalibrating] = useState<{ code?: string } | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const refresh = useCallback(async function refreshImpl() {
    const res = await window.mnemo.voiceprint.status();
    if (!alive.current) return;
    if (res.success && res.data) { setStatus(res.data); setError(null); }
    else setError(res.error ?? 'VOICEPRINT_UNREADABLE');
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  /**
   * The install pushes its own state. 🚨 Rule 10: the subscription is dropped
   * on unmount, and the whole state is replaced rather than merged.
   */
  useEffect(() => window.mnemo.voiceprint.onDownload(({ job, ready }) => {
    if (!alive.current) return;
    setStatus(s => (s ? { ...s, download: job, modelReady: ready } : s));
  }), []);

  /** Every mutating gesture goes through here: one busy flag, one error line. */
  const act = useCallback(async function actImpl(
    name: string, fn: () => Promise<{ success: boolean; error?: string }>,
  ) {
    setBusy(name);
    setError(null);
    try {
      const res = await fn();
      if (!alive.current) return false;
      if (!res.success) { setError(res.error ?? 'FAILED'); return false; }
      announceChange();
      await refresh();
      return true;
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      if (alive.current) setBusy(null);
    }
  }, [refresh]);

  /**
   * Run a gesture the second factor protects, asking for the code first.
   *
   * 🚨 Asked BEFORE, not after. The alternative is reading four sentences out
   * loud for thirty seconds and then being told a code was needed.
   */
  const guarded = useCallback((
    id: string, run: (code: string) => Promise<{ success: boolean; error?: string }>,
  ) => {
    if (!status?.guardActive) { void act(id, () => run('')); return; }
    setCode('');
    setUseRecovery(false);
    setError(null);
    setPending({ id, run });
  }, [status?.guardActive, act]);

  /** The parked gesture, with the code that was finally typed. */
  const submitCode = useCallback(function submitCodeImpl() {
    if (!pending) return;
    const { id, run } = pending;
    const typed = code.trim();
    void act(id, async () => {
      const res = await run(typed);
      if (res.success) { setPending(null); setCode(''); setUseRecovery(false); }
      return res;
    });
  }, [pending, code, act]);

  /** The code prompt, inside the card whose button asked for it (see CodePrompt). */
  const codePrompt: CodePromptAt = (id) => (pending?.id !== id ? null : (
    <CodePrompt
      useRecovery={useRecovery} code={code} setCode={setCode} busy={busy} submitCode={submitCode}
      setPending={setPending} setUseRecovery={setUseRecovery} recoveryLeft={status?.recoveryLeft} t={t}
    />
  ));

  /** Recordings with a microphone track: the only ones that are the owner by
   *  construction. `them` is the far end of a call, `solo` an imported file. */
  const micSessions = sessions.filter(s => !!s.tracks?.me);
  const cal = status?.calibration;
  const dl = status?.download ?? null;
  /** 🎭 Running only while it is really moving — a paused job is not a spinner. */
  const running = !!dl && !dl.stoppedAt;

  return (
    <div style={{
      display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, gap: 10,
      // The calibration dialog covers this panel, and nothing else.
      position: 'relative',
    }}>
      {/* No title row: the settings card that holds this panel carries it.

          🚨 The page scrolls on its own. In the recorder this panel was six
          cards tall on a machine with samples and a QR code, in a window
          380 px wide. Without this it simply ran off the bottom:
          the QR was cut in half and the Confirm button under it did not exist.
          Second time in one day, after the summary — a panel mounted in this
          widget's shell has to declare its own scroll. */}
      <div
        data-testid="voiceprint-scroll"
        style={{
          flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column',
          gap: 10, maxWidth: '72ch',
        }}
      >

      {status === null && error === null && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted)' }}>
          <Loader2 className="mnemo-spin" size={12} /> {t('voiceprint.loading')}
        </div>
      )}

      {error && (
        <div data-testid="voiceprint-error" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>
          {t('voiceprint.failed')} <code>{error}</code>
        </div>
      )}

      {status && (
        <>
          {/* ── The model, as a STATE line rather than a paragraph ───────── */}
          <ModelCard status={status} dl={dl} running={running} confirm={confirm} setConfirm={setConfirm} busy={busy} act={act} t={t} />

          {/* ── What the machine can and cannot say yet ─────────────────── */}
          <CalibrationCard cal={cal} t={t} />

          {/* ── Adding a voice ─────────────────────────────────────────── */}
          <AddVoiceCard
            status={status} busy={busy} guarded={guarded} setCalibrating={setCalibrating} label={label} setLabel={setLabel}
            micSessions={micSessions} pickedSession={pickedSession} setPickedSession={setPickedSession} lang={lang}
            codePrompt={codePrompt} t={t}
          />

          {/* ── The samples ────────────────────────────────────────────── */}
          {status.samples.length > 0 && <SamplesCard samples={status.samples} busy={busy} act={act} lang={lang} t={t} />}

          {/* ── The voices that almost passed ──────────────────────────── */}
          {status.nearMisses.length > 0 && (
            <NearMissCard nearMisses={status.nearMisses} busy={busy} guarded={guarded} act={act} label={label} lang={lang} codePrompt={codePrompt} t={t} />
          )}

          {/* ── The guard ──────────────────────────────────────────────── */}
          <GuardCard
            status={status} busy={busy} guarded={guarded} act={act} setupPending={setupPending} setSetupPending={setSetupPending}
            code={code} setCode={setCode} setError={setError} codePrompt={codePrompt} t={t}
          />

          {/* ── Starting over, and the one line that has to be said ─────── */}
          <StartOver status={status} confirm={confirm} setConfirm={setConfirm} act={act} t={t} />
        </>
      )}
      </div>

      {calibrating && (
        <CalibrateDialog
          label={label}
          code={calibrating.code}
          onDone={() => {
            setCalibrating(null);
            setLabel('');
            announceChange();
            void refresh();
          }}
          onClose={() => setCalibrating(null)}
        />
      )}
    </div>
  );
}
