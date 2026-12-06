/**
 * The live in-game tutorial, shown in every game mode while switched on:
 * what to click next, where to click on the island, and why each move wins,
 * in plain everyday words that both a 4-year-old and an 80-year-old can follow.
 *
 * Every step is ticked off automatically by what the match itself shows, never
 * by a "Next" button, so the tutorial can never get out of step with the game.
 * It also computes the exact UI control (`uiTarget`) and/or 3D world spot
 * (`worldTarget`) to point the big animated arrows and glowing highlights at.
 */
import type { DataIndex, StructureDef } from '@shattersky/data';
import type { EntityId, PlayerView, RaidView, WorldView } from '@shattersky/protocol';
import type { ScenarioKind } from '../game/scenarios.ts';
import { DRAWER_TABS, buildDrawer, tabOf, type DrawerTab } from '../game/tools/build-tool.ts';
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

/** What the player currently has armed on a raid. */
export type GuideArmedKind = 'squad' | 'paragon' | 'power' | 'invocation' | null;

export interface GuideExtras {
  readonly check: Check;
  readonly view: GuideView;
  /** The Wardens' names, in a match with other people. */
  readonly names: SeatNames;
  /** Which mode is being played. Defaults to `'skirmish'` for full matches. */
  readonly scenario?: ScenarioKind;
  /** Which build drawer tab is currently open. */
  readonly openTab?: DrawerTab;
  /** The building piece currently held in hand, or null. */
  readonly pickedPiece?: string | null;
  /** The structure currently selected on the island, or null. */
  readonly selectedStructureId?: EntityId | null;
  /** What the player currently has armed in a raid. */
  readonly armedKind?: GuideArmedKind;
  /** Which Warden power is currently armed while defending, or null. */
  readonly armedPower?: string | null;
  /** True when the player has saved a blueprint (used in the Builder walkthrough). */
  readonly hasBlueprint?: boolean;
}

/** What the guide may read to tell whether a step is done, and what to say. */
interface Seen extends GuideExtras {
  readonly world: WorldView;
  readonly data: DataIndex;
  readonly player: PlayerView;
}

/** Exact UI button, tab, or card to point the big animated arrow at. */
export interface GuideUiTarget {
  /** `data-testid` of the UI element to point at and glow-highlight. */
  readonly testid: string;
  /** Short friendly callout shown on the floating arrow badge. */
  readonly label: string;
}

/** Exact 3D building or island spot to highlight with a glowing beacon & bouncing arrow. */
export type GuideWorldTarget =
  | {
      readonly kind: 'structure';
      readonly structure: EntityId;
      readonly label: string;
    }
  | {
      readonly kind: 'buildSpot';
      readonly label: string;
    }
  | {
      readonly kind: 'landingRing';
      readonly label: string;
    }
  | {
      readonly kind: 'raidTarget';
      readonly structure?: EntityId;
      readonly label: string;
    }
  | {
      readonly kind: 'defendSpot';
      readonly structure?: EntityId;
      readonly label: string;
    };

interface Step {
  /** Stays the same for good: the browser tests name a step by it. */
  readonly id: string;
  /** What to do, in a few words. */
  readonly title: string;
  /** How, in a sentence or two. */
  how(seen: Seen): string;
  /** Ultra-simple numbered 1 -> 2 micro-steps. */
  actions(seen: Seen): readonly string[];
  /** Friendly "Why this helps" explanation. */
  why(seen: Seen): string;
  done(seen: Seen): boolean;
  /** The piece the step asks the player to pick in the drawer. */
  readonly piece?: string;
  /** Dynamic pointer target on the UI and/or 3D island. */
  point?(seen: Seen): {
    readonly uiTarget?: GuideUiTarget;
    readonly worldTarget?: GuideWorldTarget;
  };
}

/** What the guide says now. */
export interface GuideTip {
  /** Stays the same for good: the browser tests name a tip by it. */
  readonly id: string;
  readonly title: string;
  readonly how: string;
  /** Simple numbered action steps so anyone can follow effortlessly. */
  readonly actions: readonly string[];
  /** Short friendly strategy reason explaining why this move helps you win. */
  readonly why: string;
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
  /** Exact UI control to point the big animated arrow at right now. */
  readonly uiTarget?: GuideUiTarget;
  /** Exact 3D building or ground spot to beacon and point at right now. */
  readonly worldTarget?: GuideWorldTarget;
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

/** First structure of the seat matching a predicate. */
function ownStructure(seen: Seen, fits: (type: string) => boolean) {
  return seen.world.structures.find(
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

/** The name of the drawer tab a card is under. */
function tabName(card: { readonly category: StructureDef['category']; readonly tier: number }) {
  const id = tabOf(card);
  return DRAWER_TABS.find((tab) => tab.id === id)?.name ?? 'Defenses';
}

/** Smart pointer for placing a building piece: open tab -> pick card -> click open grass! */
function piecePoint(
  seen: Seen,
  pieceType: string,
  grassLabel = 'Click open green grass here!',
): { readonly uiTarget?: GuideUiTarget; readonly worldTarget?: GuideWorldTarget } {
  if (seen.pickedPiece === pieceType) {
    return { worldTarget: { kind: 'buildSpot', label: grassLabel } };
  }
  const def = seen.data.structure(pieceType);
  if (def !== undefined) {
    const tab = tabOf({ category: def.category, tier: def.unlockTier });
    if (seen.openTab !== undefined && seen.openTab !== tab) {
      const label = DRAWER_TABS.find((entry) => entry.id === tab)?.name ?? 'tab';
      return { uiTarget: { testid: `tab-${tab}`, label: `Open ${label}` } };
    }
    return { uiTarget: { testid: `piece-${pieceType}`, label: `Pick ${def.name}` } };
  }
  return { uiTarget: { testid: `piece-${pieceType}`, label: 'Click here!' } };
}

/** Smart pointer for upgrading/ascending a structure: click building on island -> click button! */
function upgradePoint(
  seen: Seen,
  structureId: EntityId,
  structureName: string,
  buttonLabel: string,
): { readonly uiTarget?: GuideUiTarget; readonly worldTarget?: GuideWorldTarget } {
  if (seen.selectedStructureId === structureId) {
    return { uiTarget: { testid: 'upgrade', label: `Click ${buttonLabel}!` } };
  }
  return {
    worldTarget: { kind: 'structure', structure: structureId, label: `Click ${structureName}!` },
  };
}

/** First trainable troop id, preferring a suggested unit when ready. */
function firstTrainableUnit(seen: Seen, preferred?: string): string | null {
  if (preferred !== undefined && seen.check({ type: 'trainSquad', unitType: preferred }) === null) {
    return preferred;
  }
  for (const unit of seen.data.data.units) {
    if (seen.check({ type: 'trainSquad', unitType: unit.id }) === null) return unit.id;
  }
  return null;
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

/** Best Warden power to highlight right now while defending an island. */
function bestDefendPoint(
  seen: Seen,
  islandId: number,
): { readonly uiTarget?: GuideUiTarget; readonly worldTarget?: GuideWorldTarget } {
  const damaged = seen.world.structures
    .filter(
      (structure) =>
        structure.island === islandId &&
        structure.state === 'active' &&
        structure.hp < structure.maxHp,
    )
    .sort((a, b) => a.hp / Math.max(1, a.maxHp) - b.hp / Math.max(1, b.maxHp))[0];

  if (seen.armedPower !== null && seen.armedPower !== undefined) {
    const def = seen.data.data.wardenPowers.find((p) => p.id === seen.armedPower);
    if (def?.behaviour === 'thunderclap') {
      return { worldTarget: { kind: 'defendSpot', label: 'Click on enemy raiders!' } };
    }
    return {
      worldTarget: {
        kind: 'defendSpot',
        ...(damaged === undefined ? {} : { structure: damaged.id }),
        label: 'Click a hurt building!',
      },
    };
  }

  const pickReady = (behaviour: string) =>
    seen.data.data.wardenPowers.find((power, i) => {
      if (power.behaviour !== behaviour) return false;
      const readyTick = seen.player.wardenPowerReadyTicks[i] ?? 0;
      const aetherCost = power.cost.aether ?? 0;
      return seen.world.tick >= readyTick && seen.player.resources.aether >= aetherCost;
    });

  const raidersHere = seen.world.units.some(
    (unit) => unit.island === islandId && seen.world.players[unit.owner]?.team !== seen.player.team,
  );
  const chosen =
    (damaged !== undefined && damaged.hp * 3 < damaged.maxHp ? pickReady('ward') : undefined) ??
    (raidersHere ? pickReady('thunderclap') : undefined) ??
    (damaged !== undefined ? pickReady('mend') : undefined) ??
    pickReady('thunderclap') ??
    pickReady('mend') ??
    pickReady('ward');

  if (chosen !== undefined) {
    return {
      uiTarget: { testid: `warden-${chosen.id}`, label: `Click ${chosen.name}!` },
    };
  }
  return {};
}

// ---------------------------------------------------------------------------
// Full match first steps (Skirmish, Free-for-all, Teams, Online)
// ---------------------------------------------------------------------------

/** The steps of a first match, in the order a match goes. */
const STEPS: readonly Step[] = [
  {
    id: 'quarry',
    title: 'Build a Quarry',
    how: () =>
      'Skystone pays for buildings. Pick the Quarry in the drawer at the bottom, then click a free spot on your island.',
    actions: (seen) =>
      seen.pickedPiece === 'quarry'
        ? ['Click any open green grass on your island to place the Quarry!']
        : [
            '1. Click the Quarry card at the bottom',
            '2. Click any open green grass on your island',
          ],
    why: () => 'Quarries automatically make Skystone—the rock money that builds your whole base.',
    done: (seen) => has(seen, (type) => type === 'quarry'),
    piece: 'quarry',
    point: (seen) => piecePoint(seen, 'quarry', 'Click green grass to place Quarry!'),
  },
  {
    id: 'aetherWell',
    title: 'Build an Aether Well',
    how: () =>
      'Aether pays for troops. The Aether Well sits beside the Quarry in the drawer. Place it the same way.',
    actions: (seen) =>
      seen.pickedPiece === 'aetherWell'
        ? ['Click any open green grass on your island to place the Aether Well!']
        : [
            '1. Click the Aether Well card at the bottom',
            '2. Click open green grass on your island',
          ],
    why: () =>
      'Aether Wells collect glowing Aether, which trains your army and powers your spells.',
    done: (seen) => has(seen, (type) => type === 'aetherWell'),
    piece: 'aetherWell',
    point: (seen) => piecePoint(seen, 'aetherWell', 'Click green grass for Aether Well!'),
  },
  {
    id: 'warHall',
    title: 'Build a War Hall',
    how: () =>
      'Troops are trained at a War Hall. Open the Army tab of the drawer, pick the War Hall and place it.',
    actions: (seen) =>
      seen.pickedPiece === 'warHall'
        ? ['Click open green grass on your island to place the War Hall!']
        : seen.openTab === 'army'
          ? ['1. Click the War Hall card at the bottom', '2. Click open green grass on your island']
          : [
              '1. Click the Army tab at the bottom',
              '2. Click War Hall, then click open green grass',
            ],
    why: () => 'You need a War Hall before you can train troops to raid rivals and score Renown.',
    done: (seen) => has(seen, (type) => seen.data.structure(type)?.role === 'trainsSquads'),
    piece: 'warHall',
    point: (seen) => piecePoint(seen, 'warHall', 'Click green grass for War Hall!'),
  },
  {
    id: 'train',
    title: 'Train two squads of troops',
    how: () =>
      'When the War Hall stands, click a troop in the Army list on the right. Each click trains one squad.',
    actions: (seen) => {
      const unitId = firstTrainableUnit(seen);
      const unitName = unitId === null ? 'a troop' : (seen.data.unit(unitId)?.name ?? 'a troop');
      return unitId === null
        ? [
            'Wait a few seconds for your War Hall to finish building',
            'Then click a troop on the right!',
          ]
        : [`Click ${unitName} in the Army list on the right`, 'Click twice to train 2 squads!'];
    },
    why: () => 'Bigger armies knock down more enemy buildings and carry home more loot.',
    // A Warden who has raided already knows how an army is made.
    done: (seen) => squadsOf(seen.player) >= 2 || raidsOf(seen).length > 0,
    point: (seen) => {
      const unitId = firstTrainableUnit(seen);
      if (unitId !== null) {
        const name = seen.data.unit(unitId)?.name ?? 'troop';
        return { uiTarget: { testid: `train-${unitId}`, label: `Train ${name}!` } };
      }
      const hall = ownStructure(seen, (type) => seen.data.structure(type)?.role === 'trainsSquads');
      return hall === undefined
        ? {}
        : { worldTarget: { kind: 'structure', structure: hall.id, label: 'Building War Hall…' } };
    },
  },
  {
    id: 'defense',
    title: 'Build a defense',
    how: () =>
      'Rivals will come for your stores. Open the Defenses tab, pick a Bolt Turret and place it near your Starheart, the crystal in the middle.',
    actions: (seen) =>
      seen.pickedPiece === 'boltTurret'
        ? ['Click open grass near your center crystal (Starheart) to place the Bolt Turret!']
        : seen.openTab === 'defense'
          ? [
              '1. Click Bolt Turret at the bottom',
              '2. Click grass near your center crystal (Starheart)',
            ]
          : [
              '1. Click the Defenses tab at the bottom',
              '2. Pick Bolt Turret and place it near your center crystal',
            ],
    why: () =>
      'Defenses shoot enemy raiders automatically—even while you are away raiding someone else!',
    done: (seen) => has(seen, (type) => seen.data.structure(type)?.category === 'defense'),
    piece: 'boltTurret',
    point: (seen) => piecePoint(seen, 'boltTurret', 'Place turret near center crystal!'),
  },
  {
    id: 'ascend',
    title: 'Raise your Starheart to tier II',
    how: (seen) =>
      seen.world.match.phase === 'founding'
        ? 'Great timing! The truce keeps you safe while your Starheart upgrades. Click the crystal in the middle of your island, then click Ascend for a 3rd Builder Wisp and Tier II buildings.'
        : 'Click your Starheart, the crystal in the middle of your island, then click Ascend. A new tier brings new buildings and troops.',
    actions: (seen) => {
      const heart = ownStructure(seen, (type) => seen.data.structure(type)?.category === 'core');
      if (heart?.state === 'upgrading') {
        const left =
          heart.stateEndsTick === null
            ? 'soon'
            : `in ${clock(secondsUntil(seen.world, heart.stateEndsTick))}`;
        return [`Your Starheart finishes ascending ${left}—keep building & training meanwhile!`];
      }
      const next =
        heart === undefined
          ? null
          : upgradeOf(seen.world, seen.data, seen.player, heart, seen.check);
      if (heart !== undefined && seen.selectedStructureId === heart.id) {
        return next?.ready
          ? ['Click the Ascend button on the right to level up your island to Tier II!']
          : [
              'Save up 300 Skystone & 200 Aether (your Quarry & Aether Well make it automatically)',
              'Then click the Ascend button on the right!',
            ];
      }
      return [
        '1. Click the big crystal (Starheart) in the middle of your island',
        '2. Click Ascend on the right',
      ];
    },
    why: () =>
      'Tier II gives you a 3rd Builder Wisp, bigger army room (35!), stronger troops, skyship spells, and Research!',
    done: (seen) => seen.player.tier >= 2,
    point: (seen) => {
      const heart = ownStructure(seen, (type) => seen.data.structure(type)?.category === 'core');
      if (heart === undefined || heart.state === 'upgrading') return {};
      const next = upgradeOf(seen.world, seen.data, seen.player, heart, seen.check);
      if (next?.ready) return upgradePoint(seen, heart.id, 'your Starheart', 'Ascend');
      // If not enough resources yet, point at Starheart to check cost or train with Aether.
      return {
        worldTarget: {
          kind: 'structure',
          structure: heart.id,
          label: 'Click Starheart to check Ascend cost',
        },
      };
    },
  },
  {
    id: 'raid',
    title: 'Send your skyship on a raid',
    how: (seen) =>
      seen.world.match.phase === 'founding'
        ? `Nobody can raid until the truce ends, in ${clock(secondsUntil(seen.world, seen.world.match.phaseEndsTick))}. Until then, build and train more troops.`
        : 'On the sky chart at the right, click Raid on a rival. Raids earn Renown, and whoever has the most Renown when the clock runs out wins.',
    actions: (seen) => {
      if (seen.world.match.phase === 'founding') {
        const left = clock(secondsUntil(seen.world, seen.world.match.phaseEndsTick));
        return [
          `Truce ends in ${left}—your base is leveling up and getting ready!`,
          'When it hits 0:00, click Raid on a rival card on the right',
        ];
      }
      return ['Click the glowing Raid button on a rival card on the right!'];
    },
    why: (seen) =>
      seen.world.match.renownTarget === null
        ? 'Raids earn Renown points—the highest Renown wins the match!'
        : `Raids earn Renown! Reach ${seen.world.match.renownTarget} Renown first (or lead when time runs out) to win!`,
    done: (seen) => raidsOf(seen).length > 0,
    point: (seen) => {
      if (seen.world.match.phase === 'founding') {
        const unitId = firstTrainableUnit(seen);
        if (unitId !== null) {
          return { uiTarget: { testid: `train-${unitId}`, label: 'Train while waiting!' } };
        }
        return {};
      }
      const target = bestTarget(seen);
      return target === null
        ? {}
        : { uiTarget: { testid: `scout-${target}`, label: 'Click Raid!' } };
    },
  },
  {
    id: 'land',
    title: 'Bring down a building',
    how: () =>
      'Raid again. When the assault begins, pick a squad at the bottom and click the sandy ring near their buildings to land it.',
    actions: () => [
      '1. Click Raid on a rival card on the right',
      '2. Pick a troop card at the bottom, then click the sandy edge',
    ],
    why: () => 'Every building you smash brings you closer to Sigils, Renown, and stolen loot.',
    done: (seen) => raidsOf(seen).some((raid) => raid.destroyed > 0),
    point: (seen) => {
      const target = bestTarget(seen);
      return target === null
        ? {}
        : { uiTarget: { testid: `scout-${target}`, label: 'Click Raid!' } };
    },
  },
];

/** The ids of the first steps, in order. */
export const GUIDE_STEPS: readonly string[] = STEPS.map((step) => step.id);

// ---------------------------------------------------------------------------
// Dedicated walkthroughs for Proving Ground / Own Raid & Stronghold Builder
// ---------------------------------------------------------------------------

function provingGroundSteps(): readonly Step[] {
  return [
    {
      id: 'pgLandSquad',
      title: 'Drop your first squad',
      how: () =>
        'Pick a troop card at the bottom, then click anywhere on the sandy beach ring around the enemy island to drop them in!',
      actions: (seen) =>
        seen.armedKind === 'squad'
          ? ['Click the sandy beach ring around the island to drop your troops!']
          : [
              '1. Click a troop card at the bottom of the screen',
              '2. Click the sandy ring around the island',
            ],
      why: () => 'Troops fall from the sky like comets and automatically march at enemy buildings.',
      done: (seen) =>
        seen.world.units.some((u) => u.owner === seen.player.id && u.kind === 'raider') ||
        seen.world.landings.some(
          (l) => l.owner === seen.player.id && seen.data.paragon(l.unitType) === undefined,
        ) ||
        seen.world.raids.some((r) => r.destroyed > 0),
      point: (seen) => {
        if (seen.armedKind === 'squad') {
          return { worldTarget: { kind: 'landingRing', label: 'Click sandy ring to drop!' } };
        }
        const first = seen.player.squads.find((s) => s.count > 0);
        return first === undefined
          ? {}
          : {
              uiTarget: {
                testid: `squad-${first.unitType}`,
                label: `Pick ${seen.data.unit(first.unitType)?.name ?? 'troops'}!`,
              },
            };
      },
    },
    {
      id: 'pgParagon',
      title: 'Drop your Hero',
      how: (seen) => {
        const name =
          seen.player.paragon === null
            ? 'your Paragon'
            : (seen.data.paragon(seen.player.paragon.type)?.name ?? 'your Paragon');
        return `Your Paragon is a mighty hero! Click ${name} at the bottom, then click the sandy ring to drop them into the battle.`;
      },
      actions: (seen) => {
        const name =
          seen.player.paragon === null
            ? 'your Paragon'
            : (seen.data.paragon(seen.player.paragon.type)?.name ?? 'your Paragon');
        return seen.armedKind === 'paragon'
          ? [`Click the sandy beach ring near your troops to land ${name}!`]
          : [`1. Click ${name} at the bottom`, '2. Click the sandy ring to land them'];
      },
      why: () =>
        'Paragons are super tough and have 3 special powers. Right-click anywhere to steer them!',
      done: (seen) => {
        const p = seen.player.paragon;
        if (p === null) return true;
        const unit = p.unit === null ? undefined : seen.world.units.find((u) => u.id === p.unit);
        const landing = seen.world.landings.some(
          (l) => l.owner === seen.player.id && l.unitType === p.type,
        );
        return (
          landing ||
          p.revivesTick !== null ||
          (unit?.island !== undefined && unit.island !== seen.player.id)
        );
      },
      point: (seen) =>
        seen.armedKind === 'paragon'
          ? { worldTarget: { kind: 'landingRing', label: 'Click sandy ring for Hero!' } }
          : { uiTarget: { testid: 'paragon', label: 'Pick your Hero!' } },
    },
    {
      id: 'pgPower',
      title: 'Fire a Hero Power',
      how: () =>
        'Once your Hero is on the ground, click one of their glowing power buttons next to their portrait to unleash a special attack!',
      actions: (seen) =>
        seen.armedKind === 'power'
          ? ['Click an enemy building inside the white circle to blast it!']
          : [
              '1. Click a glowing Hero power button at the bottom',
              '2. If it asks for a target, click a building nearby',
            ],
      why: (seen) => {
        const type = seen.player.paragon?.type;
        if (type === 'vessaKirin') {
          return 'Lightning Dash blinks onto key targets, Static Field shocks nearby foes, and Tempest Run accelerates Vessa into a storm!';
        }
        if (type === 'isoldeWren') {
          return 'Gravity Pulse disrupts defenses, Wreckage Toss hurls heavy debris, and Skyfall slams the ground from above!';
        }
        if (type === 'solMaren') {
          return 'Hardlight Shield protects nearby allies, Radiance heals your push, and Dawnbreak sears enemy fortifications!';
        }
        return 'Boulder Hurl smashes turrets from afar, Ground Slam stuns nearby foes, and Titanform makes Orrin giant!';
      },
      done: (seen) => {
        const p = seen.player.paragon;
        if (p === null) return true;
        if (p.revivesTick !== null) return true;
        return p.powerReadyTicks.some((tick) => tick > 0);
      },
      point: (seen) => {
        if (seen.armedKind === 'power') {
          return { worldTarget: { kind: 'raidTarget', label: 'Click a target building!' } };
        }
        return { uiTarget: { testid: 'power-1', label: 'Try a Hero Power!' } };
      },
    },
    {
      id: 'pgInvocation',
      title: 'Cast a Skyship Spell',
      how: () =>
        'Invocations are spells fired straight from your skyship! Click Starstrike or Mending Light at the bottom, then click anywhere on the island.',
      actions: (seen) =>
        seen.armedKind === 'invocation'
          ? ['Click any enemy defense (or wounded troops) on the island to cast!']
          : [
              '1. Click Starstrike or Mending Light at the bottom',
              '2. Click where you want it to land on the island',
            ],
      why: () =>
        'Starstrike blasts tough defenses anywhere on the map, and Mending Light heals your squad mid-fight.',
      done: (seen) => {
        const total = seen.player.invocations.reduce((sum, inv) => sum + inv.count, 0);
        return total < 2 || seen.world.zones.some((z) => z.owner === seen.player.id);
      },
      point: (seen) => {
        if (seen.armedKind === 'invocation') {
          return { worldTarget: { kind: 'raidTarget', label: 'Click on the island to cast!' } };
        }
        const inv = seen.player.invocations.find((i) => i.count > 0);
        return inv === undefined
          ? {}
          : {
              uiTarget: {
                testid: `invocation-${inv.invocation}`,
                label: `Cast ${seen.data.invocation(inv.invocation)?.name ?? 'Spell'}!`,
              },
            };
      },
    },
    {
      id: 'pgSigil',
      title: 'Earn a Sigil (Destroy the base!)',
      how: () =>
        'Drop your remaining troops! Knock down half the buildings for Breach, the glowing Starheart crystal for Heartfall, or everything for Ruin.',
      actions: (seen) =>
        readySquads(seen.player) > 0
          ? [
              '1. Drop your remaining troops onto the sandy ring',
              '2. Tip: Drag from the sandy ring to a building to aim them!',
            ]
          : ['Watch your army smash the base—right-click to steer your Hero!'],
      why: () => 'Each Sigil you earn in a real match gives you +1 Renown toward victory!',
      done: (seen) => seen.world.raids.some((r) => r.sigils.length > 0),
      point: (seen) => {
        if (seen.armedKind === 'squad') {
          return { worldTarget: { kind: 'landingRing', label: 'Click sandy ring!' } };
        }
        const first = seen.player.squads.find((s) => s.count > 0);
        if (first !== undefined) {
          return { uiTarget: { testid: `squad-${first.unitType}`, label: 'Drop more troops!' } };
        }
        const heart = seen.world.structures.find(
          (s) => s.island !== seen.player.id && seen.data.structure(s.type)?.category === 'core',
        );
        return heart === undefined
          ? {}
          : {
              worldTarget: {
                kind: 'structure',
                structure: heart.id,
                label: 'Target the Starheart!',
              },
            };
      },
    },
  ];
}

function builderSteps(): readonly Step[] {
  return [
    {
      id: 'bldDefense',
      title: 'Place a defense turret',
      how: () =>
        'Pick a defense like the Bolt Turret in the drawer at the bottom, then click open green grass near your Starheart crystal.',
      actions: (seen) =>
        seen.pickedPiece === 'boltTurret'
          ? ['Click open green grass near your Starheart crystal to place it!']
          : ['1. Click Bolt Turret at the bottom', '2. Click open green grass on your island'],
      why: () =>
        'Putting turrets around your Starheart forces raiders to fight through fire from every side.',
      done: (seen) => has(seen, (type) => seen.data.structure(type)?.category === 'defense'),
      piece: 'boltTurret',
      point: (seen) => piecePoint(seen, 'boltTurret', 'Click grass to place turret!'),
    },
    {
      id: 'bldWall',
      title: 'Paint a line of walls',
      how: () =>
        'Open the Walls tab, pick Wall, then press and drag across the grass to paint a whole row of walls in one smooth stroke!',
      actions: (seen) =>
        seen.pickedPiece === 'wall'
          ? ['Hold the mouse button and drag on the grass to paint a line of walls!']
          : seen.openTab === 'walls'
            ? ['1. Click Wall at the bottom', '2. Press and drag on the grass to paint a row']
            : [
                '1. Click the Walls tab at the bottom',
                '2. Pick Wall, then press and drag on grass',
              ],
      why: () => 'Walls slow raiders down so your turrets get lots of free shots at them.',
      done: (seen) => has(seen, (type) => seen.data.structure(type)?.category === 'wall'),
      piece: 'wall',
      point: (seen) => piecePoint(seen, 'wall', 'Hold & drag on grass to paint walls!'),
    },
    {
      id: 'bldSelect',
      title: 'Click a building to move or turn it',
      how: () =>
        'Right-click to put away your brush, then click any building on your island. You can drag it to a new spot, turn it, or remove it.',
      actions: (seen) =>
        seen.selectedStructureId !== null && seen.selectedStructureId !== undefined
          ? ['Drag the building to move it, or click Turn on the right!']
          : [
              '1. Right-click to clear your hand if holding a piece',
              '2. Click any building on your island to select it',
            ],
      why: () =>
        'Turning directional defenses (like Launch Plates and Gale Horns) aims where they throw or blow raiders!',
      done: (seen) => seen.selectedStructureId !== null && seen.selectedStructureId !== undefined,
      point: (seen) => {
        const piece = ownStructure(
          seen,
          (type) => seen.data.structure(type)?.category === 'defense',
        );
        return piece === undefined
          ? {}
          : {
              worldTarget: {
                kind: 'structure',
                structure: piece.id,
                label: 'Click this building!',
              },
            };
      },
    },
    {
      id: 'bldSave',
      title: 'Save your stronghold blueprint',
      how: () =>
        'When you like your layout, click Save blueprint on the right! Your real matches can auto-follow it with "Build next".',
      actions: () => ['Click Save blueprint on the right panel!'],
      why: () =>
        'Saving lets you test-raid your own stronghold right away and reuse this layout in matches.',
      done: (seen) => seen.hasBlueprint === true,
      point: () => ({ uiTarget: { testid: 'build-save', label: 'Save Blueprint!' } }),
    },
    {
      id: 'bldTest',
      title: 'Test-raid your own base',
      how: () =>
        'Click Raid this stronghold on the right to attack your own design and spot any weak sides!',
      actions: () => ['Click Raid this stronghold on the right!'],
      why: () => 'Testing your own base is the fastest way to become a master base builder.',
      done: () => false,
      point: () => ({ uiTarget: { testid: 'build-raid', label: 'Test your base!' } }),
    },
  ];
}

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
      actions: [
        'Click "Go home to defend it" on the right edge to cast defense powers',
        'Or finish dropping troops here first—your turrets already shoot on their own!',
      ],
      why: 'Jumping home lets you stun enemy raiders with Thunderclap and save your Starheart!',
      urgent: true,
      uiTarget: { testid: 'home-call', label: 'Defend home!' },
    };
  }
  if (raid.phase === 'scout') {
    return {
      id: 'defendSoon',
      title: 'A rival is coming',
      how: `${who}'s skyship is scouting your stronghold. Your defenses shoot by themselves. When raiders land, use your Warden powers at the bottom: ${powersLine(seen)}.`,
      actions: [
        'Get ready! Your turrets will fire automatically as soon as enemies land',
        'Use the 3 Warden power cards at the bottom when raiders touch down',
      ],
      why: 'Stopping a rival with 0 Sigils awards you +1 Renown for a Clean Defense!',
      urgent: true,
    };
  }
  const paragon = seen.player.paragon;
  const home =
    paragon !== null && paragon.revivesTick === null && seen.player.raid === null
      ? ` Right click sends ${seen.data.paragon(paragon.type)?.name ?? 'your Paragon'} at a raider.`
      : '';
  const ptr = bestDefendPoint(seen, seen.player.id);
  return {
    id: 'defend',
    title: 'Defend your stronghold',
    how: `Raiders have landed. Pick a Warden power at the bottom, then click where to use it: ${powersLine(seen)}.${home}`,
    actions:
      seen.armedPower !== null && seen.armedPower !== undefined
        ? ['Click on enemy raiders or a damaged building to fire your power!']
        : [
            '1. Click Mend, Ward, or Thunderclap at the bottom',
            '2. Click a damaged building or group of raiders on your island',
          ],
    why: 'Thunderclap freezes raiders in place while your turrets blast them—and 0 Sigils earns you +1 Renown!',
    urgent: true,
    ...ptr,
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
      actions: [`Click "Go to your raid" on ${target}'s card on the right!`],
      why: 'Your troops stay on the skyship until you switch over and drop them.',
      urgent: false,
      uiTarget: { testid: `scout-${raid.defender}`, label: 'Go to your raid!' },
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
    const left = clock(secondsUntil(seen.world, raid.phaseEndsTick));
    return withAdvice(
      {
        id: 'scout',
        title: 'Scout their stronghold',
        how: 'Look it over while the clock runs: the stores hold the loot, and the defenses shoot back. When the assault begins, your troops can land.',
        actions: [
          `Assault begins in ${left}—look for weak spots on the island`,
          'Pick a side near their loot stores or Starheart crystal',
        ],
        why: 'Finding the weakest side before dropping saves half your army!',
        urgent: false,
      },
      advice,
    );
  }
  if (readySquads(seen.player) > 0) {
    const preferred =
      advice?.unit !== undefined &&
      seen.player.squads.some((s) => s.unitType === advice.unit && s.count > 0)
        ? advice.unit
        : seen.player.squads.find((s) => s.count > 0)?.unitType;
    const unitName =
      preferred === undefined ? 'a squad' : (seen.data.unit(preferred)?.name ?? 'a squad');
    const ptr =
      seen.armedKind === 'squad'
        ? { worldTarget: { kind: 'landingRing' as const, label: 'Click sandy ring to drop!' } }
        : preferred === undefined
          ? {}
          : { uiTarget: { testid: `squad-${preferred}`, label: `Pick ${unitName}!` } };
    return withAdvice(
      {
        id: 'landSquads',
        title: 'Land your troops',
        how: 'Pick a squad at the bottom, then click the sandy ring near the buildings you want. Each building brought down earns Renown, and stores give loot.',
        actions:
          seen.armedKind === 'squad'
            ? [
                'Click the sandy beach ring near the buildings you want to smash!',
                'Pro move: Press and drag from the sandy ring to a building to aim them!',
              ]
            : [
                `1. Click ${unitName} at the bottom`,
                '2. Click the sandy ring around the island to drop them',
              ],
        why: 'Drop tough frontline troops (like Cragbacks) first so turrets shoot them instead of your archers.',
        urgent: false,
        ...ptr,
      },
      advice,
    );
  }
  // Check if Paragon or Invocations are still ready to use during the fight!
  const paragon = seen.player.paragon;
  const paragonUnit =
    paragon?.unit === null || paragon?.unit === undefined
      ? undefined
      : seen.world.units.find((u) => u.id === paragon.unit);
  const paragonReadyToLand =
    paragon !== null &&
    paragon.revivesTick === null &&
    (paragonUnit === undefined || paragonUnit.island === seen.player.id) &&
    !seen.world.landings.some((l) => l.owner === seen.player.id && l.unitType === paragon.type);
  if (paragonReadyToLand) {
    const name = seen.data.paragon(paragon.type)?.name ?? 'your Paragon';
    return {
      id: 'watch',
      title: `Drop ${name} to lead the raid`,
      how: `Every squad has landed, and ${name} is still ready! Pick ${name} at the bottom, then click the sandy ring to send them in.`,
      actions:
        seen.armedKind === 'paragon'
          ? [`Click the sandy ring to land ${name}!`]
          : [`1. Click ${name} at the bottom`, '2. Click the sandy ring to drop your Hero!'],
      why: 'Your Hero is super strong and can smash turrets with special powers.',
      urgent: false,
      ...(seen.armedKind === 'paragon'
        ? { worldTarget: { kind: 'landingRing', label: `Drop ${name} here!` } }
        : { uiTarget: { testid: 'paragon', label: `Drop ${name}!` } }),
    };
  }
  const readyInv = seen.player.invocations.find((inv) => inv.count > 0);
  if (readyInv !== undefined) {
    const name = seen.data.invocation(readyInv.invocation)?.name ?? 'Invocation';
    return {
      id: 'watch',
      title: `Cast ${name} to help your army`,
      how: `Your troops are fighting, and you have ${name} ready! Pick it at the bottom, then click on the island to cast it.`,
      actions:
        seen.armedKind === 'invocation'
          ? [`Click on the island to cast ${name}!`]
          : [`1. Click ${name} at the bottom`, '2. Click where you want it to strike!'],
      why: 'Invocations can turn a close raid into a 3-Sigil Ruin victory.',
      urgent: false,
      ...(seen.armedKind === 'invocation'
        ? { worldTarget: { kind: 'raidTarget', label: `Click to cast ${name}!` } }
        : { uiTarget: { testid: `invocation-${readyInv.invocation}`, label: `Cast ${name}!` } }),
    };
  }
  const paragonDef = paragon === null ? undefined : seen.data.paragon(paragon.type);
  const paragonFighting =
    paragon !== null &&
    paragonDef !== undefined &&
    paragonUnit?.island === raid.island &&
    paragonUnit.hp > 0;
  if (paragonFighting) {
    const readyPower = paragonDef.powers.find((power) => {
      if (power.unlockTier > seen.player.tier) return false;
      const readyTick = paragon.powerReadyTicks[power.slot] ?? 0;
      if (seen.world.tick < readyTick) return false;
      return (
        (power.cost.skystone ?? 0) <= seen.player.resources.skystone &&
        (power.cost.aether ?? 0) <= seen.player.resources.aether &&
        (power.cost.starshards ?? 0) <= seen.player.resources.starshards
      );
    });
    if (readyPower !== undefined) {
      const targeted = readyPower.targeting === 'point';
      return {
        id: 'watch',
        title: `Fire ${paragonDef.name}'s ${readyPower.name}!`,
        how: targeted
          ? `${paragonDef.name} is fighting below and ${readyPower.name} is charged! Click ${readyPower.name} at the bottom, then click a target building inside the circle.`
          : `${paragonDef.name} is in the thick of battle and ${readyPower.name} is ready! Click ${readyPower.name} at the bottom to unleash it right now.`,
        actions:
          targeted && seen.armedKind === 'power'
            ? [`Click an enemy building or defense to unleash ${readyPower.name}!`]
            : targeted
              ? [
                  `1. Click ${readyPower.name} next to ${paragonDef.name} at the bottom`,
                  '2. Click a target building inside the ring',
                ]
              : [`Click ${readyPower.name} next to ${paragonDef.name} at the bottom!`],
        why: 'Hero powers smash walls, stun defenses, and turn tough raids into easy Sigils!',
        urgent: false,
        ...(targeted && seen.armedKind === 'power'
          ? { worldTarget: { kind: 'raidTarget', label: `Target for ${readyPower.name}!` } }
          : {
              uiTarget: {
                testid: `power-${readyPower.slot + 1}`,
                label: `Use ${readyPower.name}!`,
              },
            }),
      };
    }
  }
  return {
    id: 'watch',
    title: 'Your troops fight on their own',
    how: 'Every squad has landed. Watch them fight. Retreat brings home the troops still standing, and the raid ends by itself when its clock runs out.',
    actions: [
      'Watch your troops smash buildings—survivors fly home automatically!',
      'Right-click buildings to steer your Hero, or click Retreat after grabbing a Sigil to save survivors',
    ],
    why: 'Retreating early after grabbing a Sigil saves your surviving troops for the next raid.',
    urgent: false,
  };
}

/** What to do about a raid on a partner's stronghold, in a team match. */
function aidTip(seen: Seen, partner: number): GuideTip {
  const name = seatName(partner, seen.names);
  const who = seen.names === null ? 'Your partner' : `Your partner ${name}`;
  if (seen.view === 'aid') {
    const ptr = bestDefendPoint(seen, partner);
    return {
      id: 'aiding',
      title: "Help defend your partner's island",
      how: `Pick one of your Warden powers at the bottom, then click where to use it there: ${powersLine(seen)}. "Back to your stronghold" takes you home.`,
      actions:
        seen.armedPower !== null && seen.armedPower !== undefined
          ? ['Click raiders or a hurt building on your partner’s island!']
          : [
              '1. Click Mend, Ward, or Thunderclap at the bottom',
              '2. Click raiders or hurt buildings to help your partner',
            ],
      why: 'You and your partner share Renown—saving their island denies the rivals free points!',
      urgent: true,
      ...ptr,
    };
  }
  return {
    id: 'aid',
    title: 'Your partner is under raid',
    how: `${who} is being raided. Click "Help defend it" on your partner's card in the sky chart, then use your Warden powers there.`,
    actions: ['Click "Help defend it" on your partner’s card on the right!'],
    why: 'You can cast your own defense powers on your partner’s island to save them.',
    urgent: true,
    uiTarget: { testid: `aid-${partner}`, label: 'Help partner!' },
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
// After the first steps: ongoing expert coaching
// ---------------------------------------------------------------------------

/** The order the guide suggests kinds of building in: what protects, what earns, what trains. */
const BUILD_ORDER: readonly StructureDef['category'][] = ['defense', 'resource', 'army'];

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
    actions:
      seen.selectedStructureId === heart.id
        ? ['Click the Ascend button on the right!']
        : ['1. Click your Starheart crystal in the middle', '2. Click Ascend on the right'],
    why:
      gains.length === 0
        ? 'Higher tiers unlock stronger buildings, more army room, and elite troops!'
        : `Unlocks ${gains.join(', ')}—a huge power spike!`,
    urgent: false,
    ...upgradePoint(seen, heart.id, 'your Starheart', 'Ascend'),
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
      actions:
        seen.selectedStructureId === structure.id
          ? [`Click "${next.label}" on the right!`]
          : [`1. Click your ${def.name} on the island`, `2. Click "${next.label}" on the right`],
      why:
        troops.length === 0
          ? 'Upgrading your War Hall unlocks stronger troops!'
          : `Unlocks ${troops.join(', ')} to crush tougher enemy bases!`,
      urgent: false,
      ...upgradePoint(seen, structure.id, `your ${def.name}`, next.label),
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
    actions:
      seen.pickedPiece === card.type
        ? [`Click open green grass near your stores to place the ${card.name}!`]
        : [
            `1. Open ${tabName(card)} and pick ${card.name}`,
            '2. Place it near your stores or Starheart',
          ],
    why: 'Ground turrets cannot shoot flying troops—an anti-air tower stops flyers cold!',
    urgent: false,
    piece: card.type,
    ...piecePoint(seen, card.type, `Place ${card.name} near your base!`),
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
    actions:
      seen.pickedPiece === card.type
        ? ['Press and drag on the grass around your Starheart to paint walls!']
        : [
            `1. Open ${tabName(card)} and pick ${card.name}`,
            '2. Press and drag on the grass to draw walls around your center',
          ],
    why: 'Raiders get stuck chewing through walls while your turrets rain fire on them.',
    urgent: false,
    piece: card.type,
    ...piecePoint(seen, card.type, 'Press & drag here to paint walls!'),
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
    actions:
      seen.pickedPiece === card.type
        ? [`Click on the grass beside your defenses to hide the ${card.name}!`]
        : [
            `1. Open ${tabName(card)} and pick ${card.name}`,
            '2. Click where enemy raiders will walk',
          ],
    why: 'Hidden traps surprise enemy squads and wipe out clustered raiders in one blast!',
    urgent: false,
    piece: card.type,
    ...piecePoint(seen, card.type, `Hide ${card.name} here!`),
  };
}

/** Expert tip: re-arm sprung traps after a raid when affordable. */
function rearmTip(seen: Seen): GuideTip | null {
  if (seen.check({ type: 'rearmTraps' }) !== null) return null;
  return {
    id: 'rearm',
    title: 'Re-arm your sprung traps',
    how: 'One of your traps went off in a raid! Click Re-arm traps on the right so it is ready for the next attacker.',
    actions: ['Click the Re-arm traps button on the right!'],
    why: 'A sprung trap does nothing until you reset it—re-arming costs just a little Skystone.',
    urgent: false,
    uiTarget: { testid: 'rearm-traps', label: 'Re-arm traps!' },
  };
}

/** Expert tip: prepare an Invocation when the player has an Invocation Forge and none prepared. */
function forgeTip(seen: Seen): GuideTip | null {
  if (seen.player.invocations.length > 0 || seen.player.preparing.length > 0) return null;
  const forge = ownStructure(
    seen,
    (type) => seen.data.structure(type)?.role === 'preparesInvocations',
  );
  if (forge?.state !== 'active') return null;
  const inv = seen.data.data.invocations.find(
    (entry) => seen.check({ type: 'prepareInvocation', invocation: entry.id }) === null,
  );
  if (inv === undefined) return null;
  return {
    id: 'prepareSpell',
    title: `Prepare ${inv.name} for your next raid`,
    how: `Your Invocation Forge is ready! Click it on your island, then click ${inv.name} to brew a skyship spell for your next attack.`,
    actions:
      seen.selectedStructureId === forge.id
        ? [`Click ${inv.name} on the right panel to start brewing!`]
        : ['1. Click your Invocation Forge on the island', `2. Click ${inv.name} to prepare it`],
    why: 'Skyship spells (Invocations) let you blast tough turrets or heal your army anywhere on a raid!',
    urgent: false,
    ...(seen.selectedStructureId === forge.id
      ? { uiTarget: { testid: `prepare-${inv.id}`, label: `Brew ${inv.name}!` } }
      : {
          worldTarget: {
            kind: 'structure',
            structure: forge.id,
            label: 'Click Invocation Forge!',
          },
        }),
  };
}

/** Expert tip: start Research when a Research Spire stands idle and something can be upgraded. */
function researchTip(seen: Seen): GuideTip | null {
  if (seen.player.researching !== null) return null;
  const spire = ownStructure(seen, (type) => seen.data.structure(type)?.role === 'researches');
  if (spire?.state !== 'active') return null;
  const unit = seen.data.data.units.find(
    (entry) => seen.check({ type: 'startResearch', subject: entry.id }) === null,
  );
  if (unit === undefined) return null;
  return {
    id: 'research',
    title: `Upgrade your ${unit.name} at the Research Spire`,
    how: `Your Research Spire is idle! Click it on your island, then research ${unit.name} to make every squad of them stronger for the rest of the match.`,
    actions:
      seen.selectedStructureId === spire.id
        ? [`Click ${unit.name} in the Research list on the right!`]
        : ['1. Click your Research Spire on the island', `2. Click ${unit.name} to upgrade them`],
    why: 'Researched troops deal more damage and survive much longer on every raid!',
    urgent: false,
    ...(seen.selectedStructureId === spire.id
      ? { uiTarget: { testid: `research-${unit.id}`, label: `Research ${unit.name}!` } }
      : {
          worldTarget: {
            kind: 'structure',
            structure: spire.id,
            label: 'Click Research Spire!',
          },
        }),
  };
}

/** Expert tip: put a squad inside an empty Garrison Hall to defend your island. */
function garrisonTip(seen: Seen): GuideTip | null {
  const hall = ownStructure(seen, (type) => seen.data.structure(type)?.role === 'holdsGarrison');
  if (hall?.state !== 'active') return null;
  const filled = seen.player.garrison.some((g) => g.count > 0);
  if (filled) return null;
  const stock = seen.player.squads.find(
    (s) =>
      s.count > 0 &&
      seen.check({ type: 'garrisonSquad', unitType: s.unitType, host: seen.player.id }) === null,
  );
  if (stock === undefined) return null;
  const name = seen.data.unit(stock.unitType)?.name ?? 'a squad';
  return {
    id: 'garrison',
    title: 'Station defenders in your Garrison Hall',
    how: `Click your Garrison Hall on your island, then send ${name} inside. They jump out automatically to fight raiders!`,
    actions:
      seen.selectedStructureId === hall.id
        ? [`Click ${name} on the right to station them inside!`]
        : ['1. Click your Garrison Hall on the island', `2. Click ${name} to garrison them`],
    why: 'Garrisoned defenders ambush enemy raiders and return to the hall after every battle!',
    urgent: false,
    ...(seen.selectedStructureId === hall.id
      ? { uiTarget: { testid: `garrison-${stock.unitType}`, label: `Station ${name}!` } }
      : {
          worldTarget: {
            kind: 'structure',
            structure: hall.id,
            label: 'Click Garrison Hall!',
          },
        }),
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
        actions:
          seen.pickedPiece === card.type
            ? [`Click open green grass on your island to place the ${card.name}!`]
            : [
                `1. Pick ${card.name} in the ${tabName(card)} tab below`,
                '2. Click open green grass on your island',
              ],
        why: what,
        urgent: false,
        piece: card.type,
        ...piecePoint(seen, card.type, `Place ${card.name} here!`),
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
        actions:
          seen.selectedStructureId === structure.id
            ? [`Click "${next.label}" on the right!`]
            : [`1. Click your ${def.name} on the island`, `2. Click "${next.label}" on the right`],
        why: 'Higher-level buildings hit harder, survive longer, and gather more resources!',
        urgent: false,
        ...upgradePoint(seen, structure.id, `your ${def.name}`, next.label),
      };
    }
  }
  return null;
}

/** Tier II+ milestone: build an Invocation Forge so the player unlocks skyship raid spells. */
function buildForgeTip(seen: Seen): GuideTip | null {
  if (has(seen, (type) => seen.data.structure(type)?.role === 'preparesInvocations')) return null;
  const card = placeable(seen, (def) => def.role === 'preparesInvocations');
  if (card === null) return null;
  return {
    id: 'buildForge',
    title: `Build an ${card.name}`,
    how: `You unlocked skyship spells! Pick the ${card.name} in the ${tabName(card)} tab, then click open grass on your island.`,
    actions:
      seen.pickedPiece === card.type
        ? [`Click open green grass on your island to place the ${card.name}!`]
        : [
            `1. Open the ${tabName(card)} tab and pick ${card.name}`,
            '2. Click open green grass on your island',
          ],
    why: 'The Invocation Forge brews spells like Starstrike and Mending Light that you can cast anywhere during a raid!',
    urgent: false,
    piece: card.type,
    ...piecePoint(seen, card.type, `Place ${card.name} on green grass!`),
  };
}

/** Tier II+ milestone: build a Research Spire for permanent troop and spell upgrades. */
function buildResearchTip(seen: Seen): GuideTip | null {
  if (has(seen, (type) => seen.data.structure(type)?.role === 'researches')) return null;
  const card = placeable(seen, (def) => def.role === 'researches');
  if (card === null) return null;
  return {
    id: 'buildResearch',
    title: `Build a ${card.name}`,
    how: `Make every troop stronger permanently! Pick the ${card.name} in the ${tabName(card)} tab, then place it on open grass.`,
    actions:
      seen.pickedPiece === card.type
        ? [`Click open green grass on your island to place the ${card.name}!`]
        : [
            `1. Open the ${tabName(card)} tab and pick ${card.name}`,
            '2. Click open green grass on your island',
          ],
    why: 'Research upgrades boost the damage and health of every squad you train for the rest of the match!',
    urgent: false,
    piece: card.type,
    ...piecePoint(seen, card.type, `Place ${card.name} on green grass!`),
  };
}

/** Tier III+ milestone: build a Garrison Hall so defending squads ambush enemy raiders. */
function buildGarrisonTip(seen: Seen): GuideTip | null {
  if (has(seen, (type) => seen.data.structure(type)?.role === 'holdsGarrison')) return null;
  const card = placeable(seen, (def) => def.role === 'holdsGarrison');
  if (card === null) return null;
  return {
    id: 'buildGarrison',
    title: `Build a ${card.name}`,
    how: `Tier III unlocks defending squads! Pick the ${card.name} in the ${tabName(card)} tab, then place it near your Starheart.`,
    actions:
      seen.pickedPiece === card.type
        ? [`Click open grass near your Starheart to place the ${card.name}!`]
        : [
            `1. Open the ${tabName(card)} tab and pick ${card.name}`,
            '2. Place it near your Starheart crystal',
          ],
    why: 'Troops stationed inside a Garrison Hall jump out to fight raiders and return safely after every raid!',
    urgent: false,
    piece: card.type,
    ...piecePoint(seen, card.type, `Place ${card.name} near your center!`),
  };
}

/** Build extra storage when Skystone, Aether, or Starshards are nearly overflowing. */
function storageTip(seen: Seen): GuideTip | null {
  const checks: readonly {
    readonly resource: 'skystone' | 'aether' | 'starshards';
    readonly structureType: string;
    readonly label: string;
  }[] = [
    { resource: 'skystone', structureType: 'stoneVault', label: 'Skystone' },
    { resource: 'aether', structureType: 'aetherCistern', label: 'Aether' },
    { resource: 'starshards', structureType: 'shardReliquary', label: 'Starshards' },
  ];
  for (const entry of checks) {
    const held = seen.player.resources[entry.resource];
    const room = seen.player.storage[entry.resource];
    if (room <= 0 || held * 100 < room * 85) continue;
    const card = placeable(seen, (def) => def.id === entry.structureType);
    if (card === null) continue;
    return {
      id: 'storage',
      title: `Build a ${card.name}`,
      how: `Your ${entry.label} storage is almost full! Pick a ${card.name} in the ${tabName(card)} tab so you don't waste income or raid loot.`,
      actions:
        seen.pickedPiece === card.type
          ? [`Click open green grass on your island to place the ${card.name}!`]
          : [
              `1. Open the ${tabName(card)} tab and pick ${card.name}`,
              '2. Click open green grass on your island',
            ],
      why: `Extra ${entry.label} storage protects your income and lets you save up for higher Ascension tiers!`,
      urgent: false,
      piece: card.type,
      ...piecePoint(seen, card.type, `Place ${card.name} here!`),
    };
  }
  return null;
}

/** Mid/late-game: upgrade the Sky Dock so the skyship recharges faster between raids. */
function skyDockTip(seen: Seen): GuideTip | null {
  const dock = ownStructure(seen, (type) => seen.data.structure(type)?.role === 'launchesRaids');
  if (dock === undefined || dock.level >= seen.player.tier) return null;
  const def = seen.data.structure(dock.type);
  if (def === undefined) return null;
  const next = upgradeOf(seen.world, seen.data, seen.player, dock, seen.check);
  if (!next?.ready) return null;
  return {
    id: 'upgradeSkyDock',
    title: `Upgrade your ${def.name}`,
    how: `Click your ${def.name} on your island, then click "${next.label}". A higher-level Sky Dock recharges your skyship faster between raids.`,
    actions:
      seen.selectedStructureId === dock.id
        ? [`Click "${next.label}" on the right!`]
        : [`1. Click your ${def.name} on the island`, `2. Click "${next.label}" on the right`],
    why: 'Faster skyship recharges mean more raids and more Renown before the match timer runs out!',
    urgent: false,
    ...upgradePoint(seen, dock.id, `your ${def.name}`, next.label),
  };
}

/** Team mode expert tip: reinforce an empty partner Garrison Hall when you have spare squads. */
function partnerGarrisonTip(seen: Seen): GuideTip | null {
  if (readySquads(seen.player) < 3) return null;
  for (const other of seen.world.players) {
    if (other.id === seen.player.id || other.team !== seen.player.team) continue;
    const hasActiveHall = seen.world.structures.some(
      (s) =>
        s.owner === other.id &&
        s.state === 'active' &&
        seen.data.structure(s.type)?.role === 'holdsGarrison',
    );
    if (!hasActiveHall || other.garrison.some((g) => g.count > 0)) continue;
    const stock = seen.player.squads.find(
      (s) =>
        s.count > 0 &&
        seen.check({ type: 'garrisonSquad', unitType: s.unitType, host: other.id }) === null,
    );
    if (stock === undefined) continue;
    const unitName = seen.data.unit(stock.unitType)?.name ?? 'a squad';
    const who = seen.names === null ? 'your partner' : seatName(other.id, seen.names);
    return {
      id: 'partnerGarrison',
      title: `Send a defender to ${who}'s Garrison Hall`,
      how: `You have squads ready and ${who}'s Garrison Hall is empty! Click ${unitName} under their card on the right to send defenders to protect them.`,
      actions: [`Click ${unitName} on ${who}'s card on the right!`],
      why: 'Defending your partner earns your team Clean Defense Renown and denies rivals easy points!',
      urgent: false,
      uiTarget: { testid: `send-hall-${other.id}-${stock.unitType}`, label: 'Reinforce partner!' },
    };
  }
  return null;
}

/** Train-more-troops tip, shared between Founding truce prep and ongoing coaching. */
function trainMoreTip(seen: Seen, target: number | null): GuideTip | null {
  if (!trainable(seen) || seen.player.training.length >= 2) return null;
  const advice = trainAdvice(seen, target);
  const unitId = firstTrainableUnit(seen, advice?.unit);
  const unitName = unitId === null ? 'a troop' : (seen.data.unit(unitId)?.name ?? 'a troop');
  return withAdvice(
    {
      id: 'trainMore',
      title: 'Train more troops',
      how: 'Click a troop in the Army list on the right. Each click trains one squad. A bigger army brings down more on a raid.',
      actions: [`Click ${unitName} in the Army list on the right!`],
      why: 'Sending a full army earns more Sigils and loses fewer troops.',
      urgent: false,
      ...(unitId === null
        ? {}
        : { uiTarget: { testid: `train-${unitId}`, label: `Train ${unitName}!` } }),
    },
    advice,
  );
}

/** Live Sky-Drop coaching: points straight at a glowing relic resting on your island! */
function skyDropTip(seen: Seen): GuideTip | null {
  if (seen.view !== 'home') return null;
  const drop = seen.world.skyDrops.find((entry) => entry.island === seen.player.id);
  if (drop === undefined) return null;
  const reward =
    drop.kind === 'skystone'
      ? `+${drop.amount} Skystone`
      : drop.kind === 'aether'
        ? `+${drop.amount} Aether`
        : drop.kind === 'starshards'
          ? `+${drop.amount} Starshards`
          : `-${drop.amount}s faster Skyship & builds`;
  const name =
    drop.kind === 'skystone'
      ? 'Skystone Meteor'
      : drop.kind === 'aether'
        ? 'Aether Crystal'
        : drop.kind === 'starshards'
          ? 'Starshard Comet'
          : 'Chrono Spark';
  return {
    id: 'skyDrop',
    title: `Claim the ${name}!`,
    how: `A glowing ${name} just crashed onto your island! Click it right now before it fades to grab ${reward}.`,
    actions: [`Click the glowing ${name} orb on your island for ${reward}!`],
    why: 'Sky-Drops fall regularly during lulls—grabbing them speeds up your economy, Starshards, and Skyship!',
    urgent: false,
    uiTarget: { testid: `skydrop-${drop.id}`, label: `Claim ${reward}!` },
  };
}

/**
 * Active coaching during the Founding truce (or while the Starheart is ascending)
 * so the player is guided through Tier II upgrades, Sky-Drops, spells, research,
 * walls, traps, defenses, and training instead of waiting idly for raiding to unlock.
 */
function foundingPrepTip(seen: Seen): GuideTip | null {
  const ascend = ascendTip(seen);
  if (ascend !== null) return ascend;
  const drop = skyDropTip(seen);
  if (drop !== null) return drop;
  const hall = warHallTip(seen);
  if (hall !== null) return hall;
  const services = forgeTip(seen) ?? researchTip(seen) ?? garrisonTip(seen);
  if (services !== null) return services;

  if (seen.player.wisps > seen.player.wispsBusy) {
    const build =
      wallsTip(seen) ??
      buildForgeTip(seen) ??
      buildResearchTip(seen) ??
      buildGarrisonTip(seen) ??
      trapTip(seen) ??
      storageTip(seen) ??
      buildTip(seen) ??
      skyDockTip(seen) ??
      upgradeTip(seen);
    if (build !== null) return withAdvice(build, fullAdvice(seen, 'skystone'));
  }

  return trainMoreTip(seen, null);
}

/** How many more Renown the player's team needs to hit the victory goal, if set. */
function renownNeededLine(seen: Seen): string {
  const goal = seen.world.match.renownTarget;
  if (goal === null) return '';
  const teamTotal = seen.world.players
    .filter((p) => p.team === seen.player.team)
    .reduce((sum, p) => sum + p.renown, 0);
  const need = Math.max(0, goal - teamTotal);
  return need > 0 ? ` You only need ${need} more Renown to win immediately!` : '';
}

/** What to do once the first steps are done and no raid is going on. */
function nextTip(seen: Seen): GuideTip {
  const { world, player } = seen;
  const ascend = ascendTip(seen);
  if (ascend !== null) return ascend;
  const drop = skyDropTip(seen);
  if (drop !== null) return drop;
  const hall = warHallTip(seen);
  if (hall !== null) return hall;
  const rearm = rearmTip(seen);
  if (rearm !== null) return rearm;

  // Expert tip: join a partner's active raid in Teams mode!
  const partnerRaid = world.raids.find(
    (raid) =>
      raid.phase !== 'ended' &&
      raid.attackers.some(
        (seat) => seat !== player.id && world.players[seat]?.team === player.team,
      ) &&
      buildLaunch(world, seen.data, player, raid.defender, seen.check).ready,
  );
  if (partnerRaid !== undefined && readySquads(player) >= 2) {
    const rivalName = seatName(partnerRaid.defender, seen.names);
    return {
      id: 'attack',
      title: `Join your partner's raid on ${rivalName}!`,
      how: `Your partner is attacking ${rivalName} right now! Click Join on ${rivalName}'s card in the sky chart to fight side by side.`,
      actions: [`Click Join on ${rivalName}'s card on the right!`],
      why: 'Joint raids overwhelm defenses fast and earn Renown for your whole team!',
      urgent: false,
      uiTarget: { testid: `scout-${partnerRaid.defender}`, label: 'Join partner raid!' },
    };
  }

  const target = bestTarget(seen);
  const ready = readySquads(player);
  const inStarfall = world.match.phase === 'starfall';
  // An army is worth sending when it fills most of its room, or cannot grow now.
  const strong =
    ready >= 3 ||
    player.armyUsed * 10 >= player.armyCapacity * 7 ||
    !trainable(seen) ||
    (inStarfall && ready >= 2);
  const starfall = inStarfall
    ? ' It is Starfall: every Renown counts DOUBLE and skyships recharge twice as fast!'
    : '';
  const goalLine = renownNeededLine(seen);
  if (target !== null && strong) {
    const name = seatName(target, seen.names);
    return {
      id: 'attack',
      title: inStarfall ? 'STARFALL (2× Renown!) — Attack now!' : 'Attack: your army is ready',
      how: `Click Raid on ${name}'s card in the sky chart. ${name} has the most loot on offer.${starfall}`,
      actions: [
        `Click Raid on ${name}'s card on the right!`,
        'Land your troops on the weakest side, then use Hero powers & spells',
      ],
      why: `${name} has the biggest pile of loot right now.${starfall}${goalLine}`,
      urgent: false,
      uiTarget: {
        testid: `scout-${target}`,
        label: inStarfall ? '2× Renown Raid!' : `Raid ${name}!`,
      },
    };
  }
  const train = trainMoreTip(seen, target);
  if (train !== null) return train;

  if (player.wisps > player.wispsBusy) {
    // What the stronghold lacks comes before more of what it has.
    const build =
      antiAirTip(seen) ??
      wallsTip(seen) ??
      trapTip(seen) ??
      buildForgeTip(seen) ??
      buildResearchTip(seen) ??
      buildGarrisonTip(seen) ??
      storageTip(seen) ??
      buildTip(seen) ??
      skyDockTip(seen) ??
      upgradeTip(seen);
    if (build !== null) return withAdvice(build, fullAdvice(seen, 'skystone'));
  }
  // Ongoing expert mastery coaching when Wisps are busy or army is building up.
  const expert =
    forgeTip(seen) ?? researchTip(seen) ?? garrisonTip(seen) ?? partnerGarrisonTip(seen);
  if (expert !== null) return expert;

  if (target !== null) {
    const name = seatName(target, seen.names);
    return withAdvice(
      {
        id: 'attackSmall',
        title: inStarfall ? 'Starfall 2× — You can raid now!' : 'You can raid now',
        how: `Click Raid on ${name}'s card in the sky chart, or train a few more troops first.${starfall}`,
        actions: [`Click Raid on ${name}'s card on the right—or wait for more troops!`],
        why: `Even a quick raid can grab loot and Renown.${starfall}${goalLine}`,
        urgent: false,
        uiTarget: { testid: `scout-${target}`, label: `Raid ${name}!` },
      },
      trainAdvice(seen, target),
    );
  }
  if (world.match.phase === 'founding') {
    const left = clock(secondsUntil(world, world.match.phaseEndsTick));
    return {
      id: 'truce',
      title: 'Build up during the truce',
      how: `Nobody can raid until Founding ends, in ${left}. Put up defenses and walls now, so that the first raid on you is a fight, and train troops.`,
      actions: [
        `Truce ends in ${left}—build defenses, walls, and troops!`,
        'When the truce ends, click Raid on a rival',
      ],
      why: 'A well-built base during the truce protects your loot and earns Clean Defense Renown.',
      urgent: false,
    };
  }
  if (player.raid === null && world.tick < player.skyshipReadyTick) {
    const left = clock(secondsUntil(world, player.skyshipReadyTick));
    return {
      id: 'skyshipBack',
      title: 'Your skyship is on its way back',
      how: `It can raid again in ${left}. Meanwhile, train troops and build.`,
      actions: [`Skyship ready in ${left}—spend Skystone & Aether while it returns!`],
      why: 'Never let your resources sit idle while your skyship recharges.',
      urgent: false,
    };
  }
  return withAdvice(
    {
      id: 'busy',
      title: 'Your stronghold is busy',
      how: 'Your Wisps are building and your troops are training. Raid when your army is ready, and watch the sky chart for rivals.',
      actions: [
        'Everything is humming along—watch your resources & rivals on the right!',
        'Click "What is everything?" anytime to inspect any part of the screen',
      ],
      why: `Keep your Wisps working and your army raiding to stay ahead.${goalLine}`,
      urgent: false,
    },
    fullAdvice(seen, 'skystone') ?? fullAdvice(seen, 'aether'),
  );
}

// ---------------------------------------------------------------------------
// The whole guide
// ---------------------------------------------------------------------------

export interface GuideModel {
  /** Which mode this tutorial is coaching. */
  readonly mode: ScenarioKind;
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

function stepToTip(seen: Seen, step: Step): GuideTip {
  const ptr = step.point?.(seen) ?? {};
  return {
    id: step.id,
    title: step.title,
    how: step.how(seen),
    actions: step.actions(seen),
    why: step.why(seen),
    urgent: false,
    ...(step.piece === undefined ? {} : { piece: step.piece }),
    ...ptr,
  };
}

/**
 * Picks the best live coaching tip while working through the opening checklist:
 * never leaves the player stalled while the Starheart is ascending or while
 * waiting for the Founding truce to end, and lets them raid for loot during
 * Open War if they need resources to afford Tier II Ascension.
 */
function activeStepTip(seen: Seen, step: Step): GuideTip {
  if (step.id === 'ascend') {
    const heart = ownStructure(seen, (type) => seen.data.structure(type)?.category === 'core');
    if (heart?.state === 'upgrading') {
      const prep = foundingPrepTip(seen);
      if (prep !== null) return prep;
      const left =
        heart.stateEndsTick === null
          ? 'soon'
          : `in ${clock(secondsUntil(seen.world, heart.stateEndsTick))}`;
      return {
        id: 'ascendWait',
        title: 'Starheart ascending to tier II',
        how: `Great job! Your Starheart finishes upgrading ${left}, unlocking a 3rd Builder Wisp, 35 army room, skyship spells, and Research.`,
        actions: [`Finishes ${left}—your Wisps and army are already busy!`],
        why: 'Ascending during the truce puts you a full Tier ahead as soon as Open War opens!',
        urgent: false,
      };
    }
    // If Open War already started and the player spent their Skystone before ascending,
    // let them raid for loot instead of getting stuck waiting for income.
    if (seen.world.match.phase !== 'founding' && heart !== undefined) {
      const next = upgradeOf(seen.world, seen.data, seen.player, heart, seen.check);
      const raidStep = STEPS.find((entry) => entry.id === 'raid');
      if (
        !next?.ready &&
        raidStep !== undefined &&
        !raidStep.done(seen) &&
        bestTarget(seen) !== null
      ) {
        return stepToTip(seen, raidStep);
      }
    }
  }

  if (step.id === 'raid' && seen.world.match.phase === 'founding') {
    const prep = foundingPrepTip(seen);
    if (prep !== null) return prep;
  }

  return stepToTip(seen, step);
}

/** The guide for a seat, as the match or solo mode stands. */
export function guideOf(
  world: WorldView,
  data: DataIndex,
  player: PlayerView,
  extras: GuideExtras,
): GuideModel {
  const scenario = extras.scenario ?? 'skirmish';
  const seen: Seen = { world, data, player, ...extras, scenario };

  if (scenario === 'provingGround' || scenario === 'ownRaid') {
    const pg = provingGroundSteps();
    const steps = pg.map((step) => ({ id: step.id, title: step.title, done: step.done(seen) }));
    const at = steps.findIndex((step) => !step.done);
    const step = at < 0 ? undefined : pg[at];
    const raid = world.raids[0];
    const next: GuideTip =
      step !== undefined
        ? stepToTip(seen, step)
        : raid !== undefined && raid.phase !== 'ended'
          ? raidTip(seen, raid)
          : {
              id: 'pgComplete',
              title: 'Awesome raiding!',
              how: 'You mastered raiding! Try a full Skirmish, Free-for-All, Team Match, or build your own stronghold next.',
              actions: ['Click Play again, or open Menu to try another game mode!'],
              why: 'Everything you just learned works the exact same way in full matches.',
              urgent: false,
            };
    return {
      mode: scenario,
      steps,
      done: steps.filter((entry) => entry.done).length,
      learning: step !== undefined,
      next,
    };
  }

  if (scenario === 'builder') {
    const bld = builderSteps();
    const steps = bld.map((step) => ({ id: step.id, title: step.title, done: step.done(seen) }));
    const at = steps.findIndex((step) => !step.done);
    const step = at < 0 ? undefined : bld[at];
    return {
      mode: scenario,
      steps,
      done: steps.filter((entry) => entry.done).length,
      learning: step !== undefined,
      next: step === undefined ? null : stepToTip(seen, step),
    };
  }

  const steps = STEPS.map((step) => ({ id: step.id, title: step.title, done: step.done(seen) }));
  const at = steps.findIndex((step) => !step.done);
  const step = at < 0 ? undefined : STEPS[at];
  const raid = raidNow(seen);
  const next: GuideTip = raid ?? (step !== undefined ? activeStepTip(seen, step) : nextTip(seen));
  return {
    mode: scenario,
    steps,
    done: steps.filter((entry) => entry.done).length,
    learning: step !== undefined,
    next,
  };
}
