// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AppointmentPlanDialog — the follow-up appointments a meeting decided, in
 * front of the human BEFORE any of them exists (doc 153 §5).
 *
 * The sibling of the To-do's TaskPlanDialog: fix a title or a time, drop one,
 * and the one button that writes names the count. « Aussi dans Google Agenda »
 * is a box the person ticks — the outward write is their click, and the box is
 * offered only when the Google sign-in can write to the calendar (otherwise it
 * says why it is off).
 *
 * 🚨 Nothing is written here; `onFile` is the caller's. A partial outcome (Google
 * refused one, the local file refused all) keeps the dialog OPEN with what
 * happened on screen — a dialog that vanished on a failed write would be the
 * failure with an animation.
 *
 * @module widgets/recorder/AppointmentPlanDialog
 */
import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarPlus, Trash2, X } from 'lucide-react';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { fromLocalInputValue, toLocalInputValue } from '../agenda/agendaDateInput';
import type { AppointmentDraft } from './meetingPlan';
import type { FileReport } from './meetingAppointments';
import { planBackdrop, planField as field, planIconBtn as iconBtn, planPanel } from '../../ui/planDialogStyles';

export interface AppointmentPlanDialogProps {
  drafts: readonly AppointmentDraft[];
  /** Answers given by the model that could not be placed in time. */
  refused: number;
  /** Appointments past the cap, never read (said, never dropped in silence). */
  overflow?: number;
  /** null = still asking; false = the reason is in `googleOffReason`. */
  canGoogle: boolean | null;
  googleOffReason: string | null;
  onFile: (items: AppointmentDraft[], alsoGoogle: boolean) => Promise<FileReport>;
  onClose: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  lang: string;
}

/** `YYYY-MM-DD` of a local day, for a date input. */
function dayInput(at: number): string {
  return toLocalInputValue(at).slice(0, 10);
}

export default function AppointmentPlanDialog({
  drafts, refused, overflow = 0, canGoogle, googleOffReason, onFile, onClose, t, lang,
}: AppointmentPlanDialogProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [items, setItems] = useState<AppointmentDraft[]>(() => drafts.map(d => ({ ...d })));
  const [alsoGoogle, setAlsoGoogle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<FileReport | null>(null);

  useDismissOnOutside(!busy, onClose, [panelRef]);

  const valid = useMemo(() => items.filter(i => i.title.trim() && Number.isFinite(i.startAt)), [items]);
  const ready = valid.length > 0 && !busy;

  const patch = (i: number, p: Partial<AppointmentDraft>) =>
    setItems(prev => prev.map((x, j) => (j === i ? { ...x, ...p } : x)));

  const setWhen = (i: number, value: string, allDay: boolean) => {
    const at = allDay ? fromLocalInputValue(`${value}T00:00`) : fromLocalInputValue(value);
    if (at === null) return;
    const cur = items[i];
    if (!cur) return;
    // The length is kept when the start moves.
    const len = cur.endAt !== undefined ? cur.endAt - cur.startAt : null;
    patch(i, { startAt: at, ...(len !== null ? { endAt: at + len } : {}) });
  };

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!ready) return;
    setBusy(true);
    setReport(null);
    try {
      const result = await onFile(valid.map(v => ({ ...v, title: v.title.trim() })), alsoGoogle && canGoogle === true);
      if (!result.localError && result.googleFailed.length === 0) { onClose(); return; }
      setReport(result);
    } catch (err) {
      // fileAppointments never throws; a caller that does is still said, never a frozen button.
      console.error('[AppointmentPlanDialog] filing failed:', err);
      setReport({ added: 0, inGoogle: 0, googleFailed: [], localError: err instanceof Error ? err.message : 'WRITE_FAILED' });
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      data-testid="appointment-plan-backdrop"
      onPointerDown={e => e.stopPropagation()}
      style={planBackdrop}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-label={t('recorder.followUp.apptTitle')}
        data-testid="appointment-plan-dialog"
        style={planPanel}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 20px 10px' }}>
          <span style={{ display: 'flex', color: 'var(--accent)' }}><CalendarPlus size={18} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{t('recorder.followUp.apptTitle')}</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{t('recorder.followUp.apptSubtitle')}</div>
          </div>
          <button type="button" onClick={onClose} title={t('recorder.followUp.cancel')} aria-label={t('recorder.followUp.cancel')} style={iconBtn}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '4px 20px 8px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {items.length === 0 && (
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t('recorder.followUp.apptNone')}</div>
            )}
            {items.map((item, i) => (
              <div key={i} data-testid="appointment-plan-item" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    value={item.title}
                    onChange={e => patch(i, { title: e.target.value })}
                    aria-label={t('recorder.followUp.apptName')}
                    data-testid="appointment-plan-title"
                    style={field}
                  />
                  <button
                    type="button"
                    onClick={() => setItems(prev => prev.filter((_, j) => j !== i))}
                    title={t('recorder.followUp.remove')}
                    aria-label={t('recorder.followUp.remove')}
                    style={iconBtn}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                <input
                  type={item.allDay ? 'date' : 'datetime-local'}
                  value={item.allDay ? dayInput(item.startAt) : toLocalInputValue(item.startAt)}
                  onChange={e => setWhen(i, e.target.value, item.allDay)}
                  aria-label={t('recorder.followUp.apptWhen')}
                  style={{ ...field, flex: 'none', width: 220 }}
                />
                <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                  {new Date(item.startAt).toLocaleString(lang, item.allDay
                    ? { weekday: 'long', day: 'numeric', month: 'long' }
                    : { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}
                  {item.location ? ` · ${item.location}` : ''}
                </div>
              </div>
            ))}
            {refused > 0 && (
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('recorder.followUp.apptRefused', { count: refused })}</div>
            )}
            {overflow > 0 && (
              <div data-testid="appointment-plan-overflow" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {t('recorder.followUp.apptOverflow', { count: overflow })}
              </div>
            )}
          </div>

          <div style={{ padding: '10px 20px 16px', borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: canGoogle ? 'var(--text-primary)' : 'var(--text-muted)' }}>
              <input
                type="checkbox"
                data-testid="appointment-plan-google"
                checked={alsoGoogle && canGoogle === true}
                disabled={canGoogle !== true || busy}
                onChange={e => setAlsoGoogle(e.target.checked)}
              />
              {t('recorder.followUp.alsoGoogle')}
            </label>
            {canGoogle === false && googleOffReason && (
              <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{googleOffReason}</div>
            )}
            {report && (
              <div role="alert" data-testid="appointment-plan-report" style={{ fontSize: 11, lineHeight: 1.5, color: 'var(--accent-danger)' }}>
                {report.localError
                  ? t('recorder.followUp.localFailed', { code: report.localError })
                  : t('recorder.followUp.filed', { count: report.added })}
                {report.inGoogle > 0 && report.localError && <div>{t('recorder.followUp.inGoogleOnly', { count: report.inGoogle })}</div>}
                {report.googleFailed.map((f, i) => (
                  <div key={i}>{t('recorder.followUp.googleFailed', { title: f.title, code: f.code })}</div>
                ))}
              </div>
            )}
            {/* 🚨 Once something was filed, the only way on is to close: a second
                press would file the same appointments a second time. */}
            {report ? (
              <button type="button" data-testid="appointment-plan-close" onClick={onClose} style={{
                background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
                fontSize: 11, padding: '10px 14px', borderRadius: 9, cursor: 'pointer',
              }}>
                {t('recorder.followUp.close')}
              </button>
            ) : (
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="submit"
                disabled={!ready}
                data-testid="appointment-plan-file"
                style={{
                  flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                  padding: '10px 14px', borderRadius: 9,
                  background: ready ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'transparent',
                  border: `1px solid ${ready ? 'var(--accent)' : 'var(--border-subtle)'}`,
                  color: ready ? 'var(--accent)' : 'var(--text-muted)', fontSize: 11, fontWeight: 700,
                  cursor: ready ? 'pointer' : 'default',
                }}
              >
                <CalendarPlus size={13} />
                {t('recorder.followUp.file', { count: valid.length })}
              </button>
              <button type="button" onClick={onClose} style={{
                background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
                fontSize: 11, padding: '10px 14px', borderRadius: 9, cursor: 'pointer',
              }}>
                {t('recorder.followUp.cancel')}
              </button>
            </div>
            )}
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

