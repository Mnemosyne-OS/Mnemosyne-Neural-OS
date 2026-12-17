// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralBackdrop — a decorative animated "neural connections" background.
 *
 * Lightweight canvas constellation: nodes drift slowly and draw links when close.
 * Purely cosmetic (no data), GPU-cheap. Honors prefers-reduced-motion by rendering
 * a single static frame. The rAF loop and ResizeObserver are cancelled on unmount.
 */
import { useEffect, useRef } from 'react';

interface Node { x: number; y: number; vx: number; vy: number; r: number }

const LINK_DIST = 150;       // px within which two nodes get connected

interface NeuralBackdropProps {
  color?: string;   // hex — used for both nodes and links
  speed?: number;   // velocity multiplier (1 = default)
  density?: number; // node count
}

export default function NeuralBackdrop({ color = '#a78bfa', speed = 1, density = 42 }: NeuralBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const count = Math.max(4, Math.round(density));
    const v = 0.25 * speed;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let raf = 0;
    let nodes: Node[] = [];
    let w = 0, h = 0;

    const seed = () => {
      nodes = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * v,
        vy: (Math.random() - 0.5) * v,
        r: 1 + Math.random() * 1.6,
      }));
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (nodes.length === 0) seed();
    };

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      // Links
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        if (!a) continue;
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          if (!b) continue;
          const dx = a.x - b.x, dy = a.y - b.y;
          const d = Math.hypot(dx, dy);
          if (d < LINK_DIST) {
            ctx.globalAlpha = (1 - d / LINK_DIST) * 0.5;
            ctx.strokeStyle = color;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }
      // Nodes
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = color;
      for (const n of nodes) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const step = () => {
      // Pause the simulation+draw while a widget is being dragged/resized — the
      // backdrop redraw competes with the interaction frame and makes it judder.
      if (document.body.classList.contains('mnemo-widget-interacting')) {
        raf = requestAnimationFrame(step);
        return;
      }
      for (const n of nodes) {
        n.x += n.vx; n.y += n.vy;
        if (n.x < 0 || n.x > w) n.vx *= -1;
        if (n.y < 0 || n.y > h) n.vy *= -1;
      }
      draw();
      raf = requestAnimationFrame(step);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    if (reduced) draw();
    else raf = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [color, speed, density]);

  return <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} aria-hidden="true" />;
}
