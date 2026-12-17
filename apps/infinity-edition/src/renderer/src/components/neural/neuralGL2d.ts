// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * neuralGL2d — the 2D map's nodes, synapses and comets, drawn by the GPU.
 *
 * Raw WebGL2, no three.js: the 2D view projects in JavaScript already (the
 * figure, the tumble, the camera are `projectNodes`), so the GPU only receives
 * screen positions and draws three things, one call each — synapse lines,
 * comet points, and node quads whose fragment shader paints the whole node
 * (three bloom rings, the disc, the highlight, the outline) in one pass.
 *
 * The packing rules live in glFrameBuffers (pure, tested). This module is the
 * part a test cannot run: compile, upload, draw, and give the context back.
 *
 * `createGL2dLayer` returns null when the canvas gives no WebGL2 context; the
 * caller keeps the canvas painter then. A context LOST later (driver reset) is
 * reported through `onLost` so the caller can fall back the same way.
 */
import { NODE_STRIDE, LINE_STRIDE, POINT_STRIDE, parseColor, type GLFrameBuffers } from './glFrameBuffers';

const NODE_VS = `#version 300 es
in vec2 a_corner;
in vec2 a_center;
in float a_radius;
in float a_depth;
in vec3 a_color;
uniform vec2 u_view;
out vec2 v_local;
out float v_radius;
out float v_depth;
out vec3 v_color;
// Half-size of the quad in units of r: the widest bloom ring (1.8r, 1.0r wide).
const float EXTENT = 2.4;
void main() {
  vec2 pos = a_center + a_corner * a_radius * EXTENT;
  gl_Position = vec4(pos.x / u_view.x * 2.0 - 1.0, 1.0 - pos.y / u_view.y * 2.0, 0.0, 1.0);
  v_local = a_corner * EXTENT;
  v_radius = a_radius;
  v_depth = a_depth;
  v_color = a_color;
}`;

// Composites the canvas painter's six paths, back to front, in premultiplied
// alpha: bloom rings (1.8/1.0, 1.4/0.6, 1.1/0.3 × r, alpha 0x10/0x20/0x28 ×
// depth), the disc (0xee), the highlight (white, offset up-left), the outline
// (0x55, 0.5 px).
const NODE_FS = `#version 300 es
precision mediump float;
in vec2 v_local;
in float v_radius;
in float v_depth;
in vec3 v_color;
uniform float u_highlightAlpha;
out vec4 outColor;
float ring(float d, float k, float w, float px) {
  return 1.0 - smoothstep(w * 0.5 - px * 0.5, w * 0.5 + px * 0.5, abs(d - k));
}
float disc(float d, float rad, float px) {
  return clamp((rad - d) / px + 0.5, 0.0, 1.0);
}
vec4 over(vec4 dst, vec3 c, float a) {
  return vec4(c * a, a) + dst * (1.0 - a);
}
void main() {
  float d = length(v_local);
  float px = 1.0 / max(v_radius, 0.5);
  vec4 acc = vec4(0.0);
  acc = over(acc, v_color, ring(d, 1.8, 1.0, px) * (16.0 / 255.0) * v_depth);
  acc = over(acc, v_color, ring(d, 1.4, 0.6, px) * (32.0 / 255.0) * v_depth);
  acc = over(acc, v_color, ring(d, 1.1, 0.3, px) * (40.0 / 255.0) * v_depth);
  acc = over(acc, v_color, disc(d, 1.0, px) * (238.0 / 255.0));
  acc = over(acc, vec3(1.0), disc(length(v_local - vec2(-0.28, -0.28)), 0.35, px) * u_highlightAlpha);
  acc = over(acc, v_color, ring(d, 1.0, 0.5 * px, px) * (85.0 / 255.0));
  if (acc.a < 0.002) discard;
  outColor = acc;
}`;

const LINE_VS = `#version 300 es
in vec2 a_pos;
in vec4 a_color;
in float a_dist;
uniform vec2 u_view;
out vec4 v_color;
out float v_dist;
void main() {
  gl_Position = vec4(a_pos.x / u_view.x * 2.0 - 1.0, 1.0 - a_pos.y / u_view.y * 2.0, 0.0, 1.0);
  v_color = a_color;
  v_dist = a_dist;
}`;

// The painter's one dash pattern, [1.5, 3.5], for synapses between two vaults.
const LINE_FS = `#version 300 es
precision mediump float;
in vec4 v_color;
in float v_dist;
out vec4 outColor;
void main() {
  if (v_dist >= 0.0 && mod(v_dist, 5.0) > 1.5) discard;
  outColor = vec4(v_color.rgb * v_color.a, v_color.a);
}`;

const POINT_VS = `#version 300 es
in vec2 a_pos;
in float a_size;
in vec4 a_color;
uniform vec2 u_view;
out vec4 v_color;
void main() {
  gl_Position = vec4(a_pos.x / u_view.x * 2.0 - 1.0, 1.0 - a_pos.y / u_view.y * 2.0, 0.0, 1.0);
  gl_PointSize = a_size;
  v_color = a_color;
}`;

const POINT_FS = `#version 300 es
precision mediump float;
in vec4 v_color;
out vec4 outColor;
void main() {
  float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
  float a = v_color.a * (1.0 - smoothstep(0.7, 1.0, d));
  if (a < 0.002) discard;
  outColor = vec4(v_color.rgb * a, a);
}`;

export interface GL2dLayer {
  /**
   * Draws one frame. `background` is cleared to first; null clears to
   * transparent, for a canvas under this one that paints the background itself.
   */
  draw(frame: GLFrameBuffers, width: number, height: number, isDark: boolean, background: string | null): void;
  dispose(): void;
}

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const make = (type: number, src: string): WebGLShader => {
    const s = gl.createShader(type);
    if (!s) throw new Error('createShader returned null');
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error(`shader did not compile: ${log}`);
    }
    return s;
  };
  const p = gl.createProgram();
  if (!p) throw new Error('createProgram returned null');
  const v = make(gl.VERTEX_SHADER, vs);
  const f = make(gl.FRAGMENT_SHADER, fs);
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(`program did not link: ${gl.getProgramInfoLog(p)}`);
  }
  return p;
}

/** Binds `name` of `program` to the currently bound ARRAY_BUFFER. */
function attr(gl: WebGL2RenderingContext, program: WebGLProgram, name: string, size: number, strideFloats: number, offsetFloats: number, divisor = 0): void {
  const loc = gl.getAttribLocation(program, name);
  if (loc < 0) return; // optimised away: nothing to bind
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, size, gl.FLOAT, false, strideFloats * 4, offsetFloats * 4);
  gl.vertexAttribDivisor(loc, divisor);
}

/**
 * The layer on `canvas`, or null when the canvas has no WebGL2 context or the
 * shaders do not build (the reason is logged). `onLost` fires once if the GPU
 * drops the context later.
 */
export function createGL2dLayer(canvas: HTMLCanvasElement, onLost: () => void): GL2dLayer | null {
  let gl: WebGL2RenderingContext | null;
  try {
    gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: true, alpha: true });
  } catch (err) {
    console.warn('[neural-gl2d] no WebGL2 context:', err);
    return null;
  }
  if (!gl) return null;
  // A canvas that already gave its context back returns that LOST context
  // again; building on it fails in the shaders and would read as a GPU fault.
  if (gl.isContextLost()) {
    console.warn('[neural-gl2d] this canvas already lost its context; a fresh canvas is needed');
    return null;
  }
  const g = gl;

  let nodeProg: WebGLProgram, lineProg: WebGLProgram, pointProg: WebGLProgram;
  try {
    nodeProg = compile(g, NODE_VS, NODE_FS);
    lineProg = compile(g, LINE_VS, LINE_FS);
    pointProg = compile(g, POINT_VS, POINT_FS);
  } catch (err) {
    console.warn('[neural-gl2d] shaders failed, keeping the canvas painter:', err);
    return null;
  }

  const cornerBuf = g.createBuffer();
  const nodeBuf = g.createBuffer();
  const lineBuf = g.createBuffer();
  const pointBuf = g.createBuffer();
  const nodeVao = g.createVertexArray();
  const lineVao = g.createVertexArray();
  const pointVao = g.createVertexArray();

  g.bindVertexArray(nodeVao);
  g.bindBuffer(g.ARRAY_BUFFER, cornerBuf);
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), g.STATIC_DRAW);
  attr(g, nodeProg, 'a_corner', 2, 2, 0);
  g.bindBuffer(g.ARRAY_BUFFER, nodeBuf);
  attr(g, nodeProg, 'a_center', 2, NODE_STRIDE, 0, 1);
  attr(g, nodeProg, 'a_radius', 1, NODE_STRIDE, 2, 1);
  attr(g, nodeProg, 'a_depth', 1, NODE_STRIDE, 3, 1);
  attr(g, nodeProg, 'a_color', 3, NODE_STRIDE, 4, 1);

  g.bindVertexArray(lineVao);
  g.bindBuffer(g.ARRAY_BUFFER, lineBuf);
  attr(g, lineProg, 'a_pos', 2, LINE_STRIDE, 0);
  attr(g, lineProg, 'a_color', 4, LINE_STRIDE, 2);
  attr(g, lineProg, 'a_dist', 1, LINE_STRIDE, 6);

  g.bindVertexArray(pointVao);
  g.bindBuffer(g.ARRAY_BUFFER, pointBuf);
  attr(g, pointProg, 'a_pos', 2, POINT_STRIDE, 0);
  attr(g, pointProg, 'a_size', 1, POINT_STRIDE, 2);
  attr(g, pointProg, 'a_color', 4, POINT_STRIDE, 3);
  g.bindVertexArray(null);

  const uView = {
    node: g.getUniformLocation(nodeProg, 'u_view'),
    line: g.getUniformLocation(lineProg, 'u_view'),
    point: g.getUniformLocation(pointProg, 'u_view'),
  };
  const uHighlight = g.getUniformLocation(nodeProg, 'u_highlightAlpha');

  let lost = false;
  const handleLost = (e: Event) => {
    e.preventDefault();
    if (lost) return;
    lost = true;
    console.warn('[neural-gl2d] WebGL context lost; the 2D map falls back to the canvas painter');
    onLost();
  };
  canvas.addEventListener('webglcontextlost', handleLost);

  return {
    draw(frame, width, height, isDark, background) {
      if (lost) return;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      g.viewport(0, 0, width, height);
      if (background === null) {
        g.clearColor(0, 0, 0, 0);
      } else {
        const [br, bg, bb] = parseColor(background);
        g.clearColor(br, bg, bb, 1);
      }
      g.clear(g.COLOR_BUFFER_BIT);
      g.enable(g.BLEND);
      g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);

      if (frame.lineVertexCount > 0) {
        g.useProgram(lineProg);
        g.uniform2f(uView.line, width, height);
        g.bindVertexArray(lineVao);
        g.bindBuffer(g.ARRAY_BUFFER, lineBuf);
        g.bufferData(g.ARRAY_BUFFER, frame.lines.subarray(0, frame.lineVertexCount * LINE_STRIDE), g.STREAM_DRAW);
        g.drawArrays(g.LINES, 0, frame.lineVertexCount);
      }
      if (frame.pointCount > 0) {
        g.useProgram(pointProg);
        g.uniform2f(uView.point, width, height);
        g.bindVertexArray(pointVao);
        g.bindBuffer(g.ARRAY_BUFFER, pointBuf);
        g.bufferData(g.ARRAY_BUFFER, frame.points.subarray(0, frame.pointCount * POINT_STRIDE), g.STREAM_DRAW);
        g.drawArrays(g.POINTS, 0, frame.pointCount);
      }
      if (frame.nodeCount > 0) {
        g.useProgram(nodeProg);
        g.uniform2f(uView.node, width, height);
        g.uniform1f(uHighlight, isDark ? 0.25 : 0.45);
        g.bindVertexArray(nodeVao);
        g.bindBuffer(g.ARRAY_BUFFER, nodeBuf);
        g.bufferData(g.ARRAY_BUFFER, frame.nodes.subarray(0, frame.nodeCount * NODE_STRIDE), g.STREAM_DRAW);
        g.drawArraysInstanced(g.TRIANGLES, 0, 6, frame.nodeCount);
      }
      g.bindVertexArray(null);
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', handleLost);
      if (!lost) {
        for (const b of [cornerBuf, nodeBuf, lineBuf, pointBuf]) g.deleteBuffer(b);
        for (const v of [nodeVao, lineVao, pointVao]) g.deleteVertexArray(v);
        for (const p of [nodeProg, lineProg, pointProg]) g.deleteProgram(p);
      }
      // A browser keeps ~16 contexts; hand this one back now (see neuralGraphWebGLUtils).
      g.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
