// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RoutineConfirmDialog — « Lancer Mode travail ? Il ouvre Discord. » (doc 154
 * lot 5). Shown the first time a routine launches a program, and again when
 * a program is added to it; and before the app actions of a file version the
 * person has not confirmed yet (doc 154 §5.2). The click on « Lancer » is the confirmation; it
 * runs the routine and the dialog then shows what each step did.
 *
 * 🚨 The click confirms exactly the programs SHOWN. If the routine gained a
 * program while the box was open, nothing runs: the box shows the new list
 * and asks again (doc 154 §5.1).
 *
 * Cancel, ✕ and Escape run nothing. Never closed by a click outside: a
 * confirmation that a stray click dismisses is not one (doc 87 §7).
 *
 * @module settings/pages/commands/RoutineConfirmDialog
 */
import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { glassBtn, glassPrimary, planBackdrop, planIconBtn, planPanel, CHOSEN_GREEN } from '../../../ui/planDialogStyles';
import { reportSentence, refusalText, stepLabel, type ConfirmOutcome, type RoutineReport } from '../../../../lib/routineWords';

interface Props {
  name: string;
  /** The programs this run would launch for the first time, by label. */
  programs: string[];
  /** The app actions of a file version not confirmed yet (doc 154 §5.2), by label. */
  actions?: string[];
  run: () => Promise<ConfirmOutcome>;
  onClose: () => void;
}

/** The confirmation, then the report. */
export default function RoutineConfirmDialog({ name, programs: initial, actions: initialActions = [], run, onClose }: Props) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<'ask' | 'running' | 'done'>('ask');
  const [report, setReport] = useState<RoutineReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The programs ON SCREEN: the click confirms these. */
  const [programs, setPrograms] = useState(initial);
  /** The app actions ON SCREEN: the click confirms this version of the file. */
  const [actions, setActions] = useState(initialActions);
  const [changed, setChanged] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const go = async () => {
    setPhase('running');
    try {
      const r = await run();
      if (!alive.current) return;
      if (r.kind === 'reask') {
        setPrograms(r.programs);
        setActions(r.actions);
        setChanged(true);
        setPhase('ask');
        return;
      }
      if (r.kind === 'missing') setError('MISSING');
      else setReport(r.report);
    } catch (err) {
      if (!alive.current) return;
      setError(err instanceof Error ? err.message : String(err));
    }
    if (alive.current) setPhase('done');
  };

  return (
    <div style={planBackdrop}>
      <div role="dialog" aria-label={t('routines.confirmTitle', { name })} data-testid="routine-confirm" style={{ ...planPanel, width: 'min(440px, calc(100vw - 32px))', padding: 16, gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <strong style={{ flex: 1, fontSize: 14 }}>{t('routines.confirmTitle', { name })}</strong>
          <button type="button" aria-label={t('routines.close')} title={t('routines.close')} onClick={onClose} style={planIconBtn}><X size={15} /></button>
        </div>

        {phase !== 'done' && (
          <>
            {changed && <span data-testid="routine-confirm-changed" style={{ fontSize: 12, color: 'var(--accent-danger)' }}>{t('routines.confirmChanged')}</span>}
            {programs.length > 0 && <span data-testid="routine-confirm-programs" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t('routines.confirmPrograms', { programs: programs.join(', ') })}</span>}
            {actions.length > 0 && <span data-testid="routine-confirm-actions" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t('routines.confirmActions', { actions: actions.join(', ') })}</span>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" data-testid="routine-confirm-cancel" onClick={onClose} style={glassBtn}>{t('routines.cancel')}</button>
              <button type="button" data-testid="routine-confirm-go" disabled={phase === 'running'} onClick={() => void go()} style={glassPrimary}>
                {phase === 'running' ? <Loader2 size={13} className="mnemo-spin" /> : <Check size={13} />} {t('routines.confirmGo')}
              </button>
            </div>
          </>
        )}

        {phase === 'done' && (
          <div data-testid="routine-confirm-report" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {error !== null
              ? <span style={{ fontSize: 12, color: 'var(--accent-danger)' }}>{t('routines.notStarted', { name, code: error })}</span>
              : report && (
                <>
                  <span style={{ fontSize: 12 }}>{reportSentence(report, t)}</span>
                  {report.outcomes.map((o) => (
                    <span key={o.index} style={{ fontSize: 11, color: o.ok ? 'var(--text-secondary)' : 'var(--accent-danger)' }}>
                      <span style={{ color: o.ok ? CHOSEN_GREEN : 'var(--accent-danger)' }}>{o.ok ? '✓' : '✕'}</span>{' '}
                      {o.index + 1}. {stepLabel(o.step, t)}{o.already ? ` · ${t('routines.already')}` : ''}{!o.ok ? ` · ${refusalText(o.code, t, o.detail)}` : ''}
                    </span>
                  ))}
                </>
              )}
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" onClick={onClose} style={glassBtn}>{t('routines.close')}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
