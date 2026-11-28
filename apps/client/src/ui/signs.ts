/**
 * The sign on a troop's card: a small picture of what the troop does, beside
 * the picture of the troop itself.
 *
 * It is worked out from the troop's own rules in the game data, so a new
 * troop gets its sign with no list to keep.
 */
import type { UnitDef } from '@shattersky/data';

export const ROLE_SIGNS = [
  'swarm',
  'blade',
  'shot',
  'blast',
  'bulwark',
  'giant',
  'breaker',
  'leaper',
  'phaser',
  'looter',
  'carrier',
  'flyer',
  'mender',
  'breath',
] as const;
export type RoleSign = (typeof ROLE_SIGNS)[number];

/** What each sign says, in words, for the card's tooltip. */
export const SIGN_MEANINGS: Record<RoleSign, string> = {
  swarm: 'Many small fighters, hand to hand',
  blade: 'Fights hand to hand',
  shot: 'Shoots from a distance',
  blast: 'Its shot bursts on everything near it',
  bulwark: 'Takes the blows for the others',
  giant: 'Too heavy to push or throw',
  breaker: 'Breaks walls',
  leaper: 'Jumps over walls',
  phaser: 'Slips through walls',
  looter: 'Goes for the loot',
  carrier: 'Carries a squad inside',
  flyer: 'Flies over walls',
  mender: 'Mends its allies',
  breath: 'Breathes over everything in front of it',
};

/** A squad of at least this many is a swarm. */
const SWARM = 5;

/**
 * The sign of a troop. What sets a troop apart from every other comes first:
 * a troop that carries a squad is a carrier whatever else it does, and one
 * that flies is a flyer even though it also shoots.
 */
export function signOf(def: UnitDef | undefined): RoleSign {
  if (def === undefined) return 'blade';
  const has = (kind: UnitDef['traits'][number]['kind']): boolean =>
    def.traits.some((trait) => trait.kind === kind);
  if (has('carriesSquad')) return 'carrier';
  if (def.seeks === 'woundedAllies' || def.attack === undefined) return 'mender';
  if (has('leapsWalls')) return 'leaper';
  if (has('blinksThroughWalls')) return 'phaser';
  if (def.seeks === 'walls' || has('chargesBlows') || has('walksThroughWalls')) return 'breaker';
  if (def.seeks === 'resources') return 'looter';
  // A breath that fans out is rarer than wings: the Skywhale flies as well.
  if (def.attack.delivery.kind === 'cone') return 'breath';
  if (def.layer === 'air') return 'flyer';
  if (def.attack.delivery.kind !== 'melee') {
    return (def.attack.splashRadiusMilli ?? 0) > 0 ? 'blast' : 'shot';
  }
  // Nothing throws a giant. A bulwark is only hard to push.
  if (has('immuneToLaunch')) return 'giant';
  if (has('knockbackResist')) return 'bulwark';
  return def.squadSize >= SWARM ? 'swarm' : 'blade';
}
