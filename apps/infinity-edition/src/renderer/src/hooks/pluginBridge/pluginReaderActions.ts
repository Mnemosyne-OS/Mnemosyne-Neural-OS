// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemoReader cartridge actions — exposes existing host capabilities to the
 * sandboxed reader cartridge without any new IPC channel:
 *   - reader.extractDocument → conversation.extractDocument (pdf-parse/mammoth)
 *   - reader.tts*            → the local neural TTS engines (registry-resolved)
 *   - reader.ingest          → social.ingest (DOCUMENT spine) into a Library vault
 *
 * Every handler validates its own postMessage payload and returns the raw
 * host result ({ success, ... }) so the cartridge can degrade gracefully
 * (e.g. fall back to the browser voice when the neural engine is unlicensed).
 *
 * Composed into the main actionRegistry.
 */
import type { ActionConfig } from './pluginBridgeTypes';
import {
  LOCAL_TTS_ENGINES, readReaderEngine, readLocalVoice, readLocalSpeed,
} from '../../components/widgets/chat/localTtsEngines';
import { applyLexicon, readElevenModel, readElevenVoice, readTtsEngine } from '../../components/widgets/chat/ttsPreferences';
import { elevenLabsCodeOf } from '../../../../shared/models/elevenLabsErrors';
import { synthesizeUnit } from './readerSpeech';
import { openMic } from '../../components/widgets/chat/micDevice';
import { blobToPcm16k, pcmBuffer, pcmToWav } from '../../components/widgets/chat/audioDecode';
import { readSttModel, isGpuSidecarModel } from '../../components/widgets/chat/sttModels';
import { cleanTranscript } from '../../components/widgets/chat/sttCorrections';
import { createDictation, mediaRecorderFor } from './cartridgeDictation';

/**
 * The one microphone a cartridge dictates into — held by the HOST, never by
 * the frame (doc 123, 2026-09-23). Built lazily: the module is imported by
 * every window that loads the bridge, and nothing here should touch `window`
 * before a cartridge actually asks to listen.
 */
let dictation: ReturnType<typeof createDictation> | null = null;
function hostDictation() {
  if (!dictation) {
    dictation = createDictation({
      openMic: (label) => openMic(label),
      makeRecorder: mediaRecorderFor,
      decode: blobToPcm16k,
      availability: async () => {
        const res = await window.mnemo.stt.status(readSttModel());
        return res?.success && res.data ? { localReady: res.data.localReady, cloudReady: res.data.cloudReady } : null;
      },
      chosenLocal: () => { try { return localStorage.getItem('mnemo:chat_stt_engine') === 'local'; } catch { return false; } },
      isGpuModel: () => isGpuSidecarModel(readSttModel()),
      model: readSttModel,
      transcribeLocal: (pcm, lang, model) => window.mnemo.stt.transcribeLocal(pcmBuffer(pcm), lang, model),
      transcribeCloud: (pcm, lang) => window.mnemo.stt.transcribeCloud(pcmToWav(pcm), lang),
      clean: cleanTranscript,
    });
  }
  return dictation;
}

/** Max characters a single TTS request may carry (host also caps internally). */
const TTS_MAX = 4000;

/** Where Settings → Voice stores the picked SYSTEM (Web Speech) voice. */
const SYSTEM_VOICE_KEY = 'mnemo:tts_system_voice';

/**
 * The engine a cartridge asked for — honoured when the registry knows it and it
 * is available, otherwise the engine the USER reads aloud with.
 *
 * 🚨 This file held the THIRD copy of `asked === 'xtts' ? 'xtts' : 'piper'`, and
 * the last one still live. The chat path was fixed when Settings and read-aloud
 * spent hours contradicting each other (see readTtsEngine's note); MnemoReader
 * kept the collapsed pair, so a user reading on Chatterbox got Piper's status,
 * Piper's warm-up and Piper's name — or, with Piper never installed, a silent
 * fall-back to the system voice with nothing naming the cause. The registry is
 * the one source of truth; nothing here may re-derive an engine list.
 *
 * The fallback is `readReaderEngine()` and not a hardcoded 'piper' for the same
 * reason: an unknown id must land on the user's choice, never on ours. That
 * resolver is the READING surface — a long read may be given its own engine in
 * Settings → Voice, and follows read-aloud whenever no split is declared.
 */
function resolveEngine(asked: unknown): string {
  const id = typeof asked === 'string' ? asked : '';
  return LOCAL_TTS_ENGINES.some(e => e.id === id && e.available) ? id : readReaderEngine();
}

/** The registry, flattened for a sandboxed cartridge (which cannot import it). */
function engineCatalogue() {
  return LOCAL_TTS_ENGINES.filter(e => e.available).map(e => ({
    id: e.id,
    name: e.name,
    voices: e.voices,
    voiceIsLanguage: e.voiceIsLanguage,
    hasSpeed: e.hasSpeed,
    // Where the Speed control actually reaches — null when it reaches nothing,
    // so a cartridge draws no control rather than a knob that lies.
    speedRange: e.speedRange,
    // The host does the cutting (readerSpeech), so this is informational — it
    // lets a cartridge estimate how many requests a passage will cost before it
    // asks for them. It travels WITH the engine because it belongs to it: over
    // budget, an autoregressive model loses alignment and growls.
    chunkChars: e.chunkChars,
  }));
}

/**
 * Path equality for progress correlation. Case and separators are normalised
 * because the two ends of this comparison travel through different layers (an OS
 * dialog, an IPC hop, a Python sidecar) — and a mismatch here would not fail
 * loudly, it would silently show no progress at all.
 */
function samePath(a: string): (b: string) => boolean {
  const norm = (s: string): string => s.split('\\').join('/').toLowerCase();
  const target = norm(a);
  return (b) => norm(b) === target;
}

export const readerActions: Record<string, ActionConfig> = {
  // Extract plain text from a PDF/DOCX/text file on disk (path from the OS dialog).
  //
  // Streaming (`sdk.stream`) adds page-by-page OCR progress for THIS file, as
  // `{"page","of"}` chunks; a plain `invoke` returns the same result with no
  // chunks, so an older cartridge is unaffected. Scanned books are the reason:
  // an hour behind one spinner is indistinguishable from a hang.
  'reader.extractDocument': {
    permission: 'vault:read',
    handler: async ({ payload, sendChunk }) => {
      const filePath = typeof payload?.filePath === 'string' ? payload.filePath : '';
      if (!filePath) throw new Error('reader.extractDocument requires a filePath');
      const forceOcr = payload?.forceOcr === true;
      // The host pushes progress for every document it OCRs — the RAG scan's as
      // well as ours. Match on the path so a cartridge shows ITS book's progress
      // and never a stranger's.
      const mine = samePath(filePath);
      const off = sendChunk
        ? window.mnemo.ocr?.onProgress?.((p) => {
          // Forwarded whole: the cartridge needs to tell "waiting behind another
          // document" from "reading page 3", and only the union carries that.
          if (mine(p.filePath)) sendChunk(JSON.stringify(p));
        })
        : undefined;
      try {
        // The reader is a book reader — always pull the whole text (not the 60k chat cap).
        return await window.mnemo.conversation.extractDocument(filePath, { forceOcr, full: true });
      } finally {
        // Cancelling the stream stops the REPORTING, not the OCR: the sidecar has
        // no cancel, and pretending otherwise would leave the engine busy while
        // the UI claims it stopped.
        off?.();
      }
    }
  },

  // Download a remote document (PDF/EPUB/JSON/…) to a managed local file, then
  // the cartridge runs its extract/parse flow on the returned path. Host-side
  // download (Electron net) sidesteps the sandboxed iframe's CORS wall.
  // Optional `filename` names the file when the URL basename has no extension
  // (e.g. HuggingFace resolve endpoints) — downloads are cached by that name.
  'reader.downloadUrl': {
    permission: 'vault:read',
    // The id is the one the bridge resolved, never one the payload carries:
    // under the strict mode the link is judged against this cartridge's manifest.
    handler: async ({ pluginId, payload }) => {
      const url = typeof payload?.url === 'string' ? payload.url.trim() : '';
      if (!/^https?:\/\//i.test(url)) throw new Error('reader.downloadUrl requires an http(s) URL');
      const filename = typeof payload?.filename === 'string' && payload.filename.trim() ? payload.filename.trim() : undefined;
      return window.mnemo.conversation.downloadDocument(url, filename, pluginId);
    }
  },

  // Render one page of the original PDF → JPEG (base64) for the reader's
  // side-by-side "compare with the source" view (host-side pypdfium2, one page
  // at a time so even a huge scan is cheap).
  'reader.renderPage': {
    permission: 'vault:read',
    handler: async ({ payload }) => {
      const filePath = typeof payload?.filePath === 'string' ? payload.filePath : '';
      if (!filePath) throw new Error('reader.renderPage requires a filePath');
      const page = Number(payload?.page) || 0;
      return window.mnemo.conversation.renderPdfPage(filePath, page);
    }
  },

  // Resolve the voice a LONG READ speaks with (Settings → Voice), plus the
  // catalogue of installed engines so the cartridge never has to guess what an
  // id means.
  //   host 'local'                  → the reading engine, by id (its own split, else read-aloud's)
  //   host 'elevenlabs' + `cloud`   → 'elevenlabs', the voice id picked in Settings → Voice
  //   host 'system' | 'elevenlabs'  → 'browser' (a caller that did not ask for `cloud`)
  //
  // `cloud: true` is OPT-IN (2026-09-24, the Hermes cockpit): a long read in
  // MnemoReader never asked for a cloud voice and keeps the browser one — the
  // text of a whole book is not sent to ElevenLabs because the chat is set so.
  // A caller that asks gets the choice even with no voice picked (`voice: ''`):
  // `reader.ttsSpeak` then refuses by name, never with another voice.
  'reader.voiceConfig': {
    permission: 'model:infer',
    handler: async ({ payload }) => {
      const engines = engineCatalogue();
      if (payload?.cloud === true && readTtsEngine() === 'elevenlabs') {
        return { engine: 'elevenlabs', voice: readElevenVoice(), speed: 1, engines, cloud: 'elevenlabs' };
      }
      if (readTtsEngine() === 'local') {
        const engine = readReaderEngine();
        // 🪤 CLAMPED to what this engine honours, not merely gated on hasSpeed.
        // A stored 1.5 survives a switch to Chatterbox, which ignores anything at
        // or above 1 — the reader would then display a pace that changes nothing.
        // Sending the clamped value means the number on screen is the truth.
        const range = LOCAL_TTS_ENGINES.find(e => e.id === engine)?.speedRange ?? null;
        const speed = range
          ? Math.min(Math.max(readLocalSpeed(), range.min), range.max)
          : 1;
        return { engine, voice: readLocalVoice(engine), speed, engines };
      }
      let voice = '';
      try { voice = window.localStorage.getItem(SYSTEM_VOICE_KEY) || ''; } catch { /* unreadable storage → system default */ }
      return { engine: 'browser', voice, speed: 1, engines };
    }
  },

  // Is an OCR engine installed on this machine, and which one? For a cartridge that
  // reads photos (MnemoBudget's receipts, doc 177 §14.6): `reader.extractDocument`
  // says the same sentence for "no engine" and "nothing read", so the cartridge asks
  // BEFORE reading and sends the person to Settings › OCR (`settings.open`) instead
  // of reading photos that cannot be read. Nothing is installed or changed here.
  'reader.ocrStatus': {
    permission: 'vault:read',
    handler: async () => {
      const engines = await window.mnemo.ocr.engines();
      if (!engines?.success || !engines.data) throw new Error(engines?.error || 'OCR_STATUS_FAILED');
      const engine = engines.data.active;
      const status = await window.mnemo.ocr.status(engine);
      if (!status?.success || !status.data) throw new Error(status?.error || 'OCR_STATUS_FAILED');
      const label = engines.data.engines.find((e) => e.id === engine)?.label ?? engine;
      return { installed: status.data.ready, engine, label };
    }
  },

  // Is a local neural voice engine installed + licensed? Defaults to the user's own.
  'reader.ttsStatus': {
    permission: 'model:infer',
    handler: async ({ payload }) => window.mnemo.tts.localStatus(resolveEngine(payload?.engine))
  },

  // Installed Piper voice ids (Piper is the one engine whose voices are downloaded
  // FILES; the cloning engines' voices are language codes, carried by the catalogue).
  'reader.ttsVoices': {
    permission: 'model:infer',
    handler: async () => window.mnemo.tts.piperInstalled()
  },

  // Reference voices / clones available in Mnemosyne OS (`speakers/` library),
  // so character/studio cartridges can list and cast distinct voices per character.
  'reader.ttsClones': {
    permission: 'model:infer',
    handler: async () => window.mnemo.tts.clones()
  },

  // Prompt-driven Qwen3 Voice Design Studio for character creation in cartridges.
  'reader.voiceDesignStatus': {
    permission: 'model:infer',
    handler: async () => window.mnemo.tts.designStatus()
  },

  'reader.voiceDesignTake': {
    permission: 'model:infer',
    handler: async ({ payload }) => {
      const traits = Array.isArray(payload?.traits)
        ? payload.traits.filter((t: unknown): t is string => typeof t === 'string').slice(0, 12)
        : [];
      const free = typeof payload?.free === 'string' ? payload.free.slice(0, 300) : '';
      const lang = typeof payload?.lang === 'string' && payload.lang.trim() ? payload.lang.trim().slice(0, 12) : 'fr';
      const seed = typeof payload?.seed === 'number' && Number.isInteger(payload.seed) && payload.seed > 0
        ? payload.seed
        : undefined;
      const pin = typeof payload?.pin === 'string' && payload.pin.trim() ? payload.pin.trim().slice(0, 64) : undefined;
      return window.mnemo.tts.designTake({ traits, free, lang, ...(seed ? { seed } : {}), ...(pin ? { pin } : {}) });
    }
  },

  'reader.voiceDesignKeep': {
    permission: 'model:infer',
    handler: async ({ payload }) => {
      const takeId = typeof payload?.takeId === 'string' ? payload.takeId.trim() : '';
      const label = typeof payload?.label === 'string' ? payload.label.trim().slice(0, 64) : '';
      if (!takeId || !label) throw new Error('reader.voiceDesignKeep requires takeId and label');
      return window.mnemo.tts.designKeep(takeId, label);
    }
  },

  'reader.voiceDesignRelease': {
    permission: 'model:infer',
    handler: async () => window.mnemo.tts.designRelease()
  },

  // Preload a neural engine (spawn sidecar + load model) ahead of first synthesis.
  // A cold sidecar is ~30s — warming lets the reader show a loading state.
  'reader.ttsWarm': {
    permission: 'model:infer',
    handler: async ({ payload }) => window.mnemo.tts.localWarm(resolveEngine(payload?.engine))
  },

  // Synthesize one unit of text → raw PCM (base64) the cartridge plays via Web Audio.
  //
  // The cartridge chooses the WORDS, the engine and the pace; the host owns the
  // DELIVERY (clause-safe cutting, `…`, the lexicon, per-seam expressivity, the
  // breath, trim + fade) — see readerSpeech.ts. `next`, when the cartridge knows
  // what it will read after this, is what tells a sentence end from a seam.
  //
  // 🪤 `exaggeration` is NOT taken from the payload: it is baked into the clone's
  // conditioning, which the sidecar caches on (sample, mtime, exaggeration). A
  // cartridge sending its own while the chat sends the user's would flip that key
  // on every alternation and re-prepare the voice each time — tens of seconds.
  // How expressive the user's own cloned voice is stays the USER's setting.
  'reader.ttsSpeak': {
    permission: 'model:infer',
    handler: async ({ payload }) => {
      const text = typeof payload?.text === 'string' ? payload.text.slice(0, TTS_MAX) : '';
      if (!text.trim()) throw new Error('reader.ttsSpeak requires non-empty text');
      // ElevenLabs, only when the caller NAMES it (it got the id from
      // `reader.voiceConfig` with `cloud`). Rendered in main with the key main
      // holds; every refusal comes back as a named code, never a local voice.
      if (payload?.engine === 'elevenlabs') {
        const voice = typeof payload?.voice === 'string' ? payload.voice : '';
        if (!voice) throw new Error('ELEVENLABS_NO_VOICE: pick an ElevenLabs voice in Settings › Voice');
        const res = await window.mnemo.tts.elevenSpeak(applyLexicon(text), voice, undefined, readElevenModel());
        if (!res?.success || !res.pcmBase64) {
          const raw = res?.error || 'no audio returned';
          throw new Error(`${elevenLabsCodeOf(raw) ?? 'ELEVENLABS_HTTP'}: ${raw}`);
        }
        return { success: true, pcmBase64: res.pcmBase64, sampleRate: res.sampleRate ?? 24000 };
      }
      const next = typeof payload?.next === 'string' ? payload.next.slice(0, 200) : undefined;
      const voice = typeof payload?.voice === 'string' ? payload.voice : '';
      const speed = typeof payload?.speed === 'number' && payload.speed > 0 ? payload.speed : 1;
      const clone = typeof payload?.clone === 'string' && payload.clone.trim() ? payload.clone.trim().slice(0, 80) : undefined;
      return synthesizeUnit({ engine: resolveEngine(payload?.engine), text, next, voice, speed, ...(clone ? { clone } : {}) });
    }
  },

  // Vectorize + archive one chunk of book text into a Library vault (SHA-256 dedup host-side).
  // Tagged with the DOCUMENT spine — book text is not social data, so it must not
  // land as SOCIAL_NODE (which would trip the cross-vault "social leak" isolation
  // warning and pull book chunks into the social near-dedup).
  // Optional `sourceRef` (the cartridge's book id) is persisted with every chunk
  // so a future human-gated forget can target ONE book's chronicles.
  'reader.ingest': {
    permission: 'vault:write',
    handler: async ({ payload }) => {
      const content = typeof payload?.content === 'string' ? payload.content : '';
      if (!content) throw new Error('reader.ingest requires non-empty content');
      const vault = typeof payload?.vault === 'string' && payload.vault.trim() ? payload.vault : 'LIBRARY';
      const sourceRef = typeof payload?.sourceRef === 'string' && payload.sourceRef.trim()
        ? payload.sourceRef.trim().slice(0, 200)
        : undefined;
      const res = await window.mnemo.social.ingest({ vault, content, spineType: 'DOCUMENT', ...(sourceRef ? { sourceRef } : {}) });
      if (!res.success) throw new Error(res.error || 'Ingest failed');
      return res.data;
    }
  },

  // ── Speech in: the host's microphone, lent to a cartridge (doc 123) ─────
  // Whether a cartridge can dictate right now: an STT engine the person set up
  // in Settings › Voice (local Whisper or a cloud key), and whether another
  // cartridge already holds the microphone.
  'speech.status': {
    permission: 'model:infer',
    handler: async () => hostDictation().status()
  },
  // Start listening on the HOST's microphone for this cartridge. The frame
  // never touches the device: the host records (the mic light counts it),
  // and the words come back from `speech.listenStop`. One recording at a time
  // for the whole host (MIC_BUSY otherwise); the host ends a recording nobody
  // stops after 120 s and releases the device. Refuses with NO_ENGINE before
  // opening the mic when nothing could transcribe.
  'speech.listenStart': {
    permission: 'model:infer',
    handler: async ({ pluginId }) => hostDictation().start(pluginId)
  },
  // Stop this cartridge's recording and transcribe it with the engine Settings
  // › Voice resolves to (local when chosen or when no cloud key exists, else
  // cloud). Returns `{ text, seconds, engine, ceilingHit }`. NO_SPEECH for a
  // clip that is silence or a click, TRANSCRIPTION_FAILED with the engine's
  // reason, NOT_LISTENING when this cartridge holds no recording.
  'speech.listenStop': {
    permission: 'model:infer',
    handler: async ({ pluginId, payload }) => {
      const lang = typeof payload?.lang === 'string' && payload.lang.trim() ? payload.lang.trim().slice(0, 8) : undefined;
      return hostDictation().stop(pluginId, lang);
    }
  },
  // Drop this cartridge's recording without transcribing (the person changed
  // their mind, the panel closed). Releases the device; `{ cancelled }` says
  // whether there was anything to cancel.
  'speech.listenCancel': {
    permission: 'model:infer',
    handler: async ({ pluginId }) => hostDictation().cancel(pluginId)
  },
};
