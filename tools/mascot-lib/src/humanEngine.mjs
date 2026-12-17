/**
 * Semi-realistic 2D adult human & humanoid AI character rig (`family: 'human'`, default `style: 'cinema'`).
 * Moves away from chibi/sticker mascots toward graphic-novel / adult animated series proportions:
 * - Sculpted cranial & jaw anatomy with dynamic speech jaw drop and 2.5D head-turn parallax
 * - Almond sclera/iris/pupil/eyelid eyes, nose bridge & shadow plane, articulated upper/lower lips
 * - Breathing ribcage, cel-shaded everyday wardrobe (hoodie, knit sweater, tailored AI coat, Oxford shirt)
 * - Two-bone articulated arms (shoulder -> elbow -> wrist -> hand) with conversational speech gestures
 * - Contrapposto standing legs & alternating stride cycle when moving across the stage
 *
 * @module mascot-lib/humanEngine
 */

import { clamp, TAU } from './motion.mjs';
import { drawHeldPropVisual } from './props.mjs';

export const HUMAN_IDS = new Set(['alex', 'maya', 'nova', 'marcus']);

const HUMAN_TRAITS = {
  alex: {
    skin: '#E6B89C',
    skinShadow: '#C48F71',
    skinRim: '#FFE5D0',
    lip: '#B56E65',
    hair: '#2B1E1A',
    hairHi: '#4A352E',
    iris: '#4B6B88',
    brow: '#241815',
    shoe: '#F1F5F9',
    shoeSole: '#475569',
    shoulderHalf: 47,
    hipHalf: 28,
    wardrobe: 'hoodie',
    hairStyle: 'tousled',
    stubble: true,
    glasses: false,
    earbud: false,
    aiAura: false,
  },
  maya: {
    skin: '#C88D67',
    skinShadow: '#A16845',
    skinRim: '#EAC3A4',
    lip: '#A85258',
    hair: '#1B1318',
    hairHi: '#432B35',
    iris: '#5B3A24',
    brow: '#181015',
    shoe: '#FAF5EE',
    shoeSole: '#78716C',
    shoulderHalf: 41,
    hipHalf: 29,
    wardrobe: 'sweater',
    hairStyle: 'bob',
    stubble: false,
    glasses: false,
    earbud: true,
    aiAura: false,
  },
  nova: {
    skin: '#DCE6F7',
    skinShadow: '#A6B7D9',
    skinRim: '#FFFFFF',
    lip: '#7E8CE0',
    hair: '#312E81',
    hairHi: '#A5B4FC',
    iris: '#38BDF8',
    brow: '#3730A3',
    shoe: '#1E1B4B',
    shoeSole: '#38BDF8',
    shoulderHalf: 45,
    hipHalf: 27,
    wardrobe: 'aiCoat',
    hairStyle: 'sculpted',
    stubble: false,
    glasses: false,
    earbud: false,
    aiAura: true,
  },
  marcus: {
    skin: '#8D583B',
    skinShadow: '#663B24',
    skinRim: '#B98263',
    lip: '#6B3D34',
    hair: '#171210',
    hairHi: '#332824',
    iris: '#38251B',
    brow: '#140F0D',
    shoe: '#452719',
    shoeSole: '#1F1612',
    shoulderHalf: 49,
    hipHalf: 29,
    wardrobe: 'oxford',
    hairStyle: 'fade',
    beard: true,
    stubble: false,
    glasses: true,
    earbud: false,
    aiAura: false,
  },
};

function drawFourPointStar(g, cx, cy, r, fill, opacity = 1) {
  g.path(
    [
      ['M', cx, cy - r],
      ['Q', cx + r * 0.18, cy - r * 0.18, cx + r, cy],
      ['Q', cx + r * 0.18, cy + r * 0.18, cx, cy + r],
      ['Q', cx - r * 0.18, cy + r * 0.18, cx - r, cy],
      ['Q', cx - r * 0.18, cy - r * 0.18, cx, cy - r],
      ['Z'],
    ],
    { fill, opacity }
  );
}

/** A six-pointed star with straight spikes, Nova's emblem. */
export function drawSixPointStar(g, cx, cy, r, fill, opacity = 1, stroke = null) {
  const pts = [];
  for (let i = 0; i < 12; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 6;
    const rr = i % 2 === 0 ? r : r * 0.48;
    pts.push([i === 0 ? 'M' : 'L', cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  pts.push(['Z']);
  g.path(pts, stroke ? { fill, opacity, stroke, strokeWidth: 1.2 } : { fill, opacity });
}

/**
 * Solves a simple planar 2-bone elbow position from shoulder `(sx, sy)` to wrist `(wx, wy)`.
 */
function solveElbow(sx, sy, wx, wy, upperLen, lowerLen, bendDir = 1) {
  const dx = wx - sx;
  const dy = wy - sy;
  const dist = Math.max(8, Math.hypot(dx, dy));
  const maxReach = upperLen + lowerLen - 2;
  const clamped = Math.min(dist, maxReach);
  const ux = dx / dist;
  const uy = dy / dist;
  const cosA = clamp(
    (upperLen * upperLen + clamped * clamped - lowerLen * lowerLen) / (2 * upperLen * clamped),
    -0.98,
    0.98
  );
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const px = -uy * bendDir;
  const py = ux * bendDir;
  return {
    ex: sx + (ux * cosA + px * sinA) * upperLen,
    ey: sy + (uy * cosA + py * sinA) * upperLen,
  };
}

function drawArticulatedArm(g, sx, sy, wx, wy, bendDir, cfg) {
  const { sleeveColor, sleeveShadow, skin, skinShadow, ink, cuffColor, rolledSleeve } = cfg;
  const { ex, ey } = solveElbow(sx, sy, wx, wy, 40, 38, bendDir);

  // Upper arm sleeve
  g.line(sx, sy, ex, ey, { stroke: ink, strokeWidth: 18.5 });
  g.line(sx, sy, ex, ey, { stroke: sleeveColor, strokeWidth: 14.5 });
  g.line(sx - bendDir * 2, sy + 2, ex - bendDir * 2, ey + 2, {
    stroke: sleeveShadow,
    strokeWidth: 4.5,
    opacity: 0.45,
  });

  // Forearm (bare skin if rolled shirt sleeve, otherwise full sleeve + cuff)
  if (rolledSleeve) {
    g.line(ex, ey, wx, wy, { stroke: ink, strokeWidth: 15 });
    g.line(ex, ey, wx, wy, { stroke: skin, strokeWidth: 11.2 });
    g.circle(ex, ey, 7.8, { fill: cuffColor, stroke: ink, strokeWidth: 2.2 });
  } else {
    g.line(ex, ey, wx, wy, { stroke: ink, strokeWidth: 16.5 });
    g.line(ex, ey, wx, wy, { stroke: sleeveColor, strokeWidth: 12.6 });
    if (cuffColor) {
      const mx = ex + (wx - ex) * 0.84;
      const my = ey + (wy - ey) * 0.84;
      g.line(mx, my, wx, wy, { stroke: cuffColor, strokeWidth: 12.8 });
    }
  }

  // Sculpted adult hand + thumb silhouette
  const angle = Math.atan2(wy - ey, wx - ex);
  g.push({ tx: wx, ty: wy, rot: angle });
  g.ellipse(4, 0, 8.2, 5.8, 0, { fill: skin, stroke: ink, strokeWidth: 2.2 });
  // Thumb
  g.ellipse(1, -5.2 * bendDir, 4.4, 2.4, -0.35 * bendDir, { fill: skin, stroke: ink, strokeWidth: 1.8 });
  // Subtle knuckle shade
  g.line(4, -2.5, 8.5, -1.8, { stroke: skinShadow, strokeWidth: 1.4, opacity: 0.65 });
  g.pop();
}

function drawLegsAndShoes(g, cx, pose, traits, colors, ink) {
  const hipY = 236;
  const floorY = 331;
  const walking = Math.abs(pose.walkBobY || 0) > 0.25;
  const stride = walking ? Math.sin(pose.time * 9.5) * 14 : 0;
  const liftL = walking ? Math.max(0, -Math.cos(pose.time * 9.5)) * 8 : 0;
  const liftR = walking ? Math.max(0, Math.cos(pose.time * 9.5)) * 8 : 0;

  const pants = colors.secondary;
  const legDefs = [
    { side: -1, hipX: cx - 15, footX: cx - 18 - stride, footY: floorY - liftL, kneeX: cx - 17 - stride * 0.45 },
    { side: 1, hipX: cx + 15, footX: cx + 18 + stride, footY: floorY - liftR, kneeX: cx + 17 + stride * 0.45 },
  ];

  // Pelvis bridge
  g.roundRect(cx - traits.hipHalf, hipY - 10, traits.hipHalf * 2, 24, 9, {
    fill: pants,
    stroke: ink,
    strokeWidth: 2.6,
  });

  for (const leg of legDefs) {
    const kneeY = 282 - (leg.side < 0 ? liftL * 0.5 : liftR * 0.5);
    const ankleY = leg.footY - 9;

    // Thigh -> Knee -> Ankle trouser silhouette
    g.path(
      [
        ['M', leg.hipX - 11, hipY + 4],
        ['L', leg.kneeX - 9.5, kneeY],
        ['L', leg.footX - 7.5, ankleY],
        ['L', leg.footX + 7.5, ankleY],
        ['L', leg.kneeX + 9.5, kneeY],
        ['L', leg.hipX + 11, hipY + 4],
        ['Z'],
      ],
      { fill: pants, stroke: ink, strokeWidth: 2.6 }
    );
    // Inner-leg cel shadow
    g.line(leg.hipX - leg.side * 4, hipY + 10, leg.footX - leg.side * 3, ankleY - 2, {
      stroke: '#090D16',
      strokeWidth: 3.5,
      opacity: 0.24,
    });
    // Subtle knee crease
    g.line(leg.kneeX - 5, kneeY, leg.kneeX + 4, kneeY + 1, {
      stroke: ink,
      strokeWidth: 1.5,
      opacity: 0.35,
    });

    // Everyday sneaker / boot
    const dir = leg.side < 0 ? -1 : 1;
    g.push({ tx: leg.footX, ty: leg.footY });
    g.path(
      [
        ['M', -9, -10],
        ['L', 9, -10],
        ['Q', 12 + (dir > 0 ? 7 : 2), -3, 12 + (dir > 0 ? 8 : 1), 3],
        ['L', -10 - (dir < 0 ? 7 : 1), 3],
        ['Q', -11 - (dir < 0 ? 6 : 1), -4, -9, -10],
        ['Z'],
      ],
      { fill: traits.shoe, stroke: ink, strokeWidth: 2.4 }
    );
    g.roundRect(-10 - (dir < 0 ? 7 : 1), 1, 22 + 8, 4.2, 2, {
      fill: traits.shoeSole,
      stroke: ink,
      strokeWidth: 1.8,
    });
    g.pop();
  }
}

function drawTorsoWardrobe(g, cx, pose, traits, colors, ink) {
  const breath = Math.sin(pose.time * 1.7) * 1.6;
  const topY = 142 - breath * 0.6;
  const botY = 238;
  const shW = traits.shoulderHalf + breath * 0.4;
  const waistW = traits.hipHalf + 3;
  const primary = colors.primary;
  const inner = colors.inner ?? '#F8FAFC';
  const accent = colors.accent ?? '#38BDF8';

  // Main upper-body silhouette (structured shoulders tapering naturally to waist)
  g.path(
    [
      ['M', cx - 16, topY],
      ['Q', cx - shW * 0.72, topY + 2, cx - shW, topY + 16],
      ['L', cx - waistW - 3, botY],
      ['Q', cx, botY + 6, cx + waistW + 3, botY],
      ['L', cx + shW, topY + 16],
      ['Q', cx + shW * 0.72, topY + 2, cx + 16, topY],
      ['Z'],
    ],
    { fill: primary, stroke: ink, strokeWidth: 2.8 }
  );

  // Cinematic cel-shading shadow on right side + subtle left rim highlight
  g.path(
    [
      ['M', cx + 14, topY + 4],
      ['Q', cx + shW * 0.7, topY + 6, cx + shW - 2, topY + 17],
      ['L', cx + waistW + 1, botY - 1],
      ['L', cx + waistW - 13, botY],
      ['Q', cx + 18, (topY + botY) * 0.5, cx + 14, topY + 4],
      ['Z'],
    ],
    { fill: '#080B14', opacity: 0.18 }
  );
  g.line(cx - shW + 3, topY + 18, cx - waistW - 1, botY - 4, {
    stroke: traits.aiAura ? '#67E8F9' : '#FFFFFF',
    strokeWidth: 2.2,
    opacity: traits.aiAura ? 0.55 : 0.24,
  });

  if (traits.wardrobe === 'hoodie') {
    // Inner crew-neck tee V-triangle
    g.path(
      [
        ['M', cx - 14, topY + 1],
        ['Q', cx, topY + 24, cx + 14, topY + 1],
        ['Z'],
      ],
      { fill: inner, stroke: ink, strokeWidth: 2 }
    );
    // Hoodie folded collar flaps
    g.path(
      [
        ['M', cx - 26, topY + 5],
        ['Q', cx - 14, topY + 22, cx, topY + 19],
        ['Q', cx + 14, topY + 22, cx + 26, topY + 5],
      ],
      { stroke: ink, strokeWidth: 2.4, fill: 'none' }
    );
    // Center zip line + hoodie drawstrings + kangaroo pocket seam
    g.line(cx, topY + 19, cx, botY + 2, { stroke: ink, strokeWidth: 2, opacity: 0.65 });
    g.line(cx - 8, topY + 18, cx - 9, topY + 48 + Math.sin(pose.time * 2.6) * 1.5, {
      stroke: inner,
      strokeWidth: 2.4,
    });
    g.line(cx + 8, topY + 18, cx + 9, topY + 45 + Math.cos(pose.time * 2.6) * 1.5, {
      stroke: inner,
      strokeWidth: 2.4,
    });
    g.path(
      [
        ['M', cx - 24, botY - 4],
        ['L', cx - 18, botY - 24],
        ['L', cx + 18, botY - 24],
        ['L', cx + 24, botY - 4],
      ],
      { stroke: ink, strokeWidth: 1.8, opacity: 0.45 }
    );
  } else if (traits.wardrobe === 'sweater') {
    // Cozy ribbed turtleneck collar + vertical knit texture lines
    g.roundRect(cx - 17, topY - 8, 34, 16, 6, {
      fill: primary,
      stroke: ink,
      strokeWidth: 2.5,
    });
    for (const rx of [-18, -6, 6, 18]) {
      g.line(cx + rx, topY + 16, cx + rx * 0.92, botY - 6, {
        stroke: ink,
        strokeWidth: 1.3,
        opacity: 0.18,
      });
    }
    // Hem rib band
    g.line(cx - waistW - 1, botY - 6, cx + waistW + 1, botY - 6, {
      stroke: ink,
      strokeWidth: 1.8,
      opacity: 0.35,
    });
  } else if (traits.wardrobe === 'aiCoat') {
    // High futuristic studio turtleneck + structured dark coat lapels + pulsing six-point Nova star
    g.path(
      [
        ['M', cx - 15, topY - 7],
        ['L', cx + 15, topY - 7],
        ['L', cx + 12, botY + 2],
        ['L', cx - 12, botY + 2],
        ['Z'],
      ],
      { fill: inner, stroke: ink, strokeWidth: 2 }
    );
    // Sharp coat lapels
    g.line(cx - 16, topY + 2, cx - 12, topY + 56, { stroke: accent, strokeWidth: 2, opacity: 0.75 });
    g.line(cx + 16, topY + 2, cx + 12, topY + 56, { stroke: accent, strokeWidth: 2, opacity: 0.75 });
    const pulse = 0.75 + Math.sin(pose.time * 3.6) * 0.25;
    g.circle(cx, topY + 34, 12, { fill: accent, opacity: 0.18 * pulse });
    drawSixPointStar(g, cx, topY + 34, 8.5 * (0.92 + pulse * 0.12), accent, 0.95);
  } else if (traits.wardrobe === 'oxford') {
    // Open button-down collar + shirt placket + buttons + pocket
    g.path(
      [
        ['M', cx - 13, topY],
        ['L', cx, topY + 18],
        ['L', cx + 13, topY],
        ['Z'],
      ],
      { fill: traits.skinShadow, stroke: ink, strokeWidth: 1.8 }
    );
    g.path(
      [
        ['M', cx - 16, topY - 2],
        ['L', cx - 22, topY + 14],
        ['L', cx - 4, topY + 15],
        ['Z'],
      ],
      { fill: primary, stroke: ink, strokeWidth: 2.2 }
    );
    g.path(
      [
        ['M', cx + 16, topY - 2],
        ['L', cx + 22, topY + 14],
        ['L', cx + 4, topY + 15],
        ['Z'],
      ],
      { fill: primary, stroke: ink, strokeWidth: 2.2 }
    );
    g.line(cx, topY + 18, cx, botY + 2, { stroke: ink, strokeWidth: 1.8, opacity: 0.45 });
    for (const by of [32, 50, 68]) {
      g.circle(cx, topY + by, 1.8, { fill: inner });
    }
    g.roundRect(cx + 10, topY + 26, 15, 16, 2, { stroke: ink, strokeWidth: 1.5, fill: 'none', opacity: 0.45 });
  }

  return {
    leftShoulder: { x: cx - shW + 5, y: topY + 16 },
    rightShoulder: { x: cx + shW - 5, y: topY + 16 },
  };
}

function drawHumanEye(g, side, ex, ey, pose, traits, ink) {
  const { expression, blink, lookX, lookY, time } = pose;
  const rx = 7.2;
  const ry = 3.8;

  if (expression === 'crying') {
    g.path(
      [
        ['M', ex - rx, ey],
        ['Q', ex, ey - 2.5, ex + rx, ey],
      ],
      { stroke: ink, strokeWidth: 2.6 }
    );
    const tearY = (time * 24 + (side < 0 ? 0 : 5)) % 16;
    g.ellipse(ex + side * 3, ey + 5 + tearY, 2.1, 3.4, 0, { fill: '#60A5FA', opacity: 0.85 });
    return;
  }

  if (blink < 0.2 || expression === 'sleepy') {
    const curve = expression === 'sleepy' ? 2.2 : 1.4;
    g.path(
      [
        ['M', ex - rx, ey + 0.5],
        ['Q', ex, ey + curve, ex + rx, ey + 0.5],
      ],
      { stroke: ink, strokeWidth: 2.4 }
    );
    // Subtle dark late-night under-eye fatigue shadow
    g.path(
      [
        ['M', ex - rx * 0.8, ey + 3.2],
        ['Q', ex, ey + 5.2, ex + rx * 0.8, ey + 3.2],
      ],
      { stroke: traits.skinShadow, strokeWidth: 1.6, opacity: 0.7 }
    );
    return;
  }

  if (expression === 'happy' || expression === 'proud') {
    // Warm realistic squinted smile eyes (crisp curved upper lash + lower lid)
    g.path(
      [
        ['M', ex - rx, ey + 1.2],
        ['Q', ex, ey - 3.8, ex + rx, ey + 1.2],
      ],
      { stroke: ink, strokeWidth: 2.6 }
    );
    return;
  }

  const openFactor =
    expression === 'shocked' || expression === 'panicked'
      ? 1.38
      : expression === 'deadpan' || expression === 'smug' || expression === 'facepalm'
        ? 0.72
        : expression === 'confused' && side > 0
          ? 0.78
          : 1.0;

  const curRy = ry * openFactor * clamp(blink, 0.25, 1);

  // Almond sclera
  g.path(
    [
      ['M', ex - rx, ey + 0.4],
      ['Q', ex, ey - curRy * 1.45, ex + rx, ey + 0.2],
      ['Q', ex, ey + curRy * 1.35, ex - rx, ey + 0.4],
      ['Z'],
    ],
    { fill: '#F8FAFC', stroke: ink, strokeWidth: 1.6 }
  );

  // Iris & pupil tracking lookX / lookY
  const gx = clamp(lookX, -1, 1) * 2.5;
  const gy = clamp(lookY, -1, 1) * 1.3;
  const irisR = Math.min(3.3, curRy * 0.92);
  g.circle(ex + gx, ey + gy, irisR, { fill: traits.iris });
  g.circle(ex + gx, ey + gy, irisR * 0.52, { fill: '#0F172A' });
  // Corneal catchlight (small star glint when excited)
  if (traits.aiAura || expression === 'excited' || expression === 'eureka') {
    drawFourPointStar(g, ex + gx - 1.1, ey + gy - 1.1, 2.1, '#FFFFFF', 0.95);
  } else {
    g.circle(ex + gx - 1.0, ey + gy - 1.0, 1.05, { fill: '#FFFFFF', opacity: 0.92 });
  }

  // Upper eyelid crease + thicker upper lash line
  g.path(
    [
      ['M', ex - rx - 0.5, ey + 0.4],
      ['Q', ex, ey - curRy * 1.5, ex + rx + 0.5, ey + 0.2],
    ],
    { stroke: ink, strokeWidth: 2.5 }
  );
  g.path(
    [
      ['M', ex - rx * 0.75, ey - curRy * 1.35 - 2.2],
      ['Q', ex, ey - curRy * 1.65 - 2.4, ex + rx * 0.75, ey - curRy * 1.35 - 2.0],
    ],
    { stroke: traits.skinShadow, strokeWidth: 1.2, opacity: 0.75 }
  );

  // Subtle adult under-eye shadow line for grounded realism
  g.path(
    [
      ['M', ex - rx * 0.65, ey + curRy * 1.25 + 1.4],
      ['Q', ex, ey + curRy * 1.45 + 1.8, ex + rx * 0.55, ey + curRy * 1.25 + 1.2],
    ],
    { stroke: traits.skinShadow, strokeWidth: 1.2, opacity: 0.45 }
  );
}

function drawHumanBrows(g, lx, rx, by, pose, traits) {
  const { expression, talk } = pose;
  const talkLift = talk * 1.6;
  let lIn = 0;
  let lOut = 0;
  let rIn = 0;
  let rOut = 0;

  if (expression === 'angry') {
    lIn = 3.8;
    lOut = -2.2;
    rIn = 3.8;
    rOut = -2.2;
  } else if (expression === 'panicked' || expression === 'crying' || expression === 'facepalm') {
    lIn = -3.2;
    lOut = 2.6;
    rIn = -3.2;
    rOut = 2.6;
  } else if (expression === 'confused') {
    lIn = 1.8;
    lOut = 0.5;
    rIn = -3.6;
    rOut = -2.0;
  } else if (expression === 'shocked' || expression === 'excited' || expression === 'eureka') {
    lIn = -3.5;
    lOut = -2.5;
    rIn = -3.5;
    rOut = -2.5;
  } else if (expression === 'smug') {
    lIn = 1.2;
    lOut = 0.4;
    rIn = -2.8;
    rOut = -1.6;
  }

  g.path(
    [
      ['M', lx - 8, by + lOut - talkLift],
      ['Q', lx, by - 2.2 + (lIn + lOut) * 0.35 - talkLift, lx + 7.5, by + lIn - talkLift],
    ],
    { stroke: traits.brow, strokeWidth: 2.7 }
  );
  g.path(
    [
      ['M', rx - 7.5, by + rIn - talkLift],
      ['Q', rx, by - 2.2 + (rIn + rOut) * 0.35 - talkLift, rx + 8, by + rOut - talkLift],
    ],
    { stroke: traits.brow, strokeWidth: 2.7 }
  );
}

function drawHumanMouth(g, mx, my, pose, traits, ink) {
  const { expression, talk, time } = pose;

  if (talk > 0.06) {
    // Articulated human viseme: alternates between rounded O/U and wider A/E shapes
    const syllable = 0.5 + 0.5 * Math.sin(time * 21.5);
    const halfW = 5.2 + talk * (3.2 + syllable * 3.4);
    const openH = 1.8 + talk * (6.2 + (1 - syllable) * 2.2);

    // Oral cavity
    g.path(
      [
        ['M', mx - halfW, my],
        ['Q', mx, my - 2.2, mx + halfW, my],
        ['Q', mx + halfW * 0.75, my + openH, mx, my + openH],
        ['Q', mx - halfW * 0.75, my + openH, mx - halfW, my],
        ['Z'],
      ],
      { fill: '#3A1522', stroke: ink, strokeWidth: 1.9 }
    );
    // Upper teeth glint
    if (openH > 3.2) {
      g.path(
        [
          ['M', mx - halfW * 0.72, my - 0.3],
          ['L', mx + halfW * 0.72, my - 0.3],
          ['L', mx + halfW * 0.62, my + 2.1],
          ['L', mx - halfW * 0.62, my + 2.1],
          ['Z'],
        ],
        { fill: '#F8FAFC' }
      );
    }
    // Subtle lower lip shadow
    g.line(mx - 4, my + openH + 2.2, mx + 4, my + openH + 2.2, {
      stroke: traits.skinShadow,
      strokeWidth: 1.5,
      opacity: 0.7,
    });
    return;
  }

  if (expression === 'shocked' || expression === 'panicked' || expression === 'dizzy') {
    g.ellipse(mx, my + 2, 5.2, 4.2, 0, { fill: '#3A1522', stroke: ink, strokeWidth: 2 });
    return;
  }

  if (expression === 'happy' || expression === 'proud' || expression === 'excited' || expression === 'love' || expression === 'eureka') {
    g.path(
      [
        ['M', mx - 8.5, my - 0.5],
        ['Q', mx, my + 4.8, mx + 8.5, my - 0.5],
      ],
      { stroke: ink, strokeWidth: 2.2 }
    );
    g.line(mx - 4, my + 4.4, mx + 4, my + 4.4, {
      stroke: traits.lip,
      strokeWidth: 1.6,
      opacity: 0.65,
    });
    return;
  }

  if (expression === 'smug') {
    g.path(
      [
        ['M', mx - 7.5, my + 0.8],
        ['Q', mx + 1, my + 1.8, mx + 8.2, my - 2.2],
      ],
      { stroke: ink, strokeWidth: 2.2 }
    );
    return;
  }

  if (expression === 'angry' || expression === 'crying' || expression === 'confused') {
    g.path(
      [
        ['M', mx - 7.5, my + 2.2],
        ['Q', mx, my - 1.6, mx + 7.5, my + 2.2],
      ],
      { stroke: ink, strokeWidth: 2.1 }
    );
    return;
  }

  // Calm / deadpan / sleepy / reflective neutral adult lips
  g.path(
    [
      ['M', mx - 7.5, my + 0.5],
      ['Q', mx - 2.5, my - 0.8, mx, my + 0.2],
      ['Q', mx + 2.5, my - 0.8, mx + 7.5, my + 0.5],
    ],
    { stroke: ink, strokeWidth: 2.0 }
  );
  g.line(mx - 4.5, my + 2.6, mx + 4.5, my + 2.6, {
    stroke: traits.lip,
    strokeWidth: 1.5,
    opacity: 0.55,
  });
}

function drawBackHair(g, cx, cy, px, traits, ink) {
  if (traits.hairStyle === 'bob') {
    // Maya's layered shoulder-grazing bob behind head & neck
    g.path(
      [
        ['M', cx - 32 - px * 0.4, cy - 12],
        ['Q', cx - 38 - px * 0.4, cy + 24, cx - 29 - px * 0.3, cy + 44],
        ['L', cx + 29 - px * 0.3, cy + 44],
        ['Q', cx + 38 - px * 0.4, cy + 24, cx + 32 - px * 0.4, cy - 12],
        ['Z'],
      ],
      { fill: traits.hair, stroke: ink, strokeWidth: 2.4 }
    );
  } else if (traits.hairStyle === 'sculpted') {
    // Nova's sleek geometric back hair crest
    g.path(
      [
        ['M', cx - 29 - px * 0.35, cy - 14],
        ['Q', cx - 33 - px * 0.35, cy + 16, cx - 22 - px * 0.3, cy + 34],
        ['L', cx + 24 - px * 0.3, cy + 34],
        ['Q', cx + 34 - px * 0.35, cy + 14, cx + 29 - px * 0.35, cy - 14],
        ['Z'],
      ],
      { fill: traits.hair, stroke: ink, strokeWidth: 2.2 }
    );
  }
}

function drawFrontHair(g, cx, cy, px, traits, ink) {
  if (traits.hairStyle === 'tousled') {
    // Alex's natural tousled dark-brown hair + sideburns
    g.path(
      [
        ['M', cx - 27, cy + 2],
        ['L', cx - 29, cy - 16],
        ['Q', cx - 26, cy - 39, cx - 2, cy - 41],
        ['Q', cx + 25, cy - 40, cx + 29, cy - 15],
        ['L', cx + 27, cy + 2],
        ['L', cx + 24, cy + 2],
        ['L', cx + 23, cy - 13],
        ['Q', cx + 10 + px * 0.4, cy - 18, cx - 2 + px * 0.5, cy - 14],
        ['Q', cx - 14 + px * 0.4, cy - 21, cx - 24, cy - 12],
        ['L', cx - 24, cy + 2],
        ['Z'],
      ],
      { fill: traits.hair, stroke: ink, strokeWidth: 2.3 }
    );
    // Tousled crown strands & warm highlight
    g.path(
      [
        ['M', cx - 10, cy - 40],
        ['Q', cx - 4, cy - 47, cx + 5, cy - 41],
        ['Q', cx + 12, cy - 46, cx + 18, cy - 38],
      ],
      { fill: traits.hair, stroke: ink, strokeWidth: 2.2 }
    );
    g.path(
      [
        ['M', cx - 14 + px * 0.3, cy - 28],
        ['Q', cx, cy - 33, cx + 14 + px * 0.3, cy - 26],
      ],
      { stroke: traits.hairHi, strokeWidth: 2.5, opacity: 0.65 }
    );
  } else if (traits.hairStyle === 'bob') {
    // Maya's side-parted framing bob (tucked behind left ear, sweeping right cheek)
    g.path(
      [
        ['M', cx - 27, cy - 8],
        ['Q', cx - 30, cy - 39, cx, cy - 40],
        ['Q', cx + 31, cy - 39, cx + 32, cy - 4],
        ['Q', cx + 33, cy + 22, cx + 24, cy + 36],
        ['Q', cx + 23, cy + 10, cx + 21, cy - 12],
        ['Q', cx + 4 + px * 0.4, cy - 22, cx - 10 + px * 0.4, cy - 25],
        ['Q', cx - 20, cy - 17, cx - 25, cy - 6],
        ['Z'],
      ],
      { fill: traits.hair, stroke: ink, strokeWidth: 2.3 }
    );
    g.path(
      [
        ['M', cx - 6, cy - 32],
        ['Q', cx + 12, cy - 33, cx + 22, cy - 18],
      ],
      { stroke: traits.hairHi, strokeWidth: 2.6, opacity: 0.7 }
    );
  } else if (traits.hairStyle === 'sculpted') {
    // Nova's luminous silver-indigo asymmetric wave
    g.path(
      [
        ['M', cx - 27, cy - 6],
        ['Q', cx - 29, cy - 40, cx + 2, cy - 41],
        ['Q', cx + 30, cy - 39, cx + 29, cy - 8],
        ['L', cx + 24, cy - 12],
        ['Q', cx + 8 + px * 0.5, cy - 26, cx - 14 + px * 0.4, cy - 15],
        ['Z'],
      ],
      { fill: traits.hair, stroke: ink, strokeWidth: 2.2 }
    );
    g.path(
      [
        ['M', cx - 16, cy - 28],
        ['Q', cx + 2, cy - 36, cx + 20, cy - 24],
      ],
      { stroke: traits.hairHi, strokeWidth: 3.0, opacity: 0.85 }
    );
  } else if (traits.hairStyle === 'fade') {
    // Marcus's crisp barbershop fade + hairline
    g.path(
      [
        ['M', cx - 26, cy - 12],
        ['L', cx - 26, cy - 28],
        ['Q', cx - 24, cy - 39, cx, cy - 39],
        ['Q', cx + 24, cy - 39, cx + 26, cy - 28],
        ['L', cx + 26, cy - 12],
        ['L', cx + 23, cy - 19],
        ['L', cx - 23, cy - 19],
        ['Z'],
      ],
      { fill: traits.hair, stroke: ink, strokeWidth: 2.2 }
    );
  }
}

function drawHumanHead(g, cx, pose, traits, colors, ink) {
  const headCy = 96;
  const jawDrop = pose.talk * 4.8;
  const px = clamp(pose.lookX, -1, 1) * 5.5;
  const py = clamp(pose.lookY, -1, 1) * 2.8;
  const headTilt =
    pose.lookX * 0.045 +
    Math.sin(pose.time * 2.8) * (0.012 + pose.talk * 0.03) +
    (pose.expression === 'confused' ? -0.07 : 0);

  // Neck + sternocleidomastoid shadow + cast chin shadow
  g.roundRect(cx - 10, 121, 20, 26, 6, {
    fill: traits.skin,
    stroke: ink,
    strokeWidth: 2.3,
  });
  g.path(
    [
      ['M', cx - 10, 122],
      ['Q', cx, 134, cx + 10, 124],
      ['L', cx + 10, 131],
      ['Q', cx, 139, cx - 10, 129],
      ['Z'],
    ],
    { fill: traits.skinShadow, opacity: 0.72 }
  );

  g.push({ tx: cx, ty: 122, rot: headTilt });
  g.push({ tx: -cx, ty: -122 });

  // Back hair behind ears & neck
  drawBackHair(g, cx, headCy, px, traits, ink);

  // Ears with subtle 2.5D parallax
  for (const side of [-1, 1]) {
    const earX = cx + side * 26.5 - px * 0.35;
    const earY = headCy + 4;
    g.ellipse(earX, earY, 5.2, 8.5, side * -0.08, {
      fill: traits.skin,
      stroke: ink,
      strokeWidth: 2.1,
    });
    g.path(
      [
        ['M', earX - side * 1, earY - 4],
        ['Q', earX + side * 2, earY, earX - side * 1, earY + 3.5],
      ],
      { stroke: traits.skinShadow, strokeWidth: 1.5 }
    );
    if (traits.earbud && side < 0) {
      g.roundRect(earX - 2.5, earY + 1, 4.5, 9, 2.2, {
        fill: '#F8FAFC',
        stroke: ink,
        strokeWidth: 1.5,
      });
    }
  }

  // Sculpted adult cranium, cheekbones, and tapered jaw (drops naturally with speech)
  g.path(
    [
      ['M', cx, headCy - 35],
      ['C', cx + 22, headCy - 35, cx + 27, headCy - 18, cx + 26, headCy + 2],
      ['C', cx + 25, headCy + 16, cx + 16, headCy + 27 + jawDrop * 0.7, cx, headCy + 31 + jawDrop],
      ['C', cx - 16, headCy + 27 + jawDrop * 0.7, cx - 25, headCy + 16, cx - 26, headCy + 2],
      ['C', cx - 27, headCy - 18, cx - 22, headCy - 35, cx, headCy - 35],
      ['Z'],
    ],
    { fill: traits.skin, stroke: ink, strokeWidth: 2.5 }
  );

  // Subtle side-plane cel shadow on right cheek & jaw
  g.path(
    [
      ['M', cx + 18, headCy - 24],
      ['C', cx + 26, headCy - 12, cx + 25, headCy + 14, cx + 6, headCy + 29 + jawDrop],
      ['C', cx + 16, headCy + 18 + jawDrop * 0.5, cx + 20, headCy - 4, cx + 18, headCy - 24],
      ['Z'],
    ],
    { fill: traits.skinShadow, opacity: 0.36 }
  );

  // Optional stubble or neat beard
  if (traits.stubble) {
    g.path(
      [
        ['M', cx - 21, headCy + 10],
        ['Q', cx, headCy + 32 + jawDrop, cx + 21, headCy + 10],
        ['Q', cx + 14, headCy + 28 + jawDrop, cx, headCy + 30 + jawDrop],
        ['Q', cx - 14, headCy + 28 + jawDrop, cx - 21, headCy + 10],
        ['Z'],
      ],
      { fill: '#2B1E1A', opacity: 0.14 }
    );
  } else if (traits.beard) {
    g.path(
      [
        ['M', cx - 23, headCy + 7],
        ['Q', cx - 21, headCy + 27 + jawDrop, cx, headCy + 31 + jawDrop],
        ['Q', cx + 21, headCy + 27 + jawDrop, cx + 23, headCy + 7],
        ['L', cx + 19, headCy + 12],
        ['Q', cx, headCy + 22 + jawDrop * 0.6, cx - 19, headCy + 12],
        ['Z'],
      ],
      { fill: traits.hair, opacity: 0.88 }
    );
  }

  // Eyes, Eyebrows, Sculpted Nose, and Articulated Lips
  const eyeY = headCy - 2 + py * 0.7;
  const leftEyeX = cx - 11.5 + px * 0.85;
  const rightEyeX = cx + 11.5 + px * 0.85;

  drawHumanEye(g, -1, leftEyeX, eyeY, pose, traits, ink);
  drawHumanEye(g, 1, rightEyeX, eyeY, pose, traits, ink);
  drawHumanBrows(g, leftEyeX, rightEyeX, eyeY - 7.5, pose, traits);

  // Nose bridge + shadow plane
  const noseX = cx + px * 1.15;
  const noseTopY = eyeY + 1;
  const noseTipY = headCy + 10 + py * 0.6;
  g.path(
    [
      ['M', noseX + 1.2, noseTopY],
      ['L', noseX + 2.8, noseTipY],
      ['Q', noseX + 0.5, noseTipY + 2.2, noseX - 2.6, noseTipY + 0.8],
    ],
    { stroke: ink, strokeWidth: 1.8 }
  );
  g.path(
    [
      ['M', noseX + 1.2, noseTopY + 2],
      ['L', noseX + 5.2, noseTipY],
      ['L', noseX + 1.5, noseTipY + 1.5],
      ['Z'],
    ],
    { fill: traits.skinShadow, opacity: 0.45 }
  );

  // Glasses for Marcus
  if (traits.glasses) {
    g.roundRect(leftEyeX - 9.5, eyeY - 6, 18.5, 12, 3, {
      fill: 'rgba(186, 230, 253, 0.14)',
      stroke: '#1E293B',
      strokeWidth: 2.0,
    });
    g.roundRect(rightEyeX - 9, eyeY - 6, 18.5, 12, 3, {
      fill: 'rgba(186, 230, 253, 0.14)',
      stroke: '#1E293B',
      strokeWidth: 2.0,
    });
    g.line(leftEyeX + 9, eyeY - 1, rightEyeX - 9, eyeY - 1, { stroke: '#1E293B', strokeWidth: 1.9 });
    g.line(leftEyeX - 6, eyeY - 4, leftEyeX - 2, eyeY + 3, { stroke: '#FFFFFF', strokeWidth: 1.5, opacity: 0.55 });
  }

  // Nova neural temple node
  if (traits.aiAura) {
    const pulse = 0.6 + Math.sin(pose.time * 4.5) * 0.4;
    g.circle(cx - 21 + px * 0.4, headCy - 9, 3.2, {
      fill: colors.accent ?? '#38BDF8',
      opacity: 0.9 * pulse,
    });
  }

  drawHumanMouth(g, cx + px * 0.9, headCy + 19 + jawDrop * 0.55, pose, traits, ink);

  // Front hair strands overlapping forehead
  drawFrontHair(g, cx, headCy, px, traits, ink);

  // Restrained adult stress / realization cues
  if (pose.expression === 'panicked') {
    const dropY = (pose.time * 16) % 9;
    g.ellipse(cx + 22, headCy - 8 + dropY, 2.2, 3.8, 0.1, { fill: '#7DD3FC', opacity: 0.85 });
  } else if (pose.expression === 'eureka') {
    drawFourPointStar(g, cx + 33, headCy - 32, 7 + Math.sin(pose.time * 8) * 1.5, colors.accent ?? '#FBBF24', 0.9);
  }

  g.pop();
  g.pop();

  return {
    faceX: cx,
    faceY: headCy,
    headTop: { x: cx, y: headCy - 40 },
  };
}

/**
 * Renders a complete semi-realistic 2D human / AI host figure inside the canonical 400x400 stage.
 */
export function drawHumanCharacter(g, pose, themeData) {
  const traits = HUMAN_TRAITS[pose.mascot] ?? HUMAN_TRAITS.alex;
  const { theme, colors } = themeData;
  const ink = pose.style === 'cinema' ? '#141724' : theme.ink;
  const cx = 200;

  // Ambient AI constellation nodes behind Nova
  if (traits.aiAura) {
    for (let i = 0; i < 4; i++) {
      const a = pose.time * 1.1 + (i * TAU) / 4;
      const nx = cx + Math.cos(a) * 66;
      const ny = 152 + Math.sin(a * 1.3) * 44;
      g.circle(nx, ny, 2.6, { fill: i % 2 === 0 ? '#38BDF8' : '#C084FC', opacity: 0.55 });
    }
  }

  // 1. Legs & Footwear
  drawLegsAndShoes(g, cx, pose, traits, colors, ink);

  // 2. Torso & Wardrobe
  const { leftShoulder, rightShoulder } = drawTorsoWardrobe(g, cx, pose, traits, colors, ink);

  // 3. Neck & Sculpted 2.5D Head
  const headAnchor = drawHumanHead(g, cx, pose, traits, colors, ink);

  // 4. Two-bone Articulated Arms + Natural Speech Gestures + Held Props
  const { prop, expression, talk, time } = pose;
  const talkGesture = talk > 0.06 ? Math.sin(time * 5.2) * 9 * talk : 0;
  const breathSway = Math.sin(time * 1.7) * 2;

  let lwx = leftShoulder.x - 10;
  let lwy = 228 + breathSway;
  let rwx = rightShoulder.x + 10;
  let rwy = 228 + breathSway;

  // Natural conversational hand movement when speaking hands-free
  if (prop === 'none' && talk > 0.06) {
    rwx = rightShoulder.x + 18 + Math.cos(time * 3.8) * 6;
    rwy = 192 - talkGesture;
    lwx = leftShoulder.x - 14;
    lwy = 208 + talkGesture * 0.4;
  }

  if (expression === 'facepalm') {
    rwx = cx + 10;
    rwy = 98;
  } else if (expression === 'shocked' || expression === 'panicked') {
    lwx = leftShoulder.x - 18;
    lwy = 166;
    rwx = rightShoulder.x + 18;
    rwy = 166;
  } else if (expression === 'proud' || expression === 'excited') {
    lwx = leftShoulder.x - 22;
    lwy = 148;
    rwx = rightShoulder.x + 22;
    rwy = 148;
  }

  // Adjust wrist targets for held props
  if (prop === 'point') {
    rwx = rightShoulder.x + 48;
    rwy = 172 + Math.sin(time * 5) * 3;
  } else if (prop === 'sign') {
    rwx = Math.min(308, rightShoulder.x + 34);
    rwy = 186;
  } else if (prop === 'coffee' || prop === 'phoneChat') {
    rwx = rightShoulder.x + 18;
    rwy = 184;
  } else if (
    prop === 'mic' ||
    prop === 'podcastMic' ||
    prop === 'magnifier' ||
    prop === 'bulb' ||
    prop === 'wand' ||
    prop === 'lighter' ||
    prop === 'pillbox' ||
    prop === 'wrench' ||
    prop === 'heels' ||
    prop === 'sneaker' ||
    prop === 'easterEgg' ||
    prop === 'secretCode' ||
    prop === 'humanCursor' ||
    prop === 'aiTakeover' ||
    prop === 'matrixBug' ||
    prop === 'thoughtCloud'
  ) {
    rwx = rightShoulder.x + 30;
    rwy = 182;
  } else if (prop === 'popcorn' || prop === 'shield') {
    lwx = leftShoulder.x - 24;
    lwy = 188;
  } else if (prop === 'heart') {
    lwx = cx - 18;
    lwy = 188;
    rwx = cx + 18;
    rwy = 188;
  }

  const armCfg = {
    sleeveColor: colors.primary,
    sleeveShadow: '#080B14',
    skin: traits.skin,
    skinShadow: traits.skinShadow,
    ink,
    cuffColor: traits.wardrobe === 'oxford' ? colors.primary : colors.secondary,
    rolledSleeve: traits.wardrobe === 'oxford',
  };

  drawArticulatedArm(g, leftShoulder.x, leftShoulder.y, lwx, lwy, 1, armCfg);
  drawArticulatedArm(g, rightShoulder.x, rightShoulder.y, rwx, rwy, -1, armCfg);

  // Delegate held prop rendering to shared visual catalog
  drawHeldPropVisual(
    g,
    pose,
    themeData,
    {
      faceX: headAnchor.faceX,
      faceY: headAnchor.faceY,
      headTop: headAnchor.headTop,
      groundY: 332,
      handColor: traits.skin,
      strokeW: 2.6,
    },
    lwx,
    lwy,
    rwx,
    rwy
  );
}
