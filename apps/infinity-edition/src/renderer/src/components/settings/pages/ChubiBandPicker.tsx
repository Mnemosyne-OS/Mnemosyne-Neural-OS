// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChubiBandPicker — « My band »: which chubi come for the agent conversations
 * (doc 265 §6). One tickable tile per member, with the creature drawn on it:
 * Chubi, One, Chuba (proper names, never translated) and « random ».
 *
 * Unticking the last member leaves `random` ticked (lib/chubiBand): silencing
 * the chubi is the levels' job, not this row's.
 *
 * @module settings/pages/ChubiBandPicker
 */
import { useEffect, useRef } from 'react';
import { Shuffle } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { panelBtn } from '../panelStyles';
import { BAND_MEMBERS, setBandMember, useChubiBand, type BandMember, type ChubiPreset } from '../../../lib/chubiBand';
import { drawChubi, presetLook } from '../../canvas/mascots/chubiDraw';
import { ChosenMark } from './appearance/ChosenMark';
import { CHOSEN_BORDER, CHOSEN_FILL } from './appearance/chosenStyle';

/** The named chubi's names: proper names, the same in every language. */
const NAME: Record<ChubiPreset, string> = { chubi: 'Chubi', one: 'One', chuba: 'Chuba' };

const PREVIEW = 40;

/** A still drawing of a named chubi. */
function Preview({ preset }: { preset: ChubiPreset }): JSX.Element {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    el.width = Math.round(PREVIEW * dpr);
    el.height = Math.round(PREVIEW * dpr);
    try {
      drawChubi(ctx, presetLook(preset), { t: 1, mood: 'working', hop: 0, gaze: 0 }, PREVIEW, dpr);
    } catch (err) {
      // A drawing that fails leaves an empty tile; it must not take the whole Settings page down.
      console.warn(`[ChubiBand] could not draw ${preset}:`, err);
    }
  }, [preset]);
  return <canvas ref={ref} aria-hidden="true" style={{ width: PREVIEW, height: PREVIEW, display: 'block' }} />;
}

export default function ChubiBandPicker(): JSX.Element {
  const { t } = useI18n();
  const band = useChubiBand();
  const label = (m: BandMember) => (m === 'random' ? t('settings.notifications.chubiRandom') : NAME[m]);

  return (
    <div style={{ padding: '8px 0', display: 'flex', flexDirection: 'column', gap: 6, borderBottom: '1px solid var(--border-subtle)' }}>
      <span style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>{t('settings.notifications.chubiBand')}</span>
      <div role="group" aria-label={t('settings.notifications.chubiBand')} style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {BAND_MEMBERS.map((m) => {
          const on = band.includes(m);
          return (
            <button
              key={m}
              type="button"
              role="checkbox"
              aria-checked={on}
              data-testid={`chubi-band-${m}`}
              onClick={() => setBandMember(m, !on)}
              style={{
                ...panelBtn,
                display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 2,
                minWidth: 64, padding: '4px 8px', position: 'relative',
                borderColor: on ? CHOSEN_BORDER : 'var(--border-subtle)',
                color: on ? 'var(--text-primary)' : 'var(--text-secondary)',
                background: on ? CHOSEN_FILL : 'var(--bg-surface)',
              }}
            >
              {m === 'random'
                ? <span style={{ width: PREVIEW, height: PREVIEW, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Shuffle size={18} /></span>
                : <Preview preset={m} />}
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                {on && <ChosenMark inline />}
                {label(m)}
              </span>
            </button>
          );
        })}
      </div>
      <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('settings.notifications.chubiBandHint')}</span>
    </div>
  );
}
