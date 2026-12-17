// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PhysicsBackdrop — real physics (MuJoCo) as a background layer (EXPERIMENTAL).
 *
 * Two states, never mixed:
 *  - PASSIVE (the default): the mechanism runs behind the windows and takes
 *    nothing. `pointer-events: none` like every other layer, so the board keeps
 *    its pan, its zoom and every gesture.
 *  - PLAY (physicsPlay.ts, asked for from the settings or the plane menu): the
 *    windows fade and let the pointer through, a full-screen surface takes the
 *    mouse, the scene becomes the gesture client in front, and Escape gives
 *    everything back.
 *
 * The mouse and the hand do the same things (nothing needs a camera):
 *   drag on empty space → turn · wheel → zoom · press and hold a body → grab
 *   it, a spring ties it to the pointer · wheel while holding → depth.
 *   Hand: orbit, zoom (two hands), point (highlight + name), select (grab),
 *   depth (pull / push the held body, or the camera when nothing is held),
 *   next / prev (scene), recenter.
 *
 * The grab is MuJoCo's « perturb » done by hand: a damped spring between the
 * pointer's point in space and the point of the body that was grabbed, written
 * into `xfrc_applied` before every step (physicsMath.grabForce).
 *
 * @module components/canvas/physics/PhysicsBackdrop
 */
import { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { useI18n } from '../../../i18n/useI18n';
import { getMujoco, type MujocoModule } from './mujocoRuntime';
import { PHYSICS_SCENES, sceneById, stepScene, type PhysicsScene } from './physicsScenes';
import {
  PHYSICS_PROPS, MAX_PROPS, composeSceneXml, addProp, removeProp, moveProp, clampPose, propById,
  propIndexOfGeomName, parsePropsBySceneJson, type PlacedProp,
} from './physicsProps';
import { isPhysicsPlaying, setPhysicsPlaying, subscribePhysicsPlay, markPhysicsBackdropMounted } from './physicsPlay';
import {
  cameraPosition, cameraForward, orbitBy, zoomBy, rayPlane, matVec, matTVec,
  grabForce, grabTorque, addHeldBodyDrag, heldSpringMass, HELD_BODY_DRAG, HELD_BODY_LIFT, depthStep, add, sub, scale, dot, nearestDisc, type Orbit, type Vec3, type ScreenDisc,
} from './physicsMath';
import { snapshotSim, restoreSim, type SimState } from './physicsState';
import { registerGestureClient, setBackgroundGestureSurface } from '../gesture/gestureClients';

/** The id this surface registers under with the gesture engine. */
export const PHYSICS_SURFACE_ID = 'background:physics';
const LS_SCENE = 'mnemo_physics_scene';
/** The objects added to each scene: `{ [sceneId]: (propId | null)[] }`. */
const LS_PROPS = 'mnemo_physics_props';
/**
 * Simulated time per frame is capped: a tab that slept does not replay its
 * absence in one frame. 0.1 s, not 1/30: at 1/30 any frame rate under 30
 * played the whole scene in slow motion.
 */
const MAX_FRAME_S = 0.1;
const SLOWMO = 0.25;
/**
 * How far from a piece's edge an aim still takes it, in screen px. Field
 * 2026-10-03: « détecte mieux la zone pour l'attraper » — a pendulum rod is
 * 8 mm wide and a hand in the air shakes, so the hand gets a generous magnet;
 * the mouse is precise and gets a small one.
 */
const GESTURE_PICK_PX = 80;
const MOUSE_PICK_PX = 20;
/** One wheel notch: zoom factor, or depth step while holding. */
const WHEEL_ZOOM = 1.12;

type Mj = MujocoModule;
// The bindings type their arrays as `any`; these are the ones read per frame.
interface Sim {
  model: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  data: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  meshes: THREE.Mesh[];
  /** Body id of each mesh, same index as `meshes`. */
  bodyOf: number[];
  /** Index of the added prop each mesh belongs to, or -1 for the scene's own. */
  propOf: number[];
  /** The props this model was built with. */
  placed: readonly PlacedProp[];
}
/** A prop being moved by hand (arrange mode). Drawn moved every frame; the
 *  scene is rebuilt with the new pose when it is let go. */
interface PropDrag {
  n: number;
  pointerId: number;
  /** Where it stood when taken. */
  ox: number; oy: number; oyaw: number;
  /** Where it is now. */
  x: number; y: number; yawDeg: number;
  /** Height of the point that was taken: the drag slides on that level, so
   *  the point stays under the pointer (on the floor, a cabinet taken by its
   *  top ran ahead of the mouse). */
  z: number;
  /** That point minus the prop's origin, on the floor plane. */
  dx: number; dy: number;
  /** Let go with a new pose: kept drawn there until the rebuild replaces it. */
  committed: boolean;
}
/** Turn per wheel notch while a prop is held, in degrees. */
const ARRANGE_TURN_DEG = 15;

/** The transform that takes a prop from where it stood to where it is held. */
function propDragMatrix(d: PropDrag): THREE.Matrix4 {
  return new THREE.Matrix4().makeTranslation(d.x, d.y, 0)
    .multiply(new THREE.Matrix4().makeRotationZ(((d.yawDeg - d.oyaw) * Math.PI) / 180))
    .multiply(new THREE.Matrix4().makeTranslation(-d.ox, -d.oy, 0));
}
interface Grab {
  body: number;
  /** The grabbed point, in the body's frame. */
  local: Vec3;
  /** Distance of the grab plane from the camera, along the view. */
  planeDist: number;
  /** Where the pointer is, in px of the backdrop. */
  sx: number;
  sy: number;
  /** Last world position of the grabbed point, for its velocity. */
  last: Vec3 | null;
  /** Every body's centre of mass at the previous substep, for the drag on
   *  the rest of a held articulated body. */
  prevXipos: Float64Array | null;
  /** The held body's tree floats free (its root has a free joint): a ragdoll,
   *  a crate. An anchored mechanism (the robot arm) carries its own weight
   *  through its base, so its spring and its weight stay as they were. */
  floating: boolean;
}

function readSceneId(): string {
  try { return localStorage.getItem(LS_SCENE) ?? PHYSICS_SCENES[0].id; }
  catch (err) { console.warn('[PHYSICS] could not read the remembered scene:', err); return PHYSICS_SCENES[0].id; }
}
function writeSceneId(id: string): void {
  try { localStorage.setItem(LS_SCENE, id); }
  catch (err) { console.warn('[PHYSICS] could not remember the scene:', err); }
}
function readPropsByScene(): Record<string, PlacedProp[]> {
  try { return parsePropsBySceneJson(localStorage.getItem(LS_PROPS)); }
  catch (err) { console.warn('[PHYSICS] could not read the remembered objects:', err); return {}; }
}
function writePropsByScene(v: Record<string, PlacedProp[]>): void {
  try { localStorage.setItem(LS_PROPS, JSON.stringify(v)); }
  catch (err) { console.warn('[PHYSICS] could not remember the objects:', err); }
}

function checkerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  if (g) {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      g.fillStyle = (x + y) % 2 ? '#1b2136' : '#262e4a';
      g.fillRect(x * 32, y * 32, 32, 32);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** One three.js geometry per MuJoCo geom type, or null for the types this
 *  experiment does not draw (mesh, height field). */
function geometryFor(type: number, size: ArrayLike<number>): THREE.BufferGeometry | null {
  const a = size[0] ?? 0, b = size[1] ?? 0, c = size[2] ?? 0;
  switch (type) {
    case 0: return new THREE.PlaneGeometry(2 * (a || 6), 2 * (b || 6));
    case 2: return new THREE.SphereGeometry(a, 32, 16);
    case 3: return new THREE.CapsuleGeometry(a, 2 * b, 8, 16).rotateX(Math.PI / 2);
    case 4: return new THREE.SphereGeometry(1, 32, 16).scale(a, b, c);
    case 5: return new THREE.CylinderGeometry(a, a, 2 * b, 24).rotateX(Math.PI / 2);
    case 6: return new THREE.BoxGeometry(2 * a, 2 * b, 2 * c);
    default: return null;
  }
}

function buildSim(mj: Mj, scene: PhysicsScene, props: readonly PlacedProp[], root: THREE.Group, floorTex: THREE.Texture): Sim {
  const model = mj.MjModel.from_xml_string(composeSceneXml(scene.xml, props));
  const data = new mj.MjData(model);
  if (model.nkey > 0) mj.mj_resetDataKeyframe(model, data, 0);
  mj.mj_forward(model, data);
  const meshes: THREE.Mesh[] = [];
  const bodyOf: number[] = [];
  const propOf: number[] = [];
  let skipped = 0;
  for (let g = 0; g < model.ngeom; g++) {
    let geomName: string | null = null;
    try { geomName = mj.mj_id2name(model, mj.mjtObj.mjOBJ_GEOM.value, g) || null; }
    catch (err) { console.warn('[PHYSICS] could not name geom', g, err); }
    propOf.push(propIndexOfGeomName(geomName) ?? -1);
    const type = model.geom_type[g];
    const geo = geometryFor(type, model.geom_size.subarray(g * 3, g * 3 + 3));
    if (!geo) { skipped++; meshes.push(new THREE.Mesh()); bodyOf.push(-1); continue; }
    const rgba = model.geom_rgba.subarray(g * 4, g * 4 + 4);
    const mat = type === 0
      ? new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.9, transparent: true, opacity: 0.92 })
      : new THREE.MeshStandardMaterial({
        color: new THREE.Color(rgba[0], rgba[1], rgba[2]), roughness: 0.45, metalness: 0.1,
        transparent: rgba[3] < 1, opacity: rgba[3],
      });
    if (type === 0 && mat.map) mat.map.repeat.set(8, 8);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = type !== 0;
    mesh.receiveShadow = true;
    root.add(mesh);
    meshes.push(mesh);
    bodyOf.push(model.geom_bodyid[g]);
  }
  if (skipped) console.warn(`[PHYSICS] ${scene.id}: ${skipped} geom(s) of a type this layer does not draw`);
  return { model, data, meshes, bodyOf, propOf, placed: props };
}

function disposeSim(sim: Sim | null, root: THREE.Group): void {
  if (!sim) return;
  for (const m of sim.meshes) {
    root.remove(m);
    m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[];
    if (Array.isArray(mat)) mat.forEach(x => x.dispose()); else mat.dispose();
  }
  // Embind handles: exactly one delete each (a double delete throws).
  sim.data.delete();
  sim.model.delete();
}

/** Copy MuJoCo's geom poses into the meshes' matrices; a prop held in arrange
 *  mode is drawn where it is held. */
function syncMeshes(sim: Sim, held: PropDrag | null): void {
  const heldMatrix = held ? propDragMatrix(held) : null;
  const pos = sim.data.geom_xpos as Float64Array;
  const rot = sim.data.geom_xmat as Float64Array;
  for (let g = 0; g < sim.meshes.length; g++) {
    const mesh = sim.meshes[g];
    if ((sim.bodyOf[g] ?? -1) < 0 || !mesh) continue;
    const p = g * 3, r = g * 9;
    mesh.matrix.set(
      rot[r] ?? 0, rot[r + 1] ?? 0, rot[r + 2] ?? 0, pos[p] ?? 0,
      rot[r + 3] ?? 0, rot[r + 4] ?? 0, rot[r + 5] ?? 0, pos[p + 1] ?? 0,
      rot[r + 6] ?? 0, rot[r + 7] ?? 0, rot[r + 8] ?? 0, pos[p + 2] ?? 0,
      0, 0, 0, 1,
    );
    if (heldMatrix && sim.propOf[g] === held?.n) mesh.matrix.premultiply(heldMatrix);
  }
}

function bodyPoint(sim: Sim, body: number, local: Vec3): Vec3 {
  const xpos = sim.data.xpos as Float64Array;
  const xmat = sim.data.xmat as Float64Array;
  const origin: Vec3 = [xpos[body * 3] ?? 0, xpos[body * 3 + 1] ?? 0, xpos[body * 3 + 2] ?? 0];
  return add(origin, matVec(xmat.subarray(body * 9, body * 9 + 9), local));
}

type LoadState = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready' };

export default function PhysicsBackdrop() {
  const { t } = useI18n();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' });
  const [playing, setPlaying] = useState(isPhysicsPlaying);
  const [sceneId, setSceneId] = useState(readSceneId);
  const [paused, setPaused] = useState(false);
  const [slow, setSlow] = useState(false);
  const [hoverName, setHoverName] = useState<string | null>(null);
  const [propsByScene, setPropsByScene] = useState(readPropsByScene);
  const [propsOpen, setPropsOpen] = useState(false);
  const [arranging, setArranging] = useState(false);
  const placed: readonly PlacedProp[] = propsByScene[sceneId] ?? [];
  // The engine effect rebuilds on this key, and reads the props through a ref.
  const propsKey = JSON.stringify(placed);
  const placedRef = useRef(placed);
  placedRef.current = placed;
  /** The motion of the scene just taken down, put back into the next build. */
  const simStateRef = useRef<SimState | null>(null);
  /** The scene whose camera is on screen: adding an object keeps the view. */
  const orbitSceneRef = useRef<string | null>(null);

  // Everything the frame loop and the input handlers share. A ref, so input
  // never re-renders React and React never restarts the loop.
  const live = useRef({
    mj: null as Mj | null,
    sim: null as Sim | null,
    orbit: null as Orbit | null,
    camera: null as THREE.PerspectiveCamera | null,
    grab: null as Grab | null,
    hoverBody: -1,
    paused: false,
    slow: false,
    playing: false,
    size: { w: 1, h: 1 },
    reset: null as null | (() => void),
    propDrag: null as PropDrag | null,
    hoverProp: -1,
  });
  live.current.paused = paused;
  live.current.slow = slow;
  live.current.playing = playing;

  useEffect(() => subscribePhysicsPlay(setPlaying), []);
  useEffect(() => markPhysicsBackdropMounted(), []);

  // ── Engine, renderer and frame loop: one lifetime per scene ───────────────
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    // The ref's object is created once and never replaced, so the cleanup
    // reads the same object through this name (react-hooks/exhaustive-deps).
    const state = live.current;
    let cancelled = false;
    let raf = 0;
    const scene3 = new THREE.Scene();
    const root = new THREE.Group();
    scene3.add(root);
    scene3.add(new THREE.HemisphereLight(0xc8d4ff, 0x1a1f33, 0.9));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(2, -3, 5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -3; sun.shadow.camera.right = 3;
    sun.shadow.camera.top = 3; sun.shadow.camera.bottom = -3;
    scene3.add(sun);
    const floorTex = checkerTexture();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 100);
    camera.up.set(0, 0, 1);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch (err) {
      setLoad({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
      floorTex.dispose();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    host.appendChild(renderer.domElement);

    const resize = () => {
      const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
      live.current.size = { w, h };
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    const scene = sceneById(sceneId);
    if (orbitSceneRef.current !== sceneId || !live.current.orbit) {
      live.current.orbit = { target: scene.target, azimuth: -Math.PI / 2 + 0.5, elevation: 0.32, distance: scene.distance };
      orbitSceneRef.current = sceneId;
    }
    live.current.camera = camera;
    live.current.grab = null;
    live.current.hoverBody = -1;

    let simTime = 0;
    let wallLast = performance.now();
    let fpsFrames = 0, fpsT0 = performance.now();

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const L = live.current;
      const sim = L.sim, mj = L.mj;
      if (!sim || !mj || !L.orbit) return;
      const wallDt = Math.min(MAX_FRAME_S, (now - wallLast) / 1000);
      wallLast = now;
      if (!L.paused) {
        const dt = sim.model.opt.timestep as number;
        const goal = simTime + wallDt * (L.slow ? SLOWMO : 1);
        const xfrc = sim.data.xfrc_applied as Float64Array;
        // The pointer does not move between substeps: one target per frame.
        const target = L.grab ? grabTarget(L, L.grab) : null;
        while (simTime + dt <= goal) {
          xfrc.fill(0);
          const g = L.grab;
          if (g) {
            const p = bodyPoint(sim, g.body, g.local);
            const vel: Vec3 = g.last ? scale(sub(p, g.last), 1 / dt) : [0, 0, 0];
            g.last = p;
            const xiposNow = sim.data.xipos as Float64Array;
            addHeldBodyDrag(xfrc, xiposNow, g.prevXipos, dt,
              sim.model.body_mass as Float64Array, sim.model.body_rootid as Int32Array, g.body, vel,
              HELD_BODY_DRAG, g.floating ? HELD_BODY_LIFT : 0);
            if (g.prevXipos) g.prevXipos.set(xiposNow); else g.prevXipos = Float64Array.from(xiposNow);
            if (target) {
              // Sized on the piece held and what hangs off it, not on the
              // whole ragdoll: 39 kg pulled through a 1.5 kg forearm made the
              // joint limits give way and shake (heldSpringMass).
              const root = (sim.model.body_rootid as Int32Array)[g.body] ?? g.body;
              const subtree = sim.model.body_subtreemass as Float64Array;
              const mass = g.floating ? heldSpringMass(subtree[root] ?? 0, subtree[g.body] ?? 0) : (subtree[root] ?? 0);
              const f = grabForce(target, p, vel, mass);
              const xipos = sim.data.xipos as Float64Array;
              const com: Vec3 = [xipos[g.body * 3] ?? 0, xipos[g.body * 3 + 1] ?? 0, xipos[g.body * 3 + 2] ?? 0];
              const tq = grabTorque(p, com, f);
              xfrc.set([f[0], f[1], f[2], tq[0], tq[1], tq[2]], g.body * 6);
            }
          }
          mj.mj_step(sim.model, sim.data);
          simTime += dt;
        }
        if (goal - simTime > dt * 50) simTime = goal; // never fall behind for ever
      }
      syncMeshes(sim, L.propDrag);
      const cam = cameraPosition(L.orbit);
      camera.position.set(cam[0], cam[1], cam[2]);
      camera.lookAt(L.orbit.target[0], L.orbit.target[1], L.orbit.target[2]);
      renderer.render(scene3, camera);
      fpsFrames++;
      if (now - fpsT0 >= 5000) {
        console.info(`[PHYSICS] ${scene.id}: ${(fpsFrames * 1000 / (now - fpsT0)).toFixed(0)} frames/s`);
        fpsFrames = 0; fpsT0 = now;
      }
    };

    setLoad({ kind: 'loading' });
    getMujoco().then(mj => {
      if (cancelled) return;
      live.current.mj = mj;
      try {
        live.current.sim = buildSim(mj, scene, placedRef.current, root, floorTex);
        const before = simStateRef.current;
        simStateRef.current = null;
        if (before && before.sceneId === scene.id) restoreSim(mj, live.current.sim.model, live.current.sim.data, live.current.sim.placed, before);
      } catch (err) {
        setLoad({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
        return;
      }
      live.current.reset = () => {
        const s = live.current.sim;
        if (!s) return;
        mj.mj_resetData(s.model, s.data);
        if (s.model.nkey > 0) mj.mj_resetDataKeyframe(s.model, s.data, 0);
        mj.mj_forward(s.model, s.data);
        live.current.grab = null;
        simTime = 0;
      };
      setLoad({ kind: 'ready' });
      wallLast = performance.now();
      raf = requestAnimationFrame(frame);
    }).catch((err: unknown) => {
      if (!cancelled) setLoad({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      const mjNow = state.mj, simNow = state.sim;
      if (mjNow && simNow) {
        try { simStateRef.current = snapshotSim(mjNow, simNow.model, simNow.data, simNow.placed, scene.id); }
        catch (err) { console.warn('[PHYSICS] could not keep the motion across the rebuild:', err); simStateRef.current = null; }
      }
      disposeSim(state.sim, root);
      state.sim = null;
      state.grab = null;
      state.propDrag = null;
      state.hoverProp = -1;
      state.reset = null;
      floorTex.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [sceneId, propsKey]);

  // ── Picking ───────────────────────────────────────────────────────────────
  const raycaster = useRef(new THREE.Raycaster());
  const ray = useCallback((sx: number, sy: number): { origin: Vec3; dir: Vec3 } | null => {
    const L = live.current;
    if (!L.camera) return null;
    const ndc = new THREE.Vector2((sx / L.size.w) * 2 - 1, -(sy / L.size.h) * 2 + 1);
    raycaster.current.setFromCamera(ndc, L.camera);
    const o = raycaster.current.ray.origin, d = raycaster.current.ray.direction;
    return { origin: [o.x, o.y, o.z], dir: [d.x, d.y, d.z] };
  }, []);

  /** The movable body under a point and where it was hit, or null. The world
   *  (body 0: floor, frames) is never grabbed. */
  const pick = useCallback((sx: number, sy: number, marginPx = 0): { body: number; point: Vec3 } | null => {
    const L = live.current;
    if (!L.camera || !L.sim) return null;
    if (!ray(sx, sy)) return null;
    const hits = raycaster.current.intersectObjects(L.sim.meshes, false);
    for (const h of hits) {
      const body = L.sim.bodyOf[L.sim.meshes.indexOf(h.object as THREE.Mesh)] ?? -1;
      if (body > 0) return { body, point: [h.point.x, h.point.y, h.point.z] };
    }
    if (marginPx <= 0) return null;
    // A near miss: the movable piece whose screen disc (bounding sphere seen
    // from the camera) is nearest, taken by its centre.
    const cam = L.camera;
    const halfH = L.size.h / 2;
    const focal = halfH / Math.tan((cam.fov * Math.PI) / 360);
    const discs: ScreenDisc[] = [];
    const v = new THREE.Vector3();
    const sim = L.sim;
    sim.meshes.forEach((m, i) => {
      if ((sim.bodyOf[i] ?? -1) <= 0 || !m.geometry) return;
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      const bs = m.geometry.boundingSphere;
      if (!bs) return;
      v.copy(bs.center).applyMatrix4(m.matrix);
      const depth = v.clone().applyMatrix4(cam.matrixWorldInverse).z;
      if (depth >= 0) return; // behind the camera
      const r = (bs.radius * focal) / -depth;
      v.project(cam);
      discs.push({ id: i, x: (v.x + 1) * L.size.w / 2, y: (1 - v.y) * halfH, r });
    });
    const idx = nearestDisc(discs, sx, sy, marginPx);
    if (idx === null) return null;
    const m = L.sim.meshes[idx];
    const body = L.sim.bodyOf[idx];
    if (!m || body === undefined) return null;
    const c = (m.geometry.boundingSphere?.center.clone() ?? new THREE.Vector3()).applyMatrix4(m.matrix);
    return { body, point: [c.x, c.y, c.z] };
  }, [ray]);

  const bodyName = useCallback((body: number): string | null => {
    const L = live.current;
    if (!L.mj || !L.sim || body <= 0) return null;
    try { return L.mj.mj_id2name(L.sim.model, L.mj.mjtObj.mjOBJ_BODY.value, body) || null; }
    catch (err) { console.warn('[PHYSICS] could not name body', body, err); return null; }
  }, []);

  const setHover = useCallback((body: number) => {
    const L = live.current;
    if (L.hoverBody === body || !L.sim) return;
    L.hoverBody = body;
    const sim = L.sim;
    sim.meshes.forEach((m, i) => {
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat.emissive) mat.emissive.setHex(sim.bodyOf[i] === body && body > 0 ? 0x3a3060 : 0x000000);
    });
    setHoverName(bodyName(body));
  }, [bodyName]);

  /** Light up every piece of the n-th prop (arrange mode), or nothing at -1. */
  const setHoverProp = useCallback((n: number) => {
    const L = live.current;
    if (L.hoverProp === n || !L.sim) return;
    L.hoverProp = n;
    const propOf = L.sim.propOf;
    L.sim.meshes.forEach((m, i) => {
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat.emissive) mat.emissive.setHex(n >= 0 && propOf[i] === n ? 0x3a3060 : 0x000000);
    });
    const prop = n >= 0 ? propById(placedRef.current[n]?.id ?? '') : null;
    setHoverName(prop ? t(prop.nameKey) : null);
  }, [t]);

  /** The added prop whose piece is the first thing under a point, and where
   *  it was hit; null when that first thing is not a prop. */
  const pickProp = useCallback((sx: number, sy: number): { n: number; point: Vec3 } | null => {
    const L = live.current;
    if (!L.sim || !ray(sx, sy)) return null;
    const hit = raycaster.current.intersectObjects(L.sim.meshes, false)[0];
    if (!hit) return null;
    const n = L.sim.propOf[L.sim.meshes.indexOf(hit.object as THREE.Mesh)] ?? -1;
    return n >= 0 ? { n, point: [hit.point.x, hit.point.y, hit.point.z] } : null;
  }, [ray]);

  /** Where a point of the screen meets the level z = h, or null when the ray
   *  never does (above the horizon for a level below the eye). */
  const levelPoint = useCallback((sx: number, sy: number, h: number): Vec3 | null => {
    const r = ray(sx, sy);
    return r ? rayPlane(r.origin, r.dir, [0, 0, h], [0, 0, 1]) : null;
  }, [ray]);

  const startGrab = useCallback((sx: number, sy: number, marginPx = MOUSE_PICK_PX): boolean => {
    const L = live.current;
    const hit = pick(sx, sy, marginPx);
    if (!hit || !L.sim || !L.orbit) return false;
    const xpos = L.sim.data.xpos as Float64Array;
    const xmat = L.sim.data.xmat as Float64Array;
    const origin: Vec3 = [xpos[hit.body * 3] ?? 0, xpos[hit.body * 3 + 1] ?? 0, xpos[hit.body * 3 + 2] ?? 0];
    const local = matTVec(xmat.subarray(hit.body * 9, hit.body * 9 + 9), sub(hit.point, origin));
    const planeDist = dot(sub(hit.point, cameraPosition(L.orbit)), cameraForward(L.orbit));
    const m = L.sim.model;
    const root = (m.body_rootid as Int32Array)[hit.body] ?? hit.body;
    const floating = ((m.body_jntnum as Int32Array)[root] ?? 0) > 0
      && (m.jnt_type as Int32Array)[(m.body_jntadr as Int32Array)[root] ?? 0] === 0; // mjJNT_FREE
    L.grab = { body: hit.body, local, planeDist, sx, sy, last: null, prevXipos: null, floating };
    setHover(hit.body);
    return true;
  }, [pick, setHover]);

  const endGrab = useCallback(() => { live.current.grab = null; }, []);

  const recenter = useCallback(() => {
    const scene = sceneById(sceneId);
    const L = live.current;
    if (L.orbit) L.orbit = { ...L.orbit, target: scene.target, distance: scene.distance };
  }, [sceneId]);

  const changeScene = useCallback((step: 1 | -1) => {
    const next = stepScene(sceneId, step);
    writeSceneId(next.id);
    setSceneId(next.id);
  }, [sceneId]);

  const updateProps = useCallback((next: PlacedProp[]) => {
    setPropsByScene(prev => {
      const out = { ...prev };
      if (next.length) out[sceneId] = next; else delete out[sceneId];
      writePropsByScene(out);
      return out;
    });
  }, [sceneId]);
  const onAddProp = (id: string) => {
    const next = addProp(placed, id);
    if (next) updateProps(next);
  };

  // ── Play mode: the windows fade, the gestures come here ───────────────────
  useEffect(() => {
    if (!playing) return;
    const state = live.current;
    document.body.classList.add('mnemo-physics-play');
    const unregister = registerGestureClient(PHYSICS_SURFACE_ID, {
      takes: ['orbit', 'depth', 'zoom', 'point', 'select', 'next', 'prev', 'recenter'],
      locate: (x, y) => {
        const r = hostRef.current?.getBoundingClientRect();
        if (!r || x < r.left || y < r.top || x > r.right || y > r.bottom) return null;
        return { x: x - r.left, y: y - r.top };
      },
      receive: msg => {
        const L = live.current;
        if (!L.orbit) return false;
        switch (msg.kind) {
          case 'orbit':
            if (L.grab) { L.grab.sx += msg.dx; L.grab.sy += msg.dy; }
            else L.orbit = orbitBy(L.orbit, msg.dx, msg.dy);
            return true;
          case 'zoom': L.orbit = zoomBy(L.orbit, msg.factor); return true;
          case 'depth':
            if (L.grab) L.grab.planeDist = depthStep(L.grab.planeDist, msg.factor);
            else L.orbit = zoomBy(L.orbit, msg.factor);
            return true;
          case 'point':
            // Same margin as the grab: what lights up is what a pinch takes.
            setHover(msg.x === null || msg.y === null ? -1 : (pick(msg.x, msg.y, GESTURE_PICK_PX)?.body ?? -1));
            return true;
          case 'select': return startGrab(msg.x, msg.y, GESTURE_PICK_PX);
          case 'next': changeScene(1); return true;
          case 'prev': changeScene(-1); return true;
          case 'recenter': recenter(); return true;
          default: return false;
        }
      },
      grabStart: (x, y) => startGrab(x, y, GESTURE_PICK_PX),
      onSelectEnd: endGrab,
    });
    setBackgroundGestureSurface(PHYSICS_SURFACE_ID);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPhysicsPlaying(false); };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      setBackgroundGestureSurface(null);
      unregister();
      document.body.classList.remove('mnemo-physics-play');
      state.grab = null;
    };
  }, [playing, pick, setHover, startGrab, endGrab, changeScene, recenter]);

  useEffect(() => { if (!playing) setArranging(false); }, [playing]);
  useEffect(() => {
    // Switching mode: nothing stays lit from the other one.
    setHover(-1);
    setHoverProp(-1);
  }, [arranging, setHover, setHoverProp]);

  // Leaving the layer (unmount) must never leave the board taken.
  useEffect(() => () => { setPhysicsPlaying(false); }, []);

  // ── Mouse, in play mode only ───────────────────────────────────────────────
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  const local = (e: { clientX: number; clientY: number }) => {
    const r = hostRef.current?.getBoundingClientRect();
    return r ? { x: e.clientX - r.left, y: e.clientY - r.top } : { x: e.clientX, y: e.clientY };
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const p = local(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: p.x, y: p.y, id: e.pointerId };
    if (!arranging) { startGrab(p.x, p.y); return; }
    const L = live.current;
    if (L.propDrag) return; // the previous one is still being rebuilt
    const hit = pickProp(p.x, p.y);
    const pp = hit ? placedRef.current[hit.n] : undefined;
    if (!hit || !pp) return; // empty space: the drag turns the camera
    const [hx, hy, hz] = hit.point;
    L.propDrag = {
      n: hit.n, pointerId: e.pointerId, ox: pp.x, oy: pp.y, oyaw: pp.yawDeg,
      x: pp.x, y: pp.y, yawDeg: pp.yawDeg, z: hz, dx: hx - pp.x, dy: hy - pp.y, committed: false,
    };
    setHoverProp(hit.n);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = local(e);
    const L = live.current;
    const d = drag.current;
    const pd = L.propDrag;
    if (pd && !pd.committed && pd.pointerId === e.pointerId) {
      const f = levelPoint(p.x, p.y, pd.z);
      if (f) {
        const pose = clampPose(f[0] - pd.dx, f[1] - pd.dy, pd.yawDeg);
        pd.x = pose.x; pd.y = pose.y;
      }
      return;
    }
    if (d && d.id === e.pointerId) {
      if (L.grab) { L.grab.sx = p.x; L.grab.sy = p.y; }
      else if (L.orbit) L.orbit = orbitBy(L.orbit, p.x - d.x, p.y - d.y);
      d.x = p.x; d.y = p.y;
    } else if (arranging) {
      setHoverProp(pickProp(p.x, p.y)?.n ?? -1);
    } else {
      setHover(pick(p.x, p.y, MOUSE_PICK_PX)?.body ?? -1);
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    endGrab();
    const pd = live.current.propDrag;
    if (!pd || pd.committed || pd.pointerId !== e.pointerId) return;
    const moved = pd.x !== pd.ox || pd.y !== pd.oy || pd.yawDeg !== pd.oyaw;
    if (!moved) { live.current.propDrag = null; return; }
    // Kept drawn where it was put until the rebuild (which clears it) lands.
    pd.committed = true;
    updateProps(moveProp(placedRef.current, pd.n, pd.x, pd.y, pd.yawDeg));
  };
  const onWheel = (e: React.WheelEvent) => {
    const L = live.current;
    const factor = e.deltaY < 0 ? WHEEL_ZOOM : 1 / WHEEL_ZOOM;
    const pd = L.propDrag;
    if (pd && !pd.committed) {
      pd.yawDeg = clampPose(pd.x, pd.y, pd.yawDeg + (e.deltaY < 0 ? ARRANGE_TURN_DEG : -ARRANGE_TURN_DEG)).yawDeg;
      return;
    }
    if (L.grab) L.grab.planeDist = depthStep(L.grab.planeDist, factor);
    else if (L.orbit) L.orbit = zoomBy(L.orbit, factor);
  };

  const scene = sceneById(sceneId);
  const btn: React.CSSProperties = {
    padding: '6px 12px', borderRadius: '8px', cursor: 'pointer', fontSize: '12px',
    background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
  };

  return (
    <>
      <div ref={hostRef} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
      {load.kind === 'error' && (
        <div role="alert" style={{
          position: 'absolute', left: '50%', bottom: '24px', transform: 'translateX(-50%)',
          padding: '8px 14px', borderRadius: '8px', fontSize: '12px',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
        }}>
          {t('physics.error', { error: load.message })}
        </div>
      )}
      {playing && createPortal(
        <div
          data-physics-play=""
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onWheel={onWheel}
          onContextMenu={e => e.preventDefault()}
          style={{ position: 'fixed', inset: 0, zIndex: 9000, cursor: hoverName ? 'grab' : 'default', touchAction: 'none' }}
        >
          <style>{`body.mnemo-physics-play [data-widget-id]{opacity:.08!important;pointer-events:none!important;transition:opacity 200ms ease-out}`}</style>
          <div
            onPointerDown={e => e.stopPropagation()}
            onWheel={e => e.stopPropagation()}
            style={{
              position: 'absolute', top: '16px', left: '50%', transform: 'translateX(-50%)',
              display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', justifyContent: 'center',
              padding: '8px', borderRadius: '12px', maxWidth: 'calc(100vw - 32px)',
              background: 'var(--bg-glass, var(--bg-surface))', border: '1px solid var(--border-subtle)',
            }}
          >
            <button style={btn} onClick={() => changeScene(-1)} aria-label={t('physics.prev')}>‹</button>
            <span style={{ fontSize: '12px', color: 'var(--text-primary)', minWidth: '140px', textAlign: 'center' }}>
              {t(scene.nameKey)}
            </span>
            <button style={btn} onClick={() => changeScene(1)} aria-label={t('physics.next')}>›</button>
            <button style={btn} onClick={() => setPaused(p => !p)}>{paused ? t('physics.resume') : t('physics.pause')}</button>
            <button style={{ ...btn, borderColor: slow ? 'var(--border-focus)' : 'var(--border-subtle)' }} aria-pressed={slow} onClick={() => setSlow(s => !s)}>
              {t('physics.slowmo')}
            </button>
            <button style={btn} onClick={() => live.current.reset?.()}>{t('physics.reset')}</button>
            <button style={btn} onClick={recenter}>{t('physics.recenter')}</button>
            <button
              style={{ ...btn, borderColor: propsOpen ? 'var(--border-focus)' : 'var(--border-subtle)' }}
              aria-pressed={propsOpen}
              aria-expanded={propsOpen}
              onClick={() => setPropsOpen(o => !o)}
            >
              {t('physics.props.button', { count: placed.length, max: MAX_PROPS })}
            </button>
            {placed.length > 0 && (
              <button
                style={{ ...btn, borderColor: arranging ? 'var(--border-focus)' : 'var(--border-subtle)' }}
                aria-pressed={arranging}
                onClick={() => setArranging(a => !a)}
              >
                {t('physics.props.arrange')}
              </button>
            )}
            <button style={{ ...btn, borderColor: 'var(--border-focus)' }} onClick={() => setPhysicsPlaying(false)}>{t('physics.exit')}</button>
          </div>
          {propsOpen && (
            <div
              role="dialog"
              aria-label={t('physics.props.title')}
              onPointerDown={e => e.stopPropagation()}
              onWheel={e => e.stopPropagation()}
              style={{
                position: 'absolute', top: '72px', left: '50%', transform: 'translateX(-50%)',
                width: 'min(560px, calc(100vw - 32px))', maxHeight: 'calc(100vh - 140px)', overflowY: 'auto',
                padding: '12px', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '10px',
                background: 'var(--bg-glass, var(--bg-surface))', border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                {placed.length >= MAX_PROPS ? t('physics.props.full', { max: MAX_PROPS }) : t('physics.props.addHint')}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {PHYSICS_PROPS.map(p => (
                  <button key={p.id} style={btn} disabled={placed.length >= MAX_PROPS} onClick={() => onAddProp(p.id)}>
                    + {t(p.nameKey)}
                  </button>
                ))}
              </div>
              {placed.length > 0 && (
                <>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{t('physics.props.placed')}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {placed.map((pp, n) => {
                      const prop = propById(pp.id);
                      if (!prop) return null;
                      return (
                        <button
                          key={`${n}-${prop.id}`}
                          style={btn}
                          aria-label={t('physics.props.remove', { name: t(prop.nameKey) })}
                          onClick={() => updateProps(removeProp(placed, n))}
                        >
                          {t(prop.nameKey)} ×
                        </button>
                      );
                    })}
                    <button style={btn} onClick={() => updateProps([])}>{t('physics.props.clear')}</button>
                  </div>
                </>
              )}
            </div>
          )}
          <div style={{
            position: 'absolute', bottom: '16px', left: '50%', transform: 'translateX(-50%)',
            fontSize: '11px', color: 'var(--text-muted)', textAlign: 'center', pointerEvents: 'none',
            maxWidth: 'calc(100vw - 32px)',
          }}>
            {load.kind === 'loading' ? t('physics.loading') : hoverName ?? t(arranging ? 'physics.props.arrangeHint' : 'physics.hint')}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/** Where the pointer asks the held point to be: the pointer's ray met with
 *  the grab plane (facing the camera, at the held distance). */
function grabTarget(L: { orbit: Orbit | null; camera: THREE.PerspectiveCamera | null; size: { w: number; h: number } }, g: Grab): Vec3 | null {
  if (!L.orbit || !L.camera) return null;
  const ndc = new THREE.Vector3((g.sx / L.size.w) * 2 - 1, -(g.sy / L.size.h) * 2 + 1, 0.5).unproject(L.camera);
  const cam = cameraPosition(L.orbit);
  const dir = sub([ndc.x, ndc.y, ndc.z], cam);
  const fwd = cameraForward(L.orbit);
  const planePoint = add(cam, scale(fwd, g.planeDist));
  return rayPlane(cam, dir, planePoint, fwd);
}
