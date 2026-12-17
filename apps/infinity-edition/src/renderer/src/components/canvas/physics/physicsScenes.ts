// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * physicsScenes — the models the physics background can play (EXPERIMENTAL).
 *
 * Our own MJCF, written here: nothing is copied from MuJoCo Menagerie (each of
 * its models carries its own licence). Each scene has a STABLE id; `brown` is
 * the number of the movement in Henry T. Brown's « 507 Mechanical Movements »
 * (1868, public domain) when the mechanism is one of them.
 *
 * MuJoCo is z-up and in metres. Every scene keeps its interesting part around
 * the origin, under 2 m tall, so one camera framing fits all of them.
 *
 * @module components/canvas/physics/physicsScenes
 */

export interface PhysicsScene {
  /** Stable id, never renamed: a remembered choice points at it. */
  id: string;
  /** i18n key of the scene's name. */
  nameKey: string;
  /** Brown's movement number, when the mechanism is one of his 507. */
  brown?: number;
  /** Where the camera looks, in world metres. */
  target: [number, number, number];
  /** Camera distance from the target, in metres. */
  distance: number;
  xml: string;
}

/** Shared look: a dark checker floor that reads as the board's own floor. */
const ASSETS = `
  <asset>
    <texture name="grid" type="2d" builtin="checker" rgb1="0.16 0.19 0.30" rgb2="0.11 0.13 0.22" width="512" height="512"/>
    <material name="floor" texture="grid" texrepeat="8 8" reflectance="0"/>
  </asset>`;

const FLOOR = `<geom name="floor" type="plane" size="6 6 0.1" rgba="0.14 0.17 0.27 1" material="floor"/>`;

const BALL_COUNT = 5;
const BALL_R = 0.05;
/**
 * 🪤 Balls that TOUCH at rest share the impulse between all of them (MuJoCo's
 * soft contacts solve them together): measured, the middle balls swung 0.28 rad
 * and the last one 0.30. A 3 mm gap with stiff, barely damped contacts gives
 * the cradle everyone expects: last ball 0.70 rad for a 0.70 release, middle
 * balls 0.01.
 */
const BALL_GAP = 0.003;

/** Newton's cradle: five balls on hinges, frictionless near-elastic contacts. */
function cradleXml(): string {
  const balls = Array.from({ length: BALL_COUNT }, (_, i) => {
    const x = (i - (BALL_COUNT - 1) / 2) * (2 * BALL_R + BALL_GAP);
    return `
    <body name="ball${i + 1}" pos="${x.toFixed(3)} 0 1.3">
      <joint name="swing${i + 1}" type="hinge" axis="0 1 0" damping="0.0005"/>
      <geom name="string${i + 1}a" type="capsule" fromto="0 -0.12 0 0 0 -0.55" size="0.003" rgba="0.8 0.8 0.85 1" contype="0" conaffinity="0" mass="0.001"/>
      <geom name="string${i + 1}b" type="capsule" fromto="0 0.12 0 0 0 -0.55" size="0.003" rgba="0.8 0.8 0.85 1" contype="0" conaffinity="0" mass="0.001"/>
      <geom name="ball${i + 1}" type="sphere" pos="0 0 -0.6" size="${BALL_R}" mass="0.2" rgba="0.82 0.84 0.9 1"
            condim="1" friction="0 0 0" solref="-1000000 -0.1" solimp="0.99 0.999 0.0005"/>
    </body>`;
  }).join('');
  return `<mujoco model="newton-cradle">
  <option timestep="0.0005" iterations="50"/>
  ${ASSETS}
  <worldbody>
    <light pos="0 -1 3" dir="0 0.3 -1" diffuse="0.9 0.9 0.9"/>
    ${FLOOR}
    <geom name="frame-top-a" type="capsule" fromto="-0.4 -0.12 1.3 0.4 -0.12 1.3" size="0.012" rgba="0.55 0.48 0.9 1"/>
    <geom name="frame-top-b" type="capsule" fromto="-0.4 0.12 1.3 0.4 0.12 1.3" size="0.012" rgba="0.55 0.48 0.9 1"/>
    <geom name="frame-leg-1" type="capsule" fromto="-0.4 -0.12 0 -0.4 -0.12 1.3" size="0.012" rgba="0.55 0.48 0.9 1"/>
    <geom name="frame-leg-2" type="capsule" fromto="0.4 -0.12 0 0.4 -0.12 1.3" size="0.012" rgba="0.55 0.48 0.9 1"/>
    <geom name="frame-leg-3" type="capsule" fromto="-0.4 0.12 0 -0.4 0.12 1.3" size="0.012" rgba="0.55 0.48 0.9 1"/>
    <geom name="frame-leg-4" type="capsule" fromto="0.4 0.12 0 0.4 0.12 1.3" size="0.012" rgba="0.55 0.48 0.9 1"/>
    ${balls}
  </worldbody>
  <keyframe>
    <key name="raised" qpos="0.7 0 0 0 0"/>
  </keyframe>
</mujoco>`;
}

/** Double pendulum: two links on hinges, chaotic from any large start. */
const DOUBLE_PENDULUM = `<mujoco model="double-pendulum">
  <option timestep="0.002"/>
  ${ASSETS}
  <worldbody>
    <light pos="0 -1 3" dir="0 0.3 -1" diffuse="0.9 0.9 0.9"/>
    ${FLOOR}
    <geom name="post" type="capsule" fromto="0 0.08 0 0 0.08 1.5" size="0.02" rgba="0.55 0.48 0.9 1"/>
    <body name="link1" pos="0 0 1.5">
      <joint name="hinge1" type="hinge" axis="0 1 0" damping="0.002"/>
      <geom name="link1" type="capsule" fromto="0 0 0 0 0 -0.5" size="0.035" mass="1" rgba="0.95 0.62 0.32 1" contype="0" conaffinity="0"/>
      <body name="link2" pos="0 0 -0.5">
        <joint name="hinge2" type="hinge" axis="0 1 0" damping="0.002"/>
        <geom name="link2" type="capsule" fromto="0 0 0 0 0 -0.5" size="0.03" mass="1" rgba="0.4 0.75 0.95 1" contype="0" conaffinity="0"/>
        <geom name="bob" type="sphere" pos="0 0 -0.5" size="0.06" mass="0.3" rgba="0.95 0.95 1 1" contype="0" conaffinity="0"/>
      </body>
    </body>
  </worldbody>
  <keyframe>
    <key name="raised" qpos="2.2 -1.1"/>
  </keyframe>
</mujoco>`;

/** Simple pendulum: one rod, one bob, released from 70°. */
const SIMPLE_PENDULUM = `<mujoco model="simple-pendulum">
  <option timestep="0.002"/>
  ${ASSETS}
  <worldbody>
    <light pos="0 -1 3" dir="0 0.3 -1" diffuse="0.9 0.9 0.9"/>
    ${FLOOR}
    <geom name="post" type="capsule" fromto="0 0.08 0 0 0.08 1.6" size="0.02" rgba="0.55 0.48 0.9 1"/>
    <geom name="arm" type="capsule" fromto="0 0.08 1.6 0 0 1.6" size="0.015" rgba="0.55 0.48 0.9 1"/>
    <body name="pendulum" pos="0 0 1.6">
      <joint name="pivot" type="hinge" axis="0 1 0" damping="0.003"/>
      <geom name="rod" type="capsule" fromto="0 0 0 0 0 -1" size="0.008" mass="0.02" rgba="0.8 0.8 0.85 1" contype="0" conaffinity="0"/>
      <geom name="bob" type="sphere" pos="0 0 -1" size="0.08" mass="1" rgba="0.95 0.62 0.32 1" contype="0" conaffinity="0"/>
    </body>
  </worldbody>
  <keyframe>
    <key name="raised" qpos="1.2"/>
  </keyframe>
</mujoco>`;

/**
 * Robot arm, three axes (base yaw, shoulder, elbow), held by position servos:
 * grab it and pull, it gives way like a real servo, and goes back to its pose
 * when let go. Two blocks on the floor to knock over.
 */
const ROBOT_ARM = `<mujoco model="robot-arm">
  <option timestep="0.002"/>
  ${ASSETS}
  <default>
    <joint damping="2" armature="0.02"/>
  </default>
  <worldbody>
    <light pos="0 -1 3" dir="0 0.3 -1" diffuse="0.9 0.9 0.9"/>
    ${FLOOR}
    <geom name="base" type="cylinder" pos="0 0 0.05" size="0.14 0.05" rgba="0.3 0.32 0.42 1"/>
    <body name="turret" pos="0 0 0.1">
      <joint name="yaw" type="hinge" axis="0 0 1"/>
      <geom name="turret" type="cylinder" pos="0 0 0.06" size="0.09 0.06" mass="1.5" rgba="0.55 0.48 0.9 1"/>
      <body name="upper-arm" pos="0 0 0.14">
        <joint name="shoulder" type="hinge" axis="0 1 0" range="-100 100" limited="true"/>
        <geom name="shoulder" type="sphere" size="0.06" mass="0.4" rgba="0.82 0.84 0.9 1"/>
        <geom name="upper-arm" type="capsule" fromto="0 0 0 0 0 0.45" size="0.04" mass="1" rgba="0.95 0.62 0.32 1"/>
        <body name="forearm" pos="0 0 0.45">
          <joint name="elbow" type="hinge" axis="0 1 0" range="-150 150" limited="true"/>
          <geom name="elbow" type="sphere" size="0.05" mass="0.3" rgba="0.82 0.84 0.9 1"/>
          <geom name="forearm" type="capsule" fromto="0 0 0 0.4 0 0" size="0.035" mass="0.7" rgba="0.4 0.75 0.95 1"/>
          <body name="gripper" pos="0.42 0 0">
            <geom name="gripper" type="box" size="0.03 0.06 0.025" mass="0.2" rgba="0.82 0.84 0.9 1"/>
          </body>
        </body>
      </body>
    </body>
    <body name="crate1" pos="0.55 0.25 0.08"><freejoint/><geom name="crate1" type="box" size="0.08 0.08 0.08" mass="0.3" rgba="0.45 0.85 0.6 1"/></body>
    <body name="crate2" pos="0.55 0.25 0.24"><freejoint/><geom name="crate2" type="box" size="0.08 0.08 0.08" mass="0.3" rgba="0.65 0.55 0.95 1"/></body>
  </worldbody>
  <actuator>
    <position name="yaw" joint="yaw" kp="40"/>
    <position name="shoulder" joint="shoulder" kp="60"/>
    <position name="elbow" joint="elbow" kp="30"/>
  </actuator>
</mujoco>`;

/**
 * Ragdoll: our own capsule figure (head, torso, pelvis, two-segment arms and
 * legs, every joint limited). It starts standing and collapses, like the
 * MuJoCo humanoid demo, and it can be lifted by a hand and thrown.
 * Measured: settles lying down in 2 s (torso 0.23 m), no blow-up; pulled up by
 * a forearm, the whole body follows (torso 1.17 m); 24 ms per simulated second.
 */
const RAGDOLL = `<mujoco model="ragdoll">
  <option timestep="0.002"/>
  ${ASSETS}
  <default>
    <joint type="hinge" damping="0.5" armature="0.01" limited="true" stiffness="0.5"/>
    <geom type="capsule" condim="3" friction="0.9 0.05 0.01" rgba="0.85 0.55 0.3 1" density="1000"/>
  </default>
  <worldbody>
    <light pos="0 -1 3" dir="0 0.3 -1" diffuse="0.9 0.9 0.9"/>
    ${FLOOR}
    <body name="torso" pos="0 0 1.35">
      <freejoint/>
      <geom name="chest" fromto="0 -0.08 0 0 0.08 0" size="0.075"/>
      <geom name="head" type="sphere" pos="0 0 0.2" size="0.095"/>
      <geom name="belly" fromto="0 -0.065 -0.13 0 0.065 -0.13" size="0.065"/>
      <body name="pelvis" pos="0 0 -0.28">
        <joint name="waist-bend" axis="0 1 0" range="-45 60"/>
        <joint name="waist-twist" axis="0 0 1" range="-35 35"/>
        <geom name="pelvis" fromto="0 -0.08 0 0 0.08 0" size="0.08"/>
        <body name="right-thigh" pos="0 -0.1 -0.06">
          <joint name="right-hip-x" axis="1 0 0" range="-30 10"/>
          <joint name="right-hip-y" axis="0 1 0" range="-110 20"/>
          <geom name="right-thigh" fromto="0 0 0 0 0 -0.36" size="0.06"/>
          <body name="right-shin" pos="0 0 -0.4">
            <joint name="right-knee" axis="0 1 0" range="0 150"/>
            <geom name="right-shin" fromto="0 0 0 0 0 -0.32" size="0.048"/>
            <geom name="right-foot" type="sphere" pos="0.03 0 -0.37" size="0.06"/>
          </body>
        </body>
        <body name="left-thigh" pos="0 0.1 -0.06">
          <joint name="left-hip-x" axis="1 0 0" range="-10 30"/>
          <joint name="left-hip-y" axis="0 1 0" range="-110 20"/>
          <geom name="left-thigh" fromto="0 0 0 0 0 -0.36" size="0.06"/>
          <body name="left-shin" pos="0 0 -0.4">
            <joint name="left-knee" axis="0 1 0" range="0 150"/>
            <geom name="left-shin" fromto="0 0 0 0 0 -0.32" size="0.048"/>
            <geom name="left-foot" type="sphere" pos="0.03 0 -0.37" size="0.06"/>
          </body>
        </body>
      </body>
      <body name="right-upper-arm" pos="0 -0.18 0.04">
        <joint name="right-shoulder-x" axis="1 0 0" range="-90 30"/>
        <joint name="right-shoulder-y" axis="0 1 0" range="-90 90"/>
        <geom name="right-upper-arm" fromto="0 0 0 0 -0.02 -0.27" size="0.04"/>
        <body name="right-forearm" pos="0 -0.02 -0.3">
          <joint name="right-elbow" axis="0 1 0" range="-140 0"/>
          <geom name="right-forearm" fromto="0 0 0 0 0 -0.24" size="0.032"/>
          <geom name="right-hand" type="sphere" pos="0 0 -0.28" size="0.04"/>
        </body>
      </body>
      <body name="left-upper-arm" pos="0 0.18 0.04">
        <joint name="left-shoulder-x" axis="1 0 0" range="-30 90"/>
        <joint name="left-shoulder-y" axis="0 1 0" range="-90 90"/>
        <geom name="left-upper-arm" fromto="0 0 0 0 0.02 -0.27" size="0.04"/>
        <body name="left-forearm" pos="0 0.02 -0.3">
          <joint name="left-elbow" axis="0 1 0" range="-140 0"/>
          <geom name="left-forearm" fromto="0 0 0 0 0 -0.24" size="0.032"/>
          <geom name="left-hand" type="sphere" pos="0 0 -0.28" size="0.04"/>
        </body>
      </body>
    </body>
  </worldbody>
</mujoco>`;

/** Playground: free blocks, balls and a seesaw, to grab and throw. */
function playgroundXml(): string {
  const colors = ['0.95 0.62 0.32 1', '0.4 0.75 0.95 1', '0.65 0.55 0.95 1', '0.45 0.85 0.6 1'];
  const blocks = Array.from({ length: 6 }, (_, i) => {
    const z = 0.1 + i * 0.2;
    return `
    <body name="block${i + 1}" pos="${(0.25 + (i % 2) * 0.02).toFixed(2)} 0 ${z.toFixed(2)}">
      <freejoint/>
      <geom name="block${i + 1}" type="box" size="0.1 0.1 0.1" mass="0.4" rgba="${colors[i % colors.length]}"/>
    </body>`;
  }).join('');
  const balls = Array.from({ length: 4 }, (_, i) => `
    <body name="ball${i + 1}" pos="${(-0.6 + i * 0.18).toFixed(2)} 0.45 0.4">
      <freejoint/>
      <geom name="ball${i + 1}" type="sphere" size="0.08" mass="0.3" rgba="${colors[(i + 1) % colors.length]}"/>
    </body>`).join('');
  return `<mujoco model="playground">
  <option timestep="0.002"/>
  ${ASSETS}
  <worldbody>
    <light pos="0 -1 3" dir="0 0.3 -1" diffuse="0.9 0.9 0.9"/>
    ${FLOOR}
    ${blocks}
    ${balls}
    <geom name="pivot" type="cylinder" fromto="-0.6 -0.25 0.08 -0.6 -0.65 0.08" size="0.08" rgba="0.55 0.48 0.9 1"/>
    <body name="seesaw" pos="-0.6 -0.45 0.17">
      <joint name="seesaw" type="hinge" axis="0 1 0" range="-25 25" limited="true" damping="0.02"/>
      <geom name="plank" type="box" size="0.6 0.12 0.02" mass="0.8" rgba="0.82 0.84 0.9 1"/>
    </body>
  </worldbody>
</mujoco>`;
}

/** One arcade cabinet's colours: cabinet shell, screen, marquee, buttons. */
export interface CabinetLook { shell: string; screen: string; marquee: string; buttons: [string, string, string] }

export const CABINET_LOOKS: readonly CabinetLook[] = [
  { shell: '0.12 0.13 0.22 1', screen: '0.2 0.95 1 1', marquee: '1 0.3 0.75 1', buttons: ['1 0.25 0.3 1', '1 0.85 0.2 1', '0.3 0.6 1 1'] },
  { shell: '0.22 0.1 0.24 1', screen: '1 0.35 0.8 1', marquee: '1 0.85 0.2 1', buttons: ['0.3 1 0.5 1', '1 0.25 0.3 1', '0.2 0.95 1 1'] },
  { shell: '0.1 0.18 0.14 1', screen: '0.45 1 0.45 1', marquee: '0.2 0.95 1 1', buttons: ['1 0.85 0.2 1', '1 0.35 0.8 1', '1 0.25 0.3 1'] },
];

/** Row of the cabinets: their backs at y = CABINET_Y + 0.3, facing −y (the camera). */
const CABINET_Y = 0.6;

/**
 * One upright arcade cabinet, fixed to the floor, facing the camera. Only its
 * joystick moves: two springy hinges, so a hand can grab the knob, waggle it,
 * and it snaps back to centre when let go. Its geoms do not collide (the
 * stick passes through the tilted panel it stands on). `y` is the centre of
 * the cabinet; its front is at y − 0.3.
 */
export function cabinetXml(i: number | string, x: number, look: CabinetLook, y = CABINET_Y): string {
  const f = (n: number) => n.toFixed(3);
  const buttons = look.buttons.map((rgba, b) => `
    <geom name="cab${i}-button${b + 1}" type="cylinder" pos="${f(x + 0.02 + b * 0.08)} ${f(y - 0.43)} 1.005" euler="20 0 0" size="0.022 0.012" rgba="${rgba}"/>`).join('');
  return `
    <geom name="cab${i}-shell" type="box" pos="${f(x)} ${f(y)} 0.8" size="0.3 0.3 0.8" rgba="${look.shell}"/>
    <geom name="cab${i}-side-l" type="box" pos="${f(x - 0.31)} ${f(y - 0.04)} 0.82" size="0.012 0.36 0.82" rgba="${look.marquee}"/>
    <geom name="cab${i}-side-r" type="box" pos="${f(x + 0.31)} ${f(y - 0.04)} 0.82" size="0.012 0.36 0.82" rgba="${look.marquee}"/>
    <geom name="cab${i}-marquee" type="box" pos="${f(x)} ${f(y - 0.26)} 1.66" size="0.3 0.08 0.09" rgba="${look.marquee}"/>
    <geom name="cab${i}-bezel" type="box" pos="${f(x)} ${f(y - 0.31)} 1.3" euler="-12 0 0" size="0.27 0.02 0.25" rgba="0.04 0.04 0.07 1"/>
    <geom name="cab${i}-screen" type="box" pos="${f(x)} ${f(y - 0.33)} 1.3" euler="-12 0 0" size="0.22 0.01 0.19" rgba="${look.screen}"/>
    <geom name="cab${i}-panel" type="box" pos="${f(x)} ${f(y - 0.4)} 0.97" euler="20 0 0" size="0.3 0.13 0.03" rgba="${look.shell}"/>
    <geom name="cab${i}-coin" type="box" pos="${f(x)} ${f(y - 0.305)} 0.45" size="0.06 0.01 0.08" rgba="1 0.85 0.2 1"/>${buttons}
    <body name="cab${i}-joystick" pos="${f(x - 0.15)} ${f(y - 0.43)} 1.0">
      <joint name="cab${i}-stick-x" type="hinge" axis="1 0 0" range="-30 30" limited="true" stiffness="3" damping="0.08"/>
      <joint name="cab${i}-stick-y" type="hinge" axis="0 1 0" range="-30 30" limited="true" stiffness="3" damping="0.08"/>
      <geom name="cab${i}-stick" type="capsule" fromto="0 0 0 0 0 0.09" size="0.008" mass="0.02" rgba="0.82 0.84 0.9 1" contype="0" conaffinity="0"/>
      <geom name="cab${i}-knob" type="sphere" pos="0 0 0.1" size="0.028" mass="0.03" rgba="${look.buttons[0]}" contype="0" conaffinity="0"/>
    </body>`;
}

/**
 * Arcade room: three upright cabinets with springy joysticks, and a few balls
 * on the floor to throw at them. A room to play in behind the work.
 */
function arcadeXml(): string {
  const cabinets = CABINET_LOOKS.map((look, i) => cabinetXml(i + 1, (i - 1) * 0.75, look)).join('');
  const colors = ['1 0.35 0.8 1', '0.2 0.95 1 1', '1 0.85 0.2 1', '0.45 1 0.45 1'];
  const balls = colors.map((rgba, i) => `
    <body name="ball${i + 1}" pos="${(-0.6 + i * 0.4).toFixed(2)} -0.5 0.12">
      <freejoint/>
      <geom name="ball${i + 1}" type="sphere" size="0.1" mass="0.25" rgba="${rgba}"/>
    </body>`).join('');
  return `<mujoco model="arcade">
  <option timestep="0.002"/>
  ${ASSETS}
  <worldbody>
    <light pos="0 -1 3" dir="0 0.3 -1" diffuse="0.9 0.9 0.9"/>
    ${FLOOR}
    ${cabinets}
    ${balls}
  </worldbody>
</mujoco>`;
}

/** Non-empty by type, so `[0]` is the default scene without an assertion. */
export const PHYSICS_SCENES: readonly [PhysicsScene, ...PhysicsScene[]] = [
  { id: 'mech:newton-cradle', nameKey: 'physics.scene.cradle', target: [0, 0, 0.8], distance: 2.6, xml: cradleXml() },
  { id: 'mech:simple-pendulum', nameKey: 'physics.scene.simplePendulum', target: [0, 0, 1.0], distance: 3.2, xml: SIMPLE_PENDULUM },
  { id: 'mech:double-pendulum', nameKey: 'physics.scene.doublePendulum', target: [0, 0, 1.0], distance: 3.0, xml: DOUBLE_PENDULUM },
  { id: 'mech:robot-arm', nameKey: 'physics.scene.robotArm', target: [0.15, 0, 0.45], distance: 2.4, xml: ROBOT_ARM },
  { id: 'body:ragdoll', nameKey: 'physics.scene.ragdoll', target: [0, 0, 0.5], distance: 3.2, xml: RAGDOLL },
  { id: 'mech:playground', nameKey: 'physics.scene.playground', target: [0, 0, 0.4], distance: 3.4, xml: playgroundXml() },
  { id: 'room:arcade', nameKey: 'physics.scene.arcade', target: [0, 0.2, 0.85], distance: 4.2, xml: arcadeXml() },
];

/** The scene after (`step = 1`) or before (`-1`) `id`, wrapping around. An
 *  unknown id starts from the first scene. */
export function stepScene(id: string, step: 1 | -1): PhysicsScene {
  const i = PHYSICS_SCENES.findIndex(s => s.id === id);
  const n = PHYSICS_SCENES.length;
  const next = i < 0 ? 0 : (i + step + n) % n;
  return PHYSICS_SCENES[next] ?? PHYSICS_SCENES[0];
}

/** The scene with this id, or the first one when the id is unknown. */
export function sceneById(id: string | null | undefined): PhysicsScene {
  return PHYSICS_SCENES.find(s => s.id === id) ?? PHYSICS_SCENES[0];
}
