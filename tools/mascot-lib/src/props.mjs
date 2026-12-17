/**
 * Attachable props, arms, and funny YouTube gags for any mascot.
 * All props attach cleanly via the mascot's anchor points (`leftHand`, `rightHand`, `headTop`, `groundY`).
 *
 * @module mascot-lib/props
 */

import { TAU, clamp, computeEntrance, easeOutBack } from './motion.mjs';
import { CanvasTarget } from './gfx.mjs';
import { drawSixPointStar } from './humanEngine.mjs';
import { resolvePalette } from './palettes.mjs';
import { STAGE_PROPS } from './catalog.mjs';

const HUMAN_CURSOR_WORD = STAGE_PROPS.find((p) => p.id === 'humanCursor')?.word ?? 'HUMAIN';

function drawArm(g, ax, ay, hx, hy, color, ink, strokeW = 4.2, handR = 11) {
  const mx = (ax + hx) / 2;
  const my = (ay + hy) / 2 + 10;
  g.path(
    [
      ['M', ax, ay],
      ['Q', mx, my, hx, hy],
    ],
    { stroke: ink, strokeWidth: strokeW + 9 }
  );
  g.path(
    [
      ['M', ax, ay],
      ['Q', mx, my, hx, hy],
    ],
    { stroke: color, strokeWidth: 9 }
  );
  g.circle(hx, hy, handR, { fill: color, stroke: ink, strokeWidth: strokeW });
}

function drawLaptopFire(g, x, y, time, ink) {
  // Laptop base + screen
  g.push({ tx: x, ty: y });
  g.roundRect(-42, 8, 84, 14, 6, { fill: '#94A3B8', stroke: ink, strokeWidth: 3.8 });
  g.roundRect(-36, -38, 72, 48, 8, { fill: '#475569', stroke: ink, strokeWidth: 3.8 });
  g.roundRect(-30, -32, 60, 36, 4, { fill: '#FF3B5C' });
  g.text('ERR', 0, -14, { fontSize: 16, fontWeight: 900, fill: '#FFFFFF' });

  // Animated layered comic flames
  for (let i = 0; i < 3; i++) {
    const fx = -18 + i * 18;
    const sway = Math.sin(time * 12 + i * 1.9) * 5;
    const fh = 32 + Math.cos(time * 10 + i) * 7;
    g.path(
      [
        ['M', fx - 12, -26],
        ['Q', fx - 14 + sway, -26 - fh * 0.65, fx + sway * 0.8, -26 - fh],
        ['Q', fx + 15 + sway, -26 - fh * 0.5, fx + 12, -26],
        ['Z'],
      ],
      { fill: '#FF6B2B', stroke: ink, strokeWidth: 3 }
    );
    g.path(
      [
        ['M', fx - 6, -26],
        ['Q', fx + sway * 0.5, -26 - fh * 0.6, fx + sway * 0.5, -26 - fh * 0.72],
        ['Q', fx + 7, -26 - fh * 0.35, fx + 6, -26],
        ['Z'],
      ],
      { fill: '#FFD166' }
    );
  }
  g.pop();
}

function drawCoffeeCup(g, x, y, time, ink) {
  g.push({ tx: x, ty: y });
  // Handle
  g.ellipse(18, 2, 9, 10, 0, { stroke: ink, strokeWidth: 7.5 });
  g.ellipse(18, 2, 9, 10, 0, { stroke: '#FFFFFF', strokeWidth: 3.5 });
  // Mug body
  g.roundRect(-17, -14, 34, 34, 7, { fill: '#FFFFFF', stroke: ink, strokeWidth: 4 });
  // Coffee top
  g.ellipse(0, -12, 14, 4, 0, { fill: '#6F4E37' });
  // Cute tiny heart on mug
  g.circle(-3, 4, 4.2, { fill: '#FF5E7E' });
  g.circle(3, 4, 4.2, { fill: '#FF5E7E' });
  g.path([['M', -7, 5], ['L', 0, 13], ['L', 7, 5], ['Z']], { fill: '#FF5E7E' });
  // Animated steam wisps
  for (let i = 0; i < 2; i++) {
    const sx = -6 + i * 12;
    const phase = (time * 1.4 + i * 0.5) % 1;
    const sy = -22 - phase * 22;
    g.path(
      [
        ['M', sx, sy + 10],
        ['Q', sx - 5, sy + 4, sx + 2, sy - 2],
      ],
      { stroke: '#CBD5E1', strokeWidth: 3, opacity: 1 - phase }
    );
  }
  g.pop();
}

function drawSign(g, x, y, text, theme, rot = -0.05) {
  g.push({ tx: x, ty: y, rot });
  // Wooden/metal stick
  g.roundRect(-4.5, 10, 9, 60, 4, { fill: '#D9A441', stroke: theme.ink, strokeWidth: 3.5 });
  // Board (kept compact so wide mascots stay safely inside the 400x400 frame)
  g.roundRect(-54, -36, 108, 52, 11, { fill: theme.signBg, stroke: theme.signBorder, strokeWidth: 4.4 });
  const len = text.length;
  const fontSize = len <= 4 ? 24 : len <= 7 ? 19 : len <= 10 ? 15 : 13;
  g.text(text || 'WOW!', 0, -10, {
    fontSize,
    fontWeight: 900,
    fill: theme.signText,
  });
  g.pop();
}

// drawSign's stick runs from 10 to 70 units under its origin: a hand holds it 60 units down
const SIGN_GRIP_Y = 60;

/**
 * The vector mascots' signboard on its own, for a character the library does not draw itself
 * (a fur creature of the app). `(x, y)` is where the hand holds the stick, `unit` the pixels of
 * one mascot unit (a mascot of size S draws its 400 units in S px) and `scale` the board's size
 * against a vector mascot's. A `mirrored` holder faces left: the board leans the other way, and its
 * text stays readable as long as the context itself is not mirrored.
 */
export function drawSignboard(ctx, { x = 0, y = 0, unit = 1, scale = 1, text = '', mirrored = false, themeId = 'kawaii' } = {}) {
  const { theme } = resolvePalette(themeId);
  const g = new CanvasTarget(ctx, { style: 'cartoon', ink: theme.ink });
  const k = unit * scale;
  g.push({ tx: x, ty: y, sx: k, sy: k });
  drawSign(g, 0, -SIGN_GRIP_Y, String(text ?? '').slice(0, 14), theme, mirrored ? 0.06 : -0.06);
  g.pop();
}

function drawLightbulb(g, x, y, time, ink, accent) {
  const pulse = 1 + Math.sin(time * 8) * 0.08;
  g.push({ tx: x, ty: y, sx: pulse, sy: pulse });
  // Rays
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI + (i / 4) * Math.PI;
    g.line(Math.cos(a) * 26, Math.sin(a) * 26 - 6, Math.cos(a) * 38, Math.sin(a) * 38 - 6, {
      stroke: accent,
      strokeWidth: 4.2,
    });
  }
  g.circle(0, -6, 20, { fill: '#FFE066', stroke: ink, strokeWidth: 4 });
  g.ellipse(-6, -13, 6, 4, -0.5, { fill: '#FFFFFF', opacity: 0.85 });
  g.roundRect(-9, 12, 18, 12, 4, { fill: '#94A3B8', stroke: ink, strokeWidth: 3.5 });
  g.path([['M', -6, 2], ['L', -3, -8], ['L', 3, -8], ['L', 6, 2]], { stroke: '#EA580C', strokeWidth: 2.5 });
  g.pop();
}

function drawMagnifier(g, x, y, ink) {
  g.push({ tx: x, ty: y, rot: -0.35 });
  g.roundRect(-5, 16, 10, 34, 5, { fill: '#92400E', stroke: ink, strokeWidth: 3.8 });
  g.circle(0, 0, 22, { fill: '#E0F2FE', stroke: ink, strokeWidth: 4.5 });
  g.circle(0, 0, 15, { fill: '#BAE6FD', opacity: 0.55 });
  g.path([['M', -9, -7], ['Q', -3, -13, 6, -10]], { stroke: '#FFFFFF', strokeWidth: 4 });
  g.pop();
}

function drawPopcorn(g, x, y, time, ink) {
  g.push({ tx: x, ty: y, rot: 0.05 });
  // Puffy kernels on top
  const puffs = [[-14, -14], [-3, -19], [10, -16], [17, -9], [-18, -7], [4, -9]];
  for (const [px, py] of puffs) {
    g.circle(px, py, 9.5, { fill: '#FEF3C7', stroke: ink, strokeWidth: 3 });
  }
  // Striped bucket
  g.path(
    [
      ['M', -24, -8],
      ['L', 24, -8],
      ['L', 18, 34],
      ['L', -18, 34],
      ['Z'],
    ],
    { fill: '#FFFFFF', stroke: ink, strokeWidth: 4 }
  );
  g.path([['M', -14, -6], ['L', -4, -6], ['L', -3, 32], ['L', -11, 32], ['Z']], { fill: '#EF4444' });
  g.path([['M', 4, -6], ['L', 14, -6], ['L', 11, 32], ['L', 3, 32], ['Z']], { fill: '#EF4444' });
  // Floating popped kernel
  const hop = Math.abs(Math.sin(time * 5)) * 12;
  g.circle(6, -34 - hop, 6, { fill: '#FEF3C7', stroke: ink, strokeWidth: 2.5 });
  g.pop();
}

function drawMic(g, x, y, ink, accent) {
  g.push({ tx: x, ty: y, rot: 0.22 });
  g.roundRect(-4.5, 4, 9, 44, 4, { fill: '#334155', stroke: ink, strokeWidth: 3.5 });
  g.roundRect(-14, -22, 28, 32, 14, { fill: '#64748B', stroke: ink, strokeWidth: 4 });
  g.line(-10, -10, 10, -10, { stroke: ink, strokeWidth: 2.5 });
  g.line(-10, -2, 10, -2, { stroke: ink, strokeWidth: 2.5 });
  g.circle(0, -16, 4, { fill: accent });
  g.pop();
}

function drawShield(g, x, y, ink, primary) {
  g.push({ tx: x, ty: y });
  g.path(
    [
      ['M', 0, -34],
      ['L', 30, -22],
      ['Q', 30, 14, 0, 36],
      ['Q', -30, 14, -30, -22],
      ['Z'],
    ],
    { fill: primary, stroke: ink, strokeWidth: 4.2 }
  );
  g.path([['M', -11, 0], ['L', -3, 9], ['L', 13, -10]], { stroke: '#FFFFFF', strokeWidth: 5.5 });
  g.pop();
}

function drawWrench(g, x, y, time, ink) {
  const wiggle = Math.sin(time * 6) * 0.16;
  g.push({ tx: x, ty: y, rot: -0.5 + wiggle });
  g.roundRect(-6, -10, 12, 52, 5, { fill: '#CBD5E1', stroke: ink, strokeWidth: 3.8 });
  g.path(
    [
      ['M', -14, -28],
      ['Q', -20, -10, -6, -6],
      ['L', 6, -6],
      ['Q', 20, -10, 14, -28],
      ['L', 6, -16],
      ['L', -6, -16],
      ['Z'],
    ],
    { fill: '#CBD5E1', stroke: ink, strokeWidth: 3.8 }
  );
  g.pop();
}

function drawHeartProp(g, x, y, time, ink) {
  const pulse = 1 + Math.sin(time * 7) * 0.08;
  g.push({ tx: x, ty: y, sx: pulse, sy: pulse });
  g.path(
    [
      ['M', 0, 22],
      ['C', -36, 0, -30, -30, 0, -10],
      ['C', 30, -30, 36, 0, 0, 22],
      ['Z'],
    ],
    { fill: '#FF4D79', stroke: ink, strokeWidth: 4 }
  );
  g.ellipse(-11, -10, 6, 3.5, -0.5, { fill: '#FFFFFF', opacity: 0.85 });
  g.pop();
}

function drawGlitchFx(g, cx, cy, time, ink) {
  const shift = Math.sin(time * 32) * 8;
  g.roundRect(cx - 88 + shift, cy - 58, 34, 9, 3, { fill: '#00F5D4', opacity: 0.85 });
  g.roundRect(cx + 56 - shift, cy - 18, 42, 10, 3, { fill: '#FF006E', opacity: 0.85 });
  g.roundRect(cx - 76 - shift * 0.6, cy + 32, 26, 8, 3, { fill: '#FEE440', opacity: 0.9 });
  g.text('!', cx + 82, cy - 66, { fontSize: 34, fontWeight: 900, fill: '#FF2E54', stroke: ink, strokeWidth: 6 });
}

function drawMoneyRain(g, cx, cy, time, ink) {
  for (let i = 0; i < 5; i++) {
    const phase = (time * 0.75 + i * 0.21) % 1;
    const bx = cx - 95 + i * 48 + Math.sin(phase * TAU + i) * 10;
    const by = cy - 125 + phase * 185;
    const rot = Math.sin(phase * TAU + i) * 0.45;
    g.push({ tx: bx, ty: by, rot, alpha: 1 - Math.max(0, (phase - 0.75) * 4) });
    g.roundRect(-16, -9, 32, 18, 3, { fill: '#4ADE80', stroke: ink, strokeWidth: 2.8 });
    g.text('$', 0, 1, { fontSize: 13, fontWeight: 900, fill: '#14532D' });
    g.pop();
  }
}

function drawMacProp(g, x, y, time, ink, accent = '#38BDF8') {
  g.push({ tx: x, ty: y });
  // Silver aluminum base + lip notch
  g.roundRect(-42, 12, 84, 11, 5, { fill: '#E2E8F0', stroke: ink, strokeWidth: 3.6 });
  g.roundRect(-14, 12, 28, 4, 2, { fill: '#94A3B8' });
  // Screen lid
  g.roundRect(-36, -34, 72, 46, 7, { fill: '#CBD5E1', stroke: ink, strokeWidth: 3.6 });
  g.roundRect(-31, -29, 62, 36, 4, { fill: '#0F172A' });
  // Live macOS/Rust waveform & syntax lines inside display
  g.roundRect(-25, -22, 26, 4, 2, { fill: accent, opacity: 0.85 });
  g.roundRect(-25, -14, 18, 4, 2, { fill: '#A78BFA', opacity: 0.85 });
  for (let i = 0; i < 4; i++) {
    const h = 4 + Math.abs(Math.sin(time * 9 + i * 1.1)) * 12;
    g.roundRect(8 + i * 5, -6 - h, 3.5, h, 1.5, { fill: '#34D399' });
  }
  // Tiny luminous emblem center bottom bezel
  g.circle(0, 4, 2.2, { fill: '#F8FAFC', opacity: 0.75 });
  g.pop();
}

function drawPcProp(g, x, y, time, ink) {
  g.push({ tx: x, ty: y });
  // Tower case with animated RGB front strip
  g.roundRect(-44, -26, 26, 52, 5, { fill: '#1E293B', stroke: ink, strokeWidth: 3.6 });
  const rgbPhase = Math.floor(time * 3) % 3;
  const rgbCol = rgbPhase === 0 ? '#38BDF8' : rgbPhase === 1 ? '#A78BFA' : '#F472B6';
  g.roundRect(-39, -20, 4.5, 38, 2, { fill: rgbCol });
  g.circle(-27, -14, 3, { fill: '#4ADE80' });
  // Wide monitor on desk stand
  g.roundRect(1, 14, 14, 12, 3, { fill: '#475569', stroke: ink, strokeWidth: 3 });
  g.roundRect(-8, 22, 32, 6, 3, { fill: '#64748B', stroke: ink, strokeWidth: 3 });
  g.roundRect(-14, -32, 58, 46, 6, { fill: '#334155', stroke: ink, strokeWidth: 3.6 });
  g.roundRect(-10, -28, 50, 38, 3, { fill: '#090D16' });
  g.roundRect(-5, -22, 28, 4, 2, { fill: '#F97316' });
  g.roundRect(-5, -14, 38, 4, 2, { fill: '#38BDF8', opacity: 0.85 });
  g.roundRect(-5, -6, 22, 4, 2, { fill: '#4ADE80', opacity: 0.85 });
  g.pop();
}

function drawDogProp(g, x, y, time, ink) {
  const wag = Math.sin(time * 13) * 0.35;
  const blink = (time % 3.2) < 0.14 ? 0.2 : 1;
  g.push({ tx: x, ty: y });
  // Wagging tail
  g.push({ tx: -20, ty: 10, rot: -0.5 + wag });
  g.roundRect(-14, -4, 18, 8, 4, { fill: '#D97706', stroke: ink, strokeWidth: 3.4 });
  g.pop();
  // Chibi body + cream belly
  g.ellipse(0, 12, 22, 16, 0, { fill: '#F59E0B', stroke: ink, strokeWidth: 3.8 });
  g.ellipse(4, 14, 11, 10, 0, { fill: '#FEF3C7' });
  // Paws
  g.roundRect(-14, 20, 10, 10, 4, { fill: '#FEF3C7', stroke: ink, strokeWidth: 3.2 });
  g.roundRect(6, 20, 10, 10, 4, { fill: '#FEF3C7', stroke: ink, strokeWidth: 3.2 });
  // Head + floppy ears
  g.ellipse(-16, -8, 8, 13, 0.25, { fill: '#B45309', stroke: ink, strokeWidth: 3.4 });
  g.ellipse(20, -8, 8, 13, -0.25, { fill: '#B45309', stroke: ink, strokeWidth: 3.4 });
  g.circle(2, -10, 19, { fill: '#F59E0B', stroke: ink, strokeWidth: 3.8 });
  g.ellipse(4, -3, 12, 9, 0, { fill: '#FEF3C7' });
  // Shiny eyes & cute nose + panting pink tongue
  g.ellipse(-5, -13, 3.2, 3.8 * blink, 0, { fill: ink });
  g.ellipse(11, -13, 3.2, 3.8 * blink, 0, { fill: ink });
  if (blink > 0.5) {
    g.circle(-6, -14.5, 1.1, { fill: '#FFFFFF' });
    g.circle(10, -14.5, 1.1, { fill: '#FFFFFF' });
  }
  g.ellipse(3, -5, 4.5, 3, 0, { fill: ink });
  g.roundRect(1, -1, 5, 6 + Math.sin(time * 9) * 1.2, 2.5, { fill: '#FB7185', stroke: ink, strokeWidth: 2 });
  g.pop();
}

function drawCatProp(g, x, y, time, ink) {
  const sway = Math.sin(time * 4.5) * 6;
  const blink = ((time + 0.9) % 3.6) < 0.14 ? 0.2 : 1;
  g.push({ tx: x, ty: y });
  // Swaying curved tail
  g.path(
    [
      ['M', -18, 16],
      ['Q', -36, 4 + sway * 0.4, -28 + sway, -12],
    ],
    { stroke: ink, strokeWidth: 11 }
  );
  g.path(
    [
      ['M', -18, 16],
      ['Q', -36, 4 + sway * 0.4, -28 + sway, -12],
    ],
    { stroke: '#FB923C', strokeWidth: 5 }
  );
  // Chibi seated cat body
  g.ellipse(0, 12, 18, 16, 0, { fill: '#FB923C', stroke: ink, strokeWidth: 3.8 });
  g.ellipse(2, 14, 9, 10, 0, { fill: '#FFEDD5' });
  // Pointy ears
  g.path([['M', -15, -16], ['L', -18, -33], ['L', -4, -24], ['Z']], { fill: '#FB923C', stroke: ink, strokeWidth: 3.4 });
  g.path([['M', 15, -16], ['L', 18, -33], ['L', 4, -24], ['Z']], { fill: '#FB923C', stroke: ink, strokeWidth: 3.4 });
  g.circle(0, -10, 18, { fill: '#FB923C', stroke: ink, strokeWidth: 3.8 });
  // Eyes, whiskers, cute pink nose
  g.ellipse(-6, -12, 3, 3.6 * blink, 0, { fill: ink });
  g.ellipse(6, -12, 3, 3.6 * blink, 0, { fill: ink });
  g.circle(0, -6, 2.4, { fill: '#FB7185' });
  g.line(-22, -7, -11, -6, { stroke: ink, strokeWidth: 2.2 });
  g.line(-22, -2, -11, -3, { stroke: ink, strokeWidth: 2.2 });
  g.line(22, -7, 11, -6, { stroke: ink, strokeWidth: 2.2 });
  g.line(22, -2, 11, -3, { stroke: ink, strokeWidth: 2.2 });
  g.pop();
}

function drawLighterProp(g, x, y, time, ink) {
  const flicker = Math.sin(time * 18) * 3.5;
  const fh = 22 + Math.cos(time * 15) * 4;
  g.push({ tx: x, ty: y });
  // Brushed metal pocket lighter body + open flip cap
  g.roundRect(-14, -4, 28, 36, 5, { fill: '#CBD5E1', stroke: ink, strokeWidth: 3.8 });
  g.roundRect(-10, 4, 20, 18, 3, { fill: '#94A3B8', opacity: 0.45 });
  g.push({ tx: -12, ty: -4, rot: -1.15 });
  g.roundRect(-2, -14, 24, 12, 3, { fill: '#E2E8F0', stroke: ink, strokeWidth: 3.4 });
  g.pop();
  // Spark wheel
  g.circle(5, -7, 5, { fill: '#475569', stroke: ink, strokeWidth: 2.8 });
  // Dancing flame
  g.path(
    [
      ['M', -7, -8],
      ['Q', -9 + flicker * 0.5, -10 - fh * 0.65, flicker, -10 - fh],
      ['Q', 9 + flicker * 0.5, -10 - fh * 0.55, 7, -8],
      ['Z'],
    ],
    { fill: '#F97316', stroke: ink, strokeWidth: 2.8 }
  );
  g.ellipse(flicker * 0.4, -15, 3.8, 6.5, 0, { fill: '#FDE047' });
  g.pop();
}

function drawPillboxProp(g, x, y, time, ink) {
  const hop = Math.abs(Math.sin(time * 3.5)) * 2.5;
  g.push({ tx: x, ty: y });
  // Pharmacy carton box
  g.roundRect(-30, -18, 50, 38, 6, { fill: '#FFFFFF', stroke: ink, strokeWidth: 3.8 });
  g.roundRect(-30, -18, 50, 12, 5, { fill: '#3B82F6', stroke: ink, strokeWidth: 3.4 });
  // Bold red pharmacy cross
  g.roundRect(-10, -1, 14, 5, 1.5, { fill: '#EF4444' });
  g.roundRect(-5.5, -5.5, 5, 14, 1.5, { fill: '#EF4444' });
  // Two half-red/white survival capsules beside box
  g.push({ tx: 22, ty: 12 - hop, rot: 0.38 });
  g.roundRect(-10, -5, 10, 10, 4, { fill: '#EF4444', stroke: ink, strokeWidth: 2.8 });
  g.roundRect(0, -5, 10, 10, 4, { fill: '#FFFFFF', stroke: ink, strokeWidth: 2.8 });
  g.pop();
  g.push({ tx: -22, ty: 19, rot: -0.25 });
  g.roundRect(-9, -4.5, 9, 9, 4, { fill: '#38BDF8', stroke: ink, strokeWidth: 2.6 });
  g.roundRect(0, -4.5, 9, 9, 4, { fill: '#FFFFFF', stroke: ink, strokeWidth: 2.6 });
  g.pop();
  g.pop();
}

function drawHeadphonesProp(g, x, y, time, ink, primary = '#8B5CF6', span = 28) {
  const pulse = 1 + Math.sin(time * 8) * 0.04;
  g.push({ tx: x, ty: y, sx: pulse, sy: pulse });
  // Padded headband arc
  g.path(
    [
      ['M', -span, 6],
      ['Q', 0, -span * 1.15, span, 6],
    ],
    { stroke: ink, strokeWidth: 12 }
  );
  g.path(
    [
      ['M', -span, 6],
      ['Q', 0, -span * 1.15, span, 6],
    ],
    { stroke: '#334155', strokeWidth: 6.5 }
  );
  // Left & Right earcups
  g.roundRect(-span - 9, -6, 15, 26, 7, { fill: primary, stroke: ink, strokeWidth: 3.6 });
  g.roundRect(span - 6, -6, 15, 26, 7, { fill: primary, stroke: ink, strokeWidth: 3.6 });
  g.roundRect(-span - 2, -3, 7, 20, 3, { fill: '#0F172A' });
  g.roundRect(span - 5, -3, 7, 20, 3, { fill: '#0F172A' });
  g.pop();
}

function drawPodcastMicProp(g, x, y, time, ink, accent = '#EF4444') {
  const ledPulse = 0.55 + 0.45 * Math.sin(time * 6);
  g.push({ tx: x, ty: y });
  // Weighted desk base + boom stand
  g.ellipse(0, 32, 22, 6, 0, { fill: '#334155', stroke: ink, strokeWidth: 3.4 });
  g.roundRect(-3, 2, 6, 30, 3, { fill: '#475569', stroke: ink, strokeWidth: 3.2 });
  // Shock mount + condenser mic body
  g.ellipse(0, -10, 17, 13, 0, { stroke: ink, strokeWidth: 3.5 });
  g.roundRect(-10, -32, 20, 34, 10, { fill: '#1E293B', stroke: ink, strokeWidth: 3.8 });
  g.roundRect(-10, -32, 20, 18, 9, { fill: '#94A3B8', stroke: ink, strokeWidth: 3.4 });
  g.line(-7, -23, 7, -23, { stroke: ink, strokeWidth: 2 });
  g.line(-7, -18, 7, -18, { stroke: ink, strokeWidth: 2 });
  // Circular pop filter + ON AIR red LED
  g.circle(-18, -14, 11, { fill: '#0F172A', stroke: ink, strokeWidth: 3, opacity: 0.85 });
  g.circle(0, -4, 3.2, { fill: accent, opacity: ledPulse });
  g.pop();
}

/**
 * Draws arms and the active prop/gag around the mascot body.
 */
export function drawArmsAndProp(g, anchor, pose, themeData) {
  const { leftShoulder, rightShoulder, headTop, faceX, faceY, groundY, handColor, strokeW = 4.2 } = anchor;
  const { expression, prop, time, signText } = pose;
  const { theme, colors } = themeData;
  const ink = theme.ink;
  const accent = colors.accent ?? '#FFD166';
  const wave = Math.sin(time * 5);

  // Left arm default posture based on expression
  let lhx = leftShoulder.x - 24;
  let lhy = leftShoulder.y + 22;
  let rhx = rightShoulder.x + 24;
  let rhy = rightShoulder.y + 22;

  if (expression === 'excited' || expression === 'proud') {
    lhx = leftShoulder.x - 26;
    lhy = leftShoulder.y - 34 + wave * 6;
    rhx = rightShoulder.x + 26;
    rhy = rightShoulder.y - 34 - wave * 6;
  } else if (expression === 'shocked' || expression === 'panicked') {
    const jitter = expression === 'panicked' ? Math.sin(time * 36) * 7 : 0;
    lhx = leftShoulder.x - 10;
    lhy = leftShoulder.y - 24 + jitter;
    rhx = rightShoulder.x + 10;
    rhy = rightShoulder.y - 24 - jitter;
  } else if (expression === 'facepalm') {
    rhx = faceX + 18;
    rhy = faceY - 14;
  } else if (expression === 'angry') {
    lhx = leftShoulder.x - 16;
    lhy = leftShoulder.y + 4;
    rhx = rightShoulder.x + 16;
    rhy = rightShoulder.y + 4;
  }

  // Override right/left arm positions when holding props
  if (prop === 'point') {
    rhx = rightShoulder.x + 56;
    rhy = rightShoulder.y - 12 + Math.sin(time * 6) * 4;
  } else if (prop === 'sign') {
    rhx = Math.min(314, rightShoulder.x + 36);
    rhy = rightShoulder.y - 12;
  } else if (prop === 'coffee') {
    rhx = rightShoulder.x + 36;
    rhy = rightShoulder.y - 4;
  } else if (prop === 'magnifier') {
    rhx = rightShoulder.x + 42;
    rhy = rightShoulder.y - 18;
  } else if (prop === 'bulb' && expression !== 'facepalm') {
    rhx = rightShoulder.x + 38;
    rhy = rightShoulder.y - 34;
  } else if (prop === 'shield') {
    lhx = leftShoulder.x - 30;
    lhy = leftShoulder.y + 2;
  } else if (prop === 'wrench') {
    rhx = rightShoulder.x + 40;
    rhy = rightShoulder.y - 18;
  } else if (prop === 'mac' || prop === 'pc' || prop === 'lighter' || prop === 'pillbox' || prop === 'podcastMic' || prop === 'heels' || prop === 'sneaker' || prop === 'lockedDoor' || prop === 'humanCursor' || prop === 'easterEgg' || prop === 'secretCode') {
    rhx = rightShoulder.x + 38;
    rhy = rightShoulder.y - 4;
  } else if (prop === 'wand') {
    rhx = rightShoulder.x + 42;
    rhy = rightShoulder.y - 24 + Math.sin(time * 7) * 5;
  } else if (prop === 'popcorn') {
    lhx = leftShoulder.x - 28;
    lhy = leftShoulder.y + 4;
  } else if (prop === 'heart') {
    lhx = leftShoulder.x + 6;
    lhy = leftShoulder.y + 16;
    rhx = rightShoulder.x - 6;
    rhy = rightShoulder.y + 16;
  }

  // Draw left & right arms
  drawArm(g, leftShoulder.x, leftShoulder.y, lhx, lhy, handColor, ink, strokeW);
  drawArm(g, rightShoulder.x, rightShoulder.y, rhx, rhy, handColor, ink, strokeW);

  drawHeldPropVisual(g, pose, themeData, anchor, lhx, lhy, rhx, rhy);
}

/**
 * Shared prop attachment renderer used by both kawaii mascots (`drawArmsAndProp`) and articulated human rigs (`humanEngine`).
 */
export function drawHeldPropVisual(g, pose, themeData, anchor, lhx, lhy, rhx, rhy) {
  const { prop, expression, time, signText } = pose;
  const { theme, colors } = themeData;
  const ink = theme.ink;
  const accent = colors.accent ?? '#FFD166';
  const { faceX, faceY, headTop, groundY, handColor, strokeW } = anchor;

  // Draw pointing finger extension
  if (prop === 'point') {
    g.roundRect(rhx + 2, rhy - 6, 26, 12, 6, { fill: handColor, stroke: ink, strokeWidth: strokeW });
    // Little pointer indicator arrow/spark
    const pulse = Math.sin(time * 8) * 5;
    g.path(
      [
        ['M', rhx + 42 + pulse, rhy],
        ['L', rhx + 30 + pulse, rhy - 9],
        ['L', rhx + 30 + pulse, rhy + 9],
        ['Z'],
      ],
      { fill: accent, stroke: ink, strokeWidth: 3 }
    );
  } else if (prop === 'sign') {
    drawSign(g, rhx + 12, rhy - 58, signText, theme, 0.04);
  } else if (prop === 'bulb') {
    const overhead = expression === 'eureka' && pose.mascot !== 'mnemo';
    const bx = overhead ? headTop.x : rhx + 18;
    const by = overhead ? headTop.y - 36 : rhy - 34;
    drawLightbulb(g, bx, by, time, ink, accent);
  } else if (prop === 'magnifier') {
    drawMagnifier(g, rhx + 20, rhy - 22, ink);
  } else if (prop === 'coffee') {
    drawCoffeeCup(g, rhx + 18, rhy - 4, time, ink);
  } else if (prop === 'laptopFire') {
    drawLaptopFire(g, faceX + 92, groundY - 14, time, ink);
  } else if (prop === 'popcorn') {
    drawPopcorn(g, lhx - 18, lhy - 8, time, ink);
  } else if (prop === 'glitch') {
    drawGlitchFx(g, faceX, faceY, time, ink);
  } else if (prop === 'moneyRain') {
    drawMoneyRain(g, faceX, faceY, time, ink);
  } else if (prop === 'mic') {
    drawMic(g, rhx + 16, rhy - 12, ink, accent);
  } else if (prop === 'heart') {
    drawHeartProp(g, (lhx + rhx) / 2, lhy - 6, time, ink);
  } else if (prop === 'shield') {
    drawShield(g, lhx - 18, lhy - 2, ink, colors.secondary ?? colors.primary);
  } else if (prop === 'wrench') {
    drawWrench(g, rhx + 16, rhy - 18, time, ink);
  } else if (prop === 'mac') {
    drawMacProp(g, rhx + 28, groundY - 12, time, ink, accent);
  } else if (prop === 'pc') {
    drawPcProp(g, rhx + 32, groundY - 14, time, ink);
  } else if (prop === 'dog') {
    drawDogProp(g, faceX - 88, groundY - 14, time, ink);
  } else if (prop === 'cat') {
    drawCatProp(g, faceX + 88, groundY - 14, time, ink);
  } else if (prop === 'lighter') {
    drawLighterProp(g, rhx + 14, rhy - 12, time, ink);
  } else if (prop === 'pillbox') {
    drawPillboxProp(g, rhx + 18, rhy - 6, time, ink);
  } else if (prop === 'headphones') {
    drawHeadphonesProp(g, headTop.x, headTop.y + 18, time, ink, colors.primary ?? '#8B5CF6', 44);
  } else if (prop === 'podcastMic') {
    drawPodcastMicProp(g, rhx + 22, groundY - 20, time, ink);
  } else if (prop === 'wand') {
    drawWandProp(g, rhx + 20, rhy - 12, time, ink);
  } else if (prop === 'heels') {
    drawHeelsProp(g, rhx + 20, rhy - 6, time, ink);
  } else if (prop === 'sneaker') {
    drawSneakerProp(g, rhx + 20, rhy - 4, time, ink);
  } else if (prop === 'lockedDoor') {
    drawLockedDoorProp(g, rhx + 24, groundY - 26, time, ink);
  } else if (prop === 'humanCursor') {
    drawHumanCursorProp(g, rhx + 22, rhy - 10, time, ink);
  } else if (prop === 'easterEgg') {
    drawEasterEggProp(g, rhx + 18, rhy - 8, time, ink);
  } else if (prop === 'secretCode') {
    drawSecretCodeProp(g, rhx + 22, rhy - 8, time, ink);
  } else if (prop === 'thoughtCloud') {
    drawThoughtCloudProp(g, headTop.x + 56, headTop.y - 10, time, ink);
  } else if (prop === 'aiTakeover') {
    drawAiTakeoverProp(g, rhx + 24, rhy - 18, time, ink);
  } else if (prop === 'matrixBug') {
    drawMatrixBugProp(g, rhx + 26, rhy - 12, time, ink);
  } else if (prop === 'phoneChat') {
    drawPhoneChatProp(g, rhx + 16, rhy - 12, time, ink);
  }
}

function drawAppleWormProp(g, x, y, time, ink) {
  g.push({ tx: x, ty: y });
  g.path([['M', 0, -26], ['Q', 4, -40, 10, -44]], { stroke: '#78350F', strokeWidth: 5.5 });
  g.ellipse(15, -35, 13, 6.5, -0.45, { fill: '#22C55E', stroke: ink, strokeWidth: 3 });

  g.path(
    [
      ['M', 0, -27],
      ['C', 22, -33, 38, -14, 33, 12],
      ['C', 29, 32, 11, 37, 0, 31],
      ['C', -11, 37, -29, 32, -33, 12],
      ['C', -38, -14, -22, -33, 0, -27],
      ['Z'],
    ],
    { fill: '#EF4444', stroke: ink, strokeWidth: 3.8 }
  );
  g.ellipse(-15, -10, 6.5, 12, -0.32, { fill: '#FCA5A5', opacity: 0.72 });

  const holeX = 16;
  const holeY = 1;
  g.ellipse(holeX, holeY, 10.5, 11, 0, { fill: '#450A0A', stroke: ink, strokeWidth: 2.8 });

  // Cute green worm pops cleanly out of the apple hole right as Apple is mentioned
  const emergeU = clamp((time - 0.22) / 0.42, 0, 1);
  if (emergeU > 0.02) {
    const popOut = Math.max(0.01, easeOutBack(emergeU, 1.55));
    const swayX = Math.sin(time * 7.5) * 4.5 * emergeU;
    const swayY = Math.cos(time * 6) * 2.5 * emergeU;
    const blink = (time % 2.9) < 0.14 ? 0.2 : 1;

    g.push({ tx: holeX + 12 * popOut + swayX, ty: holeY - 6 * popOut + swayY, rot: Math.sin(time * 6) * 0.14 });
    g.circle(-11 * popOut, 4, 7.5, { fill: '#65A30D', stroke: ink, strokeWidth: 2.8 });
    g.circle(-5 * popOut, 1, 8.2, { fill: '#84CC16', stroke: ink, strokeWidth: 3 });
    g.circle(4, -3, 10.5, { fill: '#A3E635', stroke: ink, strokeWidth: 3.2 });
    g.line(2, -13, 0, -20, { stroke: '#65A30D', strokeWidth: 2.8 });
    g.line(7, -12, 11, -18, { stroke: '#65A30D', strokeWidth: 2.8 });
    g.ellipse(1.5, -5, 2.5, 3 * blink, 0, { fill: ink });
    g.ellipse(8.2, -5, 2.5, 3 * blink, 0, { fill: ink });
    if (blink > 0.5) {
      g.circle(1, -6.2, 0.9, { fill: '#FFFFFF' });
      g.circle(7.8, -6.2, 0.9, { fill: '#FFFFFF' });
    }
    g.path([['M', 2, 1], ['Q', 5.5, 4.5, 9.5, 1]], { stroke: ink, strokeWidth: 2.4 });
    g.pop();
  }
  g.pop();
}

function drawSpeedBoostProp(g, x, y, time, ink) {
  const rushU = clamp((time - 0.18) / 1.05, 0, 1);
  const eased = rushU < 1 ? easeOutBack(rushU, 1.3) : 1;
  const isFast = rushU > 0.55;
  const dialRot = -1.9 + eased * 3.8;
  g.push({ tx: x, ty: y });
  g.roundRect(-48, -32, 96, 64, 14, { fill: '#1E293B', stroke: ink, strokeWidth: 3.8 });
  g.path([['M', -34, 8], ['Q', -28, -12, -12, -22]], { stroke: '#EF4444', strokeWidth: 7 });
  g.path([['M', -10, -23], ['Q', 2, -28, 14, -22]], { stroke: '#F97316', strokeWidth: 7 });
  g.path([['M', 16, -21], ['Q', 28, -11, 34, 8]], { stroke: '#22C55E', strokeWidth: 7 });
  g.push({ tx: 0, ty: 8, rot: dialRot });
  g.path([['M', -3.5, 2], ['L', 0, -27], ['L', 3.5, 2], ['Z']], { fill: '#F8FAFC', stroke: ink, strokeWidth: 2 });
  g.pop();
  g.circle(0, 8, 7, { fill: isFast ? '#22C55E' : '#F97316', stroke: ink, strokeWidth: 2.5 });
  const label = isFast ? 'TURBO!' : 'LENT...';
  g.roundRect(-34, 15, 68, 16, 6, { fill: isFast ? '#16A34A' : '#991B1B', stroke: ink, strokeWidth: 2.4 });
  g.text(label, 0, 23, { fontSize: 10, fontWeight: 900, fill: '#FFFFFF' });
  g.pop();
}

function drawGpuMeltdownProp(g, x, y, time, ink) {
  const shakeX = Math.sin(time * 38) * 2.5;
  const spin = time * 14;
  g.push({ tx: x + shakeX, ty: y });
  g.roundRect(-48, -24, 96, 48, 8, { fill: '#1E293B', stroke: ink, strokeWidth: 3.8 });
  g.roundRect(-48, -24, 96, 9, 4, { fill: '#EF4444' });
  for (const fx of [-22, 22]) {
    g.circle(fx, 4, 16, { fill: '#0F172A', stroke: '#475569', strokeWidth: 2.5 });
    for (let b = 0; b < 3; b++) {
      const a = spin + (b * TAU) / 3;
      g.line(fx, 4, fx + Math.cos(a) * 13, 4 + Math.sin(a) * 13, { stroke: '#F97316', strokeWidth: 3.5 });
    }
    g.circle(fx, 4, 4, { fill: '#FDE047' });
  }
  g.roundRect(-24, -38, 48, 16, 5, { fill: '#DC2626', stroke: ink, strokeWidth: 2.6 });
  g.text('VRAM MAX', 0, -30, { fontSize: 9.5, fontWeight: 900, fill: '#FFFFFF' });
  g.pop();
}

function drawSoundBloomProp(g, x, y, time, ink) {
  const beat = 1 + Math.sin(time * 9) * 0.06;
  g.push({ tx: x, ty: y, sx: beat, sy: beat });
  for (let i = 0; i < 3; i++) {
    const ph = (time * 1.6 + i * 0.33) % 1;
    const alpha = (1 - ph) * 0.85;
    g.circle(0, 0, 22 + ph * 28, { fill: 'none', stroke: i % 2 === 0 ? '#34D399' : '#38BDF8', strokeWidth: 3.5, opacity: alpha });
  }
  g.roundRect(-34, -24, 68, 48, 12, { fill: '#0F172A', stroke: ink, strokeWidth: 3.6 });
  for (let i = 0; i < 5; i++) {
    const h = 8 + Math.abs(Math.sin(time * 12 + i * 0.9)) * 24;
    g.roundRect(-22 + i * 10, 12 - h, 6, h, 3, { fill: i % 2 === 0 ? '#34D399' : '#38BDF8' });
  }
  g.pop();
}

/**
 * Where a stage object stands at its `localT`: centre in px, entrance motion, mirror, and
 * `unit`, the px of one unit of the object's own drawing space (an object is about 80 units wide).
 * An app that draws an object itself (a sprite sheet) uses it to stand exactly where a drawn
 * object would, so the stage's selection overlay stays on it.
 */
export function stagePropPose(stageClip, width = 680, height = 680) {
  const localT = clamp(Number(stageClip.localT) || 0, 0, Math.max(0.1, Number(stageClip.duration) || 4));
  const prog = stageClip.duration > 0 ? clamp(localT / stageClip.duration, 0, 1) : 0;
  const ent = computeEntrance(stageClip.entrance ?? 'pop', localT, 0.36);
  const startX = Number(stageClip.x) || 0;
  const startY = Number(stageClip.y) || 0;
  const endX = stageClip.toX !== undefined ? Number(stageClip.toX) : startX;
  const endY = stageClip.toY !== undefined ? Number(stageClip.toY) : startY;
  const curX = startX + (endX - startX) * prog;
  const curY = startY + (endY - startY) * prog;
  const moving = Math.abs(endX - startX) > 0.04 || Math.abs(endY - startY) > 0.04;
  const walkBounce = moving ? -Math.abs(Math.sin(localT * 12)) * 8 : 0;
  const unit = Math.min(width, height) * 0.0022 * (Number(stageClip.scale) || 1);
  return {
    localT,
    cx: width * 0.5 + curX * width + ent.dx * 0.65,
    cy: height * 0.56 + curY * height + walkBounce + ent.dy * 0.65,
    unit,
    flip: moving && Math.abs(endX - startX) > 0.04 ? endX < startX : Boolean(stageClip.flipX),
    rot: ent.rot,
    sx: ent.sx,
    sy: ent.sy,
    alpha: ent.alpha,
  };
}

/**
 * Draws an independent timed stage accessory (`O1 · Objets`) anywhere on the canvas.
 */
export function drawStageProp(ctx, stageClip, width = 680, height = 680) {
  if (!stageClip || !stageClip.prop) return;
  const g = new CanvasTarget(ctx, { style: 'cartoon', ink: '#221833' });
  const pose = stagePropPose(stageClip, width, height);
  const localT = pose.localT;
  g.push({
    tx: pose.cx,
    ty: pose.cy,
    rot: pose.rot,
    sx: (pose.flip ? -1 : 1) * pose.unit * pose.sx,
    sy: pose.unit * pose.sy,
    alpha: pose.alpha,
  });
  if (stageClip.shadow !== false) {
    g.ellipse(0, 34, 34, 8, 0, { fill: 'rgba(8, 6, 18, 0.28)' });
  }
  const ink = '#221833';
  const id = stageClip.prop;
  if (id === 'appleWorm') drawAppleWormProp(g, 0, 0, localT, ink);
  else if (id === 'speedBoost') drawSpeedBoostProp(g, 0, 0, localT, ink);
  else if (id === 'gpuMeltdown') drawGpuMeltdownProp(g, 0, 0, localT, ink);
  else if (id === 'soundBloom') drawSoundBloomProp(g, 0, 0, localT, ink);
  else if (id === 'mac') drawMacProp(g, 0, 0, localT, ink, '#38BDF8');
  else if (id === 'pc') drawPcProp(g, 0, 0, localT, ink);
  else if (id === 'dog') drawDogProp(g, 0, 0, localT, ink);
  else if (id === 'cat') drawCatProp(g, 0, 0, localT, ink);
  else if (id === 'coffee') drawCoffeeCup(g, 0, 0, localT, ink);
  else if (id === 'lighter') drawLighterProp(g, 0, 0, localT, ink);
  else if (id === 'pillbox') drawPillboxProp(g, 0, 0, localT, ink);
  else if (id === 'headphones') drawHeadphonesProp(g, 0, 2, localT, ink, '#8B5CF6', 28);
  else if (id === 'podcastMic') drawPodcastMicProp(g, 0, 0, localT, ink);
  else if (id === 'laptopFire') drawLaptopFire(g, 0, 0, localT, ink);
  else if (id === 'popcorn') drawPopcorn(g, 0, 0, localT, ink);
  else if (id === 'bulb') drawLightbulb(g, 0, 0, localT, ink, '#FFD166');
  else if (id === 'shield') drawShield(g, 0, 0, ink, '#8B5CF6');
  else if (id === 'wrench') drawWrench(g, 0, 0, localT, ink);
  else if (id === 'heart') drawHeartProp(g, 0, 0, localT, ink);
  else if (id === 'magnifier') drawMagnifier(g, 0, 0, ink);
  else if (id === 'wand') drawWandProp(g, 0, 0, localT, ink);
  else if (id === 'heels') drawHeelsProp(g, 0, 0, localT, ink);
  else if (id === 'sneaker') drawSneakerProp(g, 0, 0, localT, ink);
  else if (id === 'lockedDoor') drawLockedDoorProp(g, 0, 0, localT, ink);
  else if (id === 'humanCursor') drawHumanCursorProp(g, 0, 0, localT, ink, stageClip.word);
  else if (id === 'easterEgg') drawEasterEggProp(g, 0, 0, localT, ink);
  else if (id === 'secretCode') drawSecretCodeProp(g, 0, 0, localT, ink);
  else if (id === 'thoughtCloud') drawThoughtCloudProp(g, 0, 0, localT, ink);
  else if (id === 'aiTakeover') drawAiTakeoverProp(g, 0, 0, localT, ink);
  else if (id === 'matrixBug') drawMatrixBugProp(g, 0, 0, localT, ink);
  else if (id === 'phoneChat') drawPhoneChatProp(g, 0, 0, localT, ink);
  g.pop();
}

function drawWandProp(g, x, y, time, ink) {
  const pulse = 1 + Math.sin(time * 8) * 0.1;
  g.push({ tx: x, ty: y, rot: -0.25 });
  // Wooden wand stick with silver tip collar
  g.roundRect(-5, -14, 10, 48, 5, { fill: '#8B5CF6', stroke: ink, strokeWidth: 3.4 });
  g.roundRect(-6, -14, 12, 10, 4, { fill: '#F8FAFC', stroke: ink, strokeWidth: 3 });
  // Glowing star tip
  const cmds = [];
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const r = (i % 2 === 0 ? 18 : 8) * pulse;
    cmds.push([i === 0 ? 'M' : 'L', Math.cos(a) * r, -24 + Math.sin(a) * r]);
  }
  cmds.push(['Z']);
  g.path(cmds, { fill: '#FFD166', stroke: ink, strokeWidth: 3.4 });
  // Floating sparkles around wand tip
  for (let i = 0; i < 3; i++) {
    const a = time * 4 + i * 2.1;
    const sx = Math.cos(a) * 26;
    const sy = -26 + Math.sin(a) * 16;
    g.circle(sx, sy, 3.2, { fill: i === 1 ? '#F472B6' : '#38BDF8', stroke: ink, strokeWidth: 1.5 });
  }
  g.pop();
}

function drawHeelsProp(g, x, y, time, ink) {
  const sparkle = 0.7 + Math.sin(time * 7) * 0.3;
  g.push({ tx: x, ty: y, rot: -0.06 });
  // High stiletto heel post + glittery fairytale pump silhouette
  g.path(
    [
      ['M', -32, -16],
      ['Q', -24, 12, -18, 22],
      ['L', -24, 22],
      ['L', -26, -6],
      ['Z'],
    ],
    { fill: '#FFD166', stroke: ink, strokeWidth: 3 }
  );
  g.path(
    [
      ['M', -34, -18],
      ['Q', -12, -8, 10, 4],
      ['Q', 28, 2, 34, 16],
      ['Q', 32, 26, 4, 26],
      ['Q', -12, 22, -20, -2],
      ['Q', -28, -6, -34, -18],
      ['Z'],
    ],
    { fill: '#EC4899', stroke: ink, strokeWidth: 3.8 }
  );
  // Diamond buckle on toe + sparkle gleam
  g.roundRect(14, 4, 10, 8, 3, { fill: '#FFE066', stroke: ink, strokeWidth: 2.2 });
  g.circle(24, -6, 4 * sparkle, { fill: '#FFFFFF', opacity: sparkle });
  g.circle(-4, -16, 3.5 * sparkle, { fill: '#FFE066', opacity: sparkle });
  g.pop();
}

function drawSneakerProp(g, x, y, time, ink) {
  const bounce = Math.sin(time * 6) * 2;
  g.push({ tx: x, ty: y + bounce, rot: -0.05 });
  // Chunky white foam sole
  g.roundRect(-36, 12, 72, 14, 7, { fill: '#FFFFFF', stroke: ink, strokeWidth: 3.8 });
  g.line(-24, 19, 26, 19, { stroke: '#38BDF8', strokeWidth: 3 });
  // Sporty sneaker upper
  g.path(
    [
      ['M', -32, 12],
      ['L', -30, -18],
      ['Q', -18, -22, -6, -12],
      ['L', 20, -2],
      ['Q', 38, 2, 34, 12],
      ['Z'],
    ],
    { fill: '#38BDF8', stroke: ink, strokeWidth: 3.8 }
  );
  // Coral racing stripe + yellow zigzag laces
  g.path([['M', -24, 6], ['Q', -2, -2, 14, 8]], { stroke: '#FF6B6B', strokeWidth: 5 });
  g.line(-4, -8, 4, -4, { stroke: '#FFE066', strokeWidth: 3.2 });
  g.line(2, -4, 10, 0, { stroke: '#FFE066', strokeWidth: 3.2 });
  g.pop();
}

function drawLockedDoorProp(g, x, y, time, ink) {
  const rattle = Math.sin(time * 16) * 0.03;
  g.push({ tx: x, ty: y, rot: rattle });
  // Heavy wooden/glass shop door frame
  g.roundRect(-32, -40, 64, 82, 7, { fill: '#78350F', stroke: ink, strokeWidth: 4 });
  g.roundRect(-24, -32, 48, 36, 5, { fill: '#BAE6FD', stroke: ink, strokeWidth: 3 });
  // Diagonal glass shine
  g.line(-16, -24, -4, -10, { stroke: '#FFFFFF', strokeWidth: 3.5, opacity: 0.7 });
  // Red CLOSED sign hanging on door
  g.roundRect(-20, -22, 40, 16, 4, { fill: '#EF4444', stroke: ink, strokeWidth: 2.6 });
  g.text('FERME', 0, -14, { fontSize: 10, fontWeight: 900, fill: '#FFFFFF' });
  // Heavy brass padlock on handle
  g.roundRect(-11, 14, 22, 18, 5, { fill: '#FBBF24', stroke: ink, strokeWidth: 3.2 });
  g.path(
    [
      ['M', -6, 14],
      ['Q', -6, 2, 0, 2],
      ['Q', 6, 2, 6, 14],
    ],
    { stroke: '#E2E8F0', strokeWidth: 4 }
  );
  g.circle(0, 23, 3, { fill: ink });
  g.pop();
}

/** `word`: the badge over the screen, the montage's own (the default is French). */
function drawHumanCursorProp(g, x, y, time, ink, word) {
  const hoverY = Math.sin(time * 4.5) * 4;
  const cursorX = Math.sin(time * 3.1) * 8;
  g.push({ tx: x, ty: y });

  // Cosmic screen portal frame showing the gigantic Human Puppeteer above
  g.roundRect(-42, -38, 84, 72, 10, { fill: '#1E1B4B', stroke: ink, strokeWidth: 4 });
  g.roundRect(-36, -32, 72, 60, 7, { fill: '#312E81' });

  // Giant human silhouette shoulders & head peering down
  g.path(
    [
      ['M', -28, 28],
      ['Q', -26, 2, 0, 2],
      ['Q', 26, 2, 28, 28],
      ['Z'],
    ],
    { fill: '#0F172A', stroke: ink, strokeWidth: 3 }
  );
  g.circle(0, -10, 17, { fill: '#0F172A', stroke: ink, strokeWidth: 3 });

  // Luminous nerd glasses reflecting neon IDE lines
  g.roundRect(-14, -15, 12, 8, 2, { fill: '#38BDF8', stroke: '#E0F2FE', strokeWidth: 1.8 });
  g.roundRect(2, -15, 12, 8, 2, { fill: '#38BDF8', stroke: '#E0F2FE', strokeWidth: 1.8 });
  g.line(-2, -11, 2, -11, { stroke: '#E0F2FE', strokeWidth: 2 });

  // Huge steaming coffee mug next to the giant
  g.roundRect(-34, 8, 13, 14, 3, { fill: '#F8FAFC', stroke: ink, strokeWidth: 2.2 });
  g.ellipse(-27.5, 9, 4.5, 2, 0, { fill: '#6F4E37' });

  // Giant cursor arrow hovering ominously down over the canvas
  g.push({ tx: 16 + cursorX, ty: 10 + hoverY, rot: -0.25 });
  g.circle(4, 2, 13 + Math.sin(time * 6) * 2, { stroke: '#38BDF8', strokeWidth: 2, opacity: 0.45 });
  g.path(
    [
      ['M', 0, -12],
      ['L', 18, 12],
      ['L', 7, 11],
      ['L', 11, 22],
      ['L', 4, 24],
      ['L', 0, 13],
      ['L', -7, 17],
      ['Z'],
    ],
    { fill: '#FFFFFF', stroke: ink, strokeWidth: 3.4 }
  );
  g.pop();

  const badge = typeof word === 'string' && word.trim() ? word.trim() : HUMAN_CURSOR_WORD;
  // Seven letters fit the screen at 9 px; a longer word shrinks instead of spilling over its frame
  const badgeSize = badge.length > 7 ? Math.max(5, (9 * 7) / badge.length) : 9;
  g.text(badge, -12, -23, { fontSize: badgeSize, fontWeight: 900, fill: '#FDE68A' });
  g.pop();
}

function drawEasterEggProp(g, x, y, time, ink) {
  const wobble = Math.sin(time * 6.5) * 0.08;
  const gleam = 0.65 + Math.sin(time * 9) * 0.35;
  g.push({ tx: x, ty: y, rot: wobble });

  // Golden radiant aura ring
  g.circle(0, 0, 36, { fill: '#FDE047', opacity: 0.22 * gleam });

  // Classic ovoid comic Easter Egg silhouette
  g.path(
    [
      ['M', 0, -34],
      ['C', 22, -34, 28, -4, 26, 14],
      ['C', 24, 32, -24, 32, -26, 14],
      ['C', -28, -4, -22, -34, 0, -34],
      ['Z'],
    ],
    { fill: '#FBBF24', stroke: ink, strokeWidth: 4 }
  );

  // Decorative confetti stripe & pastel zigzags
  g.path(
    [
      ['M', -24, 4],
      ['L', -12, -5],
      ['L', 0, 4],
      ['L', 12, -5],
      ['L', 24, 4],
    ],
    { stroke: '#EC4899', strokeWidth: 4.5 }
  );
  g.circle(-11, -15, 3.8, { fill: '#38BDF8', stroke: ink, strokeWidth: 1.8 });
  g.circle(11, -15, 3.8, { fill: '#34D399', stroke: ink, strokeWidth: 1.8 });
  g.circle(-10, 18, 3.5, { fill: '#A855F7', stroke: ink, strokeWidth: 1.8 });
  g.circle(12, 18, 3.5, { fill: '#F43F5E', stroke: ink, strokeWidth: 1.8 });

  // Secret stamped label + magic crack lines
  g.roundRect(-20, 6, 40, 14, 5, { fill: '#1E1B4B', stroke: ink, strokeWidth: 2.4 });
  g.text('EGG 42', 0, 13, { fontSize: 9, fontWeight: 900, fill: '#FDE047' });
  g.circle(-28, -22, 4 * gleam, { fill: '#FFFFFF' });
  g.circle(28, -12, 3.2 * gleam, { fill: '#FDE047' });
  g.pop();
}

function drawSecretCodeProp(g, x, y, time, ink) {
  const blink = (time * 4) % 2 < 1 ? 1 : 0.35;
  g.push({ tx: x, ty: y, rot: -0.04 });

  // Blinking alert siren perched on top of the code file
  g.roundRect(-8, -42, 16, 10, 4, { fill: '#EF4444', stroke: ink, strokeWidth: 2.8, opacity: blink });
  g.circle(0, -39, 14, { fill: '#EF4444', opacity: 0.25 * blink });

  // Holographic terminal diff card
  g.roundRect(-38, -32, 76, 62, 7, { fill: '#0F172A', stroke: ink, strokeWidth: 3.8 });
  g.roundRect(-32, -26, 64, 50, 4, { fill: '#1E293B' });

  // Playful green/coral commit lines
  g.text('+ CAFE = 999', 0, -14, { fontSize: 9.5, fontWeight: 900, fill: '#4ADE80' });
  g.roundRect(-26, -3, 52, 5, 2, { fill: '#38BDF8', opacity: 0.85 });
  g.roundRect(-26, 6, 40, 5, 2, { fill: '#F472B6', opacity: 0.85 });
  g.text('// CHUT !', 0, 18, { fontSize: 9.5, fontWeight: 900, fill: '#FDE047' });

  // Red stamped SECRET sticker corner
  g.push({ tx: 16, ty: -24, rot: 0.18 });
  g.roundRect(-22, -7, 44, 14, 3, { fill: '#E11D48', stroke: ink, strokeWidth: 2.2 });
  g.text('SECRET', 0, 0, { fontSize: 8.5, fontWeight: 900, fill: '#FFFFFF' });
  g.pop();

  g.pop();
}

function drawThoughtCloudProp(g, x, y, time, ink) {
  const floatY = Math.sin(time * 2.8) * 3.5;
  g.push({ tx: x, ty: y + floatY });

  // Trailing thought droplets toward the human's temple
  g.circle(-32, 26, 4.2, { fill: '#1E293B', stroke: '#94A3B8', strokeWidth: 1.8 });
  g.circle(-24, 16, 6.4, { fill: '#1E293B', stroke: '#94A3B8', strokeWidth: 2 });

  // Moody dark-cinema thought cloud puff
  g.circle(-18, -2, 18, { fill: '#0F172A', stroke: '#64748B', strokeWidth: 2.4 });
  g.circle(4, -10, 22, { fill: '#0F172A', stroke: '#64748B', strokeWidth: 2.4 });
  g.circle(24, -1, 17, { fill: '#0F172A', stroke: '#64748B', strokeWidth: 2.4 });
  g.roundRect(-24, -8, 52, 22, 10, { fill: '#0F172A' });

  // Inner human reflection symbol: "FUTUR ?" / human <-> AI pulse
  const phase = Math.floor(time * 0.8) % 2;
  if (phase === 0) {
    g.text('TRAVAIL ?', 2, -6, { fontSize: 8.5, fontWeight: 800, fill: '#FDE68A' });
    g.text('HUMAIN vs IA', 2, 5, { fontSize: 7.5, fontWeight: 700, fill: '#93C5FD' });
  } else {
    g.text('QUI ACHETE ?', 2, -6, { fontSize: 8.2, fontWeight: 800, fill: '#FCA5A5' });
    g.text('DEMANDE = 0', 2, 5, { fontSize: 7.5, fontWeight: 700, fill: '#38BDF8' });
  }
  // Keep `ink` referenced cleanly for stylistic consistency
  g.circle(26, -16, 2.2, { fill: '#38BDF8', stroke: ink, strokeWidth: 0.6 });
  g.pop();
}

function drawAiTakeoverProp(g, x, y, time, ink) {
  const pulse = 0.78 + Math.sin(time * 4.2) * 0.22;
  g.push({ tx: x, ty: y });

  // Broadcast control HUD panel
  g.roundRect(-44, -28, 88, 56, 10, { fill: '#0B1021', stroke: '#38BDF8', strokeWidth: 2.6 });
  g.roundRect(-38, -22, 76, 44, 7, { fill: '#161E38' });

  // Glowing six-point Nova star emblem
  g.circle(-18, -2, 13 * pulse, { fill: '#38BDF8', opacity: 0.2 });
  drawSixPointStar(g, -18, -2, 14 * pulse, '#67E8F9', 1, ink);

  // Live red ON AIR dot + NOVA CTRL label
  g.circle(2, -10, 3.2, { fill: (time * 3) % 2 < 1.3 ? '#EF4444' : '#7F1D1D' });
  g.text('LIVE IA', 19, -10, { fontSize: 8.2, fontWeight: 900, fill: '#F8FAFC' });
  g.text('NOVA', 14, 3, { fontSize: 9.5, fontWeight: 900, fill: '#67E8F9' });
  g.text('AUX CMD', 14, 14, { fontSize: 7.5, fontWeight: 800, fill: '#C4B5FD' });
  g.pop();
}

function drawMatrixBugProp(g, x, y, time, ink) {
  const jitter = Math.sin(time * 34) > 0.7 ? 2.5 : 0;
  g.push({ tx: x + jitter, ty: y });

  // Dark glass economics paradox display
  g.roundRect(-46, -32, 92, 64, 9, { fill: '#090D16', stroke: '#22C55E', strokeWidth: 2.6 });
  g.roundRect(-40, -26, 80, 52, 6, { fill: '#111827' });

  // Supply curve rocketing up (Creation x1000)
  g.path(
    [
      ['M', -34, 14],
      ['Q', -10, 10, 6, -6],
      ['L', 28, -20],
    ],
    { stroke: '#34D399', strokeWidth: 3.4 }
  );
  // Demand curve crashing flat to zero (Buyers = 0)
  g.path(
    [
      ['M', -34, -8],
      ['L', -12, 14],
      ['L', 32, 14],
    ],
    { stroke: '#F43F5E', strokeWidth: 3.4 }
  );

  // Matrix glitch slice bars
  if (Math.sin(time * 14) > 0.1) {
    g.roundRect(-36, -4, 32, 3, 1, { fill: '#22D3EE', opacity: 0.75 });
    g.roundRect(4, 3, 28, 3, 1, { fill: '#F43F5E', opacity: 0.75 });
  }

  g.roundRect(-36, 17, 72, 13, 4, { fill: '#991B1B', stroke: ink, strokeWidth: 1.6 });
  g.text('BUG MATRIX 0€', 0, 23.5, { fontSize: 8.2, fontWeight: 900, fill: '#FFFFFF' });
  g.pop();
}

function drawPhoneChatProp(g, x, y, time, ink) {
  const glow = 0.7 + Math.sin(time * 4) * 0.3;
  g.push({ tx: x, ty: y, rot: -0.08 });

  // Soft night screen glow halo
  g.circle(0, 0, 32, { fill: '#38BDF8', opacity: 0.16 * glow });

  // Sleek smartphone body
  g.roundRect(-18, -32, 36, 64, 7, { fill: '#0F172A', stroke: ink, strokeWidth: 2.8 });
  g.roundRect(-14, -26, 28, 52, 4, { fill: '#1E293B' });

  // 03:14 AM header
  g.text('03:14', 0, -19, { fontSize: 7.2, fontWeight: 800, fill: '#94A3B8' });

  // Warm endless AI chat bubbles vs empty human inbox
  g.roundRect(-11, -12, 18, 7, 3, { fill: '#38BDF8' });
  g.roundRect(-6, -2, 17, 7, 3, { fill: '#818CF8' });
  g.roundRect(-11, 8, 20, 7, 3, { fill: '#38BDF8' });
  g.text('IA 99+', 0, 20, { fontSize: 6.8, fontWeight: 900, fill: '#67E8F9' });
  g.pop();
}
