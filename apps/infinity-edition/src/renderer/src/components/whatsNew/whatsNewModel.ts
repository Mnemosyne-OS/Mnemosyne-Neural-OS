// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * whatsNewModel.ts — the pure half of the "what's new" surface.
 *
 * Kept apart from the components so a module exports EITHER components OR
 * values (React Fast Refresh refuses the mix and reloads the whole tree above
 * on every save — see the WeightSlider lesson in doc 59 §6.8).
 *
 * @module components/whatsNew/whatsNewModel
 */

/** The colour triplet each category wears — house tokens only, light AND dark. */
export interface CategoryTokens {
  bg: string;
  border: string;
  text: string;
}

const NEUTRAL: CategoryTokens = {
  bg: 'var(--bg-surface)',
  border: 'var(--border-subtle)',
  text: 'var(--text-secondary)',
};

/**
 * One look per category, and the same look everywhere the category shows
 * (chip, section header, count). New = success green, changed = info blue,
 * fixed = warning amber, removed and security = error red, notes = neutral.
 * The triplets `--accent-<tone>-bg/-border/-text` exist in both themes.
 */
export function categoryTokens(category: WhatsNewCategory): CategoryTokens {
  const tone =
    category === 'added' ? 'success'
      : category === 'changed' ? 'info'
        : category === 'fixed' ? 'warning'
          : category === 'removed' || category === 'security' ? 'error'
            : null;
  if (!tone) return NEUTRAL;
  return {
    bg: `var(--accent-${tone}-bg)`,
    border: `var(--accent-${tone}-border)`,
    text: `var(--accent-${tone}-text)`,
  };
}

/**
 * Fired on `window` when the modal is closed (forced or not). The early-tester
 * licence offer waits for it, so the two never stack on screen.
 */
export const WHATS_NEW_CLOSED_EVENT = 'mnemo:whats-new-closed';

/** How the notes were closed: by the person, or by an `app:` link that opened another window. */
export type WhatsNewCloseVia = 'close' | 'action';

/** The detail of {@link WHATS_NEW_CLOSED_EVENT}. */
export interface WhatsNewClosedDetail { via: WhatsNewCloseVia }

/**
 * True when the notes closed to make room for a window the person asked for
 * (the notes' « Become a partner » opens Messages). A modal waiting for the
 * notes to leave keeps waiting then: it would land on top of that window.
 * It comes back at the next launch, when the notes are not shown.
 */
export function closedForAnotherWindow(e: Event): boolean {
  return (e as CustomEvent<WhatsNewClosedDetail | undefined>).detail?.via === 'action';
}

export interface WhatsNewDecisionInput {
  /** What main answered, or null while unanswered / after a failed call. */
  status: WhatsNewStatus | null;
  /** Dev mode AND the "show the what's new window" flag. */
  forced: boolean;
  /** Closed in THIS session (forced or not). */
  dismissedNow: boolean;
}

/**
 * Whether the modal is on screen.
 *
 * The forced preview ignores what the disk REMEMBERS (seen, opted out) but
 * never what the human just did: a preview that cannot be closed is the trap
 * the beta quest HUD paid for. A version with no page never shows, forced or
 * not — there is nothing to force.
 */
export function decideWhatsNew({ status, forced, dismissedNow }: WhatsNewDecisionInput): boolean {
  if (dismissedNow) return false;
  if (!status || !status.page) return false;
  return forced || status.show;
}

/** A human date for the notes' ISO date, in the UI language; the raw string when unparseable. */
export function formatNotesDate(iso: string, lang: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleDateString(lang, { year: 'numeric', month: 'long', day: 'numeric' });
  } catch (err) {
    console.error('[whatsNew] date formatting failed:', err);
    return iso;
  }
}

/** Total bullets across sections — what the header count says. */
export function itemTotal(page: WhatsNewPage): number {
  return page.sections.reduce((n, s) => n + s.items.length, 0);
}

/** Consecutive bullets of one zone, drawn as one block; `group` null = bullets outside any zone. */
export interface WhatsNewRun {
  group: WhatsNewItem['group'] | null;
  items: WhatsNewItem[];
}

/**
 * A section's bullets cut into runs: a new run starts when the zone changes. A
 * zone is matched by its title AND icon, so two zones that share a title stay apart.
 */
export function groupRuns(items: WhatsNewItem[]): WhatsNewRun[] {
  const runs: WhatsNewRun[] = [];
  const keyOf = (g: WhatsNewItem['group'] | null | undefined) => (g ? `${g.icon}|${g.title}` : '');
  for (const item of items) {
    const last = runs[runs.length - 1];
    if (last && keyOf(last.group) === keyOf(item.group)) last.items.push(item);
    else runs.push({ group: item.group ?? null, items: [item] });
  }
  return runs;
}

/** The third-party sites whose mark the modal draws before a link to them. */
export type LinkBrand = 'youtube' | 'github';

/**
 * The brand a link goes to, read from its host and nothing else: a label that
 * says "YouTube" over another address gets no mark.
 */
export function linkBrand(href: string): LinkBrand | null {
  let host: string;
  try {
    host = new URL(href).hostname.toLowerCase();
  } catch (err) {
    // The link segment only ever carries https, so this is a malformed address. No mark, and it is said.
    console.warn('[whats-new] link address could not be read:', href, err);
    return null;
  }
  if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') return 'youtube';
  if (host === 'github.com' || host.endsWith('.github.com')) return 'github';
  return null;
}

/** The brand of the first link of a line, for the picture that leads a banner. */
export function firstLinkBrand(text: string): LinkBrand | null {
  for (const seg of inlineSegments(text)) {
    if (seg.kind === 'link' && seg.href) return linkBrand(seg.href);
  }
  return null;
}

/**
 * What a note may ask the app itself to do, written `[label](app:<id>)`.
 * A closed list: an id outside it stays literal text, so a typo in a note
 * shows on screen instead of becoming a link that does nothing.
 */
export const APP_ACTIONS = ['partner-contact'] as const;
export type AppAction = typeof APP_ACTIONS[number];

function isAppAction(id: string): id is AppAction {
  return (APP_ACTIONS as readonly string[]).includes(id);
}

/** A run of bullet text, as the modal draws it. */
export interface InlineSegment {
  kind: 'text' | 'code' | 'strong' | 'link' | 'action';
  value: string;
  /** For a `link`: the address, https only. */
  href?: string;
  /** For an `action`: what the app opens, one of APP_ACTIONS. */
  action?: AppAction;
}

/**
 * Splits bullet text on the two inline marks the notes actually use: `code`
 * and **bold**. Anything else, and a mark left unclosed, stays literal text:
 * the reader sees exactly what was written rather than a guess at it.
 *
 * Measured on the shipped corpus (verifier pass, 2026-09-25): 21 bullets carry
 * `docs/`, `javascript:` or **Settings › Gestures** mid-sentence, and the modal
 * printed the backticks and asterisks as they are.
 */
export function inlineSegments(text: string): InlineSegment[] {
  const out: InlineSegment[] = [];
  // [label](https://…) is the third mark (2.0.0: the Qwen3-TTS repository). Only
  // https: anything else stays literal text, never a link.
  // [label](app:<id>) is the fourth (2.4.5: write to us as a partner), for an id
  // of APP_ACTIONS only.
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\((https:\/\/[^)\s]+)\)|\[([^\]]+)\]\(app:([a-z-]+)\)/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[5] !== undefined && m[6] !== undefined && !isAppAction(m[6])) continue;
    if (m.index > last) out.push({ kind: 'text', value: text.slice(last, m.index) });
    if (m[3] !== undefined && m[4] !== undefined) out.push({ kind: 'link', value: m[3], href: m[4] });
    else if (m[5] !== undefined && m[6] !== undefined) out.push({ kind: 'action', value: m[5], action: m[6] as AppAction });
    else out.push(m[1] !== undefined ? { kind: 'code', value: m[1] } : { kind: 'strong', value: m[2] ?? '' });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: 'text', value: text.slice(last) });
  return out;
}

/**
 * What goes between the bold lead and the rest: a space, or nothing when the
 * rest opens on punctuation. `**Lead**: text` parses as lead `Lead`, text
 * `: text`, and a blind space gave « Lead : text » — right in French, wrong in
 * the six other languages, on 174 of 770 shipped bullets (verifier pass,
 * 2026-09-25).
 */
export function leadJoiner(text: string): string {
  return /^[:;,.!?)\]]/.test(text) ? '' : ' ';
}
