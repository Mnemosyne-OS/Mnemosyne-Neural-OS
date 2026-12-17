// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * faceCreatePrompt — the prompt behind "Create a face" (doc 180 §11): the
 * person picks who the face is and describes it in their own words; the app
 * adds the framing a portrait needs to become a backdrop face (front view,
 * the whole neck, a plain grey ground, even light, 3:4). The model reads it
 * in English, whatever the screen's language; the person's own words are
 * passed as they wrote them.
 *
 * @module settings/faceCreatePrompt
 */

export const FACE_GENDERS = ['woman', 'man'] as const;
export const FACE_AGES = ['young', 'adult', 'mature', 'senior'] as const;
export const FACE_HAIR = ['short', 'long', 'curly', 'tied', 'shaved'] as const;

export interface FaceBrief {
  gender: (typeof FACE_GENDERS)[number];
  age: (typeof FACE_AGES)[number];
  hair: (typeof FACE_HAIR)[number];
  /** The person's own words, any language. */
  description: string;
}

/** The longest description passed on: a prompt, not an essay. */
export const MAX_DESCRIPTION = 400;

const AGE: Record<FaceBrief['age'], string> = {
  young: 'young adult, about 25 years old',
  adult: 'adult, about 35 years old',
  mature: 'middle-aged, about 50 years old',
  senior: 'elderly, about 70 years old',
};
const HAIR: Record<FaceBrief['hair'], string> = {
  short: 'short hair',
  long: 'long loose hair falling past the shoulders',
  curly: 'voluminous curly hair',
  tied: 'hair tied back',
  shaved: 'a shaved head',
};

/** The framing the photo-to-face reading needs; the description never overrides it. */
export const FACE_FRAMING = [
  'Strictly frontal view, head straight and level, looking directly into the camera.',
  'Neutral relaxed expression, mouth closed, both eyes fully open and clearly visible.',
  'Framed from a little above the top of the hair down to the shoulders, the whole neck visible, the face centred.',
  'Plain uniform light grey studio background, soft even frontal lighting, no shadow on the background.',
  'Nothing in front of the face: no glasses, no hands, no hat, no text, no watermark.',
  'Photorealistic, sharp focus, natural skin texture, portrait orientation 3:4.',
].join(' ');

/** The whole prompt sent to the image model. */
export function composeFacePrompt(b: FaceBrief): string {
  const who = `Studio portrait photograph of a ${b.gender}, ${AGE[b.age]}, with ${HAIR[b.hair]}.`;
  const own = b.description.trim().replace(/\s+/g, ' ').slice(0, MAX_DESCRIPTION);
  return [who, own ? `Details: ${own}.` : '', FACE_FRAMING].filter(Boolean).join(' ');
}

/** An image route as theia:imageRoutes describes it, reduced to what picking one needs. */
export interface RouteChoice { route: string; available: boolean; models: Array<{ id: string; method: string }> }

/**
 * The route and model a face is drawn with: Mnemo's credits first (the
 * measured price), then one's own Gemini key, then any route that can draw.
 * A "flash-image" model when the route has one: the faces were made with it.
 */
export function pickFaceRoute(routes: RouteChoice[]): { route: string; model?: { id: string; method: string } } | null {
  const usable = routes.filter(r => r.available);
  const ordered = [
    ...usable.filter(r => r.route === 'mnemo'),
    ...usable.filter(r => r.route === 'gemini'),
    ...usable.filter(r => r.route !== 'mnemo' && r.route !== 'gemini'),
  ];
  const r = ordered[0];
  if (!r) return null;
  const model = r.models.find(m => m.id.includes('flash-image')) ?? r.models[0];
  return model ? { route: r.route, model: { id: model.id, method: model.method } } : { route: r.route };
}
