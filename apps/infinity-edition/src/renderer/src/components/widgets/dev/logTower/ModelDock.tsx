// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ModelDock — the engines held in memory, plugged into the main process.
 *
 * Every local model, voice, reader or image engine the app holds right now is
 * one chip beside the main process, tied to it by a link: the main process is
 * what loads them, feeds them and drops them. Three things move here, each for
 * something that is true:
 *   - an engine read for the first time since the last list comes to connect:
 *     its chip slides in and its link is drawn, once;
 *   - an engine that left the list withdraws its link and fades, once;
 *   - an engine at work runs dashes along its link, towards the process
 *     (the map draws them with every other running dash: FlowLayers).
 *
 * ⛔ A list nobody could read is ONE dashed chip wearing a dash, never an empty
 * dock: no chip at all is what « nothing in memory » looks like.
 *
 * A chip says which engine it is without a hover: its short code (LLM, STT,
 * OCR), a bolt when it runs on a graphics card, its glyph when the flank has
 * room, and the model it runs when there is more. Four panels side by side
 * leave about 65 px a chip: the code is what has to fit. The whole sentence is
 * its accessible name.
 *
 * @module components/widgets/dev/logTower/ModelDock
 */
import type { CSSProperties } from 'react';
import { Cloud, Network, Zap, type LucideIcon } from 'lucide-react';
import { totalBytes } from '../../../../lib/diagnosticsFormat';
import {
  KIND_LAN, dockShown, isRemoteKind, onGraphicsCard, slotLink,
  type DockBox, type DockEntry, type DockLayout, type DockSlot, type MapEngine,
} from '../../../../lib/logTower/liveMap';
import { isKnownRuntimeKind, runtimeFamilyIcon } from '../runtimeKindIcon';
import type { Translate } from './towerTypes';

interface ModelDockProps {
  entries: ReadonlyArray<DockEntry<MapEngine>>;
  /** Why the list is not drawn (nobody could read it), or null when it was read. */
  unread: string | null;
  /** The box the chips were placed against: the main process, where every link ends. */
  box: DockBox;
  layout: DockLayout;
  /** The map's height, for the layer the links are drawn on. */
  height: number;
  t: Translate;
}

/** The engine in one sentence: what it is, what it runs, on what, its weight, and whether it works. */
function describe(rt: MapEngine, t: Translate): string {
  return [
    // A remote model has its own name; a kind main sends before this build
    // learns it is named by its own id.
    isRemoteKind(rt.kind) ? t(`devLogs.map.remote.${rt.kind}`)
      : isKnownRuntimeKind(rt.kind) ? t(`devDiagnostics.runtime.kind.${rt.kind}`) : rt.kind,
    rt.detail,
    rt.device,
    // A weight nobody measured is left out: « — » inside a sentence says nothing.
    rt.approxBytes === null ? null : totalBytes(rt.approxBytes),
    rt.busy ? t('devDiagnostics.runtime.inUse') : null,
  ].filter(part => part !== null && part !== '').join(' · ');
}

/** The glyph of a chip: a remote model wears its own, an engine its family's. */
function glyphOf(kind: string): LucideIcon {
  if (isRemoteKind(kind)) return kind === KIND_LAN ? Network : Cloud;
  return runtimeFamilyIcon(kind);
}

/** The short code of a chip: three or four capitals, the same in every language. */
function codeOf(kind: string, t: Translate): string {
  return isRemoteKind(kind) || isKnownRuntimeKind(kind) ? t(`devLogs.model.${kind}`) : kind;
}

/**
 * The chips and their links, placed by `layout` against `box`. It refuses to
 * draw an engine while `unread` says the list was not read: one dashed chip
 * then stands for « nobody knows ».
 */
export default function ModelDock({ entries, unread, box, layout, height, t }: ModelDockProps) {
  const { slots, more, room, mode } = layout;
  const { width } = box;
  // With more engines than sockets, the last socket stands for the rest.
  const shown = dockShown(entries, layout);

  const at = (slot: DockSlot): CSSProperties => (slot.flank === 1
    ? { left: slot.edge, top: slot.y, maxWidth: room }
    : { right: width - slot.edge, top: slot.y, maxWidth: room });
  const link = (slot: DockSlot) => slotLink(slot, box);
  const flankOf = (slot: DockSlot) => (slot.flank === 1 ? 'right' : 'left');

  const first = slots[0];
  const last = slots[slots.length - 1];


  return (
    <>
      <svg className="lt-map-edges" viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden="true">
        {unread !== null && first && <path className="lt-link" data-unread d={link(first)} />}
        {unread === null && shown.map((entry, i) => {
          const slot = slots[i];
          if (!slot) return null;
          const { runtime: rt, phase } = entry;
          return (
            // pathLength makes the link one unit long, whatever its shape: an
            // arrival draws it from 0 to 1 (logTower.css, lt-draw).
            <path
              key={rt.id}
              className="lt-link" pathLength={1} d={link(slot)}
              data-busy={rt.busy || undefined} data-phase={phase === 'on' ? undefined : phase}
            />
          );
        })}
        {unread === null && more > 0 && last && <path className="lt-link" d={link(last)} />}
      </svg>

      {unread !== null && first && (
        <div
          className="lt-model" data-unread data-flank={flankOf(first)} style={at(first)}
          role="img" aria-label={unread} title={unread}
        >
          —
        </div>
      )}
      {unread === null && shown.map((entry, i) => {
        const slot = slots[i];
        if (!slot) return null;
        const { runtime: rt, phase } = entry;
        // The graphics-card twin of an engine wears that engine's glyph: the
        // bolt after its code is what says « on the card », once.
        const Icon = glyphOf(rt.kind);
        const label = describe(rt, t);
        return (
          <div
            key={rt.id}
            className="lt-model"
            data-kind={rt.kind}
            data-flank={flankOf(slot)}
            data-busy={rt.busy || undefined}
            data-phase={phase === 'on' ? undefined : phase}
            style={at(slot)}
            role="img" aria-label={label} title={label}
          >
            {mode !== 'code' && <Icon size={14} strokeWidth={1.8} aria-hidden="true" />}
            <span className="lt-model-code">{codeOf(rt.kind, t)}</span>
            {/* A remote model runs on nobody's graphics card here. */}
            {!isRemoteKind(rt.kind) && onGraphicsCard(rt.kind, rt.device) && <Zap className="lt-model-gpu" size={11} strokeWidth={2.2} aria-hidden="true" />}
            {mode === 'detail' && rt.detail && <span className="lt-model-detail">{rt.detail}</span>}
          </div>
        );
      })}
      {unread === null && more > 0 && last && (
        <div
          className="lt-model" data-more data-flank={flankOf(last)} style={at(last)}
          role="img" aria-label={t('devLogs.map.more', { n: more })} title={t('devLogs.map.more', { n: more })}
        >
          +{more}
        </div>
      )}
    </>
  );
}
