// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * physicsState — the motion of a physics scene kept across a rebuild
 * (EXPERIMENTAL). Adding, moving or taking away an object compiles a new
 * model; without this, every such gesture restarted the whole scene (the
 * ragdoll stood up again, the pendulums swung from the top). Field
 * 2026-10-04: « la scène saute ».
 *
 * Kept by body NAME, never by index: the props are appended after the
 * scene's own bodies, so names are stable where indices are not.
 *
 * No React and no three.js: measured against the real engine in Node.
 *
 * @module components/canvas/physics/physicsState
 */
import type { MujocoModule } from './mujocoRuntime';
import { keepsState, type PlacedProp } from './physicsProps';

type Mj = MujocoModule;
// The bindings type the model and data as `any`.
type Model = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Data = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Where every jointed body was, by name, when a scene was taken down. */
export interface SimState {
  sceneId: string;
  placed: readonly PlacedProp[];
  bodies: Map<string, { qpos: number[]; qvel: number[]; types: number[] }>;
}

/** qpos and qvel sizes of a joint type: free, ball, slide, hinge. */
const JOINT_NQ = [7, 4, 1, 1];
const JOINT_NV = [6, 3, 1, 1];

/** Take down the motion of every jointed body of `sim`, by body name. */
export function snapshotSim(mj: Mj, m: Model, data: Data, placed: readonly PlacedProp[], sceneId: string): SimState {
  const qpos = data.qpos as Float64Array, qvel = data.qvel as Float64Array;
  const bodies: SimState['bodies'] = new Map();
  for (let b = 1; b < m.nbody; b++) {
    const num = (m.body_jntnum as Int32Array)[b] ?? 0;
    if (!num) continue;
    let name: string | null = null;
    try { name = mj.mj_id2name(m, mj.mjtObj.mjOBJ_BODY.value, b) || null; }
    catch (err) { console.warn('[PHYSICS] could not name body', b, err); }
    if (!name) continue;
    const adr = (m.body_jntadr as Int32Array)[b] ?? 0;
    const st = { qpos: [] as number[], qvel: [] as number[], types: [] as number[] };
    for (let j = adr; j < adr + num; j++) {
      const type = (m.jnt_type as Int32Array)[j] ?? 3;
      const qa = (m.jnt_qposadr as Int32Array)[j] ?? 0, va = (m.jnt_dofadr as Int32Array)[j] ?? 0;
      st.types.push(type);
      st.qpos.push(...qpos.subarray(qa, qa + (JOINT_NQ[type] ?? 1)));
      st.qvel.push(...qvel.subarray(va, va + (JOINT_NV[type] ?? 1)));
    }
    bodies.set(name, st);
  }
  return { sceneId, placed, bodies };
}

/**
 * Put the motion taken down back into a rebuilt `sim`, body by body, so adding
 * or moving one object does not restart the whole scene. A body whose joints
 * changed, or that belongs to a prop that moved (keepsState), starts fresh.
 * @returns how many bodies kept their motion.
 */
export function restoreSim(mj: Mj, m: Model, data: Data, placed: readonly PlacedProp[], st: SimState): number {
  const qpos = data.qpos as Float64Array, qvel = data.qvel as Float64Array;
  let kept = 0;
  for (let b = 1; b < m.nbody; b++) {
    const num = (m.body_jntnum as Int32Array)[b] ?? 0;
    if (!num) continue;
    let name: string | null = null;
    try { name = mj.mj_id2name(m, mj.mjtObj.mjOBJ_BODY.value, b) || null; }
    catch (err) { console.warn('[PHYSICS] could not name body', b, err); }
    const old = name ? st.bodies.get(name) : undefined;
    if (!name || !old || !keepsState(name, st.placed, placed)) continue;
    const adr = (m.body_jntadr as Int32Array)[b] ?? 0;
    const types = Array.from({ length: num }, (_, k) => (m.jnt_type as Int32Array)[adr + k] ?? 3);
    if (types.length !== old.types.length || types.some((t, k) => t !== old.types[k])) continue;
    let qi = 0, vi = 0;
    for (let k = 0; k < num; k++) {
      const j = adr + k, type = types[k] ?? 3;
      const nq = JOINT_NQ[type] ?? 1, nv = JOINT_NV[type] ?? 1;
      qpos.set(old.qpos.slice(qi, qi + nq), (m.jnt_qposadr as Int32Array)[j] ?? 0);
      qvel.set(old.qvel.slice(vi, vi + nv), (m.jnt_dofadr as Int32Array)[j] ?? 0);
      qi += nq; vi += nv;
    }
    kept++;
  }
  mj.mj_forward(m, data);
  return kept;
}
