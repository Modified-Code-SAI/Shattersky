/**
 * The guide, shown in every match while it is switched on: a short list of
 * steps from the first Quarry to the first raid and the second tier, with the
 * one in hand said in a sentence or two.
 *
 * Every step is ticked off by what the match itself shows, never by a click
 * on the guide, so it cannot get out of step with the game. It reads only the
 * readable state, which is why it works the same against the computer and
 * with other people.
 */
import type { DataIndex } from '@shattersky/data';
import type { PlayerView, WorldView } from '@shattersky/protocol';

/** What the guide may read to tell whether a step is done. */
interface Seen {
  readonly world: WorldView;
  readonly data: DataIndex;
  readonly player: PlayerView;
}

interface Step {
  /** Stays the same for good: the browser tests name a step by it. */
  readonly id: string;
  /** What to do, in a few words. */
  readonly title: string;
  /** How, in a sentence or two. */
  how(seen: Seen): string;
  done(seen: Seen): boolean;
}

/** True when the seat has a building of a kind, finished or still going up. */
function has(seen: Seen, fits: (type: string) => boolean): boolean {
  return seen.world.structures.some(
    (structure) => structure.owner === seen.player.id && fits(structure.type),
  );
}

/** The raids the seat flew, finished ones included. */
function raidsOf(seen: Seen) {
  return seen.world.raids.filter((raid) => raid.attackers.includes(seen.player.id));
}

/** Squads the seat has in any state: ready, in training, or healing after a raid. */
function squadsOf(player: PlayerView): number {
  const ready = player.squads.reduce((sum, stock) => sum + stock.count, 0);
  return ready + player.training.length + player.healing.length;
}

/** The steps, in the order a first match goes. */
const STEPS: readonly Step[] = [
  {
    id: 'quarry',
    title: 'Build a Quarry',
    how: () =>
      'Skystone pays for buildings. Pick the Quarry in the drawer at the bottom, then click a free spot on your island.',
    done: (seen) => has(seen, (type) => type === 'quarry'),
  },
  {
    id: 'aetherWell',
    title: 'Build an Aether Well',
    how: () =>
      'Aether pays for squads. The Aether Well sits beside the Quarry in the drawer. Place it the same way.',
    done: (seen) => has(seen, (type) => type === 'aetherWell'),
  },
  {
    id: 'warHall',
    title: 'Build a War Hall',
    how: () =>
      'Squads are trained at a War Hall. Open the Army tab of the drawer, pick the War Hall and place it.',
    done: (seen) => has(seen, (type) => seen.data.structure(type)?.role === 'trainsSquads'),
  },
  {
    id: 'train',
    title: 'Train two squads',
    how: () =>
      'When the War Hall stands, click a troop in the Army list on the right. Each click trains one squad.',
    // A Warden who has raided already knows how an army is made.
    done: (seen) => squadsOf(seen.player) >= 2 || raidsOf(seen).length > 0,
  },
  {
    id: 'defense',
    title: 'Build a defense',
    how: () =>
      'Rivals will come for your stores. Open the Defenses tab, pick a Bolt Turret and place it near your Starheart.',
    done: (seen) => has(seen, (type) => seen.data.structure(type)?.category === 'defense'),
  },
  {
    id: 'raid',
    title: 'Send your skyship on a raid',
    how: (seen) =>
      seen.world.match.phase === 'founding'
        ? 'Raids open when Founding ends: the clock at the top counts down. Until then, build stores and train more squads.'
        : 'On the sky chart at the right, click Raid on a rival. Your skyship flies there with every squad that stands ready.',
    done: (seen) => raidsOf(seen).length > 0,
  },
  {
    id: 'land',
    title: 'Bring down a building',
    how: () =>
      'First you scout: look for the stores and the defenses. When the assault opens, pick a squad at the bottom and click the ground near the edge to land it.',
    done: (seen) => raidsOf(seen).some((raid) => raid.destroyed > 0),
  },
  {
    id: 'ascend',
    title: 'Raise your Starheart to tier II',
    how: () =>
      'Click your Starheart, the crystal at the heart of your island, and upgrade it. A new tier opens new buildings and troops.',
    done: (seen) => seen.player.tier >= 2,
  },
];

/** The ids of the steps, in order. */
export const GUIDE_STEPS: readonly string[] = STEPS.map((step) => step.id);

export interface GuideModel {
  /** Every step in order, with whether the match shows it done. */
  readonly steps: readonly {
    readonly id: string;
    readonly title: string;
    readonly done: boolean;
  }[];
  /** How many steps are done. */
  readonly done: number;
  /** The first step still to do. Null when every step is done. */
  readonly next: { readonly id: string; readonly title: string; readonly how: string } | null;
}

/** The guide for a seat, as the match stands. */
export function guideOf(world: WorldView, data: DataIndex, player: PlayerView): GuideModel {
  const seen: Seen = { world, data, player };
  const steps = STEPS.map((step) => ({ id: step.id, title: step.title, done: step.done(seen) }));
  const at = steps.findIndex((step) => !step.done);
  const step = at < 0 ? undefined : STEPS[at];
  return {
    steps,
    done: steps.filter((entry) => entry.done).length,
    next: step === undefined ? null : { id: step.id, title: step.title, how: step.how(seen) },
  };
}
