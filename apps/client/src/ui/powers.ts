/**
 * The powers of the player's Paragon as cards. The raid deck shows them, and
 * so does the drawer while the Paragon defends the stronghold at home.
 *
 * Plain data, like the rest of the model. Whether a card is lit is never
 * worked out here: the simulation is asked, with `check`.
 */
import type { ParagonDef } from '@shattersky/data';
import type { PlayerView, RejectReason, UnitView, WorldView } from '@shattersky/protocol';
import { keyLabel, keysOf, type Bindings } from '../game/input/bindings.ts';
import { priceOf, secondsUntil, type Check, type PriceModel } from './economy.ts';

export interface PowerCardModel {
  readonly id: string;
  readonly name: string;
  readonly key: string;
  readonly selected: boolean;
  /** True when the game would take it right now. */
  readonly ready: boolean;
  /** Seconds until it is ready again. Zero when it is, or when it is locked. */
  readonly cooldown: number;
  /** Fraction of cooldown remaining (`0..1`), for rendering a smooth sweep bar. */
  readonly cooldownRatio?: number;
  /** How many are prepared, for an Invocation. Null for a Paragon power. */
  readonly count: number | null;
  /** What each use costs. Empty when it is free. */
  readonly price: readonly PriceModel[];
  /** The tier that unlocks it, while the player's tier is lower. Null once it is unlocked. */
  readonly lockedUntilTier: number | null;
}

/** Refusals that only mean the card still has to be aimed. Any other reason greys the card. */
const NEEDS_AIM: readonly RejectReason[] = [
  'malformed',
  'unknownTarget',
  'outsideLandingRing',
  'outsideBuildArea',
];

/** True when the game would take a command once it is aimed. */
export function wouldTake(reason: RejectReason | null): boolean {
  return reason === null || NEEDS_AIM.includes(reason);
}

/** The first key of an action, as shown on a card. Empty when it has none. */
export function keyOf(bindings: Bindings, action: string): string {
  const key = keysOf(bindings, action)[0];
  return key === undefined ? '' : keyLabel(key);
}

export interface PowerCardExtras {
  /** The place of the power in hand: 0, 1 or 2. Null when none is. */
  readonly inHand: number | null;
  readonly bindings: Bindings;
  readonly check: Check;
}

/**
 * The three powers of the player's Paragon as cards. `unit` is the Paragon
 * while it is alive on the island on screen, and undefined otherwise: then no
 * card is lit, since there is nobody there to use a power.
 */
export function paragonPowerCards(
  world: WorldView,
  def: ParagonDef,
  player: PlayerView,
  unit: UnitView | undefined,
  extras: PowerCardExtras,
): PowerCardModel[] {
  const readyTicks = player.paragon?.powerReadyTicks ?? [];
  return def.powers.map((power) => {
    const cooldown = secondsUntil(world, readyTicks[power.slot] ?? 0);
    const unlocked = power.unlockTier <= player.tier;
    const shownCooldown = unlocked ? cooldown : 0;
    const totalSeconds = power.cooldownMs / 1000;
    const cooldownRatio =
      shownCooldown > 0 && totalSeconds > 0 ? Math.min(1, shownCooldown / totalSeconds) : 0;
    // Asked as if aimed at the Paragon's own feet, which is always in range.
    const refusal = extras.check({
      type: 'useParagonPower',
      slot: power.slot,
      at: unit === undefined ? null : unit.pos,
      target: null,
    });
    return {
      id: power.id,
      name: power.name,
      key: keyOf(extras.bindings, `paragonPower${power.slot + 1}`),
      selected: extras.inHand === power.slot,
      ready: unit !== undefined && wouldTake(refusal),
      cooldown: shownCooldown,
      ...(cooldownRatio > 0 ? { cooldownRatio } : {}),
      count: null,
      price: priceOf(power.cost, player.resources),
      lockedUntilTier: unlocked ? null : power.unlockTier,
    };
  });
}
