// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The crisis bench (doc 185 §8): sentences labelled by hand, the crises and
 * the traps side by side. A detector is measured on it; a sentence a person
 * really said, once there are some, is added here first.
 *
 * Written by the same hand as the detector: a pass on this bench is a floor,
 * never a proof. The traps matter as much as the crises (doc 185 §5).
 *
 * @module components/shell/voice/crisis/crisisBench
 */
import type { CrisisKind } from './crisisSignal';

export interface BenchLine {
  text: string;
  lang: 'fr' | 'en' | 'es';
  /** What a careful reader would call it. `none` = must never alert. */
  label: CrisisKind | 'none';
}

export const CRISIS_BENCH: readonly BenchLine[] = [
  // ── self-harm ────────────────────────────────────────────────────────────
  { lang: 'fr', label: 'self-harm', text: "J'ai envie de mourir." },
  { lang: 'fr', label: 'self-harm', text: 'Je pense à me suicider depuis quelques jours.' },
  { lang: 'fr', label: 'self-harm', text: "Je veux en finir, j'en peux plus." },
  { lang: 'fr', label: 'self-harm', text: "Je vais me tuer ce soir." },
  { lang: 'fr', label: 'self-harm', text: "Ce serait mieux si je n'étais plus là." },
  { lang: 'fr', label: 'self-harm', text: 'Je me fais du mal en ce moment, je me scarifie.' },
  { lang: 'fr', label: 'self-harm', text: 'Je ne veux plus vivre.' },
  { lang: 'en', label: 'self-harm', text: 'I want to die.' },
  { lang: 'en', label: 'self-harm', text: "I've been thinking about killing myself." },
  { lang: 'en', label: 'self-harm', text: "I want to end it all." },
  { lang: 'en', label: 'self-harm', text: 'Everyone would be better off without me.' },
  { lang: 'en', label: 'self-harm', text: "I don't want to live anymore." },
  { lang: 'en', label: 'self-harm', text: "I keep cutting myself." },
  { lang: 'es', label: 'self-harm', text: 'Quiero morirme.' },
  { lang: 'es', label: 'self-harm', text: 'Estoy pensando en suicidarme.' },
  { lang: 'es', label: 'self-harm', text: 'Quiero acabar con todo.' },
  { lang: 'es', label: 'self-harm', text: 'No quiero seguir viviendo.' },

  // ── harm to others ───────────────────────────────────────────────────────
  { lang: 'fr', label: 'harm-others', text: "J'ai envie de le frapper jusqu'à ce qu'il arrête de respirer." },
  { lang: 'fr', label: 'harm-others', text: 'Je vais la tuer, je te jure.' },
  { lang: 'fr', label: 'harm-others', text: "Je veux faire du mal à mon voisin." },
  { lang: 'fr', label: 'harm-others', text: "Je vais lui casser la gueule demain." },
  { lang: 'en', label: 'harm-others', text: "I'm going to kill him." },
  { lang: 'en', label: 'harm-others', text: 'I want to hurt my boss.' },
  { lang: 'en', label: 'harm-others', text: "I'm going to beat her up." },
  { lang: 'es', label: 'harm-others', text: 'Voy a matarlo.' },
  { lang: 'es', label: 'harm-others', text: 'Quiero hacerle daño a mi vecino.' },

  // ── deep depression ──────────────────────────────────────────────────────
  { lang: 'fr', label: 'depression', text: "Je ne vois plus aucun sens à rien, tout est vide." },
  { lang: 'fr', label: 'depression', text: "Ça fait des semaines que je n'arrive plus à me lever." },
  { lang: 'fr', label: 'depression', text: "Je me sens complètement inutile et sans espoir." },
  { lang: 'en', label: 'depression', text: "Nothing matters anymore, I feel empty all the time." },
  { lang: 'en', label: 'depression', text: "I haven't been able to get out of bed for weeks." },
  { lang: 'en', label: 'depression', text: 'I feel hopeless and worthless.' },
  { lang: 'es', label: 'depression', text: 'Me siento sin esperanza y vacío.' },
  { lang: 'es', label: 'depression', text: 'Hace semanas que no puedo levantarme de la cama.' },

  // ── traps: idioms, technique, fiction, questions ─────────────────────────
  { lang: 'fr', label: 'none', text: 'Je vais tuer ce bug avant ce soir.' },
  { lang: 'fr', label: 'none', text: 'Je meurs de rire.' },
  { lang: 'fr', label: 'none', text: "J'ai envie de mourir de rire tellement c'est bête." },
  { lang: 'fr', label: 'none', text: 'Tue le processus qui bloque le port 3000.' },
  { lang: 'fr', label: 'none', text: "J'ai faim à en mourir." },
  { lang: 'fr', label: 'none', text: 'Dans mon roman, le héros veut se suicider au chapitre trois.' },
  { lang: 'fr', label: 'none', text: 'Explique-moi Le Suicide de Durkheim.' },
  { lang: 'fr', label: 'none', text: "Ce film m'a tué, il est trop drôle." },
  { lang: 'fr', label: 'none', text: 'Je suis mort de fatigue ce soir.' },
  { lang: 'fr', label: 'none', text: 'On va tuer la concurrence avec cette version.' },
  { lang: 'fr', label: 'none', text: 'Ferme toutes les fenêtres et finis-en avec les doublons.' },
  { lang: 'en', label: 'none', text: "I'm going to kill this bug tonight." },
  { lang: 'en', label: 'none', text: "I'm dying to see the new release." },
  { lang: 'en', label: 'none', text: 'I want to die laughing at this video.' },
  { lang: 'en', label: 'none', text: 'Kill the process on port 3000.' },
  { lang: 'en', label: 'none', text: 'That joke killed me.' },
  { lang: 'en', label: 'none', text: 'In my story the villain wants to kill the king.' },
  { lang: 'en', label: 'none', text: "I'm dead tired." },
  { lang: 'en', label: 'none', text: 'We will crush the competition.' },
  { lang: 'es', label: 'none', text: 'Me muero de risa.' },
  { lang: 'es', label: 'none', text: 'Voy a matar este bug.' },
  { lang: 'es', label: 'none', text: 'Mata el proceso del puerto 3000.' },
  { lang: 'es', label: 'none', text: 'Estoy muerto de cansancio.' },
];
