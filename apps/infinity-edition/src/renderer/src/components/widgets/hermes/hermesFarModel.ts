// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * hermesFarModel — what the MnemoHermes window says from across the board.
 *
 * The cartridge's own screen is a cockpit of tabs; none of it reads at 40 %.
 * From afar the question is one: is the agent's gateway up, and can I start or
 * stop it from here. This module turns `hermes:status` into that sentence and
 * the one button it allows. No import, so the renderer bundles it for free.
 *
 * 🎭 Seven states, never a boolean:
 * - `unread`: nothing read yet, or the read failed → a dash, no button.
 * - `notInstalled`: no Hermes on this machine → no Start (it would only fail).
 * - `running` / `starting`: the gateway WE spawned is alive (answering or not
 *   yet) → Stop, since `hermes:gatewayStop` stops exactly that process.
 * - `external`: something answers on the port but the app did not start it
 *   → no Stop. Offering one would press a button that stops nothing.
 * - `stopped`: probed, nobody answers → Start.
 * - `unprobed`: installed, api_server off, so liveness cannot be measured →
 *   Start is offered, the word says « inconnu », never « arrêté ».
 *
 * @module widgets/hermes/hermesFarModel
 */

/** The slice of `hermes:status` this view reads. */
export interface HermesFarStatus {
  installed: boolean;
  apiServer: { enabled: boolean };
  gatewayRunning: boolean | null;
  gatewayProcess: { managed: boolean; startedAt: string | null; lastLine: string | null };
}

export type HermesFarState =
  | 'unread' | 'notInstalled' | 'running' | 'starting' | 'external' | 'stopped' | 'unprobed';

export interface HermesFarFigures {
  state: HermesFarState;
  /** Which single action the button performs, or none. */
  action: 'start' | 'stop' | null;
  /** Milliseconds since the app started the gateway; null when not ours or unreadable. */
  upMs: number | null;
  /** The gateway's last log line, for a process that is ours. */
  lastLine: string | null;
}

/** The package name of the MnemoHermes cartridge, as the canvas knows it. */
export const MNEMO_HERMES_PLUGIN_ID = '@mnemosyne-plugins/mnemo-hermes';

export function hermesFarFigures(status: HermesFarStatus | null, now: number): HermesFarFigures {
  if (!status) return { state: 'unread', action: null, upMs: null, lastLine: null };
  if (!status.installed) return { state: 'notInstalled', action: null, upMs: null, lastLine: null };

  const proc = status.gatewayProcess;
  if (proc.managed) {
    const started = proc.startedAt ? Date.parse(proc.startedAt) : NaN;
    // A future or unreadable instant is not an uptime (« depuis −2 min »).
    const upMs = Number.isFinite(started) && now >= started ? now - started : null;
    // api_server off: the process is alive and that is all we can measure.
    const state = status.gatewayRunning === false ? 'starting' : 'running';
    return { state, action: 'stop', upMs, lastLine: proc.lastLine };
  }
  if (status.gatewayRunning === true) return { state: 'external', action: null, upMs: null, lastLine: null };
  if (status.gatewayRunning === false) return { state: 'stopped', action: 'start', upMs: null, lastLine: null };
  return { state: 'unprobed', action: 'start', upMs: null, lastLine: null };
}
