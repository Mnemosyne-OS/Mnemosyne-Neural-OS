// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CodeGraphCanvas — the Code graph drawn by the neural map's engine
 * (doc 208 §5.12): `drawSynapses` and `drawNodes` from `components/neural`,
 * a label under every node, a colour per graphify group, guessed links dashed.
 *
 * Drag moves the view, the wheel zooms toward the pointer, a click (a press
 * that did not move) picks the node under it. The camera fits the nodes again
 * whenever `fitKey` changes (a new start, the « fit » button), never on its own
 * after an expansion: the person keeps the place they were looking at.
 *
 * One requestAnimationFrame loop (the comets along the links), cancelled on
 * unmount (rule 13); every listener and observer is removed (rule 10).
 *
 * @module widgets/codeGraph/CodeGraphCanvas
 */
import { useEffect, useRef, useState } from 'react';
import { drawNodes, drawSynapses, type ProjectedNode } from '../../neural/canvasGraphRenderer';
import { NEURAL_PALETTE_DARK, NEURAL_PALETTE_LIGHT } from '../../neural/neuralGraphPalette';
import { bounds, type CodeGraphViewState } from './codeGraphView';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  drawNodeLabels,
  fitCamera,
  groupColor,
  hitTest,
  projectNodes,
  toNeural,
  type Camera,
} from './codeGraphNeural';

interface Props {
  view: CodeGraphViewState;
  selected: string | null;
  /** Changes when the camera must fit the nodes again. */
  fitKey: number;
  onPick: (id: string) => void;
  /** Accessible name of the canvas. */
  label: string;
}

/** Comet speed along a link, per frame (the map's default pace). */
const FLOW_STEP = 0.004;
/** A press that moved less than this is a click. */
const CLICK_SLOP = 4;

const readDark = (): boolean => document.documentElement.getAttribute('data-theme') !== 'light';

/** The theme's ink for labels, read once per theme change (never per frame). */
function readInk(el: Element | null): string {
  if (!el) return '#e2e8f0';
  const v = getComputedStyle(el).getPropertyValue('--text-primary').trim();
  return v || '#e2e8f0';
}

export default function CodeGraphCanvas({ view, selected, fitKey, onPick, label }: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const cam = useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const size = useRef({ w: 0, h: 0 });
  const flows = useRef(new Map<string, number>());
  const projected = useRef<ProjectedNode[]>([]);
  const hovered = useRef<number | null>(null);
  const [isDark, setIsDark] = useState(readDark);
  const darkRef = useRef(isDark);
  darkRef.current = isDark;
  const ink = useRef('#e2e8f0');

  // The canvas follows its box; the backing store follows the screen's density.
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      const first = size.current.w === 0;
      size.current = { w, h };
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      if (first) cam.current = fitCamera(bounds(viewRef.current), w, h);
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    cam.current = fitCamera(bounds(viewRef.current), size.current.w, size.current.h);
  }, [fitKey]);

  // Theme: the engine's palette and the labels' ink follow the app's theme.
  useEffect(() => {
    ink.current = readInk(wrapRef.current);
    const mo = new MutationObserver(() => {
      setIsDark(readDark());
      ink.current = readInk(wrapRef.current);
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, []);

  // The frame loop.
  useEffect(() => {
    const pings = new Map<number, { age: number; color: string }>();
    let frame = 0;
    let raf = 0;
    const draw = (): void => {
      raf = requestAnimationFrame(draw);
      frame++;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      const { w, h } = size.current;
      if (!canvas || !ctx || w === 0 || h === 0) return;
      const v = viewRef.current;
      for (const k of v.links.keys()) flows.current.set(k, ((flows.current.get(k) ?? 0) + FLOW_STEP) % 1);
      const { nodes, links } = toNeural(v, flows.current);
      const pro = projectNodes(nodes, cam.current, w, h);
      projected.current = pro;
      const byNum = new Map(pro.map((p) => [p.n.id, p]));
      const hidden = new Map<number, number | null>();
      let selectedNum: number | null = null;
      for (const n of v.nodes.values()) {
        hidden.set(n.num, n.hidden);
        if (n.id === selectedRef.current) selectedNum = n.num;
      }
      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const palette = darkRef.current ? NEURAL_PALETTE_DARK : NEURAL_PALETTE_LIGHT;
      drawSynapses(ctx, links, byNum, cam.current.zoom, palette, null, groupColor);
      drawNodes(ctx, pro, hovered.current, selectedNum, darkRef.current, pings, frame, groupColor);
      drawNodeLabels(ctx, pro, hidden, ink.current, selectedNum);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Pointer: drag pans, a still press picks, the wheel zooms toward the pointer.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let press: { x: number; y: number; cx: number; cy: number; moved: boolean } | null = null;
    const local = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const down = (e: MouseEvent): void => {
      const p = local(e);
      press = { x: p.x, y: p.y, cx: cam.current.x, cy: cam.current.y, moved: false };
    };
    const move = (e: MouseEvent): void => {
      const p = local(e);
      if (press) {
        const dx = p.x - press.x;
        const dy = p.y - press.y;
        if (Math.hypot(dx, dy) > CLICK_SLOP) press.moved = true;
        if (press.moved) {
          cam.current = { ...cam.current, x: press.cx - dx / cam.current.zoom, y: press.cy - dy / cam.current.zoom };
        }
        return;
      }
      const hit = hitTest(projected.current, p.x, p.y);
      hovered.current = hit ? hit.n.id : null;
      canvas.style.cursor = hit ? 'pointer' : 'grab';
    };
    const up = (e: MouseEvent): void => {
      const was = press;
      press = null;
      if (!was || was.moved) return;
      const p = local(e);
      const hit = hitTest(projected.current, p.x, p.y);
      if (!hit) return;
      for (const n of viewRef.current.nodes.values()) {
        if (n.num === hit.n.id) { onPickRef.current(n.id); return; }
      }
    };
    const leave = (): void => { press = null; hovered.current = null; };
    const wheel = (e: WheelEvent): void => {
      e.preventDefault();
      const p = local(e);
      const { w, h } = size.current;
      const c = cam.current;
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, c.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
      // The world point under the pointer stays under it.
      const wx = (p.x - w / 2) / c.zoom + c.x;
      const wy = (p.y - h / 2) / c.zoom + c.y;
      cam.current = { zoom, x: wx - (p.x - w / 2) / zoom, y: wy - (p.y - h / 2) / zoom };
    };
    canvas.addEventListener('mousedown', down);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    canvas.addEventListener('mouseleave', leave);
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => {
      canvas.removeEventListener('mousedown', down);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      canvas.removeEventListener('mouseleave', leave);
      canvas.removeEventListener('wheel', wheel);
    };
  }, []);

  return (
    <div ref={wrapRef} className="cg-canvas-wrap">
      <canvas ref={canvasRef} className="cg-canvas" role="img" aria-label={label} data-testid="code-graph-canvas" />
    </div>
  );
}
