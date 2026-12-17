// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MachineTasks — what this PC is for, and the pictures it asks another PC to
 * draw (doc 133 lot 6). Shown inside « Mes machines ».
 *
 * A role is declared HERE, by a press, never guessed from the hardware: this
 * PC draws for the others only if the box is ticked. A task sent to a PC that
 * is off waits, and the line says since when (Tony, 2026-10-01: « oui elle
 * attend »). A finished picture opens with the system viewer.
 */
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import { formatElapsed, type ElapsedUnits } from '../../../../lib/formatElapsed';
import { button, hint } from '../web/webStyles';
import { machineErrorKey, taskLineKey } from './machinesModel';

interface Props {
  view: P2PMachinesView;
  busy: boolean;
  run: (fn: () => Promise<{ success: boolean; error?: string } | undefined>) => Promise<void>;
}

/** How often the elapsed times on the lines are redrawn. */
const CLOCK_MS = 15_000;

export default function MachineTasks({ view, busy, run }: Props): JSX.Element {
  const { t } = useI18n();
  const [prompt, setPrompt] = useState('');
  const [target, setTarget] = useState('');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(id);
  }, []);
  const units: ElapsedUnits = { s: t('cockpit.unit.s'), m: t('cockpit.unit.m'), h: t('cockpit.unit.h'), d: t('cockpit.unit.d') };
  const drawsHere = view.roles.includes('images');
  const chosen = view.machines.some((m) => m.id === target) ? target : view.machines[0]?.id ?? '';

  const toggleImages = useCallback(() => {
    const roles = drawsHere ? view.roles.filter((r) => r !== 'images') : [...view.roles, 'images' as const];
    void run(() => window.mnemo.p2p.setMachineRoles(roles));
  }, [drawsHere, view.roles, run]);

  const send = useCallback(() => {
    const p = prompt.trim();
    if (!p || !chosen) return;
    void run(async () => {
      const r = await window.mnemo.p2p.addMachineTask(chosen, p);
      if (r?.success) setPrompt('');
      return r;
    });
  }, [prompt, chosen, run]);

  return (
    <div style={{ marginTop: 14 }} data-testid="machine-tasks">
      <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12, color: 'var(--text-primary)' }}>
        <input type="checkbox" checked={drawsHere} disabled={busy} onChange={toggleImages} data-testid="role-images" />
        <span>
          {t('agents.roleImages')}
          <span style={{ ...hint, display: 'block' }}>{t('agents.roleImagesHint')}</span>
        </span>
      </label>

      {view.machines.length > 0 && (
        <>
          <ul style={{ listStyle: 'none', padding: 0, margin: '10px 0 0' }}>
            {view.machines.map((m) => (
              <li key={m.id} style={{ ...hint }} data-testid="machine-roles">
                {m.roles === null ? t('agents.machineRolesUnknown', { label: m.label })
                  : m.roles.includes('images') ? t('agents.machineDraws', { label: m.label })
                    : t('agents.machineNoRole', { label: m.label })}
              </li>
            ))}
          </ul>
          <div style={{ marginTop: 10, fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>{t('agents.taskTitle')}</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 6, alignItems: 'center' }}>
            <select value={chosen} onChange={(e) => setTarget(e.target.value)} aria-label={t('agents.taskMachine')} style={{ fontSize: 12 }}>
              {view.machines.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
            <input
              type="text" value={prompt} maxLength={2000} placeholder={t('agents.taskPrompt')} aria-label={t('agents.taskPrompt')}
              onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
              style={{ flex: 1, fontSize: 12 }} data-testid="task-prompt"
            />
            <button type="button" disabled={busy || !prompt.trim() || !chosen} style={button} onClick={send} data-testid="task-send">
              {t('agents.taskSend')}
            </button>
          </div>
        </>
      )}

      {view.tasks.length > 0 && (
        <ul style={{ listStyle: 'none', padding: 0, margin: '10px 0 0' }} data-testid="task-list">
          {[...view.tasks].reverse().map((task) => {
            const ago = formatElapsed(now - (Date.parse(task.since) || now), units);
            const key = taskLineKey(task.state);
            const errKey = task.error ? machineErrorKey(task.error) : null;
            return (
              <li key={task.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '3px 0', fontSize: 12, color: 'var(--text-primary)' }} data-testid={`task-${task.state}`}>
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={task.prompt}>{task.prompt}</span>
                <span style={hint}>
                  {t(key, { label: task.machineLabel, ago })}
                  {task.state === 'failed' && task.error && <> {errKey ? t(errKey) : t('agents.machineFailed')} <code>{task.error}</code></>}
                </span>
                {task.state === 'done' && task.file && (
                  <button type="button" style={button} onClick={() => { const file = task.file; if (file) void run(() => window.mnemo.dialog.openInOS(file)); }}>
                    {t('agents.taskOpen')}
                  </button>
                )}
                <button type="button" disabled={busy} style={button} onClick={() => { void run(() => window.mnemo.p2p.removeMachineTask(task.id)); }} aria-label={t('agents.taskRemove')}>
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
