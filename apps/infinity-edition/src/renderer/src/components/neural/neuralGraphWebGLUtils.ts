// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/**
 * Interface representing the WebGL context references mounted on the component.
 */
export interface MountContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  /** Pivot wrapping all graph content so it can tumble on every axis. */
  pivot: THREE.Group;
  instancedMesh: THREE.InstancedMesh;
  nucleusMesh: THREE.InstancedMesh;
  haloMesh: THREE.InstancedMesh;
  lines: THREE.LineSegments;
  cometsGroup: THREE.Group;
  sparksGroup: THREE.Group;
  raycaster: THREE.Raycaster;
  mouse: THREE.Vector2;
}

/**
 * Whether a container of w × h needs the renderer resized. False for an
 * unmeasured box (0) and for the size already applied: setSize reallocates the
 * WebGL drawing buffer even at an identical size, 410-523 ms on the packaged
 * E43 build (2026-10-06).
 */
export function shouldResizeRenderer(
  renderer: Pick<THREE.WebGLRenderer, 'getSize'>,
  w: number,
  h: number,
): boolean {
  if (!(w > 0) || !(h > 0)) return false;
  const current = renderer.getSize(new THREE.Vector2());
  return current.x !== w || current.y !== h;
}

/**
 * Initializes the Three.js scene, camera, lights, controls, and geometry meshes.
 */
export function initializeThreeScene(
  container: HTMLDivElement,
  isDark: boolean,
  infiniteDepth: boolean,
  onSceneReady: (context: MountContext) => void
) {
  const w = container.clientWidth || 900;
  const h = container.clientHeight || 700;

  const scene = new THREE.Scene();
  scene.background = null;

  const ambientLight = new THREE.AmbientLight(isDark ? 0x222222 : 0x777777);
  scene.add(ambientLight);

  const camera = new THREE.PerspectiveCamera(45, w / h, 1, 3000);
  camera.position.set(0, 0, 600);

  const cameraLight = new THREE.PointLight(0xffffff, 1.8, 1500);
  camera.add(cameraLight);
  scene.add(camera);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  // Pixel ratio FIRST: setPixelRatio re-runs setSize, and every setSize
  // reallocates the drawing buffer — 410-523 ms each on the packaged E43 build
  // (renderer profile, 2026-10-06). The old order allocated it twice at mount.
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(w, h);
  // checkShaderErrors asks the GPU, synchronously, for each program's link
  // status and info log, so the window waits for every shader to compile:
  // 1.09 s when the map opened (renderer profile, packaged E43, 2026-10-06).
  // The map's shaders are fixed — there is nothing to diagnose on a user's
  // machine — so it stays on in dev only, where a broken shader must shout.
  renderer.debug.checkShaderErrors = !import.meta.env.PROD;
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.maxDistance = infiniteDepth ? 8000 : 1500;
  controls.minDistance = infiniteDepth ? 10 : 100;
  controls.target.set(0, 0, 0);

  // All graph content lives under a pivot group so it can tumble on every axis
  // independently of the camera (OrbitControls only spins around the Y axis).
  const pivot = new THREE.Group();
  scene.add(pivot);

  const geometry = new THREE.SphereGeometry(1, 16, 16);
  const material = new THREE.MeshPhongMaterial({
    shininess: 120, specular: 0xffffff, transparent: true, opacity: 0.8,
  });
  const instancedMesh = new THREE.InstancedMesh(geometry, material, 0);
  pivot.add(instancedMesh);

  const nucleusMaterial = new THREE.MeshBasicMaterial({ color: 0x050508 });
  const nucleusMesh = new THREE.InstancedMesh(geometry, nucleusMaterial, 0);
  pivot.add(nucleusMesh);

  const haloMaterial = new THREE.MeshBasicMaterial({
    transparent: true, opacity: 0.15, blending: THREE.AdditiveBlending, side: THREE.BackSide,
  });
  const haloMesh = new THREE.InstancedMesh(geometry, haloMaterial, 0);
  pivot.add(haloMesh);

  const lineMat = new THREE.LineBasicMaterial({
    transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, vertexColors: true,
  });
  const lineGeom = new THREE.BufferGeometry();
  const lines = new THREE.LineSegments(lineGeom, lineMat);
  pivot.add(lines);

  const cometsGroup = new THREE.Group();
  pivot.add(cometsGroup);

  const sparksGroup = new THREE.Group();
  pivot.add(sparksGroup);

  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();

  onSceneReady({
    scene, camera, renderer, controls, pivot, instancedMesh, nucleusMesh,
    haloMesh, lines, cometsGroup, sparksGroup, raycaster, mouse,
  });

  return {
    ambientLight,
    cleanup: () => {
      renderer.dispose();
      // 🚨 `dispose()` does NOT release the GL context — read its body in three
      // 0.184: it removes the canvas listeners and frees the CPU-side caches
      // (render lists, programs, bindings) and stops there. The context lives on
      // until the canvas is collected, and a browser keeps only about sixteen
      // alive: past that it kills the OLDEST, so an earlier graph goes black.
      // This scene is torn down and rebuilt every time the WebGL switch is
      // flipped, the widget is closed, or a desktop with a graph backdrop is
      // left — reaching sixteen in one session is an ordinary afternoon.
      // Calling this AFTER dispose is deliberate: dispose has already removed
      // the `webglcontextlost` listener, so nothing preventDefaults the loss or
      // tries to restore the context we are deliberately dropping.
      renderer.forceContextLoss();
      geometry.dispose();
      material.dispose();
      nucleusMaterial.dispose();
      haloMaterial.dispose();
      lineMat.dispose();
      lineGeom.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    }
  };
}
