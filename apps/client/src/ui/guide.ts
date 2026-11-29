/**
 * The guide, shown in every match while it is switched on: what to do now,
 * in a sentence or two of plain words.
 *
 * It has two parts. The first steps of a match run from the first Quarry to
 * the first raid and the second tier, one at a time, with a dot for each.
 * Once they are done the guide keeps going: it says when to train troops,
 * what to build, when the army is ready to attack, and when to raise the
 * Starheart. Whatever the part, a raid comes first: one on the player's own
 * stronghold, which they should defend, and one of their own, where they
 * land their squads.
 *
 * Every step is ticked off by what the match itself shows, never by a click
 * on the guide, so it cannot get out of step with the game. It reads only the
 * readable state, and asks the simulation (`check`) whether a command would
 * be taken, which is why it works the same against the computer and with
 * other people.
 */
import type { DataIndex, StructureDef } from '@shattersky/data';
import type { PlayerView, RaidView, WorldView } from '@shattersky/protocol';
import { DRAWER_TABS, buildDrawer, tabOf } from '../game/tools/build-tool.ts';
import {
  counterAdvice,
  flies,
  islandLook,
  mixAdvice,
  readyTroops,
  unlockedTroops,
  type Advice,
} from './advice.ts';
import { buildLaunch, placeCostOf, secondsUntil, upgradeOf, type Check } from './economy.ts';
import { clock, roman } from './format.ts';
import { seatName, type SeatNames } from './names.ts';

/** Where the player is looking: their own stronghold, a raid of theirs, or a partner's. */
export type GuideView = 'home' | 'raid' | 'aid';

export interface GuideExtras {
  readonly check: Check;
  readonly view: GuideView;
  /** The Wardens' names, in a match with other people. */
  readonly names: SeatNames;
}

/** What the guide may read to tell whether a step is done, and what to say. */
interface Seen extends GuideExtras {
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
  /** The piece the step asks the player to pick in the drawer. */
  readonly piece?: string;
}

/** What the guide says now. */
export interface GuideTip {
  /** Stays the same for good: the browser tests name a tip by it. */
  readonly id: string;
  readonly title: string;
  readonly how: string;
  /** True when it cannot wait: a raid on the player's stronghold or a partner's. */
  readonly urgent: boolean;
  /**
   * The piece the tip asks the player to pick in the drawer, by its id. The
   * drawer marks its card, and its tab when that is closed, so that the
   * player sees where to click. Left out when the tip asks for no piece.
   */
  readonly piece?: string;
  /**
   * A hint on a choice that wins raids, in a sentence or two: which troops
   * suit a rival's island, what the stronghold lacks, a store about to
   * overflow. Left out when nothing stands out.
   */
  readonly hint?: string;
  /**
   * The troop the hint names, by its id. The Army list and the raid deck mark
   * its card. Left out when the hint names none.
   */
  readonly unit?: string;
}

/** A tip with a hint added, when there is one. */
function withAdvice(tip: GuideTip, advice: Advice | null): GuideTip {
  if (advice === null) return tip;
  return advice.unit === undefined
    ? { ...tip, hint: advice.text }
    : { ...tip, hint: advice.text, unit: advice.unit };
}

/** True when the seat has a building of a kind, finished or still going up. */
function has(seen: Seen, fits: (type: string) => boolean): boolean {
  return seen.world.structures.some(
    (structure) => structure.owner === seen.player.id && fits(structure.type),
  );
}

/** The raids the seat flew, finished ones included. */
function raidsOf(seen: Seen): RaidView[] {
  return seen.world.raids.filter((raid) => raid.attackers.includes(seen.player.id));
}

/** Squads that stand ready to raid with. */
function readySquads(player: PlayerView): number {
  return player.squads.reduce((sum, stock) => sum + stock.count, 0);
}

/** Squads the seat has in any state: ready, in training, or healing after a raid. */
function squadsOf(player: PlayerView): number {
  return readySquads(player) + player.training.length + player.healing.length;
}

/** The Warden powers, by name, as the player uses them to defend. */
function powersLine(seen: Seen): string {
  const byBehaviour = (behaviour: string) =>
    seen.data.data.wardenPowers.find((power) => power.behaviour === behaviour)?.name;
  const parts = [
    byBehaviour('thunderclap') === undefined
      ? null
      : `${byBehaviour('thunderclap')} on a group of raiders`,
    byBehaviour('mend') === undefined ? null : `${byBehaviour('mend')} on a damaged building`,
    byBehaviour('ward') === undefined ? null : `${byBehaviour('ward')} on a building about to fall`,
  ].filter((part): part is string => part !== null);
  return parts.join(', ');
}

/** The steps of a first match, in the order a match goes. */
const STEPS: readonly Step[] = [
  {
    id: 'quarry',
    title: 'Build a Quarry',
    how: () =>
      'Skystone pays for buildings. Pick the Quarry in the drawer at the bottom, then click a free spot on your island.',
    done: (seen) => has(seen, (type) => type === 'quarry'),
    piece: 'quarry',
  },
  {
    id: 'aetherWell',
    title: 'Build an Aether Well',
    how: () =>
      'Aether pays for troops. The Aether Well sits beside the Quarry in the drawer. Place it the same way.',
    done: (seen) => has(seen, (type) => type === 'aetherWell'),
    piece: 'aetherWell',
  },
  {
    id: 'warHall',
    title: 'Build a War Hall',
    how: () =>
      'Troops are trained at a War Hall. Open the Army tab of the drawer, pick the War Hall and place it.',
    done: (seen) => has(seen, (type) => seen.data.structure(type)?.role === 'trainsSquads'),
    piece: 'warHall',
  },
  {
    id: 'train',
    title: 'Train two squads of troops',
    how: () =>
      'When the War Hall stands, click a troop in the Army list on the right. Each click trains one squad.',
    // A Warden who has raided already knows how an army is made.
    done: (seen) => squadsOf(seen.player) >= 2 || raidsOf(seen).length > 0,
  },
  {
    id: 'defense',
    title: 'Build a defense',
    how: () =>
      'Rivals will come for your stores. Open the Defenses tab, pick a Bolt Turret and place it near your Starheart, the crystal in the middle.',
    done: (seen) => has(seen, (type) => seen.data.structure(type)?.category === 'defense'),
    piece: 'boltTurret',
  },
  {
    id: 'raid',
    title: 'Send your skyship on a raid',
    how: (seen) =>
      seen.world.match.phase === 'founding'
        ? `Nobody can raid until the truce ends, in ${clock(secondsUntil(seen.world, seen.world.match.phaseEndsTick))}. Until then, build and train more troops.`
        : 'On the sky chart at the right, click Raid on a rival. Raids earn Renown, and whoever has the most Renown when the clock runs out wins.',
    done: (seen) => raidsOf(seen).length > 0,
  },
  {
    id: 'land',
    title: 'Bring down a building',
    how: () =>
      'Raid again. When the assault begins, pick a squad at the bottom and click the sandy ring near their buildings to land it.',
    done: (seen) => raidsOf(seen).some((raid) => raid.destroyed > 0),
  },
  {
    id: 'ascend',
    title: 'Raise your Starheart to tier II',
    how: () =>
      'Click your Starheart, the crystal in the middle of your island, then click Ascend. A new tier brings new buildings and troops.',
    done: (seen) => seen.player.tier >= 2,
  },
];

/** The ids of the first steps, in order. */
export const GUIDE_STEPS: readonly string[] = STEPS.map((step) => step.id);

// ---------------------------------------------------------------------------
// What cannot wait: raids
// ---------------------------------------------------------------------------

/** A raid that is still going on, by its id. */
function liveRaid(world: WorldView, id: number | null): RaidView | undefined {
  if (id === null) return undefined;
  const raid = world.raids.find((entry) => entry.id === id);
  return raid === undefined || raid.phase === 'ended' ? undefined : raid;
}

/** Other Wardens by name, joined: "Brindle", "Brindle and Warden 3". */
function whoOf(seats: readonly number[], seen: Seen): string {
  return seats.map((seat) => seatName(seat, seen.names)).join(' and ');
}

/** What to do about the raid on the player's own stronghold. */
function defendTip(seen: Seen, raid: RaidView): GuideTip {
  const who = whoOf(raid.attackers, seen);
  if (seen.view === 'raid') {
    return {
      id: 'goHome',
      title: 'Your stronghold is under raid',
      how: `${who} is raiding your island while you raid theirs. Finish here, or click "Go home to defend it" at the edge of the screen.`,
      urgent: true,
    };
  }
  if (raid.phase === 'scout') {
    return {
      id: 'defendSoon',
      title: 'A rival is coming',
      how: `${who}'s skyship is scouting your stronghold. Your defenses shoot by themselves. When raiders land, use your Warden powers at the bottom: ${powersLine(seen)}.`,
      urgent: true,
    };
  }
  const paragon = seen.player.paragon;
  const home =
    paragon !== null && paragon.revivesTick === null && seen.player.raid === null
      ? ` Right click sends ${seen.data.paragon(paragon.type)?.name ?? 'your Paragon'} at a raider.`
      : '';
  return {
    id: 'defend',
    title: 'Defend your stronghold',
    how: `Raiders have landed. Pick a Warden power at the bottom, then click where to use it: ${powersLine(seen)}.${home}`,
    urgent: true,
  };
}

/** What to do on the player's own raid. */
function raidTip(seen: Seen, raid: RaidView): GuideTip {
  const target = seatName(raid.defender, seen.names);
  if (seen.view !== 'raid') {
    return {
      id: 'toRaid',
      title: `Your skyship is over ${target}'s island`,
      how: `Click "Go to your raid" on ${target}'s card in the sky chart to land your troops.`,
      urgent: false,
    };
  }
  // What the player sees of the island below, against the squads aboard.
  const advice = counterAdvice(
    islandLook(seen.world, seen.data, raid.defender),
    readyTroops(seen.data, seen.player),
    'land',
    target,
  );
  if (raid.phase === 'scout') {
    return withAdvice(
      {
        id: 'scout',
        title: 'Scout their stronghold',
        how: 'Look it over while the clock runs: the stores hold the loot, and the defenses shoot back. When the assault begins, your troops can land.',
        urgent: false,
      },
      advice,
    );
  }
  if (readySquads(seen.player) > 0) {
    return withAdvice(
      {
        id: 'landSquads',
        title: 'Land your troops',
        how: 'Pick a squad at the bottom, then click the sandy ring near the buildings you want. Each building brought down earns Renown, and stores give loot.',
        urgent: false,
      },
      advice,
    );
  }
  return {
    id: 'watch',
    title: 'Your troops fight on their own',
    how: 'Every squad has landed. Watch them fight. Retreat brings home the troops still standing, and the raid ends by itself when its clock runs out.',
    urgent: false,
  };
}

/** What to do about a raid on a partner's stronghold, in a team match. */
function aidTip(seen: Seen, partner: number): GuideTip {
  const name = seatName(partner, seen.names);
  const who = seen.names === null ? 'Your partner' : `Your partner ${name}`;
  if (seen.view === 'aid') {
    return {
      id: 'aiding',
      title: "Help defend your partner's island",
      how: `Pick one of your Warden powers at the bottom, then click where to use it there: ${powersLine(seen)}. "Back to your stronghold" takes you home.`,
      urgent: true,
    };
  }
  return {
    id: 'aid',
    title: 'Your partner is under raid',
    how: `${who} is being raided. Click "Help defend it" on your partner's card in the sky chart, then use your Warden powers there.`,
    urgent: true,
  };
}

/** A raid that cannot wait, or the player's own raid. Null when there is none. */
function raidNow(seen: Seen): GuideTip | null {
  const { world, player } = seen;
  const upon = liveRaid(world, player.raidedBy);
  const mine = liveRaid(world, player.raid);
  // On their own raid and looking at it, the player hears about home only once its assault begins.
  if (upon !== undefined && (seen.view !== 'raid' || upon.phase === 'assault')) {
    if (seen.view !== 'aid') return defendTip(seen, upon);
  }
  if (seen.view === 'aid' || (seen.view === 'home' && mine === undefined)) {
    const partner = world.players.find(
      (other) =>
        other.id !== player.id &&
        other.team === player.team &&
        liveRaid(world, other.raidedBy) !== undefined,
    );
    if (partner !== undefined) return aidTip(seen, partner.id);
  }
  if (mine !== undefined) return raidTip(seen, mine);
  return null;
}

// ---------------------------------------------------------------------------
// After the first steps: what next
// ---------------------------------------------------------------------------

/** The order the guide suggests kinds of building in: what protects, what earns, what trains. */
const BUILD_ORDER: readonly StructureDef['category'][] = ['defense', 'resource', 'army'];

/** The name of the drawer tab a card is under. */
function tabName(card: { readonly category: StructureDef['category']; readonly tier: number }) {
  const id = tabOf(card);
  return DRAWER_TABS.find((tab) => tab.id === id)?.name ?? 'Defenses';
}

/** The Starheart's next tier, when the game would take it now. */
function ascendTip(seen: Seen): GuideTip | null {
  const heart = seen.world.structures.find(
    (structure) =>
      structure.owner === seen.player.id &&
      seen.data.structure(structure.type)?.category === 'core',
  );
  if (heart === undefined) return null;
  const next = upgradeOf(seen.world, seen.data, seen.player, heart, seen.check);
  if (!next?.ready) return null;
  const gains = next.gains.slice(0, 3);
  return {
    id: 'ascendNow',
    title: `Raise your Starheart to tier ${roman(seen.player.tier + 1)}`,
    how: `Click the Starheart, the crystal in the middle of your island, then click Ascend.${gains.length === 0 ? '' : ` It brings ${gains.join(', ')}.`}`,
    urgent: false,
  };
}

/**
 * The War Hall's next level, when the tier has unlocked troops it cannot
 * train yet and the game would upgrade it now. A War Hall trains only the
 * troops of its level's tier and below.
 */
function warHallTip(seen: Seen): GuideTip | null {
  for (const structure of seen.world.structures) {
    if (structure.owner !== seen.player.id || structure.level >= seen.player.tier) continue;
    const def = seen.data.structure(structure.type);
    if (def?.role !== 'trainsSquads') continue;
    const next = upgradeOf(seen.world, seen.data, seen.player, structure, seen.check);
    if (!next?.ready) continue;
    const troops = seen.data.data.units
      .filter((unit) => unit.unlockTier === structure.level + 1 && unit.slot === 'army')
      .slice(0, 3)
      .map((unit) => `the ${unit.name}`);
    return {
      id: 'upgradeWarHall',
      title: `Upgrade your ${def.name}`,
      how: `Click it on your island, then click "${next.label}". A War Hall trains only the troops of its level${troops.length === 0 ? '.' : `, and this one brings ${troops.join(', ')}.`}`,
      urgent: false,
    };
  }
  return null;
}

/** The rival a raid would pay best, among those the skyship can go to now. */
function bestTarget(seen: Seen): number | null {
  let best: { seat: number; loot: number } | null = null;
  for (const rival of seen.world.players) {
    if (rival.team === seen.player.team) continue;
    const launch = buildLaunch(seen.world, seen.data, seen.player, rival.id, seen.check);
    if (!launch.ready) continue;
    const loot = rival.resources.skystone + rival.resources.aether + rival.resources.starshards;
    if (best === null || loot > best.loot) best = { seat: rival.id, loot };
  }
  return best?.seat ?? null;
}

/** A troop the War Hall would train now. */
function trainable(seen: Seen): boolean {
  return seen.data.data.units.some(
    (unit) => seen.check({ type: 'trainSquad', unitType: unit.id }) === null,
  );
}

/** The first card in the drawer of a kind the game would let the player place and pay for now. */
function placeable(seen: Seen, fits: (def: StructureDef) => boolean) {
  for (const card of buildDrawer(seen.world, seen.data, seen.player)) {
    if (!card.available) continue;
    const def = seen.data.structure(card.type);
    if (def === undefined || !fits(def)) continue;
    if (placeCostOf(seen.world, seen.player, def, seen.check).blocked !== null) continue;
    return card;
  }
  return null;
}

/** A defense whose weapon can hit flyers. */
function shootsFlyers(def: StructureDef | undefined): boolean {
  return def?.category === 'defense' && def.weapon !== undefined && def.weapon.hits !== 'ground';
}

/** The lowest tier at which a troop that flies and fights can be trained. */
function flyerTier(data: DataIndex): number {
  let lowest = Number.POSITIVE_INFINITY;
  for (const unit of data.data.units) if (flies(unit)) lowest = Math.min(lowest, unit.unlockTier);
  return lowest;
}

/**
 * A defense that shoots flyers, once a rival has the tier to send them and
 * none of the player's defenses can hit them.
 */
function antiAirTip(seen: Seen): GuideTip | null {
  const tier = flyerTier(seen.data);
  const coming = seen.world.players.some(
    (other) => other.team !== seen.player.team && other.tier >= tier,
  );
  if (!coming || has(seen, (type) => shootsFlyers(seen.data.structure(type)))) return null;
  const card = placeable(seen, shootsFlyers);
  if (card === null) return null;
  return {
    id: 'antiAir',
    title: `Build a ${card.name}`,
    how: `Rivals of tier ${roman(tier)} can send flyers, and none of your defenses can shoot them. Pick the ${card.name} in the ${tabName(card)} tab, then place it near your stores.`,
    urgent: false,
    piece: card.type,
  };
}

/** Walls, while the player has none. */
function wallsTip(seen: Seen): GuideTip | null {
  if (has(seen, (type) => seen.data.structure(type)?.category === 'wall')) return null;
  const card = placeable(seen, (def) => def.category === 'wall' && def.passableByOwner !== true);
  if (card === null) return null;
  return {
    id: 'walls',
    title: 'Put up walls',
    how: `Walls hold raiders back while your defenses shoot them. Pick the ${card.name} in the ${tabName(card)} tab, then press and drag to draw a ring around your Starheart.`,
    urgent: false,
    piece: card.type,
  };
}

/** A first trap, once two defenses stand. */
function trapTip(seen: Seen): GuideTip | null {
  if (has(seen, (type) => seen.data.structure(type)?.category === 'trap')) return null;
  const defenses = seen.world.structures.filter(
    (structure) =>
      structure.owner === seen.player.id &&
      seen.data.structure(structure.type)?.category === 'defense',
  ).length;
  if (defenses < 2) return null;
  const card = placeable(seen, (def) => def.category === 'trap');
  if (card === null) return null;
  return {
    id: 'trap',
    title: `Hide a ${card.name}`,
    how: `Raiders cannot see a ${card.name} until they step on it. Pick it in the ${tabName(card)} tab, then place it where raiders will walk, beside your stores or defenses.`,
    urgent: false,
    piece: card.type,
  };
}

/** A store at nine tenths full or more: a hint to spend before what comes in is lost. */
function fullAdvice(seen: Seen, resource: 'skystone' | 'aether'): Advice | null {
  const held = seen.player.resources[resource];
  const room = seen.player.storage[resource];
  if (room <= 0 || held * 10 < room * 9) return null;
  return {
    text:
      resource === 'skystone'
        ? 'Your Skystone is nearly full. Spend it now: once a store is full, what your Quarries make is lost.'
        : 'Your Aether is nearly full. Spend it on troops now: once a store is full, what your Aether Wells make is lost.',
  };
}

/**
 * The rival whose island the player has seen, for a hint on what to train:
 * the one a raid would pay best if the player has raided it before, or else
 * the last one they raided. Null before their first raid.
 */
function seenRival(seen: Seen, best: number | null): number | null {
  const rivals = raidsOf(seen).filter(
    (raid) => seen.world.players[raid.defender]?.team !== seen.player.team,
  );
  if (best !== null && rivals.some((raid) => raid.defender === best)) return best;
  return rivals[rivals.length - 1]?.defender ?? null;
}

/**
 * The hint on what to train: the troops that suit a rival's island the player
 * has seen, else a mix over one kind, else spending Aether that is about to
 * overflow.
 */
function trainAdvice(seen: Seen, best: number | null): Advice | null {
  const troops = unlockedTroops(seen.data, seen.player);
  const rival = seenRival(seen, best);
  const counter =
    rival === null
      ? null
      : counterAdvice(
          islandLook(seen.world, seen.data, rival),
          troops,
          'train',
          seatName(rival, seen.names),
        );
  return counter ?? mixAdvice(seen.data, seen.player, troops) ?? fullAdvice(seen, 'aether');
}

/** The first building the guide would suggest, when a Wisp is free and it can be paid for. */
function buildTip(seen: Seen): GuideTip | null {
  const cards = buildDrawer(seen.world, seen.data, seen.player).filter((card) => card.available);
  for (const category of BUILD_ORDER) {
    for (const card of cards) {
      if (card.category !== category) continue;
      const def = seen.data.structure(card.type);
      if (def === undefined) continue;
      if (placeCostOf(seen.world, seen.player, def, seen.check).blocked !== null) continue;
      const what =
        category === 'defense'
          ? 'Another defense keeps raiders away from your stores.'
          : category === 'resource'
            ? 'It makes or holds more of what you spend.'
            : 'It helps your army.';
      return {
        id: 'build',
        title: `Build a ${card.name}`,
        how: `A Builder Wisp is free. ${what} Pick it in the ${tabName(card)} tab of the drawer, then click a free spot.`,
        urgent: false,
        piece: card.type,
      };
    }
  }
  return null;
}

/** A building of the player's that the game would upgrade now, defenses first. */
function upgradeTip(seen: Seen): GuideTip | null {
  for (const category of BUILD_ORDER) {
    for (const structure of seen.world.structures) {
      if (structure.owner !== seen.player.id) continue;
      const def = seen.data.structure(structure.type);
      if (def?.category !== category) continue;
      const next = upgradeOf(seen.world, seen.data, seen.player, structure, seen.check);
      if (!next?.ready) continue;
      return {
        id: 'upgrade',
        title: `Upgrade your ${def.name}`,
        how: `Click it on your island, then click "${next.label}". A higher level is stronger, or makes and holds more.`,
        urgent: false,
      };
    }
  }
  return null;
}

/** What to do once the first steps are done and no raid is going on. */
function nextTip(seen: Seen): GuideTip {
  const { world, player } = seen;
  const ascend = ascendTip(seen);
  if (ascend !== null) return ascend;
  const hall = warHallTip(seen);
  if (hall !== null) return hall;

  const target = bestTarget(seen);
  const ready = readySquads(player);
  // An army is worth sending when it fills most of its room, or cannot grow now.
  const strong = ready >= 3 || player.armyUsed * 10 >= player.armyCapacity * 7 || !trainable(seen);
  const starfall =
    world.match.phase === 'starfall' ? ' It is Starfall: every Renown counts double.' : '';
  if (target !== null && strong) {
    const name = seatName(target, seen.names);
    return {
      id: 'attack',
      title: 'Attack: your army is ready',
      how: `Click Raid on ${name}'s card in the sky chart. ${name} has the most loot on offer.${starfall}`,
      urgent: false,
    };
  }
  if (trainable(seen) && player.training.length < 2) {
    return withAdvice(
      {
        id: 'trainMore',
        title: 'Train more troops',
        how: 'Click a troop in the Army list on the right. Each click trains one squad. A bigger army brings down more on a raid.',
        urgent: false,
      },
      trainAdvice(seen, target),
    );
  }
  if (player.wisps > player.wispsBusy) {
    // What the stronghold lacks comes before more of what it has.
    const build =
      antiAirTip(seen) ?? wallsTip(seen) ?? trapTip(seen) ?? buildTip(seen) ?? upgradeTip(seen);
    if (build !== null) return withAdvice(build, fullAdvice(seen, 'skystone'));
  }
  if (target !== null) {
    return withAdvice(
      {
        id: 'attackSmall',
        title: 'You can raid now',
        how: `Click Raid on ${seatName(target, seen.names)}'s card in the sky chart, or train a few more troops first.${starfall}`,
        urgent: false,
      },
      trainAdvice(seen, target),
    );
  }
  if (world.match.phase === 'founding') {
    return {
      id: 'truce',
      title: 'Build up during the truce',
      how: `Nobody can raid until Founding ends, in ${clock(secondsUntil(world, world.match.phaseEndsTick))}. Put up defenses and walls now, so that the first raid on you is a fight, and train troops.`,
      urgent: false,
    };
  }
  if (player.raid === null && world.tick < player.skyshipReadyTick) {
    return {
      id: 'skyshipBack',
      title: 'Your skyship is on its way back',
      how: `It can raid again in ${clock(secondsUntil(world, player.skyshipReadyTick))}. Meanwhile, train troops and build.`,
      urgent: false,
    };
  }
  return withAdvice(
    {
      id: 'busy',
      title: 'Your stronghold is busy',
      how: 'Your Wisps are building and your troops are training. Raid when your army is ready, and watch the sky chart for rivals.',
      urgent: false,
    },
    fullAdvice(seen, 'skystone') ?? fullAdvice(seen, 'aether'),
  );
}

// ---------------------------------------------------------------------------
// The whole guide
// ---------------------------------------------------------------------------

export interface GuideModel {
  /** Every first step in order, with whether the match shows it done. */
  readonly steps: readonly {
    readonly id: string;
    readonly title: string;
    readonly done: boolean;
  }[];
  /** How many first steps are done. */
  readonly done: number;
  /** True while a first step is still to do: the guide then shows its dots. */
  readonly learning: boolean;
  /** What to do now. Null when there is nothing to say. */
  readonly next: GuideTip | null;
}

/** The guide for a seat, as the match stands. */
export function guideOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  extras: GuideExtras,
): GuideModel {
  const seen: Seen = { world, data, player, ...extras };
  const steps = STEPS.map((step) => ({ id: step.id, title: step.title, done: step.done(seen) }));
  const at = steps.findIndex((step) => !step.done);
  const step = at < 0 ? undefined : STEPS[at];
  const raid = raidNow(seen);
  let next: GuideTip | null = raid;
  if (next === null && step !== undefined) {
    next = { id: step.id, title: step.title, how: step.how(seen), urgent: false };
    if (step.piece !== undefined) next = { ...next, piece: step.piece };
  }
  return {
    steps,
    done: steps.filter((entry) => entry.done).length,
    learning: step !== undefined,
    next: next ?? nextTip(seen),
  };
}
