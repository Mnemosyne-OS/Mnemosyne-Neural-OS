/**
 * Unified 2D vector graphics target (`CanvasTarget` and `SvgTarget`) with pluggable render styles:
 * `cartoon`, `flat`, `plush`, `sketch`, `pixel`, `manga`.
 *
 * @module mascot-lib/gfx
 */

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function adaptDrawStyle(raw = {}, opts = {}) {
  const styleId = opts.style ?? 'cartoon';
  const ink = opts.ink ?? '#221833';
  const style = { ...raw };

  if (styleId === 'flat') {
    const hasFill = Boolean(style.fill && style.fill !== 'none');
    if (style.stroke === ink) {
      if (hasFill) {
        if (style.fill === '#FFFFFF' || style.fill === '#F8FAFF' || style.fill === '#F8F0DD') {
          style.stroke = 'rgba(51, 41, 77, 0.24)';
          style.strokeWidth = 2;
        } else {
          style.stroke = 'none';
          style.strokeWidth = 0;
        }
      } else if ((style.strokeWidth ?? 0) >= 10) {
        // Drop outer ink backing strokes used for thick cartoon outlines (arms, tail, halo)
        style.stroke = 'none';
        style.strokeWidth = 0;
      } else {
        style.stroke = '#3B2D59';
      }
    }
  } else if (styleId === 'plush') {
    if (style.stroke === ink) {
      style.stroke = '#594678';
      if (style.strokeWidth) {
        style.strokeWidth = style.strokeWidth >= 10 ? style.strokeWidth * 0.78 : Math.max(1.8, style.strokeWidth * 0.68);
      }
    }
  } else if (styleId === 'manga') {
    if (style.stroke === ink && style.strokeWidth) {
      style.strokeWidth = style.strokeWidth * 1.12;
    }
  } else if (styleId === 'pixel') {
    style.lineCap = 'square';
    style.lineJoin = 'miter';
    if (style.stroke === ink && style.strokeWidth) {
      style.strokeWidth = style.strokeWidth * 1.15;
    }
  } else if (styleId === 'sketch') {
    if (style.stroke === ink && style.strokeWidth) {
      style.strokeWidth = Math.max(1.8, style.strokeWidth * 0.85);
    }
  } else if (styleId === 'cinema') {
    if (style.stroke === ink && style.strokeWidth) {
      style.stroke = '#141724';
      style.strokeWidth = Math.max(1.3, style.strokeWidth * 0.64);
    }
  }

  return style;
}

function tracePathToCanvas(ctx, cmds) {
  ctx.beginPath();
  if (typeof cmds === 'string') {
    const tokens = cmds.match(/[MLQCZmlqcz]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g) ?? [];
    let i = 0;
    let cmd = '';
    while (i < tokens.length) {
      if (/^[MLQCZmlqcz]$/.test(tokens[i])) {
        cmd = tokens[i++];
        if (cmd === 'Z' || cmd === 'z') {
          ctx.closePath();
          continue;
        }
      }
      const num = () => parseFloat(tokens[i++]);
      if (cmd === 'M') ctx.moveTo(num(), num());
      else if (cmd === 'L') ctx.lineTo(num(), num());
      else if (cmd === 'Q') ctx.quadraticCurveTo(num(), num(), num(), num());
      else if (cmd === 'C') ctx.bezierCurveTo(num(), num(), num(), num(), num(), num());
      else break;
    }
    return;
  }
  for (const step of cmds) {
    const op = step[0];
    if (op === 'M') ctx.moveTo(step[1], step[2]);
    else if (op === 'L') ctx.lineTo(step[1], step[2]);
    else if (op === 'Q') ctx.quadraticCurveTo(step[1], step[2], step[3], step[4]);
    else if (op === 'C') ctx.bezierCurveTo(step[1], step[2], step[3], step[4], step[5], step[6]);
    else if (op === 'Z') ctx.closePath();
  }
}

function cmdsToPathData(cmds) {
  if (typeof cmds === 'string') return cmds;
  return cmds
    .map((step) => {
      if (step[0] === 'Z') return 'Z';
      return `${step[0]} ${step.slice(1).map((n) => Number(n.toFixed(2))).join(' ')}`;
    })
    .join(' ');
}

function applyCanvasStyle(ctx, style = {}, renderStyle = 'cartoon') {
  if (style.fill && style.fill !== 'none') {
    ctx.fillStyle = style.fill;
    ctx.fill();
  }
  if (style.stroke && style.stroke !== 'none' && (style.strokeWidth ?? 0) > 0) {
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = style.strokeWidth;
    ctx.lineCap = style.lineCap ?? 'round';
    ctx.lineJoin = style.lineJoin ?? 'round';
    if (style.dash) ctx.setLineDash(style.dash);
    ctx.stroke();

    // Hand-drawn sketchy double-pass contour
    if (renderStyle === 'sketch' && style.strokeWidth < 10) {
      ctx.save();
      ctx.translate(2.1, -1.5);
      ctx.globalAlpha *= 0.45;
      ctx.lineWidth = Math.max(1.2, style.strokeWidth * 0.52);
      ctx.stroke();
      ctx.restore();
    }

    if (style.dash) ctx.setLineDash([]);
  }
}

function svgStyleAttrs(style = {}, renderStyle = 'cartoon') {
  const parts = [];
  parts.push(`fill="${escapeXml(style.fill ?? 'none')}"`);
  if (style.stroke && style.stroke !== 'none' && (style.strokeWidth ?? 0) > 0) {
    parts.push(`stroke="${escapeXml(style.stroke)}"`);
    parts.push(`stroke-width="${Number((style.strokeWidth ?? 1).toFixed(2))}"`);
    parts.push(`stroke-linecap="${style.lineCap ?? 'round'}"`);
    parts.push(`stroke-linejoin="${style.lineJoin ?? 'round'}"`);
    if (style.dash) parts.push(`stroke-dasharray="${style.dash.join(' ')}"`);
  }
  if (renderStyle === 'pixel') {
    parts.push('shape-rendering="crispEdges"');
  }
  if (typeof style.opacity === 'number' && style.opacity < 1) {
    parts.push(`opacity="${Number(style.opacity.toFixed(3))}"`);
  }
  return parts.join(' ');
}

export class CanvasTarget {
  constructor(ctx, styleOpts = {}) {
    this.ctx = ctx;
    this.styleOpts = styleOpts;
    this.renderStyle = styleOpts.style ?? 'cartoon';
    this.mirrorStack = [false];
  }

  get isMirrored() {
    return this.mirrorStack[this.mirrorStack.length - 1];
  }

  push(tr = {}) {
    const { ctx } = this;
    ctx.save();
    let mirrored = this.isMirrored;
    if (tr.tx || tr.ty) ctx.translate(tr.tx ?? 0, tr.ty ?? 0);
    if (tr.rot) ctx.rotate(tr.rot);
    if (tr.sx !== undefined || tr.sy !== undefined) {
      const sx = tr.sx ?? 1;
      const sy = tr.sy ?? 1;
      ctx.scale(sx, sy);
      if (sx < 0) mirrored = !mirrored;
    }
    if (typeof tr.alpha === 'number') ctx.globalAlpha *= tr.alpha;
    this.mirrorStack.push(mirrored);
  }

  pop() {
    this.ctx.restore();
    if (this.mirrorStack.length > 1) this.mirrorStack.pop();
  }

  circle(cx, cy, r, rawStyle) {
    const style = adaptDrawStyle(rawStyle, this.styleOpts);
    const { ctx } = this;
    ctx.save();
    if (typeof style.opacity === 'number') ctx.globalAlpha *= style.opacity;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(0, r), 0, Math.PI * 2);
    applyCanvasStyle(ctx, style, this.renderStyle);
    ctx.restore();
  }

  ellipse(cx, cy, rx, ry, rot = 0, rawStyle = {}) {
    const style = adaptDrawStyle(rawStyle, this.styleOpts);
    const { ctx } = this;
    ctx.save();
    if (typeof style.opacity === 'number') ctx.globalAlpha *= style.opacity;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(0, rx), Math.max(0, ry), rot, 0, Math.PI * 2);
    applyCanvasStyle(ctx, style, this.renderStyle);
    ctx.restore();
  }

  roundRect(x, y, w, h, r = 0, rawStyle = {}) {
    const style = adaptDrawStyle(rawStyle, this.styleOpts);
    const { ctx } = this;
    ctx.save();
    if (typeof style.opacity === 'number') ctx.globalAlpha *= style.opacity;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, this.renderStyle === 'pixel' ? 0 : r);
    applyCanvasStyle(ctx, style, this.renderStyle);
    ctx.restore();
  }

  path(cmds, rawStyle = {}) {
    const style = adaptDrawStyle(rawStyle, this.styleOpts);
    const { ctx } = this;
    ctx.save();
    if (typeof style.opacity === 'number') ctx.globalAlpha *= style.opacity;
    tracePathToCanvas(ctx, cmds);
    applyCanvasStyle(ctx, style, this.renderStyle);
    ctx.restore();
  }

  line(x1, y1, x2, y2, rawStyle = {}) {
    const style = adaptDrawStyle({ ...rawStyle, fill: 'none' }, this.styleOpts);
    if (!style.stroke || style.stroke === 'none' || !style.strokeWidth) return;
    const { ctx } = this;
    ctx.save();
    if (typeof style.opacity === 'number') ctx.globalAlpha *= style.opacity;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    applyCanvasStyle(ctx, style, this.renderStyle);
    ctx.restore();
  }

  text(str, x, y, rawStyle = {}) {
    const style = adaptDrawStyle(rawStyle, this.styleOpts);
    const { ctx } = this;
    ctx.save();
    if (typeof style.opacity === 'number') ctx.globalAlpha *= style.opacity;
    ctx.translate(x, y);
    if (this.isMirrored && !style.keepFlipped) ctx.scale(-1, 1);
    const weight = style.fontWeight ?? 800;
    const size = style.fontSize ?? 22;
    const family = style.fontFamily ?? '"Segoe UI", system-ui, sans-serif';
    ctx.font = `${weight} ${size}px ${family}`;
    ctx.textAlign = style.align ?? 'center';
    ctx.textBaseline = style.baseline ?? 'middle';
    if (style.stroke && style.stroke !== 'none' && style.strokeWidth) {
      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = style.strokeWidth;
      ctx.lineJoin = style.lineJoin ?? 'round';
      ctx.strokeText(str, 0, 0);
    }
    ctx.fillStyle = style.fill ?? '#221833';
    ctx.fillText(str, 0, 0);
    ctx.restore();
  }
}

export class SvgTarget {
  constructor(styleOpts = {}) {
    this.nodes = [];
    this.styleOpts = styleOpts;
    this.renderStyle = styleOpts.style ?? 'cartoon';
    this.mirrorStack = [false];
  }

  get isMirrored() {
    return this.mirrorStack[this.mirrorStack.length - 1];
  }

  push(tr = {}) {
    const transforms = [];
    if (tr.tx || tr.ty) transforms.push(`translate(${Number((tr.tx ?? 0).toFixed(2))} ${Number((tr.ty ?? 0).toFixed(2))})`);
    if (tr.rot) transforms.push(`rotate(${Number(((tr.rot * 180) / Math.PI).toFixed(2))})`);
    if (tr.sx !== undefined || tr.sy !== undefined) {
      transforms.push(`scale(${Number((tr.sx ?? 1).toFixed(4))} ${Number((tr.sy ?? 1).toFixed(4))})`);
    }
    const attrs = [];
    if (transforms.length) attrs.push(`transform="${transforms.join(' ')}"`);
    if (typeof tr.alpha === 'number' && tr.alpha < 1) attrs.push(`opacity="${Number(tr.alpha.toFixed(3))}"`);
    this.nodes.push(`<g${attrs.length ? ' ' + attrs.join(' ') : ''}>`);
    let mirrored = this.isMirrored;
    if ((tr.sx ?? 1) < 0) mirrored = !mirrored;
    this.mirrorStack.push(mirrored);
  }

  pop() {
    this.nodes.push('</g>');
    if (this.mirrorStack.length > 1) this.mirrorStack.pop();
  }

  circle(cx, cy, r, rawStyle) {
    const style = adaptDrawStyle(rawStyle, this.styleOpts);
    this.nodes.push(
      `<circle cx="${Number(cx.toFixed(2))}" cy="${Number(cy.toFixed(2))}" r="${Number(Math.max(0, r).toFixed(2))}" ${svgStyleAttrs(style, this.renderStyle)}/>`
    );
  }

  ellipse(cx, cy, rx, ry, rot = 0, rawStyle = {}) {
    const style = adaptDrawStyle(rawStyle, this.styleOpts);
    const tr = rot ? ` transform="rotate(${Number(((rot * 180) / Math.PI).toFixed(2))} ${Number(cx.toFixed(2))} ${Number(cy.toFixed(2))})"` : '';
    this.nodes.push(
      `<ellipse cx="${Number(cx.toFixed(2))}" cy="${Number(cy.toFixed(2))}" rx="${Number(Math.max(0, rx).toFixed(2))}" ry="${Number(Math.max(0, ry).toFixed(2))}"${tr} ${svgStyleAttrs(style, this.renderStyle)}/>`
    );
  }

  roundRect(x, y, w, h, r = 0, rawStyle = {}) {
    const style = adaptDrawStyle(rawStyle, this.styleOpts);
    const rad = this.renderStyle === 'pixel' ? 0 : Array.isArray(r) ? r[0] : r;
    this.nodes.push(
      `<rect x="${Number(x.toFixed(2))}" y="${Number(y.toFixed(2))}" width="${Number(w.toFixed(2))}" height="${Number(h.toFixed(2))}" rx="${Number(Math.max(0, rad).toFixed(2))}" ${svgStyleAttrs(style, this.renderStyle)}/>`
    );
  }

  path(cmds, rawStyle = {}) {
    const style = adaptDrawStyle(rawStyle, this.styleOpts);
    const d = cmdsToPathData(cmds);
    this.nodes.push(`<path d="${escapeXml(d)}" ${svgStyleAttrs(style, this.renderStyle)}/>`);
  }

  line(x1, y1, x2, y2, rawStyle = {}) {
    const style = adaptDrawStyle({ ...rawStyle, fill: 'none' }, this.styleOpts);
    if (!style.stroke || style.stroke === 'none' || !style.strokeWidth) return;
    this.nodes.push(
      `<line x1="${Number(x1.toFixed(2))}" y1="${Number(y1.toFixed(2))}" x2="${Number(x2.toFixed(2))}" y2="${Number(y2.toFixed(2))}" ${svgStyleAttrs(style, this.renderStyle)}/>`
    );
  }

  text(str, x, y, rawStyle = {}) {
    const style = adaptDrawStyle(rawStyle, this.styleOpts);
    const weight = style.fontWeight ?? 800;
    const size = style.fontSize ?? 22;
    const family = style.fontFamily ?? 'Segoe UI, system-ui, sans-serif';
    const anchor = style.align === 'left' ? 'start' : style.align === 'right' ? 'end' : 'middle';
    const tr = this.isMirrored && !style.keepFlipped ? ` transform="translate(${Number(x.toFixed(2))} ${Number(y.toFixed(2))}) scale(-1 1)"` : '';
    const tx = tr ? 0 : Number(x.toFixed(2));
    const ty = tr ? 0 : Number(y.toFixed(2));
    const strokeAttrs =
      style.stroke && style.stroke !== 'none' && style.strokeWidth
        ? ` stroke="${escapeXml(style.stroke)}" stroke-width="${style.strokeWidth}" paint-order="stroke"`
        : '';
    this.nodes.push(
      `<text x="${tx}" y="${ty}"${tr} fill="${escapeXml(style.fill ?? '#221833')}" font-family="${escapeXml(family)}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" dominant-baseline="central"${strokeAttrs}>${escapeXml(str)}</text>`
    );
  }

  toContent() {
    return this.nodes.join('\n');
  }
}
