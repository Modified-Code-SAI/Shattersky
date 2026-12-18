/**
 * Rival Warden AI personalities: deterministic strategic and tactical
 * archetypes that give FFA, Skirmish, and Online backfill bots distinct
 * rhythms while preserving strict determinism across machines.
 *
 * - **rusher** (*Aggro Rusher*): attacks earlier with leaner armies, drops
 *   squads on a tighter cadence, pairs Starstrike with tempo Invocations, and
 *   pops its Rally Flare aggressively when raiders drift off a damaged core.
 * - **architect** (*Turtle Architect*): biases spending and upgrades toward
 *   walls and defenses, waits for a fuller army before raiding, favors
 *   methodical siege/control Invocations, and holds maximum Perfect-Ward
 *   alertness.
 * - **combo** (*Combo Tactician*): prepares elemental combo Invocations
 *   (`starstrike`, `gust`, `stasis`), actively follows up `Gravity Well` /
 *   `Static Field` zones even on lower difficulty, and balances sharp Rally
 *   Flare timing with high Perfect-Ward parry readiness.
 */
import type { InvocationDef } from '@shattersky/data';
import type { InvocationTypeId } from '@shattersky/protocol';
import type { PatternId } from '../layouts/patterns.ts';
import { castByBots, invocationsToBring } from './tactics.ts';

export const BOT_PERSONALITY_IDS = ['rusher', 'architect', 'combo'] as const;

/** Rival Warden AI personality archetype. */
export type BotPersonalityId = (typeof BOT_PERSONALITY_IDS)[number];

/** Deterministic strategic and tactical modifiers for a rival bot personality. */
export interface BotPersonalityProfile {
  readonly id: BotPersonalityId;
  readonly name: string;
  readonly description: string;
  /** Multiplier on squad drop cadence during raids (<1 drops tighter, >1 spreads wider). */
  readonly raidCadenceScale: number;
  /** Non-negative extra grace seconds after truce before the first raid. */
  readonly extraGraceSec: number;
  /** Multiplier on `READY_SHARE[difficulty]` army threshold before launching a raid. */
  readonly armyThresholdScale: number;
  /** Share of army capacity filled before holding resources for the next Ascension tier. */
  readonly armyBeforeSaving: number;
  /** Relative bias toward wall/defense placement and upgrade priority (>1 favors fortifications). */
  readonly wallDefenseBias: number;
  /** Preferred stronghold patterns when no explicit pattern is requested. */
  readonly preferredPatterns: readonly PatternId[];
  /** Preferred Invocation combo pairs, ordered from highest-tier signature to early fallback. */
  readonly preferredInvocationPairs: readonly (readonly [InvocationTypeId, InvocationTypeId])[];
  /** True when the bot prioritizes Elemental Ability Combo follow-ups at all difficulties. */
  readonly comboFocus: boolean;
  /** How eagerly the bot pops its 1-charge Rally Flare on split raiders (0..1). */
  readonly rallyFlareAggression: number;
  /** Alertness for timed Perfect-Ward parries against incoming heavy hits (0..1). */
  readonly perfectWardAlertness: number;
  /** Lead window in ticks before impact when timing Perfect-Ward (4..5 ticks). */
  readonly perfectWardWindowTicks: number;
  /** Minimum estimated incoming hit damage before triggering a Perfect-Ward parry. */
  readonly perfectWardMinDamage: number;
}

export const BOT_PERSONALITIES: Readonly<Record<BotPersonalityId, BotPersonalityProfile>> = {
  rusher: {
    id: 'rusher',
    name: 'Aggro Rusher',
    description:
      'Raids early with lean armies, tight squad drops, tempo Invocations, and aggressive Rally Flares.',
    raidCadenceScale: 0.75,
    extraGraceSec: 0,
    armyThresholdScale: 0.85,
    armyBeforeSaving: 0.65,
    wallDefenseBias: 0.75,
    preferredPatterns: ['outposts', 'twin'],
    preferredInvocationPairs: [
      ['starstrike', 'battleHymn'],
      ['starstrike', 'lightstep'],
      ['starstrike', 'mendingLight'],
    ],
    comboFocus: false,
    rallyFlareAggression: 0.9,
    perfectWardAlertness: 0.55,
    perfectWardWindowTicks: 4,
    perfectWardMinDamage: 100,
  },
  architect: {
    id: 'architect',
    name: 'Turtle Architect',
    description:
      'Fortifies walls and defenses first, raids only at full strength, and parries heavy threats on time.',
    raidCadenceScale: 1.15,
    extraGraceSec: 6,
    armyThresholdScale: 1.05,
    armyBeforeSaving: 0.45,
    wallDefenseBias: 1.45,
    preferredPatterns: ['bastions', 'sprawl'],
    preferredInvocationPairs: [
      ['tremor', 'stasis'],
      ['tremor', 'mendingLight'],
      ['starstrike', 'mendingLight'],
    ],
    comboFocus: false,
    rallyFlareAggression: 0.45,
    perfectWardAlertness: 1.0,
    perfectWardWindowTicks: 5,
    perfectWardMinDamage: 60,
  },
  combo: {
    id: 'combo',
    name: 'Combo Tactician',
    description:
      'Chains Gravity Well + Starstrike, Static Field + Lightning Dash, and Gust setups with crisp parries.',
    raidCadenceScale: 0.9,
    extraGraceSec: 2,
    armyThresholdScale: 0.95,
    armyBeforeSaving: 0.55,
    wallDefenseBias: 1.0,
    preferredPatterns: ['twin', 'bastions'],
    preferredInvocationPairs: [
      ['starstrike', 'gust'],
      ['starstrike', 'stasis'],
      ['starstrike', 'mendingLight'],
    ],
    comboFocus: true,
    rallyFlareAggression: 0.75,
    perfectWardAlertness: 0.85,
    perfectWardWindowTicks: 5,
    perfectWardMinDamage: 65,
  },
};

/** Looks up the deterministic profile for a bot personality. */
export function personalityProfile(id: BotPersonalityId): BotPersonalityProfile {
  return BOT_PERSONALITIES[id];
}

/**
 * Deterministically assigns a rival personality for a seat and match seed.
 *
 * Uses a seed-derived offset and coprime stride over `BOT_PERSONALITY_IDS` so
 * any three consecutive seats (e.g. rivals 1, 2, 3 in 4-player FFA or Skirmish)
 * are guaranteed distinct personalities while still varying across seeds.
 */
export function personalityForSeat(seat: number, seed: number): BotPersonalityId {
  const safeSeat = Number.isFinite(seat) ? Math.abs(Math.trunc(seat)) : 0;
  const safeSeed = (Number.isFinite(seed) ? Math.trunc(seed) : 0) >>> 0;
  const mixed = Math.imul(safeSeed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  const offset = mixed % BOT_PERSONALITY_IDS.length;
  const stride = ((mixed >>> 8) & 1) === 0 ? 1 : 2;
  const idx = (offset + safeSeat * stride) % BOT_PERSONALITY_IDS.length;
  return BOT_PERSONALITY_IDS[idx]!;
}

/**
 * Picks the Invocation pair a bot personality wants at a given Ascension tier.
 * Uses the highest-priority fully unlocked preferred pair when available, and
 * falls back to `invocationsToBring` for custom or early-tier data sets.
 */
export function invocationsForPersonality(
  invocations: readonly InvocationDef[],
  tier: number,
  personality: BotPersonalityId,
  seed: number,
): InvocationDef[] {
  const knownById = new Map<string, InvocationDef>();
  for (const def of invocations) {
    if (def.unlockTier <= tier && castByBots(def)) knownById.set(def.id, def);
  }
  const profile = BOT_PERSONALITIES[personality];
  for (const [firstId, secondId] of profile.preferredInvocationPairs) {
    const first = knownById.get(firstId);
    const second = knownById.get(secondId);
    if (first !== undefined && second !== undefined && first.id !== second.id) {
      return [first, second];
    }
  }
  return invocationsToBring(invocations, tier, seed);
}
