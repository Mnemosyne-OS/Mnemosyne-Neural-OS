// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * shaderSources — the GLSL of the shader skins (mercury, prism, lava).
 *
 * WebGL 1 / GLSL ES 1.00, so every GPU that runs the app runs them. Every skin
 * reads the same uniforms, set by shaderGl on each paint:
 *
 *  - uW        phase weights (idle, listening, thinking, speaking), eased so a
 *              phase change blends instead of cutting;
 *  - uTime     the skin's phase-scaled clock (orbPhaseTime);
 *  - uLevel    her voice loudness, 0 outside speech;
 *  - uOnset    1 on a syllable's attack, decaying;
 *  - uListen   an attentive pulse while listening (the app has no microphone
 *              meter, so it never pretends to follow the person's voice);
 *  - uC1..uC3  the state colour, then the house pink and cyan (shaderPalette);
 *  - uZoom     how much of the canvas the body fills (shaderMotion.shaderOrbLayout).
 *
 * GLSL traps avoided on purpose: `pow` of a negative base is undefined (squares
 * are written x*x), and `smoothstep` with edge0 > edge1 is undefined (`fall`).
 */
import type { OrbShaderSkinId } from '../orbFaceConfig';

/**
 * The vertex shader every skin shares. It passes each vertex of the full-screen triangle through,
 * and the fragment shader does the drawing.
 */
export const SHADER_VERT = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.0,1.0);}';

/**
 * The GLSL every fragment shader starts with: the shared uniforms, the noise,
 * `fall` (a smoothstep whose edges stay in order) and the stage coordinates.
 */
export const SHADER_COMMON = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uLevel;
uniform float uOnset;
uniform float uListen;
uniform float uZoom;
uniform vec4 uW;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;
float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
                 mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
                 mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
float fall(float a, float b, float x){ return 1.0 - smoothstep(a, b, x); }
vec2 stageUV(){ return (gl_FragCoord.xy - 0.5 * uRes) / (0.5 * min(uRes.x, uRes.y)) * uZoom; }
float pixelUV(){ return 2.0 * uZoom / min(uRes.x, uRes.y); }
`;

/** Mercury: a raymarched chrome drop reflecting a turning studio; spikes of ferrofluid on her syllables. */
const MERCURY = `
float spikeAmp(){ return uW.w * (0.02 + 0.30 * uLevel + 0.12 * uOnset); }
float map(vec3 p){
  float tw = uW.z * 1.5 * sin(uTime * 0.9);
  float c = cos(p.y * tw); float s = sin(p.y * tw);
  p.xz = mat2(c, -s, s, c) * p.xz;
  float r = length(p);
  vec3 n = p / max(r, 1e-4);
  float R = 0.56 + 0.025 * sin(uTime * 1.3) * uW.x - 0.04 * uW.y + 0.05 * uLevel * uW.w;
  float d = 0.09 * (noise(n * 1.8 + vec3(0.0, uTime * 0.3, uTime * 0.17)) - 0.5);
  d += uW.z * 0.075 * sin(n.x * 3.0 + uTime * 1.7) * sin(n.y * 3.0 + uTime * 1.1) * sin(n.z * 3.0 + uTime * 1.4);
  float front = acos(clamp(n.z, -1.0, 1.0));
  d += uW.y * (0.008 + 0.035 * uListen) * sin(front * 16.0 + uTime * 9.0) * fall(0.2, 2.6, front);
  vec3 q = n * 8.5 + vec3(uTime * 0.15, 0.0, uTime * 0.1);
  float sp = abs(sin(q.x) * sin(q.y) * sin(q.z));
  sp = sp * sp * sp;
  float amp = spikeAmp();
  d += amp * sp;
  return (r - R - d) * mix(0.55, 0.28, clamp(amp * 2.5, 0.0, 1.0));
}
vec3 calcN(vec3 p){
  const float h = 0.0012;
  const vec2 k = vec2(1.0, -1.0);
  return normalize(k.xyy * map(p + k.xyy * h) + k.yyx * map(p + k.yyx * h) + k.yxy * map(p + k.yxy * h) + k.xxx * map(p + k.xxx * h));
}
vec3 env(vec3 d){
  float a = uTime * 0.12; float ca = cos(a); float sa = sin(a);
  d.xz = mat2(ca, -sa, sa, ca) * d.xz;
  float y = d.y;
  vec3 col = mix(vec3(0.015, 0.014, 0.025), vec3(0.06, 0.06, 0.09), smoothstep(-0.8, 0.5, y));
  float hb = (y - 0.02) * 7.0;
  col += uC1 * 0.9 * exp(-hb * hb);
  col += vec3(1.0) * 1.6 * smoothstep(0.62, 0.8, y) * fall(0.3, 0.9, abs(d.x));
  col += uC2 * 1.6 * smoothstep(0.8, 0.95, d.x) * fall(0.0, 0.6, abs(y));
  col += uC3 * 1.3 * smoothstep(0.8, 0.95, -d.z) * fall(0.0, 0.7, abs(y + 0.2));
  col += vec3(0.9) * smoothstep(0.85, 0.98, -d.x) * fall(0.0, 0.35, abs(y - 0.3));
  return col;
}
void main(){
  vec2 uv = stageUV();
  vec3 ro = vec3(0.0, 0.0, 2.4);
  vec3 rd = normalize(vec3(uv * 0.46, -1.0));
  float t = 0.0; float md = 10.0; bool hit = false;
  for (int i = 0; i < 96; i++) {
    vec3 p = ro + rd * t;
    float d = map(p);
    md = min(md, d);
    if (d < 0.0008) { hit = true; break; }
    t += d;
    if (t > 4.5) break;
  }
  vec3 col; float a;
  if (hit) {
    vec3 p = ro + rd * t;
    vec3 n = calcN(p);
    vec3 r = reflect(rd, n);
    float fr = pow(1.0 - max(dot(n, -rd), 0.0), 2.5);
    col = env(r);
    col = mix(col, col * (0.6 + 0.9 * uC1), 0.35);
    col += mix(uC3, uC2, 0.5 + 0.5 * n.y) * fr * 0.7;
    col += uC1 * uOnset * uW.w * 0.25;
    col = col / (1.0 + col);
    col = pow(col, vec3(0.85));
    a = 1.0;
  } else {
    float g = min(1.0, exp(-max(md, 0.0) * 22.0) * (0.25 + 0.9 * uLevel * uW.w + 0.6 * uListen * uW.y + 0.2 * uW.z));
    col = uC1 * g; a = g;
  }
  gl_FragColor = vec4(min(col, vec3(a)), a);
}
`;

/** Prism: a glass marble faked in 2D (lens, dispersion rim, highlights) holding a domain-warped ink cloud. */
const PRISM = `
uniform float uRing;
uniform float uRingA;
mat2 rot(float a){ float c = cos(a); float s = sin(a); return mat2(c, -s, s, c); }
float fbm(vec3 p){ float s = 0.0; float a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.02 + vec3(3.1, 1.7, 5.3); a *= 0.5; } return s; }
vec3 ink(vec2 q){
  float rr = length(q);
  q = rot(uTime * 0.22 + uW.z * 2.2 * (1.25 - rr)) * q;
  vec3 p = vec3(q * (1.5 + 0.9 * uW.y), uTime * 0.09);
  vec2 w = vec2(fbm(p + vec3(0.0, 0.0, uTime * 0.05)), fbm(p + vec3(5.2, 1.3, 2.7)));
  float amt = 1.1 + 1.8 * uLevel * uW.w + 0.5 * uW.z;
  float d = fbm(p + vec3(w * amt, uTime * 0.04));
  float veil = smoothstep(0.32, 0.78, d);
  vec3 col = mix(uC3 * 0.55, uC1, smoothstep(0.35, 0.68, d));
  col = mix(col, uC2 * 1.15, smoothstep(0.55, 0.9, w.y) * 0.8);
  col *= veil * (0.75 + 1.1 * uLevel * uW.w + 0.5 * uListen * uW.y);
  col *= mix(1.0, fall(0.2, 1.1, rr), uW.y * 0.8);
  col += uC1 * exp(-rr * rr * 7.0) * (0.12 + 1.1 * uOnset * uW.w + 0.9 * uListen * uW.y);
  float e = (rr - uRing) * 14.0;
  col += mix(uC1, vec3(1.0), 0.4) * uRingA * exp(-e * e) * 1.2;
  return col;
}
void main(){
  vec2 uv = stageUV();
  float L = length(uv);
  float R = 0.72 + 0.035 * uLevel * uW.w + 0.015 * sin(uTime * 0.9);
  float px = pixelUV();
  float inside = fall(R - px * 1.5, R + px * 0.5, L);
  vec2 q = uv / R;
  float q2 = min(dot(q, q), 1.0);
  float z = sqrt(1.0 - q2);
  vec2 iq = q / (0.5 + 0.5 * z) * 0.85;
  vec3 c = ink(iq);
  c *= 0.45 + 0.55 * z;
  c += uC1 * 0.05 + vec3(0.012, 0.012, 0.02);
  float zr = sqrt(max(0.0, 1.0 - q2 * 1.03));
  float zb = sqrt(max(0.0, 1.0 - q2 * 0.97));
  vec3 rim = vec3(pow(1.0 - zr, 3.0), pow(1.0 - z, 3.0), pow(1.0 - zb, 3.0));
  c += rim * mix(vec3(1.0), uC2, 0.35) * 0.85;
  vec2 h1 = (q - vec2(-0.36, 0.44)) * vec2(1.0, 1.7);
  c += vec3(1.0) * exp(-dot(h1, h1) * 34.0) * 0.85;
  vec2 h2 = q - vec2(0.45, -0.52);
  c += vec3(1.0) * exp(-dot(h2, h2) * 160.0) * 0.35;
  float cres = smoothstep(0.6, 0.97, sqrt(q2)) * fall(-0.7, 0.0, q.y + q.x * 0.35);
  c += uC2 * cres * 0.4;
  c = c / (1.0 + c * 0.55);
  float g = exp(-max(L - R, 0.0) * 9.0) * (0.18 + 0.7 * uLevel * uW.w + 0.45 * uListen * uW.y + 0.12 * uW.z);
  g *= 1.0 - inside;
  vec3 col = c * inside + uC1 * g;
  float a = clamp(inside + g, 0.0, 1.0);
  gl_FragColor = vec4(min(col, vec3(a)), a);
}
`;

/** Lava: seven metaballs (one mother, six satellites) placed by the springs of shaderMotion. */
const LAVA = `
uniform vec3 uB[7];
void main(){
  vec2 uv = stageUV();
  float f = 0.0; vec3 cw = vec3(0.0); vec2 gr = vec2(0.0);
  for (int i = 0; i < 7; i++) {
    vec2 d = uv - uB[i].xy;
    float dd = dot(d, d) + 1e-4;
    float k = uB[i].z * uB[i].z / dd;
    f += k;
    vec3 ci = (i == 0) ? uC1 : ((i == 1 || i == 3 || i == 5) ? uC2 : uC3);
    cw += ci * k;
    gr += -2.0 * k * d / dd;
  }
  vec3 base = cw / max(f, 1e-4);
  float px = pixelUV();
  float gm = max(length(gr), 1e-3);
  float sd = (f - 1.0) / gm;
  float inside = smoothstep(-px, px, sd);
  float tilt = exp(-max(sd, 0.0) * 14.0);
  vec3 n = normalize(vec3(-(gr / gm) * tilt * 1.2, 1.0 - tilt * 0.5 + 0.3));
  vec3 l = normalize(vec3(-0.45, 0.6, 0.75));
  float diff = max(dot(n, l), 0.0);
  float spec = pow(max(dot(reflect(-l, n), vec3(0.0, 0.0, 1.0)), 0.0), 36.0);
  float neon = exp(-max(sd, 0.0) * 26.0);
  vec3 body = base * (0.10 + 0.35 * diff) + base * neon * 1.25 + vec3(1.0) * spec * 0.8;
  body += base * smoothstep(2.0, 7.0, f) * (0.35 + 0.6 * uLevel * uW.w);
  body = body / (1.0 + body * 0.5);
  float halo = smoothstep(0.18, 1.0, f) * (1.0 - inside) * (0.28 + 0.6 * uLevel * uW.w + 0.4 * uListen * uW.y);
  vec3 col = body * inside + base * halo;
  float a = clamp(inside + halo, 0.0, 1.0);
  gl_FragColor = vec4(min(col, vec3(a)), a);
}
`;

/**
 * The fragment shader body of each skin, by skin id.
 * shaderGl appends it to SHADER_COMMON and compiles the two as one source.
 */
export const SHADER_FRAGMENTS: Record<OrbShaderSkinId, string> = { mercury: MERCURY, prism: PRISM, lava: LAVA };

/**
 * Radius of each skin's body at rest, in the shader's own units (uZoom = 1).
 * Mercury: its sphere seen by the camera; prism: the marble; lava: the merged
 * drops at rest. shaderOrbLayout scales each so the body matches the SVG skins.
 */
export const SHADER_BODY_RADIUS: Record<OrbShaderSkinId, number> = { mercury: 0.52, prism: 0.72, lava: 0.58 };
