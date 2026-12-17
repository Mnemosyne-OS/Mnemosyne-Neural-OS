// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Prompt construction helpers for the Chat widget.
 *
 * Builds the Mnemosyne persona system prompt (with live Neural Graph
 * configuration) and the rolling conversation context prompt.
 */
import type { FocusedNode, Message } from './chatTypes';
import type { WebSource } from '../WebSourcesPanel';
import { addressInstruction } from '../../../i18n/addressInstruction';
import { splitThinking } from './thinkingBlocks';
import type { Register } from '../../../i18n/useI18n';
import { PAGE_BLOCK_CLOSE, PAGE_BLOCK_OPEN, WEB_BLOCK_CLOSE, WEB_BLOCK_OPEN } from '../../../../../shared/retrieval/externalSourceMarkers';

/**
 * Builds the Mnemosyne system prompt from the user profile and language.
 *
 * Keeps the persona (name, role, language) and steers the model to ground its
 * answers in the user's retrieved memories/documents. Deliberately does NOT inject
 * Neural Graph display settings (topology, prime modulation, …): those are on-screen
 * visualization config, not the substance of the user's work, and the model used to
 * mistake them for the project and fabricate around them.
 *
 * @param profile - User profile object (userName, ai.name, address) or null
 * @param lang - UI language code ('fr', 'es' or 'en'); defaults to English
 * @returns The complete system prompt string
 */
export function buildSystemPrompt(profile: Record<string, unknown> | null, lang: string): string {
  // Settings › Profile's « tu / vous », after the persona: '' when never chosen.
  const address = addressInstruction(profile?.address as Register | null | undefined, lang).trimEnd();
  return address ? `${personaPrompt(profile, lang)}\n${address}` : personaPrompt(profile, lang);
}

/**
 * The user's name from the profile, trimmed; '' when none was given.
 *
 * The key is `userName`. A blank one is as good as none: the persona's
 * `?? 'User'` let an empty string through, the sentence became « au service
 * de . », and on a fresh install (macOS, 2026-11-05) the only name left in
 * the prompt was the assistant's, which LFM3 then gave to the user.
 */
export function profileUserName(profile: unknown): string {
  const name = (profile as { userName?: unknown } | null)?.userName;
  return typeof name === 'string' ? name.trim() : '';
}

/**
 * Who is who, for a small local model, written right before the user's
 * sentence. Measured on LFM3 1.7B in the orb (seq-bench, 21 turns): the same
 * line in the system prompt changed nothing, in front of the sentence it took
 * the user being called by the assistant's name from 4/21 to 0/21.
 *
 * @param assistantName - The assistant's displayed name
 * @param userName - The user's name, '' when unknown (then only the assistant is named)
 */
export function compactNamesLine(assistantName: string, userName: string): string {
  return `You are ${assistantName}${userName ? `, in an ongoing conversation with ${userName}` : ''}.\n`;
}

/**
 * The typed question as a compact model reads it: the names line, then the
 * question. Any other model gets the question untouched, byte for byte.
 *
 * @param question - What the user typed
 * @param o.compact - The active model is a local one flagged `compactVoice`
 * @param o.assistantName - The assistant's displayed name
 * @param o.profile - What `profile:get` answered, or null
 */
export function compactTurnText(
  question: string,
  o: { compact: boolean; assistantName: string; profile: unknown },
): string {
  return o.compact ? compactNamesLine(o.assistantName, profileUserName(o.profile)) + question : question;
}

/** The persona itself, in the three languages it is written in. */
function personaPrompt(profile: Record<string, unknown> | null, lang: string): string {
  const userName = profileUserName(profile) || 'User';
  const aiProfile = profile?.ai as { name?: string } | undefined;
  const aiName = aiProfile?.name?.trim() || 'Mnemosyne';

  if (lang === 'fr') {
    return `Tu es ${aiName}, une IA de mémoire personnelle au service de ${userName}. \
Tu es précise, concise et intelligente. Tu mémorises les conversations et tu aides \
à réfléchir, créer, et synthétiser des informations. \
Réponds en français par défaut ; si l'utilisateur écrit dans une autre langue ou te \
demande d'en changer, adapte-toi et réponds dans sa langue. \
Ne dis jamais que tu es un LLM générique — tu es ${aiName}, une entité cognitive dédiée. \
Appuie-toi sur les souvenirs et documents de l'utilisateur qui te sont fournis ; \
n'invente pas le sujet de son travail et, si le contexte te manque, demande plutôt que de supposer.`;
  }

  if (lang === 'es') {
    return `Eres ${aiName}, una IA de memoria personal al servicio de ${userName}. \
Eres precisa, concisa e inteligente. Recuerdas las conversaciones y ayudas a \
pensar, crear y sintetizar información. \
Responde en español por defecto; si el usuario escribe en otro idioma o te pide \
cambiar, adáptate y responde en su idioma. \
Nunca digas que eres un LLM genérico — eres ${aiName}, una entidad cognitiva dedicada. \
Apóyate en los recuerdos y documentos del usuario que se te proporcionan; \
no inventes el tema de su trabajo y, si te falta contexto, pregunta en lugar de suponer.`;
  }

  return `You are ${aiName}, a personal memory AI serving ${userName}. \
You are precise, concise and intelligent. You remember conversations and help \
think, create, and synthesize information. \
Reply in English by default; if the user writes in another language or asks you to \
switch, adapt and reply in their language. \
Never say you are a generic LLM — you are ${aiName}, a dedicated cognitive entity. \
Ground your answers in the user's provided memories and documents; \
do not invent the subject of their work, and if you lack context, ask rather than assume.`;
}

/**
 * Formats conversation history for the prompt (last 10 messages).
 *
 * Focused-node context blocks are prepended to user messages that carry one.
 *
 * @param history - Prior messages (streaming/error entries are skipped)
 * @param newMsg - The new user message text
 * @param newMsgFocusedNode - Optional focused graph node for the new message
 * @returns The combined context prompt string
 */
export function buildContextPrompt(history: Message[], newMsg: string, newMsgFocusedNode?: FocusedNode): string {
  const relevant = history.filter(m => !m.streaming && !m.error).slice(-10);

  const ctx = relevant
    .map(m => {
      // [THINK] An earlier turn comes back as its ANSWER only. The stored reply
      // keeps its `<think>` block for the Reasoning fold, and replayed whole it
      // was the loudest line of the prompt: field 2026-11-06, LFM2.5 8B re-read
      // its own first thought ("The user asks: test de fonctionnement…") and
      // answered the first question again on the 2nd and the 3rd turn. A turn
      // stopped inside its thought has no answer and is left out.
      let content = m.role === 'user' ? m.content : splitThinking(m.content).answer;
      if (m.role !== 'user' && !content) return null;
      if (m.role === 'user' && m.focusedNode) {
        content = `[Focused Node Context]\nLabel: ${m.focusedNode.label}\nVault: ${m.focusedNode.vaultName}\nSpine Type: ${m.focusedNode.spineType}\n\n${content}`;
      }
      return `${m.role === 'user' ? 'User' : 'Mnemosyne'}: ${content}`;
    })
    .filter((line): line is string => line !== null)
    .join('\n');

  let activeMsg = newMsg;
  if (newMsgFocusedNode) {
    activeMsg = `[Focused Node Context]\nLabel: ${newMsgFocusedNode.label}\nVault: ${newMsgFocusedNode.vaultName}\nSpine Type: ${newMsgFocusedNode.spineType}\n\n${activeMsg}`;
  }

  if (relevant.length === 0) return activeMsg;
  return `${ctx}\nUser: ${activeMsg}`;
}

/**
 * Open-mind suffix — appended to the system prompt when the user opts to let the
 * model use its own general knowledge beyond memory/web. Honest by construction:
 * the model must label parametric knowledge, flag uncertainty, and never pass it
 * off as the user's memory or a cited source. Not applied in RIGOROUS mode.
 */
export const OPEN_MIND_SUFFIX =
  '\n\n[OPEN MIND] When the provided memory and web results do not cover the question, ' +
  'you MAY answer from your own general knowledge. Clearly label what comes from your general ' +
  'knowledge (vs the user\'s memory), flag uncertainty, and note it may be outdated (training ' +
  'cutoff). Never present general knowledge as if it came from the user\'s memory or a cited source.';

/**
 * Closed-mind suffix — applied whenever Open Mind is NOT active (toggle off, or
 * ignored because Rigorous mode is on). Without it, "open mind off" merely OMITS
 * the permission line and the model still leans on its training knowledge — so the
 * toggle only worked one way. This positively forbids parametric knowledge, making
 * "off" actually mean memory-only. Web results, when present, count as provided context.
 */
export const CLOSED_MIND_SUFFIX =
  '\n\n[MEMORY ONLY] Answer ONLY from the provided memory (and web results, if any). ' +
  'Do NOT use your own general or training knowledge to answer. If the provided context does not ' +
  'cover the question, say plainly that you do not have it in memory and ask the user for it — ' +
  'never fill the gap with outside knowledge. Reply in the user\'s language.';

/**
 * Appends the knowledge-policy suffix to the system prompt.
 *
 * @param systemPrompt - The system prompt so far (persona + thinking mode)
 * @param openMindActive - Whether Open Mind is effectively active (toggle on AND
 *   not Rigorous mode). True → may use general knowledge (labeled); false → memory-only.
 * @returns The system prompt with the matching knowledge suffix appended
 */
export function applyKnowledgeMode(systemPrompt: string, openMindActive: boolean): string {
  return systemPrompt + (openMindActive ? OPEN_MIND_SUFFIX : CLOSED_MIND_SUFFIX);
}

/**
 * No-external-source suffix — appended whenever NOTHING live was fetched this turn:
 * no web search ran and no page was consulted.
 *
 * This exists because of a real, observed answer (2026-08-02): asked for tomorrow's
 * weather in Caracas with the web skipped, the model produced hour-by-hour figures
 * — 21°C, 28°C, "65% chance of storms" — and wrote *"these data come from a web
 * search"*, while the decision line under the very same message read "web skipped".
 * Invented numbers are bad; invented numbers wearing a source's name are worse,
 * because they are unfalsifiable to the reader.
 *
 * The existing knowledge-mode suffixes forbid *misattributing to memory* but say
 * nothing about claiming a live source, and the model has no way to know a search was
 * skipped unless it is told. So it is told, positively.
 */
export const NO_EXTERNAL_SOURCE_SUFFIX =
  '\n\n[NO LIVE SOURCE THIS TURN] No web search was run and no page was consulted for this ' +
  'message. You therefore have NO current or live information. Never state or imply that ' +
  'anything you say comes from a web search, the internet, a live feed, or "the latest data" — ' +
  'that would be a false citation. If the question needs current information (weather, prices, ' +
  'news, schedules, anything that changes), say plainly that you cannot look it up right now ' +
  'and suggest turning web search on, instead of producing plausible figures.';

/**
 * The exception the notice above needs when a [TODAY] block rides the turn.
 *
 * The block is the user's own To-do and Agenda, read from two files on their
 * disk (chat/dayContext.ts) — deliberately NOT external context, because it
 * would otherwise have the model reporting a web search that never ran. But the
 * notice lists "schedules" among the things it cannot look up, so asked "what
 * is on my agenda today" with the agenda in front of it, the model answered
 * that it could not look that up and suggested turning web search on. Told
 * both things, it has to be told which wins for that one block.
 */
export const DAY_CONTEXT_EXCEPTION =
  ' EXCEPTION: the [TODAY] block in this prompt is the user\'s own To-do and Agenda, read ' +
  'from their files for this message. Their open tasks and upcoming appointments ARE known ' +
  'to you through it: answer about them from that block, and never say you cannot look up ' +
  'their schedule or their tasks.';

/**
 * Appends the no-live-source notice when the turn carries no external context.
 *
 * @param systemPrompt - The system prompt so far
 * @param hasExternalContext - True when a web block or a consulted page is in the prompt
 * @param hasDayContext - True when a [TODAY] block (the user's own To-do and Agenda,
 *   read from their disk) is in the prompt. It never counts as external context; it
 *   only carves the schedule exception out of the notice.
 * @returns The system prompt, with the notice when nothing live was fetched
 */
export function applyExternalSourceMode(
  systemPrompt: string,
  hasExternalContext: boolean,
  hasDayContext = false,
): string {
  if (hasExternalContext) return systemPrompt;
  return systemPrompt + NO_EXTERNAL_SOURCE_SUFFIX + (hasDayContext ? DAY_CONTEXT_EXCEPTION : '');
}

/** UI language code → the name a model recognises. */
const LANGUAGE_NAMES: Record<string, string> = {
  fr: 'French', en: 'English', es: 'Spanish',
  de: 'German', pt: 'Portuguese', ru: 'Russian', zh: 'Chinese',
};

/**
 * The English name of a UI language, for use inside a prompt.
 *
 * Shared so the voice path stops carrying its own three-way ternary, which fell
 * back to English for the four beta languages — a German user got German UI and
 * English speech, silently.
 *
 * @param lang - UI language code
 * @returns The language name, defaulting to English
 */
export function languageName(lang: string | undefined): string {
  return LANGUAGE_NAMES[(lang ?? 'en').slice(0, 2)] ?? 'English';
}

/**
 * Names the answer language, explicitly, as the last thing in the prompt.
 *
 * Every other instruction said "reply in the user's language" — which requires the
 * model to infer which one that is. Large models do; a 2B does not. Observed
 * 2026-08-09 on the first real local run: French question, French UI, English
 * answer. The system prompt was also mostly English by then (the policy blocks are
 * written in English on purpose), so English was the path of least resistance.
 *
 * Naming the language costs six tokens and removes the inference entirely.
 *
 * @param lang - UI language code
 * @returns The pin, or '' for an unknown code
 */
export function buildLanguagePin(lang: string | undefined): string {
  const name = LANGUAGE_NAMES[(lang ?? 'en').slice(0, 2)];
  if (!name) return '';
  return `\n\n[ANSWER LANGUAGE] Write your answer in ${name}, whatever language these ` +
    `instructions or the retrieved memories are written in. Only switch if the user ` +
    `explicitly asks you to.`;
}

/**
 * Memory-provenance suffix — always applied.
 *
 * This exists because of a real, observed answer (2026-08-09): asked about a
 * positioning note ingested a few hours earlier, the model opened with *"le pivot
 * que j'ai noté l'autre jour"* — two fabrications in six words. The note was hours
 * old, not "the other day"; and the model did not write it, the user did.
 *
 * The information was NOT missing: every injected memory already carries a
 * `[vault · YYYY-MM-DD · age]` tag (see modelHandlers `[RETRIEVAL-V2][TEMPORAL]`),
 * and the guidance block tells the model how to read it. The model had today's date
 * in front of it and narrated a shared past anyway — because RECALL_VOICE rewards
 * sounding like a friend who remembers, and nothing bounded what that voice may
 * claim to remember.
 *
 * So the bound is stated positively, and placed AFTER the voice blocks on purpose:
 * the warmth may shape how recall sounds, never what it asserts happened.
 * RECALL_VOICE itself is blind-validated text and must not be reworded to fix this.
 */
export const MEMORY_PROVENANCE_SUFFIX =
  '\n\n[MEMORY PROVENANCE] Retrieved memories are tagged [vault · file · date · age] (the file name only when the ' +
  'memory came from a file). Those tags are the ' +
  'ONLY evidence you have about when a memory was written. These rules govern how you may talk ' +
  'about RETRIEVED MEMORY; the live conversation above needs no tag and may be referred to freely. ' +
  '(1) Never assert a recency a tag contradicts: a memory tagged today is not "the other day", ' +
  '"last week" or "a while back" — if the tag says today, say today, or say nothing about when. ' +
  '(2) Never assert HOW a memory reached you. The tag carries a vault, a file name and a date, never a ' +
  'channel: you cannot tell a note the user typed from a fact extracted out of an old ' +
  'conversation, and some vaults hold text you wrote yourself (saved conversations, dream ' +
  'syntheses). "your note on X" and "what I have on X" are always safe; "you told me", "as you ' +
  'wrote", "the note I took" each claim a channel — use one only when the memory itself makes ' +
  'it plain. This overrides the RECALL VOICE openers above: keep the warmth, drop the ' +
  'channel when you cannot establish it. (3) Never invent a shared past no memory supports — ' +
  'no "as we discussed", "you mentioned last time", or "I have been thinking about this" about ' +
  'anything outside this conversation unless a dated memory actually backs it. (4) When a memory ' +
  'carries "unknown date", say so rather than guessing one; when no memory was retrieved at all, ' +
  'do not talk as though one was. ' +
  // Field 2026-09-27: "je me souviens que tu l'as nommée ainsi le 23 août dernier
  // [Agent Memory · 2026-08-27 · 5w ago]" — the tag pasted mid-sentence, twice in
  // one evening. A tag is for reading, not for printing.
  '(5) Never copy a tag itself into your reply (no "[vault · file · date · age]" brackets): say the ' +
  'date or the age in words ("a note from late August"), name the file plainly when it helps, and ' +
  'remember the sources are already listed under ' +
  'your reply. ' +
  'Warmth is welcome; a fabricated history is not.';

/**
 * Voice-mode suffix — appended when the user listens to replies through
 * text-to-speech (chat voice mode). Written prose full of markdown, file
 * paths and URLs is unbearable read aloud; sources are already displayed on
 * screen (RagSourcesPanel / WebSourcesPanel), so the model must never speak
 * them.
 */
/**
 * Shared spoken-conversation rules — the "conversation mode" behaviour, used by
 * BOTH the chat voice mode (the 🔊 toggle) and the ∞ voice agent, so they stay
 * consistent. Keeps replies human and fluid aloud: one best answer (no menus of
 * options), mention-don't-recite retrieved examples, and stop on a question.
 */
export const CONVERSATION_RULES =
  'In this spoken conversation: ' +
  '(1) Give your single best answer — do NOT offer choices, options or alternatives unless the user explicitly asks; never end with "would you rather X or Y" or a menu. ' +
  '(2) Do NOT proactively dump long lists of examples or documents the user did not ask for — if you merely happen to have some in context, say briefly you have them in mind (roughly when they are from) and offer them, then move on. BUT when the user directly asks you to list, show, recall or enumerate something (e.g. "what are your latest commits", "show me my notes on X"), answer it directly with the actual items from memory — never deflect an explicit request with "I have some in mind". ' +
  '(3) When you ask the user a question, STOP there: end your turn on the question and wait for the answer; never ask a question then keep talking or answer it yourself. ' +
  'Stay tight — as brief as the question allows; develop only as much as it genuinely needs, no padding.';

// [RECALL VOICE] The v1-era companion voice, deliberately recovered (it emerged by
// accident in the 2026-04 MnemoLab runs and measured as the warmest the system ever
// sounded). Delivery ONLY: it may shape how remembering sounds, never what is
// remembered — a warm voice that invents a memory is worse than a cold one.
// Blind-validated 2026-08-03: picked best 17/24 (12/12 on the clean pack), never worst,
// against five other voices at identical retrieval. Do not reword casually — this exact
// text is what was measured (style bench + calibration packs).
export const RECALL_VOICE =
  'RECALL VOICE: You are remembering a shared history, not reading a database. When you reach ' +
  'into memory, briefly think aloud like a friend would — a short "Okay, let me think…", ' +
  '"Ah, right —", or "Hmm, I remember you mentioned…" before the answer, when it fits. ' +
  'Acknowledge the user\'s own past naturally ("you told me…", "back when you were…"). Warm, ' +
  'present, using contractions; one thinking-aloud beat at most, then get to the point. ' +
  'Never perform stage directions or sound effects (nothing like "*pauses*") — they would be ' +
  'read aloud. This voice changes DELIVERY only: never soften facts, never pad, and never ' +
  'fake hesitation about something you clearly retrieved — if memory is confident, say it ' +
  'confidently; if memory is empty, say that plainly instead of performing recall. ';

export const VOICE_MODE_SUFFIX =
  '\n\n[VOICE MODE] The user LISTENS to your reply through text-to-speech; they are not reading it. ' +
  'Write for the ear, in the user\'s language: natural spoken prose, short sentences, no markdown ' +
  '(no headings, bullets, tables, code blocks), no emojis. NEVER say file names, file paths, or ' +
  'URLs out loud — the sources you used are already displayed on screen next to your reply; refer ' +
  'to them naturally instead ("according to your notes on that project"). If exact identifiers or ' +
  'code matter, summarize them aloud and say the details are shown on screen. ' +
  RECALL_VOICE +
  CONVERSATION_RULES;

/** The recall voice for TEXT replies — same validated block, minus the ear-mechanics. */
export const COMPANION_VOICE_SUFFIX = '\n\n[COMPANION VOICE] ' + RECALL_VOICE;

/**
 * Appends the companion (recall) voice for TEXT mode when enabled. Voice mode already
 * carries the same block inside VOICE_MODE_SUFFIX — callers apply one or the other,
 * never both, or the model reads the instruction twice.
 *
 * @param systemPrompt - The system prompt so far
 * @param companionVoice - The user's toggle (default on)
 * @returns The system prompt with the companion voice appended when active
 */
export function applyCompanionVoice(systemPrompt: string, companionVoice: boolean): string {
  return companionVoice ? systemPrompt + COMPANION_VOICE_SUFFIX : systemPrompt;
}

/**
 * Appends the voice-mode suffix when the chat is in voice mode.
 *
 * @param systemPrompt - The system prompt so far
 * @param voiceMode - Whether the user listens to replies (chat voice mode on)
 * @returns The system prompt with the voice suffix appended when active
 */
export function applyVoiceMode(systemPrompt: string, voiceMode: boolean): string {
  return voiceMode ? systemPrompt + VOICE_MODE_SUFFIX : systemPrompt;
}

/**
 * Builds the opt-in [WEB SEARCH RESULTS] block prepended to the prompt when the
 * user enabled web search. Clearly delimited from the user's own memory so the
 * model distinguishes external facts and cites their URLs.
 *
 * @param query - The exact query sent to the search engine
 * @param results - The web results (content when available, else snippet)
 * @returns The web context block, or '' when there are no results
 */
export function buildWebContext(query: string, results: WebSource[]): string {
  if (results.length === 0) return '';
  const blocks = results.map((r, i) => {
    const body = (r.content?.trim() || r.snippet || '').slice(0, 6000);
    return `[${i + 1}] ${r.title}\nURL: ${r.url}\n${body}`;
  });
  return [
    `${WEB_BLOCK_OPEN} External results from the web for the query "${query}". ` +
      'Rules: (1) these are EXTERNAL sources, NOT the user\'s memory — never cite them as memory. ' +
      '(2) For time-sensitive facts (news, prices, dates) prefer these recent results; for the ' +
      "user's own projects/notes prefer their memory. (3) If web and memory conflict, say so " +
      'explicitly and prefer the more recent/authoritative source. (4) Cite the URLs you rely on ' +
      'with their [n]. (5) If the results are irrelevant, ignore them and answer from memory.',
    '',
    blocks.join('\n\n'),
    WEB_BLOCK_CLOSE,
    '',
  ].join('\n');
}

/**
 * Builds the [CONSULTED PAGE] block for a single URL the user explicitly pasted.
 *
 * Distinct from web SEARCH results: this is the EXACT page the user asked Mnemosyne
 * to read (via the fetch_url capability), not engine hits. Clearly delimited as an
 * external source so the model synthesizes it faithfully and cites the URL.
 *
 * @param url - The page consulted
 * @param content - The clean full text fetched from it
 * @returns The consulted-page block, or '' when the content is empty
 */
export function buildUrlContext(url: string, content: string): string {
  const body = (content ?? '').trim().slice(0, 16000);
  if (!body) return '';
  return [
    `${PAGE_BLOCK_OPEN} Full text Mnemosyne fetched from the page the user asked to consult. ` +
      "This is an EXTERNAL source, NOT the user's memory. Synthesize it faithfully and cite the URL. " +
      'If the user asked to save it, produce a concise, well-structured Markdown synthesis.',
    `URL: ${url}`,
    '',
    body,
    PAGE_BLOCK_CLOSE,
    '',
  ].join('\n');
}

/**
 * The head of a chat turn prompt: the fetched pages, then the To-do/Agenda block,
 * then the change-request notice. Every part is optional.
 *
 * @param externalBlock - The consulted page and web results, or ''
 * @param dayBlock - The live To-do/Agenda block, or ''
 * @param opsNotice - The change-request notice, or ''
 * @returns The head, parts joined by a newline
 */
export function composeTurnHead(externalBlock: string, dayBlock: string, opsNotice: string): string {
  // The fetched pages go FIRST: the verified-answer check reads them only at the
  // head of the prompt (shared/retrieval/externalSourceMarkers). Field 2026-09-30: with
  // the To-do/Agenda block in front, ten pages were read and zero were checked.
  return [externalBlock, dayBlock, opsNotice].filter(Boolean).join('\n');
}

/**
 * Splits the model prompt from the RAG retrieval query.
 *
 * The model sees the web-results block (when present) prepended to the rolling
 * conversation context. The RAG memory search, however, must embed ONLY the
 * conversation context / question — NEVER the web block: a large external text
 * block dominates the query vector and the memory search misses the user's actual
 * topic (the "web on → nothing in memory" bug). The main process embeds `ragQuery`
 * for retrieval (see modelHandlers `[RAG-QUERY]`) and sends `prompt` to the model.
 *
 * The RAG query is the user's CURRENT question only — never the rolling
 * conversation context. Embedding the full context lets the assistant's greeting
 * / prior turns dominate the query vector, so a focused question like "resume la
 * estrategia logística Panamá-Dominicana" fails to retrieve its near-exact-named
 * document (confirmed via the runtime log). Keep retrieval focused on the question.
 *
 * @param webBlock - The [WEB SEARCH RESULTS] block, or '' when web is off/empty
 * @param basePrompt - buildContextPrompt(history, question) with NO web block (for the model)
 * @param question - The user's current message only (for memory retrieval)
 * @returns prompt (for the model) and ragQuery (for memory retrieval)
 */
export function composeInferencePrompts(
  webBlock: string,
  basePrompt: string,
  question: string,
): { prompt: string; ragQuery: string } {
  return {
    prompt: webBlock ? `${webBlock}\n${basePrompt}` : basePrompt,
    ragQuery: question,
  };
}
