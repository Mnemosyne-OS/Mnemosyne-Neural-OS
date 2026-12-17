// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ElevenLabsTtsSection — the ElevenLabs half of the read-aloud output: the key
 * (sealed in keys.enc), the voice list, the model and a test button.
 *
 * Stays mounted while another engine is picked and only hides its block, so
 * the key migration runs once and a loaded voice list survives a round trip
 * through the other engines — the same lifetime it had inside TtsOutputSection.
 *
 * @module settings/pages/voice/ElevenLabsTtsSection
 */
import { useCallback, useEffect, useState, type MutableRefObject } from 'react';
import CustomSelect from '../../../ui/CustomSelect';
import { explainIpcError, orNoReason } from '../../../../lib/ipcErrors';
import { VOICE_ERROR_KEYS } from './voiceErrors';
import { Loader2 } from 'lucide-react';
import {
  ELEVEN_KEY, ELEVEN_VOICE_KEY, ELEVEN_MODEL_KEY,
  readElevenModel, playPcmBase64,
  type ElevenModel,
} from '../../../widgets/chat/useTextToSpeech';
import { mirrorVoicePrefs } from '../../../widgets/chat/ttsPreferences';
import { voiceTestText } from './voiceSharedValues';

/** The B4 refusal codes of keys.enc, worded by the same keys ApiSettings uses. */
const ELEVEN_KEY_STORE_ERROR_KEYS: Readonly<Record<string, string>> = {
  KEYSTORE_UNAVAILABLE: 'api.keyStoreUnavailable',
  KEYSTORE_REFUSED:     'api.keyStoreRefused',
  DISK_WRITE_FAILED:    'api.keyStoreDiskFailed',
};

interface ElevenLabsTtsSectionProps {
  t: (key: string) => string;
  lang?: string;
  volume: number; // 0..1
  /** Whether ElevenLabs is the picked engine; the section stays mounted either way. */
  visible: boolean;
  /** The test playback in flight, shared with the local engines' test button. */
  playRef: MutableRefObject<{ stop: () => void } | null>;
}

/** A value this section keeps in localStorage, or empty when the storage cannot be read. */
function readStored(key: string): string {
  try { return localStorage.getItem(key) ?? ''; } catch { return ''; }
}

/** Seals the key in keys.enc and says what the store did with it. */
async function runSeal(
  k: string,
  t: ElevenLabsTtsSectionProps['t'],
  setElevenKeyVerdict: (v: string | null) => void,
  setElevenKeyOnFile: (v: boolean) => void,
): Promise<void> {
  try {
    const res = await window.mnemo.tts.elevenSetKey(k);
    const d = res?.data;
    if (!res?.success || !d) { setElevenKeyVerdict(res?.error ?? t('api.keyStoreDiskFailed')); return; }
    setElevenKeyOnFile(d.configured);
    setElevenKeyVerdict(d.persisted ? null : t(ELEVEN_KEY_STORE_ERROR_KEYS[d.code ?? ''] ?? 'api.keyStoreDiskFailed'));
  } catch (e) {
    setElevenKeyVerdict(String(e));
  }
}

/** On mount: moves a legacy copy into the store, or asks whether a key is on file. */
function moveOrAskKey(setElevenKeyOnFile: (v: boolean) => void): () => void {
  let alive = true;
  const legacy = readStored(ELEVEN_KEY);
  if (legacy) {
    // Migrate, then forget the plaintext copy — but only once the store took it.
    void window.mnemo.tts.elevenSetKey(legacy).then(res => {
      if (!alive) return;
      if (res?.success && res.data?.persisted) {
        try { localStorage.removeItem(ELEVEN_KEY); } catch { /* the copy stays; main still uses what it gets */ }
        setElevenKeyOnFile(true);
      }
    }).catch(err => {
      // The copy stays where it was; main still uses what it is given.
      console.warn('[voice] could not move the ElevenLabs key into the store:', err);
    });
  } else {
    void window.mnemo.tts.elevenKeyState()
      .then(res => { if (alive && res?.success && res.data) setElevenKeyOnFile(res.data.configured); })
      .catch(err => {
        // Unread is not absent: the field keeps its neutral placeholder.
        console.warn('[voice] could not read whether an ElevenLabs key is on file:', err);
      });
  }
  return () => { alive = false; };
}

/** What the parts of the section read. */
interface ElevenView {
  t: ElevenLabsTtsSectionProps['t'];
  elevenKey: string;
  changeElevenKey: (k: string) => void;
  commitElevenKey: () => void;
  elevenKeyOnFile: boolean;
  elevenKeyVerdict: string | null;
  loadElevenVoices: () => Promise<void>;
  loadingVoices: boolean;
  elevenVoices: { id: string; name: string }[];
  elevenVoice: string;
  changeElevenVoice: (v: string) => void;
  testElevenVoice: () => Promise<void>;
  testing: boolean;
  elevenModel: ElevenModel;
  changeElevenModel: (m: ElevenModel) => void;
}

/** The key field, and the verdict of a seal that refused. */
function keyBlock(view: ElevenView): JSX.Element {
  const { t, elevenKey, changeElevenKey, commitElevenKey, elevenKeyOnFile, elevenKeyVerdict } = view;
  return (
    <>
      <input
        type="password"
        value={elevenKey}
        onChange={e => changeElevenKey(e.target.value)}
        onBlur={commitElevenKey}
        onKeyDown={e => { if (e.key === 'Enter') commitElevenKey(); }}
        placeholder={elevenKeyOnFile && !elevenKey ? t('voice.elevenKeyOnFile') : t('voice.elevenKey')}
        style={{ width: '100%', background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', borderRadius: 8, padding: '9px 12px', color: 'var(--text-primary)', fontSize: 12, outline: 'none' }}
      />
      {/* B4/B5: a key that could not be sealed is said in red, never ticked. */}
      {elevenKeyVerdict && (
        <div data-testid="eleven-key-verdict" style={{ fontSize: 11, color: 'var(--accent-danger-text, #ff6b6b)' }}>{elevenKeyVerdict}</div>
      )}
    </>
  );
}

/** Load the voices, pick one, test it. */
function voicesRow(view: ElevenView): JSX.Element {
  const { t, elevenKey, elevenKeyOnFile, loadElevenVoices, loadingVoices, elevenVoices, elevenVoice, changeElevenVoice, testElevenVoice, testing } = view;
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <button
        onClick={loadElevenVoices}
        disabled={(!elevenKey && !elevenKeyOnFile) || loadingVoices}
        style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, cursor: (!elevenKey && !elevenKeyOnFile) || loadingVoices ? 'default' : 'pointer', fontSize: 12, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', opacity: !elevenKey && !elevenKeyOnFile ? 0.5 : 1 }}
      >
        {loadingVoices ? <Loader2 size={13} className="mnemo-spin" /> : null}
        {t('voice.elevenLoadVoices')}
      </button>
      {elevenVoices.length > 0 && (
        <div style={{ flex: 1 }}>
          <CustomSelect
            value={elevenVoice}
            onChange={changeElevenVoice}
            options={elevenVoices.map(v => ({ value: v.id, label: v.name }))}
          />
        </div>
      )}
      {elevenVoice && (
        <button
          onClick={testElevenVoice}
          disabled={testing}
          style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, cursor: testing ? 'default' : 'pointer', fontSize: 12, background: 'var(--accent-soft)', border: '1px solid var(--accent)', color: 'var(--text-primary)', flexShrink: 0 }}
        >
          {testing ? <Loader2 size={13} className="mnemo-spin" /> : null}
          {t('voice.elevenTest')}
        </button>
      )}
    </div>
  );
}

/** Model: quality vs eco/fast. */
function modelRow(view: ElevenView): JSX.Element {
  const { t, elevenModel, changeElevenModel } = view;
  return (
    <div style={{ display: 'flex', gap: 8, marginTop: 2 }}>
      {([
        ['eleven_multilingual_v2', t('voice.elevenQuality'), t('voice.elevenQualitySub')],
        ['eleven_flash_v2_5', t('voice.elevenEco'), t('voice.elevenEcoSub')],
      ] as const).map(([id, label, sub]) => {
        const active = elevenModel === id;
        return (
          <button
            key={id}
            onClick={() => changeElevenModel(id)}
            style={{
              flex: 1, textAlign: 'left', padding: '8px 10px', borderRadius: 8, cursor: 'pointer',
              background: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
              border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
            }}
          >
            <div style={{ fontSize: 12, fontWeight: active ? 600 : 400, color: 'var(--text-primary)' }}>{label}</div>
            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>{sub}</div>
          </button>
        );
      })}
    </div>
  );
}

export function ElevenLabsTtsSection({ t, lang, volume, visible, playRef }: ElevenLabsTtsSectionProps) {
  const [elevenKey, setElevenKey] = useState<string>(() => readStored(ELEVEN_KEY));
  const [elevenVoice, setElevenVoice] = useState<string>(() => readStored(ELEVEN_VOICE_KEY));
  const [elevenVoices, setElevenVoices] = useState<{ id: string; name: string }[]>([]);
  const [elevenModel, setElevenModel] = useState<ElevenModel>(readElevenModel);
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [elevenErr, setElevenErr] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  /**
   * B5: the key lives in keys.enc, main-side. The field holds what the human
   * types; every change is sealed through `tts.elevenSetKey`, and the verdict
   * of a seal that refused is shown in red (B4), never a tick. A copy left in
   * localStorage by an older build is moved into the store once, on mount.
   */
  const [elevenKeyVerdict, setElevenKeyVerdict] = useState<string | null>(null);
  const [elevenKeyOnFile, setElevenKeyOnFile] = useState(false);
  const sealElevenKey = useCallback(
    (k: string) => runSeal(k, t, setElevenKeyVerdict, setElevenKeyOnFile),
    [t],
  );
  /**
   * Draft, then commit. Sealing on every keystroke made main encrypt and
   * rewrite keys.enc once per character, and `elevenKeyOnFile` read true
   * after the first one. The field holds the draft; blur or Enter seals it
   * (the same shape as the sensitivity slider in GestureSettings).
   */
  const changeElevenKey = (k: string) => { setElevenKey(k); };
  const commitElevenKey = () => { void sealElevenKey(elevenKey.trim()); };
  useEffect(() => moveOrAskKey(setElevenKeyOnFile), []);
  // Mirrored like every other voice choice: the assistant behind Hermes answers in it too (2026-09-24).
  const changeElevenVoice = (v: string) => { setElevenVoice(v); try { localStorage.setItem(ELEVEN_VOICE_KEY, v); } catch { /* ignore */ } mirrorVoicePrefs(); };
  const changeElevenModel = (m: ElevenModel) => { setElevenModel(m); try { localStorage.setItem(ELEVEN_MODEL_KEY, m); } catch { /* ignore */ } mirrorVoicePrefs(); };

  const loadElevenVoices = async () => {
    setElevenErr(null); setLoadingVoices(true);
    try {
      // B5: an empty field means "the key on file" — main resolves it from keys.enc.
      const res = await window.mnemo.tts.elevenVoices(elevenKey || undefined);
      if (res?.success && res.data) {
        setElevenVoices(res.data);
        if (!elevenVoice && res.data[0]) changeElevenVoice(res.data[0].id);
      } else setElevenErr(explainIpcError(res?.error, t, orNoReason(t), VOICE_ERROR_KEYS));
    } finally { setLoadingVoices(false); }
  };

  const testElevenVoice = async () => {
    setElevenErr(null); setTesting(true);
    try {
      const res = await window.mnemo.tts.elevenSpeak(
        voiceTestText(lang), // full sentence in the UI language (ElevenLabs is multilingual)
        elevenVoice, elevenKey || undefined, elevenModel,
      );
      if (res?.success && res.pcmBase64) {
        playRef.current?.stop();
        playRef.current = playPcmBase64(res.pcmBase64, res.sampleRate ?? 24000, volume, () => { playRef.current = null; });
      } else {
        setElevenErr(explainIpcError(res?.error, t, orNoReason(t), VOICE_ERROR_KEYS));
      }
    } catch (e) {
      setElevenErr(e instanceof Error ? e.message : String(e));
    } finally { setTesting(false); }
  };

  if (!visible) return null;

  const view: ElevenView = {
    t, elevenKey, changeElevenKey, commitElevenKey, elevenKeyOnFile, elevenKeyVerdict, loadElevenVoices, loadingVoices,
    elevenVoices, elevenVoice, changeElevenVoice, testElevenVoice, testing, elevenModel, changeElevenModel,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
      {keyBlock(view)}
      {voicesRow(view)}

      {/* Model: quality vs eco/fast */}
      {modelRow(view)}

      {elevenErr && <div style={{ fontSize: 11, color: 'var(--accent-danger-hover, #ff6666)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>⚠ {elevenErr}</div>}
    </div>
  );
}
