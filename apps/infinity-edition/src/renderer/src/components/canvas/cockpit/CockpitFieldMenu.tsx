// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CockpitFieldMenu — the switches that decide which lines a card shows
 * (doc 110 §11), drawn inside the card's own right-click / "…" menu.
 *
 * One choice for EVERY card, not one per tile: the person is arranging their
 * board, not configuring twelve objects. So the switches live in the shared
 * store and every card repaints at once.
 *
 * A checkbox per line, `aria-checked` on the row, and one named button that
 * puts everything back — "I hid something and I do not remember what" must be
 * one press, not a hunt through nine rows.
 */
import { Eye, Palette, CheckCheck } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { COCKPIT_FIELDS, hiddenCount, type CockpitField } from './cockpitFields';
import {
  useCockpitFields, setCockpitField, showAllCockpitFields,
  useCockpitCloseKept, setCockpitCloseKept,
} from './useCockpitFields';
import { useCockpit, finishedPins, closeFinished } from './cockpitStore';
import { PALETTE_IDS, chipFor, glyphFor, type PaletteId } from './cockpitPalette';
import { useCockpitPalette, setCockpitPalette } from './useCockpitPalette';

export default function CockpitFieldMenu() {
  const { t } = useI18n();
  const fields = useCockpitFields();
  const palette = useCockpitPalette();
  const hidden = hiddenCount(fields);
  const state = useCockpit();
  const closeKept = useCockpitCloseKept();
  // Counted with the choice that is actually in force, so the number on the
  // button is the number of cards that will go — a count taken any other way
  // is the menu describing a different press than the one it performs.
  const finished = finishedPins(state, closeKept).length;

  return (
    <div data-cockpit-field-menu="" style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      {/* ⛔ Rendered only when there is something to close. A control that is
          always there and does nothing four times out of five teaches the
          person to stop reading it, and a greyed-out one is indistinguishable
          from a broken one at plane zoom. */}
      {finished > 0 && (
        <>
          <button
            type="button"
            role="menuitem"
            data-cockpit-close-finished=""
            onClick={e => { e.stopPropagation(); closeFinished(closeKept); }}
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '6px 8px', margin: '2px 4px', borderRadius: 6, textAlign: 'left',
              background: 'transparent', border: '1px solid var(--border-subtle)',
              cursor: 'pointer', fontSize: 11.5, color: 'var(--text-primary)',
            }}
          >
            <CheckCheck size={12} strokeWidth={2} style={{ flexShrink: 0 }} />
            <span>{t('cockpit.closeFinished', { n: String(finished) })}</span>
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={closeKept}
            onClick={e => { e.stopPropagation(); setCockpitCloseKept(!closeKept); }}
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '2px 8px 4px', borderRadius: 6, textAlign: 'left',
              background: 'transparent', border: 'none', cursor: 'pointer',
              fontSize: 10.5, color: closeKept ? 'var(--text-secondary)' : 'var(--text-muted)',
            }}
          >
            <span aria-hidden="true" style={{ width: 12, flexShrink: 0, textAlign: 'center' }}>
              {closeKept ? '✓' : ''}
            </span>
            <span>{t('cockpit.closeKept')}</span>
          </button>
          <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 4px 2px' }} />
        </>
      )}

      <div style={{
        display: 'flex', alignItems: 'center', gap: 6,
        padding: '6px 8px 4px', fontSize: 10,
        fontFamily: 'var(--font-mono)', letterSpacing: '0.1em', textTransform: 'uppercase',
        color: 'var(--text-muted)',
      }}>
        <Eye size={11} strokeWidth={2} />
        <span>{t('cockpit.fields')}</span>
      </div>

      {COCKPIT_FIELDS.map((f: CockpitField) => (
        <button
          key={f}
          type="button"
          role="menuitemcheckbox"
          aria-checked={fields[f]}
          onClick={e => { e.stopPropagation(); setCockpitField(f, !fields[f]); }}
          style={{
            display: 'flex', alignItems: 'center', gap: 8,
            padding: '4px 8px', borderRadius: 6, textAlign: 'left',
            background: 'transparent', border: 'none', cursor: 'pointer',
            fontSize: 11.5, color: fields[f] ? 'var(--text-primary)' : 'var(--text-muted)',
          }}
        >
          <span aria-hidden="true" style={{ width: 12, flexShrink: 0, textAlign: 'center' }}>
            {fields[f] ? '✓' : ''}
          </span>
          <span>{t(`cockpit.field.${f}`)}</span>
        </button>
      ))}

      {hidden > 0 && (
        <button
          type="button"
          role="menuitem"
          onClick={e => { e.stopPropagation(); showAllCockpitFields(); }}
          style={{
            margin: '2px 4px 0', padding: '4px 6px', borderRadius: 6,
            background: 'transparent', border: '1px solid var(--border-subtle)',
            cursor: 'pointer', fontSize: 11, color: 'var(--text-secondary)',
          }}
        >
          {t('cockpit.fieldsAll')}
        </button>
      )}

      <div style={{ height: 1, background: 'var(--border-subtle)', margin: '6px 4px 2px' }} />

      <div style={{
        display: 'flex', alignItems: 'center', gap: 6,
        padding: '2px 8px 4px', fontSize: 10,
        fontFamily: 'var(--font-mono)', letterSpacing: '0.1em', textTransform: 'uppercase',
        color: 'var(--text-muted)',
      }}>
        <Palette size={11} strokeWidth={2} />
        <span>{t('cockpit.paletteTitle')}</span>
      </div>

      {/* One choice for the whole board, radio and not checkbox: two palettes
          at once is not a thing, and `menuitemradio` is what a screen reader
          needs to say so. Each row carries a live SAMPLE of what it does —
          naming a kind of colour blindness tells you which row is yours, the
          sample tells you what your board will look like, and neither alone
          is enough. */}
      {PALETTE_IDS.map((id: PaletteId) => {
        const chosen = id === palette;
        return (
          <button
            key={id}
            type="button"
            role="menuitemradio"
            aria-checked={chosen}
            onClick={e => { e.stopPropagation(); setCockpitPalette(id); }}
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '4px 8px', borderRadius: 6, textAlign: 'left',
              background: 'transparent', border: 'none', cursor: 'pointer',
              fontSize: 11.5, color: chosen ? 'var(--text-primary)' : 'var(--text-muted)',
            }}
          >
            <span aria-hidden="true" style={{ width: 12, flexShrink: 0, textAlign: 'center' }}>
              {chosen ? '✓' : ''}
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>{t(`cockpit.palette.${id}`)}</span>
            <PaletteSample id={id} />
          </button>
        );
      })}
    </div>
  );
}

/**
 * The three states worth showing side by side: the ones a person is trying to
 * tell apart. Drawn with the real chip of that palette, so the row is the
 * thing itself and not a description of it.
 */
const SAMPLE_STATES = ['working', 'waiting', 'done'] as const;

function PaletteSample({ id }: { id: PaletteId }) {
  return (
    <span aria-hidden="true" style={{ display: 'inline-flex', gap: 3, flexShrink: 0 }}>
      {SAMPLE_STATES.map(st => {
        const chip = chipFor(id, st);
        const glyph = glyphFor(id, st);
        return (
          <span
            key={st}
            style={{
              width: 15, height: 12, borderRadius: 3,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 8, lineHeight: 1,
              background: chip.bg, border: `1px solid ${chip.border}`, color: chip.text,
            }}
          >
            {glyph ?? ''}
          </span>
        );
      })}
    </span>
  );
}
