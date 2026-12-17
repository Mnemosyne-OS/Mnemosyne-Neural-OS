// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EmptyDeskAsk — the line on a blank desktop: say what you want, get windows.
 *
 * A new desktop is empty by construction (doc 95), and until now it rendered
 * NOTHING: a black plane, a dock on the side, and no hint that describing what
 * you want is even a thing you could do. This is that hint, and it answers with
 * the windows this install can actually open.
 *
 * 🚨 It is a SIBLING of the plane, not a resident of it. Anything rendered inside
 * the canvas is painted at the board's zoom, so at 40 % this panel would be
 * eight pixels tall and its input unusable (doc 59 §6.7 — the vault list learned
 * this the hard way). It is positioned against the viewport, like the cockpit HUD
 * and the quest.
 *
 * ⛔ It never places a window by itself and never opens one on its own. The cards
 * are a PROPOSAL; a click is the commit. Doc 59 §6.10: the movement a human just
 * triggered is welcome, the one that arrives on its own is an intrusion — and
 * windows arranging themselves on a board nobody touched is exactly that.
 *
 * ⛔ No model call, no credits, no network. The matching is `intentMatch`, which
 * is lexical and local, so this works offline, without an embedder, and on the
 * fresh install that has neither. Composing a SCENE out of a sentence the
 * vocabulary does not cover is the paid second stage, and it is not built.
 *
 * The three outputs come straight from intentMatch and each has its own copy:
 * proposals, "I looked and found nothing" (which then lists what this install
 * DOES have, generated from the catalogue that was searched), and the half-read
 * shelf when the installed-cartridge list could not be read.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { matchIntent, DEFAULT_LIMIT, type IntentEntry, type IntentMatch } from '../../../lib/intentMatch';
import { builtinEntries, loadIntentCatalogue } from '../../../lib/intentCatalogue';
import { launchAppById, type LaunchError } from '../../widgets/launchApp';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { requestCreation } from '../../../lib/creationOpen';

interface EmptyDeskAskProps {
  /** Opens a built-in widget and brings it into the current view. */
  onOpenBuiltin: (id: string) => void;
  /**
   * Lays the board out after several windows were opened at once. Optional: a
   * shell without a grid action simply opens them where they land.
   */
  onArrange?: () => void;
  /**
   * The board is no longer empty — we are BUILDING one.
   *
   * Field, 2026-09-09, first time it was used: « après le premier widget on fait
   * comment ? ». The panel was mounted only while the desktop was empty, so the
   * first window it opened took the tool away with it. Assembling a board is
   * several windows, not one, so the panel now survives its own first success
   * and moves out of the way instead of disappearing.
   */
  compact?: boolean;
  /** Something was actually opened. The canvas uses this to keep us mounted. */
  onOpened?: () => void;
  /** The human is done building. */
  onDone?: () => void;
}

/**
 * Asked for from outside: unfold the pill and take the caret.
 *
 * The folded state lives here, so the canvas cannot see it: the rail button
 * and cmd.ask used to flip buildMode on a line that stayed a pill. Mirrored as
 * a literal in SpatialCanvas (importing this file there would pull the lazy
 * panel into the boot graph); a test holds the two spellings together.
 */
const ASK_EXPAND_EVENT = 'mnemo:ask-expand';

/** Where the cartridge half of the catalogue stands. */
type Phase = 'loading' | 'ready' | 'error';

export default function EmptyDeskAsk({
  onOpenBuiltin, onArrange, compact = false, onOpened, onDone,
}: EmptyDeskAskProps) {
  const { t, lang } = useI18n();
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;
  /** An outside request for this line is in flight: take the caret. */
  const focusAskedRef = useRef(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  /*
   * Built-ins are a static import, so the line is usable on the first frame and
   * never shows a spinner. Cartridges arrive after, and until they do the
   * "found nothing" branch says it is still reading rather than claiming a
   * complete answer.
   */
  const [entries, setEntries] = useState<IntentEntry[]>(() => builtinEntries(lang));
  const [phase, setPhase] = useState<Phase>('loading');

  useEffect(() => {
    let alive = true;
    setEntries(builtinEntries(lang));
    setPhase('loading');

    // The shared ceiling (rule 9): a read that hangs becomes "could not read",
    // never an eternal "still reading". It also clears its timer on the answer,
    // where the hand-rolled race here only cleared it at unmount.
    withIpcTimeout(loadIntentCatalogue(lang), 'intentCatalogue.load')
      .then(result => {
        if (!alive) return;
        setEntries(result.entries);
        setPhase(result.cartridgesUnread ? 'error' : 'ready');
      })
      .catch(err => {
        // Never silent: an unreadable shelf changes what the refusal is allowed
        // to claim, so it has to reach both the console and the copy.
        console.error('[EmptyDeskAsk] could not read the catalogue:', err);
        if (alive) setPhase('error');
      });

    return () => { alive = false; };
  }, [lang]);

  /*
   * The line takes focus on a blank board, which is the whole affordance — but
   * only when nothing else holds it. This panel mounts the moment the LAST
   * window closes, which can happen while the command palette is open, and
   * stealing the caret out of a field someone is typing in is the one way an
   * offer becomes an interruption.
   */
  useEffect(() => {
    if (collapsed) return;
    const asked = focusAskedRef.current;
    focusAskedRef.current = false;
    const active = document.activeElement;
    // The guard protects a caret the human put somewhere else. It does not
    // apply when the human just ASKED for this line: the button they pressed
    // holds focus, and leaving it there would make them click twice.
    if (!asked && active && active !== document.body) return;
    inputRef.current?.focus();
  }, [collapsed]);

  useEffect(() => {
    const expand = () => {
      focusAskedRef.current = true;
      if (collapsedRef.current) setCollapsed(false);
      else { focusAskedRef.current = false; inputRef.current?.focus(); }
    };
    window.addEventListener(ASK_EXPAND_EVENT, expand);
    return () => window.removeEventListener(ASK_EXPAND_EVENT, expand);
  }, []);

  // A refusal from a previous launch is about the previous question.
  useEffect(() => { setLaunchError(null); }, [query]);

  const outcome = useMemo(
    // Fewer proposals while building: the bar sits over a board someone is
    // using, and four cards plus a batch button turned it into a column that
    // covered the middle of the screen (field, 2026-09-09 — « là c'est
    // fouilli »). On an empty board there is nothing to cover.
    () => matchIntent(query, entries, {
      cartridgesUnread: phase === 'error',
      limit: compact ? 3 : DEFAULT_LIMIT,
    }),
    [query, entries, phase, compact],
  );

  // Memoized, not a bare ternary: a fresh `[]` on every render would give
  // `openAll` a new identity every time and make its useCallback a decoration.
  const matches: IntentMatch[] = useMemo(
    () => (outcome.state === 'searched' ? outcome.matches : []),
    [outcome],
  );

  const errorCopy = useCallback((error: LaunchError | undefined, name: string): string => {
    switch (error) {
      case 'NOT_INSTALLED': return t('emptyDesk.notInstalled', { name });
      case 'FOUNDERS_REQUIRED':
      case 'LICENSE_REQUIRED': return t('emptyDesk.licenseRequired', { name });
      default: return t('emptyDesk.launchFailed', { name });
    }
  }, [t]);

  /** Opens one entry. Returns false when it refused, having said why. */
  const openEntry = useCallback(async (entry: IntentEntry): Promise<boolean> => {
    setLaunchError(null);
    if (entry.kind === 'builtin') {
      onOpenBuiltin(entry.id);
      onOpened?.();
      return true;
    }
    // A cartridge goes through the same door the dock and the vault tiles use,
    // so its refusals (not installed, licence) are the ones already written.
    const res = await launchAppById(entry.appId ?? '');
    if (!res.success) {
      setLaunchError(errorCopy(res.error, entry.label));
      return false;
    }
    onOpened?.();
    return true;
  }, [onOpenBuiltin, onOpened, errorCopy]);

  /**
   * Opens the whole scene.
   *
   * 🚨 Cartridges first, one await at a time, and a refusal STOPS the batch.
   * A cartridge is the only entry that can refuse (licence, uninstalled between
   * the read and the click), and half a scene delivered under a message nobody
   * has room to read is worse than a scene that says why it did not land. The
   * built-ins then go in one synchronous pass.
   *
   * (Before build mode existed this ordering was also what kept the refusal on
   * screen at all: the first built-in made the desktop non-empty and the canvas
   * unmounted the panel mid-loop. That is no longer the reason — `onOpened`
   * keeps us mounted — but the ordering is still the right one.)
   */
  const openAll = useCallback(async () => {
    const chosen = matches.map(m => m.entry);
    for (const entry of chosen) {
      if (entry.kind !== 'installed') continue;
      if (!await openEntry(entry)) return;
    }
    for (const entry of chosen) {
      if (entry.kind === 'builtin') onOpenBuiltin(entry.id);
    }
    onOpened?.();
    // ⛔ Only on a board that was EMPTY. Once windows are on it, a grid pass
    // would move what the human placed by hand — the movement nobody asked for
    // (doc 59 §6.10), arriving as a side effect of opening one more window.
    if (!compact) onArrange?.();
  }, [matches, openEntry, onOpenBuiltin, onOpened, onArrange, compact]);

  /*
   * Done building. One control for both shapes on purpose: on a blank board it
   * folds to the pill (there is nothing else there, so a way back has to stay
   * visible), and while building it tells the canvas to let go — the dock and
   * Ctrl+K are the ways back once a board exists.
   */
  const finish = useCallback(() => {
    onDone?.();
    setCollapsed(true);
  }, [onDone]);

  /*
   * The catalogue is the whole shelf, and it is on screen exactly while someone
   * types a sentence that matches nothing — so without this it was rebuilt, and
   * re-diffed, on every keystroke of the branch it belongs to.
   */
  const catalogueChips = useMemo(() => entries.map(entry => (
    <button
      key={entry.id}
      type="button"
      onClick={() => { void openEntry(entry); }}
      style={{
        padding: '4px 10px', borderRadius: '999px',
        background: 'var(--chip-bg)', border: '1px solid var(--chip-border)',
        color: 'var(--chip-text)', font: 'inherit', fontSize: '12px', cursor: 'pointer',
      }}
    >
      {entry.label}
    </button>
  )), [entries, openEntry]);

  /*
   * The app can be written (doc 270 §5): the words go to the Création screen,
   * which starts at once. Offered under the matches too, not only when nothing
   * answers: a shopping list may find the To-do and still be an app the person
   * wants built.
   */
  const createButton = query.trim() ? (
    <button
      type="button"
      data-testid="empty-desk-create"
      onClick={() => { requestCreation(query); onDone?.(); }}
      style={{
        marginTop: '10px', alignSelf: 'center', display: 'inline-flex', alignItems: 'center', gap: '6px',
        height: '32px', padding: '0 12px', borderRadius: '8px', cursor: 'pointer',
        background: 'var(--accent-soft)', border: '1px solid var(--accent)',
        color: 'var(--text-primary)', font: 'inherit', fontSize: '13px', maxWidth: '100%',
      }}
    >
      <span aria-hidden="true" style={{ color: 'var(--accent)' }}>✦</span>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {t('creation.askCreate', { query: query.trim() })}
      </span>
    </button>
  ) : null;

  /*
   * Where the panel sits, and it is not decoration.
   *
   * On a blank board it owns the middle, because there is nothing else to look
   * at and it is the only thing to do. As soon as a window exists it becomes a
   * bar at the bottom: the middle now belongs to what the human is building, and
   * a tool that covers the thing it just made is worse than no tool. Bottom
   * CENTRE specifically — the view controls live bottom-right and the quest HUD
   * bottom-left, and the width is clamped so it never reaches either.
   */
  const anchor: CSSProperties = compact
    ? {
        position: 'absolute', left: '50%', bottom: '16px', transform: 'translateX(-50%)',
        width: 'clamp(260px, calc(100vw - 420px), 560px)',
      }
    : {
        position: 'absolute', left: '50%', top: '44%', transform: 'translate(-50%, -50%)',
        width: 'min(560px, calc(100vw - 48px))',
      };

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        style={{
          ...anchor, width: 'auto',
          zIndex: 9100,
          padding: '8px 16px', borderRadius: '999px',
          background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
          color: 'var(--text-secondary)', font: 'inherit', fontSize: '13px', cursor: 'pointer',
        }}
      >
        {t('emptyDesk.expand')}
      </button>
    );
  }

  return (
    <div
      data-testid="empty-desk-ask"
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); finish(); } }}
      style={{
        ...anchor,
        zIndex: 9100,
        display: 'flex', flexDirection: 'column', gap: compact ? '6px' : '10px',
        /*
         * A real surface, not a bare flex column. Without it the board showed
         * through every gap between the cards — over the voice orb it was
         * unreadable (field, 2026-09-09). A panel that floats above someone's
         * work has to be opaque enough to be read against ANY of it.
         */
        padding: compact ? '10px' : '14px',
        borderRadius: 'var(--widget-radius)',
        background: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)',
        boxShadow: 'var(--shadow-panel)',
        maxHeight: 'calc(100vh - 120px)',
        overflowY: 'auto',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <input
          ref={inputRef}
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={t('emptyDesk.placeholder')}
          aria-label={t('emptyDesk.placeholder')}
          style={{
            flex: 1, padding: '12px 16px',
            borderRadius: 'var(--widget-radius)',
            background: 'var(--bg-input)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-primary)',
            font: 'inherit', fontSize: '15px', outline: 'none',
          }}
        />
        <button
          type="button"
          onClick={finish}
          aria-label={compact ? t('emptyDesk.done') : t('emptyDesk.collapse')}
          title={compact ? t('emptyDesk.done') : t('emptyDesk.collapse')}
          style={{
            padding: '10px 12px', borderRadius: 'var(--widget-radius)',
            background: 'transparent', border: '1px solid var(--border-subtle)',
            color: 'var(--text-muted)', font: 'inherit', cursor: 'pointer',
          }}
        >
          ✕
        </button>
      </div>

      {outcome.state === 'idle' && (
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: compact ? '12px' : '13px', textAlign: 'center' }}>
          {compact ? t('emptyDesk.hintBuilding') : t('emptyDesk.hint')}
        </p>
      )}

      {matches.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {matches.map(match => (
            <button
              key={match.entry.id}
              type="button"
              onClick={() => { void openEntry(match.entry); }}
              style={{
                display: 'flex', alignItems: 'center', gap: '12px', textAlign: 'left',
                padding: '10px 14px', borderRadius: 'var(--widget-radius)',
                background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
                color: 'var(--text-primary)', font: 'inherit', cursor: 'pointer',
              }}
            >
              <span aria-hidden style={{ fontSize: '18px', width: '22px', textAlign: 'center' }}>
                {/* The cartridge's own icon when main resolved one. Always an
                    <img>, never inlined: an SVG loaded this way runs no script. */}
                {match.entry.iconUrl
                  ? <img src={match.entry.iconUrl} width={20} height={20} alt="" style={{ objectFit: 'contain', display: 'block', margin: '0 auto' }} />
                  : match.entry.icon}
              </span>
              <span style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: 1, minWidth: 0 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '14px' }}>{match.entry.label}</span>
                  {/* A built-in says so; a cartridge says the category its
                      manifest DECLARES, and nothing when it declares none. */}
                  {(match.entry.kind === 'builtin' || match.entry.category) && (
                    <span
                      data-testid="empty-desk-chip"
                      style={{
                        fontSize: '10px', padding: '1px 7px', borderRadius: '999px',
                        border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
                      }}
                    >
                      {match.entry.kind === 'builtin'
                        ? t('emptyDesk.builtin')
                        : t(`hub.cat.${(match.entry.category ?? '').toLowerCase()}`)}
                    </span>
                  )}
                </span>
                {/* What the cartridge does, so three cards proposed for one
                    word can be told apart. Two lines, the whole text on hover. */}
                {match.entry.summary && (
                  <span
                    title={match.entry.summary}
                    style={{
                      fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.35,
                      display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                    }}
                  >
                    {match.entry.summary}
                  </span>
                )}
                {/* Why this card is here, in the words the person typed. A
                    proposal that cannot explain itself is a guess. */}
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  {t('emptyDesk.because', { words: match.because.join(', ') })}
                </span>
              </span>
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                {t('emptyDesk.open')}
              </span>
            </button>
          ))}

          {matches.length > 1 && (
            <button
              type="button"
              onClick={() => { void openAll(); }}
              style={{
                alignSelf: 'center', marginTop: '2px',
                padding: '8px 16px', borderRadius: '999px',
                background: 'transparent', border: '1px solid var(--border-subtle)',
                color: 'var(--text-secondary)', font: 'inherit', fontSize: '12px', cursor: 'pointer',
              }}
            >
              {t('emptyDesk.openAll', { count: matches.length })}
            </button>
          )}
          {createButton}
        </div>
      )}

      {outcome.state === 'searched' && matches.length === 0 && (
        <div style={{
          padding: '12px 14px', borderRadius: 'var(--widget-radius)',
          // --bg-surface, not --bg-panel: the whole line is a panel now, and a
          // panel drawn on itself reads as one flat block with a stray border.
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
        }}>
          <p style={{ margin: '0 0 8px', color: 'var(--text-secondary)', fontSize: '13px' }}>
            {t('emptyDesk.nothing')}
          </p>
          {/* The refusal names what this install DOES have, built from the
              catalogue that was just searched — a hand-written list would go
              stale the day a widget is added, which is the drift this whole
              channel exists to avoid. */}
          <p style={{ margin: '0 0 6px', color: 'var(--text-muted)', fontSize: '12px' }}>
            {t('emptyDesk.nothingList')}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {catalogueChips}
          </div>
          {createButton}
        </div>
      )}

      {/* 🎭 Two different silences, two different sentences. "Still reading"
          resolves on its own; "could not read" does not, and only the second one
          means the answer above was made without seeing half the shelf. */}
      {phase !== 'ready' && (
        <p style={{
          margin: 0, fontSize: '11px', textAlign: 'center',
          color: phase === 'error' ? 'var(--accent-warning-text)' : 'var(--text-muted)',
        }}>
          {phase === 'error' ? t('emptyDesk.cartridgesUnread') : t('emptyDesk.cartridgesLoading')}
        </p>
      )}

      {launchError && (
        <p role="alert" style={{ margin: 0, fontSize: '12px', textAlign: 'center', color: 'var(--accent-error-text)' }}>
          {launchError}
        </p>
      )}
    </div>
  );
}
