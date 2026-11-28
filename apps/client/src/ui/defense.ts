/**
 * What the interface shows while the player's own stronghold is raided: how
 * the raid is going, and the three Warden powers as cards.
 *
 * Like the rest of the model this is plain data and arithmetic. Whether a
 * card is lit is never worked out here: the simulation is asked, with `check`.
 */
import type { DataIndex, WardenPowerDef } from '@shattersky/data';
import type { PlayerView, WorldView } from '@shattersky/protocol';
import { type Bindings, keyLabel, keysOf } from '../game/input/bindings.ts';
import { raidOn, wardenProbe, wardenRefusal, wardenWait } from '../game/tools/warden.ts';
import { priceOf, secondsUntil, type Check, type PriceModel } from './economy.ts';

/** One Warden power, as a card. */
export interface WardenCardModel {
  readonly id: string;
  readonly name: string;
  /** What it does, as one sentence with the game data's own numbers. */
  readonly does: string;
  /** The key that takes it in hand. Empty when it has none. */
  readonly key: string;
  /** What each use costs. */
  readonly price: readonly PriceModel[];
  /** Seconds until it is ready again. Zero when it is. */
  readonly cooldown: number;
  /** True when the game would take it right now, once it is aimed. */
  readonly ready: boolean;
  /** Why it is not ready, as a sentence. Null when it is. */
  readonly blocked: string | null;
  /** True while it is in hand, waiting to be aimed. */
  readonly selected: boolean;
}

/** The raid on the player's own stronghold, and what they can do about it. */
export interface DefenseModel {
  /** The rival is looking the stronghold over, or its squads may land. */
  readonly phase: 'scout' | 'assault';
  /** Seconds left in that phase. */
  readonly secondsLeft: number;
  readonly destroyed: number;
  readonly destructible: number;
  readonly powers: readonly WardenCardModel[];
  /** One line telling the Warden what to do next. */
  readonly hint: string;
}

export interface DefenseExtras {
  /** The power in hand. Null when there is none. */
  readonly power: string | null;
  readonly bindings: Bindings;
  readonly check: Check;
}

/** Milliseconds as seconds in words: "4 seconds", "1.5 seconds", "1 second". */
function seconds(milliseconds: number): string {
  const whole = milliseconds % 1000 === 0;
  const count = whole ? String(milliseconds / 1000) : (milliseconds / 1000).toFixed(1);
  return `${count} ${milliseconds === 1000 ? 'second' : 'seconds'}`;
}

/** What a power does, said with the numbers its rule reads from the game data. */
export function wardenDoes(def: WardenPowerDef): string {
  switch (def.behaviour) {
    case 'mend': {
      const percent = Math.round((def.params.repairPermille ?? 0) / 10);
      return `Repairs one building by ${percent}% over ${seconds(def.durationMs ?? 0)}.`;
    }
    case 'ward':
      return `One building cannot be harmed for ${seconds(def.durationMs ?? 0)}.`;
    case 'thunderclap':
      return `Stuns raiders in a small circle for ${seconds(def.params.stunMs ?? 0)}.`;
    default:
      return '';
  }
}

/** Said on a card for buildings when the Warden has none left standing. */
export const NOTHING_STANDS = 'None of your buildings is standing.';

function defenseHint(phase: DefenseModel['phase'], armed: WardenPowerDef | undefined): string {
  if (armed !== undefined) {
    return armed.targeting === 'structure'
      ? `Click one of your buildings to use ${armed.name} on it. Right click puts it away.`
      : `Click where ${armed.name} should strike. Right click puts it away.`;
  }
  return phase === 'scout'
    ? 'A rival is scouting your stronghold. Your Warden powers are for the assault that follows.'
    : 'Your stronghold is under raid. Pick a Warden power, then click where to use it.';
}

/**
 * The defense of a seat's own stronghold. Null while it is at peace, when the
 * build drawer is shown instead.
 */
export function defenseOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  extras: DefenseExtras,
): DefenseModel | null {
  const raid = raidOn(world, player.id);
  if (raid === undefined || raid.phase === 'ended') return null;

  const powers = data.data.wardenPowers.map((def, place): WardenCardModel => {
    const probe = wardenProbe(world, def, player.id);
    const reason = probe === null ? null : extras.check(probe);
    const blocked =
      probe === null
        ? NOTHING_STANDS
        : reason === null
          ? null
          : wardenRefusal(world, data, player, def, reason);
    const key = keysOf(extras.bindings, `wardenPower${place + 1}`)[0];
    return {
      id: def.id,
      name: def.name,
      does: wardenDoes(def),
      key: key === undefined ? '' : keyLabel(key),
      price: priceOf(def.cost, player.resources),
      cooldown: wardenWait(world, data, player, def.id),
      ready: blocked === null,
      blocked,
      selected: extras.power === def.id,
    };
  });

  const armed = data.data.wardenPowers.find((def) => def.id === extras.power);
  return {
    phase: raid.phase,
    secondsLeft: secondsUntil(world, raid.phaseEndsTick),
    destroyed: raid.destroyed,
    destructible: raid.destructible,
    powers,
    hint: defenseHint(raid.phase, armed),
  };
}

/**
 * The call home: shown at the edge of the screen while the player looks at
 * another island and their own stronghold is raided.
 */
export interface HomeCallModel {
  readonly phase: 'scout' | 'assault';
  /** What is happening at home, in a few words. */
  readonly title: string;
  /** Seconds left in that phase of the raid. */
  readonly secondsLeft: number;
  readonly destroyed: number;
  readonly destructible: number;
  /** The key that brings the player home. Empty when it has none. */
  readonly key: string;
}

const CALL_TITLES: Record<HomeCallModel['phase'], string> = {
  scout: 'A rival is scouting your stronghold',
  assault: 'Your stronghold is under raid',
};

/** The call home for a seat that is looking elsewhere. Null while its stronghold is at peace. */
export function homeCallOf(
  world: WorldView,
  player: PlayerView,
  bindings: Bindings,
): HomeCallModel | null {
  const raid = raidOn(world, player.id);
  if (raid === undefined || raid.phase === 'ended') return null;
  const key = keysOf(bindings, 'jumpToAlert')[0];
  return {
    phase: raid.phase,
    title: CALL_TITLES[raid.phase],
    secondsLeft: secondsUntil(world, raid.phaseEndsTick),
    destroyed: raid.destroyed,
    destructible: raid.destructible,
    key: key === undefined ? '' : keyLabel(key),
  };
}
