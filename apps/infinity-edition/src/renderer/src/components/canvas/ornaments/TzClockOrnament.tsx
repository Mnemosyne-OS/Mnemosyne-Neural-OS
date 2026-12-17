// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TzClockOrnament — a clock chip pinned to another IANA time zone, labelled
 * with the place it shows ("Tokyo", "Bureau NYC", …). When that zone's day is
 * not the local day, the short weekday is appended — the "is it already
 * tomorrow there?" answer at a glance.
 *
 * A zone the runtime cannot format renders an explicit invalid state, never a
 * clock quietly showing LOCAL time under a foreign label.
 */
import { useState, useEffect, useMemo } from 'react';
import { Globe } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { ChipFrame, type ChipControls } from './OrnamentFrame';
import AnalogClock from './AnalogClock';
import { defaultTzLabel } from './tzInfo';
import type { ClockStyle } from './useOrnaments';

export default function TzClockOrnament({ tz, label, x, y, style, controls }: {
  tz: string;
  label: string;
  x: number;
  y: number;
  style: ClockStyle;
  controls: ChipControls;
}) {
  const { t, lang } = useI18n();

  const fmts = useMemo(() => {
    try {
      return {
        time: new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit', timeZone: tz }),
        day: new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: tz }),
        localDay: new Intl.DateTimeFormat(lang, { weekday: 'short' }),
        // h23 explicitly: some ICU builds answer "24" for midnight under
        // hour12:false, and a dial does not have a 24 on it.
        parts: new Intl.DateTimeFormat('en-GB', {
          timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit',
          hour12: false, hourCycle: 'h23',
        }),
      };
    } catch (err) {
      console.warn('[ORNAMENT] time zone cannot be formatted:', tz, err);
      return null;
    }
  }, [lang, tz]);

  const [timeStr, setTimeStr] = useState(() => (fmts ? fmts.time.format(new Date()) : ''));
  const [dayStr, setDayStr] = useState('');
  /** The zone's own hands — read through Intl, never by adding an offset by hand. */
  const [hms, setHms] = useState({ h: 0, m: 0, s: 0 });

  useEffect(() => {
    if (!fmts) return;
    const tick = () => {
      const now = new Date();
      // setState with an unchanged string is a no-op render-wise, so the 1s
      // tick only repaints when the displayed minute (or day) flips.
      setTimeStr(prev => { const s = fmts.time.format(now); return prev === s ? prev : s; });
      const there = fmts.day.format(now);
      const here = fmts.localDay.format(now);
      const s = there === here ? '' : there;
      setDayStr(prev => (prev === s ? prev : s));
      if (style === 'analog') {
        const parts = fmts.parts.formatToParts(now);
        const num = (type: string) => Number(parts.find(pt => pt.type === type)?.value ?? 0);
        setHms({ h: num('hour'), m: num('minute'), s: num('second') });
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [fmts, style]);

  const shownLabel = label || defaultTzLabel(tz);

  return (
    <ChipFrame c={controls} x={x} y={y}>
      {fmts ? (
        <>
          {style === 'analog' ? (
            <AnalogClock hours={hms.h} minutes={hms.m} seconds={hms.s} size={76} />
          ) : (
            <div style={{
              fontSize: 26, fontWeight: 300, lineHeight: 1.1, letterSpacing: '0.04em',
              color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums',
            }}>
              {timeStr}
            </div>
          )}
          <div style={{
            fontSize: 11, color: 'var(--text-muted)', marginTop: 3,
            display: 'flex', alignItems: 'center', gap: 5, maxWidth: 180,
          }}>
            <Globe size={11} strokeWidth={1.6} style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {shownLabel}{dayStr ? ` · ${dayStr}` : ''}
            </span>
          </div>
        </>
      ) : (
        <div style={{ fontSize: 11, color: 'var(--text-muted)', maxWidth: 180 }}>
          {shownLabel} — {t('appearance.tzInvalid')}
        </div>
      )}
    </ChipFrame>
  );
}
