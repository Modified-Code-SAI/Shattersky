/**
 * What a defense's weapon does, in a few words: how far it reaches, whom it
 * can hit and what it does to them. The words come from the game data, so a
 * new defense or a change to the numbers needs nothing here.
 */
import type { AttackDef, StructureDef, TrapDef } from '@shattersky/data';
import { weaponOf } from '../game/modes.ts';
import { resourcesInWords } from './economy.ts';

/** Whom a weapon can hit. */
const LAYERS: Record<AttackDef['hits'], string> = {
  ground: 'ground only',
  air: 'air only',
  both: 'ground and air',
};

/** A count of tiles or of seconds from thousandths, with no needless zeros: 6, 4.5, 0.6. */
function plain(thousandths: number): string {
  return String(Math.round(thousandths / 100) / 10);
}

/** True for a weapon that never turns: a cone fixed to the way its structure faces. */
export function neverTurns(weapon: AttackDef): boolean {
  return weapon.delivery.kind === 'cone' && weapon.delivery.fixed === true;
}

/**
 * When a defense that is not always on guard wakes, in a few words. Null for
 * one that is: most defenses shoot whatever comes into reach.
 */
export function wakeWords(def: StructureDef): string | null {
  if (def.massWatch !== undefined) {
    return `wakes when raiders worth ${def.massWatch.wakeCapacity} army capacity stand on its island`;
  }
  if (def.ambush !== undefined) {
    return `hidden until a raider comes within ${plain(def.ambush.wakeRangeMilli)} tiles`;
  }
  return null;
}

/**
 * One line on a defense's weapon at a level, such as "Reach 6 tiles · ground
 * only · 18 damage every 0.6s", in the mode it is in for a defense with modes.
 * A defense that is not always on guard has a part that says when it wakes,
 * and one that burns its Warden's stores a part that says what a shot costs.
 * Null for a piece with no weapon.
 */
export function weaponLine(
  def: StructureDef,
  level: number,
  mode: string | null = null,
): string | null {
  const weapon = weaponOf(def, mode);
  // The Starheart's wave comes with Ascension IV, and before that it has none.
  if (weapon === undefined || level < (def.weaponFromLevel ?? 1)) return null;
  const far = plain(weapon.rangeMilli);
  const reach =
    // A weapon that watches the whole raid reaches anywhere on its island.
    def.massWatch !== undefined
      ? 'Reach the whole island'
      : weapon.minRangeMilli !== undefined
        ? `Reach ${plain(weapon.minRangeMilli)} to ${far} tiles`
        : neverTurns(weapon)
          ? `Reach ${far} tiles, the way it faces`
          : `Reach ${far} tiles`;

  const damage = def.levels[level - 1]?.damage ?? 0;
  const every = `every ${plain(weapon.cooldownMs)}s`;
  // Who else is hit beside the raider it aims at.
  const also =
    weapon.splashRadiusMilli !== undefined
      ? `, to all within ${plain(weapon.splashRadiusMilli)} tiles`
      : weapon.delivery.kind === 'cone'
        ? ', to all in its cone'
        : weapon.delivery.kind === 'chain'
          ? // Lightning that leaps from raider to raider, or a beam that splits from the first.
            `, and ${weapon.delivery.fork === true ? 'splits' : 'leaps'} to ${weapon.delivery.jumps} more`
          : '';
  const effect =
    damage > 0
      ? `${damage} damage ${every}${also}`
      : weapon.knockback !== undefined
        ? `throws raiders back ${every}`
        : `strikes ${every}`;

  const wakes = wakeWords(def);
  const cost = def.shotCost === undefined ? '' : resourcesInWords(def.shotCost);
  return [reach, LAYERS[weapon.hits], effect, wakes, cost === '' ? null : `${cost} a shot`]
    .filter((part) => part !== null)
    .join(' · ');
}

/** A distance in tiles from thousandths: "1 tile", "2.5 tiles". */
function tiles(thousandths: number): string {
  const count = plain(thousandths);
  return `${count} ${count === '1' ? 'tile' : 'tiles'}`;
}

/** What a trap does to the raiders it reaches when it goes off. */
function trapDoes(def: StructureDef, trap: TrapDef, level: number): string {
  const effect = trap.effect;
  const near = `all within ${tiles(trap.radiusMilli)}`;
  switch (effect.kind) {
    case 'blast': {
      const damage = def.levels[level - 1]?.damage ?? 0;
      return `${damage} damage to ${near}${effect.knockback === undefined ? '' : ', and throws them back'}`;
    }
    case 'launch':
      return `flings ${near} the way it faces`;
    case 'vortex':
      return `holds ${near} for ${plain(effect.holdMs)}s and draws them together`;
    case 'phantoms': {
      // Ghostly copies of a troop of the army, which fight for the island a while.
      const one = effect.count === 1;
      return `lets out ${effect.count} ${one ? 'phantom that fights' : 'phantoms that fight'} raiders for ${plain(effect.lifeMs)}s, then ${one ? 'fades' : 'fade'}`;
    }
  }
}

/**
 * One line on what a trap does when it goes off, such as "Hidden until a
 * raider comes within 1 tile · ground only · 60 damage to all within 1.5
 * tiles, and throws them back". The words come from the game data, as a
 * weapon's do. Null for a piece that is not a trap.
 */
export function trapLine(def: StructureDef, level: number): string | null {
  const trap = def.trap;
  if (trap === undefined) return null;
  return `Hidden until a raider comes within ${tiles(trap.triggerRadiusMilli)} · ${LAYERS[trap.hits]} · ${trapDoes(def, trap, level)}`;
}

/**
 * What a piece does to raiders at a level, in a few words: a defense's weapon,
 * or what a trap does when it goes off. Null for a piece that does neither.
 */
export function strikeLine(
  def: StructureDef,
  level: number,
  mode: string | null = null,
): string | null {
  return weaponLine(def, level, mode) ?? trapLine(def, level);
}

/**
 * What the line drawn on the ground around a defense means, as a sentence.
 * Null for a piece with no weapon, and for a weapon that never turns, whose
 * wedge and arrow have their own words.
 */
export function reachNote(def: StructureDef, level = 1, mode: string | null = null): string | null {
  const weapon = weaponOf(def, mode);
  if (weapon === undefined || neverTurns(weapon) || level < (def.weaponFromLevel ?? 1)) return null;
  // No line is drawn for it: the island is its reach.
  if (def.massWatch !== undefined) return 'It reaches anywhere on its island.';
  return weapon.minRangeMilli !== undefined
    ? 'The outer line is how far it reaches, and it cannot hit inside the inner line.'
    : 'The line around it is how far it reaches.';
}
