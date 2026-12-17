// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * shaderGl — ONE WebGL context for every shader orb on screen.
 *
 * The studio's gallery mounts a thumbnail per skin, the chat a glyph per
 * window, the assistant its big orb: one context each would hit the browser's
 * cap (~16) and lose the oldest. So a single offscreen canvas draws each orb in
 * turn, in its bottom-left corner, and the orb copies that corner into its own
 * 2D canvas in the same task (the drawing buffer is still intact there).
 *
 * Never throws: no WebGL, a shader that does not compile or a lost context
 * make `paintShaderOrb` return false, and the orb shows its still disc.
 *
 * @module shell/voice/shader/shaderGl
 */
import type { OrbShaderSkinId } from '../orbFaceConfig';
import type { ShaderMotion } from './shaderMotion';
import { SHADER_COMMON, SHADER_FRAGMENTS, SHADER_VERT } from './shaderSources';

/**
 * Largest side, in device pixels, a shader orb is drawn at. A full-screen orb
 * past it is scaled up by the browser: mercury raymarches every pixel, and a
 * million of them a frame would take the GPU from the board.
 */
export const SHADER_MAX_PX = 768;

interface Program { prog: WebGLProgram; loc: Map<string, WebGLUniformLocation | null> }

interface Shared {
  canvas: HTMLCanvasElement;
  gl: WebGLRenderingContext;
  programs: Map<OrbShaderSkinId, Program | null>;
  lost: boolean;
}

let shared: Shared | null = null;
let unavailable = false;
const outputs = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D | null>();

/** A real WebGL context, not a stand-in that only has the 2D methods. */
function isWebGl(ctx: unknown): ctx is WebGLRenderingContext {
  const gl = ctx as Partial<WebGLRenderingContext> | null;
  return !!gl && typeof gl.createShader === 'function' && typeof gl.drawArrays === 'function' && typeof gl.isContextLost === 'function';
}

/** The full-screen triangle every skin is drawn on, at attribute 0. */
function setupGeometry(gl: WebGLRenderingContext): void {
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
}

function getShared(): Shared | null {
  if (shared) return shared.lost ? null : shared;
  if (unavailable) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 64; canvas.height = 64;
    const ctx = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!isWebGl(ctx)) {
      unavailable = true;
      console.warn('[orb] WebGL unavailable: the shader skins show a still disc');
      return null;
    }
    const s: Shared = { canvas, gl: ctx, programs: new Map(), lost: false };
    setupGeometry(ctx);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      s.lost = true;
      s.programs.clear();
      console.warn('[orb] WebGL context lost: the shader orbs on screen show a still disc; an orb shown again after the context comes back is drawn');
    });
    canvas.addEventListener('webglcontextrestored', () => {
      s.lost = false;
      setupGeometry(s.gl);
    });
    shared = s;
    return s;
  } catch (err) {
    unavailable = true;
    console.warn('[orb] WebGL could not start, the shader skins show a still disc:', err instanceof Error ? err.message : err);
    return null;
  }
}

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('createShader returned nothing');
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(log || 'compile failed');
  }
  return sh;
}

/** The skin's program, compiled once. A failure is remembered (and logged once) until the context is rebuilt. */
function programFor(s: Shared, skin: OrbShaderSkinId): Program | null {
  if (s.programs.has(skin)) return s.programs.get(skin) ?? null;
  const gl = s.gl;
  let program: Program | null = null;
  try {
    const vs = compile(gl, gl.VERTEX_SHADER, SHADER_VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, SHADER_COMMON + SHADER_FRAGMENTS[skin]);
    const prog = gl.createProgram();
    if (!prog) throw new Error('createProgram returned nothing');
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'a');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link failed');
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    program = { prog, loc: new Map() };
  } catch (err) {
    console.error(`[orb] the ${skin} shader did not compile, it shows a still disc:`, err instanceof Error ? err.message : err);
  }
  s.programs.set(skin, program);
  return program;
}

/**
 * Draws one frame of `skin` into `target` (a 2D canvas whose width and height
 * are its backing pixels, square). Every uniform is set on every paint: the
 * context is shared, the previous orb left its own values behind.
 *
 * @returns false when the orb must fall back to its still disc.
 */
export function paintShaderOrb(skin: OrbShaderSkinId, target: HTMLCanvasElement, m: ShaderMotion, zoom: number): boolean {
  const s = getShared();
  if (!s || s.gl.isContextLost()) return false;
  const p = programFor(s, skin);
  if (!p) return false;
  const w = target.width, h = target.height;
  if (w < 1 || h < 1) return true;
  let out = outputs.get(target);
  if (out === undefined) { out = target.getContext('2d'); outputs.set(target, out); }
  if (!out) return false;

  const { gl, canvas } = s;
  // Grow only: a canvas resized every frame for orbs of two sizes would reallocate twice a frame.
  if (canvas.width < w || canvas.height < h) {
    canvas.width = Math.max(canvas.width, w);
    canvas.height = Math.max(canvas.height, h);
  }
  gl.useProgram(p.prog);
  gl.viewport(0, 0, w, h);
  gl.enable(gl.SCISSOR_TEST);
  gl.scissor(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);

  const u = (name: string): WebGLUniformLocation | null => {
    if (!p.loc.has(name)) p.loc.set(name, gl.getUniformLocation(p.prog, name));
    return p.loc.get(name) ?? null;
  };
  gl.uniform2f(u('uRes'), w, h);
  gl.uniform1f(u('uTime'), m.t);
  gl.uniform1f(u('uLevel'), m.voice.level);
  gl.uniform1f(u('uOnset'), m.voice.onset);
  gl.uniform1f(u('uListen'), m.listen);
  gl.uniform1f(u('uZoom'), zoom);
  gl.uniform4f(u('uW'), m.w[0], m.w[1], m.w[2], m.w[3]);
  gl.uniform3fv(u('uC1'), m.palette.c1);
  gl.uniform3fv(u('uC2'), m.palette.c2);
  gl.uniform3fv(u('uC3'), m.palette.c3);
  if (skin === 'prism') {
    gl.uniform1f(u('uRing'), m.ring.r);
    gl.uniform1f(u('uRingA'), m.ring.a);
  } else if (skin === 'lava') {
    gl.uniform3fv(u('uB[0]'), m.dropBuf);
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  // The viewport sits at the GL canvas's bottom-left; image rows start at the top.
  out.clearRect(0, 0, w, h);
  out.drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, w, h);
  return true;
}
