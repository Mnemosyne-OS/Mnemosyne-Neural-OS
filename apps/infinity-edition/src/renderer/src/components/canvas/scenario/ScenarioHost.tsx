// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ScenarioHost — where a scenario runs on the board (doc 164 §4, lot 1).
 *
 * Mounted once by the canvas, it does two things:
 * - on an empty desktop (no window, no maximized window, no voice assistant
 *   open), a chip per shipped scenario at the top of the screen, so « Je
 *   rentre des cours » is one press away from a blank board;
 * - it listens for `SCENARIO_START_EVENT` (a constant, doc 39 §8) and runs the
 *   scenario's panel, and says so to the resting orb (`setScenarioRunning`),
 *   which steps aside while the panel holds the middle.
 * ⛔ No chip while the empty desktop's line is open (`blocked`): two panels
 * would be stacked in the middle.
 *
 * 🚨 The run lives HERE, not in the chip: the first window the scenario opens
 * makes the desktop non-empty, and the panel must survive that (the hole
 * found at the first use of the empty desktop's line, doc 113).
 * The chip sits at the top centre, BELOW the Chantier's call pill (top 12 px,
 * on the cockpit HUD layer above this one): at the pill's height it was drawn
 * under it, a hidden chip with its bottom edge showing (field, 2026-10-22).
 *
 * @module components/canvas/scenario/ScenarioHost
 */
import { Suspense, useEffect, useRef, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { glassBtn } from '../../ui/planDialogStyles';
import { builtinScenario, scenariosOfferedTo } from '../../../lib/scenarios/builtinScenarios';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { scenarioText } from '../../../lib/scenarios/scenarioModel';
import { SCENARIO_START_EVENT, setScenarioRunning, startScenario, type ScenarioStartDetail } from '../../../lib/scenarios/scenarioEvents';

const ScenarioPanel = lazyWithRetry(() => import('./ScenarioPanel'), { name: 'ScenarioPanel' });

interface Props {
  deskIsEmpty: boolean;
  /** A maximized window, the voice assistant or the empty desktop's line owns the screen: no chip. */
  blocked: boolean;
  /** The onboarding identities; read from the profile when absent (tests pass them). */
  identities?: readonly string[];
}

export default function ScenarioHost({ deskIsEmpty, blocked, identities }: Props) {
  const { t } = useI18n();
  // null until the profile is read: no chip is offered on a guess.
  const [profileIdentities, setProfileIdentities] = useState<readonly string[] | null>(null);
  useEffect(() => {
    if (identities) return;
    let alive = true;
    withIpcTimeout(window.mnemo.profile.get(), 'profile.get')
      .then((p) => {
        const ids = (p as { identity?: unknown } | null)?.identity;
        if (alive) setProfileIdentities(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []);
      })
      .catch((err) => {
        console.error('[scenario] profile unreadable, no scenario chip offered:', err);
        if (alive) setProfileIdentities([]);
      });
    return () => { alive = false; };
  }, [identities]);
  const offered = scenariosOfferedTo(identities ?? profileIdentities ?? []);
  const [runningId, setRunningId] = useState<string | null>(null);
  const runningRef = useRef<string | null>(null);

  useEffect(() => {
    // Re-mounted with a run on (a hot reload): the orb hears it again.
    setScenarioRunning(runningRef.current !== null);
    const onStart = (e: Event) => {
      const detail = (e as CustomEvent<ScenarioStartDetail>).detail;
      if (!detail || typeof detail.id !== 'string') return;
      if (runningRef.current) { detail.outcome = 'busy'; return; }
      if (!builtinScenario(detail.id)) { detail.outcome = 'unknown-scenario'; return; }
      detail.outcome = 'started';
      runningRef.current = detail.id;
      setRunningId(detail.id);
      setScenarioRunning(true);
    };
    window.addEventListener(SCENARIO_START_EVENT, onStart);
    return () => {
      window.removeEventListener(SCENARIO_START_EVENT, onStart);
      // The host leaves with its panel: the orb must not wait for a close that never comes.
      setScenarioRunning(false);
    };
  }, []);

  const scenario = runningId ? builtinScenario(runningId) : null;
  if (scenario) {
    const close = () => { runningRef.current = null; setRunningId(null); setScenarioRunning(false); };
    return (
      <ErrorBoundary
        fallbackLabel="Scenario"
        surface="canvas:scenario-panel"
        // A crashed panel must still be closable: the run stays « busy » until it is,
        // so the crash card sits where the panel was, with a close button beside it.
        wrapFallback={(fallback) => (
          <div data-testid="scenario-crashed" style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: 'min(640px, calc(100vw - 48px))', zIndex: 9100, display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {fallback}
            <button type="button" onClick={close} style={{ ...glassBtn, alignSelf: 'flex-end' }}>{t('scenario.close')}</button>
          </div>
        )}
      >
        <Suspense fallback={null}>
          <ScenarioPanel scenario={scenario} onClose={close} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (!deskIsEmpty || blocked || offered.length === 0) return null;
  return (
    <div
      data-testid="scenario-launchers"
      style={{
        position: 'absolute', left: '50%', top: '60px', transform: 'translateX(-50%)',
        zIndex: 9100, display: 'flex', gap: '8px',
      }}
    >
      {offered.map(s => {
        const name = scenarioText(s.name, t);
        return (
          <button
            key={s.id}
            type="button"
            onClick={() => {
              const outcome = startScenario(s.id);
              if (outcome !== 'started') console.warn('[scenario] start answered', outcome, 'for', s.id);
            }}
            title={t('scenario.launch', { name })}
            style={{ ...glassBtn, gap: '8px', padding: '8px 16px', borderRadius: '999px', fontSize: '13px' }}
          >
            <GraduationCap size={16} aria-hidden />
            {name}
          </button>
        );
      })}
    </div>
  );
}
