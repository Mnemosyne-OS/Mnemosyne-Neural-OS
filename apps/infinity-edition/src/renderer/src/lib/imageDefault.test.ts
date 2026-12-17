// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  IMAGE_DEFAULT_KEY, imagePromptFrom, isImageCreation, pickImageChoice, readImageDefault, writeImageDefault, type RouteRow,
} from './imageDefault';
import { DESK_PREF_KEYS } from './deskPrefs';

const rows: RouteRow[] = [
  { route: 'mnemo', available: true, models: [{ id: 'gemini-3.1-flash-lite-image' }] },
  { route: 'openai', available: false, reason: 'NO_API_KEY', models: [{ id: 'gpt-image-1' }] },
  { route: 'local', available: true, models: [{ id: 'sdxl-turbo' }, { id: 'nitrofusion2' }] },
];

describe('imagePromptFrom', () => {
  it.each([
    ['crée une image de chat', 'chat'],
    ['Crée une image d\'un chat roux', 'un chat roux'],
    ['dessine-moi un mouton', 'un mouton'],
    ['fais une illustration de la tour Eiffel.', 'la tour Eiffel'],
    ['génère une photo de château', 'château'],
    ['make a picture of a red fox', 'a red fox'],
    ['create an image of mountains', 'mountains'],
    ['genera una imagen de un perro', 'un perro'],
    ['peux-tu créer une image de forêt ?', 'forêt'],
  ])('%s → %s', (input, expected) => {
    expect(imagePromptFrom(input)).toBe(expected);
  });

  it('keeps the request when nothing is left after the lead words', () => {
    expect(imagePromptFrom('fais une image')).toBe('fais une image');
  });

  it.each([
    ['peux-tu me dessiner un chat', 'un chat'],
    ['je voudrais une image de chat', 'chat'],
    ['dibújame un perro', 'un perro'],
    ['tu me crées une image de forêt', 'forêt'],
  ])('%s → %s (polite and clitic forms)', (input, expected) => {
    expect(imagePromptFrom(input)).toBe(expected);
  });

  it('leaves a bare subject alone', () => {
    expect(imagePromptFrom('un dragon bleu sur une falaise')).toBe('un dragon bleu sur une falaise');
  });
});

describe('isImageCreation — only a NEW picture goes to the forge', () => {
  it.each([
    'crée une image de chat',
    'Irina, est-ce que tu peux me créer une image de forêt',
    'dessine-moi un mouton',
    'génère un logo pour ma boutique',
    'fais une illustration de la tour Eiffel',
    'make a picture of a red fox',
    'draw a castle',
    'genera una imagen de un perro',
    // Sentences the cold review measured as missed (2026-11-13).
    'dessine un paysage de montagne',
    'make a poster of a cat',
    'draw a book',
    'dessine une montre de luxe',
    'crée un logo pour mon site web',
    'génère un logo pour ma boutique en ligne',
    'draw a spider web',
    'draw an open door',
    'dessine un chat qui cherche une souris',
    'dessine une réserve naturelle',
    'créez-moi une image pour une publication Instagram',
    'je voudrais une image de chat',
    'tu me crées une image de forêt',
    'peux-tu me dessiner un chat',
    'I need a picture of a lighthouse',
    'dibújame un perro',
    'hazme una imagen de un gato',
    'zeichne eine Katze',
    'erstelle ein Bild von einem Hund',
    'desenha um gato',
    'нарисуй кота',
    '画一只猫',
    '生成一张猫的图片',
  ])('« %s » is a picture to draw', r => { expect(isImageCreation(r)).toBe(true); });

  it.each([
    'cherche une photo de Paris sur le web',
    "montre-moi l'image d'hier",
    'résume cette image',
    'fais-moi un résumé de cette image',
    "fais une recherche d'images de chats",
    'trouve des photos de vacances',
    'describe this picture',
    "ouvre le studio d'images",
    'crée une image et envoie-la à Paul',
    'crée une liste de courses',
    // Managing pictures the person already has (cold review, 2026-11-13).
    'fais le tri dans mes photos',
    'fais une copie de mes photos',
    'fais une sauvegarde de mes photos de vacances',
    'crée un dossier pour mes images',
    'crée un album avec mes photos de Bretagne',
    'fais un diaporama de mes photos',
    'crée une note avec cette image',
    'génère un PDF avec ces images',
    'fais la liste des images du dossier',
    'make a backup of my pictures',
    'make a folder for my pictures',
    'create a slideshow from my photos',
    'haz una copia de mis fotos',
    'draw a conclusion from my notes',
    'draw up a plan for the week',
    'illustrate the difference between RAG and fine-tuning',
    'affiche le cœur et fais-le tourner',
    'dessine un logo et publie-le',
  ])('« %s » stays with the agent', r => { expect(isImageCreation(r)).toBe(false); });
});

describe('pickImageChoice', () => {
  it('takes the saved door and model when both are still there', () => {
    expect(pickImageChoice(rows, { route: 'local', modelId: 'nitrofusion2' })).toEqual({ route: 'local', modelId: 'nitrofusion2' });
  });

  it('falls back to the saved door\'s first model when the saved model is gone', () => {
    expect(pickImageChoice(rows, { route: 'local', modelId: 'deleted' })).toEqual({ route: 'local', modelId: 'sdxl-turbo' });
  });

  it('never preselects a door that cannot draw', () => {
    expect(pickImageChoice(rows, { route: 'openai' })).toEqual({ route: 'mnemo', modelId: 'gemini-3.1-flash-lite-image' });
  });

  it('takes the first usable door without a saved default', () => {
    expect(pickImageChoice(rows, null)).toEqual({ route: 'mnemo', modelId: 'gemini-3.1-flash-lite-image' });
  });

  it('is null when no door can draw', () => {
    expect(pickImageChoice([{ route: 'openai', available: false, models: [] }], null)).toBeNull();
  });
});

describe('the saved default', () => {
  beforeEach(() => { window.localStorage.removeItem(IMAGE_DEFAULT_KEY); });

  it('reads back what was written', () => {
    expect(writeImageDefault({ route: 'local', modelId: 'nitrofusion2' })).toBe(true);
    expect(readImageDefault()).toEqual({ route: 'local', modelId: 'nitrofusion2' });
  });

  it('reads nothing from a torn or unknown value', () => {
    window.localStorage.setItem(IMAGE_DEFAULT_KEY, '{oops');
    expect(readImageDefault()).toBeNull();
    window.localStorage.setItem(IMAGE_DEFAULT_KEY, JSON.stringify({ route: 'dall-e' }));
    expect(readImageDefault()).toBeNull();
  });

  it('is carried by the layout file on disk, so a wiped storage keeps it', () => {
    expect(DESK_PREF_KEYS).toContain(IMAGE_DEFAULT_KEY);
  });
});
