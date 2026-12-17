// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The local-engine registry is what the Settings card iterates: an entry with a
 * missing description key renders an English fallback in a French UI, and an
 * entry whose voice ids do not match its `voiceIsLanguage` flag sends the test
 * phrase in the wrong language. Both are invisible until someone opens the page
 * in the wrong locale, so they are pinned here.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  LOCAL_TTS_ENGINES, readLocalEngine, writeLocalEngine, readLocalVoice, readLocalSpeed,
  readLocalExaggeration, writeLocalExaggeration, EXAGGERATION_MIN, EXAGGERATION_MAX, EXAGGERATION_DEFAULT,
  readVoiceEngine, writeVoiceEngine, readVoiceEngineRaw,
  readReaderEngine, writeReaderEngine, readReaderEngineRaw,
  defaultLocalVoice,
} from './localTtsEngines';
// The module read-aloud actually goes through — a second implementation here is
// exactly what made the two halves of the app disagree.
import { readLocalEngine as prefsReadLocalEngine, readLocalVoice as prefsReadLocalVoice } from './ttsPreferences';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import es from '../../../i18n/locales/es.json';
import { voiceTestText } from '../../settings/pages/voice/voiceSharedValues';

const LOCALES: Array<[string, Record<string, unknown>]> = [['en', en], ['fr', fr], ['es', es]];

/** Resolve a dotted key ('voice.engZonos') the way useI18n does. */
function lookup(bundle: Record<string, unknown>, key: string): unknown {
  return key.split('.').reduce<unknown>(
    (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
    bundle,
  );
}

describe('LOCAL_TTS_ENGINES registry', () => {
  beforeEach(() => { localStorage.clear(); });

  it('carries the engines the Settings page offers', () => {
    expect(LOCAL_TTS_ENGINES.map(e => e.id)).toEqual(['piper', 'qwen3', 'chatterbox', 'zonos']);
    // ⚠️ These ids are also the main-side dispatch keys (ttsHandlers +
    // neuralTtsSidecar). Renaming one here without renaming it there gives a
    // card that can never install.
  });

  it('describes every engine in all three core locales', () => {
    for (const eng of LOCAL_TTS_ENGINES) {
      for (const [lang, bundle] of LOCALES) {
        const text = lookup(bundle, eng.descKey);
        expect(typeof text, `${eng.id} · ${lang} · ${eng.descKey}`).toBe('string');
        expect(String(text).length, `${eng.id} · ${lang}`).toBeGreaterThan(0);
      }
    }
  });

  it('marks every sidecar engine as a cloner, and Piper as not one', () => {
    // The recorded sample is SHARED (main keeps one file), so this flag is what
    // decides whether a card offers to record it — recording on any cloning
    // card serves all of them. Piper speaks fixed downloaded voices.
    const clones = LOCAL_TTS_ENGINES.filter(e => e.canClone).map(e => e.id);
    expect(clones).toEqual(['qwen3', 'chatterbox', 'zonos']);
  });

  it('keeps voice ids consistent with voiceIsLanguage', () => {
    for (const eng of LOCAL_TTS_ENGINES) {
      expect(eng.voices.length, eng.id).toBeGreaterThan(0);
      for (const v of eng.voices) {
        // A language-coded engine speaks 'fr'; Piper names a downloaded file.
        if (eng.voiceIsLanguage) expect(v.id, `${eng.id}/${v.id}`).toMatch(/^[a-z]{2}$/);
        else expect(v.id.length, `${eng.id}/${v.id}`).toBeGreaterThan(2);
      }
    }
  });

  it('gives every engine a default voice that it actually offers', () => {
    for (const eng of LOCAL_TTS_ENGINES) {
      const def = readLocalVoice(eng.id);
      expect(eng.voices.some(v => v.id === def), `${eng.id} default '${def}'`).toBe(true);
    }
  });

  it('resolves the SAME engine for the settings page and for read-aloud', () => {
    // 🚨 The regression that cost an afternoon: ttsPreferences carried its own
    // `e === 'xtts' ? e : 'piper'`, so Settings showed "Chatterbox ● active"
    // while every spoken sentence went to Piper. One source of truth, pinned.
    for (const eng of LOCAL_TTS_ENGINES.filter(e => e.available)) {
      localStorage.setItem('mnemo:tts_local_engine', eng.id);
      expect(prefsReadLocalEngine(), `read-aloud resolves ${eng.id}`).toBe(eng.id);
      expect(prefsReadLocalEngine()).toBe(readLocalEngine());
      expect(prefsReadLocalVoice(eng.id)).toBe(readLocalVoice(eng.id));
    }
  });

  it('falls back to Piper for an unknown or unavailable stored engine', () => {
    expect(readLocalEngine()).toBe('piper');           // nothing stored
    localStorage.setItem('mnemo:tts_local_engine', 'a-voice-we-removed');
    expect(readLocalEngine()).toBe('piper');
  });

  it('round-trips a stored engine choice', () => {
    writeLocalEngine('chatterbox');
    expect(readLocalEngine()).toBe('chatterbox');
  });

  it('only offers the Speed slider where it actually reaches the engine', () => {
    // 🚨 The bug this pins: the slider was drawn under Piper alone while
    // readLocalSpeed() was sent on EVERY local synthesis — so slowing Piper down
    // silently lowered Chatterbox's cfg_weight from a control its card did not
    // show. These sets must match what ttsHandlers does with `speed`:
    // piper → length_scale, chatterbox → cfg_weight, zonos → speaking_rate,
    // and speakXtts and speakQwen3, which take no pacing argument at all.
    expect(LOCAL_TTS_ENGINES.filter(e => e.hasSpeed).map(e => e.id))
      .toEqual(['piper', 'chatterbox', 'zonos']);
  });

  it('only offers the Expressivity slider where an exaggeration knob exists', () => {
    // Zonos is excluded on purpose: its expressivity is an 8-slot emotion
    // VECTOR, and a single slider would be a control that misrepresents it.
    expect(LOCAL_TTS_ENGINES.filter(e => e.hasExpressivity).map(e => e.id)).toEqual(['chatterbox']);
    // Anything with the slider must also be a cloner: exaggeration is baked into
    // the voice CONDITIONING, which only exists when there is a sample to clone.
    for (const eng of LOCAL_TTS_ENGINES.filter(e => e.hasExpressivity)) {
      expect(eng.canClone, eng.id).toBe(true);
    }
  });

  it('writes a test sentence in the language every card offers, never English by default', () => {
    // 🚨 A German voice tested with the English sentence proves nothing about
    // German — but it looks like it works. Every language-coded voice id must
    // resolve to its OWN sentence, not the fallback.
    const english = voiceTestText('en');
    for (const eng of LOCAL_TTS_ENGINES.filter(e => e.voiceIsLanguage)) {
      for (const v of eng.voices) {
        const sentence = voiceTestText(v.id);
        expect(sentence.length, `${eng.id}/${v.id}`).toBeGreaterThan(0);
        if (v.id !== 'en') expect(sentence, `${eng.id}/${v.id} falls back to English`).not.toBe(english);
      }
    }
  });

  it('keeps the expressivity within the range the model stays itself in', () => {
    expect(readLocalExaggeration()).toBe(EXAGGERATION_DEFAULT);      // nothing stored
    localStorage.setItem('mnemo:tts_local_exaggeration', '1.9');      // the API accepts it; the voice stops being yours
    expect(readLocalExaggeration()).toBe(EXAGGERATION_DEFAULT);
    localStorage.setItem('mnemo:tts_local_exaggeration', '0');
    expect(readLocalExaggeration()).toBe(EXAGGERATION_DEFAULT);
    writeLocalExaggeration(0.7);
    expect(readLocalExaggeration()).toBeCloseTo(0.7, 5);
    expect(EXAGGERATION_MIN).toBeLessThan(EXAGGERATION_DEFAULT);
    expect(EXAGGERATION_MAX).toBeGreaterThan(EXAGGERATION_DEFAULT);
  });

  it('runs ONE engine everywhere until a split is declared', () => {
    // 🚨 The default must FOLLOW read-aloud, not copy it: storing a duplicate of
    // the global choice would silently stop tracking it, and changing the engine
    // in Settings would leave the conversation on the old one with nothing said.
    writeLocalEngine('chatterbox');
    expect(readVoiceEngineRaw()).toBe('');
    expect(readVoiceEngine()).toBe('chatterbox');
    writeLocalEngine('qwen3');
    expect(readVoiceEngine()).toBe('qwen3');      // still following
  });

  it('lets the conversation and read-aloud run different engines', () => {
    // The measurement behind this: on the founder's card XTTS runs below 1x
    // realtime and its seams are inaudible, Chatterbox measured 1.65x and opens a
    // hole after sentences. A conversation cannot wait; a read-aloud can.
    writeLocalEngine('chatterbox');
    writeVoiceEngine('qwen3');
    expect(readVoiceEngine()).toBe('qwen3');
    expect(readLocalEngine()).toBe('chatterbox');  // read-aloud untouched
  });

  it('gives a LONG READ its own engine, independently of the conversation', () => {
    // The third surface, and the one with the most room: nothing is waiting on a
    // book, so it can afford the engine the conversation cannot. Each surface
    // resolves on its own — a split declared for one must not move the other.
    writeLocalEngine('piper');
    writeVoiceEngine('chatterbox');   // the conversation
    writeReaderEngine('qwen3');       // the reader
    expect(readLocalEngine()).toBe('piper');
    expect(readVoiceEngine()).toBe('chatterbox');
    expect(readReaderEngine()).toBe('qwen3');
  });

  it('reads with whatever read-aloud uses until a reading split is declared', () => {
    writeLocalEngine('chatterbox');
    expect(readReaderEngineRaw()).toBe('');
    expect(readReaderEngine()).toBe('chatterbox');
    writeReaderEngine('qwen3');
    writeReaderEngine('');            // cleared, not frozen
    expect(readReaderEngineRaw()).toBe('');
    expect(readReaderEngine()).toBe('chatterbox');
  });

  it('ignores a reading split pointing at an engine that is gone or unavailable', () => {
    writeLocalEngine('chatterbox');
    localStorage.setItem('mnemo:tts_reader_engine', 'zonos');   // parked → unavailable
    expect(readReaderEngine()).toBe('chatterbox');
    localStorage.setItem('mnemo:tts_reader_engine', 'an-engine-we-removed');
    expect(readReaderEngine()).toBe('chatterbox');
  });
  it('clears the split instead of freezing a copy of the global choice', () => {
    writeLocalEngine('chatterbox');
    writeVoiceEngine('qwen3');
    writeVoiceEngine('');
    expect(readVoiceEngineRaw()).toBe('');
    expect(readVoiceEngine()).toBe('chatterbox');
  });

  it('ignores a split pointing at an engine that is gone or unavailable', () => {
    // Same rule the global choice already had: a stored preference outlives the
    // engine it names, and a conversation must never route to one that is not there.
    writeLocalEngine('chatterbox');
    localStorage.setItem('mnemo:tts_voice_engine', 'zonos');   // parked → unavailable
    expect(readVoiceEngine()).toBe('chatterbox');
    localStorage.setItem('mnemo:tts_voice_engine', 'an-engine-we-removed');
    expect(readVoiceEngine()).toBe('chatterbox');
  });

  it('🚨 keeps every chunk budget clear of the model ceiling that produces growls', () => {
    // Chatterbox emits speech tokens at 25 per second of audio and its generate()
    // hardcodes max_new_tokens = 1000 — 40 seconds of audio per utterance, hard.
    // Nearing it makes the alignment analyser force EOS and repeat tokens, and the
    // output degrades into a growl. A 500-char budget measured 26 s of audio on
    // 2026-08-20 (65% of the ceiling) and did exactly that.
    //
    // French runs ~15 characters per second of speech, so the budget must stay
    // under half the ceiling. This is arithmetic, not taste: raising chunkChars
    // for a cloning engine without redoing it brings the growl back.
    //
    // ⚠️ Chatterbox ONLY. The ceiling is derived from ITS generate(), and applying
    // it to every cloning engine would assert a limit never verified for the
    // others — XTTS calls tts_to_file with split_sentences=True and re-splits long
    // text ITSELF, so it has no per-utterance ceiling to hit. That asymmetry is
    // exactly why 500 characters is fine there and a growl here.
    const CHARS_PER_SECOND = 15;
    const CEILING_SECONDS = 1000 / 25;
    const chatterbox = LOCAL_TTS_ENGINES.find(e => e.id === 'chatterbox');
    const seconds = (chatterbox?.chunkChars ?? 0) / CHARS_PER_SECOND;
    expect(seconds, `${chatterbox?.chunkChars} chars ≈ ${seconds.toFixed(0)}s of audio`)
      .toBeLessThan(CEILING_SECONDS / 2);
    expect(seconds).toBeGreaterThan(8);   // ...and still packs more than one sentence
  });

  it('keeps the speed within the range the engines accept', () => {
    expect(readLocalSpeed()).toBe(1);                  // nothing stored
    localStorage.setItem('mnemo:tts_local_speed', '9');
    expect(readLocalSpeed()).toBe(1);                  // out of range → natural
    localStorage.setItem('mnemo:tts_local_speed', '0.8');
    expect(readLocalSpeed()).toBeCloseTo(0.8, 5);
  });
});

describe('the Speed control declares where it actually reaches', () => {
  it('has a range exactly when it has a knob', () => {
    // 🚨 hasSpeed says "a control is drawn"; speedRange says "and here is where
    // it does something". If they ever disagree, one of the two screens lies.
    for (const e of LOCAL_TTS_ENGINES) {
      expect(!!e.speedRange, `${e.id}: hasSpeed=${e.hasSpeed} speedRange=${JSON.stringify(e.speedRange)}`)
        .toBe(e.hasSpeed);
    }
  });

  it('stops Chatterbox at 1× — it can only ever SLOW', () => {
    // chatterboxCfgWeight: `speed < 1 ? CFG_DEFAULT * speed : CFG_DEFAULT`.
    // Every value from 1.0 up is byte-identical, so offering 1.5× or 2× is a
    // control that lies — which is exactly how it was reported.
    expect(LOCAL_TTS_ENGINES.find(e => e.id === 'chatterbox')?.speedRange).toEqual({ min: 0.5, max: 1 });
  });

  it('gives Piper and Zonos a real tempo, both ways', () => {
    // length_scale and speaking_rate are true tempos.
    for (const id of ['piper', 'zonos']) {
      const r = LOCAL_TTS_ENGINES.find(e => e.id === id)?.speedRange;
      expect(r?.min, id).toBeLessThan(1);
      expect(r?.max, id).toBeGreaterThan(1);
    }
  });

  it('gives Qwen3 none at all — its server takes no pacing argument', () => {
    const qwen3 = LOCAL_TTS_ENGINES.find(e => e.id === 'qwen3');
    expect(qwen3?.speedRange).toBeNull();
    expect(qwen3?.hasSpeed).toBe(false);
  });
});

describe('defaultLocalVoice — the app\'s language, never French by default (field 2026-10-21)', () => {
  it('Piper speaks the installed voice of the app language, English otherwise', () => {
    expect(defaultLocalVoice('piper', 'en')).toBe('en_US-amy-medium');
    expect(defaultLocalVoice('piper', 'fr')).toBe('fr_FR-siwis-medium');
    expect(defaultLocalVoice('piper', 'es')).toBe('es_ES-sharvard-medium');
    expect(defaultLocalVoice('piper', 'de')).toBe('en_US-amy-medium');
  });
  it('a language engine takes the app language when it has it, English otherwise', () => {
    expect(defaultLocalVoice('qwen3', 'en')).toBe('en');
    expect(defaultLocalVoice('qwen3', 'fr')).toBe('fr');
    expect(defaultLocalVoice('qwen3', 'xx')).toBe('en');
  });
});
