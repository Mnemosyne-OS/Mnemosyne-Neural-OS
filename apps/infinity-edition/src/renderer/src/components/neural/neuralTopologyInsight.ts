// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * neuralTopologyInsight — per-topology title / formula / description shown in
 * the hero formula overlay.
 *
 * Pure `.ts` on purpose, split out of `MathInsight.tsx`: that file also
 * exports the `MathFormula` component, and a `.tsx` exporting a component
 * AND a plain function is the Fast-Refresh trap this codebase has hit and
 * fixed before (`TYPE_TINT`/`WeightSlider.tsx`, `vaultFarModel.tsx`) — every
 * edit to either export was reloading the whole hero overlay instead of
 * hot-swapping.
 */

export interface TopologyInsight {
  title: string;
  formula: string;
  desc: string;
}

/**
 * Resolves the title, KaTeX formula and description for a given topology —
 * the content showcased in the hero formula overlay.
 */
export function getTopologyInsight(topology: string, t: (key: string) => string): TopologyInsight {
  switch (topology) {
    case 'brain':
      return {
        title: t('neural.mathBrainTitle'),
        formula: "\\frac{x^2}{a^2} + \\frac{y^2}{b^2} + \\frac{z^2}{c^2} = 1,\\quad y \\mapsto y - \\delta\\, e^{-x^2 / 2\\sigma^2}\\\\\\text{lobe}_k = \\{\\, \\mathbf{n} : \\angle(\\mathbf{n}, \\mathbf{c}_k) \\le \\rho_k \\,\\},\\quad \\rho_k \\propto \\sqrt{N_k / N}",
        desc: t('neural.mathBrainDesc'),
      };
    case 'spherical':
      return {
        title: t('neural.mathSphTitle'),
        formula: "\\cos(\\phi_n) = 1 - \\frac{2i}{N-1}\\\\x = r_n \\sin(\\phi_n) \\cos(\\theta_n)\\\\y = r_n \\cos(\\phi_n)\\\\z = r_n \\sin(\\phi_n) \\sin(\\theta_n)",
        desc: t('neural.mathSphDesc'),
      };
    case 'toroidal':
      return {
        title: t('neural.mathTorTitle'),
        formula: "x = (R + r_{\\text{tube}} \\cos(\\phi_n)) \\cos(\\theta_n)\\\\y = r_{\\text{tube}} \\sin(\\phi_n)\\\\z = (R + r_{\\text{tube}} \\cos(\\phi_n)) \\sin(\\theta_n)",
        desc: t('neural.mathTorDesc'),
      };
    case 'flat':
      return {
        title: t('neural.mathFltTitle'),
        formula: "x = r_n \\cos(\\theta_n)\\\\y = r_n \\sin(\\theta_n)\\\\z \\in [-25, 25]",
        desc: t('neural.mathFltDesc'),
      };
    case 'mobius':
      return {
        title: t('neural.mathMobTitle'),
        formula: "x = (R + v_n \\cos(\\theta_n / 2)) \\cos(\\theta_n)\\\\y = v_n \\sin(\\theta_n / 2)\\\\z = (R + v_n \\cos(\\theta_n / 2)) \\sin(\\theta_n)",
        desc: t('neural.mathMobDesc'),
      };
    case 'klein':
      return {
        title: t('neural.mathKleTitle'),
        formula: "x = (R + \\cos(\\frac{\\theta_n}{2})\\sin(v_n) - \\sin(\\frac{\\theta_n}{2})\\sin(2v_n))\\cos(\\theta_n)\\\\y = \\sin(\\frac{\\theta_n}{2})\\sin(v_n) + \\cos(\\frac{\\theta_n}{2})\\sin(2v_n)\\\\z = (R + \\cos(\\frac{\\theta_n}{2})\\sin(v_n) - \\sin(\\frac{\\theta_n}{2})\\sin(2v_n))\\sin(\\theta_n)",
        desc: t('neural.mathKleDesc'),
      };
    case 'lorenz':
      return {
        title: t('neural.mathLorTitle'),
        formula: "\\frac{dx}{dt} = \\sigma(y-x),\\ \\frac{dy}{dt} = x(\\rho-z)-y,\\ \\frac{dz}{dt} = xy-\\beta z\\\\(x_0, y_0, z_0) = (0.1, 0, 0)",
        desc: t('neural.mathLorDesc'),
      };
    case 'double_helix':
      return {
        title: t('neural.mathDhlTitle'),
        formula: "x_1 = R \\cos(\\theta_n),\\ y_1 = h_n \\cdot L,\\ z_1 = R \\sin(\\theta_n)\\\\x_2 = R \\cos(\\theta_n + \\pi),\\ y_2 = h_n \\cdot L,\\ z_2 = R \\sin(\\theta_n + \\pi)",
        desc: t('neural.mathDhlDesc'),
      };
    case 'trefoil':
      return {
        title: t('neural.mathTrfTitle'),
        formula: "x = R (\\sin(\\theta_n) + 2 \\sin(2\\theta_n))\\\\y = R (\\cos(\\theta_n) - 2 \\cos(2\\theta_n))\\\\z = -R \\sin(3\\theta_n)",
        desc: t('neural.mathTrfDesc'),
      };
    case 'rossler':
      return {
        title: t('neural.mathRosTitle'),
        formula: "\\frac{dx}{dt} = -y - z,\\ \\frac{dy}{dt} = x + a y,\\ \\frac{dz}{dt} = b + z(x - c)\\\\(x_0, y_0, z_0) = (0.1, 0.1, 0.1)",
        desc: t('neural.mathRosDesc'),
      };
    case 'dini':
      return {
        title: t('neural.mathDiniTitle'),
        formula: "x = a \\cos(u)\\sin(v)\\\\y = a \\sin(u)\\sin(v)\\\\z = a(\\cos(v) + \\ln\\tan(v/2)) + b u",
        desc: t('neural.mathDiniDesc'),
      };
    case 'seashell':
      return {
        title: t('neural.mathSeaTitle'),
        formula: "x = a e^{bu}(1+\\cos(v))\\cos(u)\\\\y = a e^{bu}(1+\\cos(v))\\sin(u)\\\\z = a e^{bu}\\sin(v) - H",
        desc: t('neural.mathSeaDesc'),
      };
    case 'torus_knot':
      return {
        title: t('neural.mathTknTitle'),
        formula: "r = R + r_0\\cos(8\\theta)\\\\x = r\\cos(3\\theta)\\\\y = r_0\\sin(8\\theta)\\\\z = r\\sin(3\\theta)",
        desc: t('neural.mathTknDesc'),
      };
    case 'borromean':
      return {
        title: t('neural.mathBorTitle'),
        formula: "R_1: (x,y) \\in \\text{ellipse},\\ z \\approx 0\\\\R_2: (y,z) \\in \\text{ellipse},\\ x \\approx 0\\\\R_3: (x,z) \\in \\text{ellipse},\\ y \\approx 0",
        desc: t('neural.mathBorDesc'),
      };
    case 'astroid':
      return {
        title: t('neural.mathAstTitle'),
        formula: "x = R \\cos^3(v)\\cos^3(u)\\\\y = R \\sin^3(v)\\\\z = R \\cos^3(v)\\sin^3(u)",
        desc: t('neural.mathAstDesc'),
      };
    case 'enneper':
      return {
        title: t('neural.mathEnnTitle'),
        formula: "x = scale \\cdot (u - \\frac{u^3}{3} + u v^2)\\\\y = scale \\cdot (v - \\frac{v^3}{3} + v u^2)\\\\z = scale \\cdot (u^2 - v^2)",
        desc: t('neural.mathEnnDesc'),
      };
    case 'saddle':
      return {
        title: t('neural.mathSadTitle'),
        formula: "z = \\frac{x^2 - y^2}{1.2 R}\\\\x = r_n \\cos(\\theta_n)\\\\y = r_n \\sin(\\theta_n)",
        desc: t('neural.mathSadDesc'),
      };
    case 'catenoid':
      return {
        title: t('neural.mathCatTitle'),
        formula: "x = c\\cosh(u)\\cos(v)\\\\y = u\\cdot L\\\\z = c\\cosh(u)\\sin(v)",
        desc: t('neural.mathCatDesc'),
      };
    case 'clifford':
      return {
        title: t('neural.mathClfTitle'),
        formula: "x = \\frac{R\\cos(u)}{2-\\cos(v)}\\\\y = \\frac{R\\sin(u)}{2-\\cos(v)}\\\\z = \\frac{R\\sin(v)}{2-\\cos(v)}",
        desc: t('neural.mathClfDesc'),
      };
    default:
      return {
        title: t('neural.mathCylTitle'),
        formula: "x = r_n \\cos(\\theta_n)\\\\y = h_n \\cdot L\\\\z = r_n \\sin(\\theta_n)",
        desc: t('neural.mathCylDesc'),
      };
  }
}
