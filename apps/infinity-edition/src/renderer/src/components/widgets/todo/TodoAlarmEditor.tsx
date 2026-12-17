// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoAlarmEditor — the popover where a reminder is set: how often, what it
 * sounds like, and when the next one lands.
 *
 * 🚨 THE SOUND BLOCK ONLY EXISTS WHILE THE SOUND IS ON. A ring picker and a
 * volume slider under a switch reading "sound off" is the panel contradicting
 * itself — the same failure as a countdown under a disabled alarm, one section
 * below.
 *
 * 🪤 A CHIP PREVIEWS ONE FIGURE, THE PLAY BUTTON PLAYS THE WHOLE RING. Browsing
 * five sounds must not fire five twenty-second klaxons; judging whether one
 * carries across a room needs exactly that. The play button says STOP while it
 * runs, and closing the panel stops it.
 *
 * It portals to the body. The widget lives inside the canvas world plane, which
 * is translated and scaled; a transformed ancestor becomes the containing block
 * of its fixed children, so a popover rendered in place would be positioned
 * against the plane and grow with the zoom (the same reason OrnamentMenu
 * portals — this is not a new lesson, it is the same one).
 *
 * 🚨 CHANGING THE CADENCE RE-ARMS IT. Switching "every 4 hours" to "every 5
 * minutes" keeps the old anchor otherwise, and with four hours already elapsed
 * the new setting fires the instant it is saved. The person would read that as
 * the app being broken, and they would be describing it accurately.
 *
 * 🚨 THE NEXT-RING LINE IS A REAL TIME OR A DASH. While the alarm is off there
 * is no next ring — printing "in 5m" under a switch that is off would be the
 * panel contradicting itself.
 */
import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Bell, BellOff, Volume2, VolumeX, Trash2, Play, Square } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import {
  ALARM_PRESETS, makeAlarm, rearm, nextRingAt, formatDelay,
} from './todoAlarm';
import { playRing, stopRing, ringPlan, planSeconds } from './todoChime';
import { readToneDefaults, writeToneDefaults } from './todoRingPrefs';
import {
  clampEvery, EVERY_MIN, EVERY_MAX, RING_IDS, RING_SECONDS_PRESETS, normalizeTone,
  type AlarmUnit, type Task, type RingTone,
} from './todoShared';

const PANEL_W = 268;
const VIEWPORT_MARGIN = 8;
/** Enough to keep the first paint on screen; the real height wins right after. */
const PANEL_H_ESTIMATE = 520;

const UNITS: AlarmUnit[] = ['minute', 'hour', 'day', 'week'];

export interface TodoAlarmEditorProps {
  task: Task;
  /** Screen point to anchor to — the button that opened it. */
  anchor: { x: number; y: number };
  /**
   * The control that opened this, counted as INSIDE by the dismiss rule.
   *
   * 🪤 Without it the bell cannot close what it opens: the press closes the
   * panel, and the click that completes the same gesture opens it again.
   */
  trigger?: HTMLElement | null;
  onChange: (alarm: import('./todoShared').TaskAlarm | null) => void;
  onClose: () => void;
}

export default function TodoAlarmEditor({ task, anchor, trigger, onChange, onClose }: TodoAlarmEditorProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement | null>(null);
  const [customEvery, setCustomEvery] = useState(() => String(task.alarm?.every ?? 30));
  const [customUnit, setCustomUnit] = useState<AlarmUnit>(() => task.alarm?.unit ?? 'minute');
  const [pos, setPos] = useState(() => ({
    left: Math.min(anchor.x, Math.max(VIEWPORT_MARGIN, window.innerWidth - PANEL_W - VIEWPORT_MARGIN)),
    top: Math.min(anchor.y, Math.max(VIEWPORT_MARGIN, window.innerHeight - PANEL_H_ESTIMATE - VIEWPORT_MARGIN)),
  }));

  // A plain object standing in for a ref — the element is owned by the row, not
  // rendered here, so there is nothing to attach a real ref to.
  const triggerRef = useMemo(() => ({ current: trigger ?? null }), [trigger]);
  useDismissOnOutside(true, onClose, [ref, triggerRef]);

  /**
   * The full-length preview: playing / not playing.
   *
   * 🚨 The button says STOP while it runs, and closing the panel stops it. A
   * twenty-second ring you cannot call off is exactly the thing this panel was
   * opened to prevent.
   */
  const [previewing, setPreviewing] = useState(false);
  const previewTimer = useRef<number | null>(null);

  const stopPreview = useCallback(function stopPreviewImpl() {
    if (previewTimer.current !== null) {
      window.clearTimeout(previewTimer.current);
      previewTimer.current = null;
    }
    stopRing();
    setPreviewing(false);
  }, []);

  // Leaving the panel takes the sound with it, whichever way it is left.
  useEffect(() => stopPreview, [stopPreview]);

  useEffect(function fitPanelOnScreen() {
    const el = ref.current;
    if (!el) return;
    const { height } = el.getBoundingClientRect();
    setPos(prev => {
      const top = Math.min(prev.top, Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN));
      return top === prev.top ? prev : { ...prev, top };
    });
  }, []);

  const alarm = task.alarm;
  const now = Date.now();
  const next = nextRingAt(alarm);
  /** What this reminder sounds like today. An alarm written by an older build
   *  has none of these fields, so it is read through the same repair the vault
   *  file goes through rather than being shown as blank. */
  const tone: RingTone = useMemo(
    () => normalizeTone(alarm as unknown as Record<string, unknown> | undefined),
    [alarm],
  );
  const units = {
    d: t('todo.unitShort.d'), h: t('todo.unitShort.h'),
    m: t('todo.unitShort.m'), s: t('todo.unitShort.s'),
  };

  const applyCadence = (every: number, unit: AlarmUnit) => {
    const clean = clampEvery(every);
    setCustomEvery(String(clean));
    setCustomUnit(unit);
    // rearm(), not a bare field swap — see the header note.
    onChange(alarm
      ? rearm({ ...alarm, every: clean, unit, enabled: true }, Date.now())
      // A brand new reminder starts on the sound this person last chose, not on
      // the factory one: picking a volume once is enough.
      : makeAlarm(clean, unit, Date.now(), readToneDefaults()));
  };

  /**
   * Changes what this reminder sounds like, and previews the change.
   *
   * ONE figure, not the whole ring: the preview answers "which sound is this",
   * and a twenty-second klaxon fired by a chip you were only browsing is how a
   * settings panel becomes something people avoid. The full length is what the
   * play button is for.
   */
  const setTone = (patch: Partial<RingTone>) => {
    if (!alarm) return;
    const next = { ...tone, ...patch };
    onChange({ ...alarm, ...next });
    // Remembered for the NEXT reminder. It never touches an existing one.
    writeToneDefaults(next);
    stopPreview();
    // A preview is the person asking to hear it: it plays through « do not disturb ».
    playRing({ ...next, ringSeconds: 0.5 }, 0, { gesture: true });
  };

  const chipStyle = (active: boolean): React.CSSProperties => ({
    background: active ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'var(--bg-surface)',
    border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
    color: active ? 'var(--accent)' : 'var(--text-secondary)',
    fontSize: 9.5, fontFamily: 'var(--font-mono)',
    padding: '4px 7px', borderRadius: 6, cursor: 'pointer',
  });

  const sectionLabel: React.CSSProperties = {
    fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.12em',
    color: 'var(--text-muted)',
  };

  const rowButton: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 7, width: '100%',
    padding: '6px 8px', borderRadius: 7, fontSize: 11,
    background: 'transparent', border: '1px solid var(--border-subtle)',
    color: 'var(--text-secondary)', cursor: 'pointer', textAlign: 'left',
  };

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={t('todo.alarmTitle')}
      onPointerDown={e => e.stopPropagation()}
      style={{
        position: 'fixed', left: pos.left, top: pos.top, width: PANEL_W,
        zIndex: 10_000,
        display: 'flex', flexDirection: 'column', gap: 8,
        padding: 10, borderRadius: 12,
        background: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)',
        boxShadow: 'var(--shadow-widget)',
      }}
    >
      <div>
        <div style={{
          fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.14em',
          textTransform: 'uppercase', color: 'var(--text-muted)',
        }}>
          {t('todo.alarmTitle')}
        </div>
        <div
          title={task.text}
          style={{
            marginTop: 3, fontSize: 11, color: 'var(--text-primary)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}
        >
          {task.text}
        </div>
      </div>

      {/* Cadence presets */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {ALARM_PRESETS.map(p => {
          const active = !!alarm && alarm.every === p.every && alarm.unit === p.unit;
          return (
            <button
              key={`${p.every}-${p.unit}`}
              type="button"
              onClick={() => applyCadence(p.every, p.unit)}
              style={chipStyle(active)}
            >
              {p.every}{t(`todo.unitShort.${p.unit === 'minute' ? 'm' : p.unit === 'hour' ? 'h' : p.unit === 'day' ? 'd' : 'w'}`)}
            </button>
          );
        })}
      </div>

      {/* Custom cadence */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
        <span style={{ fontSize: 9.5, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
          {t('todo.alarmEveryLabel').toUpperCase()}
        </span>
        <input
          type="number"
          min={EVERY_MIN}
          max={EVERY_MAX}
          value={customEvery}
          onChange={e => setCustomEvery(e.target.value)}
          aria-label={t('todo.alarmEveryLabel')}
          style={{
            width: 52, background: 'var(--bg-input)',
            border: '1px solid var(--border-subtle)', borderRadius: 5,
            padding: '4px 6px', fontSize: 11, color: 'var(--text-primary)', outline: 'none',
          }}
        />
        <select
          value={customUnit}
          onChange={e => setCustomUnit(e.target.value as AlarmUnit)}
          aria-label={t('todo.alarmUnitLabel')}
          style={{
            flex: 1, background: 'var(--bg-input)',
            border: '1px solid var(--border-subtle)', borderRadius: 5,
            padding: '4px 6px', fontSize: 11, color: 'var(--text-primary)', outline: 'none',
          }}
        >
          {UNITS.map(u => (
            <option key={u} value={u}>{t(`todo.unit.${u}`)}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => applyCadence(Number(customEvery), customUnit)}
          style={{ ...chipStyle(false), padding: '5px 9px' }}
        >
          {t('todo.alarmSet').toUpperCase()}
        </button>
      </div>

      {alarm && (
        <>
          {/* The honest readout */}
          <div style={{
            fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)',
            fontVariantNumeric: 'tabular-nums',
          }}>
            {next === null
              ? t('todo.alarmNextNone')
              : t('todo.alarmNext', {
                delay: formatDelay(Math.max(0, next - now), units),
                time: new Date(next).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              })}
          </div>

          <button
            type="button"
            onClick={() => onChange({ ...alarm, enabled: !alarm.enabled })}
            aria-pressed={alarm.enabled}
            style={{ ...rowButton, color: alarm.enabled ? 'var(--accent)' : 'var(--text-muted)' }}
          >
            {alarm.enabled ? <Bell size={13} /> : <BellOff size={13} />}
            {alarm.enabled ? t('todo.alarmEnabled') : t('todo.alarmDisabled')}
          </button>

          <button
            type="button"
            onClick={() => onChange({ ...alarm, sound: !alarm.sound })}
            aria-pressed={alarm.sound}
            style={{ ...rowButton, color: alarm.sound ? 'var(--text-secondary)' : 'var(--text-muted)' }}
          >
            {alarm.sound ? <Volume2 size={13} /> : <VolumeX size={13} />}
            {alarm.sound ? t('todo.alarmSoundOn') : t('todo.alarmSoundOff')}
          </button>

          {/*
            What it sounds like. Only while the sound is ON: a volume slider
            under a switch that says "sound off" is the panel contradicting
            itself, the same way a countdown under a disabled alarm would.
          */}
          {alarm.sound && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div style={sectionLabel}>{t('todo.ringLabel').toUpperCase()}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {RING_IDS.map(id => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTone({ ring: id })}
                    aria-pressed={tone.ring === id}
                    style={chipStyle(tone.ring === id)}
                  >
                    {t(`todo.ringName.${id}`)}
                  </button>
                ))}
              </div>

              <div style={sectionLabel}>{t('todo.ringLengthLabel').toUpperCase()}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {RING_SECONDS_PRESETS.map(sec => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setTone({ ringSeconds: sec })}
                    aria-pressed={tone.ringSeconds === sec}
                    style={chipStyle(tone.ringSeconds === sec)}
                  >
                    {sec}{t('todo.unitShort.s')}
                  </button>
                ))}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <span style={{ ...sectionLabel, flexShrink: 0 }}>
                  {t('todo.ringVolumeLabel').toUpperCase()}
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(tone.volume * 100)}
                  aria-label={t('todo.ringVolumeLabel')}
                  // Dragging writes the value; the sound plays when the hand is
                  // off it. A preview on every step of the drag would be a
                  // machine gun.
                  onChange={e => {
                    if (!alarm) return;
                    const v = Number(e.target.value) / 100;
                    const next = { ...tone, volume: v };
                    onChange({ ...alarm, ...next });
                    writeToneDefaults(next);
                  }}
                  onPointerUp={() => { stopPreview(); playRing({ ...tone, ringSeconds: 0.5 }, 0, { gesture: true }); }}
                  onKeyUp={() => { stopPreview(); playRing({ ...tone, ringSeconds: 0.5 }, 0, { gesture: true }); }}
                  style={{ flex: 1, minWidth: 0, accentColor: 'var(--accent)' }}
                />
                <span style={{
                  fontSize: 9.5, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)',
                  fontVariantNumeric: 'tabular-nums', width: 26, textAlign: 'right',
                }}>
                  {Math.round(tone.volume * 100)}
                </span>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              if (previewing) { stopPreview(); return; }
              // The REAL ring, at its real length — the only way to judge
              // whether it is loud enough for the room it has to cross.
              if (!playRing(tone, 0, { gesture: true })) return;
              setPreviewing(true);
              previewTimer.current = window.setTimeout(
                () => { previewTimer.current = null; setPreviewing(false); },
                Math.ceil(planSeconds(ringPlan(tone)) * 1000) + 120,
              );
            }}
            style={rowButton}
          >
            {previewing ? <Square size={13} /> : <Play size={13} />}
            {previewing ? t('todo.alarmTestStop') : t('todo.alarmTest')}
          </button>

          <button
            type="button"
            onClick={() => { onChange(null); onClose(); }}
            style={{ ...rowButton, color: 'var(--accent-danger)', borderColor: 'var(--accent-danger-border)' }}
          >
            <Trash2 size={13} />
            {t('todo.alarmRemove')}
          </button>
        </>
      )}
    </div>,
    document.body,
  );
}
