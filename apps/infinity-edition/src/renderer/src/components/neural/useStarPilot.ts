// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useStarPilot — the keyboard, the loop and the refs of the constellation's
 * pilot (starPilot holds the maths and the drawing).
 *
 * Keys, only while the map has the pointer's attention and the key is not
 * meant for a text field:
 *   arrows / WASD (ZQSD on AZERTY, by physical key) — steer, Shift = faster
 *   1 … 9  — fly to an island (numbered on the map while piloting)
 *   Tab    — follow the strongest cord from the locked star; Shift+Tab goes back
 *   Enter  — open the locked star
 *   Escape — leave the arcade, then put the ship away (unless Escape is
 *            bringing the chrome back)
 *   Space  — fire, in the arcade mode (arcadeGame; fictional destruction)
 *
 * The camera follows the ship only while something moves. A pan or a zoom with
 * the mouse is never fought: the loop sleeps as soon as the ship is still and
 * the camera has caught up, and a ship left off-screen is brought to the centre
 * by the next key.
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { GraphLink, GraphNode } from './neuralTypes';
import type { ProjectedNode } from './canvasGraphTypes';
import { vaultLabelSpots, type PilotOverlay } from './neuralGraphFrame';
import {
  createPilot, thrustOf, stepPilot, followCamera, nearestStar, islandTargets, cordNeighbours,
  minimapRect, minimapShown, minimapToWorld, toView, fromView, MinimapPainter, PILOT, STEER_CODES,
  MAX_ISLAND_KEYS, VIEW_MODES, chaseProjector, flatProjector, stepChase, chaseInputOf,
  altitudeOf, islandAltitude, CHASE, CHASE_CODES,
  type Camera, type Projector, type ViewMode, type PilotState, type MinimapFit,
} from './starPilot';
import {
  createArcade, resetRound, fire, insertCoin, stepArcade, pointsFor, SHIPS, SHIP_IDS, type ArcadeLabels, type ShipId, type ArcadeState,
} from './arcadeGame';
import { DEFAULT_DIFFICULTY, isDifficulty, type DifficultyId } from './arcadeDifficulty';
import { stepCombat, dropBomb, clearFlying, weaponAt } from './arcadeCombat';
import { readTable, writeTable, insertEntry, entryKey, nameOf, type EntryState } from './arcadeScores';
import { getSpineColor } from '../../lib/spineColors';
import { assignColours, colourIn, createPalette } from './arcadeColours';
import { useEmbedPause } from './useEmbedPause';
import { useChaseMouse } from './useChaseMouse';
import { createArcadeSound, DEFAULT_VOLUME_STEP, VOLUME_STEPS, type ArcadeSound } from './arcadeSound';
import { bankFor } from './shipModel';

/** What the pilot needs from the map: its canvas, camera, drawn stars, links, and its state refs. */
export interface StarPilotInputs {
  /** A constellation is on screen (the 2D view, not the backdrop, data ready). */
  active: boolean;
  /** The map has the pointer's attention (NeuralGraph's `isFocused`). */
  focused: boolean;
  /** "Graph only": Escape belongs to bringing the chrome back. */
  chromeHidden: boolean;
  canvasRef: MutableRefObject<HTMLCanvasElement | null>;
  transformRef: MutableRefObject<Camera>;
  projMapRef: MutableRefObject<Map<number, { sx: number; sy: number }>>;
  drawnRef: MutableRefObject<ReadonlyArray<ProjectedNode> | null>;
  /** The DRAWN links: Tab follows a cord you can see. */
  linksRef: MutableRefObject<GraphLink[]>;
  nodeMapRef: MutableRefObject<Map<number, GraphNode>>;
  hoveredRef: MutableRefObject<number | null>;
  highlightedLinkRef: MutableRefObject<{ sourceId: number; targetId: number; age: number } | null>;
  /** The words the arcade's canvas HUD prints (the frame has no translator). */
  arcadeLabels: ArcadeLabels;
}

/** What the arcade panel shows and changes. */
export interface ArcadeView {
  on: boolean;
  ship: ShipId;
  camera: ViewMode;
  /** Sound off (shots and explosions). */
  muted: boolean;
  /** The volume, an index of VOLUME_STEPS (arcadeSound). */
  volume: number;
  /** The difficulty the next round is played at (arcadeDifficulty). */
  level: DifficultyId;
  /** The insert-coin screen is up: the choices are made there, nothing fires. */
  lobby: boolean;
  best: Record<ShipId, number>;
}

/** The arcade's choices and records, kept on this machine. */
export const ARCADE_STORAGE_KEY = 'mnemo:arcade';

/** Reads the stored choices; anything unreadable is left at its default, never guessed. */
type ArcadePrefs = Pick<ArcadeView, 'ship' | 'camera' | 'muted' | 'volume' | 'level' | 'best'>;

export function readArcadePrefs(): ArcadePrefs {
  const out: ArcadePrefs = {
    ship: 'dart', camera: 'top', muted: false, volume: DEFAULT_VOLUME_STEP, level: DEFAULT_DIFFICULTY,
    best: { dart: 0, saucer: 0, hornet: 0 },
  };
  try {
    const raw = localStorage.getItem(ARCADE_STORAGE_KEY);
    if (!raw) return out;
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (typeof v.ship === 'string' && (SHIP_IDS as readonly string[]).includes(v.ship)) out.ship = v.ship as ShipId;
    if (typeof v.camera === 'string' && (VIEW_MODES as readonly string[]).includes(v.camera)) out.camera = v.camera as ViewMode;
    // Stored before the third person existed: a boolean for the isometric view.
    else if (v.iso === true) out.camera = 'iso';
    if (typeof v.muted === 'boolean') out.muted = v.muted;
    if (typeof v.volume === 'number' && Number.isInteger(v.volume) && v.volume >= 0 && v.volume < VOLUME_STEPS.length) {
      out.volume = v.volume;
    }
    if (isDifficulty(v.level)) out.level = v.level;
    const best = v.best as Record<string, unknown> | undefined;
    for (const id of SHIP_IDS) {
      const b = best?.[id];
      if (typeof b === 'number' && Number.isFinite(b) && b >= 0) out.best[id] = Math.floor(b);
    }
  } catch (err) {
    console.warn('[arcade] could not read the stored choices:', err);
  }
  return out;
}

function writeArcadePrefs(v: Pick<ArcadePrefs, 'ship' | 'camera' | 'level' | 'best'>, muted: boolean, volume: number): void {
  try {
    localStorage.setItem(ARCADE_STORAGE_KEY, JSON.stringify({ ship: v.ship, camera: v.camera, level: v.level, muted, volume, best: v.best }));
  } catch (err) {
    console.warn('[arcade] could not save the choices (the record will not survive a reload):', err);
  }
}

/** How many stars Tab remembers, so a walk does not bounce between two. */
const TRAIL_MAX = 8;

/** True when a key press belongs to something being typed into. */
function typingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/** The arcade panel's own controls: Space there is the game's, not the button's. */
export const ARCADE_PANEL_ATTR = 'data-arcade-panel';

/**
 * True when Enter or Tab already means something where the focus is: a button
 * presses itself, a link opens, Tab walks the controls. The pilot takes those
 * two keys only from the map itself (or from nowhere in particular).
 */
function controlTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.closest('button, a[href], [role="button"], [role="menuitem"], [role="option"], [tabindex]') !== null;
}

/** Pick-up names when no translation reached the hook (tests, a first frame). */
const PICKUP_FALLBACK = {
  spread: 'SPREAD', rapid: 'RAPID', laser: 'LASER', bomb: 'BOMB +1', shield: '♥ +1', drone: 'DRONE', orb: 'ORB', homing: 'HOMING',
};

/** Gives the mouse back if this canvas holds it (the insert-coin screen needs a cursor). */
function releasePointer(canvas: HTMLCanvasElement | null): void {
  if (typeof document === 'undefined' || !canvas || document.pointerLockElement !== canvas) return;
  document.exitPointerLock();
}

/** Digit1 … Digit9 (and the numeric keypad) → 0 … 8, anything else → null. */
export function islandIndexOf(code: string): number | null {
  const m = /^(?:Digit|Numpad)([1-9])$/.exec(code);
  return m ? Number(m[1]) - 1 : null;
}

type Ref<T> = MutableRefObject<T>;
type Size = { w: number; h: number };

/** The canvas's size in pixels (0 × 0 before it exists). */
function canvasSize(canvasRef: Ref<HTMLCanvasElement | null>): Size {
  const c = canvasRef.current;
  return { w: c?.width ?? 0, h: c?.height ?? 0 };
}

/** The arcade's sound, made on first use; none while it is muted. */
function soundOf(mutedRef: Ref<boolean>, volumeRef: Ref<number>, soundRef: Ref<ArcadeSound | null>): ArcadeSound | null {
  if (mutedRef.current) return null;
  if (!soundRef.current) {
    soundRef.current = createArcadeSound();
    soundRef.current.setVolume(volumeRef.current);
  }
  return soundRef.current;
}

/** The pilot's first state: a ship put away and an arcade dressed in the stored choices. */
function createOverlay(mutedRef: Ref<boolean>, volumeRef: Ref<number>): PilotOverlay {
  const prefs = readArcadePrefs();
  mutedRef.current = prefs.muted;
  volumeRef.current = prefs.volume;
  const arcade = createArcade();
  Object.assign(arcade, { ship: prefs.ship, camera: prefs.camera, level: prefs.level, best: prefs.best, table: readTable() });
  return { state: createPilot(), minimap: new MinimapPainter(), arcade };
}

/** What the arcade panel shows of the arcade's state. */
function arcadeViewOf(a: ArcadeState, muted: boolean, volume: number): ArcadeView {
  return {
    on: a.on, ship: a.ship, camera: a.camera, muted, volume,
    level: a.level, lobby: a.phase === 'lobby', best: a.best,
  };
}

/** One sound per kind of thing that happened in the fight this frame. */
function playCombat(sound: () => ArcadeSound | null, events: ReadonlyArray<string>): void {
  if (events.length === 0) return;
  const player = sound();
  if (!player) return;
  if (events.includes('enemyShot')) player.enemyShot();
  if (events.includes('hurt')) player.hurt();
  if (events.includes('pickup') || events.includes('wave')) player.pickup();
  // The ship blowing up is the loudest thing in the game: the bomb's blast.
  if (events.includes('bomb') || events.includes('shipDown') || events.includes('bossDown')) player.bomb();
  if (events.includes('boss')) player.boss();
}

/** The frame's step in game time: one 60 Hz tick per tick elapsed, at most three. */
function frameDt(last: number, now: number): number {
  return last === 0 ? 1 : Math.min((now - last) / (1000 / 60), 3);
}

/** What one frame of the pilot reads and writes, beside the pilot itself. */
interface FrameKit {
  heldRef: Ref<Set<string>>;
  boostRef: Ref<boolean>;
  zoomTargetRef: Ref<number | null>;
  prevHeadingRef: Ref<number | null>;
  heardVortexRef: Ref<number>;
  transformRef: Ref<Camera>;
  projMapRef: Ref<Map<number, { sx: number; sy: number }>>;
  hoveredRef: Ref<number | null>;
  nodeMapRef: Ref<Map<number, GraphNode>>;
  drawnRef: Ref<ReadonlyArray<ProjectedNode> | null>;
  embedBusyRef: Ref<boolean>;
  canvasRef: Ref<HTMLCanvasElement | null>;
  size: () => Size;
  sound: () => ArcadeSound | null;
  syncView: () => void;
  save: () => void;
  playCombatSounds: (events: ReadonlyArray<string>) => void;
}

/** One frame: the ship moves, the camera follows, the nearest star locks, the arcade plays. True = keep the loop running. */
function stepFrame(k: FrameKit, pilot: PilotOverlay, dt: number, now: number): boolean {
  const s = pilot.state;
  const { w, h } = k.size();
  const cam = k.transformRef.current;
  const arcade = pilot.arcade?.on ? pilot.arcade : null;
  const chase = arcade?.camera === 'chase';
  const speed = arcade ? SHIPS[arcade.ship].speed : 1;
  const moving = moveShip(k, s, chase, cam, dt, speed);
  leanIntoTurn(s, chase, dt, k.prevHeadingRef);
  const { next, project } = frameView(k, s, chase, cam, w, h, dt);
  const { sx, sy } = lockNearest(k, s, project, w, h);
  if (arcade) arcadeFrame(k, pilot, arcade, { s, project, chase, next, dt, now });
  const lag = chase ? Math.abs(s.bank) * 100 : Math.hypot(sx - w / 2, sy - h / 2);
  // The arcade keeps the loop alive: its clock, missiles and sparks move on their own.
  return !!arcade || moving || lag > 0.5 || k.zoomTargetRef.current !== null;
}

/** The ship's move this frame; true while it is still moving. */
function moveShip(k: FrameKit, s: PilotState, chase: boolean, cam: Camera, dt: number, speed: number): boolean {
  if (!chase) return stepPilot(s, thrustOf(k.heldRef.current), k.boostRef.current, dt, cam.scale, speed);
  // Third person: the keys push the ship where the nose points (the mouse
  // aims it). A flight (1-9, Tab, the minimap) flies it, altitude included,
  // until a key takes over.
  const input = chaseInputOf(k.heldRef.current);
  let moving = stepChase(s, input, k.boostRef.current, dt, speed);
  if (s.flight) moving = flyChase(s, s.flight.z, dt, speed) || moving;
  return moving;
}

/** A flight under the chase camera: over the map, and up or down to the target's altitude. */
function flyChase(s: PilotState, target: number | undefined, dt: number, speed: number): boolean {
  const moved = stepPilot(s, { ax: 0, ay: 0 }, false, dt, CHASE.scale, speed);
  if (target !== undefined) {
    const ease = 1 - Math.pow(1 - PILOT.flightEase, dt);
    // Landed on the map this frame: land on the altitude too (the ease
    // alone stops a few hundredths short when the flight ends).
    s.z = s.flight === null ? target : s.z + (target - s.z) * ease;
  }
  s.pitch *= Math.pow(0.9, dt);
  return moved;
}

/** Lean into the turn: arrows and mouse alike, eased so a flick does not snap. Flat views do not lean. */
function leanIntoTurn(s: PilotState, chase: boolean, dt: number, prevHeadingRef: Ref<number | null>): void {
  if (chase) {
    const prev = prevHeadingRef.current ?? s.heading;
    const rate = (s.heading - prev) / (dt > 0 ? dt : 1);
    s.bank += (bankFor(rate) - s.bank) * (1 - Math.pow(0.85, dt));
    prevHeadingRef.current = s.heading;
  } else {
    s.bank = 0;
    prevHeadingRef.current = null;
  }
}

/** The camera after this frame and how it projects the map. */
function frameView(k: FrameKit, s: PilotState, chase: boolean, cam: Camera, w: number, h: number, dt: number): { next: Camera; project: Projector } {
  if (chase) {
    // The chase camera IS the ship: nothing to follow.
    k.zoomTargetRef.current = null;
    return { next: cam, project: chaseProjector(s, w, h) };
  }
  const follow = 1 - Math.pow(1 - PILOT.follow, dt);
  const zoom = s.flight?.scale ?? k.zoomTargetRef.current;
  if (s.flight?.scale != null) k.zoomTargetRef.current = s.flight.scale;
  const next = followCamera(cam, s.x, s.y, w, h, follow, zoom);
  k.transformRef.current = next;
  if (k.zoomTargetRef.current !== null && Math.abs(next.scale - k.zoomTargetRef.current) < 0.002) {
    k.zoomTargetRef.current = null;
  }
  return { next, project: flatProjector(next) };
}

/** The nearest star is locked: its tooltip shows, Enter opens it. Returns where the ship is on screen. */
function lockNearest(k: FrameKit, s: PilotState, project: Projector, w: number, h: number): { sx: number; sy: number } {
  const shipAt = project(s.x, s.y, s.z);
  const sx = shipAt?.sx ?? w / 2;
  const sy = shipAt?.sy ?? h / 2;
  s.lockedId = nearestStar(k.projMapRef.current, sx, sy, PILOT.lockRadius);
  k.hoveredRef.current = s.lockedId;
  return { sx, sy };
}

/** What the arcade's frame needs of the pilot's frame. */
interface ArcadeFrame { s: PilotState; project: Projector; chase: boolean; next: Camera; dt: number; now: number }

/** The arcade's frame: the shots, the stars, the fight, their sounds, the end of a round. */
function arcadeFrame(k: FrameKit, pilot: PilotOverlay, arcade: ArcadeState, f: ArcadeFrame): void {
  const { s, project, chase, next, dt, now } = f;
  arcadeFire(k, arcade, f);
  const wasOver = arcade.phase === 'over';
  const words = arcadeWords(pilot.arcadeLabels);
  const remaining = remainingStars(k.drawnRef.current, arcade);
  const hits = stepArcade(arcade, dt, now, project, k.projMapRef.current, (id) => starLook(k.nodeMapRef.current, arcade, id), words, remaining);
  // The fight: enemies, their bullets, pick-ups (arcadeCombat).
  stepCombat(arcade, dt, now, project, s, 1 / (chase ? CHASE.scale : next.scale || 1), words);
  if (hits.length > 0 || arcade.combat.events.includes('enemyDown')) k.sound()?.explosion();
  k.playCombatSounds(arcade.combat.events);
  vortexSound(k, arcade);
  if (!wasOver && arcade.phase === 'over') {
    // The round just ended: the record (if beaten) survives a reload.
    k.save();
    k.syncView();
  }
}

/** The trigger held: a shot at the ship's rate. And the insert-coin screen coming back takes the press. */
function arcadeFire(k: FrameKit, arcade: ArcadeState, f: ArcadeFrame): void {
  const firing = k.heldRef.current.has('Space') || k.heldRef.current.has('Mouse');
  // An embedding still in flight: the round waits for it (the HUD says so).
  arcade.embedWait = k.embedBusyRef.current && arcade.phase !== 'playing';
  const wasLobby = arcade.phase === 'lobby';
  if (firing && !arcade.embedWait && fire(arcade, f.s, f.chase ? CHASE.scale : f.next.scale, f.now) > 0) {
    // The laser zaps; every other gun shoots.
    if (weaponAt(arcade.combat, f.now) === 'laser') k.sound()?.laser();
    else k.sound()?.shot();
  }
  if (!wasLobby && arcade.phase === 'lobby') {
    // The round's end gave way to the insert-coin screen: the press that
    // brought it must not also put the coin in (or fire once it is in).
    k.heldRef.current.delete('Space');
    k.heldRef.current.delete('Mouse');
    releasePointer(k.canvasRef.current);
    k.syncView();
  }
}

/** The words the arcade prints, with a fallback for each the labels do not carry. */
function arcadeWords(labels: ArcadeLabels | undefined) {
  return {
    chain: labels?.chain ?? 'CHAIN', pickup: labels?.pickup ?? PICKUP_FALLBACK, wave: labels?.wave, spine: labels?.spineWords,
    addonLost: labels?.addonLost, enraged: labels?.enraged,
  };
}

/**
 * The stars left to shoot: all of them drawn, not only those in front of
 * the camera (under the chase camera, turning away emptied the screen,
 * and an empty screen ended the round). Undefined before the first draw.
 */
function remainingStars(drawnAll: ReadonlyArray<ProjectedNode> | null, arcade: ArcadeState): number | undefined {
  if (!drawnAll) return undefined;
  let remaining = 0;
  const spines = new Set<string>();
  for (const p of drawnAll) {
    spines.add(p.n.spineType);
    if (!arcade.destroyed.has(p.n.id)) remaining++;
  }
  // A grey spine wears a colour nobody else wears (arcadeColours).
  assignColours(arcade.palette, spines, getSpineColor);
  return remaining;
}

/** How a star looks to the arcade: its weight and its colour. */
function starLook(nodeMap: Map<number, GraphNode>, arcade: ArcadeState, id: number): { degree: number; color: string } {
  const n = nodeMap.get(id);
  return { degree: n?.degree ?? 0, color: n ? colourIn(arcade.palette, n.spineType, getSpineColor) : '#ffffff' };
}

/** The vortex is heard once, when it starts. */
function vortexSound(k: FrameKit, arcade: ArcadeState): void {
  if (arcade.vortexAt === k.heardVortexRef.current) return;
  k.heardVortexRef.current = arcade.vortexAt;
  if (arcade.vortexAt > 0) k.sound()?.vortex();
}

/** The arcade's state for the panel, when there is an arcade. */
function syncArcadeView(a: ArcadeState | undefined, muted: boolean, volume: number, setArcadeView: (v: ArcadeView) => void): void {
  if (a) setArcadeView(arcadeViewOf(a, muted, volume));
}

/** The arcade's choices saved, when there is an arcade. */
function saveArcade(a: ArcadeState | undefined, muted: boolean, volume: number): void {
  if (a) writeArcadePrefs(a, muted, volume);
}

/** Shows the ship; one left off-screen (the mouse moved the map) comes to the centre. */
function engageShip(s: PilotState | undefined, transformRef: Ref<Camera>, size: () => Size, mode: () => ViewMode, setPiloting: (on: boolean) => void): void {
  if (!s) return;
  // Under the chase camera the ship is always on screen: it is where the camera is.
  if (s.active && mode() === 'chase') return;
  const cam = transformRef.current;
  const { w, h } = size();
  const sc = cam.scale > 0 ? cam.scale : 1;
  const sx = cam.x + s.x * sc, sy = cam.y + s.y * sc;
  if (!s.active || sx < 0 || sy < 0 || sx > w || sy > h) {
    s.x = (w / 2 - cam.x) / sc;
    s.y = (h / 2 - cam.y) / sc;
    s.vx = 0;
    s.vy = 0;
  }
  if (!s.active) {
    s.active = true;
    setPiloting(true);
  }
}

/** What putting the ship away resets beside the ship itself. */
interface PutAwayKit {
  rafRef: Ref<number>;
  lastRef: Ref<number>;
  heldRef: Ref<Set<string>>;
  zoomTargetRef: Ref<number | null>;
  trailRef: Ref<number[]>;
  hoveredRef: Ref<number | null>;
}

/** The ship put away: the loop stops, nothing stays held, the locked star lets go. */
function putShipAway(s: PilotState | undefined, k: PutAwayKit, setPiloting: (on: boolean) => void): void {
  if (!s) return;
  if (k.rafRef.current) cancelAnimationFrame(k.rafRef.current);
  k.rafRef.current = 0;
  k.lastRef.current = 0;
  k.heldRef.current.clear();
  k.zoomTargetRef.current = null;
  k.trailRef.current = [];
  if (s.lockedId !== null && k.hoveredRef.current === s.lockedId) k.hoveredRef.current = null;
  Object.assign(s, { active: false, flight: null, vx: 0, vy: 0, lockedId: null });
  setPiloting(false);
}

/** A flight set for the ship; false when there is no ship. */
function aimFlight(s: PilotState | undefined, x: number, y: number, scale: number | null, z?: number): boolean {
  if (!s) return false;
  s.flight = z === undefined ? { x, y, scale } : { x, y, scale, z };
  return true;
}

/**
 * Switches the ship and the camera between two views. Between from-above and
 * isometric, the same world point stays under the centre of the screen:
 * toggling the view must not throw the map somewhere else. Leaving the chase
 * camera centres the map on the ship, where the human was looking.
 */
function reprojectShip(s: PilotState | undefined, transformRef: Ref<Camera>, size: () => Size, from: ViewMode, to: ViewMode): void {
  if (from === to || !s) return;
  const { w, h } = size();
  const cam = transformRef.current;
  const sc = cam.scale > 0 ? cam.scale : 1;
  const world = fromView(s.x, s.y, from === 'iso');
  const ship = toView(world.x, world.y, to === 'iso');
  if (to !== 'chase') {
    const c = from === 'chase'
      ? ship
      : (() => {
          const centre = fromView((w / 2 - cam.x) / sc, (h / 2 - cam.y) / sc, from === 'iso');
          return toView(centre.x, centre.y, to === 'iso');
        })();
    transformRef.current = { ...cam, x: w / 2 - c.x * sc, y: h / 2 - c.y * sc };
  }
  s.x = ship.x;
  s.y = ship.y;
  s.flight = null;
  s.vx = 0;
  s.vy = 0;
  s.vz = 0;
  // The flat views have no nose up or down: a pitch left over would tilt
  // every missile out of the map.
  if (to !== 'chase') s.pitch = 0;
  if (from === 'chase' && typeof document !== 'undefined' && document.pointerLockElement) {
    document.exitPointerLock();
  }
}

/** What Tab needs to walk the cords. */
interface CordKit {
  trailRef: Ref<number[]>;
  linksRef: Ref<GraphLink[]>;
  projMapRef: Ref<Map<number, { sx: number; sy: number }>>;
  nodeMapRef: Ref<Map<number, GraphNode>>;
  highlightedLinkRef: Ref<{ sourceId: number; targetId: number; age: number } | null>;
  flyTo: (x: number, y: number, scale: number | null, z?: number) => void;
  isoNow: () => boolean;
  modeNow: () => ViewMode;
}

/** Tab: along the strongest cord not walked recently; Shift+Tab: back. False when there is nowhere to go. */
function walkCord(k: CordKit, s: PilotState | undefined, back: boolean): boolean {
  if (!s || s.lockedId === null) return false;
  const to = back ? cordBack(k.trailRef.current, s.lockedId) : cordForward(k, s.lockedId);
  const node = to !== null ? k.nodeMapRef.current.get(to) : undefined;
  if (to === null || !node) return false;
  k.highlightedLinkRef.current = { sourceId: s.lockedId, targetId: to, age: 0 };
  const v = toView(node.x, node.y, k.isoNow());
  // In the third person the star has an altitude: fly to it, not under it.
  k.flyTo(v.x, v.y, null, k.modeNow() === 'chase' ? altitudeOf(node) : undefined);
  return true;
}

/** Shift+Tab: the star walked from last (the locked one itself is dropped from the trail first). */
function cordBack(trail: number[], lockedId: number): number | null {
  if (trail.length > 0 && trail[trail.length - 1] === lockedId) trail.pop();
  return trail.pop() ?? null;
}

/** Tab: the strongest cord to a star not walked recently; the locked star joins the trail. */
function cordForward(k: CordKit, lockedId: number): number | null {
  const trail = k.trailRef.current;
  const around = cordNeighbours(lockedId, k.linksRef.current, k.projMapRef.current);
  const to = around.find((id) => !trail.includes(id)) ?? around[0] ?? null;
  if (to !== null) {
    if (trail[trail.length - 1] !== lockedId) trail.push(lockedId);
    if (trail.length > TRAIL_MAX) trail.shift();
  }
  return to;
}

/**
 * The coin: the insert-coin screen gives way to a round that starts with the
 * first shot. Under the chase camera it also captures the mouse. False when
 * no coin went in (no arcade on, or not its insert-coin screen).
 */
function coinIn(
  a: ArcadeState | undefined, held: Set<string>, sound: () => ArcadeSound | null,
  canvas: HTMLCanvasElement | null, mode: () => ViewMode,
): boolean {
  if (!a?.on || !insertCoin(a)) return false;
  held.delete('Space');
  held.delete('Mouse');
  sound()?.coin();
  if (canvas && mode() === 'chase' && document.pointerLockElement !== canvas) captureMouse(canvas);
  return true;
}

/**
 * The coin's capture of the mouse (the game aims with it), which the
 * browser allows only during a gesture: this runs from a key press or a click.
 */
function captureMouse(canvas: HTMLCanvasElement): void {
  try {
    const asked = canvas.requestPointerLock?.() as unknown;
    if (asked instanceof Promise) {
      asked.catch((err: unknown) => console.warn('[arcade] the mouse could not be captured at the coin:', err));
    }
  } catch (err) {
    console.warn('[arcade] the mouse could not be captured at the coin:', err);
  }
}

/** Where the bomb finds a star: in the current view, at its altitude under the chase camera. */
function bombTarget(nodeMap: Map<number, GraphNode>, a: ArcadeState, s: PilotState, mode: ViewMode, id: number) {
  const n = nodeMap.get(id);
  if (!n) return { degree: 0, world: { x: s.x, y: s.y, z: s.z } };
  const v = toView(n.x, n.y, mode === 'iso');
  return {
    degree: n.degree, world: { x: v.x, y: v.y, z: mode === 'chase' ? altitudeOf(n) : 0 },
    color: colourIn(a.palette, n.spineType, getSpineColor),
  };
}

/**
 * B: the bomb clears everything around the ship on screen (arcadeCombat).
 * The stars it takes are found where the frame drew them.
 */
function dropBombNow(
  pilot: PilotOverlay | null, size: () => Size, modeNow: () => ViewMode, cam: () => Camera,
  projMap: Map<number, { sx: number; sy: number }>, nodeMap: Map<number, GraphNode>,
  playCombatSounds: (events: ReadonlyArray<string>) => void, sound: () => ArcadeSound | null,
): boolean {
  const a = pilot?.arcade;
  if (!pilot || !a?.on) return false;
  const s = pilot.state;
  const { w, h } = size();
  const mode = modeNow();
  bombAt(pilot, a, s, w, h, mode, cam(), projMap, nodeMap, playCombatSounds, sound);
  return true;
}

/** The bomb itself, once there is an arcade in play to drop it in. */
function bombAt(
  pilot: PilotOverlay, a: ArcadeState, s: PilotState, w: number, h: number, mode: ViewMode, cam: Camera,
  projMap: Map<number, { sx: number; sy: number }>, nodeMap: Map<number, GraphNode>,
  playCombatSounds: (events: ReadonlyArray<string>) => void, sound: () => ArcadeSound | null,
): void {
  const project = mode === 'chase' ? chaseProjector(s, w, h) : flatProjector(cam);
  const unit = 1 / (mode === 'chase' ? CHASE.scale : cam.scale || 1);
  const words = arcadeWords(pilot.arcadeLabels);
  const cleared = dropBomb(a, performance.now(), project, s, unit, projMap, (id) => bombTarget(nodeMap, a, s, mode, id), pointsFor, words);
  if (a.combat.events.includes('bomb')) {
    playCombatSounds(a.combat.events);
    if (cleared.length > 0) sound()?.explosion();
  }
}

/** What the keyboard needs of the hook. */
interface KeyKit {
  pilotRef: Ref<PilotOverlay | null>;
  heldRef: Ref<Set<string>>;
  boostRef: Ref<boolean>;
  trailRef: Ref<number[]>;
  drawnRef: Ref<ReadonlyArray<ProjectedNode> | null>;
  nodeMapRef: Ref<Map<number, GraphNode>>;
  transformRef: Ref<Camera>;
  chromeHidden: boolean;
  size: () => Size;
  modeNow: () => ViewMode;
  engage: () => void;
  disengage: () => void;
  wake: () => void;
  flyTo: (x: number, y: number, scale: number | null, z?: number) => void;
  followCord: (back: boolean) => boolean;
  setArcadeOn: (on: boolean) => void;
  bomb: () => void;
  sound: () => ArcadeSound | null;
  coin: () => void;
}

/**
 * 🚨 A key the pilot takes is ITS key: it listens in capture on the window
 * (before anything else) and stops the key there. Without it, Space to
 * fire also raised the canvas's "Space = move the board" layer (every
 * click during a burst dragged the board), and Z to fly forward on an
 * AZERTY keyboard toggled the board's solo mode (verification pass,
 * 2026-09-29). Keys it does not take go on as before.
 */
function claim(e: KeyboardEvent): void {
  e.preventDefault();
  e.stopPropagation();
}

/** A key pressed on the map: each kind of key in turn, the first that takes it wins. */
function keyDown(k: KeyKit, e: KeyboardEvent): void {
  if (e.ctrlKey || e.metaKey || e.altKey || typingTarget(e.target)) return;
  const s = k.pilotRef.current?.state;
  if (!s) return;
  if (initialsKey(k, e)) return;
  k.boostRef.current = e.shiftKey;
  if (arcadeKey(k, e)) return;
  if (steerKey(k, e)) return;
  if (islandKey(k, e)) return;
  if (!s.active) return;
  mapKey(k, e, s);
}

/** The three initials: while they are asked, every key they use is theirs. */
function initialsKey(k: KeyKit, e: KeyboardEvent): boolean {
  const a = k.pilotRef.current?.arcade;
  const entry = a?.on && a.phase === 'over' ? a.end?.entry : null;
  if (!a || !entry) return false;
  // Escape gives up the initials (the score is not filed): one key, one way out.
  if (e.key === 'Escape') {
    claim(e);
    if (a.end) a.end = { ...a.end, entry: null, rank: null };
    k.wake();
    return true;
  }
  const r = entryKey(entry, e.code);
  if (r === 'ignored') return true;
  claim(e);
  if (r === 'done') fileScore(k, a, entry);
  k.wake();
  return true;
}

/** The initials are complete: the score joins the table, which survives a reload. */
function fileScore(k: KeyKit, a: ArcadeState, entry: EntryState): void {
  const placed = insertEntry(a.table, { name: nameOf(entry), score: a.score, ship: a.ship, at: Date.now() });
  a.table = placed.table;
  if (a.end) a.end = { ...a.end, entry: null, rank: placed.rank >= 0 ? placed.rank : null };
  writeTable(a.table);
  k.sound()?.pickup();
}

/** The arcade's keys: the coin, the trigger, the bomb. */
function arcadeKey(k: KeyKit, e: KeyboardEvent): boolean {
  const a = k.pilotRef.current?.arcade;
  // 🪤 The arcade panel's buttons are exempt: Space right after clicking
  // "Arcade" landed on that focused button, pressed it again and switched
  // the arcade off — the first report was « le tir fonctionne pas ».
  const inPanel = e.target instanceof HTMLElement && e.target.closest(`[${ARCADE_PANEL_ATTR}]`) !== null;
  // The insert-coin screen: Space or Enter puts the coin in, once per press.
  if (a?.on && a.phase === 'lobby' && (e.code === 'Space' || e.key === 'Enter') && (inPanel || !controlTarget(e.target))) {
    claim(e);
    if (!e.repeat) k.coin();
    return true;
  }
  if (e.code === 'Space' && k.pilotRef.current?.arcade?.on && (inPanel || !controlTarget(e.target))) {
    // Held = automatic fire, at the ship's rate (the loop fires).
    claim(e);
    k.heldRef.current.add('Space');
    k.wake();
    return true;
  }
  if (e.code === 'KeyB' && k.pilotRef.current?.arcade?.on) {
    claim(e);
    // One bomb per press: a held key repeats, and would spend every bomb at once.
    if (!e.repeat) k.bomb();
    return true;
  }
  return false;
}

/** Arrows and WASD steer (and, under the chase camera, its own keys). */
function steerKey(k: KeyKit, e: KeyboardEvent): boolean {
  if (!STEER_CODES.has(e.code) && !(CHASE_CODES.has(e.code) && k.modeNow() === 'chase')) return false;
  claim(e);
  k.engage();
  k.heldRef.current.add(e.code);
  k.trailRef.current = [];
  k.wake();
  return true;
}

/** 1 … 9: fly to an island. A digit is the islands' even when there is no island at that number. */
function islandKey(k: KeyKit, e: KeyboardEvent): boolean {
  const island = islandIndexOf(e.code);
  if (island === null) return false;
  const drawn = k.drawnRef.current;
  const { w, h } = k.size();
  // Under the chase camera the screen is not the map: the islands are
  // found on the map itself (view = world there) and the zoom is left alone.
  const chase = k.modeNow() === 'chase';
  const spots = drawn
    ? vaultLabelSpots(chase ? drawn.map((p) => ({ ...p, sx: p.n.x, sy: p.n.y })) : drawn)
    : [];
  const targets = islandTargets(spots, chase ? { x: 0, y: 0, scale: 1 } : k.transformRef.current, w, h)
    .map((t) => (chase ? { ...t, scale: null } : t));
  const t = targets[island];
  if (!t || island >= MAX_ISLAND_KEYS) return true;
  claim(e);
  k.engage();
  k.trailRef.current = [];
  k.flyTo(t.x, t.y, t.scale, chase ? islandAltitude(t.vaultId) : undefined);
  return true;
}

/** The keys of a ship already out: Tab along the cords, Enter opens, Escape leaves. */
function mapKey(k: KeyKit, e: KeyboardEvent, s: PilotState): void {
  if ((e.key === 'Tab' || e.key === 'Enter') && controlTarget(e.target)) return;
  if (e.key === 'Tab') {
    // Claimed only when there is a cord to follow: Tab keeps moving the
    // focus through the controls otherwise.
    if (k.followCord(e.shiftKey)) claim(e);
    return;
  }
  if (e.key === 'Enter' && s.lockedId !== null) {
    const node = k.nodeMapRef.current.get(s.lockedId);
    if (!node) return;
    claim(e);
    window.dispatchEvent(new CustomEvent('mnemo:neural-open-node', { detail: { node } }));
    return;
  }
  // With the chrome hidden, Escape brings it back (NeuralGraph): one key,
  // one thing. The ship goes away with the next Escape.
  if (e.key === 'Escape' && !k.chromeHidden) {
    if (k.pilotRef.current?.arcade?.on) k.setArcadeOn(false);
    else k.disengage();
  }
}

/**
 * A press at canvas point (cx, cy) on the minimap: the ship flies to that
 * spot. False when the minimap is not there or the press is elsewhere.
 */
function minimapPress(shown: boolean, fit: MinimapFit | null | undefined, size: () => Size, cx: number, cy: number): { x: number; y: number } | null {
  if (!shown || !fit) return null;
  const { w, h } = size();
  if (!minimapShown(w, h)) return null;
  const r = minimapRect(w, h);
  if (cx < r.x || cy < r.y || cx > r.x + r.w || cy > r.y + r.h) return null;
  return minimapToWorld(fit, cx - r.x, cy - r.y);
}

/** At unmount: the mouse given back, the loop stopped, the sound closed. */
function releaseAtUnmount(canvas: HTMLCanvasElement | null, rafRef: Ref<number>, soundRef: Ref<ArcadeSound | null>): void {
  if (typeof document !== 'undefined' && document.pointerLockElement === canvas && canvas) {
    document.exitPointerLock();
  }
  if (rafRef.current) cancelAnimationFrame(rafRef.current);
  rafRef.current = 0;
  soundRef.current?.dispose();
  soundRef.current = null;
}

/** The keyboard and mouse pilot of the constellation, and its arcade (see the file header). */
export function useStarPilot(inputs: StarPilotInputs) {
  const {
    active, focused, chromeHidden, canvasRef, transformRef, projMapRef, drawnRef,
    linksRef, nodeMapRef, hoveredRef, highlightedLinkRef, arcadeLabels,
  } = inputs;

  // Read by the frame: the ship, the minimap and the arcade (neuralGraphFrame).
  const pilotRef = useRef<PilotOverlay | null>(null);
  const mutedRef = useRef(false);
  const volumeRef = useRef(DEFAULT_VOLUME_STEP);
  const soundRef = useRef<ArcadeSound | null>(null);
  const sound = useCallback((): ArcadeSound | null => soundOf(mutedRef, volumeRef, soundRef), []);
  if (pilotRef.current === null) pilotRef.current = createOverlay(mutedRef, volumeRef);
  pilotRef.current.arcadeLabels = arcadeLabels;
  const [piloting, setPiloting] = useState(false);
  const [arcadeView, setArcadeView] = useState<ArcadeView>(() =>
    arcadeViewOf(pilotRef.current?.arcade ?? createArcade(), mutedRef.current, volumeRef.current));
  // While the arcade is on, vectorisation is held; a round cannot start while
  // an embedding is still in flight (useEmbedPause).
  const embedBusyRef = useEmbedPause(arcadeView.on);
  const syncView = useCallback(() => {
    syncArcadeView(pilotRef.current?.arcade, mutedRef.current, volumeRef.current, setArcadeView);
  }, []);
  const save = useCallback(() => {
    saveArcade(pilotRef.current?.arcade, mutedRef.current, volumeRef.current);
  }, []);
  /** One sound per kind of thing that happened in the fight this frame. */
  const playCombatSounds = useCallback((events: ReadonlyArray<string>) => playCombat(sound, events), [sound]);

  const heldRef = useRef(new Set<string>());
  const boostRef = useRef(false);
  const zoomTargetRef = useRef<number | null>(null);
  const trailRef = useRef<number[]>([]);
  const rafRef = useRef(0);
  const lastRef = useRef(0);
  /** The vortex last heard (its sound plays once per vortex). */
  const heardVortexRef = useRef(0);
  /** The heading one frame ago: its change is the turn the 3D ship leans into. */
  const prevHeadingRef = useRef<number | null>(null);

  const size = useCallback((): Size => canvasSize(canvasRef), [canvasRef]);

  const loop = useCallback((now: number) => {
    const pilot = pilotRef.current;
    if (!pilot) return;
    const dt = frameDt(lastRef.current, now);
    lastRef.current = now;
    const keep = stepFrame({
      heldRef, boostRef, zoomTargetRef, prevHeadingRef, heardVortexRef, transformRef, projMapRef, hoveredRef,
      nodeMapRef, drawnRef, embedBusyRef, canvasRef, size, sound, syncView, save, playCombatSounds,
    }, pilot, dt, now);
    if (keep) {
      rafRef.current = requestAnimationFrame(loop);
    } else {
      rafRef.current = 0;
      lastRef.current = 0;
    }
  }, [size, transformRef, projMapRef, hoveredRef, nodeMapRef, syncView, save, sound, playCombatSounds, drawnRef, embedBusyRef, canvasRef]);

  const wake = useCallback(() => {
    if (rafRef.current === 0) rafRef.current = requestAnimationFrame(loop);
  }, [loop]);

  /** How the map is looked at right now (from above outside the arcade). */
  const modeNow = useCallback((): ViewMode => viewModeOf(pilotRef.current?.arcade), []);

  /** Shows the ship; one left off-screen (the mouse moved the map) comes to the centre. */
  const engage = useCallback(() => {
    engageShip(pilotRef.current?.state, transformRef, size, modeNow, setPiloting);
  }, [size, transformRef, modeNow]);

  const disengage = useCallback(() => {
    putShipAway(pilotRef.current?.state, { rafRef, lastRef, heldRef, zoomTargetRef, trailRef, hoveredRef }, setPiloting);
  }, [hoveredRef]);

  /** Is the view isometric right now (arcade on AND its isometric choice)? */
  const isoNow = useCallback((): boolean => modeNow() === 'iso', [modeNow]);

  /** Switches the ship and the camera between two views (reprojectShip). */
  const reproject = useCallback((from: ViewMode, to: ViewMode) => {
    reprojectShip(pilotRef.current?.state, transformRef, size, from, to);
  }, [size, transformRef]);

  const flyTo = useCallback((x: number, y: number, scale: number | null, z?: number) => {
    if (aimFlight(pilotRef.current?.state, x, y, scale, z)) wake();
  }, [wake]);

  /** Tab: along the strongest cord not walked recently; Shift+Tab: back. */
  const followCord = useCallback((back: boolean): boolean => walkCord(
    { trailRef, linksRef, projMapRef, nodeMapRef, highlightedLinkRef, flyTo, isoNow, modeNow }, pilotRef.current?.state, back,
  ), [linksRef, projMapRef, nodeMapRef, highlightedLinkRef, flyTo, isoNow, modeNow]);

  /** Arcade on / off. Off brings every star back (the destruction was only drawn). */
  const setArcadeOn = useCallback((on: boolean) => {
    if (!switchArcade(pilotRef.current?.arcade, on, heldRef.current, { engage, modeNow, reproject })) return;
    syncView();
    wake();
  }, [modeNow, reproject, engage, syncView, wake]);

  /** Another ship: a new round (a record is per ship, and switching mid-round would mix two). */
  const setArcadeShip = useCallback((ship: ShipId) => {
    if (!chooseShip(pilotRef.current?.arcade, ship)) return;
    save();
    syncView();
  }, [syncView, save]);

  const setArcadeMuted = useCallback((muted: boolean) => {
    mutedRef.current = muted;
    save();
    syncView();
  }, [syncView, save]);

  /** One of VOLUME_STEPS; a step chosen while the sound is off turns it back on. */
  const setArcadeVolume = useCallback((step: number) => {
    if (!isVolumeStep(step)) return;
    volumeRef.current = step;
    mutedRef.current = false;
    soundRef.current?.setVolume(step);
    // Heard at once: the choice is a sound, a silent one says nothing.
    sound()?.pickup();
    save();
    syncView();
  }, [syncView, save, sound]);

  /** The difficulty of the next round; only on the insert-coin screen (a round in play keeps its own). */
  const setArcadeLevel = useCallback((level: DifficultyId) => {
    if (!chooseLevel(pilotRef.current?.arcade, level)) return;
    save();
    syncView();
  }, [syncView, save]);

  /** The coin (coinIn): the insert-coin screen gives way to a round. */
  const coin = useCallback(() => {
    if (!coinIn(pilotRef.current?.arcade, heldRef.current, sound, canvasRef.current, modeNow)) return;
    syncView();
    wake();
  }, [sound, canvasRef, modeNow, syncView, wake]);

  /** B: the bomb (dropBombNow). */
  const bomb = useCallback(() => {
    if (dropBombNow(pilotRef.current, size, modeNow, () => transformRef.current, projMapRef.current, nodeMapRef.current, playCombatSounds, sound)) wake();
  }, [size, modeNow, transformRef, projMapRef, nodeMapRef, playCombatSounds, sound, wake]);

  /** From above, isometric or third person (arcade only). */
  const setArcadeCamera = useCallback((camera: ViewMode) => {
    if (!changeCamera(pilotRef.current?.arcade, camera, modeNow, reproject)) return;
    save();
    syncView();
    wake();
  }, [modeNow, reproject, syncView, wake, save]);

  useEffect(() => {
    if (!active) {
      setArcadeOn(false);
      if (pilotRef.current?.state.active) disengage();
      return;
    }
    if (!focused) {
      heldRef.current.clear();
      return;
    }
    const keys: KeyKit = {
      pilotRef, heldRef, boostRef, trailRef, drawnRef, nodeMapRef, transformRef, chromeHidden,
      size, modeNow, engage, disengage, wake, flyTo, followCord, setArcadeOn, bomb, sound, coin,
    };
    const onDown = (e: KeyboardEvent) => keyDown(keys, e);
    const onUp = (e: KeyboardEvent) => {
      boostRef.current = e.shiftKey;
      heldRef.current.delete(e.code);
    };
    // A window that loses focus never sees the key-up: nothing stays held.
    const onBlur = () => heldRef.current.clear();
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [active, focused, chromeHidden, engage, disengage, wake, flyTo, followCord, drawnRef, size,
      transformRef, nodeMapRef, setArcadeOn, modeNow, bomb, sound, coin]);

  // The mouse in the third person: aim, fire, wheel (useChaseMouse).
  const inLobby = useCallback(() => pilotRef.current?.arcade?.phase === 'lobby', []);
  const { mouseAim, pressCanvas } = useChaseMouse({ active, canvasRef, pilotRef, heldRef, modeNow, wake, inLobby });

  useEffect(() => () => releaseAtUnmount(canvasRef.current, rafRef, soundRef), [canvasRef]);

  /**
   * A press at canvas point (cx, cy): on the minimap, the ship flies to that
   * spot and the press is consumed (true); anywhere else, false.
   */
  const pressMinimap = useCallback((cx: number, cy: number): boolean => {
    const p = minimapPress(active && !chromeHidden, pilotRef.current?.minimap.fit, size, cx, cy);
    if (!p) return false;
    const v = toView(p.x, p.y, isoNow());
    engage();
    trailRef.current = [];
    // The minimap is flat: it says where, not how high. The ship keeps its altitude.
    flyTo(v.x, v.y, null);
    return true;
  }, [active, chromeHidden, size, engage, flyTo, isoNow]);

  return {
    pilotRef, piloting, pressMinimap, pressCanvas, mouseAim,
    arcade: arcadeView, setArcadeOn, setArcadeShip, setArcadeCamera, setArcadeMuted,
    setArcadeVolume, setArcadeLevel, insertCoin: coin,
  };
}

/** How the map is looked at: the arcade's camera while it is on, from above otherwise. */
function viewModeOf(a: ArcadeState | undefined): ViewMode {
  return a?.on === true ? a.camera : 'top';
}

/** A valid index of VOLUME_STEPS. */
function isVolumeStep(step: number): boolean {
  return Number.isInteger(step) && step >= 0 && step < VOLUME_STEPS.length;
}

/**
 * The arcade switched on or off. On shows the ship; either way the round
 * restarts and the view follows the arcade's camera. Switching on brings the
 * memory out of the vortex too, and reads the spines' colours afresh (the
 * Spine Manager may have changed them).
 */
function switchArcade(
  a: ArcadeState | undefined, on: boolean, held: Set<string>,
  k: { engage: () => void; modeNow: () => ViewMode; reproject: (from: ViewMode, to: ViewMode) => void },
): boolean {
  if (!a || a.on === on) return false;
  if (on) k.engage();
  const before = k.modeNow();
  resetRound(a);
  held.delete('Space');
  a.on = on;
  if (on) {
    a.vortexAt = performance.now();
    a.palette = createPalette();
  }
  k.reproject(before, k.modeNow());
  return true;
}

/** Another ship, which restarts the round; false when it is the same one or there is no arcade. */
function chooseShip(a: ArcadeState | undefined, ship: ShipId): boolean {
  if (!a || a.ship === ship) return false;
  a.ship = ship;
  resetRound(a);
  return true;
}

/** The next round's difficulty, chosen only on the insert-coin screen; false when nothing changed. */
function chooseLevel(a: ArcadeState | undefined, level: DifficultyId): boolean {
  if (!a || a.level === level || a.phase !== 'lobby') return false;
  a.level = level;
  return true;
}

/** Another camera for the arcade; false when it is the same one or there is no arcade. */
function changeCamera(
  a: ArcadeState | undefined, camera: ViewMode, modeNow: () => ViewMode,
  reproject: (from: ViewMode, to: ViewMode) => void,
): boolean {
  if (!a || a.camera === camera) return false;
  const before = modeNow();
  a.camera = camera;
  // Enemies, bullets and pick-ups are in the old view's coordinates.
  clearFlying(a.combat);
  reproject(before, modeNow());
  return true;
}
