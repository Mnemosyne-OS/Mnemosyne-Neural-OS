// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * settingsSearch — finding a setting by a word or a phrase: « clé », « micro »,
 * « GPU », « supprimer un coffre ».
 *
 * 2026-11-14, UX audit SH-01: the rail holds about thirty pages, and many of
 * them have tabs, with nothing to search them. The index below lists fourteen
 * pages and their forty tabs: the ones a page remembers under a storage key.
 * Spine Studio's three tabs are not remembered, so they are not listed. A person who
 * knows WHAT they want (an API key, the microphone, the graphics card) had to
 * guess under which page, then which tab. The rail now has a search field: it
 * lists « Page › Tab » lines found by their label or by words written for them
 * in each language (`settingsSearch.kw*`), accents and case ignored.
 *
 * How a phrase is read (verifier pass of 2026-11-14: « supprimer un coffre »,
 * the example above, found nothing, since every word had to sit somewhere and
 * « un » did only by chance):
 * - the function words of each language are dropped (« un », « the », « der »);
 *   a query made of them alone searches its last word (« la » for « langue »);
 * - every other word must be found on the line, by its light stem: « chiffrer »
 *   finds « chiffrement », « coffres » finds « coffre »;
 * - a word of two letters or fewer must start a word (« IA » is not the middle
 *   of « memoria »);
 * - a whole word ranks before a word's start, before a stem, before a word's
 *   middle; on the same kind the label goes before its page's, before a
 *   keyword; a line holding the words in one phrase goes before one holding
 *   them apart; on a full tie a keyword written earlier in its list wins;
 * - Chinese has no spaces: a run of it stands apart from the letters around
 *   it (« API密钥 »), may sit in the middle of a word whatever its length,
 *   and a run found nowhere whole matches where each of its pairs of
 *   characters is, cut from its start (« 删除保险库 »: 删除 · 保险, an odd
 *   last character is not asked for).
 * A verb no line holds (« ajouter », « changer ») is a word like the others:
 * the keyword lists carry the phrases people type (« ajouter une clé »).
 *
 * Values only, no component (Fast Refresh, doc 169 §2.1). The index is held to
 * the code by settingsSearch.test.ts: every page the container shows is here,
 * every tab is in its page's own list, every key exists in the 7 locales.
 *
 * @module settings/settingsSearch
 */

/**
 * A page of the rail, by its id in SettingsContent, and its label key. The
 * container's `pageAvailable` leaves out what its rail does not show now:
 * « setup » while no step waits, « developer » outside developer mode.
 */
export const SEARCH_PAGES: Readonly<Record<string, string>> = {
  profile: 'nav.profile',
  setup: 'nav.setup',
  appearance: 'nav.appearance',
  api: 'nav.api',
  vaults: 'nav.vaults',
  orgServer: 'nav.orgServer',
  connectors: 'nav.connectors',
  ocr: 'nav.ocr',
  theia: 'nav.theia',
  video: 'nav.video',
  voice: 'nav.voice',
  commands: 'nav.commands',
  gestures: 'nav.gestures',
  guard: 'nav.guard',
  spineStudio: 'spineStudio.title',
  dream: 'nav.dream',
  retrieval: 'nav.retrieval',
  harness: 'nav.harness',
  benchmarks: 'nav.benchmarks',
  governance: 'nav.governance',
  p2p: 'nav.p2p',
  agents: 'nav.agents',
  mail: 'nav.mail',
  shortcuts: 'nav.shortcuts',
  notifications: 'nav.notifications',
  web: 'nav.web',
  soul: 'nav.soul',
  backup: 'nav.backup',
  cartridge: 'nav.cartridge',
  about: 'nav.about',
  developers: 'nav.developers',
  developer: 'nav.developer',
  reset: 'nav.reset',
};

/**
 * The tabs of a page: the prefix of their label keys, their ids in the page's
 * own list, and the key under which the page remembers its last tab (the search
 * writes it, so the page opens on the tab found).
 */
export interface SearchTabs {
  prefix: string;
  tabs: readonly string[];
  storageKey: string;
}

/**
 * The pages whose tabs the search lists, by page id, with the key each page remembers its tab under.
 * For a page that takes no tab link, the search writes the tab under that key before opening the page.
 */
export const SEARCH_TABS: Readonly<Record<string, SearchTabs>> = {
  appearance: { prefix: 'appearance.tab', tabs: ['style', 'background', 'board', 'performance'], storageKey: 'mnemo:appearance_settings_tab' },
  api: { prefix: 'api.tab', tabs: ['model', 'npu', 'credits', 'memory', 'keys', 'costs'], storageKey: 'mnemo:api_settings_tab' },
  vaults: { prefix: 'vaultManager.tab', tabs: ['vaults', 'import', 'maintenance'], storageKey: 'mnemo:vaults_settings_tab' },
  theia: { prefix: 'theia.tab', tabs: ['memory', 'tools', 'create'], storageKey: 'mnemo:images_settings_tab' },
  video: { prefix: 'video.tab', tabs: ['editing', 'nvidia'], storageKey: 'mnemo:video_settings_tab' },
  voice: { prefix: 'voice.tab', tabs: ['listen', 'speak', 'orb', 'voiceprint'], storageKey: 'mnemo:voice_settings_tab' },
  commands: { prefix: 'commands.tab', tabs: ['phrases', 'routines'], storageKey: 'mnemo:commands_settings_tab' },
  gestures: { prefix: 'gestures.tab', tabs: ['camera', 'board'], storageKey: 'mnemo:gesture_settings_tab' },
  guard: { prefix: 'guard.tab', tabs: ['watch', 'face', 'settings', 'incidents'], storageKey: 'mnemo:guard_settings_tab' },
  retrieval: { prefix: 'retrieval.tab', tabs: ['log', 'compare'], storageKey: 'mnemo:retrieval_settings_tab' },
  harness: { prefix: 'harness.tab', tabs: ['turn', 'controls', 'paths'], storageKey: 'mnemo:harness_settings_tab' },
  governance: { prefix: 'governanceSettings.tab', tabs: ['duplicates', 'access', 'diagnostic'], storageKey: 'mnemo:governance_settings_tab' },
  agents: { prefix: 'agents.tab', tabs: ['connect', 'herdr', 'machines'], storageKey: 'mnemo:agents_settings_tab' },
  backup: { prefix: 'backup.tab', tabs: ['backup', 'security'], storageKey: 'mnemo:backup_settings_tab' },
};

/** Words that also find a page or one of its tabs, a comma list in each locale. */
export const SEARCH_KEYWORDS: ReadonlyArray<{ page: string; tab?: string; key: string }> = [
  { page: 'api', tab: 'model', key: 'settingsSearch.kwApiModel' },
  { page: 'api', tab: 'memory', key: 'settingsSearch.kwApiMemory' },
  { page: 'api', tab: 'keys', key: 'settingsSearch.kwApiKeys' },
  { page: 'api', tab: 'costs', key: 'settingsSearch.kwApiCosts' },
  { page: 'vaults', tab: 'vaults', key: 'settingsSearch.kwVaults' },
  { page: 'orgServer', key: 'settingsSearch.kwOrgServer' },
  { page: 'vaults', tab: 'import', key: 'settingsSearch.kwVaultsImport' },
  { page: 'vaults', tab: 'maintenance', key: 'settingsSearch.kwVaultsMaintenance' },
  { page: 'benchmarks', key: 'settingsSearch.kwBenchmarks' },
  { page: 'voice', tab: 'listen', key: 'settingsSearch.kwVoiceListen' },
  { page: 'voice', tab: 'speak', key: 'settingsSearch.kwVoiceSpeak' },
  { page: 'voice', tab: 'voiceprint', key: 'settingsSearch.kwVoiceprint' },
  { page: 'video', tab: 'editing', key: 'settingsSearch.kwVideoEditing' },
  { page: 'video', tab: 'nvidia', key: 'settingsSearch.kwGpu' },
  { page: 'appearance', tab: 'style', key: 'settingsSearch.kwStyle' },
  { page: 'appearance', tab: 'background', key: 'settingsSearch.kwBackground' },
  { page: 'appearance', tab: 'board', key: 'settingsSearch.kwBoard' },
  { page: 'appearance', tab: 'performance', key: 'settingsSearch.kwPerformance' },
  { page: 'backup', tab: 'backup', key: 'settingsSearch.kwBackup' },
  { page: 'backup', tab: 'security', key: 'settingsSearch.kwSecurity' },
  { page: 'agents', tab: 'connect', key: 'settingsSearch.kwAgents' },
  { page: 'governance', tab: 'duplicates', key: 'settingsSearch.kwGovernance' },
  { page: 'cartridge', key: 'settingsSearch.kwCartridge' },
  { page: 'developers', key: 'settingsSearch.kwDevelopers' },
  { page: 'connectors', key: 'settingsSearch.kwConnectors' },
  { page: 'notifications', key: 'settingsSearch.kwNotifications' },
  { page: 'ocr', key: 'settingsSearch.kwOcr' },
  { page: 'theia', key: 'settingsSearch.kwImages' },
  { page: 'p2p', key: 'settingsSearch.kwP2p' },
  { page: 'shortcuts', key: 'settingsSearch.kwShortcuts' },
  { page: 'profile', key: 'settingsSearch.kwProfile' },
  { page: 'reset', key: 'settingsSearch.kwReset' },
  { page: 'mail', key: 'settingsSearch.kwMail' },
  { page: 'guard', key: 'settingsSearch.kwGuard' },
  { page: 'dream', key: 'settingsSearch.kwDream' },
  { page: 'spineStudio', key: 'settingsSearch.kwSpines' },
  { page: 'retrieval', key: 'settingsSearch.kwRetrieval' },
  { page: 'harness', key: 'settingsSearch.kwHarness' },
  { page: 'soul', key: 'settingsSearch.kwSoul' },
  { page: 'web', key: 'settingsSearch.kwWeb' },
  { page: 'commands', key: 'settingsSearch.kwCommands' },
  { page: 'gestures', key: 'settingsSearch.kwGestures' },
];

/** Lower case, accents dropped, anything that is not a letter or a digit is a space. */
export function normalizeSearch(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/**
 * The words a query drops, per language: « supprimer UN coffre » finds what
 * « supprimer coffre » finds. The language typed is not known (an English word
 * in a French app is common), so the lists act as one set, compared after
 * normalizeSearch (« für » is « fur », « мой » is « мои »).
 */
const FUNCTION_WORDS_BY_LANG: Readonly<Record<string, string>> = {
  fr: 'le la les l un une des du de d au aux et ou en pour sur dans mon ma mes ce cet cette son sa ses',
  en: 'a an the of to for my in on and or',
  es: 'el la los las un una unos unas de del al y o para en mi mis',
  de: 'der die das den dem des ein eine einen einem und oder für im in mein meine',
  pt: 'o a os as um uma uns umas de do da dos das e ou para em no na meu minha',
  ru: 'и в на для мой моя с по',
};

const FUNCTION_WORDS: ReadonlySet<string> = new Set(
  Object.values(FUNCTION_WORDS_BY_LANG).flatMap(list => normalizeSearch(list).split(' ')),
);

/** Han script, written without spaces between words. */
const HAN = /\p{Script=Han}/u;
const HAN_RUNS = /\p{Script=Han}+/gu;

/** Where a keyword list is cut into its phrases. */
const KEYWORD_SEPARATORS = /[,，、;；]/;

/** The words of a text as the matcher compares them: a Han run stands apart from the letters around it (« API密钥 »). */
function tokenize(s: string): string[] {
  return normalizeSearch(s).replace(HAN_RUNS, run => ` ${run} `).split(' ').filter(Boolean);
}

/** One word typed, ready to compare. */
interface Term {
  word: string;
  /** Its light stem: the word itself up to 4 letters, else all but its last 2, never under 4. */
  stem: string;
  /** Whether it may sit in the middle of a word: not at 2 letters or fewer (« IA » in « memoria »). */
  inside: boolean;
  /** A Han run of 3 characters or more, cut in pairs from its start; an odd last character is not asked for. */
  pairs: readonly string[];
}

function termOf(word: string): Term {
  if (HAN.test(word)) {
    // Two Han characters are already a word, and words meet without a space:
    // the middle of a run is where another word starts. No stem either.
    return { word, stem: word, inside: true, pairs: hanPairs(word) };
  }
  const stem = word.length <= 4 ? word : word.slice(0, Math.max(4, word.length - 2));
  return { word, stem, inside: word.length > 2, pairs: [] };
}

function hanPairs(run: string): string[] {
  const chars = Array.from(run);
  if (chars.length < 3) return [];
  const pairs: string[] = [];
  for (let i = 0; i + 1 < chars.length; i += 2) pairs.push(chars.slice(i, i + 2).join(''));
  return pairs;
}

/** How a term meets a list of words: 4 a whole word, 3 a word's start, 2 its stem starts one, 1 the middle of one, 0 none. */
function quality(term: Term, words: readonly string[]): number {
  let best = 0;
  for (const x of words) {
    if (x === term.word) return 4;
    if (x.startsWith(term.word)) best = Math.max(best, 3);
    else if (x.startsWith(term.stem)) best = Math.max(best, 2);
    else if (term.inside && x.includes(term.stem)) best = Math.max(best, 1);
  }
  return best;
}

/** One line of the results: where it leads, and how it reads. */
export interface SettingsSearchHit {
  page: string;
  tab?: string;
  /** The page's label. */
  pageLabel: string;
  /** The tab's label, when the hit is a tab. */
  tabLabel?: string;
}

interface Candidate extends SettingsSearchHit {
  /** The words of its own label: the tab's, or the page's. */
  own: string[];
  /** For a tab, the words of its page's label. */
  parent: string[];
  /** Its keywords, phrase by phrase, in the order written. */
  keywords: string[][];
}

/** A term's best match on a line: its weight, and the rank of the keyword it came from (0 for a label). */
interface TermMatch {
  score: number;
  keyword: number;
}

/**
 * The kind of match leads (a whole word, a word's start, a stem, a middle);
 * where it was found breaks the tie: the line's label, its page's, a keyword.
 */
function matchTerm(term: Term, c: Candidate): TermMatch {
  let best: TermMatch = { score: 0, keyword: 0 };
  const consider = (q: number, where: number, keyword: number) => {
    const score = q > 0 ? q * 10 + where : 0;
    if (score > best.score || (score > 0 && score === best.score && keyword < best.keyword)) best = { score, keyword };
  };
  consider(quality(term, c.own), 2, 0);
  consider(quality(term, c.parent), 1, 0);
  c.keywords.forEach((phrase, i) => consider(quality(term, phrase), 0, i));
  if (best.score === 0 && term.pairs.length > 0) {
    // A Han run not found whole: each of its pairs somewhere on the line.
    const all = [...c.own, ...c.parent, ...c.keywords.flat()];
    if (term.pairs.every(p => all.some(x => x.includes(p)))) best = { score: 10, keyword: 0 };
  }
  return best;
}

/**
 * A line that holds the words typed together, in one of its phrases (its
 * label, its page's, one keyword), goes before one that holds them apart:
 * « copia de seguridad » is a keyword of Backup › Copia, while Security holds
 * « Copia » in its page's label and « Seguridad » in its own.
 */
function holdsTogether(terms: readonly Term[], c: Candidate): boolean {
  return [c.own, c.parent, ...c.keywords].some(phrase => terms.every(term => quality(term, phrase) > 0));
}

/** Less than one step of match kind (10), more than where two words were found (2 each). */
const TOGETHER_BONUS = 5;

/** Results shown at most: past that, the person types one more letter. */
const MAX_HITS = 12;

/**
 * The pages and tabs that hold every word typed but the function words, best
 * first (the rules are in the module's header).
 *
 * @param query - What the person typed
 * @param t - The app's translate function (labels and keywords, in its language)
 * @param pageAvailable - Whether the rail shows this page now (the developer page is not always there)
 * @returns At most twelve hits, empty for an empty query
 */
export function searchSettings(
  query: string,
  t: (key: string) => string,
  pageAvailable: (page: string) => boolean = () => true,
): SettingsSearchHit[] {
  const typed = tokenize(query);
  const content = typed.filter(w => !FUNCTION_WORDS.has(w));
  // Function words only: the last one is the word being typed (« la », « le son »).
  const terms = (content.length > 0 ? content : typed.slice(-1)).map(termOf);
  if (terms.length === 0) return [];

  const keywords = new Map<string, string[][]>();
  for (const k of SEARCH_KEYWORDS) {
    const id = `${k.page}|${k.tab ?? ''}`;
    const phrases = t(k.key).split(KEYWORD_SEPARATORS).map(tokenize).filter(p => p.length > 0);
    keywords.set(id, [...(keywords.get(id) ?? []), ...phrases]);
  }

  const candidates: Candidate[] = [];
  for (const [page, labelKey] of Object.entries(SEARCH_PAGES)) {
    if (!pageAvailable(page)) continue;
    const pageLabel = t(labelKey);
    const pageWords = tokenize(pageLabel);
    candidates.push({ page, pageLabel, own: pageWords, parent: [], keywords: keywords.get(`${page}|`) ?? [] });
    const tabs = SEARCH_TABS[page];
    for (const tab of tabs?.tabs ?? []) {
      const tabLabel = t(`${tabs?.prefix}.${tab}`);
      candidates.push({
        page, tab, pageLabel, tabLabel,
        own: tokenize(tabLabel), parent: pageWords, keywords: keywords.get(`${page}|${tab}`) ?? [],
      });
    }
  }

  return candidates
    .map(c => ({ c, matches: terms.map(term => matchTerm(term, c)) }))
    // Every word kept must be found on the line: two words narrow the list, never widen it.
    .filter(({ matches }) => matches.every(m => m.score > 0))
    .map(({ c, matches }) => ({
      c,
      score: matches.reduce((sum, m) => sum + m.score, 0) + (terms.length > 1 && holdsTogether(terms, c) ? TOGETHER_BONUS : 0),
      keyword: matches.reduce((sum, m) => sum + m.keyword, 0),
    }))
    // A stable sort: a full tie keeps the order of SEARCH_PAGES, which is the rail's.
    .sort((a, b) => b.score - a.score || a.keyword - b.keyword)
    .slice(0, MAX_HITS)
    .map(({ c }) => ({ page: c.page, tab: c.tab, pageLabel: c.pageLabel, tabLabel: c.tabLabel }));
}
