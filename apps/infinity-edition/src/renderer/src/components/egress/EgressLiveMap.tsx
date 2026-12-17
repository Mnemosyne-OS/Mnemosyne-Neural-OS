// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EgressLiveMap — the network journal drawn as a map (doc 284 §12.4): this
 * machine in the middle, one point per host the app reached, a line to each in
 * the colour of what last went there. A host that got a request since the
 * previous read lights once; nothing moves at rest.
 *
 * Above the map, one line says where the machine stands: online with how many
 * hosts and requests, or cut since a time with what still left and what the
 * cut refused, counted on the journal (a process started before the cut keeps
 * its access, the switch's tooltip says so too).
 *
 * It reads the journal its parent holds (`useEgressJournal`), and the cut
 * through `useEgressModes`. It owns no scroll.
 *
 * @module components/egress/EgressLiveMap
 */
import { useEffect, useMemo, useRef } from 'react';
import { useI18n } from '../../i18n/useI18n';
import type { EgressJournal } from '../../hooks/useEgressJournal';
import { useEgressModes } from '../../hooks/useEgressModes';
import {
  EGRESS_TONES, buildLiveMap, cutTally, ringPoint, type LiveHost, type LiveMap,
} from '../../lib/egressLiveMap';
import type { EgressScreenData } from '../../lib/egressView';
import './egressMap.css';

type Translate = ReturnType<typeof useI18n>['t'];

const W = 480;
const H = 280;
const CX = W / 2;
const CY = H / 2;
const RX = 170;
const RY = 100;
const LABEL_MAX = 24;

function shortHost(host: string): string {
  return host.length > LABEL_MAX ? `…${host.slice(host.length - LABEL_MAX + 1)}` : host;
}

function clock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function HostPoint({ host, i, n, t }: { host: LiveHost; i: number; n: number; t: Translate }): JSX.Element {
  const p = ringPoint(i, n, CX, CY, RX, RY);
  // The label sits outside the point, on the side away from the machine.
  const anchor = p.x < CX - 8 ? 'end' : p.x > CX + 8 ? 'start' : 'middle';
  const dx = anchor === 'end' ? -9 : anchor === 'start' ? 9 : 0;
  const dy = anchor === 'middle' ? (p.y < CY ? -10 : 16) : 4;
  const title = `${host.host} · ${t(`egressMap.tone.${host.tone}`)} · ${host.requests}`;
  return (
    <g className="em-host" data-tone={host.tone} data-fresh={host.fresh || undefined} data-testid="egress-map-host">
      <title>{title}</title>
      <line className="em-edge" x1={CX} y1={CY} x2={p.x} y2={p.y} />
      {host.fresh && (
        // Keyed by the host's newest line: a new request remounts it, and the
        // light runs once more. Without motion it is not drawn at all (CSS).
        <g key={host.newestKey}>
          <line className="em-shot" x1={CX} y1={CY} x2={p.x} y2={p.y} pathLength={1} />
          <circle className="em-ping" cx={p.x} cy={p.y} r={6} />
        </g>
      )}
      <circle className="em-dot" cx={p.x} cy={p.y} r={5} />
      <text className="em-label" x={p.x + dx} y={p.y + dy} textAnchor={anchor}>{shortHost(host.host)}</text>
    </g>
  );
}

function StatusLine({ data, map, t }: { data: EgressScreenData; map: LiveMap; t: Translate }): JSX.Element {
  const { reading } = useEgressModes();
  const cut = reading.kind === 'read' && reading.modes.cut.enabled ? reading.modes.cut : null;
  if (cut && cut.changedAt) {
    const tally = cutTally(data, cut.changedAt);
    const floor = tally.complete ? '' : '≥ ';
    return (
      <p className="em-status" data-state="cut" title={t('egressMap.note')} data-testid="egress-map-status">
        <span className="em-state">{t('egressMap.cutSince', { time: clock(cut.changedAt) })}</span>
        <span className="em-count" data-zero={tally.left === 0 || undefined}>
          {t('egressMap.left', { n: `${floor}${tally.left}` })}
        </span>
        <span className="em-count" data-tone="blocked">{t('egressMap.refused', { n: `${floor}${tally.refused}` })}</span>
      </p>
    );
  }
  return (
    <p className="em-status" data-state={cut ? 'cut' : 'online'} data-testid="egress-map-status">
      <span className="em-state">{cut ? t('internetCut.badge') : t('egressMap.online')}</span>
      <span className="em-count">{t('egressMap.hosts', { n: map.hosts.length + map.hidden })}</span>
      <span className="em-count">{t('egressMap.requests', { n: map.requests })}</span>
    </p>
  );
}

export default function EgressLiveMap({ journal }: { journal: EgressJournal }) {
  const { t } = useI18n();
  const { state } = journal;
  const data = state.kind === 'ready' ? state.data : null;
  /** The keys of the previous read, null until a first one was drawn. */
  const seen = useRef<Set<string> | null>(null);
  const map = useMemo(() => (data ? buildLiveMap(data, seen.current) : null), [data]);
  useEffect(() => { if (map) seen.current = map.keys; }, [map]);
  // Another window is another set of lines: none of them is new to the person.
  useEffect(() => { if (state.kind === 'loading') seen.current = null; }, [state.kind]);

  if (state.kind === 'loading') {
    return <div className="em-view"><p className="em-status" data-testid="egress-map-loading">{t('egressMap.reading')}</p></div>;
  }
  if (state.kind === 'error') {
    return <div className="em-view"><p className="em-status" role="alert" data-tone="blocked">{t('egressMap.failed', { why: state.error })}</p></div>;
  }
  if (!data || !map) return null;

  return (
    <div className="em-view" data-testid="egress-live-map">
      <StatusLine data={data} map={map} t={t} />
      <svg
        className="em-map" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('egressMap.label')}
        preserveAspectRatio="xMidYMid meet"
      >
        {map.hosts.map((host, i) => <HostPoint key={host.host} host={host} i={i} n={map.hosts.length} t={t} />)}
        <circle className="em-machine" cx={CX} cy={CY} r={16} />
        <text className="em-machine-label" x={CX} y={CY + 32} textAnchor="middle">{t('egressMap.machine')}</text>
      </svg>
      {map.hosts.length === 0 && <p className="em-empty">{t('egressMap.empty')}</p>}
      <p className="em-legend">
        {EGRESS_TONES.map((tone) => (
          <span key={tone} className="em-key" data-tone={tone}>{t(`egressMap.tone.${tone}`)}</span>
        ))}
        {map.hidden > 0 && <span className="em-more">{t('egressMap.more', { n: map.hidden })}</span>}
      </p>
    </div>
  );
}
