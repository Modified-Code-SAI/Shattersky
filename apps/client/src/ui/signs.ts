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
  'bulwark',
  'breaker',
  'leaper',
  'phaser',
  'carrier',
  'flyer',
  'mender',
  'looter',
  'burst',
  'giant',
] as const;
export type RoleSign = (typeof ROLE_SIGNS)[number];

/** What each sign says, in words, for the card's tooltip. */
export const SIGN_MEANINGS: Record<RoleSign, string> = {
  swarm: 'Many small fighters, hand to hand',
  blade: 'Fights hand to hand',
  shot: 'Shoots from a distance',
  bulwark: 'Takes the blows for the others',
  breaker: 'Breaks walls',
  leaper: 'Jumps over walls',
  phaser: 'Slips through walls',
  carrier: 'Carries a squad inside',
  flyer: 'Flies over walls',
  mender: 'Mends its allies',
  looter: 'Runs for the stores and the loot',
  burst: 'Its shot bursts over everything around',
  giant: 'A giant that nothing pushes or throws',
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
  if (def.layer === 'air') return 'flyer';
  if (def.seeks === 'resources') return 'looter';
  if (def.attack.delivery.kind !== 'melee') {
    return (def.attack.splashRadiusMilli ?? 0) > 0 ? 'burst' : 'shot';
  }
  // What nothing can throw is in a class of its own. What is only hard to push holds the line.
  if (has('immuneToLaunch')) return 'giant';
  if (has('knockbackResist')) return 'bulwark';
  return def.squadSize >= SWARM ? 'swarm' : 'blade';
}
