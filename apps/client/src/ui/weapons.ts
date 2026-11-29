/**
 * What a defense's weapon does, in a few words: how far it reaches, whom it
 * can hit and what it does to them. The words come from the game data, so a
 * new defense or a change to the numbers needs nothing here.
 */
import type { AttackDef, StructureDef } from '@shattersky/data';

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
 * One line on a defense's weapon at a level, such as "Reach 6 tiles · ground
 * only · 18 damage every 0.6s". Null for a piece with no weapon.
 */
export function weaponLine(def: StructureDef, level: number): string | null {
  const weapon = def.weapon;
  // The Starheart's wave comes with Ascension IV, and before that it has none.
  if (weapon === undefined || level < (def.weaponFromLevel ?? 1)) return null;
  const far = plain(weapon.rangeMilli);
  const reach =
    weapon.minRangeMilli !== undefined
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

  return `${reach} · ${LAYERS[weapon.hits]} · ${effect}`;
}

/**
 * What the line drawn on the ground around a defense means, as a sentence.
 * Null for a piece with no weapon, and for a weapon that never turns, whose
 * wedge and arrow have their own words.
 */
export function reachNote(def: StructureDef, level = 1): string | null {
  const weapon = def.weapon;
  if (weapon === undefined || neverTurns(weapon) || level < (def.weaponFromLevel ?? 1)) return null;
  return weapon.minRangeMilli !== undefined
    ? 'The outer line is how far it reaches, and it cannot hit inside the inner line.'
    : 'The line around it is how far it reaches.';
}
