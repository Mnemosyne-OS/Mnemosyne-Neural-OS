// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Per-frame draw routines for the WebGL Neural Graph — node instancing,
 * synapse lines, comet flows, and click-spark decay.
 */
import * as THREE from 'three';
import { getSpineColor } from '../../lib/spineColors';
import { GraphNode, GraphLink, SparkMesh } from './neuralTypes';
import { MountContext } from './neuralGraphWebGLUtils';

// Node sizing parameters (identical to 2D for layout parity)
const NODE_R_MIN = 4;
const NODE_R_MAX = 10;

/**
 * Updates Three.js InstancedMesh matrices and colors for the nodes.
 */
export function drawWebGLNodes(
  mount: MountContext,
  nodes: GraphNode[],
  shouldUpdate: boolean,
  frame: number,
  runPhysics: boolean,
  pulseRate: number,
  // [VAULT-LENS] Lens-aware tint (origin vault vs spine); defaults to spine.
  colorFor: (n: GraphNode) => string = (n) => getSpineColor(n.spineType)
) {
  if (!shouldUpdate) return;

  const dummy = new THREE.Object3D();
  const maxDegree = Math.max(1, ...nodes.map(n => n.degree));
  const { instancedMesh, nucleusMesh, haloMesh } = mount;

  const sizeScaleFactor = nodes.length > 1500 ? Math.sqrt(1500 / nodes.length) : 1.0;
  const isPulsing = pulseRate > 0 && nodes.length <= 8000;

  const updateCore = runPhysics || !nucleusMesh?.userData?.initialized;
  const updateHalo = runPhysics || isPulsing || !haloMesh?.userData?.initialized;

  if (!updateCore && !updateHalo) return;

  nodes.forEach((n, idx) => {
    const baseRadius = (NODE_R_MIN + (NODE_R_MAX - NODE_R_MIN) * (n.degree / maxDegree)) * sizeScaleFactor;

    if (updateCore) {
      // Core Sphere (Cytoplasm)
      dummy.position.set(n.x, n.y, n.z);
      dummy.scale.set(baseRadius, baseRadius, baseRadius);
      dummy.updateMatrix();
      instancedMesh.setMatrixAt(idx, dummy.matrix);

      // Dark Nucleus (Inside)
      const nucleusRadius = baseRadius * 0.38;
      dummy.scale.set(nucleusRadius, nucleusRadius, nucleusRadius);
      dummy.updateMatrix();
      if (nucleusMesh) {
        nucleusMesh.setMatrixAt(idx, dummy.matrix);
      }

      // Assign colors dynamically (spine type, or origin vault under that lens)
      const hexColor = colorFor(n);
      const colObj = new THREE.Color(hexColor);
      instancedMesh.setColorAt(idx, colObj);
    }

    if (updateHalo && haloMesh) {
      // Breathing Halo
      const pulse = isPulsing ? (1.35 + 0.12 * Math.sin(frame * 0.05 * pulseRate + idx)) : 1.35;
      dummy.position.set(n.x, n.y, n.z);
      dummy.scale.set(baseRadius * pulse, baseRadius * pulse, baseRadius * pulse);
      dummy.updateMatrix();
      haloMesh.setMatrixAt(idx, dummy.matrix);

      const hexColor = colorFor(n);
      const colObj = new THREE.Color(hexColor);
      haloMesh.setColorAt(idx, colObj);
    }
  });

  if (updateCore) {
    instancedMesh.instanceMatrix.needsUpdate = true;
    if (instancedMesh.instanceColor) {
      instancedMesh.instanceColor.needsUpdate = true;
    }
    if (nucleusMesh) {
      nucleusMesh.instanceMatrix.needsUpdate = true;
    }
    if (nucleusMesh) {
      nucleusMesh.userData.initialized = true;
    }
  }

  if (updateHalo && haloMesh) {
    haloMesh.instanceMatrix.needsUpdate = true;
    if (haloMesh.instanceColor) {
      haloMesh.instanceColor.needsUpdate = true;
    }
    haloMesh.userData.initialized = true;
  }
}

/**
 * Draws synapses using line segment vertex colors.
 */
export function drawWebGLSynapses(
  mount: MountContext,
  links: GraphLink[],
  nodeMap: Map<number, GraphNode>,
  shouldUpdate: boolean
) {
  if (!shouldUpdate) return;

  const { lines } = mount;
  const positions: number[] = [];
  const colors: number[] = [];

  links.forEach(l => {
    const pa = nodeMap.get(l.source);
    const pb = nodeMap.get(l.target);
    if (pa && pb) {
      positions.push(pa.x, pa.y, pa.z);
      positions.push(pb.x, pb.y, pb.z);

      const colA = new THREE.Color(getSpineColor(pa.spineType));
      const colB = new THREE.Color(getSpineColor(pb.spineType));
      colors.push(colA.r, colA.g, colA.b);
      colors.push(colB.r, colB.g, colB.b);
    }
  });

  lines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  lines.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  lines.geometry.computeBoundingSphere();
  lines.geometry.computeBoundingBox();
}

/**
 * Draws animated comets along curved quadratic bezier paths.
 */
export function drawWebGLComets(
  mount: MountContext,
  links: GraphLink[],
  nodeMap: Map<number, GraphNode>,
  isDark: boolean
) {
  const { cometsGroup } = mount;
  const maxComets = Math.min(links.length, 300);

  // Initialize shared geometry/material for comets on the group if they don't exist
  if (!cometsGroup.userData.geom) {
    cometsGroup.userData.geom = new THREE.SphereGeometry(1.6, 8, 8);
  }
  if (!cometsGroup.userData.mat) {
    cometsGroup.userData.mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, // Will be set per-frame
      transparent: true,
      blending: THREE.AdditiveBlending,
    });
  }

  while (cometsGroup.children.length > maxComets) {
    const child = cometsGroup.children[cometsGroup.children.length - 1] as THREE.Mesh;
    if (child) {
      cometsGroup.remove(child);
      // We don't dispose the geometry/material here because they are shared!
    }
  }

  const signalColor = isDark ? new THREE.Color(0x00e5ff) : new THREE.Color(0x007aff);

  for (let idx = 0; idx < maxComets; idx++) {
    const l = links[idx];
    if (!l) break;

    let cometMesh = cometsGroup.children[idx] as THREE.Mesh;
    const pa = nodeMap.get(l.source);
    const pb = nodeMap.get(l.target);
    if (!pa || !pb) continue;

    if (!cometMesh) {
      cometMesh = new THREE.Mesh(cometsGroup.userData.geom, cometsGroup.userData.mat);
      cometsGroup.add(cometMesh);
    }
    
    // Ensure the material has the correct color
    if ((cometMesh.material as THREE.MeshBasicMaterial).color.getHex() !== signalColor.getHex()) {
        (cometMesh.material as THREE.MeshBasicMaterial).color.copy(signalColor);
    }

    // Interpolate position along the synapse line using a quadratic curve
    const t = l.flowOffset;
    const mx = (pa.x + pb.x) / 2;
    const my = (pa.y + pb.y) / 2;
    const mz = (pa.z + pb.z) / 2;
    
    const bendHeight = 15;
    const cx = mx;
    const cy = my + bendHeight;
    const cz = mz;

    const rx = (1 - t) * (1 - t) * pa.x + 2 * (1 - t) * t * cx + t * t * pb.x;
    const ry = (1 - t) * (1 - t) * pa.y + 2 * (1 - t) * t * cy + t * t * pb.y;
    const rz = (1 - t) * (1 - t) * pa.z + 2 * (1 - t) * t * cz + t * t * pb.z;

    cometMesh.position.set(rx, ry, rz);
    const opacity = Math.sin(t * Math.PI) * 0.8;
    (cometMesh.material as THREE.MeshBasicMaterial).opacity = opacity;
  }
}

/**
 * How many spark meshes may live at once.
 *
 * Each spark owns a material (they fade at different rates, so they cannot
 * share one), and a burst is 35 per node. Without a ceiling, holding a focus
 * gesture down would grow the group and the material count without limit — the
 * comet pass caps itself the same way, for the same reason.
 */
const MAX_SPARKS = 400;

/** One burst, in the 2D path's numbers so the two renderers agree. */
const SPARKS_PER_BURST = 35;

/**
 * Throws a burst of sparks out of a node.
 *
 * 🚨 Until 2026-09-04 nothing in the app ever added a mesh to `sparksGroup`.
 * The `SparkMesh` type, the gravity-and-friction update below, its per-spark
 * material disposal and the teardown line for the shared geometry were all
 * present and all inert: `updateWebGLSparks` walked an empty group sixty times
 * a second, and `sparksGroup.userData.geom` was never assigned, so that
 * teardown line had never disposed anything. Focusing a link made sparks on the
 * 2D canvas and silently nothing in WebGL.
 *
 * The numbers are the 2D path's own (`useGraphInteraction`: 35 particles, speed
 * 1.8-4.2, alpha 1, size 1.5-3.5) rather than new ones, because the point is
 * that the two renderers do the same thing. The third axis is the only addition
 * a flat canvas could not have: the update step already reads `vz`.
 */
export function spawnWebGLSparks(mount: MountContext, node: GraphNode): void {
  const { sparksGroup } = mount;

  // Lazily created and kept on the group, exactly like the comets' — this is
  // also what makes the teardown in NeuralGraphWebGL a real disposal.
  if (!sparksGroup.userData.geom) {
    sparksGroup.userData.geom = new THREE.SphereGeometry(1, 6, 6);
  }
  const geom = sparksGroup.userData.geom as THREE.SphereGeometry;
  const color = new THREE.Color(getSpineColor(node.spineType));

  for (let i = 0; i < SPARKS_PER_BURST; i++) {
    // Drop the oldest rather than refuse the newest: the burst a person just
    // asked for is the one that has to be visible.
    if (sparksGroup.children.length >= MAX_SPARKS) {
      const oldest = sparksGroup.children[0] as THREE.Mesh | undefined;
      if (oldest) {
        sparksGroup.remove(oldest);
        (oldest.material as THREE.Material | undefined)?.dispose();
      }
    }

    // A direction on the sphere, not on a circle: a flat spray would read as a
    // decal pasted on the scene as soon as the camera moves.
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const speed = 1.8 + Math.random() * 4.2;

    const mesh = new THREE.Mesh(
      geom,
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    ) as unknown as SparkMesh;

    mesh.position.set(node.x, node.y, node.z);
    const size = 1.5 + Math.random() * 3.5;
    mesh.scale.setScalar(size * 0.5);
    mesh.userData = {
      vx: Math.sin(phi) * Math.cos(theta) * speed,
      vy: Math.cos(phi) * speed,
      vz: Math.sin(phi) * Math.sin(theta) * speed,
      alpha: 1,
    };
    sparksGroup.add(mesh);
  }
}

/**
 * Updates click spark explosions with physics drift and transparency decay.
 */
export function updateWebGLSparks(mount: MountContext) {
  const { sparksGroup } = mount;

  for (let i = sparksGroup.children.length - 1; i >= 0; i--) {
    const sMesh = sparksGroup.children[i] as unknown as SparkMesh;
    if (!sMesh) continue;
    sMesh.position.x += sMesh.userData.vx;
    sMesh.position.y += sMesh.userData.vy;
    sMesh.position.z += sMesh.userData.vz;
    sMesh.userData.vy -= 0.05; // Gravity
    sMesh.userData.vx *= 0.98; // Friction
    sMesh.userData.vy *= 0.98;
    sMesh.userData.vz *= 0.98;
    sMesh.userData.alpha -= 0.02;

    if (sMesh.userData.alpha <= 0) {
      sparksGroup.remove(sMesh);
      // Spark geometry is shared, so don't dispose geometry, but DO dispose its unique material
      if (sMesh.material) {
        (sMesh.material as THREE.Material).dispose();
      }
    } else {
      (sMesh.material as THREE.MeshBasicMaterial).opacity = sMesh.userData.alpha;
    }
  }
}

