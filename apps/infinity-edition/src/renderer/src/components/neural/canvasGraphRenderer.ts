// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Core draw routines for the 2D Neural Graph — synapse conduits, comet
 * flows, highlighted links, and node bodies.
 * Types and overlay routines are re-exported for compatibility.
 */
import { GraphLink, SparkParticle } from './neuralTypes';
import { getSpineColor } from '../../lib/spineColors';
import { ProjectedNode, ThemePalette, getAlphaColor } from './canvasGraphTypes';

export * from './canvasGraphTypes';
export * from './canvasGraphOverlays';

function drawConduit(
  ctx: CanvasRenderingContext2D,
  pa: ProjectedNode,
  pb: ProjectedNode,
  l: GraphLink,
  cx: number,
  cy: number,
  lineW: number,
  colA: string,
  linkInterColor: string,
  glow: boolean,
) {
  const isCross = pa.n.spineType !== pb.n.spineType;
  const baseAlpha = (isCross ? 0.28 : 0.18) + l.weight * 0.55;
  const depthAlpha = (pa.scale3 + pb.scale3) * 0.5;
  const finalAlpha = Math.min(1, baseAlpha * depthAlpha);
  const alphaHex = Math.round(finalAlpha * 255).toString(16).padStart(2, '0');

  // One dash pattern, for the one link kind worth telling apart at a glance:
  // a synapse between two vaults. Cross-SPINE links used to be dashed too, and
  // on a mixed graph that is most of them — a graph drawn mostly in dashes is
  // a graph nobody can read.
  // A guessed link (`dashed`, doc 208 §5.12) takes the same pattern.
  const broken = l.interVault || l.dashed === true;
  ctx.setLineDash(broken ? [1.5, 3.5] : []);

  // Neon glow under the cable — only when the graph is sparse enough for a
  // halo to read as a halo rather than as haze.
  if (glow) {
    ctx.beginPath();
    ctx.moveTo(pa.sx, pa.sy);
    ctx.quadraticCurveTo(cx, cy, pb.sx, pb.sy);
    ctx.lineWidth = lineW * 2.8;
    ctx.strokeStyle = broken ? getAlphaColor(linkInterColor, 0.08) : getAlphaColor(colA, 0.06);
    ctx.stroke();
  }

  // Main Cable Inner Layer
  ctx.beginPath();
  ctx.moveTo(pa.sx, pa.sy);
  ctx.quadraticCurveTo(cx, cy, pb.sx, pb.sy);
  ctx.lineWidth = lineW;
  ctx.strokeStyle = broken ? (linkInterColor + alphaHex) : (colA + alphaHex);
  ctx.stroke();

  ctx.setLineDash([]);
}

/**
 * Animates and draws a comet tail flow along the bezier curve path.
 */
function drawCometFlow(
  ctx: CanvasRenderingContext2D,
  pa: ProjectedNode,
  pb: ProjectedNode,
  l: GraphLink,
  cx: number,
  cy: number,
  lineW: number,
  linkInterColor: string,
  linkFlowColor: string
) {
  // 🚨 This function DRAWS the comet, it does not advance it. The frame owns the
  // phase (`neuralGraphFrame`, one step per link per frame, scaled by the human's
  // comet-speed slider). Advancing it here too meant a DRAWN link moved twice per
  // frame while a culled one moved once, and — the part a person can see — the
  // second step ignored the slider entirely, so "0.0x" never stopped anything.
  const ft = l.flowOffset;
  const tailLen = 0.12;
  const tailSteps = 5;
  const depthAlpha = (pa.scale3 + pb.scale3) * 0.5;

  ctx.save();
  for (let i = 0; i < tailSteps; i++) {
    const tEnd = ft - (i / tailSteps) * tailLen;
    const tStart = ft - ((i + 1) / tailSteps) * tailLen;

    const wrappedStart = (tStart + 1) % 1;
    const wrappedEnd = (tEnd + 1) % 1;

    const fx1 = (1 - wrappedStart) * (1 - wrappedStart) * pa.sx + 2 * (1 - wrappedStart) * wrappedStart * cx + wrappedStart * wrappedStart * pb.sx;
    const fy1 = (1 - wrappedStart) * (1 - wrappedStart) * pa.sy + 2 * (1 - wrappedStart) * wrappedStart * cy + wrappedStart * wrappedStart * pb.sy;
    const fx2 = (1 - wrappedEnd) * (1 - wrappedEnd) * pa.sx + 2 * (1 - wrappedEnd) * wrappedEnd * cx + wrappedEnd * wrappedEnd * pb.sx;
    const fy2 = (1 - wrappedEnd) * (1 - wrappedEnd) * pa.sy + 2 * (1 - wrappedEnd) * wrappedEnd * cy + wrappedEnd * wrappedEnd * pb.sy;

    const stepAlpha = (1 - (i / tailSteps)) * 0.85 * depthAlpha;
    const stepWidth = lineW * (1.8 - (i / tailSteps) * 0.9);

    ctx.beginPath();
    ctx.moveTo(fx1, fy1);
    ctx.lineTo(fx2, fy2);
    ctx.lineWidth = Math.max(0.5, stepWidth);
    const cometColor = l.interVault ? linkInterColor : linkFlowColor;
    ctx.strokeStyle = getAlphaColor(cometColor, stepAlpha);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Paints the synapses and RETURNS how many of them connect two nodes that are
 * actually on screen.
 *
 * The count is returned rather than recomputed by the caller because this loop
 * is the only place that knows it: the HUD used to print the length of the whole
 * loaded link array beside a node count that WAS filtered, so hiding a spine or
 * a vault dropped the N and left the E untouched — two numbers side by side,
 * measured on two different populations.
 *
 * `links` must be the VISIBLE links (see `neuralVisibleSet`), not every loaded
 * one: `isHighDensity` decides whether thin synapses survive a zoom-out, and it
 * was reading the unfiltered population, so a graph filtered down to a handful
 * of links still lost its thin ones as if it were dense.
 */
export function drawSynapses(
  ctx: CanvasRenderingContext2D,
  links: GraphLink[],
  projMap: Map<number, ProjectedNode>,
  scale: number,
  palette: ThemePalette,
  highlightedLink: { sourceId: number; targetId: number } | null,
  /** A node's colour from its `spineType`; the Code graph colours by group (doc 208 §5.12). */
  colorOf: (spine: string) => string = getSpineColor,
): number {
  const isHighDensity = links.length > 400;
  let onScreen = 0;

  for (const l of links) {
    const pa = projMap.get(l.source);
    const pb = projMap.get(l.target);
    if (!pa || !pb) continue;
    // Counted before the zoom cull and before the highlight skip: both decide
    // what is PAINTED this frame, and the readout describes the graph the human
    // is looking at, not the subset a given zoom happens to render.
    onScreen++;

    if (isHighDensity && scale < 0.6 && l.weight < 0.85) continue;

    const isHighlighted =
      highlightedLink &&
      ((highlightedLink.sourceId === l.source && highlightedLink.targetId === l.target) ||
        (highlightedLink.sourceId === l.target && highlightedLink.targetId === l.source));
    if (isHighlighted) continue;

    const colA = colorOf(pa.n.spineType);
    const depthAlpha = (pa.scale3 + pb.scale3) * 0.5;
    const isCross = pa.n.spineType !== pb.n.spineType;
    const lineW = ((isCross ? 0.6 : 0.4) + l.weight * 0.8) * depthAlpha;

    // Organic curve bend
    const mx = (pa.sx + pb.sx) / 2;
    const my = (pa.sy + pb.sy) / 2;
    const dx = pb.sx - pa.sx;
    const dy = pb.sy - pa.sy;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const px = -dy / len;
    const py = dx / len;

    const linkIdSeed = (l.source * 17 + l.target * 31) % 100;
    const bend = ((linkIdSeed - 50) / 50) * Math.min(len * 0.16, 25);
    const cx = mx + px * bend;
    const cy = my + py * bend;

    drawConduit(ctx, pa, pb, l, cx, cy, lineW, colA, palette.linkInter, !isHighDensity);
    drawCometFlow(ctx, pa, pb, l, cx, cy, lineW, palette.linkInter, palette.linkFlow);
  }

  return onScreen;
}

/**
 * Draws the highlighted synaptic link with extra glow and particle sparks.
 */
export function drawHighlightedLink(
  ctx: CanvasRenderingContext2D,
  frame: number,
  projMap: Map<number, ProjectedNode>,
  highlightedLink: { sourceId: number; targetId: number; age: number },
  sparks: SparkParticle[]
) {
  const pa = projMap.get(highlightedLink.sourceId);
  const pb = projMap.get(highlightedLink.targetId);
  if (!pa || !pb) return;

  const lineW = 1.35 * ((pa.scale3 + pb.scale3) * 0.5);
  const mx = (pa.sx + pb.sx) / 2;
  const my = (pa.sy + pb.sy) / 2;
  const dx = pb.sx - pa.sx;
  const dy = pb.sy - pa.sy;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  const px = -dy / len;
  const py = dx / len;

  const linkIdSeed = (highlightedLink.sourceId * 17 + highlightedLink.targetId * 31) % 100;
  const bend = ((linkIdSeed - 50) / 50) * Math.min(len * 0.16, 25);
  const cx = mx + px * bend;
  const cy = my + py * bend;

  const pulse = 0.5 + 0.5 * Math.sin(frame * 0.08);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pa.sx, pa.sy);
  ctx.quadraticCurveTo(cx, cy, pb.sx, pb.sy);
  ctx.lineWidth = lineW * 7 + pulse * 4;
  ctx.strokeStyle = 'rgba(255, 0, 127, 0.14)';
  ctx.stroke();

  ctx.lineWidth = lineW * 3.5 + pulse * 2.5;
  ctx.strokeStyle = 'rgba(255, 0, 127, 0.65)';
  ctx.stroke();

  ctx.lineWidth = lineW * 1.3;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.restore();

  // Comet segment
  highlightedLink.age = (highlightedLink.age + 0.0055) % 1;
  const ft = highlightedLink.age;
  const tailLen = 0.16;
  const tailSteps = 6;
  ctx.save();
  for (let i = 0; i < tailSteps; i++) {
    const tEnd = ft - (i / tailSteps) * tailLen;
    const tStart = ft - ((i + 1) / tailSteps) * tailLen;
    const wrappedStart = (tStart + 1) % 1;
    const wrappedEnd = (tEnd + 1) % 1;

    const fx1 = (1 - wrappedStart) * (1 - wrappedStart) * pa.sx + 2 * (1 - wrappedStart) * wrappedStart * cx + wrappedStart * wrappedStart * pb.sx;
    const fy1 = (1 - wrappedStart) * (1 - wrappedStart) * pa.sy + 2 * (1 - wrappedStart) * wrappedStart * cy + wrappedStart * wrappedStart * pb.sy;
    const fx2 = (1 - wrappedEnd) * (1 - wrappedEnd) * pa.sx + 2 * (1 - wrappedEnd) * wrappedEnd * cx + wrappedEnd * wrappedEnd * pb.sx;
    const fy2 = (1 - wrappedEnd) * (1 - wrappedEnd) * pa.sy + 2 * (1 - wrappedEnd) * wrappedEnd * cy + wrappedEnd * wrappedEnd * pb.sy;

    const stepAlpha = (1 - (i / tailSteps)) * 0.95;
    const stepWidth = lineW * (2.4 - (i / tailSteps) * 1.2);

    ctx.beginPath();
    ctx.moveTo(fx1, fy1);
    ctx.lineTo(fx2, fy2);
    ctx.lineWidth = Math.max(0.6, stepWidth);
    ctx.strokeStyle = getAlphaColor('#00ffff', stepAlpha);
    ctx.stroke();
  }
  ctx.restore();

  if (frame % 3 === 0) {
    const tVal = Math.random();
    const fx = (1 - tVal) * (1 - tVal) * pa.sx + 2 * (1 - tVal) * tVal * cx + tVal * tVal * pb.sx;
    const fy = (1 - tVal) * (1 - tVal) * pa.sy + 2 * (1 - tVal) * tVal * cy + tVal * tVal * pb.sy;
    const angle = Math.random() * Math.PI * 2;
    const speed = 0.4 + Math.random() * 1.2;
    sparks.push({
      x: fx,
      y: fy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      color: '#ff007f',
      alpha: 0.85,
      size: 1.2 + Math.random() * 1.6,
    });
  }
}

/**
 * Draws all projected nodes on the canvas using painter's depth ordering.
 */
export function drawNodes(
  ctx: CanvasRenderingContext2D,
  projected: ProjectedNode[],
  hovered: number | null,
  selected: number | null,
  isDark: boolean,
  pingMap: Map<number, { age: number; color: string }>,
  frame: number,
  colorOf: (spine: string) => string = getSpineColor,
) {
  for (const { n, sx, sy, scale3, r3 } of projected) {
    const col = colorOf(n.spineType);
    const isHov = n.id === hovered;
    const isSel = n.id === selected;
    const r = r3 * (isHov ? 1.5 : 1);
    const depthFactor = Math.max(0.3, scale3);

    const bloomBase = isHov
      ? ([[r * 2.5, r * 1.5, 0x20], [r * 1.8, r * 0.8, 0x30], [r * 1.2, r * 0.4, 0x40]] as [number, number, number][])
      : ([[r * 1.8, r * 1.0, 0x10], [r * 1.4, r * 0.6, 0x20], [r * 1.1, r * 0.3, 0x28]] as [number, number, number][]);

    for (const [radius, lw, baseA] of bloomBase) {
      const hexA = Math.round(baseA * depthFactor).toString(16).padStart(2, '0');
      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      ctx.strokeStyle = col + hexA;
      ctx.lineWidth = lw;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fillStyle = col + (isHov ? 'ff' : 'ee');
    ctx.fill();

    const specR = r * 0.35;
    ctx.beginPath();
    ctx.arc(sx - r * 0.28, sy - r * 0.28, specR, 0, Math.PI * 2);
    ctx.fillStyle = isDark ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.45)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.strokeStyle = isHov ? (isDark ? '#ffffff' : col) : col + '55';
    ctx.lineWidth = isHov ? 1.8 : 0.5;
    ctx.stroke();

    if (isSel) {
      const ringR = r * 2.2 + Math.sin(frame * 0.08) * 1.5;
      ctx.save();
      ctx.beginPath();
      ctx.arc(sx, sy, ringR, 0, Math.PI * 2);
      ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.65)' : 'rgba(0, 0, 0, 0.5)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.restore();
    }

    const ping = pingMap.get(n.id);
    if (ping) {
      ping.age = Math.min(1, ping.age + 0.025);
      const ease = 1 - Math.pow(1 - ping.age, 2);
      const pr = r + ease * r * 8;
      const pa = Math.round((1 - ping.age) * 200 * depthFactor).toString(16).padStart(2, '0');
      ctx.beginPath();
      ctx.arc(sx, sy, pr, 0, Math.PI * 2);
      ctx.strokeStyle = ping.color + pa;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      if (ping.age >= 1) pingMap.delete(n.id);
    }
  }
}

/**
 * Renders abbreviation labels for large hub nodes.
 */
