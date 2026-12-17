// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MemoryDeckStart — the « My memory as slides » line of the Création screen
 * (doc 280 §17, doc 270 §13.7).
 *
 * One period to choose (the last 12 months, this year, last year), the vaults
 * to read, and one button. Main counts the person's vaults over the period, writes the deck by
 * code and builds it as any creation, with no model: the screen then follows
 * that build like any other, and opens the deck on the board when it is green.
 * The person's name comes from the profile; no name, no name on the slides.
 *
 * The vaults, made to hold 200: filed in groups by the kind main read in their
 * manifest (`deckVaultKind`), each group folding and ticking all or none of what
 * it shows; sorted by name inside a group (no count is read for the list); a
 * search by name that hides, never unticks; vaults that hold pictures marked (a
 * gallery can be made of them). Nothing starts ticked (Tony: « impossible de
 * select juste un sans clic sur tout les vault un a un »): All / None for what
 * is shown, and « only this one » on each vault (its hover button, or Alt+click).
 * Those that never enter sit in ONE folded line with their reason, never tickable.
 *
 * The dashboard (MemoryDeckDashboard, doc 270 §13.9) sits under the vaults:
 * the level, the look, the motion, the extras of installed cartridges. Its
 * level « Passages » (the default, Tony 02/12: the counts alone bored him)
 * puts real passages of the ticked vaults into the deck, the heart of each
 * vault, documents to read again, passages drawn at random (doc 280 §17.13).
 * « Numbers » holds counts and topics only; « Written summary » a summary per
 * vault and per period by a local model, without the passage slides.
 *
 * Folded to one button until clicked (the screen's home stays short); the
 * vaults are read when it unfolds, not before.
 *
 * Three states besides the idle line: reading (the button waits), a message
 * (nothing added in the period, or the vaults left out), an error. The message
 * goes to the screen (`onNote`), even once this line is gone: the screen leaves
 * its home for the build, and the vaults left out must still be read then.
 *
 * @module components/creation/MemoryDeckStart
 */
import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { deckPeriodDays, type DeckSettings } from '../../../../shared/creation/creationDeckSettings';
import MemoryDeckDashboard from './MemoryDeckDashboard';
import { dashboardBlocks, readSavedSettings, saveSettings } from './memoryDeckDashboardModel';

type T = ReturnType<typeof useI18n>['t'];
type LeftOut = Partial<Record<'inactive' | 'unreadable' | 'protected' | 'hidden' | 'provisional', number>>;

/** The period values of the choice: `last12`, or a calendar year. */
type PeriodValue = 'last12' | `year:${number}`;

type Reason = 'inactive' | 'unreadable' | 'protected' | 'hidden' | 'provisional';
type Kind = 'images' | 'notes' | 'code' | 'conversations' | 'social' | 'apps' | 'other';
interface VaultLine { id: string; name: string; leftOut: Reason | null; kind: Kind; hasImages: boolean }

/** The order of the groups on screen (main's DECK_VAULT_KINDS). */
const KINDS: readonly Kind[] = ['images', 'notes', 'code', 'conversations', 'social', 'apps', 'other'];

/** A folding chevron, pointing down when open. */
function Chevron({ open }: { open: boolean }) {
  return (
    <svg className={`cs-chevron${open ? ' is-open' : ''}`} width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M4 2.5 7.5 6 4 9.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The « only this one » mark: one dot in a ring. */
function OnlyMark() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <circle cx="6" cy="6" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="6" cy="6" r="1.8" fill="currentColor" />
    </svg>
  );
}

/** The picture mark of a vault that holds images. */
function PictureMark() {
  return (
    <svg className="cs-vault-img" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="5.5" cy="6" r="1.3" fill="currentColor" />
      <path d="M2 12l4-4 3 3 2-2 3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}
type VaultsState = { kind: 'loading' } | { kind: 'error'; error: string } | { kind: 'data'; vaults: VaultLine[] };

/** One line for the vaults kept out: protected ones named apart, the others together. Empty when none. */
function leftOutLine(t: T, leftOut: LeftOut): string {
  const parts: string[] = [];
  const kept = leftOut.protected ?? 0;
  const other = (leftOut.hidden ?? 0) + (leftOut.provisional ?? 0) + (leftOut.inactive ?? 0) + (leftOut.unreadable ?? 0);
  if (kept > 0) parts.push(t('creation.deck.leftProtected', { n: kept }));
  if (other > 0) parts.push(t('creation.deck.leftOther', { n: other }));
  return parts.join(' · ');
}

interface MemoryDeckStartProps {
  /** True while a creation runs or starts: one job at a time. */
  disabled: boolean;
  /** The line the screen keeps under the composer: nothing added, or the vaults left out; null clears it. */
  onNote(text: string | null): void;
  /** A deck was started: the screen follows its build. */
  onStarted(): void;
}

export default function MemoryDeckStart({ disabled, onNote, onStarted }: MemoryDeckStartProps) {
  const { t, lang } = useI18n();
  const year = new Date().getFullYear();
  const [period, setPeriod] = useState<PeriodValue>('last12');
  /** The dashboard's settings, kept from the last deck. */
  const [settings, setSettings] = useState<DeckSettings>(readSavedSettings);
  const days = deckPeriodDays(period, new Date());
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [vaults, setVaults] = useState<VaultsState>({ kind: 'loading' });
  /** The vaults the person ticked: none at the start. */
  const [on, setOn] = useState<ReadonlySet<string>>(() => new Set());
  /** The groups the person folded. */
  const [folded, setFolded] = useState<ReadonlySet<Kind>>(() => new Set());
  const [query, setQuery] = useState('');
  const [outOpen, setOutOpen] = useState(false);
  /** Folded to its one button until the person clicks it. */
  const [unfolded, setUnfolded] = useState(false);
  const alive = useRef(true);
  // Re-armed on every mount: StrictMode unmounts and mounts again in dev.
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // The vaults, read once when the line unfolds: names, kinds and reasons, no chronicle.
  useEffect(() => {
    if (!unfolded) return;
    return readDeckVaults(setVaults);
  }, [unfolded]);

  const { open, ticked, out, needle, shown, groups } = pickView(vaults, on, query);
  const toggle = (id: string) => setOn((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  /** Ticks (`tick`) or unticks every vault given: the toggles act on what they show. */
  const setAll = (ids: readonly string[], tick: boolean) => setOn((prev) => {
    const next = new Set(prev);
    for (const id of ids) { if (tick) next.add(id); else next.delete(id); }
    return next;
  });
  /** This vault alone, the others unticked, in one gesture. */
  const only = (id: string) => setOn(new Set([id]));
  const fold = (kind: Kind) => setFolded((prev) => {
    const next = new Set(prev);
    if (next.has(kind)) next.delete(kind); else next.add(kind);
    return next;
  });
  const busy = disabled || reading;

  const make = useCallback(
    () => askDeck({ period, settings, lang, t, onNote, onStarted, ticked, openCount: open.length, alive, setReading, setError }),
    [period, settings, lang, t, onNote, onStarted, ticked, open.length],
  );
  const blocked = dashboardBlocks(settings, ticked.length, days, lang);

  return (
    <div className="cs-deck">
      {deckRow({ t, unfolded, setUnfolded, period, setPeriod, disabled, reading, year, vaults, ticked, blocked, make })}
      {unfolded && <>
      {vaults.kind === 'loading' && <p className="cs-muted" role="status">{t('creation.deck.vaultsLoading')}</p>}
      {vaults.kind === 'error' && <p className="cs-error" role="alert">{t('creation.deck.vaultsError', { error: vaults.error })}</p>}
      {vaults.kind === 'data' && vaults.vaults.length === 0 && <p className="cs-muted">{t('creation.deck.noVaults')}</p>}
      {vaults.kind === 'data' && open.length > 0 && vaultPicker({ t, query, setQuery, ticked, busy, shown, setAll, groups, needle, folded, on, fold, only, toggle })}
      {vaults.kind === 'data' && open.length > 0 && (
        <MemoryDeckDashboard value={settings} onChange={setSettings} disabled={busy} vaults={ticked.length} period={days} />
      )}
      {out.length > 0 && outSection({ t, outOpen, setOutOpen, out })}
      </>}
      {error && <p className="cs-error" role="alert">{error}</p>}
    </div>
  );
}


/** What the line's row reads. */
interface RowCtx {
  t: T;
  unfolded: boolean;
  setUnfolded: Dispatch<SetStateAction<boolean>>;
  period: PeriodValue;
  setPeriod: (v: PeriodValue) => void;
  disabled: boolean;
  reading: boolean;
  year: number;
  vaults: VaultsState;
  ticked: string[];
  blocked: boolean;
  make: () => Promise<void>;
}

/** What the vault picker reads. */
interface PickCtx {
  t: T;
  query: string;
  setQuery: (v: string) => void;
  ticked: string[];
  busy: boolean;
  shown: VaultLine[];
  setAll: (ids: readonly string[], tick: boolean) => void;
  groups: Array<{ kind: Kind; vaults: VaultLine[] }>;
  needle: string;
  folded: ReadonlySet<Kind>;
  on: ReadonlySet<string>;
  fold: (kind: Kind) => void;
  only: (id: string) => void;
  toggle: (id: string) => void;
}

/** Reads the vaults once: names, kinds and reasons, no chronicle. Returns the cleanup that drops a late answer. */
function readDeckVaults(setVaults: (v: VaultsState) => void): () => void {
  let live = true;
  withIpcTimeout(window.mnemo.creation.memoryDeckVaults(), 'creation.memoryDeckVaults')
    .then((res) => {
      if (!live) return;
      if (!res.success || !res.data) setVaults({ kind: 'error', error: res.error ?? 'unknown' });
      else setVaults({ kind: 'data', vaults: res.data.vaults });
    })
    .catch((err: unknown) => {
      console.warn('[CREATION] deck vaults unreadable:', err);
      if (live) setVaults({ kind: 'error', error: err instanceof Error ? err.message : String(err) });
    });
  return () => { live = false; };
}

/** The vaults that may enter, those ticked, those kept out, and what the search shows, by group. */
function pickView(vaults: VaultsState, on: ReadonlySet<string>, query: string) {
  const open = vaults.kind === 'data' ? vaults.vaults.filter((v) => v.leftOut === null) : [];
  const ticked = open.filter((v) => on.has(v.id)).map((v) => v.id);
  const out = vaults.kind === 'data' ? vaults.vaults.filter((v) => v.leftOut !== null) : [];
  const needle = query.trim().toLocaleLowerCase();
  const shown = needle ? open.filter((v) => v.name.toLocaleLowerCase().includes(needle)) : open;
  const groups = KINDS
    // A kind this screen does not know files under « other »: a ticked vault never goes unseen.
    .map((kind) => ({ kind, vaults: shown.filter((v) => (KINDS.includes(v.kind) ? v.kind : 'other') === kind) }))
    .filter((g) => g.vaults.length > 0);
  return { open, ticked, out, needle, shown, groups };
}

/** What asking for the deck reads and sets. */
interface AskDeps {
  period: PeriodValue;
  settings: DeckSettings;
  lang: string;
  t: T;
  onNote: (text: string | null) => void;
  onStarted: () => void;
  ticked: string[];
  openCount: number;
  alive: MutableRefObject<boolean>;
  setReading: (v: boolean) => void;
  setError: (v: string | null) => void;
}

/** Asks main for the deck over the period and the vaults ticked; the note goes to the screen. */
async function askDeck(d: AskDeps): Promise<void> {
  const { period, settings, lang, t, onNote, onStarted, ticked, openCount, alive, setReading, setError } = d;
  setReading(true);
  onNote(null);
  setError(null);
  try {
    // The name as the person set it in their profile; none is accepted.
    let name: string | null = null;
    try {
      const profile = (await withIpcTimeout(window.mnemo.profile.get(), 'profile.get')) as { userName?: unknown } | null;
      name = typeof profile?.userName === 'string' && profile.userName.trim() ? profile.userName.trim() : null;
    } catch (err) {
      console.warn('[CREATION] profile unreadable, the deck goes without a name:', err);
    }
    // Every vault ticked: no list sent, so a vault mounted since the list was read enters too.
    const chosen = { ...(ticked.length < openCount ? { vaults: ticked } : {}), passages: settings.level === 'passages', settings };
    saveSettings(settings);
    const ask = period === 'last12'
      ? { period: 'last12' as const, language: lang, name, ...chosen }
      : { period: 'year' as const, year: Number(period.slice(5)), language: lang, name, ...chosen };
    const res = await withIpcTimeout(window.mnemo.creation.memoryDeck(ask), 'creation.memoryDeck', 30_000);
    if (!res.success || !res.data) {
      const why = res.error ?? 'unknown';
      if (alive.current) setError(why.startsWith('CREATION_BUSY') ? t('creation.error.busy') : t('creation.deck.failed', { error: why }));
      return;
    }
    // To the screen even if this line is gone: the build may already have taken the view.
    const left = leftOutLine(t, res.data.leftOut);
    onNote([res.data.empty ? t('creation.deck.empty') : '', left].filter(Boolean).join(' · ') || null);
    if (res.data.id) onStarted();
  } catch (err) {
    console.error('[CREATION] memory deck failed:', err);
    if (alive.current) setError(t('creation.deck.failed', { error: err instanceof Error ? err.message : String(err) }));
  } finally {
    if (alive.current) setReading(false);
  }
}

/** The line itself: the fold button, the period, and the make button. */
function deckRow(c: RowCtx): JSX.Element {
  const { t, unfolded, setUnfolded, period, setPeriod, disabled, reading, year, vaults, ticked, blocked, make } = c;
  return (
    <div className="cs-composer-row">
      <button type="button" className="cs-btn" aria-expanded={unfolded} onClick={() => setUnfolded((u) => !u)}>
        <Chevron open={unfolded} />
        <span>{t('creation.deck.button')}</span>
      </button>
      {unfolded && <select
        className="cs-select"
        value={period}
        onChange={(e) => setPeriod(e.target.value as PeriodValue)}
        disabled={disabled || reading}
        aria-label={t('creation.deck.period')}
      >
        <option value="last12">{t('creation.deck.last12')}</option>
        <option value={`year:${year}`}>{t('creation.deck.year', { year })}</option>
        <option value={`year:${year - 1}`}>{t('creation.deck.year', { year: year - 1 })}</option>
      </select>}
      {unfolded && (
        <button type="button" className="cs-btn is-primary" disabled={disabled || reading || vaults.kind !== 'data' || ticked.length === 0 || blocked} onClick={() => { void make(); }}>
          <span>{reading ? t('creation.deck.reading') : t('creation.deck.make')}</span>
        </button>
      )}
    </div>
  );
}

/** The search, the count, All / None, and the groups. */
function vaultPicker(c: PickCtx): JSX.Element {
  const { t, query, setQuery, ticked, busy, shown, setAll, groups } = c;
  return (
    <div className="cs-pick">
      <div className="cs-pick-bar">
        <input
          type="search"
          className="cs-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('creation.deck.search')}
          aria-label={t('creation.deck.search')}
        />
        <span className="cs-muted" role="status">{t('creation.deck.chosen', { n: ticked.length })}</span>
        <button type="button" className="cs-group-all" disabled={busy || shown.length === 0} aria-label={t('creation.deck.allShown')} onClick={() => setAll(shown.map((v) => v.id), true)}>
          {t('creation.deck.all')}
        </button>
        <button type="button" className="cs-group-all" disabled={busy || ticked.length === 0} aria-label={t('creation.deck.noneShown')} onClick={() => setAll(shown.map((v) => v.id), false)}>
          {t('creation.deck.none')}
        </button>
      </div>
      {groups.length === 0 && <p className="cs-muted">{t('creation.deck.noMatch')}</p>}
      {groups.map((grp) => vaultGroup(c, grp))}
    </div>
  );
}

/** One group: its name folding it, all or none of it, and its vaults. */
function vaultGroup(c: PickCtx, { kind, vaults: list }: { kind: Kind; vaults: VaultLine[] }): JSX.Element {
  const { t, needle, folded, on, busy, fold, setAll, only, toggle } = c;
  const label = t(`creation.deck.kind.${kind}`);
  const isOpen = needle !== '' || !folded.has(kind);
  const chosen = list.filter((v) => on.has(v.id)).length;
  const all = chosen === list.length;
  return (
    <section key={kind} className="cs-group" data-kind={kind}>
      <div className="cs-group-head">
        <button type="button" className="cs-group-name" aria-expanded={isOpen} disabled={needle !== ''} onClick={() => fold(kind)}>
          <Chevron open={isOpen} />
          <span>{label}</span>
          <span className="cs-muted">{chosen}/{list.length}</span>
        </button>
        <button
          type="button"
          className="cs-group-all"
          disabled={busy}
          aria-label={t(all ? 'creation.deck.noneOf' : 'creation.deck.allOf', { group: label })}
          onClick={() => setAll(list.map((v) => v.id), !all)}
        >
          {t(all ? 'creation.deck.none' : 'creation.deck.all')}
        </button>
      </div>
      {isOpen && (
        <div className="cs-vaults" role="group" aria-label={label}>
          {list.map((v) => (
            <span key={v.id} className="cs-vault-wrap">
              <button
                type="button"
                className={`cs-vault${on.has(v.id) ? ' is-chosen' : ''}${v.hasImages ? ' has-images' : ''}`}
                aria-pressed={on.has(v.id)}
                title={v.hasImages ? t('creation.deck.hasImages') : undefined}
                disabled={busy}
                onClick={(e) => { if (e.altKey) only(v.id); else toggle(v.id); }}
              >
                {v.hasImages && <PictureMark />}
                {v.name}
              </button>
              <button
                type="button"
                className="cs-vault-only"
                disabled={busy}
                aria-label={t('creation.deck.onlyThis', { name: v.name })}
                title={t('creation.deck.onlyThis', { name: v.name })}
                onClick={() => only(v.id)}
              >
                <OnlyMark />
              </button>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

/** The vaults that never enter, in one folded line with their reason. */
function outSection(c: { t: T; outOpen: boolean; setOutOpen: Dispatch<SetStateAction<boolean>>; out: VaultLine[] }): JSX.Element {
  const { t, outOpen, setOutOpen, out } = c;
  return (
    <section className="cs-group cs-out">
      <div className="cs-group-head">
        <button type="button" className="cs-group-name" aria-expanded={outOpen} onClick={() => setOutOpen((o) => !o)}>
          <Chevron open={outOpen} />
          <span>{t('creation.deck.unavailable', { n: out.length })}</span>
        </button>
      </div>
      {outOpen && (
        <div className="cs-vaults">
          {out.map((v) => (
            <span key={v.id} className="cs-vault is-out">
              {v.name}<span className="cs-vault-why">{t(`creation.deck.why.${v.leftOut}`)}</span>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
