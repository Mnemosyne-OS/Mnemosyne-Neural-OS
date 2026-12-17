// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * healthModel — the shape of a memory health report, and the pure reading of it.
 *
 * ⚠️ NO IMPORTS. The renderer bundles this module to render the report and to
 * build the copy-paste prompt, and a single `node:` import here would break its
 * build (the `selfHostedUrl.ts` lesson, doc 97 §4).
 *
 * 🎭 The whole point of this file is the third state. A check that could not run
 * reports `unknown`, never `0`: a panel that shows green because it failed to look
 * is worse than no panel, because the green is read as a measurement. Every count
 * is therefore `number | null`, and `null` renders as "not measured" everywhere.
 *
 * @module shared/health/healthModel
 */

/** The checks this report can carry. One id per row on screen. */
export type HealthCheckId =
  | 'filesGone'          // a source is live in the registry, its file is not on disk
  | 'filesBack'          // a source is marked deleted, its file IS on disk
  | 'movesLost'          // a source was moved onto a path that no longer exists
  | 'contentStale'       // the stored content no longer matches the file
  | 'duplicatedFolders'  // the same file is live in more than one vault
  | 'foreignCode'        // third-party dependency trees are in memory
  | 'lexicalOrphans'     // the word index still scores chronicles that are gone
  | 'lexicalBacklog';    // chronicles the word index has not read yet

/** Who may act on a finding. The panel never blurs these two. */
export type HealthFixer =
  /** Touches no memory: pointers, tombstones, index rows. An agent may do it. */
  | 'agent'
  /** Deletes a chronicle, or decides which vault owns a folder. The human decides. */
  | 'human';

/** One example under a finding. The renderer decides how to read it aloud. */
export interface HealthSample {
  /** A path, a folder, a name — the thing itself, never a sentence. */
  readonly label: string;
  /** How many things sit under `label`, when the example is a group. */
  readonly count?: number;
  /**
   * How far behind the stored copy is, in days.
   * 🎭 `null` is an unreadable timestamp and must not render as day zero.
   */
  readonly days?: number | null;
}

export interface HealthFinding {
  readonly id: HealthCheckId;
  /**
   * How many things are wrong, or `null` when the check could not run.
   * 🎭 `0` means "looked, found nothing". `null` means "did not look".
   */
  readonly count: number | null;
  /** Why it could not run, when `count` is null. Shown verbatim. */
  readonly unknownReason?: string;
  /** Who is allowed to act on it. */
  readonly fixer: HealthFixer;
  /**
   * At most a handful of examples, for the human to recognise the thing.
   *
   * 🚨 STRUCTURED, never a built sentence. This runs in main and the panel is
   * translated into seven languages: a sample built here as `95 in docs/…` puts
   * an English word inside a French screen, which is what the field screenshot
   * showed. Main supplies the parts, the renderer supplies the words.
   */
  readonly samples?: readonly HealthSample[];
  /**
   * The share of the population this check actually examined, when it is bounded.
   * `null` when the check is exhaustive. A partial pass must never read as a clean
   * one, so this travels with the count.
   */
  readonly examined?: { readonly seen: number; readonly total: number } | null;
}

export interface HealthReport {
  /** When the scan ran, ISO. */
  readonly at: string;
  /** How long it took, for the human to know what they are waiting for next time. */
  readonly durationMs: number;
  /** Whether the expensive content pass was part of this scan. */
  readonly deep: boolean;
  readonly findings: readonly HealthFinding[];
  /** Vaults the scan could not open at all — named, never silently skipped. */
  readonly unreadableVaults?: readonly string[];
}

/**
 * A check that only got through PART of its population.
 *
 * 🚨 The comment on {@link HealthFinding.examined} has said since day one that a
 * partial pass must never read as a clean one — and nothing enforced it. A finding
 * that looked at 12 of 18 000 rows and found nothing carried `count: 0`, which
 * `isWorthShowing` dropped and `verdictOf` then counted as evidence of health. A
 * rule that lives only in a comment is a rule the next reading will break.
 */
export function isPartial(f: HealthFinding): boolean {
  return !!f.examined && f.examined.seen < f.examined.total;
}

/** A finding worth showing: something is wrong, or we could not tell — fully or in part. */
export function isWorthShowing(f: HealthFinding): boolean {
  return f.count === null || f.count > 0 || isPartial(f);
}

/**
 * The one-line verdict for the whole report.
 *
 * 🚨 `unknown` outranks `clean`. If any check could not run — or could only run over
 * part of what it was asked about — the report does not get to say the memory is
 * healthy. It says it does not know, which is the honest summary and the one that
 * makes someone look.
 */
export type HealthVerdict = 'clean' | 'unknown' | 'issues';

export function verdictOf(report: HealthReport): HealthVerdict {
  const shown = report.findings.filter(isWorthShowing);
  if (shown.some(f => f.count !== null && f.count > 0)) return 'issues';
  if (shown.some(f => f.count === null || isPartial(f))) return 'unknown';
  return 'clean';
}

/**
 * Findings that belong to NEITHER action group: nothing is known about what to do.
 *
 * A `null` count is the obvious one. A partial pass that found nothing is the other:
 * it has no work to hand anybody, and dropping it off the screen while the headline
 * says "some checks could not run" leaves a verdict no row explains.
 */
export function inconclusive(report: HealthReport): readonly HealthFinding[] {
  return report.findings.filter(f => f.count === null || (f.count === 0 && isPartial(f)));
}

/** Findings an agent may act on alone, in the order they should be done. */
export function agentFixable(report: HealthReport): readonly HealthFinding[] {
  return report.findings.filter(f => f.fixer === 'agent' && f.count !== null && f.count > 0);
}

/** Findings that need the human, because they cost memory or ownership. */
export function humanOnly(report: HealthReport): readonly HealthFinding[] {
  return report.findings.filter(f => f.fixer === 'human' && f.count !== null && f.count > 0);
}

// ── the copy-paste prompt ────────────────────────────────────────────────────

/**
 * What each finding means, in one sentence, for an agent that has never seen this
 * codebase. Deliberately NOT the UI strings: those are translated and shortened
 * for a panel, while this text travels into someone else's context window and has
 * to stand alone.
 */
const PROMPT_LINES: Record<HealthCheckId, string> = {
  filesGone:
    'sources the registry still calls live, whose file is no longer on disk',
  filesBack:
    'sources marked deleted whose file is back on disk, so their edits are not being tracked',
  movesLost:
    'sources recorded as moved onto a path that does not exist',
  contentStale:
    'sources whose stored content no longer matches the file, so memory can answer with an old version',
  duplicatedFolders:
    'files that are live in more than one vault, which can spend two slots of one answer on one document',
  // ⚠️ SECOND RENDERING of the sentence the panel shows. The locale files were
  // corrected after the field screenshot and this one was not, so the copied report
  // went on calling the user's own `release/` folder third-party code. One meaning,
  // two places, and only one of them gets looked at.
  foreignCode:
    'files from a directory DocWatch normally prunes: a build output (dist, release, out) or a '
    + 'dependency tree (node_modules, a virtualenv). NOT necessarily third-party — the user\'s own '
    + 'release folder lands here too, so do not describe it as somebody else\'s code',
  lexicalOrphans:
    'word-index rows pointing at chronicles that no longer exist, still counted in the corpus statistics',
  lexicalBacklog:
    'chronicles the word index has not read yet, so the lexical channel is incomplete and stands down',
};

/** How a count reads when it may be absent. Never invents a zero. */
function countText(f: HealthFinding): string {
  if (f.count === null) return `NOT MEASURED (${f.unknownReason ?? 'reason not recorded'})`;
  const partial = f.examined ? ` — examined ${f.examined.seen} of ${f.examined.total}` : '';
  return `${f.count}${partial}`;
}

/**
 * The block the human copies into an agent.
 *
 * ⚖️ It ends in QUESTIONS rather than instructions. A list of numbers invites a
 * script; the questions are what stop an agent from deleting memory to make a
 * counter go to zero, which is the one failure mode that cannot be undone.
 */
export function buildAgentPrompt(report: HealthReport): string {
  const shown = report.findings.filter(isWorthShowing);
  const out: string[] = [];

  out.push('# Mnemosyne OS — memory health report');
  out.push('');
  out.push(`Measured ${report.at} in ${(report.durationMs / 1000).toFixed(1)}s` +
    `${report.deep ? ' (including the file-content pass)' : ' (quick scan, file contents NOT compared)'}.`);
  if (report.unreadableVaults?.length) {
    out.push('');
    out.push(`⚠️ ${report.unreadableVaults.length} vault(s) could not be opened, so every count below is a LOWER bound: ` +
      report.unreadableVaults.join(', '));
  }
  out.push('');

  if (shown.length === 0) {
    out.push('Every check ran and found nothing. Nothing to do.');
    return out.join('\n');
  }

  out.push('## What was found');
  out.push('');
  for (const f of shown) {
    out.push(`- **${f.id}** — ${countText(f)}: ${PROMPT_LINES[f.id]}` +
      `${f.fixer === 'human' ? '  ⛔ needs a human decision' : ''}`);
    for (const s of f.samples ?? []) {
      const extra = s.count !== undefined ? ` (${s.count})`
        : s.days === null ? ' (age unknown)'
        : s.days !== undefined ? ` (${s.days}d behind)` : '';
      out.push(`    - ${s.label}${extra}`);
    }
  }
  out.push('');

  out.push('## The rule that matters');
  out.push('');
  out.push('A registry row, a word-index row and a tombstone are POINTERS. Removing one that');
  out.push('points at nothing costs nothing. A chronicle is the MEMORY ITSELF: deleting one is');
  out.push('not cleanup, and neither is deciding which vault owns a folder. Those two stay with');
  out.push('the human, always, even when a counter would look better afterwards.');
  out.push('');

  out.push('## Answer these before you touch anything');
  out.push('');
  out.push('1. Which of these can be fixed WITHOUT deleting a single chronicle? Do only those, and say which.');
  out.push('2. For anything you would delete: what exactly is lost, and does that content exist somewhere else right now? Prove it, do not assume it.');
  out.push('3. For a file live in two vaults: which vault should own it, and on what evidence? If you cannot say, it is not yours to decide.');
  out.push('4. What will you READ BACK afterwards to show the fix worked, rather than reporting the count you intended to reach?');
  out.push('5. What did you NOT do, and why?');

  return out.join('\n');
}
