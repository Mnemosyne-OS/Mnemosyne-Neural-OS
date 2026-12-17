// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceCommands — interpret a voice transcript into an app action.
 *
 * Deterministic, offline keyword matching (FR/EN/ES) over the existing action
 * catalogue (widgets + system commands). Anything it can't map falls through to
 * `ask` → a short spoken answer from the model. Extensible: add entries to
 * SYSTEM_INTENTS or alias maps.
 */

import { weatherRequest } from './voiceWeather';
import { isImageCreation } from '../../../lib/imageDefault';
import { matchIntent, tokenizeIntent, type IntentEntry } from '../../../lib/intentMatch';
import type { WindowOp } from '../../../lib/keybindings';
import { matchCustomCommand, type CustomCommand } from '../../../lib/customCommands';
import { NAME_PREFIXES } from '../../../../../shared/wake/wakeSettingsModel';

export type VoiceResult =
  /** dispatchAction(id) — or, when `appId` is set, an installed cartridge to
   *  hand to `launchAppById` (the canvas toggle only knows built-in ids).
   *  `alsoAsk` = the command was the FIRST clause of a longer sentence ("ouvre
   *  mon agenda et montre-moi mes rdv"): open the window, then hand the whole
   *  sentence to the model as well. */
  | { kind: 'action'; id: string; spoken: string; appId?: string; alsoAsk?: string }
  /** close / fullscreen / restore — on the window named (`id`), or on the one
   *  the person used last when no window is named (`requestWindowOp`). */
  | { kind: 'window'; op: WindowOp; id?: string; appId?: string; spoken: string }
  /** A taught phrase that launches a program of the OS shelf (`externalApps:launch`). */
  | { kind: 'launch'; path: string; spoken: string }
  /** A taught phrase whose target is a routine (doc 154 lot 5): `id` in lib/routines. */
  | { kind: 'routine'; id: string; spoken: string }
  | { kind: 'task'; text: string; spoken: string }    // addTask(defaultList, { text }); `spoken` = translator-less fallback, see voiceTaskTarget
  /** A request for the local Hermes agent (doc 123 lot 5): the words after the
   *  name, handed to `/v1/runs`. The orb says what it did; nothing here is spoken. */
  | { kind: 'hermes'; text: string }
  /** A weather question (voiceWeather): the card is drawn from MET Norway's
   *  answer. `place` null = no place was said, and the orb asks for one. */
  | { kind: 'weather'; place: string | null }
  /** « Qu'est-ce que je regarde ? » (doc 154 lot 7): open the screen dialog;
   *  `text` is the whole utterance, the question the person will check there. */
  | { kind: 'screen'; text: string }
  | { kind: 'ask'; text: string };                    // short model answer + TTS

export interface VoiceActionItem { id: string; label: string }

/**
 * Traditional Chinese folded to simplified, for MATCHING only (doc 121 §10.5).
 *
 * 🚨 Whisper writes Mandarin in traditional characters as often as not, and the
 * router and its vocabulary are simplified. Measured 2026-10-16 on 32 clips:
 * Whisper Small, the default engine, wrote 14 in traditional (« 關閉筆記 »,
 * « 恢復正常大小 »), Medium 11, Large v3 Turbo 7. Folding here reaches every
 * engine, the cloud one and the typed chat. The screen and the model keep
 * Whisper's text: only what the router reads is folded.
 *
 * A CLOSED list. Each entry is a simplified character followed by its
 * traditional forms, for the characters the Chinese vocabulary uses
 * (intentVocabulary, this file, voiceTurnText). Taken from Windows' own mapping
 * (LCMapStringEx, LCMAP_SIMPLIFIED_CHINESE) and corrected where it is wrong: it
 * folds 麼 to the variant 麽, it folds nothing to 后 and 伙 (both are also
 * traditional characters, so 後 and 夥 were left alone), 鑑 is 鉴, not 监, and
 * 暘 is 旸, not the 阳 it gives (only 陽 folds to 阳).
 * 🪤 A Chinese character added to the vocabulary must be classified, here or in
 * the test's same-in-both list: `voiceCommands.traditional.test.ts` fails until
 * it is.
 * ⚠️ Characters, not words: Taiwan's own words (視窗, 螢幕, 行事曆) do not become
 * 窗口, 屏幕, 日历.
 */
const HAN_TRADITIONAL_ENTRIES = `
  并並併 布佈 系係繫 个個箇 储儲 册冊 克剋 创創 划劃 动動 务務 协協 问問 启啟 单單 吗嗎 图圖 报報 场場 梦夢 夹夾 你妳 写寫 对對 导導
  带帶 帮幫 几幾 库庫 复復複 态態 忆憶 应應 扫掃 换換 背揹 扑撲 扩擴 断斷 历曆歷 书書 会會 梁樑 样樣 桥橋 机機 档檔 检檢 台檯臺颱
  没沒 浏瀏 为為 烦煩 状狀 获獲穫 现現 画畫 麻痲 发發髮 监監 了瞭 笔筆 节節 签簽籤 约約 纸紙 结結 络絡 给給 经經 网網 线線 编編 缓緩
  缩縮 总總 绘繪 联聯 声聲 修脩 脑腦 着著 处處 装裝 制製 见見 视視 览覽 触觸 订訂 计計 记記 设設 许許 诊診 试試 话話 志誌 语語 误誤
  谁誰 调調 请請 谢謝 谱譜 议議 变變 费費 贴貼 账賬 载載 辑輯 输輸 转轉 办辦 回迴 这這 连連 进進 还還 邮郵 邻鄰 释釋 录錄 钱錢 错錯
  表錶 链鍊鏈 钟鐘 钥鑰 门門 闭閉 开開 间間 合閤 阅閱 关關 险險 电電 巩鞏 页頁 项項 频頻 题題 额額 类類 显顯 风風 余餘 馆館 闹鬧
  麦麥 面麵 点點 出齣 么麼麽 后後 伙夥 资資 盘槃盤 头頭 虚虛 拟擬
  审審 过過 核覈
  球毬 标標 注註
  灯燈
  码碼 响響 赖賴 数數
  阳陽 译譯 馈饋餽 体體
  压壓 队隊
  诈詐 骗騙 局侷挶跼 钓釣 鱼魚
  板闆 遥遙
  简簡
  剧劇
`;

/** Traditional character → its simplified form, built from the entries above. */
export const HAN_TRADITIONAL_TO_SIMPLIFIED: ReadonlyMap<string, string> = new Map(
  // One UTF-16 unit per character: every entry is in the Basic Multilingual Plane.
  HAN_TRADITIONAL_ENTRIES.split(/\s+/).filter(Boolean)
    .flatMap(entry => [...entry.slice(1)].map(t => [t, entry.charAt(0)] as const)),
);
const HAN_TRADITIONAL_RE = new RegExp(`[${[...HAN_TRADITIONAL_TO_SIMPLIFIED.keys()].join('')}]`, 'gu');

/** The traditional characters of the closed list, written in their simplified form. */
export function foldTraditionalHan(s: string): string {
  return s.replace(HAN_TRADITIONAL_RE, c => HAN_TRADITIONAL_TO_SIMPLIFIED.get(c) ?? c);
}

/** Strip accents + lowercase for forgiving matching. « ß » becomes « ss »: it
 *  has no decomposition, Whisper writes « schließe » or « schliesse » alike, and
 *  a letter that survives folding is a letter the ASCII `\b` does not see. */
function norm(s: string): string {
  return foldTraditionalHan(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').trim();
}

/** A letter or a digit, in any script. */
const WORD_CHAR = String.raw`[\p{L}\p{N}]`;
/** Chinese writes no spaces: its words have no boundary to look for. */
const HAN = /\p{Script=Han}/u;

/**
 * An alternation of words, each one standing alone in the sentence: never the
 * middle of a longer word. For a regex with the `u` flag.
 *
 * 🪤 Not `\b`: JavaScript's `\b` only knows ASCII letters, so `\bоткрой\b`
 * never matches « открой заметки » (Cyrillic letters are all "non-word" to it).
 * A Chinese word is matched where it stands, without boundaries, as
 * intentMatch's containment pass already does (« 打开我的笔记 » is one run of
 * letters). The words are folded like the text they are matched against.
 */
function wordsPattern(words: readonly string[]): string {
  const one = (w: string) => HAN.test(w) ? w : String.raw`(?<!${WORD_CHAR})${w}(?!${WORD_CHAR})`;
  return '(?:' + words.map(norm).map(one).join('|') + ')';
}

/** Verbs that signal "open/launch/show this widget" (FR/EN/ES/DE). Exported so
 *  the chat's [COMMANDS] block names the SAME verbs this router reads. Written
 *  as people spell them (« öffne »): the matcher folds them like the text.
 *  🪤 « va » and "go" alone were verbs here until 2026-09-25: « comment va ma
 *  mémoire ? », typed, opened the Neural Map instead of being answered, and
 *  "let's go over my notes" opened Notes (verifier pass, doc 121). They only
 *  count with the preposition that makes them a move to a place. */
export const OPEN_VERBS = ['ouvre', 'ouvrir', 'lance', 'lancer', 'montre', 'montrer', 'affiche', 'afficher', 'open', 'launch', 'show', 'abre', 'abrir', 'muestra', 'mostrar', 'va sur', 'va dans', 'go to',
  // The forms Whisper writes for the same order (field 2026-10-15: « Ouvres
  // Atlas, affiche le cœur… » went to the model as a question, « Ouvre Atlas… »
  // a minute before had opened it) and the polite plural.
  'ouvres', 'ouvrez', 'lances', 'lancez', 'montres', 'montrez', 'affiches', 'affichez',
  // de (2026-10-16). « mach … auf » is a separable verb, read by OPEN_FRAMES.
  'öffne', 'öffnen', 'öffnet', 'zeig', 'zeige', 'zeigen', 'starte', 'starten', 'geh zu', 'gehe zu', 'wechsle zu',
  // pt (« abre », « abrir », « mostrar » are already here). ⛔ No « vai para »:
  // « a nota vai para o João » would open Notes, as « va para » would in Spanish.
  'abra', 'mostra', 'mostre', 'exibe', 'exiba', 'exibir', 'inicia', 'inicie', 'iniciar',
  // ru: the imperative, its polite plural and the infinitive (« можешь открыть »).
  'открой', 'откройте', 'открыть', 'покажи', 'покажите', 'показать', 'запусти', 'запустите', 'запустить',
  'перейди в', 'перейди к', 'зайди в',
  // zh: read FIRST in the sentence only (see OPEN_FRAMES). ⛔ No « 切换到 »
  // (switch to): « 切换到全屏 » is a full screen, and an open verb first is an open.
  '打开', '开启', '显示', '启动', '调出'];

/**
 * OPEN_VERBS split by language, for the [COMMANDS] block only (doc 207 lot 0).
 * The router keeps reading every language: a person may type in any of them.
 * The model only needs the verbs of the UI language, to tell the person what
 * to type. The full list cost 618 characters in every prompt, Russian and
 * Chinese included in a French one. A drift test holds the union equal to
 * OPEN_VERBS, so a verb added to the router without a language fails.
 */
export const OPEN_VERBS_BY_LANG: Readonly<Record<'fr' | 'en' | 'es' | 'de' | 'pt' | 'ru' | 'zh', readonly string[]>> = {
  fr: ['ouvre', 'ouvrir', 'lance', 'lancer', 'montre', 'montrer', 'affiche', 'afficher', 'va sur', 'va dans',
    'ouvres', 'ouvrez', 'lances', 'lancez', 'montres', 'montrez', 'affiches', 'affichez'],
  en: ['open', 'launch', 'show', 'go to'],
  es: ['abre', 'abrir', 'muestra', 'mostrar'],
  de: ['öffne', 'öffnen', 'öffnet', 'zeig', 'zeige', 'zeigen', 'starte', 'starten', 'geh zu', 'gehe zu', 'wechsle zu'],
  pt: ['abre', 'abrir', 'mostrar', 'abra', 'mostra', 'mostre', 'exibe', 'exiba', 'exibir', 'inicia', 'inicie', 'iniciar'],
  ru: ['открой', 'откройте', 'открыть', 'покажи', 'покажите', 'показать', 'запусти', 'запустите', 'запустить',
    'перейди в', 'перейди к', 'зайди в'],
  zh: ['打开', '开启', '显示', '启动', '调出'],
};

/**
 * The open verbs to name in the prompt for one UI language.
 *
 * @param lang - The UI language (`fr`, `fr-FR`…); unknown or absent reads English
 * @returns That language's verbs, never another language's
 */
export function openVerbsFor(lang: string | undefined): readonly string[] {
  const code = (lang ?? 'en').slice(0, 2).toLowerCase();
  return (OPEN_VERBS_BY_LANG as Record<string, readonly string[]>)[code] ?? OPEN_VERBS_BY_LANG.en;
}

/** Widget aliases → canonical widget id (augments label matching). Kept to
 *  distinctive nouns — generic verbs like "parler"/"parle" were removed because
 *  they hijack normal speech ("en train de parler" is not "open chat"). */
const WIDGET_ALIASES: Record<string, string[]> = {
  chat:       ['chat', 'conversation', 'discussion'],
  notes:      ['note', 'notes', 'nota', 'notas'],
  neural:     ['neural', 'graphe', 'graph', 'memoire', 'memory', 'cerveau', 'brain', 'carte'],
  vault:      ['vault', 'coffre', 'coffre-fort', 'baul', 'boveda'],
  wallet:     ['wallet', 'portefeuille', 'cartera', 'billetera'],
  todo:       ['todo', 'tache', 'taches', 'tarea', 'tareas', 'task', 'tasks'],
  governance: ['gouvernance', 'governance', 'gobernanza'],
  settings:   ['reglage', 'reglages', 'parametre', 'parametres', 'settings', 'ajuste', 'ajustes', 'configuration', 'einstellungen', 'configuracoes', 'definicoes', 'настройки', 'настроек'],
  mnemohub:   ['hub', 'mnemohub', 'apps', 'applications'],
  epiphany:   ['epiphanie', 'epiphany', 'epifania'],
  // 2026-09-17: the dock label "Agenda" already matched through the label
  // fallback below, but only in the languages whose word IS "agenda".
  agenda:     ['agenda', 'calendrier', 'calendar', 'calendario', 'rdv', 'rendez-vous', 'cita', 'citas'],
};
/** One compiled pattern per widget: the router runs on every utterance. */
const ALIAS_RES: ReadonlyArray<[string, RegExp]> = Object.entries(WIDGET_ALIASES).map(([wid, aliases]) => [wid, new RegExp(wordsPattern(aliases), 'u')]);

/**
 * Self-contained system intents (no widget).
 *
 * `spokenKey` is a locale key (never a literal): the confirmation is SPOKEN
 * back to the user, and until this the text was hardcoded French regardless
 * of `lang` — an English or Spanish speaker who said "new chat" or "grid"
 * heard the answer in French. `spokenFallback` is what a caller with no `t()`
 * (e.g. this file's own tests) gets, matching the original text exactly.
 */
const SYSTEM_INTENTS: Array<{ test: RegExp; id: string; spokenKey: string; spokenFallback: string }> = [
  { test: /\b(nouveau|nouvelle|new|nuevo|nueva)\b.*\b(chat|conversation|conversacion)\b/, id: 'cmd.newChat', spokenKey: 'voiceAgent.cmd.newChat', spokenFallback: 'Nouvelle conversation' },
  { test: /\b(grille|grid|organise|organiser|ordena|cuadricula)\b/, id: 'cmd.grid', spokenKey: 'voiceAgent.cmd.grid', spokenFallback: 'Organisation en grille' },
  { test: /\b(gouvernance|governance|gobernanza)\b/, id: 'cmd.governance', spokenKey: 'voiceAgent.cmd.governance', spokenFallback: 'Gouvernance' },
  // Sentinel, the Guard mode (doc 152 §9). Disarm is tested FIRST: « désactive »
  // must never read as « active ». Arming by voice is a comfort, never a lock:
  // disarming by voice while armed is told on Telegram like a click (§3.3).
  { test: /\b(desactive|desactiver|desarme|desarmer|disarm|disable|desactiva|desactivar|desarma|desarmar)\b.*\b(garde|sentinel|sentinelle|guard|guardia)\b/, id: 'cmd.guardDisarm', spokenKey: 'voiceAgent.cmd.guardDisarm', spokenFallback: 'Sentinel désarmé' },
  { test: /\b(active|activer|arme|armer|arm|enable|activa|activar|arma|armar)\b.*\b(garde|sentinel|sentinelle|guard|guardia)\b/, id: 'cmd.guardArm', spokenKey: 'voiceAgent.cmd.guardArm', spokenFallback: "Sentinel s'arme" },
];

/**
 * Task-creation trigger — "ajoute une tâche X" / "add a task X" / "crea una
 * tarea X". Matched against the RAW transcript (not the normalized `text`
 * below) so the captured task text keeps its original accents and case; only
 * the trigger phrase itself needs to tolerate both. Deliberately UNBOUNDED by
 * MAX_COMMAND_WORDS — a task worth writing down is often longer than a
 * widget-open command — because the trigger phrase is specific enough on its
 * own not to hijack normal speech (see the length gate's own reasoning).
 *
 * `spoken` here is the FALLBACK line, in the trigger's own language: the list
 * the task lands in is not known at this point, and the localized confirmation
 * (`voiceAgent.cmd.taskAdded`, all locales, names the list) is built by the
 * caller once it is — see voiceTaskTarget. Before that, these three strings
 * were the whole confirmation, so a German or Chinese speaker heard English.
 */
const TASK_TRIGGERS: Array<{ test: RegExp; spoken: (text: string) => string }> = [
  { test: /\b(?:ajoute|ajouter|cr[ée]e|cr[ée]er|nouvelle)\b.*?\bt[âa]ches?\b\s*:?\s+(.+)/i,
    spoken: (t) => `Tâche ajoutée : ${t}` },
  { test: /\b(?:add|create|new)\b.*?\btasks?\b\s*:?\s+(.+)/i,
    spoken: (t) => `Task added: ${t}` },
  { test: /\b(?:agrega|agregar|crea|crear|a[ñn]ade|a[ñn]adir|nueva)\b.*?\btareas?\b\s*:?\s+(.+)/i,
    spoken: (t) => `Tarea añadida: ${t}` },
];

/**
 * A request for HERMES, the local agent (doc 123 lot 5, 2026-09-23: « je veux
 * que l'orbe comprenne et pilote Hermes sur ma demande »). The router never
 * calls a model to decide (doc 121 §4), so the trigger is the NAME, said
 * first: « Hermes, envoie un mail à … », « demande à Hermes de … », « dis à
 * Hermes de … », "ask Hermes to …", "tell Hermes to …", « pídele a Hermes que
 * … ». Everything without the name stays exactly what it was, so a person who
 * never installed Hermes is never routed to it. Checked on the raw transcript,
 * ahead of the length gate — a task for an agent is long by nature.
 *
 * Whisper spells the name « Hermès » or « hermes » indifferently; the class
 * accepts both. The captured request keeps its own case and accents.
 */
/**
 * The name as Whisper writes it: « Hermes », « Hermès », « Ermès », « Hermesse »,
 * « Hermez » — a Greek name in a French sentence gets every spelling. Field,
 * Tony, 2026-09-23 21:21, whisper medium on cuda: « Demande à DE DE créer une
 * image… » — the name was DROPPED altogether, and the sentence went to the
 * model, which politely told him to say « Hermes, … ». So the French
 * delegation forms (« demande à X de … », « dis à X de … ») accept in the name
 * slot either the name or a GARBLE from a closed list (« de », « à », « et »,
 * « le »…): the orb has ONE delegate, and « demande à … de faire » said to the
 * orb is a delegation whoever Whisper heard. A real other name (« dis à Marc
 * de venir ») stays conversation — the model then says how to reach Hermes.
 * 🪤 The garble was `\S{1,3}` until 2026-09-25: every short first name fit
 * it, so « dis à Eva que je serai en retard » started a Hermes RUN (verifier
 * pass, doc 121). Only the small words Whisper writes in place of the name.
 */
// « rms » / « RMS » / « R.M.S. »: Whisper Small's spelling of « Hermès » on
// Tony's machine (main-2026-09-23.log, twice in six real requests, both routed
// to Hermes that night). It is the NAME, never a garble: widening GARBLE would
// bring back « dis à Eva … » (verifier pass, doc 123, 2026-09-27).
const NAME = String.raw`(?:h?[eèé]rm[èeé]s{0,2}z?e?|r\.?m\.?s\.?)`;
const GARBLE = String.raw`(?:de|d|du|des|[àa]|au|et|e|eh|le|la|les|l|un|une|air|[èe]re?|mes|mess)`;
/**
 * Every lowercase letter `norm` folds to another single letter, grouped by the
 * letter it folds to: « и » → « й ѝ ӣ ӥ », « a » → « à á â ã ä å ā … ». Built
 * once, on the first chosen name.
 *
 * 🪤 The trigger reads the RAW transcript and the name is folded, so a letter
 * the fold changes must be spelled out in both forms. A hand table of Latin
 * vowels did that until 2026-10-16 and missed every other mark: « Майя »,
 * « Алексей », « Артём » and « João » were never heard (doc 121 §10.6).
 * The blocks are the four where a letter carries a mark `norm` strips: Latin,
 * Latin Extended Additional, Greek with its extended block, Cyrillic. Measured
 * over the whole BMP, the only other letters it folds are CJK compatibility
 * ideographs, which no one types as a name.
 */
let markedLetters: Map<string, string> | null = null;
function lettersFoldingTo(base: string): string {
  if (!markedLetters) {
    const groups = new Map<string, string>();
    for (const [lo, hi] of [[0x00c0, 0x024f], [0x0370, 0x03ff], [0x0400, 0x04ff], [0x1e00, 0x1fff]] as const) {
      for (let cp = lo; cp <= hi; cp++) {
        const ch = String.fromCodePoint(cp);
        // Lowercase only: the trigger is case-insensitive.
        if (ch !== ch.toLowerCase() || !/\p{L}/u.test(ch)) continue;
        const key = norm(ch);
        if (key.length === 1 && key !== ch) groups.set(key, (groups.get(key) ?? '') + ch);
      }
    }
    markedLetters = groups;
  }
  return markedLetters.get(base) ?? '';
}

/**
 * The name the person gave their assistant (doc 123 §10, 2026-10-01: « chacun
 * donne un nom à son assistant, Irina, Jarvis, Alfred »), as a regex alternative
 * next to « Hermes ». Marks are optional on both sides (Whisper writes « Irina »
 * or « Irína », « Артём » or « Артем » alike), every other character is literal.
 * An empty or odd name adds nothing: only letters, spaces, apostrophes and
 * hyphens, 2 to 40.
 *
 * A name typed in Latin and written in Cyrillic by Whisper (« Irina » heard as
 * « Ирина ») is NOT heard: a letter-by-letter transliteration gets half the
 * names wrong (« Maria » is « Мария », « Alfred » is « Альфред », the default
 * « Mnemosyne » is « Мнемозина »), and nothing measures it without the app.
 * The name written in Cyrillic in Settings › Profile is heard (doc 121 §10.6).
 */
function chosenNamePattern(name: string | undefined): string | null {
  const n = (name ?? '').trim();
  if (n.length < 2 || n.length > 40 || !/^[\p{L}' -]+$/u.test(n)) return null;
  const folded = norm(n);
  // « Hermes » (or its spellings) is already in NAME.
  if (new RegExp(String.raw`^${NAME}$`, 'i').test(folded)) return null;
  // Only letters, spaces, apostrophes and hyphens get here: none is a regex
  // metacharacter outside a class, and a letter is none inside one, so nothing
  // needs escaping.
  return [...folded].map(ch => {
    const marked = lettersFoldingTo(ch);
    return marked ? `[${ch}${marked}]` : ch;
  }).join('').replace(/ +/g, String.raw`\s+`);
}

/**
 * What may be said before the name, one list for the router and the wake word's
 * grammar (doc 165 §4): « hé Irina » must wake the engine the router then hears.
 * The words contain no regex metacharacter, so they join as they are.
 */
const PREFIX_ALT = NAME_PREFIXES.join('|');

function buildTriggers(name: string): RegExp[] {
  return [
    // « Hermes, … » / « eh Hermès … » / « ok hermes … » / « Irina，现在几点了 »:
    // Chinese punctuation is full width and takes no space after it (doc 121
    // §10.5). An ASCII mark still needs one, or « hermes.fr est un site » would
    // be heard as a request.
    new RegExp(String.raw`^\s*(?:${PREFIX_ALT})?\s*${name}(?:\s*[,:!.;]?\s+|\s*[，：！。；、]\s*)(.+)$`, 'i'),
    // fr: demande à Hermes de … / dis à Hermes de … / dis à Hermes qu'il … — name or a short garble
    new RegExp(String.raw`^\s*(?:demande|demander|demandes|dis|dites|dire)\s+(?:[àa]|au)\s+(?:(?:${name}|${GARBLE})\s+)?(?:de\s+|d'|qu'il\s+|qu'elle\s+|que\s+)(.+)$`, 'i'),
    // en: ask Hermes to … / tell Hermes to … / have Hermes … / get Hermes to …
    new RegExp(String.raw`^\s*(?:ask|tell|have|get|let)\s+${name}\s+(?:to\s+)?(.+)$`, 'i'),
    // es: pídele a Hermes que … / pide a Hermes que … / dile a Hermes que …
    new RegExp(String.raw`^\s*(?:p[íi]dele|pide|dile|di|pedir|decir)\s+a\s+${name}\s+(?:que\s+|de\s+)?(.+)$`, 'i'),
  ];
}

const HERMES_TRIGGERS: RegExp[] = buildTriggers(NAME);
/** One compiled set per chosen name: the router runs on every utterance. */
const triggerCache = new Map<string, RegExp[]>();
function triggersFor(assistantName: string | undefined): RegExp[] {
  const chosen = chosenNamePattern(assistantName);
  if (!chosen) return HERMES_TRIGGERS;
  let set = triggerCache.get(chosen);
  if (!set) {
    set = buildTriggers(String.raw`(?:${NAME}|${chosen})`);
    triggerCache.set(chosen, set);
  }
  return set;
}

/**
 * Politeness said BEFORE the name, on the raw transcript (case and accents
 * kept, because the request after the name is handed to Hermes as said).
 * Field, Tony, 2026-09-23 21:40: « Tu peux demander à Hermès de créer une
 * image… » — the name was there, the trigger was anchored at the start and
 * « tu peux » stood in front of it. The list is COURTESY's, in its accented
 * spellings; only a leading run of them is removed.
 */
const RAW_COURTESY_PREFIX_RE = new RegExp(
  String.raw`^(?:\s*(?:est[- ]ce que|peux[- ]tu|tu peux|pourrais[- ]tu|tu pourrais|s'il (?:te|vous) pla[iî]t|stp|svp|merci`
  + String.raw`|can you|could you|would you|will you|please|puedes|podr[ií]as|por favor)\s*[,:]?)+\s*`,
  'i',
);

/**
 * The words after the agent's name, or null when the utterance is not for the
 * assistant. `assistantName` is the name the person chose (profile `ai.name`);
 * « Hermes » is always accepted beside it.
 */
export function extractHermesRequest(raw: string, assistantName?: string): string | null {
  const said = raw.replace(RAW_COURTESY_PREFIX_RE, '');
  for (const re of triggersFor(assistantName)) {
    const m = re.exec(said);
    const captured = m?.[1]?.trim().replace(/[.!?。！？]+$/, '').trim();
    if (captured) return captured;
  }
  return null;
}

/**
 * The question openers of the languages learned after fr/en/es (doc 121
 * §10.5), written as people spell them: `wordsPattern` folds them like the
 * text (« который » arrives as « которыи ») and gives Cyrillic a boundary.
 * Portuguese « que », « como », « por que » are the Spanish openers below.
 */
const QUESTION_OPENERS = [
  // de: the question words, then the verb forms a yes/no question opens with
  // that no imperative has (« gib » orders, « gibt es » asks).
  'was', 'wer', 'wen', 'wem', 'wessen', 'wie', 'wieviel', 'wann', 'wo', 'wohin', 'woher', 'warum', 'wieso', 'weshalb', 'weswegen',
  'welche', 'welcher', 'welches', 'welchen', 'welchem', 'wofür', 'womit', 'worüber', 'wozu', 'woran', 'worauf',
  'gibt es', 'ist', 'sind', 'hat', 'haben wir', 'habe ich', 'war', 'waren',
  // pt: « será que » is the yes/no marker, like « est-ce que ».
  'o que', 'quem', 'quando', 'onde', 'aonde', 'quanto', 'quantos', 'quanta', 'quantas', 'qual', 'quais', 'será que',
  // ru
  'что', 'кто', 'где', 'когда', 'почему', 'зачем', 'как', 'какой', 'какая', 'какое', 'какие', 'каких', 'каким', 'какую', 'каком',
  'который', 'которая', 'которое', 'которые', 'котором', 'сколько', 'куда', 'откуда', 'чей', 'чья', 'чьё', 'чьи', 'разве', 'неужели',
];

/**
 * A QUESTION opener, read on the words after the name, accents folded. Words,
 * not a classifier (doc 121 §4): the first words say it. The last alternative
 * is the Russian yes/no particle, which stands right after the first word
 * (« вышла ли новая версия », « есть ли письма »).
 */
const QUESTION_OPENER_RE = new RegExp(
  String.raw`^(?:qu['’ ]?est[- ]ce\b|c['’ ]?est quoi\b|quoi\b|quel(?:le)?s?\b|combien\b|quand\b|ou\b|qui\b|pourquoi\b|comment\b|est[- ]ce\b`
  + String.raw`|what\b|when\b|where\b|who\b|whose\b|why\b|how\b|which\b`
  + String.raw`|que\b|cuando\b|donde\b|quien(?:es)?\b|por que\b|como\b|cuant[oa]s?\b|cual(?:es)?\b`
  + '|' + wordsPattern(QUESTION_OPENERS)
  + String.raw`|${WORD_CHAR}+\s+ли(?!${WORD_CHAR}))`,
  'u',
);

/**
 * Chinese asks where the answer goes (« 现在几点了 », « 发布了什么 ») or closes
 * on a particle (« 新版本发布了吗 »): read anywhere, never first. Traditional
 * characters too (Whisper writes them, doc 121 §10.5). « 几乎 » (almost) and
 * « 哪怕 » (even if) ask nothing.
 */
const HAN_QUESTION_RE = /什么|什麼|怎么|怎麼|怎样|怎樣|如何|谁|誰|哪(?!怕)|[几幾](?!乎)|多少|是不是|是否|有没有|有沒有|(?:吗|嗎|呢)[\s?？!！。.]*$/u;

/**
 * Requests phrased as questions in de/pt/ru, through `wordsPattern` like the
 * openers. Only forms that START with an opener need a line here: « kannst du
 * … suchen? » opens with no question word, so it is a task already.
 */
const REQUEST_FORMS = [
  // de: « how about » (the short forms are UNFOLDED_REQUEST_RE's)
  'wie wäre es',
  // pt: « será que » + « can you », like « est-ce que tu peux »
  'será que você pode', 'será que você poderia', 'será que você consegue', 'será que tu podes', 'será que tu poderias', 'será que pode', 'será que poderia',
  // ru: « ли » after « can you », and « how about »
  'можешь ли', 'можете ли', 'сможешь ли', 'сможете ли', 'как насчёт',
];

/**
 * A REQUEST phrased as a question: « est-ce que tu peux faire une recherche ? »
 * asks for an act (field 2026-10-04 17:55, and a search was wanted). Chinese
 * question words stand inside the sentence, so a search for an answer carries
 * one (« 查一下明天几点开门 »): a Chinese request is read on its first word,
 * « can you » or a search verb. « 请问 » is the polite way to ASK.
 */
const REQUEST_FORM_RE = new RegExp(
  String.raw`^(?:est[- ]ce (?:que|qu['’ ]?) ?(?:tu|vous) (?:peux|pourrais|pourras|veux|voudrais|vas|peut|pouvez|pourriez)\b`
  + String.raw`|how about\b|que (?:puedes|podrias)\b|como puedes\b`
  + '|' + wordsPattern(REQUEST_FORMS)
  + String.raw`|你能|你可以|能不能|能否|可以|可不可以|帮|幫|给我|給我|麻烦|麻煩|请(?!问)|請(?!問)|查|找|搜)`,
  'u',
);

/**
 * 🪤 « wie wär's » (how about) folds to « wie war's » (how was it?): the umlaut
 * is the whole difference, so this one is read on the text BEFORE folding.
 */
const UNFOLDED_REQUEST_RE = /^wie wär(?:['’]?s|\s+es)(?![\p{L}\p{N}])/u;

/**
 * Whether the words after the assistant's name are a QUESTION for the orb
 * rather than a task for Hermes. Field 2026-10-04: « Irina, qu'est-ce qu'on a
 * sorti dans la 1.7 ? » became « Irina va faire : qu'est-ce qu'on a sorti… »,
 * a card to validate for something to ANSWER. Name + question = the orb
 * answers (with memory); name + request = Hermes. A question that asks for an
 * act (« est-ce que tu peux chercher… ») stays a request.
 */
export function isQuestionForOrb(afterName: string): boolean {
  const s = norm(afterName).replace(/^[¿¡\s]+/, '');
  if (UNFOLDED_REQUEST_RE.test(afterName.normalize('NFC').toLowerCase().trim())) return false;
  if (REQUEST_FORM_RE.test(s)) return false;
  return QUESTION_OPENER_RE.test(s) || HAN_QUESTION_RE.test(s);
}

/** The closed stop list `isStopUtterance` reads (whole utterance only). */
const STOP_RE = /^\s*(?:hermes\s*[,:]?\s*)?(?:stop|arr[êe]te|arr[êe]tez|annule|annuler|cancel|abort|para|detente|cancela)(?:\s*[,:]?\s*herm[èe]s)?\s*[.!]?\s*$/i;

/**
 * « stop », « arrête », "cancel", « para » — read by the orb ONLY while it
 * follows a Hermes run (the router has no run to know about). Whole utterance,
 * closed list, the name optional: a « stop » said in the middle of a story is
 * not this.
 */
export function isStopUtterance(raw: string): boolean {
  return STOP_RE.test(raw);
}

/**
 * What a closing word means, decided in ONE place. « stop » / « arrête » are in
 * both lists — the orb's goodbye AND the run's stop — and while a Hermes run is
 * followed the RUN is what stops: closing the orb there left the task running
 * with nobody watching it (verifier pass, doc 123, 2026-09-27: the goodbye was
 * tested first). With no run followed, the goodbye list is unchanged.
 */
export function closingIntent(raw: string, runFollowed: boolean, exitRe: RegExp): 'stop-run' | 'close-orb' | null {
  if (runFollowed && isStopUtterance(raw)) return 'stop-run';
  // The goodbye list is read on the raw text, so it gets the Chinese fold of
  // its own: Medium and Turbo wrote « 再見 » for « 再见 » (doc 121 §10.5).
  if (exitRe.test(foldTraditionalHan(raw))) return 'close-orb';
  return null;
}

/** A widget/system command is a short imperative ("ouvre les notes"). A long
 *  utterance is conversation — matching a command inside it hijacks normal
 *  speech (e.g. "j'aimerais lui montrer une vidéo en train de parler" wrongly
 *  opened Chat via montrer + parler). So command matching is gated on length. */
export const MAX_COMMAND_WORDS = 7;

/**
 * The openings that ask about the SCREEN (doc 154 lot 7), FR/EN/ES like the
 * rest of this router. Closed list, no model: the phrase must OPEN the
 * utterance (« je sais pas qu'est-ce que je regarde ce soir » is a sentence
 * about television, not a request), and the utterance stays short.
 * Written folded: accents gone, apostrophes and punctuation as spaces.
 */
const SCREEN_LOOK_OPENINGS = [
  'qu est-ce que je regarde', 'qu est ce que je regarde', 'que suis-je en train de regarder', 'regarde mon ecran',
  'qu y a-t-il sur mon ecran', 'qu est-ce qu il y a sur mon ecran', 'lis mon ecran', 'que vois-tu sur mon ecran',
  'what am i looking at', 'look at my screen', 'what s on my screen', 'what is on my screen', 'read my screen',
  'que estoy mirando', 'que estoy viendo', 'mira mi pantalla', 'que hay en mi pantalla', 'lee mi pantalla',
];
/** Longer than this, it is conversation about a screen, not a request to look at it. */
export const SCREEN_LOOK_MAX_WORDS = 14;

/** Accents folded, apostrophes and punctuation turned into spaces. */
function foldForScreen(s: string): string {
  return norm(s).replace(/[’'?!.,;:¿¡«»"]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Whether an utterance asks to look at the screen. Pure.
 *
 * 🪤 Matched BEFORE the courtesy strip as well as after it: the strip removes
 * « est-ce que », which is half of « qu'est-ce que je regarde ».
 */
export function screenLookRequest(raw: string): boolean {
  const folded = foldForScreen(raw ?? '');
  if (!folded || wordCount(folded) > SCREEN_LOOK_MAX_WORDS) return false;
  const polite = foldForScreen(stripCourtesy(norm(raw ?? '')));
  const opens = (text: string) => SCREEN_LOOK_OPENINGS.some((o) => text === o || text.startsWith(`${o} `));
  return opens(folded) || opens(polite);
}

/**
 * Politeness is not content. Field, Tony, 2026-09-17, spoken: « Est-ce que tu
 * peux ouvrir mon agenda s'il te plaît » — nine words, so the gate above sent
 * it to the model, which explained that it cannot open windows. The command
 * inside is three words. These phrases are removed BEFORE the gate and before
 * matching, on the normalised text (accents already folded, so "plaît" is
 * spelled "plait" here). Closed list, one line per language, never a stemmer.
 */
const COURTESY = [
  // fr
  'est-ce que', 'est ce que', 'peux-tu', 'peux tu', 'tu peux', 'pourrais-tu', 'pourrais tu',
  'tu pourrais', "s'il te plait", "s'il vous plait", 'stp', 'svp', 'merci',
  // en
  'can you', 'could you', 'would you', 'will you', 'please', 'thanks', 'thank you',
  // es
  'puedes', 'podrias', 'por favor', 'gracias',
  // de: the longer phrase first, or « danke » leaves « schön » behind.
  'bitte', 'kannst du', 'konntest du', 'konnen sie', 'konnten sie', 'danke schon', 'danke',
  // pt (« por favor » is already here)
  'você pode', 'pode', 'podes', 'poderia', 'obrigado', 'obrigada',
  // ru
  'не могли бы вы', 'не мог бы ты', 'ты можешь', 'вы можете', 'можешь', 'можете', 'пожалуйста', 'спасибо',
  // zh: removed where they stand (no spaces). « 我想 », « 我要 » (I want) open
  // most spoken orders, and the order is read from the start of what is left.
  '麻烦你', '麻烦', '请', '帮我', '给我', '你能', '你可以', '能不能', '可不可以', '可以', '我想', '我要', '吗', '谢谢',
];
const COURTESY_RE = new RegExp(wordsPattern(COURTESY), 'gu');

/** Strips courtesy phrases and loose punctuation from an already-normalised
 *  text, then re-trims. Exported for the tests only. */
export function stripCourtesy(normalised: string): string {
  return normalised
    .replace(COURTESY_RE, ' ')
    // Commas and semicolons are KEPT (normalised to ", "): they mark where a
    // clause ends, which `firstClauseOpen` below reads. The rest is noise.
    // Chinese punctuation is full width (Whisper writes « 打开笔记。 »).
    .replace(/[?!.:？！。：]+/g, ' ')
    .replace(/\s*[,;，；、]+\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** How a taught phrase is compared: the SAME folding as what was heard, on
 *  both sides, so a phrase taught with « merci » in it still matches. */
const taughtFold = (s: string): string => stripCourtesy(norm(s));

/**
 * What a spoken sentence asks the orb to do: a taught phrase first (chosen on
 * purpose), then a short imperative that names a window or command, else
 * conversation for the model. Never calls the model itself (doc 121 §4): the
 * cost of one more command is a hijacked sentence, so the length gate and the
 * closed vocabulary decide, and anything they do not claim goes to the chat.
 */
export function interpretVoice(
  transcript: string,
  widgets: VoiceActionItem[],
  /** The active locale's translator — omit only from a test that wants the
   *  French fallback text pinned below. */
  t?: (key: string) => string,
  /** Everything this install can open, in the person's language (built-ins
   *  with their vocabulary AND installed cartridges) — `useIntentCatalogue`.
   *  Without it only the aliases and the English dock labels below answer. */
  catalogue?: readonly IntentEntry[],
  /** The phrases the person taught in Settings › Voice (lib/customCommands).
   *  Read FIRST, before the gate: those words were chosen on purpose. */
  custom?: readonly CustomCommand[],
  /** The name the person gave their assistant (doc 123 §10). « Hermes » is
   *  accepted with or without it. */
  assistantName?: string,
): VoiceResult {
  const raw = transcript.trim();
  if (!raw) return { kind: 'ask', text: transcript };

  const text = stripCourtesy(norm(transcript));

  // -2) A phrase the person TAUGHT: exact, before EVERYTHING, the Hermes name
  // and the task trigger included. Their own words for their own action come
  // first; before 2026-09-25 a taught « ajoute une tâche rapide » wrote a task
  // named « rapide » instead (verifier pass, doc 121).
  if (text && custom && custom.length > 0) {
    const taught = matchCustomCommand(text, custom, taughtFold);
    if (taught) return taughtResult(taught);
  }

  // -1) A request for the local Hermes agent: the NAME first, then the words.
  // Ahead of the length gate (see HERMES_TRIGGERS).
  const forHermes = extractHermesRequest(raw, assistantName);
  const named = namedStep(raw, transcript, forHermes, widgets, t, catalogue, custom);
  if (named) return named;

  // 0) Task creation — checked on the raw transcript, ahead of the length gate
  // (see TASK_TRIGGERS above for why that is safe here).
  for (const trig of TASK_TRIGGERS) {
    const m = trig.test.exec(raw);
    const captured = m?.[1]?.trim();
    if (captured) return { kind: 'task', text: captured, spoken: trig.spoken(captured) };
  }

  if (!text) return { kind: 'ask', text: transcript };
  return commandStep(text, transcript, widgets, t, catalogue);
}

/**
 * The weather, the screen, a new picture, then a sentence said to the
 * assistant by name; null when none of them, and the sentence goes on.
 */
function namedStep(
  raw: string,
  transcript: string,
  forHermes: string | null,
  widgets: VoiceActionItem[],
  t: ((key: string) => string) | undefined,
  catalogue: readonly IntentEntry[] | undefined,
  custom: readonly CustomCommand[] | undefined,
): VoiceResult | null {
  // A weather question, with or without the name: answered by a card drawn
  // from a weather service, never by a model and never by a task.
  const weather = weatherRequest(forHermes ?? raw);
  if (weather) return { kind: 'weather', place: weather.place };
  // « Qu'est-ce que je regarde ? »: a picture of the screen, shown before it leaves.
  if (screenLookRequest(forHermes ?? raw)) return { kind: 'screen', text: (forHermes ?? raw).trim() };
  // A NEW picture needs no name: everything said to the orb is said to the
  // assistant, and « crée une image de chat » went to the model, which drew
  // nothing (field 2026-11-13). It goes to the card, which asks how first.
  if (!forHermes && isImageCreation(raw)) return { kind: 'hermes', text: raw.trim() };
  if (forHermes) {
    // The name is a COMMAND first (doc 123 §10.1): « Irina, ouvre l'agenda »
    // opens the agenda, no task. Only a short remainder that names a window,
    // a window op or a taught program is taken here; a task or a sentence
    // stays the assistant's (a run is what was asked for).
    if (wordCount(stripCourtesy(norm(forHermes))) <= MAX_COMMAND_WORDS) {
      const asCommand = interpretVoice(forHermes, widgets, t, catalogue, custom);
      if (asCommand.kind === 'action' || asCommand.kind === 'window' || asCommand.kind === 'launch' || asCommand.kind === 'routine') return asCommand;
    }
    // A question is ANSWERED by the orb, from memory; only a request is a task.
    if (isQuestionForOrb(forHermes)) return { kind: 'ask', text: transcript };
    return { kind: 'hermes', text: forHermes };
  }
  return null;
}

/** A short command: the length gate, a window operation, a system intent, a widget to open; else a question for the model. */
function commandStep(
  text: string,
  transcript: string,
  widgets: VoiceActionItem[],
  t: ((key: string) => string) | undefined,
  catalogue: readonly IntentEntry[] | undefined,
): VoiceResult {
  // A long utterance is conversation, never a command → straight to the model…
  if (wordCount(text) > MAX_COMMAND_WORDS) {
    // …unless it OPENS with one. Field, Tony, 2026-09-17 23:54: « est-ce que tu
    // peux ouvrir mon agenda et me montrer les rendez-vous que j'ai pour
    // aujourd'hui » — the model, told about the commands, answered "say « ouvre
    // mon agenda »", which is the right sentence to the wrong person: the
    // command was said, first, and then a question. The window opens and the
    // sentence still goes to the model.
    const first = firstClauseOpen(text, widgets, catalogue);
    return first
      ? { kind: 'action', id: first.id, spoken: first.spoken, ...(first.appId ? { appId: first.appId } : {}), alsoAsk: transcript }
      : { kind: 'ask', text: transcript };
  }

  // 0.5) A window operation: close / fullscreen / restore, named or not.
  const win = windowCommand(text, widgets, catalogue, t);
  if (win) return { kind: 'window', ...win };

  // 1) System intents (new chat, grid, governance…).
  for (const intent of SYSTEM_INTENTS) {
    if (intent.test.test(text)) {
      const spoken = t?.(intent.spokenKey) || intent.spokenFallback;
      return { kind: 'action', id: intent.id, spoken };
    }
  }

  // 2) Widget open: requires an open-verb to avoid hijacking normal questions.
  const opened = matchWidgetOpen(text, widgets, catalogue);
  if (opened) return { kind: 'action', id: opened.id, spoken: opened.spoken, ...(opened.appId ? { appId: opened.appId } : {}) };

  // 3) Otherwise → a spoken answer from the model.
  return { kind: 'ask', text: transcript };
}

/** A taught command, as the routers answer it. A `cartridge:<appId>` target
 *  carries its appId for the launcher; a window op with no target acts on the
 *  front window (`requestWindowOp`). */
function taughtResult(cmd: CustomCommand): VoiceResult {
  const appId = cmd.target?.startsWith('cartridge:') ? cmd.target.slice('cartridge:'.length) : undefined;
  if (cmd.op === 'open' || cmd.op === 'system') {
    return { kind: 'action', id: cmd.target ?? '', spoken: cmd.label, ...(appId ? { appId } : {}) };
  }
  if (cmd.op === 'launch') return { kind: 'launch', path: cmd.target ?? '', spoken: cmd.label };
  if (cmd.op === 'routine') return { kind: 'routine', id: cmd.target ?? '', spoken: cmd.label };
  return {
    kind: 'window', op: cmd.op, spoken: cmd.label,
    ...(cmd.target ? { id: cmd.target } : {}), ...(appId ? { appId } : {}),
  };
}

/** One window to open, named by the person. `appId` = an installed cartridge
 *  (open it with `launchAppById`, not the canvas toggle). `alsoAsk` = it was
 *  the first clause of a longer sentence; the rest is a question for the model. */
export interface WidgetOpenMatch { id: string; spoken: string; appId?: string; alsoAsk?: boolean }

/** Chinese characters per word: most Chinese words are two characters long. */
const HAN_CHARS_PER_WORD = 2;

/**
 * How many words a sentence holds, for the length gate.
 *
 * 🚨 Chinese writes no spaces: split on spaces, a 25-character sentence is ONE
 * word and passes any gate, and the gate is the router's whole guard against
 * a command hidden in a sentence (doc 121 §4). A run of Chinese counts one
 * word per two characters; every other part counts as it always did.
 */
function wordCount(s: string): number {
  let n = 0;
  for (const part of s.split(/\s+/)) {
    if (!part) continue;
    const han = part.match(/\p{Script=Han}/gu)?.length ?? 0;
    if (han === 0) {
      n += 1;
      continue;
    }
    // « 打开atlas »: the Chinese run, and the name beside it.
    const others = part.split(/\p{Script=Han}+/u).filter(t => /[\p{L}\p{N}]/u.test(t)).length;
    n += Math.ceil(han / HAN_CHARS_PER_WORD) + others;
  }
  return n;
}

/**
 * Where a spoken sentence changes clause: a comma, or a coordinating word.
 * Only the FIRST clause is read as a possible command — the command is what
 * people say first, and reading every clause would let a command hide inside
 * a long conversational sentence, the hijack the gate exists to prevent.
 * 🪤 No Spanish "y": it is also French ("j'y vais") and would split there.
 */
const CLAUSE_WORDS = ['et', 'puis', 'ensuite', 'and', 'then', 'luego', 'despues', 'und', 'dann', 'danach', 'e', 'depois', 'entao',
  'и', 'потом', 'затем',
  '然后', '并且', '接着'];
const CLAUSE_RE = new RegExp(String.raw`\s*(?:[,;]|${wordsPattern(CLAUSE_WORDS)})\s*`, 'u');

function firstClauseOpen(text: string, widgets: VoiceActionItem[], catalogue?: readonly IntentEntry[]): WidgetOpenMatch | null {
  // Only called on a text ABOVE the gate, so a single clause is the whole text
  // and fails the word cap below by itself (a `length < 2` guard here was an
  // equivalent mutant).
  const clauses = text.split(CLAUSE_RE).filter(Boolean);
  const first = clauses[0];
  if (!first || wordCount(first) > MAX_COMMAND_WORDS) return null;
  return matchWidgetOpen(first, widgets, catalogue);
}

// ── Window operations ───────────────────────────────────────────────────────
//
// Field, Tony, 2026-09-18: « tu peux ajouter la commande "mets en plein écran"
// quand on vient d'interagir avec une app ou un widget ; fermer aussi ». Three
// operations, on a window the person NAMES or, when none is named, on the one
// they used last — which only the canvas knows, so the target stays null here
// and `requestWindowOp` resolves and answers it.
//
// Order matters: "quitte le plein écran" contains "plein écran" and starts
// with a close verb, so RESTORE is read first, then FULLSCREEN, then CLOSE.
//
// Two kinds of words, two rules:
//   - a PHRASE that only means the operation (« plein écran », « taille
//     normale ») may stand anywhere in the sentence;
//   - a plain VERB (« ferme », « réduis », « agrandis ») must be the FIRST
//     word — « ferme » is also a farm, and "montre-moi la ferme" must not
//     close anything.
// 🚨 And either kind acts on the front window only when NOTHING else is said:
// what remains once the operation, the small words and « fenêtre » are gone
// must be empty, or name a window. Until 2026-09-25 « ferme la porte » closed
// the front window, and so did « ferme la galerie » (the gallery's label is
// English and its French word did not count), both answered « Fermé »
// (verifier pass, doc 121). A sentence that starts with an OPEN verb is an
// open, never a window op (« ouvre les notes en plein écran » opens Notes),
// with ONE exception: the open verb followed by an op-only PHRASE and nothing
// else (« affiche en plein écran », « open in full screen ») names no window
// to open, so it is the operation on the front window. Until 2026-11-13 it
// went to the open matcher, which found « écran » on Captures (6 real turns).

const RESTORE_PHRASES = [
  'quitte le plein ecran', 'quitter le plein ecran', 'sors du plein ecran', 'sortir du plein ecran', 'taille normale',
  'exit fullscreen', 'leave fullscreen', 'exit full screen', 'leave full screen', 'normal size',
  'salir de pantalla completa', 'tamano normal',
  'normale größe', 'normalgröße', 'originalgröße', 'vollbild beenden', 'vollbild verlassen', 'vollbildmodus beenden',
  'vollbildmodus verlassen', 'beende das vollbild', 'beende den vollbildmodus', 'verlasse das vollbild',
  'verlasse den vollbildmodus', 'raus aus dem vollbild', 'raus aus dem vollbildmodus',
  'tamanho normal', 'sai da tela cheia', 'sair da tela cheia', 'saia da tela cheia', 'sai do ecrã inteiro', 'sair do ecrã inteiro',
  'обычный размер', 'нормальный размер', 'исходный размер', 'выйди из полноэкранного режима', 'выйти из полноэкранного режима',
  'выход из полноэкранного режима',
  // zh: a longer phrase before the shorter one it starts with, at the same place.
  '退出全屏模式', '退出全屏', '取消全屏', '恢复正常大小', '恢复原始大小', '正常大小', '原始大小',
];
const RESTORE_VERBS = ['reduis', 'reduire', 'restaure', 'restaurer', 'restore', 'unmaximize', 'unmaximise', 'restaura', 'restaurar',
  'verkleinere', 'verkleinern',
  'reduz', 'reduza',
  'восстанови', 'восстановить', 'уменьши',
  '还原', '恢复'];
const FULLSCREEN_PHRASES = ['plein ecran', 'plein-ecran', 'pleine fenetre', 'fullscreen', 'full screen', 'pantalla completa',
  'vollbild', 'vollbildmodus', 'ganzer bildschirm', 'ganzen bildschirm',
  'tela cheia', 'ecrã inteiro', 'ecrã completo',
  'на весь экран', 'во весь экран', 'полный экран', 'полноэкранный режим',
  '全屏模式', '全屏显示', '全屏幕', '全屏', '最大化'];
const FULLSCREEN_VERBS = ['maximise', 'maximiser', 'agrandis', 'agrandir', 'maximize', 'maximiza', 'maximizar',
  'maximiere', 'maximieren', 'vergrößere', 'vergrößern',
  'amplia', 'amplie',
  'разверни', 'разверните', 'развернуть'];
/**
 * 🚨 « fecha » is the Portuguese imperative AND the Spanish word for « date »:
 * « fecha de mi cita » would close the Agenda. Portuguese never says « fecha
 * de » for « close », so that one continuation is refused (a regex fragment,
 * the only one in these lists).
 */
const CLOSE_VERBS = ['ferme', 'fermer', 'quitte', 'quitter', 'close', 'quit', 'cierra', 'cerrar',
  'schließ', 'schließe', 'schließen',
  String.raw`fecha(?! del?\b)`, 'feche', 'fechar',
  'закрой', 'закройте', 'закрыть',
  '关闭', '关掉', '关上'];

// The lists are written as people spell them; `wordsPattern` folds them like
// the text, and its boundaries hold outside ASCII.
const anywhere = (words: string[]) => new RegExp(wordsPattern(words), 'u');
const atStart = (words: string[]) => new RegExp('^' + wordsPattern(words), 'u');

/** Chinese open verbs: they count FIRST in the sentence only (OPEN_FRAMES). */
const HAN_OPEN_VERBS = OPEN_VERBS.filter(v => HAN.test(v));

/**
 * Where the verb is not simply a word in the sentence.
 *
 * German separable verbs: the particle that says what happens comes LAST
 * (« mach die Notizen auf » opens, « mach das zu » closes). Neither particle
 * is a verb on its own (« auf » and « zu » are everywhere in German), so the
 * frame is anchored at both ends: « mach » first, the particle last, and what
 * stands between them is the rest a window op reads (`rest` group).
 *
 * Chinese: with no spaces, a verb is found anywhere it is written, so « 我昨天
 * 打开了我的日历 » (yesterday I opened my calendar) holds both « open » and
 * « calendar ». A Chinese order puts its verb first (« 打开日历 »), or LAST
 * after 把 (« 把笔记打开 », « 把它关掉 »); a verb in the middle is a story.
 */
const OPEN_FRAMES: readonly RegExp[] = [
  /^(?:mach|mache|machen|ruf|rufe)\s+.+\bauf[\s,]*$/,
  atStart(HAN_OPEN_VERBS),
  /^把.+(?:打开|开启)[吧了]?[\s,]*$/u,
];
const CLOSE_FRAMES: readonly RegExp[] = [
  /^(?:mach|mache|machen)\s+(?<rest>.*?)\s*\bzu[\s,]*$/,
  /^把(?<rest>.*?)(?:关闭|关掉|关上|关了)[吧了]?[\s,]*$/u,
];
/**
 * `byVocabulary`: may the window be named by a word of its vocabulary, or only
 * by its label or alias? « réduis », « agrandis » are everyday verbs (« réduis
 * le texte », « agrandis le tableau ») and a vocabulary word after them is
 * usually the thing being resized, not a window — « texte » is a word of Notes.
 * « ferme » and the op-only phrases are specific enough to take the person's
 * own word for the window (« ferme la galerie »).
 */
const WINDOW_OP_RULES: ReadonlyArray<{ op: WindowOp; re: RegExp; byVocabulary: boolean }> = [
  { op: 'restore', re: anywhere(RESTORE_PHRASES), byVocabulary: true },
  { op: 'restore', re: atStart(RESTORE_VERBS), byVocabulary: false },
  { op: 'fullscreen', re: anywhere(FULLSCREEN_PHRASES), byVocabulary: true },
  { op: 'fullscreen', re: atStart(FULLSCREEN_VERBS), byVocabulary: false },
  { op: 'close', re: atStart(CLOSE_VERBS), byVocabulary: true },
  ...CLOSE_FRAMES.map(re => ({ op: 'close' as const, re, byVocabulary: true })),
];
/** The phrases that only mean an operation, the only rules read after an open verb. */
const WINDOW_OP_PHRASE_RULES: ReadonlyArray<{ op: WindowOp; re: RegExp }> = [
  { op: 'restore', re: anywhere(RESTORE_PHRASES) },
  { op: 'fullscreen', re: anywhere(FULLSCREEN_PHRASES) },
];

/**
 * Said around a window operation without naming anything: articles, « mets
 * en », "make it", and the word "window" itself (« ferme la fenêtre » is the
 * front window). Closed list; a word outside it that names no window means
 * the sentence was about something else.
 */
const WINDOW_OP_FILLER: ReadonlySet<string> = new Set([
  'le', 'la', 'les', 'l', 'un', 'une', 'des', 'du', 'de', 'd', 'ce', 'cet', 'cette', 'ca', 'cela', 'ci', 'mon', 'ma', 'mes', 'ton', 'ta', 'tes',
  'en', 'mets', 'met', 'mettre', 'passe', 'passer', 'fais', 'faire', 'moi', 'fenetre', 'fenetres', 'app', 'appli', 'application',
  'the', 'this', 'that', 'it', 'a', 'an', 'my', 'your', 'in', 'on', 'to', 'put', 'make', 'set', 'go', 'window', 'windows',
  'el', 'lo', 'los', 'las', 'esto', 'eso', 'esta', 'este', 'mi', 'mis', 'tu', 'pon', 'poner', 'ventana', 'ventanas', 'aplicacion',
  'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer', 'es', 'dies', 'diese', 'dieses', 'diesen',
  'mein', 'meine', 'meinen', 'meinem', 'meiner', 'dein', 'deine', 'im', 'auf', 'zu', 'mach', 'mache', 'machen',
  'schalte', 'schalt', 'stell', 'stelle', 'setz', 'setze', 'fenster', 'anwendung', 'programm',
  'o', 'os', 'as', 'um', 'uma', 'isso', 'isto', 'essa', 'esse', 'meu', 'minha', 'meus', 'minhas', 'em', 'no', 'na', 'da', 'do',
  'coloca', 'coloque', 'põe', 'ponha', 'deixa', 'deixe', 'bota', 'janela', 'janelas', 'aplicativo', 'aplicação', 'modo',
  'это', 'этот', 'эту', 'эта', 'его', 'её', 'мой', 'мои', 'моё', 'мою', 'моя', 'в', 'во', 'на', 'окно', 'окна',
  'приложение', 'сделай', 'сделайте', 'поставь', 'режим', 'режиме',
].map(norm));

/**
 * The same small words in Chinese, where they come glued to the rest
 * (« 关闭这个窗口 » leaves « 这个窗口 », one run of letters): they are removed
 * from a Chinese run, and a run left empty said nothing else. Longest first, so
 * « 这个 » goes before « 这 ».
 */
const HAN_FILLER_RE = new RegExp(
  ['切换到', '应用程序', '这个', '那个', '窗口', '应用', '程序', '一下', '切换', '进入', '设为', '变成', '模式',
    '这', '那', '它', '吧', '了', '的', '把', '我', '给', '帮', '呢', '啊'].join('|'),
  'gu',
);

/**
 * An operation's own verbs count as filler beside its phrase: « разверни на
 * весь экран » says « maximize » twice, once as a verb and once as a phrase,
 * and names nothing else. Plain words only (the « fecha » fragment is not one).
 */
const OP_OWN_VERBS: Record<WindowOp, ReadonlySet<string>> = {
  restore: new Set(RESTORE_VERBS.map(norm)),
  fullscreen: new Set(FULLSCREEN_VERBS.map(norm)),
  close: new Set(CLOSE_VERBS.filter(v => /^\p{L}+$/u.test(v)).map(norm)),
};

const OPEN_VERB_FIRST = atStart(OPEN_VERBS);
const OPEN_VERB_ANYWHERE = anywhere(OPEN_VERBS.filter(v => !HAN.test(v)));

/** The operation a sentence asks for, and what is left once it is removed. */
function detectWindowOp(text: string): { op: WindowOp; rest: string; byVocabulary: boolean; afterOpen?: true } | null {
  const open = OPEN_VERB_FIRST.exec(text);
  if (open) {
    // The one exception to « an open verb is an open » (see above): the verb,
    // an op-only phrase, small words. Anything more is an open (`afterOpen`
    // makes windowCommand refuse a rest that names a window).
    const after = text.slice(open[0].length);
    for (const { op, re } of WINDOW_OP_PHRASE_RULES) {
      const m = re.exec(after);
      if (!m) continue;
      const rest = after.slice(0, m.index) + ' ' + after.slice(m.index + m[0].length);
      return { op, byVocabulary: false, rest: rest.trim(), afterOpen: true };
    }
    return null;
  }
  for (const { op, re, byVocabulary } of WINDOW_OP_RULES) {
    const m = re.exec(text);
    if (!m) continue;
    // A frame names its rest (the words between « mach » and « zu »); a plain
    // rule leaves whatever surrounds the words it matched.
    const framed = m.groups?.rest;
    const rest = framed ?? (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length));
    return { op, byVocabulary, rest: rest.trim() };
  }
  return null;
}

/**
 * True when `rest` says nothing beyond the small words of WINDOW_OP_FILLER.
 *
 * 🚨 Split on what is not a letter IN ANY SCRIPT. The ASCII split this replaced
 * turned « дверь » (« закрой дверь », close the door) into no word at all, and
 * an empty rest is « nothing else said »: the front window closed.
 */
function saysNothingElse(rest: string, op: WindowOp): boolean {
  return rest.split(/[^\p{L}\p{N}-]+/u).filter(Boolean).every(w =>
    WINDOW_OP_FILLER.has(w) || OP_OWN_VERBS[op].has(w) || (HAN.test(w) && w.replace(HAN_FILLER_RE, '') === ''));
}

/** Spoken confirmations: locale keys, with the French fallback a caller
 *  without `t()` (this file's own tests) gets. */
const WINDOW_OP_SPOKEN: Record<WindowOp, { key: string; fallback: string }> = {
  close: { key: 'voiceAgent.cmd.closed', fallback: 'Fermé' },
  fullscreen: { key: 'voiceAgent.cmd.fullscreen', fallback: 'Plein écran' },
  restore: { key: 'voiceAgent.cmd.restored', fallback: 'Taille normale' },
};

/**
 * The installed cartridge whose WHOLE name the sentence says, when that name is
 * more than one word.
 *
 * 🚨 Why this runs before the aliases (doc 121, 2026-10-15): the alias table
 * holds one-word nouns (« memory », « carte », « hub »), and an alias match used
 * to be final. A cartridge called « Memory Explorer » therefore could never be
 * opened by its own name: « Ouvre Memory Explorer » opened the Neural Map, and
 * « ferme Memory Explorer » closed it. Measured on the 46 real manifests, it was
 * the only name of the 46 that did not open its own app. A person who says every
 * word of a longer name means THAT name, not the one-word noun inside it.
 *
 * Narrow on purpose, so the aliases keep everything they were written for:
 *   - at least two words — « ouvre ma mémoire » says no cartridge's whole name,
 *     and a one-word label is the catalogue's business below the aliases;
 *   - installed cartridges only — the built-ins are what the aliases name;
 *   - every word of the label, folded as the matcher folds (plurals, accents).
 * The longest name wins; two names of the same length said together are a tie,
 * and a tie is not a match (see matchCatalogue), so the alias answers as before.
 */
function fullLabelMatch(text: string, catalogue: readonly IntentEntry[] | undefined): WidgetOpenMatch | null {
  if (!catalogue || catalogue.length === 0) return null;
  const said = new Set(tokenizeIntent(text).map(tk => tk.term));
  let best: IntentEntry | null = null;
  let tied = false;
  for (const entry of catalogue) {
    if (entry.kind !== 'installed' || entry.labelTerms.size < 2) continue;
    if (![...entry.labelTerms].every(term => said.has(term))) continue;
    if (!best || entry.labelTerms.size > best.labelTerms.size) {
      best = entry;
      tied = false;
    } else if (entry.labelTerms.size === best.labelTerms.size) {
      tied = true;
    }
  }
  if (!best || tied) return null;
  // 🎭 `appId` is ABSENT when there is none, never `undefined` (see matchCatalogue).
  return best.appId
    ? { id: best.id, spoken: best.label, appId: best.appId }
    : { id: best.id, spoken: best.label };
}

/**
 * The built-in window a one-word alias names (« la mémoire » → the Neural Map),
 * unless the sentence says the whole name of an installed cartridge that contains
 * that word. ONE copy for the open and the window operations: they had two, and
 * « ferme Memory Explorer » was wrong the same way « Ouvre Memory Explorer » was.
 */
function matchAlias(
  text: string,
  widgets: VoiceActionItem[],
  catalogue: readonly IntentEntry[] | undefined,
): WidgetOpenMatch | null {
  for (const [wid, re] of ALIAS_RES) {
    if (!re.test(text)) continue;
    const named = fullLabelMatch(text, catalogue);
    if (named) return named;
    const item = widgets.find(w => w.id === wid || w.id.startsWith(wid));
    return { id: item?.id ?? wid, spoken: item?.label ?? wid };
  }
  return null;
}

/**
 * The window a sentence NAMES, for an operation that is not an open. `text`
 * is what is LEFT once the operation's own words are removed (detectWindowOp),
 * so « plein écran » can never name the web capture's "screen".
 *
 * A catalogue entry counts on its label, and on its vocabulary (the person's
 * own language) when the operation allows it: « ferme la galerie » names the
 * Gallery, whose label is English. The generic words (« fenêtre », "window") never reach here — they
 * are fillers, and a sentence made of fillers acts on the front window.
 */
function nameWindow(
  text: string,
  widgets: VoiceActionItem[],
  catalogue: readonly IntentEntry[] | undefined,
  byVocabulary: boolean,
): WidgetOpenMatch | null {
  const aliased = matchAlias(text, widgets, catalogue);
  if (aliased) return aliased;
  if (catalogue && catalogue.length > 0) {
    const found = matchCatalogue(text, catalogue);
    if (found && byVocabulary) return found;
    if (found) {
      const terms = new Set(tokenizeIntent(text).map(tk => tk.term));
      const entry = catalogue.find(e => e.id === found.id);
      if (entry && [...entry.labelTerms].some(term => terms.has(term))) return found;
    }
  }
  for (const w of widgets) {
    const label = norm(w.label);
    if (label.length > 2 && text.includes(label)) return { id: w.id, spoken: w.label };
  }
  return null;
}

/** A window operation and its target, or null when the sentence is not one. */
export interface WindowCommand { op: WindowOp; id?: string; appId?: string; spoken: string }

function windowCommand(
  text: string,
  widgets: VoiceActionItem[],
  catalogue?: readonly IntentEntry[],
  t?: (key: string) => string,
): WindowCommand | null {
  const found = detectWindowOp(text);
  if (!found) return null;
  const { op, rest, byVocabulary, afterOpen } = found;
  // Nothing else said → the front window. Something else said → it must name
  // a window, or the sentence was not a window operation at all. After an
  // open verb, a named window is an open (« ouvre les notes en plein écran »).
  const bare = saysNothingElse(rest, op);
  if (afterOpen && !bare) return null;
  const named = bare ? null : nameWindow(rest, widgets, catalogue, byVocabulary);
  if (!bare && !named) return null;
  const { key, fallback } = WINDOW_OP_SPOKEN[op];
  const spoken = t?.(key) || fallback;
  return {
    op,
    ...(named ? { id: named.id, ...(named.appId ? { appId: named.appId } : {}) } : {}),
    spoken,
  };
}

/**
 * The same three operations, TYPED into the chat. Short sentences only (the
 * command gate), courtesy removed; the chat writes its own confirmation from
 * the canvas's answer, so `spoken` is the French fallback here.
 */
export function interpretTypedWindowOp(
  text: string,
  widgets: VoiceActionItem[],
  catalogue?: readonly IntentEntry[],
  custom?: readonly CustomCommand[],
): WindowCommand | null {
  const q = stripCourtesy(norm(text ?? ''));
  // A taught phrase for a window operation, before the gate.
  if (q && custom && custom.length > 0) {
    const taught = matchCustomCommand(q, custom, taughtFold);
    if (taught && taught.op !== 'open' && taught.op !== 'system' && taught.op !== 'launch' && taught.op !== 'routine') {
      const r = taughtResult(taught);
      if (r.kind === 'window') {
        return { op: r.op, spoken: r.spoken, ...(r.id ? { id: r.id } : {}), ...(r.appId ? { appId: r.appId } : {}) };
      }
    }
  }
  if (!q || wordCount(q) > MAX_COMMAND_WORDS) return null;
  return windowCommand(q, widgets, catalogue);
}

/**
 * A taught phrase that launches a program, TYPED into the chat. The chat asks
 * main, which refuses anything off the OS shelf.
 */
export function interpretTypedLaunch(text: string, custom?: readonly CustomCommand[]): { path: string; spoken: string } | null {
  if (!custom || custom.length === 0) return null;
  const taught = matchCustomCommand(text ?? '', custom, taughtFold);
  if (!taught || taught.op !== 'launch') return null;
  const r = taughtResult(taught);
  return r.kind === 'launch' ? { path: r.path, spoken: r.spoken } : null;
}

/**
 * A taught phrase whose target is a ROUTINE (doc 154 lot 5), TYPED into the
 * chat. Exact, before everything, like every taught phrase: the routers read
 * the same list (`useTaughtCommands`), so the chat and the orb agree.
 */
export function interpretTypedRoutine(text: string, custom?: readonly CustomCommand[]): { id: string; spoken: string } | null {
  if (!custom || custom.length === 0) return null;
  const taught = matchCustomCommand(text ?? '', custom, taughtFold);
  if (!taught || taught.op !== 'routine' || !taught.target) return null;
  return { id: taught.target, spoken: taught.label };
}

/**
 * The catalogue half: the same matcher the empty-desktop line uses (doc 113),
 * over the same shelf — built-ins with their per-language vocabulary AND the
 * installed cartridges. Field, Tony, 2026-09-18 00:10: « ouvre la console »
 * went to the model because the Founders Console is a cartridge and this
 * router only knew seventeen English dock labels and eleven alias rows.
 *
 * 🎭 A tie at the top is NOT a match: two windows equally named by the words
 * said is a question for the model (which lists what exists), never a coin
 * flip that opens one of them.
 */
function matchCatalogue(text: string, catalogue: readonly IntentEntry[]): WidgetOpenMatch | null {
  const out = matchIntent(text, catalogue, { limit: 2 });
  if (out.state !== 'searched' || out.matches.length === 0) return null;
  const [best, next] = out.matches;
  if (!best || (next && next.score === best.score)) return null;
  // 🚨 Only a name or a DECLARED keyword opens a window without asking. A word
  // lent by a cartridge's description (doc 113 §15) is good enough to propose a
  // card the person reads, never to open one: « ouvre mes clients » opened the
  // restaurant on one word of its prose (verifier pass, 2026-10-08).
  if (!best.declared) return null;
  // 🎭 `appId` is ABSENT for a built-in, never `undefined`: a caller that reads
  // `'appId' in result` must not see a cartridge that is not there.
  return best.entry.appId
    ? { id: best.entry.id, spoken: best.entry.label, appId: best.entry.appId }
    : { id: best.entry.id, spoken: best.entry.label };
}

/**
 * Said to the model right after the app opened a window for a compound
 * sentence, so it answers the rest instead of suggesting the command again.
 */
export function buildOpenedNote(windowLabel: string): string {
  return `\n\n[OPENED] The app has just opened the "${windowLabel}" window for this request. Do not suggest a command for it and do not claim you opened it; answer the rest of the sentence.`;
}

/**
 * The widget-open half on its own: an OPEN verb and a widget named by alias or
 * by its dock label. `text` is already normalised (see `norm`).
 *
 * Shared by the spoken router above and by the typed chat below, so the two
 * surfaces open the same window for the same words. Two copies of this list
 * would drift into two vocabularies, one per surface (the `LIVE_MINUTES`
 * lesson, doc 93 §11).
 */
function matchWidgetOpen(text: string, widgets: VoiceActionItem[], catalogue?: readonly IntentEntry[]): WidgetOpenMatch | null {
  const hasOpenVerb = OPEN_VERB_ANYWHERE.test(text) || OPEN_FRAMES.some(re => re.test(text));
  if (!hasOpenVerb) return null;
  // Alias match first (more reliable than free-text labels), except where the
  // sentence says a cartridge's whole multi-word name (see fullLabelMatch).
  const aliased = matchAlias(text, widgets, catalogue);
  if (aliased) return aliased;
  // Then the catalogue: every window this install can open, in the person's
  // own language, cartridges included.
  if (catalogue && catalogue.length > 0) {
    const found = matchCatalogue(text, catalogue);
    if (found) return found;
  }
  // Fallback to matching against the dock labels themselves.
  for (const w of widgets) {
    const label = norm(w.label);
    if (label.length > 2 && text.includes(label)) return { id: w.id, spoken: w.label };
  }
  return null;
}

/**
 * "ouvre mon agenda", TYPED into the chat.
 *
 * Field report, Tony, 2026-09-17: « tu l'as en vocal pas en écrit ». The spoken
 * assistant had opened windows on these words for weeks; the written chat
 * handed the same words to the model, which answered, fluently, that it
 * cannot open windows. Same verbs, same catalogue, same length gate as the
 * spoken path, so the two surfaces agree on what a command is.
 *
 * Deliberately NARROWER than `interpretVoice`: no system intents (a bare
 * "gouvernance" inside a typed question must not open a panel) and no task
 * trigger (the typed chat has its own change layer, `chatOpsIntent`, which
 * drafts against the live file and asks before writing). Only "open X".
 */
export function interpretTypedCommand(
  text: string,
  widgets: VoiceActionItem[],
  catalogue?: readonly IntentEntry[],
  custom?: readonly CustomCommand[],
): WidgetOpenMatch | null {
  // No empty guard: an empty string has no open verb and falls out of
  // `matchWidgetOpen` by itself (the guard was a surviving equivalent mutant).
  const q = stripCourtesy(norm(text ?? ''));
  // A taught phrase for an open or a system command, before everything.
  if (custom && custom.length > 0) {
    const taught = matchCustomCommand(q, custom, taughtFold);
    if (taught && (taught.op === 'open' || taught.op === 'system')) {
      const r = taughtResult(taught);
      return r.kind === 'action' ? { id: r.id, spoken: r.spoken, ...(r.appId ? { appId: r.appId } : {}) } : null;
    }
  }
  if (wordCount(q) > MAX_COMMAND_WORDS) {
    const first = firstClauseOpen(q, widgets, catalogue);
    return first ? { ...first, alsoAsk: true } : null;
  }
  return matchWidgetOpen(q, widgets, catalogue);
}

/**
 * The example phrases the [COMMANDS] block quotes, in the person's language.
 *
 * Until 2026-10-17 they were French on every install (« ouvre mon agenda »,
 * « ferme … », « mets en plein écran »), and the block told the model to
 * "reply with the exact short command to type (for example « ouvre mon agenda »)"
 * — an instruction to write French, in every chat turn, on an English setup.
 * Field the same day: a 7B on an all-English install "randomly" answered in
 * French. Every example here is one this router (or the chat's change layer)
 * really executes: `voiceCommands.examples.test.ts` sends each one through it,
 * because an example the router refuses is a lie told to the model.
 *
 * Written for fr / en / es, the three core locales. The other four get the
 * English set: the router's word lists are one merged list, so an English
 * command works under every UI language, and the model's reply language is
 * still set by the [ANSWER LANGUAGE] pin.
 */
export interface CommandExamples {
  /** Politeness the gate ignores. */
  courtesy: string;
  close: string;
  fullscreen: string;
  restore: string;
  /** The one example the model is told to hand back for "can you open X?". */
  open: string;
  /** Spoken: the task the router writes itself. */
  addTask: string;
  /** Typed: what the chat's change layer turns into a proposal. */
  typedOps: string;
  /** A sentence that starts with the assistant's name. */
  byName: (name: string) => string;
}

export const COMMAND_EXAMPLES: Readonly<Record<'fr' | 'en' | 'es', CommandExamples>> = {
  fr: {
    courtesy: '« est-ce que tu peux », « s\'il te plaît », "please"',
    close: '« ferme … »',
    fullscreen: '« mets en plein écran »',
    restore: '« taille normale »',
    open: '« ouvre mon agenda »',
    addTask: '« ajoute une tâche X »',
    typedOps: '« ajoute un rdv demain 10h », « coche la tâche X »',
    byName: (n) => `« ${n}, … », « demande à ${n} de … », "ask ${n} to …"`,
  },
  en: {
    courtesy: '"can you", "please"',
    close: '"close …"',
    fullscreen: '"full screen"',
    restore: '"normal size"',
    open: '"open my agenda"',
    addTask: '"add a task X"',
    typedOps: '"add an appointment tomorrow at 10am", "check off the task X"',
    byName: (n) => `"${n}, …", "ask ${n} to …"`,
  },
  es: {
    courtesy: '« puedes », « por favor »',
    close: '« cierra … »',
    fullscreen: '« pantalla completa »',
    restore: '« tamaño normal »',
    open: '« abre mi agenda »',
    addTask: '« añade una tarea X »',
    typedOps: '« añade una cita mañana a las 10 », « marca la tarea X »',
    byName: (n) => `« ${n}, … », « pídele a ${n} que … »`,
  },
};

/** The example set for a UI language: its own for fr/es, English otherwise. */
export function commandExamplesFor(lang: string | undefined): CommandExamples {
  const code = (lang ?? 'en').slice(0, 2);
  return code === 'fr' || code === 'es' ? COMMAND_EXAMPLES[code] : COMMAND_EXAMPLES.en;
}

/**
 * The spoken commands block for a small local model (`compactVoice`): the two
 * behaviours that matter (give the short command, never claim to have done it)
 * without the verb list in seven languages, the window list and the « Irina, … »
 * examples. Measured on LFM3 1.7B: the full block (~2 000 chars) made it echo its
 * own name and offer to open windows nobody asked for.
 *
 * The typed chat uses the same block for a `compactChat` model (field
 * 2026-11-06, LFM2.5 8B: the full typed block made it open every answer with
 * « Irina, »).
 *
 * @param lang - The UI language: picks the example phrases
 * @param channel - Spoken (the orb, default) or typed (the chat): the verb it names
 * @returns The block, with its leading blank line
 */
export function buildCompactCommandsBlock(lang?: string, channel: 'typed' | 'spoken' = 'spoken'): string {
  const ex = commandExamplesFor(lang);
  const spoken = channel === 'spoken';
  return `\n\n[COMMANDS] The app runs short ${spoken ? 'spoken' : 'typed'} commands itself, before you are asked: ${ex.open} opens a window,`
    + ` ${ex.addTask} adds a task. You cannot open windows or act on the computer yourself: if they ask,`
    + ` reply with the short command to ${spoken ? 'say' : 'type'}, and never claim you did it.`;
}

/**
 * What the person can make happen by saying or typing a short command, said
 * to the model — because a command is executed BEFORE the model is asked, so
 * the model never sees one and, told nothing, denies that windows can be
 * opened (field, Tony, 2026-09-17, on both surfaces).
 *
 * Derived from this router's own constants and from the live window
 * catalogue, never written by hand: a hand-written list is stale the day a
 * widget is added. Lives here, next to the router it describes, so the two
 * cannot drift apart; `turnPrompt` re-exports the typed form for the chat.
 *
 * Two things it must make the model do: answer "can you open X?" with the
 * exact short command, and never claim to have opened anything — the app
 * does that, and says so.
 */
export function buildCommandsBlock(
  windowLabels: readonly string[],
  channel: 'typed' | 'spoken' = 'typed',
  /** The phrases the person taught (Settings › Voice), so "what are my commands" has an answer. */
  taughtPhrases: readonly string[] = [],
  /** The name the person gave their assistant (doc 123 §10): a sentence that
   *  starts with it is an ORDER the app shows for approval, on both channels. */
  assistantName?: string,
  /** The UI language: picks the example phrases (`commandExamplesFor`). */
  lang?: string,
): string {
  const ex = commandExamplesFor(lang);
  const names = windowLabels.map(s => s.trim()).filter(Boolean);
  if (names.length === 0) return '';
  const spoken = channel === 'spoken';
  const taught = taughtPhrases.map(s => s.trim()).filter(Boolean).slice(0, 30);
  const taughtLine = taught.length > 0
    ? ` They also taught the app these exact phrases in Settings, each one running an action of their choice: ${taught.map(p => `« ${p} »`).join(', ')}.`
    : '';
  // 🎭 The spoken router adds TASKS only (TASK_TRIGGERS); appointments have no
  // spoken door yet. The typed chat drafts both through its ops layer. Each
  // channel is told what IT can do, never what the other can.
  const order = (assistantName ?? '').trim();
  const orderLine = order
    ? ` A ${spoken ? 'sentence' : 'message'} that starts with your name (${ex.byName(order)})`
      + ' is an ORDER: the app shows what will be done for their approval, and their local agent does it on their computer'
      + ' (web searches, summaries, images, files); you never see those. If they ask how to have something done on their'
      + ` computer, tell them to start with « ${order}, ».`
    : '';
  const tail = spoken
    ? ` Adding a task works the same way: ${ex.addTask} is written to their backlog by the app.`
      + ' Appointments cannot be added by voice yet; say so and suggest the written chat.'
      + (orderLine || (` A sentence that starts with the name Hermes (${ex.byName('Hermes')})`
      + ' is handed by the app to their local Hermes agent, which can act on their computer, mail and files;'
      + ' you never see those, and if they ask how to make Hermes do something, tell them to start with « Hermes, ».'))
    : ` Changes to their tasks and appointments work the same way: asked plainly (${ex.typedOps}),`
      + ' a proposal is shown for their approval right after your reply.' + orderLine;
  return `\n\n[COMMANDS] The app runs some short ${spoken ? 'spoken sentences' : 'typed messages'} itself, before you are asked, so you never see them:`
    + ` a sentence of at most ${MAX_COMMAND_WORDS} words (politeness such as ${ex.courtesy} does not count)`
    // The UI language's verbs only (doc 207 lot 0); the router still reads all of them.
    + ` with an open verb (${openVerbsFor(lang).join(', ')}, or the same verb in another language) and a window name opens that window. Windows: ${names.join(', ')}.`
    + ' Three more act on a window they name, or on the one used last when none is named:'
    + ` ${ex.close} closes it, ${ex.fullscreen} maximizes it, ${ex.restore} restores it.`
    + ' You cannot open windows yourself. If they ask whether you can open, show or launch one, or ask'
    + ` for it in a longer sentence, reply with the exact short command to ${spoken ? 'say' : 'type'} (for example ${ex.open})`
    + ' — never say windows cannot be opened from here, and never claim you opened one.'
    + taughtLine
    + tail;
}

let ownTerms: ReadonlySet<string> | null = null;

/**
 * Every word this router reads for itself, folded like a catalogue term
 * (`tokenizeIntent`): the open, close, full-screen and restore verbs and
 * phrases, the courtesy phrases, the window-op fillers, the clause words and
 * the question openers. A learned word (doc 207 §14.3 guard 3) may never be
 * one of them: it would change what the router does with ITS words.
 */
export function routerOwnTerms(): ReadonlySet<string> {
  if (ownTerms) return ownTerms;
  const lists: ReadonlyArray<readonly string[]> = [
    OPEN_VERBS, CLOSE_VERBS.map(v => v.replace(/\(\?!.*$/, '')), FULLSCREEN_PHRASES, FULLSCREEN_VERBS, RESTORE_PHRASES,
    RESTORE_VERBS, COURTESY, [...WINDOW_OP_FILLER], CLAUSE_WORDS, QUESTION_OPENERS,
  ];
  const out = new Set<string>();
  for (const list of lists) for (const phrase of list) for (const tk of tokenizeIntent(norm(phrase))) out.add(tk.term);
  ownTerms = out;
  return out;
}
