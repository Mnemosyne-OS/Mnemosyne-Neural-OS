// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Spine3DView — the taxonomy as a living constellation.
 *
 * Raw three.js (the app already bundles it): natures placed by phyllotaxis on a
 * sphere (the golden angle), sub-spines orbiting each nature, colored from the
 * taxonomy. Auto-tumbles; drag to orbit. Lazy-loaded so three.js never touches
 * boot (see infinity-renderer-code-split).
 *
 * Lifecycle is strict: the rAF loop is cancelled and the renderer + every
 * geometry / material / texture resource is disposed on unmount (rules 13-14).
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { useI18n } from '../../../i18n/useI18n';
import { getWebGLVerdict, reportWebGLFailure, subscribeWebGLVerdict } from '../../neural/webglSupport';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5)); // ~2.39996 rad

/** Phyllotaxis point i of n on a unit sphere → scaled by radius. */
function spherePoint(i: number, n: number, radius: number): THREE.Vector3 {
  const y = n <= 1 ? 0 : 1 - (i / (n - 1)) * 2;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = i * GOLDEN_ANGLE;
  return new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r).multiplyScalar(radius);
}

/** Builds a canvas-texture sprite label. Caller disposes texture + material. */
function makeLabel(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true }));
  const font = '28px system-ui, sans-serif';
  ctx.font = font;
  const pad = 12;
  const w = Math.ceil(ctx.measureText(text).width) + pad * 2;
  const h = 44;
  canvas.width = w; canvas.height = h;
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, pad, h / 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 2;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(w / 26, h / 26, 1);
  return sprite;
}

export default function Spine3DView({ tree }: { tree: SpineTreeNode[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { t } = useI18n();
  // Same net as the neural map's 3D view (webglSupport): a machine that refuses
  // WebGL gets a sentence and the list view, not an empty frame.
  const webgl = useSyncExternalStore(subscribeWebGLVerdict, getWebGLVerdict);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !webgl.ok) return;

    const disposables: Array<{ dispose: () => void }> = [];
    const scene = new THREE.Scene();
    const group = new THREE.Group();
    scene.add(group);

    let width = container.clientWidth || 600;
    let height = container.clientHeight || 480;

    const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 2000);
    camera.position.set(0, 0, 46);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch (err) {
      reportWebGLFailure(err);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);

    const NATURE_RADIUS = 18;
    const natures = tree;
    const natureGeo = new THREE.SphereGeometry(1, 20, 20);
    const subGeo = new THREE.SphereGeometry(1, 12, 12);
    disposables.push(natureGeo, subGeo);

    natures.forEach((nature, i) => {
      const center = spherePoint(i, natures.length, NATURE_RADIUS);
      const subCount = nature.subspines.length;

      const nMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(nature.color) });
      disposables.push(nMat);
      const nMesh = new THREE.Mesh(natureGeo, nMat);
      const nSize = 0.9 + Math.min(subCount, 12) * 0.12;
      nMesh.scale.setScalar(nSize);
      nMesh.position.copy(center);
      group.add(nMesh);

      const label = makeLabel(nature.label, nature.color);
      label.position.copy(center).add(new THREE.Vector3(0, nSize + 1.1, 0));
      group.add(label);
      const labelMat = label.material as THREE.SpriteMaterial;
      disposables.push(labelMat);
      if (labelMat.map) disposables.push(labelMat.map);

      // Sub-spines orbit their nature on a small phyllotaxis shell.
      const linePts: number[] = [];
      nature.subspines.forEach((sub, j) => {
        const local = spherePoint(j, Math.max(subCount, 2), 3.2 + Math.min(subCount, 10) * 0.15);
        const pos = center.clone().add(local);
        const sMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(sub.color) });
        disposables.push(sMat);
        const sMesh = new THREE.Mesh(subGeo, sMat);
        sMesh.scale.setScalar(0.42);
        sMesh.position.copy(pos);
        group.add(sMesh);
        linePts.push(center.x, center.y, center.z, pos.x, pos.y, pos.z);
      });

      if (linePts.length) {
        const lg = new THREE.BufferGeometry();
        lg.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
        const lm = new THREE.LineBasicMaterial({ color: new THREE.Color(nature.color), transparent: true, opacity: 0.28 });
        disposables.push(lg, lm);
        group.add(new THREE.LineSegments(lg, lm));
      }
    });

    // ── Interaction: auto-tumble + drag to orbit ───────────────────────────────
    let dragging = false;
    let lastX = 0, lastY = 0;
    const targetRot = { x: 0.2, y: 0 };

    const onDown = (e: PointerEvent) => { dragging = true; lastX = e.clientX; lastY = e.clientY; };
    const onUp = () => { dragging = false; };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      targetRot.y += (e.clientX - lastX) * 0.006;
      targetRot.x += (e.clientY - lastY) * 0.006;
      targetRot.x = Math.max(-1.2, Math.min(1.2, targetRot.x));
      lastX = e.clientX; lastY = e.clientY;
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    // ⚖️ `onUp` is the whole handler here, and aliasing cancel onto it is safe
    // precisely because it commits nothing — it only clears the `dragging`
    // flag. Without it a cancelled orbit leaves that flag true, and the view
    // keeps turning with every mouse move while the idle spin never resumes.
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('pointermove', onMove);

    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      if (!dragging) targetRot.y += 0.0016;
      group.rotation.y += (targetRot.y - group.rotation.y) * 0.1;
      group.rotation.x += (targetRot.x - group.rotation.x) * 0.1;
      renderer.render(scene, camera);
    };
    animate();

    const ro = new ResizeObserver(() => {
      width = container.clientWidth || width;
      height = container.clientHeight || height;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    });
    ro.observe(container);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('pointermove', onMove);
      for (const d of disposables) { try { d.dispose(); } catch { /* already gone */ } }
      renderer.dispose();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, [tree, webgl.ok]);

  if (!webgl.ok) {
    return (
      <div style={{ height: '520px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 24px', textAlign: 'center', color: 'var(--text-muted)' }}>
        {t('spineStudio.view3dUnavailable')}
      </div>
    );
  }
  return <div ref={containerRef} style={{ width: '100%', height: '520px', cursor: 'grab' }} />;
}
