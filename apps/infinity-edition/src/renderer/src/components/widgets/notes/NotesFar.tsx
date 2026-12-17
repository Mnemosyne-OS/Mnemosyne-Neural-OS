// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NotesFar — the Notes window as read, and USED, from across the board.
 *
 * Up close it is a file tree, a tab strip, an editor and an inspector. At 40%
 * every one of those is a few pixels tall. From out there the window answers
 * three questions and offers one act:
 *
 *   1. **which note is open** — the bar across the top, wearing its spine
 *      colour, with a menu of the other open tabs when there are any;
 *   2. **what was written last** — the hero: one big number, its unit, and the
 *      note's name. It is also the target: one press opens it;
 *   3. **whether this vault is being written in at all** — the pulse: one bar
 *      per day, plus how many notes exist. A shape survives distance; a list
 *      of titles does not;
 *
 *   and every press on a note **hands it to the owner**, which decides where
 *   the camera goes (`onOpen`), because a note detached onto the board lives in
 *   another window and flying back here would leave it off screen.
 *
 * ## Why a hierarchy and not five equal boxes (refonte 2026-09-13)
 *
 * The first cut drew five identical cards in a grid. Field verdict: the note
 * written nine hours ago and the one written two weeks ago had exactly the same
 * visual weight, the whole view was grey (the accent only ever arrived from the
 * open note's spine, and the default note template declares none), the age was
 * three screen pixels at 40%, and the window stated no number at all while
 * every other far view on the board states one. So: one target at hero scale,
 * the rest as thin rows, and a measured shape between them.
 *
 * ## What the bands give up as the box shrinks
 *
 * The bar and the hero are the reason this view exists and always draw. The
 * pulse and the rows are dropped, in that order, when the arithmetic says they
 * would not get their own height. That arithmetic is `farBands`, in the model,
 * because jsdom gives every box a height of zero and a rule living in the
 * component is a rule no test can reach. An unmeasured box draws everything and
 * lets the first measurement trim it: overflow is clipped, and this view never
 * SHOWS a count of what it left out, so there is nothing here to fabricate.
 *
 * ## The rules it follows (VaultFar / WalletFar, which this is modelled on)
 *
 * - **The frame moves inward** (`bareFarView`), each control carries its own
 *   surface; **8pt grid**; **tokens only**, never a hex — except the spine
 *   colour, which is data; never `opacity` on text.
 * - An unknown renders `—` or nothing, never a zero. A tree that has not
 *   listed yet says so instead of showing an empty rail, which would read as
 *   "you have no notes", and carries no pulse at all: a histogram of zeros over
 *   a tree nobody has walked is the most confident lie this file could tell.
 * - A truncated census SAYS it is truncated, and says it **on the hero** —
 *   "the last thing you wrote" is a claim about the whole tree, and it is the
 *   one band that never disappears.
 *
 * @module widgets/notes/NotesFar
 */
import { memo, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { getSpineColor } from './NotesAppUtils';
import { farBands, heroAge, noteAge, type RecentNote, type WorkspaceLabel, type WritingPulse } from './notesFarModel';

export interface NotesFarProps {
  /** What the workspace is showing — a note, a special view, or nothing. */
  label: WorkspaceLabel;
  /** Every open note tab, for the bar's menu. */
  openTabs: Array<{ id: string; title: string; spine: string }>;
  /** The most recently written notes, newest first. The first is the hero. */
  recent: RecentNote[];
  /** True while the tree is still listing: say nothing about how many exist. */
  loading: boolean;
  /**
   * The deep crawl hit its budget, so the ranking AND the count were computed
   * over an INCOMPLETE census. Rendering them anyway is right — they are real
   * notes, really counted — but claiming they are all of them would not be.
   */
  truncated: boolean;
  /**
   * How much was written per day, and how many notes exist.
   *
   * 🎭 Null means NOT MEASURED — the tree has not been walked yet. It is not
   * "a vault with nothing in it": the strip and the count render nothing at
   * all rather than a row of zeros, which would read as a measurement.
   */
  pulse: WritingPulse | null;
  /**
   * Open this note — and bring the camera to WHEREVER it lands.
   *
   * The trip is the caller's to make, not this view's: a note that has been
   * detached onto the board lives in a different window, and flying back to
   * this one would leave the note the human just pressed off screen. Only the
   * owner knows where it went.
   */
  onOpen: (path: string) => void;
  /** Make this already-open tab the active one. */
  onActivate: (tabId: string) => void;
  /**
   * Bring the camera to THIS window — for the presses that act on it: the
   * bar, and picking one of its own open tabs. Without a trip, a press that
   * changes something only legible up close reads as a dead button.
   */
  onComeCloser: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** Menu width in SCREEN px — it is portalled out of the plane, so this is real. */
const MENU_W = 280;
const MENU_MAX_H = 360;
const SCREEN_MARGIN = 12;

/** Below this width a fortnight of bars is a fortnight of hairlines: draw a week. */
const NARROW_W = 260;
const NARROW_SPAN = 7;

function NotesFar({
  label, openTabs, recent, loading, truncated, pulse, onOpen, onActivate, onComeCloser, t,
}: NotesFarProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const badgeRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [menuAt, setMenuAt] = useState<{ left: number; top: number } | null>(null);
  /*
   * Read once per render rather than ticked: these ages are minutes and hours,
   * and a window that re-renders every second to move a "3 min" to "4 min" is
   * a cost the board pays on every open widget. It refreshes whenever anything
   * else does — a save, a tab change, the camera moving.
   */
  const now = Date.now();

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  /*
   * One unit drives the type, taken from whichever dimension runs out first —
   * the same rule the vault and the wallet use, so two windows side by side at
   * the same distance read at the same scale.
   */
  const unit = Math.max(20, Math.min(64, Math.min(box.h * 0.15, box.w * 0.16) || 42));
  const pad = unit >= 38 ? 12 : 8;
  const gap = Math.round(pad * 0.75);

  const placeMenu = useCallback(() => {
    const el = badgeRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const maxH = Math.min(MENU_MAX_H, window.innerHeight - SCREEN_MARGIN * 2);
    const below = r.bottom + 6;
    const top = below + maxH > window.innerHeight ? Math.max(SCREEN_MARGIN, r.top - maxH - 6) : below;
    const left = Math.max(SCREEN_MARGIN, Math.min(r.left, window.innerWidth - MENU_W - SCREEN_MARGIN));
    setMenuAt({ left, top });
  }, []);

  const closeMenu = useCallback(() => setMenuAt(null), []);
  useDismissOnOutside(!!menuAt, closeMenu, [menuRef, badgeRef]);

  useEffect(() => {
    if (!menuAt) return;
    // The board can move under an open menu (a camera trip, a wheel): keep it
    // glued to the control rather than leaving it floating where it opened.
    window.addEventListener('resize', placeMenu);
    window.addEventListener('scroll', placeMenu, true);
    return () => {
      window.removeEventListener('resize', placeMenu);
      window.removeEventListener('scroll', placeMenu, true);
    };
  }, [menuAt, placeMenu]);

  const barLabelSize = Math.max(9, Math.round(unit * 0.17));
  const barNameSize = Math.max(11, Math.round(unit * 0.28));
  const heroLabelSize = Math.max(9, Math.round(unit * 0.18));
  const heroNumSize = Math.max(26, Math.round(unit * 1.0));
  const heroUnitSize = Math.max(12, Math.round(unit * 0.34));
  const heroTitleSize = Math.max(13, Math.round(unit * 0.42));
  const rowFont = Math.max(11, Math.round(unit * 0.26));
  const ageFont = Math.max(10, Math.round(unit * 0.21));

  // A note wears its spine colour; a special view has no spine, and dressing it
  // in one would have the bar claim something the workspace is not showing.
  const accent = label.kind === 'note' && label.spine ? getSpineColor(label.spine) : null;
  const hasMenu = openTabs.length > 1;

  const badgeText = label.kind === 'note'
    ? label.title
    : label.kind === 'view'
      ? label.title
      : t('notes.far.nothingOpen');

  // What the box can afford. The arithmetic lives in the model — jsdom has no
  // layout, so anything decided here would be decided where no test can reach.
  const { showPulse, rowCount, pulseH } = farBands(box.h, unit, pad, !!pulse);

  const hero = recent[0] ?? null;
  const rows = recent.slice(1, 1 + rowCount);

  return (
    <div ref={rootRef} style={{ ...rootStyle, gap, padding: pad }} data-testid="notes-far">
      {/* ── Which note is open ─────────────────────────────────────────────
          One line, not a panel: naming the open note costs a line, and the
          third of the window the old badge took is where the hero lives now.
          The name keeps its spine wash — from across the board the colour
          arrives before the reading does, and it is the same one the tab strip
          and the tree row wear, so it identifies the same thing in all three. */}
      <button
        ref={badgeRef}
        type="button"
        data-testid="notes-far-open"
        aria-haspopup={hasMenu ? 'listbox' : undefined}
        aria-expanded={hasMenu ? (menuAt ? 'true' : 'false') : undefined}
        title={label.kind === 'none' ? t('notes.far.nothingOpen') : badgeText}
        onClick={() => {
          if (hasMenu) {
            if (menuAt) closeMenu(); else placeMenu();
            return;
          }
          // One tab (or none): there is no list to choose from, so the press
          // means "take me there".
          onComeCloser();
        }}
        style={{
          ...controlStyle,
          flex: '0 0 auto',
          flexDirection: 'row', alignItems: 'center',
          gap: Math.round(pad * 0.6),
          padding: `${Math.round(pad * 0.45)}px ${Math.round(pad * 0.8)}px`,
          cursor: 'pointer',
          overflow: 'hidden',
        }}
      >
        <span style={{ ...labelStyle, fontSize: barLabelSize, flex: '0 0 auto' }}>
          {label.kind === 'view' ? t('notes.far.viewOpen') : t('notes.far.noteOpen')}
        </span>

        <span
          data-testid="notes-far-open-name"
          style={{
            flex: '1 1 auto', minWidth: 0,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            textAlign: 'left',
            padding: `${Math.round(unit * 0.06)}px ${Math.round(unit * 0.2)}px`,
            borderRadius: 999,
            background: accent ? withAlpha(accent, 0.16) : 'transparent',
            boxShadow: accent ? `inset 0 0 0 1px ${withAlpha(accent, 0.5)}` : 'none',
            color: accent ? accent : 'var(--text-secondary)',
            fontSize: barNameSize, fontWeight: 700, lineHeight: 1.2,
            letterSpacing: '-0.01em',
          }}
        >
          {badgeText}
        </span>

        {/* How many notes are open, when it is more than the one being named —
            otherwise the bar would read as "one note open" while four sit
            behind it. */}
        {hasMenu && (
          <span style={{
            flex: '0 0 auto',
            fontFamily: 'var(--font-mono, ui-monospace, monospace)',
            fontVariantNumeric: 'tabular-nums',
            fontSize: ageFont, fontWeight: 600,
            color: 'var(--text-muted)',
          }}>
            {t('notes.far.openCount', { n: openTabs.length })}
          </span>
        )}
        {hasMenu && (
          <span aria-hidden="true" style={{
            flex: '0 0 auto',
            fontSize: Math.max(10, Math.round(unit * 0.24)), lineHeight: 1,
            color: 'var(--text-muted)',
          }}>▾</span>
        )}
      </button>

      {/* ── What was written last ─────────────────────────────────────────── */}
      {loading && <Notice text={t('notes.far.listing')} fontSize={rowFont} />}
      {!loading && !hero && <Notice text={t('notes.far.noNotes')} fontSize={rowFont} />}

      {!loading && hero && (
        <HeroNote
          note={hero}
          age={heroAge(hero.mtime, now)}
          truncated={truncated}
          onClick={() => onOpen(hero.path)}
          labelSize={heroLabelSize}
          numSize={heroNumSize}
          unitSize={heroUnitSize}
          titleSize={heroTitleSize}
          pad={pad}
          t={t}
        />
      )}

      {/* ── Is this vault being written in ────────────────────────────────── */}
      {!loading && hero && showPulse && pulse && (
        <Pulse
          pulse={pulse}
          narrow={box.w > 0 && box.w < NARROW_W}
          truncated={truncated}
          labelSize={heroLabelSize}
          numSize={Math.max(12, Math.round(unit * 0.3))}
          height={pulseH}
          t={t}
        />
      )}

      {/* ── The ones before it ────────────────────────────────────────────── */}
      {!loading && rows.length > 0 && (
        <div
          data-testid="notes-far-recent"
          style={{ flex: '0 0 auto', display: 'flex', flexDirection: 'column', gap: 4 }}
        >
          {rows.map(note => (
            <RecentRow
              key={note.path}
              note={note}
              age={noteAge(note.mtime, now)}
              onClick={() => onOpen(note.path)}
              fontSize={rowFont}
              ageFont={ageFont}
              pad={pad}
              t={t}
            />
          ))}
        </div>
      )}

      {/* ── The open tabs, at SCREEN size ─────────────────────────────────
          Portalled to the body on purpose: anything rendered inside the plane
          is painted at the board's zoom, and at 40% a menu row is three pixels
          tall. Out here it is the same menu you would get standing next to the
          window. */}
      {menuAt && createPortal(
        <div
          ref={menuRef}
          data-testid="notes-far-menu"
          role="listbox"
          style={{
            position: 'fixed', left: menuAt.left, top: menuAt.top,
            width: MENU_W, maxHeight: Math.min(MENU_MAX_H, window.innerHeight - SCREEN_MARGIN * 2),
            overflowY: 'auto', zIndex: 12000,
            display: 'flex', flexDirection: 'column', gap: 2,
            padding: 8, borderRadius: 10,
            background: 'var(--bg-panel)',
            border: '1px solid var(--border-subtle)',
            boxShadow: 'var(--shadow-widget)',
            fontFamily: 'var(--font-family)',
          }}
        >
          {openTabs.map(tab => (
            <MenuRow
              key={tab.id}
              tab={tab}
              here={label.kind === 'note' && label.path === tab.id}
              onPick={id => { closeMenu(); onActivate(id); onComeCloser(); }}
            />
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

/**
 * 🚨 Memoised, and every prop it takes must stay stable up in NotesAppContent
 * (`useMemo` for the lists and the pulse, `useCallback` for the acts). The
 * notes app re-renders on every keystroke of an open editor — without this, the
 * distance view repainted its bar, its hero, its strip and its menu on each
 * one, while being the layout of a window nobody is standing next to.
 */
export default memo(NotesFar);

/**
 * The last thing written, at hero scale. The number carries the reading from
 * across the board; the title is what you check once the number has told you
 * whether to bother.
 */
function HeroNote({
  note, age, truncated, onClick, labelSize, numSize, unitSize, titleSize, pad, t,
}: {
  note: RecentNote;
  age: ReturnType<typeof heroAge>;
  truncated: boolean;
  onClick: () => void;
  labelSize: number;
  numSize: number;
  unitSize: number;
  titleSize: number;
  pad: number;
  t: (key: string, params?: Record<string, string | number>) => string;
}): ReactNode {
  return (
    <button
      type="button"
      data-testid="notes-far-hero"
      data-note-open={note.open ? 'true' : 'false'}
      onClick={onClick}
      title={note.title}
      style={{
        ...controlStyle,
        flex: '1 1 auto',
        justifyContent: 'center',
        padding: `${Math.round(pad * 0.8)}px ${pad}px`,
        cursor: 'pointer',
        textAlign: 'left',
        // An open note is already in the window: the ring says so, so pressing
        // it reads as "go back to it" rather than "open it again".
        boxShadow: note.open
          ? 'inset 0 0 0 2px color-mix(in srgb, var(--accent-violet) 45%, transparent)'
          : 'inset 0 0 0 1px var(--border-subtle)',
        background: note.open
          ? 'color-mix(in srgb, var(--accent-violet) 12%, var(--bg-panel))'
          : 'var(--bg-panel)',
      }}
    >
      {/* The truncation rides HERE, on the band that never disappears: "the
          last thing you wrote" is a claim about the whole tree, and half a
          tree cannot support it in silence. */}
      <span style={{ ...labelStyle, fontSize: labelSize }}>
        {truncated ? t('notes.far.lastWrittenPartial') : t('notes.far.lastWritten')}
      </span>

      {/* No age rather than a made-up one: `heroAge` returns null when there is
          nothing to state, and the title then takes the whole band. */}
      {age?.kind === 'count' && (
        <span style={{ display: 'flex', alignItems: 'baseline', gap: Math.round(pad * 0.4) }}>
          <span style={{
            fontFamily: 'var(--font-mono, ui-monospace, monospace)',
            fontVariantNumeric: 'tabular-nums',
            fontSize: numSize, fontWeight: 700, lineHeight: 1,
            letterSpacing: '-0.02em',
            color: 'var(--text-primary)',
          }}>
            {age.n}
          </span>
          <span style={{ fontSize: unitSize, fontWeight: 600, color: 'var(--text-muted)' }}>
            {t(age.unitKey)}
          </span>
        </span>
      )}
      {age?.kind === 'phrase' && (
        <span style={{ fontSize: unitSize, fontWeight: 600, color: 'var(--text-secondary)' }}>
          {t(age.key)}
        </span>
      )}

      <span style={{
        width: '100%',
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        fontSize: titleSize, fontWeight: 600, lineHeight: 1.2,
        color: 'var(--text-primary)',
      }}>
        {note.title}
      </span>
    </button>
  );
}

/**
 * One bar per day, and how many notes exist.
 *
 * 🎭 A day with nothing written is a MEASURED zero and draws a floor tick: the
 * census was walked and that day held nothing. Drawing nothing would make it
 * indistinguishable from a day the window has no opinion about.
 *
 * 🚨 Neutral accent, never the open note's spine colour: this strip is about
 * the whole tree, and dressing it in the colour of one note would say it is
 * that note's history. Same reason the bar refuses to colour a special view.
 */
function Pulse({
  pulse, narrow, truncated, labelSize, numSize, height, t,
}: {
  pulse: WritingPulse;
  narrow: boolean;
  truncated: boolean;
  labelSize: number;
  numSize: number;
  height: number;
  t: (key: string, params?: Record<string, string | number>) => string;
}): ReactNode {
  // The strip renders the LAST n days of what was computed, and its own label
  // states n — so a narrow window says "7 days" rather than mislabelling seven
  // bars as a fortnight.
  const drawn = narrow ? Math.min(NARROW_SPAN, pulse.span) : pulse.span;
  const days = pulse.days.slice(pulse.days.length - drawn);
  const peak = days.reduce((m, n) => (n > m ? n : m), 0);

  return (
    <div
      data-testid="notes-far-pulse"
      style={{ flex: '0 0 auto', display: 'flex', flexDirection: 'column', gap: 3 }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height }}>
        {days.map((count, i) => (
          <span
            key={i}
            data-testid="notes-far-pulse-day"
            data-count={count}
            style={{
              flex: 1, minWidth: 0,
              borderRadius: 2,
              // A tick for a measured zero, a proportional bar otherwise, with
              // a floor so one note on a busy fortnight is still a mark.
              height: count > 0 ? `${Math.max(18, Math.round((count / (peak || 1)) * 100))}%` : 2,
              background: count > 0 ? 'var(--accent-violet)' : 'var(--border-subtle)',
            }}
          />
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ ...labelStyle, fontSize: labelSize }}>
          {t('notes.far.pulseSpan', { n: drawn })}
        </span>
        <span data-testid="notes-far-census" style={{
          fontFamily: 'var(--font-mono, ui-monospace, monospace)',
          fontVariantNumeric: 'tabular-nums',
          fontSize: numSize, fontWeight: 600,
          color: 'var(--text-muted)',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {/* Composed from three fragments rather than one interpolated string:
              a spelled-out "{{n}} notes" needs a plural, and this file ships in
              seven languages with no plural machinery. */}
          {truncated ? `${t('notes.far.censusAtLeast')} ` : ''}
          {pulse.total}
          {' '}
          {t(pulse.total === 1 ? 'notes.far.censusNote' : 'notes.far.censusNotes')}
        </span>
      </div>
    </div>
  );
}

/** One of the ones before the hero. A row, because it is not the headline. */
function RecentRow({
  note, age, onClick, fontSize, ageFont, pad, t,
}: {
  note: RecentNote;
  age: { key: string; n: number } | null;
  onClick: () => void;
  fontSize: number;
  ageFont: number;
  pad: number;
  t: (key: string, params?: Record<string, string | number>) => string;
}): ReactNode {
  return (
    <button
      type="button"
      data-testid="notes-far-recent-item"
      data-note-open={note.open ? 'true' : 'false'}
      onClick={onClick}
      title={note.title}
      style={{
        ...controlStyle,
        flexDirection: 'row', alignItems: 'center', gap: 8,
        padding: `${Math.round(pad * 0.4)}px ${Math.round(pad * 0.8)}px`,
        cursor: 'pointer',
        boxShadow: note.open
          ? 'inset 0 0 0 2px color-mix(in srgb, var(--accent-violet) 45%, transparent)'
          : 'inset 0 0 0 1px var(--border-subtle)',
        background: note.open
          ? 'color-mix(in srgb, var(--accent-violet) 12%, var(--bg-panel))'
          : 'var(--bg-panel)',
      }}
    >
      <span style={{
        flex: '1 1 auto', minWidth: 0,
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        textAlign: 'left',
        fontSize, fontWeight: 600, lineHeight: 1.15,
        color: 'var(--text-primary)',
      }}>
        {note.title}
      </span>
      {/* No age rather than a made-up one: `noteAge` returns null when there is
          nothing to state (see notesFarModel). */}
      {age && (
        <span style={{
          flex: '0 0 auto',
          fontFamily: 'var(--font-mono, ui-monospace, monospace)',
          fontVariantNumeric: 'tabular-nums',
          fontSize: ageFont, fontWeight: 600,
          color: 'var(--text-muted)',
        }}>
          {t(age.key, { n: age.n })}
        </span>
      )}
    </button>
  );
}

/** One open tab in the screen-size menu, wearing the colour of its spine. */
function MenuRow({
  tab, here, onPick,
}: {
  tab: { id: string; title: string; spine: string };
  here: boolean;
  onPick: (id: string) => void;
}): ReactNode {
  const accent = tab.spine ? getSpineColor(tab.spine) : 'var(--text-muted)';
  return (
    <button
      type="button"
      role="option"
      aria-selected={here}
      data-testid="notes-far-menu-item"
      onClick={() => onPick(tab.id)}
      style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '8px 10px', borderRadius: 8,
        background: here && tab.spine ? withAlpha(accent, 0.14) : 'transparent',
        border: 'none', cursor: 'pointer', textAlign: 'left',
        fontFamily: 'inherit',
      }}
    >
      <span aria-hidden="true" style={{
        width: 8, height: 8, borderRadius: '50%', flex: '0 0 auto',
        background: accent,
      }} />
      <span style={{
        flex: 1, minWidth: 0,
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        fontSize: 13, fontWeight: here ? 700 : 500,
        color: 'var(--text-primary)',
      }}>
        {tab.title}
      </span>
    </button>
  );
}

/** What the view says when it has nothing to show, and why. */
function Notice({ text, fontSize }: { text: string; fontSize: number }): ReactNode {
  return (
    <div style={{
      flex: '1 1 auto', minHeight: 0,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      textAlign: 'center', padding: 8, borderRadius: 10,
      boxShadow: 'inset 0 0 0 1px var(--border-subtle)',
      color: 'var(--text-muted)', fontSize, fontWeight: 600, lineHeight: 1.3,
    }}>
      {text}
    </div>
  );
}

/**
 * A colour with an alpha, from whatever notation the spine palette holds.
 *
 * 🪤 Returns the input untouched when there are no numbers to read, so an
 * unparseable value renders as itself rather than as `rgba(NaN…)`. Same rule as
 * `vaultTileUtils.withAlpha`; not imported from there because that module is
 * the vault Pad's, and this one has no business depending on it.
 */
function withAlpha(color: string, alpha: number): string {
  const hex = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex?.[1]) {
    const h = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1];
    const n = parseInt(h, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }
  return color;
}

const rootStyle: CSSProperties = {
  display: 'flex', flexDirection: 'column', justifyContent: 'center',
  width: '100%', height: '100%',
  boxSizing: 'border-box', overflow: 'hidden',
  // Transparent by design: the shell has dropped its own frame, and a second
  // surface here would put the box straight back.
  background: 'transparent',
  fontFamily: 'var(--font-family)',
};

const controlStyle: CSSProperties = {
  display: 'flex', flexDirection: 'column', justifyContent: 'center',
  alignItems: 'flex-start', gap: 2,
  minHeight: 0, width: '100%',
  boxSizing: 'border-box',
  background: 'var(--bg-panel)',
  border: 'none',
  boxShadow: 'inset 0 0 0 1px var(--border-subtle)',
  borderRadius: 10,
  fontFamily: 'var(--font-family)',
};

const labelStyle: CSSProperties = {
  fontFamily: 'var(--font-mono, ui-monospace, monospace)',
  letterSpacing: '0.12em',
  textTransform: 'uppercase',
  color: 'var(--text-muted)',
  fontWeight: 600,
  lineHeight: 1.2,
};
