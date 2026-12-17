// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralShapeBackdrop — a light, math-shape-driven neural-map background.
 *
 * Lays out a small, fixed set of synthetic nodes using the SAME topology math as
 * the real Neural Map (neuralMath.ts), so whichever math shape is selected in the
 * Neural Map widget — persisted to localStorage — is the shape painted here.
 * Unlike the real data graph it runs no physics, fetches no data and uses no
 * WebGL: just a slow auto-rotation projected onto a 2D canvas, so it stays
 * GPU-cheap.
 *
 * It reacts live to shape/prime changes through the 'mnemo:graphLayoutChanged'
 * event the widget already dispatches when the topology changes. It honors
 * prefers-reduced-motion (single static frame) and pauses while a widget is being
 * dragged/resized. The rAF loop, ResizeObserver and event listener are all
 * cancelled on unmount.
 */
import { useEffect, useRef } from 'react';
import { buildShapeCloud, GRAPH_LAYOUT_CHANGED_EVENT, type CloudPoint } from './neuralShapeCloud';

const NODE_COUNT = 360;   // capped for GPU thrift — enough to read the shape
const NEIGHBORS = 3;      // nearest-neighbour links per node (forms a fuller web)
const FOCAL = 900;        // perspective focal length (mirrors the real graph)

interface NeuralShapeBackdropProps {
  color?: string;   // hex — nodes and links
  speed?: number;   // rotation multiplier (1 = default)
}

export default function NeuralShapeBackdrop({ color = '#a78bfa', speed = 1 }: NeuralShapeBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let raf = 0;
    let w = 0, h = 0;
    let nodes: CloudPoint[] = [];
    let links: [number, number][] = [];
    let proj: { x: number; y: number; s: number }[] = []; // reused per-frame projection buffer
    let extent = 1;                        // half-size of the shape, for auto-fit
    let rotX = 0, rotY = 0;
    let tumble = { x: 0.0009, y: 0.0009 }; // radians/frame, from the prime config

    // Build the point cloud for the currently-selected math shape. Cheap enough
    // to recompute whenever the selection changes (one-off, not per frame).
    const buildShape = () => {
      const cloud = buildShapeCloud(NODE_COUNT, NEIGHBORS);
      nodes = cloud.nodes;
      links = cloud.links;
      extent = cloud.extent;
      // Allocate the projection buffer once per shape so the draw loop reuses it
      // (no per-frame allocation → no GC churn on the animation loop).
      proj = nodes.map(() => ({ x: 0, y: 0, s: 0 }));
      tumble = cloud.tumble;
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const TWO_PI = Math.PI * 2;

    const draw = (time: number) => {
      ctx.clearRect(0, 0, w, h);
      const cosX = Math.cos(rotX), sinX = Math.sin(rotX);
      const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
      const scale = (Math.min(w, h) * 0.42) / extent;
      const cx = w / 2, cy = h / 2;

      // Project into the reused buffer (index-aligned with nodes; no per-frame alloc).
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const p = proj[i];
        if (!n || !p) continue;
        const rx1 = n.x * cosY - n.z * sinY;
        const rz1 = n.x * sinY + n.z * cosY;
        const ry2 = n.y * cosX - rz1 * sinX;
        const rz2 = n.y * sinX + rz1 * cosX;
        const depth = Math.max(-FOCAL * 0.85, rz2 * scale);
        const s3 = FOCAL / (FOCAL + depth);
        p.x = cx + rx1 * s3 * scale;
        p.y = cy + ry2 * s3 * scale;
        p.s = s3;
      }

      // Links — thinner & fainter the deeper they sit, for a sense of volume.
      ctx.strokeStyle = color;
      ctx.lineCap = 'round';
      for (const [i, j] of links) {
        const a = proj[i], b = proj[j];
        if (!a || !b) continue;
        const d = Math.min(a.s, b.s);
        ctx.globalAlpha = Math.max(0.03, Math.min(0.42, d * 0.34));
        ctx.lineWidth = Math.max(0.4, d * 0.95);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      // Nodes — a soft halo behind a bright core, each twinkling out of phase so
      // the constellation feels alive (no shadowBlur: two cheap arcs instead).
      ctx.fillStyle = color;
      for (let idx = 0; idx < proj.length; idx++) {
        const p = proj[idx];
        if (!p) continue;
        const tw = 0.72 + 0.28 * Math.sin(time * 0.0016 + idx * 1.7);
        // halo
        ctx.globalAlpha = Math.max(0.02, Math.min(0.22, p.s * 0.2 * tw));
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(2, 4.6 * p.s), 0, TWO_PI);
        ctx.fill();
        // core
        ctx.globalAlpha = Math.max(0.18, Math.min(0.95, p.s * tw));
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.7, 1.8 * p.s), 0, TWO_PI);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const step = (now: number) => {
      // Pause while a widget is being dragged/resized so the backdrop redraw
      // doesn't compete with the interaction frame (matches NeuralBackdrop).
      if (document.body.classList.contains('mnemo-widget-interacting')) {
        raf = requestAnimationFrame(step);
        return;
      }
      rotY = (rotY + tumble.y * speed) % TWO_PI;
      rotX = (rotX + tumble.x * speed) % TWO_PI;
      draw(now);
      raf = requestAnimationFrame(step);
    };

    buildShape();
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    // Live re-shape when the Neural Map topology/prime selection changes.
    const onLayoutChanged = () => buildShape();
    window.addEventListener(GRAPH_LAYOUT_CHANGED_EVENT, onLayoutChanged);

    if (reduced) draw(0);
    else raf = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener(GRAPH_LAYOUT_CHANGED_EVENT, onLayoutChanged);
    };
  }, [color, speed]);

  return <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} aria-hidden="true" />;
}
