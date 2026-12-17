// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * physicsProps — the catalogue of objects a person can add to the physics
 * background (EXPERIMENTAL), and how they are placed into a scene.
 *
 * Our own MJCF, like the scenes. Each prop is written in its OWN frame: on the
 * floor (z = 0), centred on the origin, its front facing −y. `composeSceneXml`
 * wraps each one in a body that puts it on a slot of a ring around the scene
 * and turns it to face the centre, so a prop never lands on the mechanism the
 * scene is about. A prop can then be moved and turned by hand (arrange
 * mode): its pose is remembered, the slot only chooses where a NEW one lands.
 *
 * 🪤 The wrapper is an MJCF `<frame>`, never a `<body>`: a free joint is only
 * allowed on a body at the top level, and a frame is a pure transform whose
 * children stay where they are in the tree (measured: a body wrapper refused
 * every prop with a ball in it). The fixed parts end up on the world body, so
 * they are never grabbed; only the jointed parts move.
 *
 * @module components/canvas/physics/physicsProps
 */
import { CABINET_LOOKS, cabinetXml, type CabinetLook } from './physicsScenes';

export interface PhysicsProp {
  /** Stable id, never renamed: a remembered decor points at it. */
  id: string;
  /** i18n key of the prop's name. */
  nameKey: string;
  /** MJCF children of a body, in the prop's own frame. `p` makes every name unique. */
  xml: (p: string) => string;
}

const PINK = '1 0.35 0.8 1', CYAN = '0.2 0.95 1 1', YELLOW = '1 0.85 0.2 1', GREEN = '0.45 1 0.45 1';
const STEEL = '0.82 0.84 0.9 1', DARK = '0.12 0.13 0.22 1', WOOD = '0.55 0.36 0.2 1';

/** Pinball table: a tilted playfield with walls, two springy flippers, one ball. */
function pinballXml(p: string): string {
  // The playfield rises towards +y (away from the player) by TILT degrees.
  const legs = [[-0.28, -0.55, 0.8], [0.28, -0.55, 0.8], [-0.28, 0.55, 0.95], [0.28, 0.55, 0.95]]
    .map(([x, y, z], i) => `<geom name="${p}-leg${i}" type="capsule" fromto="${x} ${y} 0 ${x} ${y} ${z}" size="0.025" rgba="${STEEL}"/>`).join('');
  return `
    ${legs}
    <frame name="${p}-table" pos="0 0 0.9" euler="6 0 0">
      <geom name="${p}-field" type="box" size="0.32 0.62 0.02" rgba="0.1 0.12 0.35 1"/>
      <geom name="${p}-wall-l" type="box" pos="-0.33 0 0.05" size="0.015 0.62 0.05" rgba="${PINK}"/>
      <geom name="${p}-wall-r" type="box" pos="0.33 0 0.05" size="0.015 0.62 0.05" rgba="${PINK}"/>
      <geom name="${p}-wall-top" type="box" pos="0 0.62 0.05" size="0.33 0.015 0.05" rgba="${PINK}"/>
      <geom name="${p}-wall-bottom" type="box" pos="0 -0.62 0.05" size="0.33 0.015 0.05" rgba="${PINK}"/>
      <geom name="${p}-bumper1" type="cylinder" pos="-0.12 0.25 0.05" size="0.05 0.04" rgba="${CYAN}"/>
      <geom name="${p}-bumper2" type="cylinder" pos="0.12 0.25 0.05" size="0.05 0.04" rgba="${YELLOW}"/>
      <geom name="${p}-bumper3" type="cylinder" pos="0 0.42 0.05" size="0.05 0.04" rgba="${GREEN}"/>
      <geom name="${p}-backbox" type="box" pos="0 0.66 0.3" size="0.32 0.04 0.28" rgba="${DARK}"/>
      <geom name="${p}-backglass" type="box" pos="0 0.62 0.32" size="0.27 0.005 0.22" rgba="${PINK}"/>
      <body name="${p}-flipper-l" pos="-0.17 -0.45 0.045">
        <joint name="${p}-flip-l" type="hinge" axis="0 0 1" range="-10 45" limited="true" stiffness="0.6" damping="0.01" springref="-10"/>
        <geom name="${p}-flipper-l" type="capsule" fromto="0 0 0 0.12 -0.03 0" size="0.018" mass="0.05" rgba="${STEEL}"/>
      </body>
      <body name="${p}-flipper-r" pos="0.17 -0.45 0.045">
        <joint name="${p}-flip-r" type="hinge" axis="0 0 1" range="-45 10" limited="true" stiffness="0.6" damping="0.01" springref="10"/>
        <geom name="${p}-flipper-r" type="capsule" fromto="0 0 0 -0.12 -0.03 0" size="0.018" mass="0.05" rgba="${STEEL}"/>
      </body>
      <body name="${p}-ball" pos="0.05 0.1 0.06">
        <freejoint/>
        <geom name="${p}-ball" type="sphere" size="0.025" mass="0.08" rgba="${STEEL}"/>
      </body>
    </frame>`;
}

/** Table football: a walled pitch, four rods that slide and spin, one ball. */
function babyfootXml(p: string): string {
  const legs = [[-0.6, -0.33], [0.6, -0.33], [-0.6, 0.33], [0.6, 0.33]]
    .map(([x, y], i) => `<geom name="${p}-leg${i}" type="box" pos="${x} ${y} 0.4" size="0.04 0.04 0.4" rgba="${WOOD}"/>`).join('');
  // Rods run along y (across the pitch, towards the player), at these x.
  const rods = [[-0.45, PINK, 1], [-0.15, CYAN, 3], [0.15, PINK, 3], [0.45, CYAN, 1]] as const;
  const rodXml = rods.map(([x, rgba, players], r) => {
    const men = Array.from({ length: players }, (_, k) => {
      const y = (k - (players - 1) / 2) * 0.2;
      return `<geom name="${p}-rod${r}-man${k}" type="box" pos="0 ${y.toFixed(2)} -0.04" size="0.02 0.03 0.06" mass="0.03" rgba="${rgba}"/>`;
    }).join('');
    return `
      <body name="${p}-rod${r}" pos="${x} 0 0.94">
        <joint name="${p}-rod${r}-slide" type="slide" axis="0 1 0" range="-0.12 0.12" limited="true" damping="0.3"/>
        <joint name="${p}-rod${r}-spin" type="hinge" axis="0 1 0" damping="0.01" limited="false"/>
        <geom name="${p}-rod${r}" type="capsule" fromto="0 -0.55 0 0 0.55 0" size="0.01" mass="0.05" rgba="${STEEL}" contype="0" conaffinity="0"/>
        <geom name="${p}-rod${r}-grip" type="capsule" fromto="0 -0.55 0 0 -0.68 0" size="0.022" mass="0.02" rgba="0.1 0.1 0.12 1" contype="0" conaffinity="0"/>
        ${men}
      </body>`;
  }).join('');
  return `
    ${legs}
    <geom name="${p}-pitch" type="box" pos="0 0 0.8" size="0.62 0.36 0.02" rgba="0.2 0.55 0.3 1"/>
    <geom name="${p}-line" type="box" pos="0 0 0.821" size="0.005 0.36 0.001" rgba="0.95 0.95 0.95 1" contype="0" conaffinity="0"/>
    <geom name="${p}-side-a" type="box" pos="0 -0.37 0.88" size="0.64 0.015 0.08" rgba="${WOOD}"/>
    <geom name="${p}-side-b" type="box" pos="0 0.37 0.88" size="0.64 0.015 0.08" rgba="${WOOD}"/>
    <geom name="${p}-end-l" type="box" pos="-0.63 0 0.88" size="0.015 0.36 0.08" rgba="${WOOD}"/>
    <geom name="${p}-end-r" type="box" pos="0.63 0 0.88" size="0.015 0.36 0.08" rgba="${WOOD}"/>
    ${rodXml}
    <body name="${p}-ball" pos="0.05 0.03 0.845">
      <freejoint/>
      <geom name="${p}-ball" type="sphere" size="0.022" mass="0.02" rgba="0.95 0.95 0.95 1"/>
    </body>`;
}

/** Basketball hoop: a pole, a board, a ring of short capsules, a ball at its foot. */
function hoopXml(p: string): string {
  const R = 0.23, N = 14;
  const ring = Array.from({ length: N }, (_, i) => {
    const a0 = (i / N) * 2 * Math.PI, a1 = ((i + 1) / N) * 2 * Math.PI;
    const pt = (a: number) => `${(R * Math.cos(a)).toFixed(3)} ${(-0.3 + R * Math.sin(a)).toFixed(3)} 2.1`;
    return `<geom name="${p}-ring${i}" type="capsule" fromto="${pt(a0)} ${pt(a1)}" size="0.01" rgba="1 0.45 0.15 1"/>`;
  }).join('');
  return `
    <geom name="${p}-base" type="box" pos="0 0.3 0.05" size="0.3 0.3 0.05" rgba="${DARK}"/>
    <geom name="${p}-pole" type="capsule" fromto="0 0.3 0 0 0.3 2.45" size="0.04" rgba="${STEEL}"/>
    <geom name="${p}-arm" type="capsule" fromto="0 0.3 2.3 0 0.06 2.3" size="0.03" rgba="${STEEL}"/>
    <geom name="${p}-board" type="box" pos="0 0.04 2.3" size="0.45 0.015 0.3" rgba="0.95 0.95 1 0.85"/>
    <geom name="${p}-square" type="box" pos="0 0.02 2.22" size="0.15 0.004 0.11" rgba="1 0.45 0.15 1" contype="0" conaffinity="0"/>
    ${ring}
    <body name="${p}-ball" pos="0.4 -0.4 0.13">
      <freejoint/>
      <geom name="${p}-ball" type="sphere" size="0.12" mass="0.6" rgba="1 0.5 0.15 1"/>
    </body>`;
}

/** Punching bag: a stand and a heavy bag on a ball joint, to hit and watch swing. */
function punchingBagXml(p: string): string {
  return `
    <geom name="${p}-foot" type="box" pos="0 0.35 0.04" size="0.35 0.35 0.04" rgba="${DARK}"/>
    <geom name="${p}-post" type="capsule" fromto="0 0.6 0 0 0.6 2.1" size="0.035" rgba="${STEEL}"/>
    <geom name="${p}-boom" type="capsule" fromto="0 0.6 2.1 0 0 2.1" size="0.03" rgba="${STEEL}"/>
    <body name="${p}-bag" pos="0 0 2.08">
      <joint name="${p}-swing" type="ball" damping="0.6" limited="false"/>
      <geom name="${p}-chain" type="capsule" fromto="0 0 0 0 0 -0.3" size="0.008" mass="0.05" rgba="${STEEL}" contype="0" conaffinity="0"/>
      <geom name="${p}-bag" type="capsule" fromto="0 0 -0.45 0 0 -1.15" size="0.16" mass="12" rgba="0.75 0.15 0.2 1"/>
    </body>`;
}

/** Plant: a pot and a few leaves on a springy stem, it sways when knocked. */
function plantXml(p: string): string {
  const leaves = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * 2 * Math.PI;
    const x = (0.14 * Math.cos(a)).toFixed(3), y = (0.14 * Math.sin(a)).toFixed(3);
    const z = (0.15 + (i % 3) * 0.1).toFixed(2); // in the stem's frame
    return `<geom name="${p}-leaf${i}" type="ellipsoid" pos="${x} ${y} ${z}" euler="${(Math.sin(a) * 35).toFixed(0)} ${(-Math.cos(a) * 35).toFixed(0)} 0" size="0.06 0.06 0.18" mass="0.05" rgba="0.25 ${(0.6 + (i % 3) * 0.1).toFixed(2)} 0.3 1"/>`;
  }).join('');
  return `
    <geom name="${p}-pot" type="cylinder" pos="0 0 0.2" size="0.18 0.2" rgba="0.75 0.4 0.25 1"/>
    <geom name="${p}-soil" type="cylinder" pos="0 0 0.395" size="0.165 0.01" rgba="0.25 0.16 0.1 1"/>
    <body name="${p}-stem" pos="0 0 0.4">
      <joint name="${p}-sway-x" type="hinge" axis="1 0 0" range="-25 25" limited="true" stiffness="4" damping="0.15"/>
      <joint name="${p}-sway-y" type="hinge" axis="0 1 0" range="-25 25" limited="true" stiffness="4" damping="0.15"/>
      <geom name="${p}-stem" type="capsule" fromto="0 0 0 0 0 0.5" size="0.02" mass="0.1" rgba="0.3 0.5 0.25 1"/>
      ${leaves}
    </body>`;
}

/** A stack of crates to knock over. */
function cratesXml(p: string): string {
  const rgba = [PINK, CYAN, YELLOW, GREEN, PINK, CYAN];
  const pos = [[-0.22, 0, 0.15], [0.1, 0, 0.15], [0.42, 0, 0.15], [-0.06, 0, 0.45], [0.26, 0, 0.45], [0.1, 0, 0.75]];
  return pos.map(([x, y, z], i) => `
    <body name="${p}-crate${i}" pos="${x} ${y} ${z}">
      <freejoint/>
      <geom name="${p}-crate${i}" type="box" size="0.15 0.15 0.15" mass="0.4" rgba="${rgba[i]}"/>
    </body>`).join('');
}

/** A big ball, to throw. */
function ballXml(p: string): string {
  return `
    <body name="${p}-ball" pos="0 0 0.2">
      <freejoint/>
      <geom name="${p}-ball" type="sphere" size="0.2" mass="0.4" rgba="${CYAN}"/>
    </body>`;
}

export const PHYSICS_PROPS: readonly PhysicsProp[] = [
  { id: 'arcade-cabinet', nameKey: 'physics.props.item.arcadeCabinet', xml: p => cabinetXml(p, 0, CABINET_LOOKS[0] as CabinetLook, 0) },
  { id: 'pinball', nameKey: 'physics.props.item.pinball', xml: pinballXml },
  { id: 'babyfoot', nameKey: 'physics.props.item.babyfoot', xml: babyfootXml },
  { id: 'basket-hoop', nameKey: 'physics.props.item.basketHoop', xml: hoopXml },
  { id: 'punching-bag', nameKey: 'physics.props.item.punchingBag', xml: punchingBagXml },
  { id: 'plant', nameKey: 'physics.props.item.plant', xml: plantXml },
  { id: 'crates', nameKey: 'physics.props.item.crates', xml: cratesXml },
  { id: 'ball', nameKey: 'physics.props.item.ball', xml: ballXml },
];

/** The prop with this id, or null: a remembered id the catalogue no longer has. */
export function propById(id: string): PhysicsProp | null {
  return PHYSICS_PROPS.find(x => x.id === id) ?? null;
}

/**
 * Where the n-th prop stands: rings behind and beside the scene, never in
 * front of it (the camera stands there, at about 3 m on −y). Angle 0 is
 * straight behind the scene (+y), turning both ways.
 */
const SLOTS: ReadonlyArray<{ r: number; deg: number }> = [
  ...[0, 40, -40, 80, -80].map(deg => ({ r: 2.4, deg })),
  ...[20, -20, 60, -60, 95, -95].map(deg => ({ r: 3.9, deg })),
  ...[0].map(deg => ({ r: 5.2, deg })),
];

/**
 * The most props one scene holds. Every prop costs its contacts in every
 * simulated step, behind the windows, all day. Measured with 12 in Node: 46
 * to 128 ms of compute per simulated second, 327 on the Newton's cradle (its
 * time step is 4× finer).
 */
export const MAX_PROPS = SLOTS.length;

/** How far from the centre a prop may be put: the floor is 12 m wide. */
export const FLOOR_REACH = 5.5;

/** A prop on the floor: where its origin stands and which way it faces. */
export interface PlacedProp {
  id: string;
  x: number;
  y: number;
  /** Turn about the vertical, in degrees: 0 = its front faces −y. */
  yawDeg: number;
}

/** Position and heading of slot `n`: the prop's front (−y) faces the centre. */
export function slotPose(n: number): { x: number; y: number; yawDeg: number } {
  const s = SLOTS[n % SLOTS.length] ?? { r: 2.4, deg: 0 };
  const a = (s.deg * Math.PI) / 180;
  return { x: s.r * Math.sin(a), y: s.r * Math.cos(a), yawDeg: -s.deg };
}

/**
 * The scene's MJCF with the props added before `</worldbody>`, each where it
 * was put. Unknown ids are skipped, nothing past MAX_PROPS is placed.
 */
export function composeSceneXml(sceneXml: string, placed: readonly PlacedProp[]): string {
  const bodies = placed.slice(0, MAX_PROPS).map((pp, n) => {
    const prop = propById(pp.id);
    if (!prop) return '';
    const p = `prop${n}`;
    return `
    <frame name="${p}-${prop.id}" pos="${pp.x.toFixed(3)} ${pp.y.toFixed(3)} 0" euler="0 0 ${pp.yawDeg.toFixed(1)}">${prop.xml(p)}
    </frame>`;
  }).join('');
  if (!bodies) return sceneXml;
  const at = sceneXml.lastIndexOf('</worldbody>');
  if (at < 0) return sceneXml;
  return sceneXml.slice(0, at) + bodies + '\n  ' + sceneXml.slice(at);
}

/** Below this distance from another prop, a slot counts as taken. */
const SLOT_TAKEN_M = 1.2;

/**
 * The props with `id` added on the first slot that nothing stands near (a
 * moved prop may have left its slot, or taken another one). When every slot
 * is crowded, the one farthest from any prop. Null when the scene is full.
 */
export function addProp(placed: readonly PlacedProp[], id: string): PlacedProp[] | null {
  if (placed.length >= MAX_PROPS) return null;
  let best = 0, bestGap = -1;
  for (let n = 0; n < SLOTS.length; n++) {
    const s = slotPose(n);
    const gap = Math.min(Infinity, ...placed.map(p => Math.hypot(p.x - s.x, p.y - s.y)));
    if (gap >= SLOT_TAKEN_M) { best = n; break; }
    if (gap > bestGap) { bestGap = gap; best = n; }
  }
  return [...placed, { id, ...slotPose(best) }];
}

/** The props without the n-th. The others keep their place. */
export function removeProp(placed: readonly PlacedProp[], n: number): PlacedProp[] {
  return placed.filter((_, i) => i !== n);
}

/** Wrap an angle into (−180, 180]. */
function wrapDeg(d: number): number {
  const w = ((d % 360) + 360) % 360;
  return w > 180 ? w - 360 : w;
}

/** A pose kept on the floor: x and y within FLOOR_REACH, yaw wrapped. */
export function clampPose(x: number, y: number, yawDeg: number): { x: number; y: number; yawDeg: number } {
  const c = (v: number) => Math.max(-FLOOR_REACH, Math.min(FLOOR_REACH, v));
  return { x: c(x), y: c(y), yawDeg: wrapDeg(yawDeg) };
}

/** The props with the n-th moved to this pose (kept on the floor). */
export function moveProp(placed: readonly PlacedProp[], n: number, x: number, y: number, yawDeg: number): PlacedProp[] {
  return placed.map((p, i) => (i === n ? { ...p, ...clampPose(x, y, yawDeg) } : p));
}

/**
 * Which prop a geom belongs to, read from its name: every prop geom is named
 * `prop<n>-…` (the arcade cabinet's `cabprop<n>-…`). Null for a scene's own
 * geoms, which never hold « prop » in their name.
 */
export function propIndexOfGeomName(name: string | null | undefined): number | null {
  const m = name ? /^(?:cab)?prop(\d+)-/.exec(name) : null;
  return m ? Number(m[1]) : null;
}

/**
 * Whether a body keeps its motion when the scene is rebuilt with other props:
 * a scene's own body always does; a prop's body only when that prop is the
 * same one, standing where it stood (its index is in its name, so a removal
 * that shifts the indices hands the name to ANOTHER prop, never its state).
 */
export function keepsState(bodyName: string, before: readonly PlacedProp[], after: readonly PlacedProp[]): boolean {
  const n = propIndexOfGeomName(bodyName);
  if (n === null) return true;
  const a = before[n], b = after[n];
  return !!a && !!b && a.id === b.id && a.x === b.x && a.y === b.y && a.yawDeg === b.yawDeg;
}

/** One remembered entry, or null when it cannot be read. A bare id is the
 *  shape written before props could be moved: it stood on slot `n`. */
function readEntry(x: unknown, n: number): PlacedProp | null {
  if (typeof x === 'string') return propById(x) ? { id: x, ...slotPose(n) } : null;
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (typeof o.id !== 'string' || !propById(o.id)) return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const px = num(o.x), py = num(o.y), yaw = num(o.yawDeg);
  if (px === null || py === null || yaw === null) return null;
  return { id: o.id, ...clampPose(px, py, yaw) };
}

/**
 * Parse the remembered decor: `{ [sceneId]: PlacedProp[] }`. Anything that is
 * not that shape is dropped, an entry that cannot be read is dropped, a pose
 * is put back on the floor, and a list is cut at MAX_PROPS: a hand-edited
 * value never builds an oversized scene.
 */
export function parsePropsBySceneJson(raw: string | null): Record<string, PlacedProp[]> {
  if (!raw) return {};
  let v: unknown;
  try { v = JSON.parse(raw); }
  catch (err) { console.warn('[PHYSICS] the remembered decor is not JSON, starting empty:', err); return {}; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Record<string, PlacedProp[]> = {};
  for (const [scene, list] of Object.entries(v as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const props = list.slice(0, MAX_PROPS)
      .map((x, n) => readEntry(x, n))
      .filter((x): x is PlacedProp => x !== null);
    if (props.length) out[scene] = props;
  }
  return out;
}
