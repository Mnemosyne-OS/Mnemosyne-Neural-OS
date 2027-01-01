/**
 * Pure formatting / classification helpers for the MCP server.
 *
 * Extracted from index.ts so they can be unit-tested without a live WS backend.
 * The resonance helpers here fix the bug where `mnemosyne_resonance_list` returned a
 * ~189KB code blob: a loose `content.includes('[RESONANCE:')` match treated any
 * source file or commit mentioning the literal token as a resonance, and a
 * greedy `/Name:\s*(.+)/` capture then swallowed the whole file as its "name".
 */

import type { AskResult, MnemoChronicle, QueryResult } from './ws-client.js';
import { LOCAL_TIME_NOTE, localStamp, parseStoredTime } from './local-time.js';

/**
 * Unwrap the SemanticChunker envelope `{ raw, spineType, ... }` and return only
 * the `.raw` text. Falls back to the original string if it is not JSON-shaped.
 */
export function unwrapContent(s: string): string {
  try {
    const env = JSON.parse(s);
    if (env && typeof env === 'object') {
      if (typeof (env as { raw?: unknown }).raw === 'string') return (env as { raw: string }).raw;
      return JSON.stringify(env);
    }
  } catch { /* not JSON, keep as-is */ }
  return s;
}

// A real position chronicle written by mnemosyne_position_update STARTS with this
// marker. Anchoring at the body start is what rejects source files / commits that
// merely mention "[RESONANCE:" somewhere in the middle.
const RESONANCE_MARKER = /^\s*\[RESUME_SESSION\]\s*\[RESONANCE:/i;

/**
 * Identify a resonance STRUCTURALLY, never by a loose substring match:
 *   - spineType === 'RESONANCE'  (created via the cockpit or explicit ingest), or
 *   - a position chronicle whose (unwrapped) body STARTS with the
 *     "[RESUME_SESSION] [RESONANCE:<id>]" marker.
 */
export function isResonanceChronicle(spineType: string, body: string): boolean {
  return String(spineType).toUpperCase() === 'RESONANCE' || RESONANCE_MARKER.test(body);
}

/** Keep only the chronicles that are genuinely resonances. */
export function selectResonances(chronicles: MnemoChronicle[]): MnemoChronicle[] {
  return chronicles.filter(c => isResonanceChronicle(c.spineType, unwrapContent(c.content ?? '')));
}

const cap = (s: string, n: number): string =>
  s.length > n ? s.slice(0, n).trimEnd() + '…' : s;

const firstLine = (s: string): string => (s.split(/\r?\n/)[0] ?? '').trim();

export interface ResonanceView {
  id:          string;
  phase:       string;
  /** Minutes since the chronicle was saved; null when its time cannot be read, never a made-up 0. */
  agoMin:      number | null;
  chronicleId: string;
}

/**
 * Compact, display-safe view of a resonance chronicle. Every field is capped and
 * first-line-bounded so a malformed chronicle can never blow up the output again.
 */
export function toResonanceView(c: MnemoChronicle, now: number = Date.now()): ResonanceView {
  const body    = unwrapContent(c.content ?? '');
  const idMatch = body.match(/\[RESONANCE:([^\]]+)\]/i);
  const id      = cap((idMatch?.[1] ?? String(c.id)).trim(), 60);
  // update_position writes "<phase> — <iso>" on the line right after the marker.
  const phaseM  = body.match(/\[RESONANCE:[^\]]+\]\s*\r?\n\s*([^\n\r]+?)\s+—\s+\d{4}-\d{2}-\d{2}/);
  const phase   = phaseM?.[1] ? cap(phaseM[1].trim(), 60) : cap(firstLine(body) || String(c.spineType), 60);
  const ts      = parseStoredTime(c.timestamp);
  const agoMin  = ts !== null ? Math.max(0, Math.round((now - ts) / 60000)) : null;
  return { id, phase, agoMin, chronicleId: String(c.id) };
}

/** One listing line of a resonance; an unreadable time says so instead of "0min ago". */
export function resonanceLine(v: ResonanceView): string {
  const age = v.agoMin === null ? 'update time unknown' : `updated ${v.agoMin}min ago`;
  return `- **${v.id}** · ${v.phase} · ${age} \`#${v.chronicleId}\``;
}

/** Render the full resonance listing body (without the surrounding headers). */
export function formatResonances(chronicles: MnemoChronicle[], now: number = Date.now()): string {
  return selectResonances(chronicles).map(c => resonanceLine(toResonanceView(c, now))).join('\n');
}

// ── Voice rendering (re-exported from voice-format.ts) ────────────────────────
export {
  voiceError,
  sceneReport,
  renderReport,
  type VoiceSceneLike,
  type VoiceJobLike,
} from './voice-format.js';

/** An ISO instant → epoch ms, or null when it cannot be read. */
function instantOf(iso: unknown): number | null {
  if (typeof iso !== 'string') return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/** The local day of an instant, `YYYY-MM-DD` (this machine's clock, never UTC). */
const localDay = (ms: number): string => localStamp(ms).slice(0, 10);
const localTime = (ms: number): string => localStamp(ms).slice(11);

/**
 * One line for a result whose source file no longer says what the memory says,
 * or null. Only `changed` and `missing` print: a current file, an unchecked one,
 * or a row with no file cost nothing, so a fresh vault adds zero tokens.
 * The path is printed because it is the fix: the agent can read the file.
 */
export function freshnessLine(freshness: unknown): string | null {
  if (!freshness || typeof freshness !== 'object') return null;
  const f = freshness as Record<string, unknown>;
  const filePath = typeof f['filePath'] === 'string' && f['filePath'] ? f['filePath'] : null;
  if (!filePath) return null;
  if (f['state'] === 'changed') {
    const modified = instantOf(f['modifiedAt']);
    const read = instantOf(f['readAt']);
    if (modified === null || read === null) return null;
    // Two dates on the same local day say nothing on their own: print the times.
    const when = localDay(modified) === localDay(read)
      ? `on ${localDay(modified)} at ${localTime(modified)}, after this memory was taken at ${localTime(read)}`
      : `on ${localDay(modified)}, after this memory was taken on ${localDay(read)}`;
    return `> ⚠️ Stale: the file changed ${when} (local time). Read \`${filePath}\` for its current state.`;
  }
  if (f['state'] === 'missing') {
    const read = instantOf(f['readAt']);
    return `> ⚠️ Gone: \`${filePath}\` no longer exists${read !== null ? `; this memory was taken on ${localDay(read)}` : ''}.`;
  }
  return null;
}

/**
 * The names an answer gives the other memory commands, per door. The MCP and
 * `mnemo` print the same answers; only these words differ. Passed in, never
 * substituted afterwards: a replace over the whole output also rewrote the
 * memories themselves, which quote these tool names (verification of
 * 2026-12-07, doc 206 §6 bis).
 */
export interface DoorWords {
  /** The raw search. */
  query: string;
  /** The answered search. */
  ask: string;
  /** How to read a cut row whole, given its full length in characters. */
  readWhole: (totalChars: number) => string;
  /** How to read a cut source of an ask whole. */
  readSource: string;
}

/** The MCP's words. `max_content_chars` stops at 4000 there. */
export const MCP_WORDS: DoorWords = {
  query: 'mnemosyne_memory_query',
  ask: 'mnemosyne_memory_ask',
  readWhole: (n) => `Re-query with max_content_chars: ${Math.min(n, 4000)}`,
  readSource: 'mnemosyne_memory_query',
};

/**
 * What `mnemosyne_memory_query` says INSTEAD of results, or null when the rows
 * are real search results. Three answers that used to read as one:
 *
 *   - the app refused or failed: nothing was read, so "nothing found" would be
 *     a claim about the vault that the search never made;
 *   - the embed failed and the app fell back to the N most RECENT memories
 *     (`_semantic.used === false`). Those rows carry no score, the app prints
 *     them as 1.000, and shown as results they read as a perfect ranking that
 *     never happened. They are refused, never shown;
 *   - the search ran and matched nothing: the only honest "no chronicles found".
 *
 * An app too old to send `_semantic` is not a fallback: absent is not false.
 */
export function queryRefusal(result: QueryResult, vault: string, filterHint = '', words: DoorWords = MCP_WORDS): string | null {
  const failure = searchFailure(result, vault, words);
  if (failure !== null) return failure;
  if (result.chronicles.length === 0 && result._semantic?.embedStall === true) {
    // Only the words were searched: no match there says nothing about the meaning.
    return `No chronicles found in vault:${vault} by their words${filterHint}. The local embedder was busy, so the search by meaning did not run: `
      + `this says nothing about what the vault holds. Retry in about 30 s, one search at a time.`;
  }
  if (result.chronicles.length === 0) {
    return `No chronicles found in vault:${vault} for this query${filterHint}. The search ran and matched nothing.`;
  }
  return null;
}

/**
 * The two answers of `queryRefusal` that say the rows are NOT a search result:
 * the app failed, or it fell back to its most recent memories. Null when the
 * search ran, whatever it found. The resonance tools read this one, because an
 * empty result means something of their own ("no resonance yet").
 * An empty error string reads as no reason, like an absent one.
 */
export function searchFailure(result: QueryResult, vault: string, words: DoorWords = MCP_WORDS): string | null {
  if (!result.success) {
    return `Mnemosyne could not search vault:${vault}: ${result.error || 'no reason given'}. `
      + `This is a failed search, not an empty one: nothing was read, so it says nothing about what the vault holds.`;
  }
  const semantic = result._semantic;
  if (semantic && semantic.wanted === true && semantic.used === false) {
    // EMBED_STALL (2026-11-25, four searches sent at once): the one local
    // embedder is busy, usually for under a minute. Say so, say when to come
    // back, and say that parallel searches only queue on it.
    if ((semantic.error ?? '').includes('EMBED_STALL')) {
      return `Mnemosyne could not run this search on vault:${vault}: the local embedder is busy (${semantic.error}). `
        + `Nothing is wrong with the vault, and no results are shown. Retry in about 30 s. `
        + `All searches share that one embedder, so send them one at a time rather than in parallel. `
        + `${words.ask} still answers meanwhile, from the words of the vault.`;
    }
    return `Mnemosyne could not run this search on vault:${vault}: ${semantic.error || 'no reason given'}. `
      + `The app fell back to its most recent memories, which are not results for this query, so none are shown. `
      + `This says nothing about what the vault holds. Retry once the embedder is back, or use ${words.ask}.`;
  }
  return null;
}

/**
 * The line above results the app ranked by their words alone because the
 * embedder was busy (`_semantic.embedStall`, doc 178 §14.9), or null. The
 * rows are real matches, but the search by meaning did not run.
 */
export function embedStallNote(result: QueryResult): string | null {
  if (result._semantic?.embedStall !== true) return null;
  return 'The local embedder was busy, so these results are ranked by their words alone, not by meaning. '
    + 'A paraphrase may be missing: retry in about 30 s, one search at a time, for the full search.';
}

/**
 * The saved position of ONE resonance, or null. A search for an id ranks
 * whatever is nearest, so the first row can be any document: only a resonance
 * chronicle carrying this exact `[RESONANCE:<id>]` marker is that position.
 * Rows come newest-relevant first, so the first match is returned.
 */
export function findPosition(chronicles: MnemoChronicle[], resonanceId: string): MnemoChronicle | null {
  const marker = `[RESONANCE:${resonanceId}]`;
  return selectResonances(chronicles).find(c => unwrapContent(c.content ?? '').includes(marker)) ?? null;
}

/**
 * The score as printed beside a query row. A row nobody scored (a hit of the
 * keyword channel alone) says so: an older app sent 1 for it, and "1.000" read
 * as a perfect match.
 */
export function scoreLabel(score: unknown): string {
  return typeof score === 'number' && Number.isFinite(score)
    ? `score: ${score.toFixed(3)}`
    : 'unscored (keyword match)';
}

// Spine types that are design/vision/doc material: their identifiers (class
// names, file paths, intents) may be idealized and not match the actual code.
const DOC_SPINES = new Set([
  'DOCUMENT', 'VISION', 'NOTE', 'IDEATIONAL', 'HYPOTHESIS', 'CONTEXTUAL', 'CONCERN',
]);

// Strong signs that a text names code: the identifiers the design-doc warning
// asks the agent to verify. Kept strict on purpose: bare CamelCase ("PowerPoint",
// "DocuSign") and document extensions (.pdf, .docx, .md) appear in any business
// document and say nothing about code.
const CODE_SIGNS: readonly RegExp[] = [
  /`[^`\n]+`/,                                    // an inline code span, or a fence
  /\b[\w-]+\.(?:ts|tsx|js|jsx|mjs|cjs|py|rs|go|java|kt|cs|cpp|hpp|rb|php|swift|vue|svelte|sql|ps1|sh|json|ya?ml|toml)\b/i,
  /(?:^|[\s("'])(?:src|packages|apps|lib)\/[\w.-]/m, // a repository path
  /\b[A-Za-z_$][\w$]*\(\)/,                        // a call: foo()
  /\w::\w/,                                        // a scoped name: A::B
];

/** Whether a text names code identifiers (file paths, calls, inline code). */
export function namesCode(text: string): boolean {
  return CODE_SIGNS.some(re => re.test(text));
}

/**
 * Whether a query row is design material an agent should check against the
 * source code before trusting its identifiers.
 *
 * NOTE is also the default spine of `mnemosyne_memory_ingest`, so it counts
 * only when the row came from a file on disk (DocWatch): an agent's own note
 * ("my validation drink is …") carried the "verify against the actual source
 * code" warning, seen under DeepSeek Harness on 2026-10-28.
 *
 * The body must also name code. A contract, a maintenance procedure or a
 * telework agreement read by DocWatch is a NOTE from a file too, and on
 * 2026-11-25 every row of three demo vaults of company documents carried the
 * "verify against the actual source code" line: noise to the agent reading
 * them, and tokens on every row. Judged on the whole body, never the snippet,
 * so the warning does not depend on `max_content_chars`.
 */
export function isDesignDoc(spineType: unknown, sourceAppId: unknown, body: string): boolean {
  const spine = String(spineType ?? '').toUpperCase();
  if (!DOC_SPINES.has(spine)) return false;
  if (spine === 'NOTE' && String(sourceAppId ?? '').toUpperCase() !== 'DOCWATCH') return false;
  return namesCode(body);
}

export interface QueryRowOptions {
  /** Characters of body kept before the truncation hint. */
  maxContentChars: number;
  /** The words-only vault judged this row a partial match (readCoverage). */
  notAdmitted?: boolean;
  /** The door's words for the truncation hint; the MCP's when absent. */
  words?: DoorWords;
}

/**
 * One result row of `mnemosyne_memory_query`, as the agent reads it. Lives
 * here so the output itself is tested: the guards it carries (the date line
 * omitted when the time cannot be read, the design-doc warning) were checked
 * only by reading index.ts as text, and inverting either left every test green
 * (verification of 2026-10-28).
 */
export function formatQueryRow(c: MnemoChronicle, index: number, options: QueryRowOptions): string {
  const savedAt  = parseStoredTime(c.timestamp);
  const stale    = freshnessLine(c.freshness);
  const raw      = unwrapContent(c.content ?? '');
  const totalLen = raw.length;
  const truncated = totalLen > options.maxContentChars;
  const snippet  = truncated ? raw.slice(0, options.maxContentChars).trimEnd() + '…' : raw;
  const truncHint = truncated
    ? `\n\n_(content truncated, ${totalLen} chars total. ${(options.words ?? MCP_WORDS).readWhole(totalLen)} for the full body, or call ${(options.words ?? MCP_WORDS).query} with a more specific text to surface the right chunk.)_`
    : '';
  return [
    `### [${index + 1}] ${c.spineType} · ${scoreLabel(c.score)}`,
    `**ID:** ${c.id}`,
    // An unreadable time prints no date line: absent, never a made-up one.
    ...(savedAt !== null ? [`**Date:** ${localStamp(savedAt)}`] : []),
    `**Source:** ${c.source_app_id}`,
    // Design material is flagged so an agent verifies its identifiers before trusting them.
    ...(isDesignDoc(c.spineType, c.source_app_id, raw)
      ? ['> ⚠️ Design/vision doc: verify class names, file paths and identifiers against the actual source code before relying on them.']
      : []),
    ...(stale ? [stale] : []),
    ...(options.notAdmitted ? ['> Not admitted: this row matches only some words of the query.'] : []),
    '',
    snippet || '_(no content)_',
    truncHint,
  ].join('\n');
}

export interface CoverageView {
  /** One line for the whole answer. */
  summary: string;
  /** Per served row, in rank order: true when the engine would NOT admit it. */
  notAdmitted: boolean[];
}

/**
 * What the engine measured about a words-only vault's rows, or null when it
 * measured nothing (any other vault, or an older app). `admitted` counts the
 * rows the chat would let into an answer; a row it would not admit matches only
 * some words of the question, and is the nearest the engine comes to "I don't
 * know". Per-row verdicts are used only when they line up with the rows shown.
 */
export function readCoverage(result: QueryResult): CoverageView | null {
  const raw = result._semantic?.lexicalCoverage;
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as { measured?: unknown; admitted?: unknown; rows?: unknown };
  if (typeof c.measured !== 'number' || typeof c.admitted !== 'number' || c.measured <= 0) return null;
  const rows = Array.isArray(c.rows) ? c.rows : [];
  const aligned = rows.length === result.chronicles.length;
  const notAdmitted = result.chronicles.map((_, i) => {
    const r = aligned ? rows[i] as { admitted?: unknown } | null : null;
    return !!r && typeof r === 'object' && r.admitted === false;
  });
  const summary = c.admitted === 0
    ? `> ⚠️ Words-only vault: the engine judged none of the ${c.measured} rows it measured worth a place in an answer. They match only some words of the query; treat this as "nothing found".`
    : `> Words-only vault: the engine judged ${c.admitted} of the ${c.measured} rows it measured worth a place in an answer.`;
  return { summary, notAdmitted };
}

/**
 * The whole answer of a memory search: the refusal when there is one
 * (`queryRefusal`), else the header and the rows. Shared by
 * `mnemosyne_memory_query` and `mnemo query`, so the two never print a
 * different result for the same search.
 */
export function renderQueryAnswer(result: QueryResult, o: {
  query: string; vault: string; maxContentChars: number; spineTypeFilter?: readonly string[]; words?: DoorWords;
}): string {
  // A failed search, a fallback to recent memories and a real empty match are
  // three different answers (queryRefusal).
  const filterHint = o.spineTypeFilter?.length ? ` (filter: ${o.spineTypeFilter.join(',')})` : '';
  const refusal = queryRefusal(result, o.vault, filterHint, o.words);
  if (refusal !== null) return refusal;

  // A words-only vault's own verdict on its rows (absent elsewhere).
  const coverage = readCoverage(result);
  const formatted = result.chronicles
    .map((c, i) => formatQueryRow(c, i, { maxContentChars: o.maxContentChars, notAdmitted: coverage?.notAdmitted[i] === true, ...(o.words ? { words: o.words } : {}) }))
    .join('\n\n---\n\n');

  const filterLine = o.spineTypeFilter?.length ? `\nFilter: spineType ∈ {${o.spineTypeFilter.join(', ')}}` : '';
  const coverageLine = coverage ? `\n${coverage.summary}` : '';
  // [EMBED-STALL] Ranked by their words alone: say it above the rows.
  const stall = embedStallNote(result);
  const stallLine = stall ? `\n⚠️ ${stall}` : '';
  return `# Mnemosyne Query: "${o.query}"\n\n${result.chronicles.length} result(s) · snippet=${o.maxContentChars}c${filterLine}${coverageLine}${stallLine}\n${LOCAL_TIME_NOTE}\n\n${formatted}`;
}

/** How `renderAskAnswer` prints, per door. */
export interface AskRenderOptions {
  /** The CLI: every source first, then the prose under the name of its model. */
  sourcesFirst?: boolean;
  /** The door's words; the MCP's when absent. */
  words?: DoorWords;
}

/**
 * The model name the pipeline reports when it could call no model at all
 * (rag-pipeline.ts, `[OFFLINE SYSTEM]` text with `success: true`). That text
 * is the app saying it failed, never an answer, and never "written by" anyone.
 */
export const OFFLINE_MODEL = 'Offline-Mock';

/** True when the "answer" is the pipeline's offline stand-in. */
export function isOfflineAnswer(result: AskResult): boolean {
  return result.model === OFFLINE_MODEL || result.answer.trimStart().startsWith('[OFFLINE SYSTEM]');
}

/** Characters of each ask source shown; the MCP shows its first six sources. */
const SOURCE_CHARS = 200;
const MCP_SOURCE_COUNT = 6;

/**
 * The prose answer of `sdk.ask` with its sources, or the line that says there
 * is none. The caller handles `success: false`. Shared by
 * `mnemosyne_memory_ask` and `mnemo ask`.
 *
 * `sourcesFirst` (the CLI) prints EVERY source, then the prose under the name
 * of the model that wrote it, and keeps the sources when the prose is empty.
 * Measured 2026-12-07 on 24 architecture questions: the sources held the right
 * doc 16/24 whatever the model, the prose was plausible ~3/24 with LFM2.5 1.2B
 * and ~13/24 with the 8B, and the 8B left 6/24 empty (doc 206 §6 ter).
 */
export function renderAskAnswer(result: AskResult, question: string, vault: string, opts: AskRenderOptions = {}): string {
  const words = opts.words ?? MCP_WORDS;
  if (opts.sourcesFirst) return renderAskSourcesFirst(result, question, vault, words);
  if (isOfflineAnswer(result)) {
    return `Mnemosyne could not call a language model, so there is no answer for this on vault:${vault}.`
      + `${askSourcesBlock(result, MCP_SOURCE_COUNT, words)}`;
  }
  if (!result.answer.trim()) {
    return `Mnemosyne has no answer grounded in vault:${vault} for this. Try ${words.query} for raw chronicles, or rephrase.`;
  }
  const modelNote = result.model ? `\n\n_Answer written by ${result.model}._` : '';
  return `# Mnemosyne, "${question}" (vault:${vault})\n\n${result.answer}${askSourcesBlock(result, MCP_SOURCE_COUNT, words)}${modelNote}`;
}

/** The source lines of an ask, the first `limit`, each cut at SOURCE_CHARS. */
function askSourceLines(result: AskResult, limit: number): { lines: string; cut: boolean } {
  let cut = false;
  const lines = (result.sources ?? []).slice(0, limit).map((c, i) => {
    const raw     = unwrapContent(c.content ?? '');
    if (raw.length > SOURCE_CHARS) cut = true;
    const snippet = raw.length > SOURCE_CHARS ? raw.slice(0, SOURCE_CHARS).trimEnd() + '…' : raw;
    const stale   = freshnessLine(c.freshness);
    return `- [${i + 1}] ${c.spineType} · ${c.id}${snippet ? `: ${snippet}` : ''}${stale ? `
  ${stale}` : ''}`;
  }).join('\n');
  return { lines, cut };
}

/** The MCP's sources block, under its answer. Says "6 of 8" when it shows fewer than it got. */
function askSourcesBlock(result: AskResult, limit: number, words: DoorWords): string {
  const total = (result.sources ?? []).length;
  const { lines, cut } = askSourceLines(result, limit);
  if (!lines) return '\n\n_(no sources returned; treat with caution.)_';
  const count = total > limit ? `${limit} of ${total}` : `${total}`;
  const cutNote = cut ? ` Each is cut at ${SOURCE_CHARS} characters; ${words.readSource} prints them whole.` : '';
  return `\n\n---\n**Sources (${count}), verify before trusting:**${cutNote}\n${lines}`;
}

function renderAskSourcesFirst(result: AskResult, question: string, vault: string, words: DoorWords): string {
  const total = (result.sources ?? []).length;
  const { lines, cut } = askSourceLines(result, total);
  const head = `# Mnemosyne, "${question}" (vault:${vault})`;
  const cutNote = cut ? ` Each is cut at ${SOURCE_CHARS} characters; ${words.readSource} prints them whole.` : '';
  const sourcesBlock = lines
    ? `**Sources (${total}): the memories found. Read these first.**${cutNote}\n${lines}`
    : '_No sources were returned._';
  if (isOfflineAnswer(result)) {
    return `${head}\n\n${sourcesBlock}\n\n---\n**No prose answer**: the app could not call a language model. The sources above are what the vault holds on this.`;
  }
  const by = result.model ? `written by ${result.model}` : 'the app did not say which model wrote it';
  const prose = result.answer.trim()
    ? `**Answer (${by}). A model rewording of the sources: check it against them.**\n\n${result.answer}`
    : `**No prose answer** (${by}): the model returned nothing. The sources above are what the vault holds on this.`;
  return `${head}\n\n${sourcesBlock}\n\n---\n${prose}`;
}
