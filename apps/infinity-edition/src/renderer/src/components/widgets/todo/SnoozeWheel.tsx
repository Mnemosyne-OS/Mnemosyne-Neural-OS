// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SnoozeWheel — the "later" chip a ringing card carries next to its one-press
 * snoozes. The mouse wheel (or the arrow keys) turns its length from 5 minutes
 * to 24 hours; a click opens the picker, where the length is set on two
 * visible wheels (hours, minutes) or replaced by a date and a time — "remind
 * me tomorrow at 9:00" is not a number of minutes anyone should have to count.
 *
 * 🪤 The wheel listeners are NATIVE and non-passive: React's onWheel is passive,
 * so it cannot preventDefault, and the same notch would also scroll the page or
 * zoom the board under a pin card.
 *
 * 🪤 The picker is portalled to document.body at a fixed position: a pin card
 * lives on the transformed world plane and clips, and the rails sit high in the
 * stacking order, so the picker sits above both.
 */
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { ChevronUp, ChevronDown } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import {
  SNOOZE_WHEEL_DEFAULT, stepSnooze, formatSnooze,
  stepPickerColumn, minutesUntil, toDateTimeLocal,
} from './todoAlarm';
import { playTick } from './todoChime';

/** Above the Todo and Agenda alert rails (9690 and their neighbours). */
const PICKER_Z = 9900;
const PICKER_WIDTH = 248;

/**
 * What one notch feels like: a quiet click and a short bump of the number it
 * moved, plus a real vibration where the device has a motor (a touch screen;
 * a desktop simply ignores it). All three may be missing, none may throw.
 */
function detent(dir: number, el: HTMLElement | null) {
  playTick(dir);
  navigator.vibrate?.(6);
  el?.animate?.(
    [{ transform: `translateY(${dir > 0 ? -2 : 2}px) scale(1.08)` }, { transform: 'none' }],
    { duration: 110, easing: 'ease-out' },
  );
}

export interface SnoozeWheelProps {
  onSnooze: (minutes: number) => void;
  /** The chip's look, so it matches the buttons beside it. */
  style: CSSProperties;
}

/** Binds a non-passive wheel listener that turns `dir` (+1 up, -1 down). */
function useWheel(ref: RefObject<HTMLElement | null>, onTurn: (dir: number) => void, active = true) {
  const turn = useRef(onTurn);
  turn.current = onTurn;
  useEffect(() => {
    const el = ref.current;
    if (!el || !active) return undefined;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.deltaY === 0) return;
      turn.current(e.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [ref, active]);
}

interface ColumnProps {
  value: number;
  unit: string;
  label: string;
  testId: string;
  onTurn: (dir: number) => void;
}

/** One turning column of the picker: ▲, the value, ▼; the wheel turns it too. */
function PickerColumn({ value, unit, label, testId, onTurn }: ColumnProps) {
  const ref = useRef<HTMLDivElement>(null);
  const valueRef = useRef<HTMLDivElement>(null);
  const turn = (dir: number) => { detent(dir, valueRef.current); onTurn(dir); };
  useWheel(ref, turn);
  const arrow: CSSProperties = {
    display: 'flex', justifyContent: 'center', width: '100%',
    background: 'transparent', border: 'none', color: 'var(--text-secondary)',
    cursor: 'pointer', padding: 2,
  };
  return (
    <div
      ref={ref}
      role="spinbutton"
      aria-label={label}
      aria-valuenow={value}
      tabIndex={0}
      data-testid={testId}
      onKeyDown={e => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        turn(e.key === 'ArrowUp' ? 1 : -1);
      }}
      style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
        borderRadius: 10, padding: '2px 6px', cursor: 'ns-resize', minWidth: 58,
      }}
    >
      <button type="button" aria-label={`${label} +`} style={arrow} onClick={() => turn(1)}>
        <ChevronUp size={16} />
      </button>
      <div ref={valueRef} style={{
        fontSize: 22, fontWeight: 600, fontFamily: 'var(--font-mono)',
        fontVariantNumeric: 'tabular-nums', color: 'var(--text-primary)', lineHeight: 1.1,
      }}>
        {String(value).padStart(2, '0')}
        <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 2 }}>{unit}</span>
      </div>
      <button type="button" aria-label={`${label} −`} style={arrow} onClick={() => turn(-1)}>
        <ChevronDown size={16} />
      </button>
    </div>
  );
}

interface PickerProps {
  anchor: DOMRect;
  /** The chip that opened the picker: a press on it is its own toggle, not an outside click. */
  chipRef: RefObject<HTMLElement | null>;
  initialMinutes: number;
  onConfirm: (minutes: number) => void;
  onClose: () => void;
}

/** The open picker: a length on two wheels, or a date and a time. */
function SnoozePicker({ anchor, chipRef, initialMinutes, onConfirm, onClose }: PickerProps) {
  const { t } = useI18n();
  const panelRef = useRef<HTMLDivElement>(null);
  const [hours, setHours] = useState(Math.min(23, Math.floor(initialMinutes / 60)));
  const [mins, setMins] = useState(initialMinutes % 60 - (initialMinutes % 5));
  const [mode, setMode] = useState<'length' | 'date'>('length');
  const [date, setDate] = useState(() => toDateTimeLocal(Date.now() + initialMinutes * 60_000));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || chipRef.current?.contains(target)) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [onClose, chipRef]);

  const now = Date.now();
  const length = mode === 'length'
    ? (hours * 60 + mins > 0 ? hours * 60 + mins : null)
    : minutesUntil(new Date(date).getTime(), now);
  const ringsAt = length === null ? null : new Date(now + length * 60_000).toLocaleString([], {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });

  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - PICKER_WIDTH - 8));
  const top = Math.min(anchor.bottom + 6, window.innerHeight - 300);
  const section: CSSProperties = {
    fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.14em',
    textTransform: 'uppercase', color: 'var(--text-muted)',
  };

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={t('todo.snoozePickTitle')}
      data-testid="snooze-picker"
      onClick={e => e.stopPropagation()}
      style={{
        position: 'fixed', top, left, width: PICKER_WIDTH, zIndex: PICKER_Z,
        display: 'flex', flexDirection: 'column', gap: 10, padding: 12,
        borderRadius: 14, background: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)',
        boxShadow: '0 12px 40px rgba(0, 0, 0, 0.45)',
      }}
    >
      <div style={section}>{t('todo.snoozePickIn')}</div>
      <div
        onPointerDown={() => setMode('length')}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
          opacity: mode === 'length' ? 1 : 0.45,
        }}
      >
        <PickerColumn
          value={hours} unit={t('todo.unitShort.h')} label={t('todo.unit.hour')} testId="snooze-pick-hours"
          onTurn={dir => { setMode('length'); setHours(h => stepPickerColumn(h, 'h', dir)); }}
        />
        <PickerColumn
          value={mins} unit={t('todo.unitShort.m')} label={t('todo.unit.minute')} testId="snooze-pick-minutes"
          onTurn={dir => { setMode('length'); setMins(m => stepPickerColumn(m, 'm', dir)); }}
        />
      </div>

      <div style={section}>{t('todo.snoozePickOn')}</div>
      <input
        type="datetime-local"
        data-testid="snooze-pick-date"
        value={date}
        min={toDateTimeLocal(now)}
        onFocus={() => setMode('date')}
        onChange={e => { setMode('date'); setDate(e.target.value); }}
        style={{
          background: 'var(--bg-surface)', color: 'var(--text-primary)',
          border: `1px solid ${mode === 'date' ? 'var(--accent)' : 'var(--border-subtle)'}`,
          borderRadius: 8, padding: '6px 8px', fontSize: 12, fontFamily: 'var(--font-mono)',
          opacity: mode === 'date' ? 1 : 0.6,
        }}
      />

      <div style={{ fontSize: 11, color: length === null ? 'var(--accent-danger)' : 'var(--text-secondary)' }}>
        {ringsAt === null ? t('todo.snoozePickPast') : t('todo.snoozePickRingsAt', { when: ringsAt })}
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
        <button
          type="button"
          onClick={onClose}
          style={{
            background: 'transparent', border: '1px solid var(--border-subtle)',
            color: 'var(--text-secondary)', fontSize: 11, padding: '5px 10px',
            borderRadius: 7, cursor: 'pointer',
          }}
        >
          {t('todo.snoozePickCancel')}
        </button>
        <button
          type="button"
          data-testid="snooze-pick-confirm"
          disabled={length === null}
          onClick={() => { if (length !== null) onConfirm(length); }}
          style={{
            background: 'transparent', border: '1px solid var(--accent)',
            color: 'var(--accent)', fontSize: 11, fontWeight: 600, padding: '5px 12px',
            borderRadius: 7, cursor: length === null ? 'not-allowed' : 'pointer',
            opacity: length === null ? 0.5 : 1,
          }}
        >
          {t('todo.snoozePickConfirm')}
        </button>
      </div>
    </div>,
    document.body,
  );
}

export default function SnoozeWheel({ onSnooze, style }: SnoozeWheelProps) {
  const { t } = useI18n();
  const [minutes, setMinutes] = useState(SNOOZE_WHEEL_DEFAULT);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  const turnChip = (dir: number) => { detent(dir, ref.current); setMinutes(m => stepSnooze(m, dir)); };
  useWheel(ref, turnChip);

  const label = `+${formatSnooze(minutes, { h: t('todo.unitShort.h'), m: t('todo.unitShort.m') })}`;
  const at = new Date(Date.now() + minutes * 60_000)
    .toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return (
    <>
      <button
        ref={ref}
        type="button"
        data-testid="snooze-wheel"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={anchor !== null}
        title={t('todo.snoozeWheelHint', { time: at })}
        onClick={e => {
          e.stopPropagation();
          // Read now: React clears currentTarget before a deferred updater runs.
          const rect = e.currentTarget.getBoundingClientRect();
          setAnchor(prev => (prev ? null : rect));
        }}
        onKeyDown={e => {
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
          e.preventDefault();
          turnChip(e.key === 'ArrowUp' ? 1 : -1);
        }}
        style={{
          ...style,
          borderStyle: 'dashed',
          cursor: 'pointer',
          fontVariantNumeric: 'tabular-nums',
          minWidth: 52,
        }}
      >
        {label}<span aria-hidden="true" style={{ marginLeft: 3, opacity: 0.6 }}>▾</span>
      </button>
      {anchor && (
        <SnoozePicker
          anchor={anchor}
          chipRef={ref}
          initialMinutes={minutes}
          onClose={() => setAnchor(null)}
          onConfirm={m => { setAnchor(null); onSnooze(m); }}
        />
      )}
    </>
  );
}
