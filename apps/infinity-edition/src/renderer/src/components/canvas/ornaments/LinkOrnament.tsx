// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LinkOrnament — a shortcut to somewhere outside the app, pinned to the plane.
 *
 * It is an ORNAMENT and not a widget on purpose: a window with chrome, a z-order
 * and a dock entry, opened to click one link and closed again, is the opposite
 * of quick. This is a chip — no shell, drag to move, hover for the handles,
 * right-click for the menu — and it inherits all of that from OrnamentFrame.
 *
 * ONE CLICK OPENS IT. The frame's `onActivate` also selects the chip, which is
 * what makes it draggable afterwards (an unselected chip hands its presses to
 * the plane so a pan across the board is never stolen — see OrnamentChip).
 *
 * THREE VIEWS, chosen per chip from its own menu (doc 119 §9):
 *  - icon    — the badge alone; a row of them is a launcher bar;
 *  - chip    — badge + name, the default and what every older shortcut already was;
 *  - details — plus what we have MEASURED: when it was last clicked, and where
 *              that sits against a cadence the human declared.
 *
 * 🚨 The details line says CLICKED, never "opened". The browser is another
 * process and never reports back — `linkOpen` can only tell us the call was
 * accepted, and even that is sometimes an unknown. The click is the one instant
 * this app actually observes, so it is the one it is allowed to name.
 *
 * ⚖️ The cadence REPORTS, it never refuses. It is a reminder for a routine, not
 * a lock: a shortcut that declined to open would read as broken, and opening is
 * the one thing a shortcut must always do.
 *
 * The badge carries a colour before it carries a letter: across the board, at a
 * plate-wide zoom, the colour is what arrives first (doc 59 §6.7), and it is
 * DERIVED from the host so the same site is the same colour everywhere, forever.
 *
 * 🎭 Nothing here is invented. No label → the host. No readable letter → a link
 * glyph, never a '?' standing in for an initial. Never clicked → "never", never
 * a zero delay. And an icon that FAILED to read draws the monogram inside a
 * dashed badge, so "no icon" and "broken icon" do not look identical.
 */
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Link2, Aperture, Pencil, ExternalLink, Check, ImageOff } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { ChipFrame, type ChipControls } from './OrnamentFrame';
import { menuItemStyle } from '../../ui/ContextMenuShell';
import { formatElapsed, type ElapsedUnits } from '../../../lib/formatElapsed';
import {
  linkAccent, linkHost, linkMonogram, linkTiming, LINK_VIEWS,
  type LinkTarget, type LinkView,
} from './linkOrnamentModel';
import { openLink } from './linkOpen';
import { useLinkIcon } from './linkIcon';
import { noteLinkClick, setLinkView } from './useOrnaments';

/** How long a failure notice stays under the chip. */
const NOTICE_MS = 3200;

/**
 * How often the details view re-reads the clock.
 *
 * 🪤 It only runs for a chip that is actually counting something (rule 13, and
 * the To-do's lesson: the 1 Hz clock runs only while something counts down). A
 * line that reads in minutes and hours has nothing to gain from a faster tick,
 * and a board of twenty shortcuts would otherwise hold twenty timers forever.
 */
const DETAILS_TICK_MS = 30_000;

const BADGE_PX: Record<LinkView, number> = { icon: 34, chip: 26, details: 26 };

export default function LinkOrnament({
  url, label, target, view, iconPath, cadenceMs, lastClickAt, x, y, controls, onEdit,
}: {
  url: string;
  label: string;
  target: LinkTarget;
  view: LinkView;
  iconPath: string | null;
  cadenceMs: number | null;
  lastClickAt: number | null;
  x: number;
  y: number;
  controls: ChipControls;
  onEdit: () => void;
}) {
  const { t } = useI18n();
  const [notice, setNotice] = useState<string | null>(null);
  // A chip can be unmounted (removed, desktop switched) while an open is in
  // flight; the state write that follows must not land on a dead component.
  // 🪤 Re-armed on every run, not just initialised once: a cleanup also runs
  // when React hides and reveals a subtree, and a ref stuck at `false` swallows
  // every later result in silence.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  // A notice outlives the gesture, so it clears itself (PlacementOverlay idiom).
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const icon = useLinkIcon(iconPath);
  const id = controls.id;

  const open = useCallback((where: LinkTarget) => {
    // Recorded on the CLICK, before the round-trip and whatever it answers: this
    // is the instant we observed, and it is the only one.
    noteLinkClick(id);
    void openLink(url, where).then(res => {
      if (!aliveRef.current || res.ok) return;
      // The raw code rides along with the sentence: a code we have no phrase for
      // is still more use than a generic failure (doc 92 §14).
      setNotice(res.error ? `${t('appearance.linkOpenFailed')} (${res.error})` : t('appearance.linkOpenFailed'));
    });
  }, [id, url, t]);

  // ── The details clock ──────────────────────────────────────────────────────
  const counting = view === 'details' && (lastClickAt !== null || cadenceMs !== null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!counting) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), DETAILS_TICK_MS);
    return () => clearInterval(timer);
  }, [counting]);

  const units: ElapsedUnits = useMemo(() => ({
    s: t('cockpit.unit.s'), m: t('cockpit.unit.m'), h: t('cockpit.unit.h'), d: t('cockpit.unit.d'),
  }), [t]);
  /*
   * 🚨 A click on a chip that is already counting writes a stamp LATER than the
   * `now` of the last tick (up to 30 s old), and linkTiming reads a stamp past
   * `now` as a future one: "Never clicked" and "Due now", right after the one
   * instant this chip observes (verifier pass, 2026-09-25). The clock catches up
   * here, during the render. A stamp still past the REAL clock stays a future
   * stamp, and linkTiming keeps refusing it (rule 19).
   */
  const clock = lastClickAt !== null && lastClickAt > now ? Date.now() : now;
  const timing = linkTiming({ lastClickAt, cadenceMs }, clock);

  const shownLabel = label || linkHost(url);
  const monogram = linkMonogram(label, url);
  const accent = linkAccent(url);
  const other: LinkTarget = target === 'capture' ? 'os' : 'capture';
  const badgePx = BADGE_PX[view];
  const iconBroken = icon.kind === 'error';

  const badge = (
    <div
      aria-hidden="true"
      style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        width: badgePx, height: badgePx, borderRadius: badgePx * 0.3, flexShrink: 0,
        overflow: 'hidden',
        fontSize: badgePx * 0.5, fontWeight: 600, letterSpacing: '0.02em',
        color: accent,
        background: icon.kind === 'ok' ? 'transparent' : `color-mix(in srgb, ${accent} 18%, transparent)`,
        // A dashed edge is the whole difference between "no icon" and "the icon
        // is gone": both draw the monogram, and only one of them is a problem.
        border: iconBroken
          ? `1px dashed color-mix(in srgb, ${accent} 70%, transparent)`
          : `1px solid color-mix(in srgb, ${accent} 42%, transparent)`,
      }}
    >
      {icon.kind === 'ok'
        ? <img src={icon.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        : (monogram ?? <Link2 size={badgePx * 0.5} strokeWidth={2} />)}
    </div>
  );

  const tooltip = [shownLabel, url, iconBroken ? t('appearance.linkIconUnreadable') : null]
    .filter(Boolean).join(' · ');

  return (
    <ChipFrame
      c={controls}
      x={x} y={y}
      onActivate={() => open(target)}
      menuExtra={(
        <>
          <button role="menuitem" onClick={() => open(target)} style={menuItemStyle}>
            <ExternalLink size={13} strokeWidth={1.8} />
            {t('appearance.linkOpen')}
          </button>
          {/* A ONE-OFF open in the other browser. It does not change what the
              chip is set to — that is an edit, and it lives in the dialog. */}
          <button role="menuitem" onClick={() => open(other)} style={menuItemStyle}>
            {other === 'capture'
              ? <Aperture size={13} strokeWidth={1.8} />
              : <ExternalLink size={13} strokeWidth={1.8} />}
            {t(other === 'capture' ? 'appearance.linkOpenInCapture' : 'appearance.linkOpenInBrowser')}
          </button>
          <button role="menuitem" onClick={onEdit} style={menuItemStyle}>
            <Pencil size={13} strokeWidth={1.8} />
            {t('appearance.linkEdit')}
          </button>
          <div style={{ height: 1, background: 'var(--border-subtle)', margin: '3px 0' }} />
          {LINK_VIEWS.map(v => (
            <button
              key={v}
              role="menuitemradio"
              aria-checked={view === v}
              onClick={() => setLinkView(id, v)}
              style={menuItemStyle}
            >
              {view === v
                ? <Check size={13} strokeWidth={2} />
                : <span style={{ width: 13, flexShrink: 0 }} />}
              {t(`appearance.linkView_${v}`)}
            </button>
          ))}
        </>
      )}
    >
      <div
        // The whole chip is the button, so it says so under the cursor.
        style={{ cursor: 'pointer', maxWidth: view === 'icon' ? undefined : 190 }}
        title={tooltip}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: view === 'icon' ? 0 : 9 }}>
          {badge}
          {view !== 'icon' && (
            <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 5 }}>
              <span style={{
                fontSize: 12.5, color: 'var(--text-primary)',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>
                {shownLabel}
              </span>
              {/* Only the capture route is marked. Marking both would be noise:
                  the OS browser is the ordinary answer, and no mark means it. */}
              {target === 'capture' && (
                <Aperture
                  size={11} strokeWidth={1.8} style={{ flexShrink: 0, color: 'var(--text-muted)' }}
                  aria-label={t('appearance.linkOpensInCapture')}
                />
              )}
              {iconBroken && (
                <ImageOff
                  size={11} strokeWidth={1.8} style={{ flexShrink: 0, color: 'var(--text-muted)' }}
                  aria-label={t('appearance.linkIconUnreadable')}
                />
              )}
            </div>
          )}
        </div>

        {view === 'details' && (
          <div
            data-testid="link-details"
            style={{
              marginTop: 7, paddingTop: 6, borderTop: '1px solid var(--border-subtle)',
              display: 'flex', flexDirection: 'column', gap: 2,
              fontSize: 10.5, lineHeight: 1.35, color: 'var(--text-muted)',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span>
              {timing.sinceMs === null
                ? t('appearance.linkLastClickNever')
                : t('appearance.linkLastClick', { delay: formatElapsed(timing.sinceMs, units) })}
            </span>
            {/* Absent when no cadence was declared — not a zero, not a dash in a
                slot nobody asked for. */}
            {timing.due === true && (
              <span style={{ color: 'var(--accent-violet, #7c4dff)' }}>{t('appearance.linkDue')}</span>
            )}
            {timing.due === false && timing.remainingMs !== null && (
              <span>{t('appearance.linkNextIn', { delay: formatElapsed(timing.remainingMs, units) })}</span>
            )}
          </div>
        )}
      </div>

      {notice && (
        <div
          role="status"
          style={{
            position: 'absolute', left: 0, top: '100%', marginTop: 6,
            padding: '4px 8px', borderRadius: 7, whiteSpace: 'nowrap',
            fontSize: 11, color: 'var(--text-secondary)',
            background: 'var(--bg-panel)',
            border: '1px solid var(--border-subtle)',
            boxShadow: 'var(--shadow-widget)',
          }}
        >
          {notice}
        </div>
      )}
    </ChipFrame>
  );
}
