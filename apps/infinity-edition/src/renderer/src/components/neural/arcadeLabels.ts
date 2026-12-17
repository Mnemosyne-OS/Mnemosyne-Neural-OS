// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * arcadeLabels — every word the arcade puts on screen, translated once for the
 * map (NeuralGraph memoises it on `t`). The numbers inside come from the rules
 * (arcadeSpines), never typed twice.
 */
import type { ArcadeLabels } from './arcadeGame';
import { LIFE_EVERY, BOMB_EVERY, WEAPON_POINTS, SHIELD_MS, MALUS_POINTS } from './arcadeSpines';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** The arcade's words in the current language. */
export function arcadeLabelsFor(t: Translate): ArcadeLabels {
  return {
  score: t('neural.arcadeScore'), best: t('neural.arcadeBest'), over: t('neural.arcadeOver'),
  newBest: t('neural.arcadeNewBest'), again: t('neural.arcadeAgain'), ready: t('neural.arcadeReady'),
  down: t('neural.arcadeDown'), chain: t('neural.arcadeChain'),
  weapon: {
    base: t('neural.arcadeWeapon_base'), spread: t('neural.arcadeWeapon_spread'),
    rapid: t('neural.arcadeWeapon_rapid'), laser: t('neural.arcadeWeapon_laser'),
  },
  pickup: {
    spread: t('neural.arcadeWeapon_spread'), rapid: t('neural.arcadeWeapon_rapid'),
    laser: t('neural.arcadeWeapon_laser'), bomb: t('neural.arcadePickup_bomb'),
    shield: t('neural.arcadePickup_shield'), drone: t('neural.arcadePickup_drone'),
    orb: t('neural.arcadePickup_orb'), homing: t('neural.arcadePickup_homing'),
  },
  wave: t('neural.arcadeWave'), enemies: t('neural.arcadeEnemies'), stars: t('neural.arcadeStars'),
  accuracy: t('neural.arcadeAccuracy'), time: t('neural.arcadeTime'), maxCombo: t('neural.arcadeMaxCombo'),
  legend: t('neural.arcadeLegend'),
  boss: t('neural.arcadeBoss'),
  bossNames: {
    hydra: t('neural.arcadeBoss_hydra'), spiral: t('neural.arcadeBoss_spiral'), warden: t('neural.arcadeBoss_warden'),
    hive: t('neural.arcadeBoss_hive'), lancer: t('neural.arcadeBoss_lancer'),
  },
  newEnemy: t('neural.arcadeNewEnemy'),
  enemyNames: {
    weaver: t('neural.arcadeEnemy_weaver'), tank: t('neural.arcadeEnemy_tank'), splitter: t('neural.arcadeEnemy_splitter'),
    sniper: t('neural.arcadeEnemy_sniper'), layer: t('neural.arcadeEnemy_layer'),
  },
  addonLost: t('neural.arcadeAddonLost'),
  embedWait: t('neural.arcadeEmbedWait'),
  enraged: t('neural.arcadeEnraged'),
  hull: t('neural.arcadeHull'),
  end: {
    over: t('neural.arcadeOver'), down: t('neural.arcadeDown'), newBest: t('neural.arcadeNewBest'),
    again: t('neural.arcadeAgain'), total: t('neural.arcadeTotal'), enterName: t('neural.arcadeEnterName'),
    entryHint: t('neural.arcadeEntryHint'), table: t('neural.arcadeTable'),
    tally: {
      lives: t('neural.arcadeTallyLives'), accuracy: t('neural.arcadeAccuracy'),
      chain: t('neural.arcadeTallyChain'), level: t('neural.arcadeTallyLevel'),
    },
    ship: {
      dart: t('neural.arcadeShip_dart'), saucer: t('neural.arcadeShip_saucer'), hornet: t('neural.arcadeShip_hornet'),
    },
  },
  // The colour table (arcadeSpines): the numbers come from the rules, never typed twice.
  spine: {
    life: t('neural.arcadeSpine_life', { n: LIFE_EVERY }),
    weapon: t('neural.arcadeSpine_weapon', { n: WEAPON_POINTS }),
    double: t('neural.arcadeSpine_double'),
    bomb: t('neural.arcadeSpine_bomb', { n: BOMB_EVERY }),
    shield: t('neural.arcadeSpine_shield', { n: SHIELD_MS / 1000 }),
    malus: t('neural.arcadeSpine_malus', { n: MALUS_POINTS }),
  },
  spineWords: {
    life: t('neural.arcadePickup_shield'), bomb: t('neural.arcadePickup_bomb'),
    double: t('neural.arcadeBonus_double'), shield: t('neural.arcadeBonus_shield'),
    malus: t('neural.arcadeBonus_malus', { n: MALUS_POINTS }),
    weapon: {
      base: t('neural.arcadeWeapon_base'), spread: t('neural.arcadeWeapon_spread'),
      rapid: t('neural.arcadeWeapon_rapid'), laser: t('neural.arcadeWeapon_laser'),
    },
  },
  };
}
