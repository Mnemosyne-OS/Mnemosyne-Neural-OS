// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Overlay draw routines for the 2D Neural Graph — radar sweep, group/vault
 * hulls, hub labels, sparks, tooltip, and HUD readouts.
 */
import { GraphNode, SparkParticle } from './neuralTypes';
import { normalizeSpineType, getSpineColor } from '../../lib/spineColors';
import { ProjectedNode, ThemePalette, getAlphaColor } from './canvasGraphTypes';
import { convexHull, hullCentroid, hullTop, type Pt } from './neuralHull';

/**
 * Paints a padded, rounded outline around a set of screen points — the convex
 * hull, thickened by `pad` (a round-joined stroke in the fill colour IS the
 * padding), then filled and outlined. Returns the hull, or null when there is
 * nothing to outline.
 */
function drawPaddedHull(
  ctx: CanvasRenderingContext2D,
  pts: Pt[],
  pad: number,
  fill: string,
  stroke: string,
  dash: number[] | null,
): Pt[] | null {
  const hull = convexHull(pts);
  const [first, ...rest] = hull;
  if (!first) return null;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (rest.length === 0) {
    ctx.arc(first.x, first.y, pad, 0, Math.PI * 2);
  } else {
    ctx.moveTo(first.x, first.y);
    for (const p of rest) ctx.lineTo(p.x, p.y);
    ctx.closePath();
  }
  ctx.lineWidth = pad * 2;
  ctx.strokeStyle = fill;
  ctx.stroke();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = stroke;
  if (dash) ctx.setLineDash(dash);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
  return hull;
}

/**
 * Renders the radar sonar sweep layer on the canvas.
 */
export function drawRadarSweep(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  isDark: boolean,
  sweepAngleRef: React.MutableRefObject<number>,
  projected: ProjectedNode[],
  pingMap: Map<number, { age: number; color: string }>
) {
  const cx = width / 2;
  const cy = height / 2;
  const sweepRGB = isDark ? '0,204,106' : '0,122,255';
  const radius = Math.min(width, height) * 0.45;

  ctx.lineWidth = 0.5;
  ctx.strokeStyle = isDark ? 'rgba(0,204,106,0.06)' : 'rgba(0,122,255,0.05)';
  for (let ri = 0.25; ri <= 1; ri += 0.25) {
    ctx.beginPath();
    ctx.arc(cx, cy, ri * radius, 0, 2 * Math.PI);
    ctx.stroke();
  }

  sweepAngleRef.current = (sweepAngleRef.current + 0.007) % (2 * Math.PI);
  const sweep = sweepAngleRef.current;

  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, radius, sweep - Math.PI * 0.18, sweep, false);
  ctx.closePath();
  ctx.fillStyle = `rgba(${sweepRGB}, 0.05)`;
  ctx.fill();

  const bx2 = cx + radius * Math.cos(sweep);
  const by2 = cy + radius * Math.sin(sweep);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(bx2, by2);
  ctx.strokeStyle = `rgba(${sweepRGB}, 0.4)`;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  for (const p of projected) {
    const angle = Math.atan2(p.sy - cy, p.sx - cx);
    let diff = ((sweep - angle) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
    if (diff > Math.PI) diff = 2 * Math.PI - diff;
    if (diff < 0.04 && !pingMap.has(p.n.id)) {
      pingMap.set(p.n.id, { age: 0, color: getSpineColor(p.n.spineType) });
    }
  }
}

/**
 * Outlines the nodes of each spine type with a padded convex hull in the
 * spine's colour, named by its abbreviation above the outline.
 */
export function drawGroupHulls(
  ctx: CanvasRenderingContext2D,
  nodes: GraphNode[],
  projMap: Map<number, ProjectedNode>,
  getAbbr: (s: string) => string = (s) => s.slice(0, 3).toUpperCase(),
) {
  const groups = new Map<string, { pts: Pt[]; color: string }>();
  for (const n of nodes) {
    const proj = projMap.get(n.id);
    if (!proj) continue;
    const st = normalizeSpineType(n.spineType);
    const g = groups.get(st);
    if (g) g.pts.push({ x: proj.sx, y: proj.sy });
    else groups.set(st, { pts: [{ x: proj.sx, y: proj.sy }], color: getSpineColor(n.spineType) });
  }

  for (const [st, g] of groups) {
    const hull = drawPaddedHull(ctx, g.pts, 22, g.color + '14', g.color + '66', null);
    if (!hull) continue;
    const c = hullCentroid(hull);
    ctx.fillStyle = g.color + 'cc';
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(getAbbr(st), c.x, hullTop(hull) - 28);
    ctx.textAlign = 'start';
  }
}

/**
 * Outlines the nodes of each vault with a padded convex hull, dashed, the
 * vault's name above it.
 */
export function drawVaultHulls(
  ctx: CanvasRenderingContext2D,
  nodes: GraphNode[],
  projMap: Map<number, ProjectedNode>,
  isDark: boolean,
  hiddenSpines: Set<string>,
  vaultWeights: Record<string, number>
) {
  const vaults = new Map<string, { pts: Pt[]; name: string }>();
  const hasVaultFilter = Object.keys(vaultWeights).length > 0;

  for (const n of nodes) {
    if (hiddenSpines.size > 0 && hiddenSpines.has(normalizeSpineType(n.spineType))) continue;
    if (hasVaultFilter && (vaultWeights[n.vaultName] ?? 100) === 0) continue;
    const proj = projMap.get(n.id);
    if (!proj) continue;
    const v = vaults.get(n.vaultId);
    if (v) v.pts.push({ x: proj.sx, y: proj.sy });
    else vaults.set(n.vaultId, { pts: [{ x: proj.sx, y: proj.sy }], name: n.vaultName });
  }

  const fill = isDark ? 'rgba(0, 229, 255, 0.035)' : 'rgba(0, 100, 220, 0.03)';
  const stroke = isDark ? 'rgba(0, 229, 255, 0.28)' : 'rgba(0, 100, 220, 0.26)';
  for (const [, v] of vaults) {
    const hull = drawPaddedHull(ctx, v.pts, 26, fill, stroke, [4, 4]);
    if (!hull) continue;
    const c = hullCentroid(hull);
    ctx.fillStyle = isDark ? 'rgba(0, 229, 255, 0.8)' : 'rgba(0, 100, 220, 0.8)';
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(v.name.toUpperCase(), c.x, hullTop(hull) - 32);
    ctx.textAlign = 'start';
  }
}

/** How many hubs carry their name at once — past this the labels ARE the clutter. */
const HUB_LABEL_MAX = 28;
const HUB_LABEL_CHARS = 26;

/**
 * Names the hubs: the most connected nodes carry their own label (what the
 * memory IS), truncated, under the node.
 *
 * It used to print the spine ABBREVIATION ("NOT", "COD") — three letters
 * that repeat on every hub and say nothing the colour did not already say.
 * The 2D view is the one for READING a graph; a hub's name is what there is
 * to read.
 */
export function drawHubLabels(
  ctx: CanvasRenderingContext2D,
  projected: ProjectedNode[],
  nodes: GraphNode[],
  scale: number,
  labelColor: string,
) {
  if (scale <= 0.5) return;

  // A loop, not Math.max(...spread): this runs every frame, over up to 10 000 nodes.
  let maxDeg = 1;
  for (const nd of nodes) if (nd.degree > maxDeg) maxDeg = nd.degree;
  const labelThreshold = Math.max(3, maxDeg * 0.25);
  const hubs = projected
    .filter(p => p.n.degree >= labelThreshold && p.n.label)
    .sort((a, b) => b.n.degree - a.n.degree)
    .slice(0, HUB_LABEL_MAX);
  if (hubs.length === 0) return;

  ctx.save();
  ctx.font = `${Math.round(10 * Math.min(scale, 1.3))}px monospace`;
  ctx.textAlign = 'center';
  for (const { n, sx, sy, r3, scale3 } of hubs) {
    const labelAlpha = Math.min(1, (scale - 0.5) * 2) * Math.max(0.45, scale3);
    const text = n.label.length > HUB_LABEL_CHARS ? `${n.label.slice(0, HUB_LABEL_CHARS - 1)}…` : n.label;
    ctx.fillStyle = labelColor + Math.round(labelAlpha * 230).toString(16).padStart(2, '0');
    ctx.fillText(text, sx, sy + r3 + 13);
  }
  ctx.restore();
}

/**
 * Renders click sparks particles.
 */
export function drawSparks(ctx: CanvasRenderingContext2D, sparks: SparkParticle[]) {
  if (sparks.length === 0) return;
  ctx.save();
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    if (!s) continue;
    s.x += s.vx;
    s.y += s.vy;
    s.vy += 0.06;
    s.vx *= 0.98;
    s.vy *= 0.98;
    s.alpha -= 0.016;

    if (s.alpha <= 0) {
      sparks.splice(i, 1);
    } else {
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * (0.4 + s.alpha * 0.6), 0, Math.PI * 2);
      ctx.fillStyle = getAlphaColor(s.color, s.alpha);
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * Draws active node details tooltip.
 */
export function drawTooltip(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  hovered: number | null,
  projMap: Map<number, ProjectedNode>,
  nodeMap: Map<number, GraphNode>,
  palette: ThemePalette
) {
  if (hovered === null) return;
  const proj = projMap.get(hovered);
  const n = nodeMap.get(hovered);
  if (!proj || !n) return;

  const txp = proj.sx + 12;
  const typ = proj.sy - 12;
  const text = n.label.slice(0, 50);
  const subtext = `${n.spineType} · ${n.vaultName}`;
  const col = getSpineColor(n.spineType);

  ctx.save();
  ctx.font = 'bold 11px monospace';
  const tw = Math.max(ctx.measureText(text).width, ctx.measureText(subtext).width) + 18;
  const th = 38;
  const bx = Math.min(txp, width - tw - 4);
  const by = Math.max(typ - th, 4);

  ctx.fillStyle = palette.tooltipBg;
  ctx.strokeStyle = col + '99';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(bx, by, tw, th, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = col;
  ctx.fillText(text, bx + 9, by + 14);
  ctx.font = '10px monospace';
  ctx.fillStyle = palette.tooltipSub;
  ctx.fillText(subtext, bx + 9, by + 28);
  ctx.restore();
}

/**
 * Draws the corners brackets and system coordinate/diagnostics texts.
 */
export function drawHudOverlays(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  isDark: boolean,
  rotX: number,
  rotY: number,
  alpha: number
) {
  const pad = 16;
  const len = 12;
  ctx.strokeStyle = isDark ? 'rgba(0, 229, 255, 0.15)' : 'rgba(0, 122, 255, 0.15)';
  ctx.lineWidth = 1.0;

  // Top-Left
  ctx.beginPath();
  ctx.moveTo(pad + len, pad); ctx.lineTo(pad, pad); ctx.lineTo(pad, pad + len);
  ctx.stroke();

  // Top-Right
  ctx.beginPath();
  ctx.moveTo(width - pad - len, pad); ctx.lineTo(width - pad, pad); ctx.lineTo(width - pad, pad + len);
  ctx.stroke();

  // Bottom-Left
  ctx.beginPath();
  ctx.moveTo(pad + len, height - pad); ctx.lineTo(pad, height - pad); ctx.lineTo(pad, height - pad - len);
  ctx.stroke();

  // Bottom-Right
  ctx.beginPath();
  ctx.moveTo(width - pad - len, height - pad); ctx.lineTo(width - pad, height - pad); ctx.lineTo(width - pad, height - pad - len);
  ctx.stroke();

  ctx.fillStyle = isDark ? 'rgba(0, 229, 255, 0.35)' : 'rgba(0, 122, 255, 0.45)';
  ctx.font = '8px monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`SYS.COORD.ROT: [${rotX.toFixed(2)}, ${rotY.toFixed(2)}]`, width - pad - 4, height - pad - 16);
  ctx.fillText(`ALPHA.COOL: ${(alpha * 100).toFixed(1)}%`, width - pad - 4, height - pad - 6);
  ctx.textAlign = 'left';
}

