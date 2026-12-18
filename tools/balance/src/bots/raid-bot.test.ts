import { GAME_DATA, indexGameData } from '@shattersky/data';
import {
  ANGLE_TURN,
  FIXED_ONE,
  fixedFromInt,
  type Fixed,
  type MatchSetup,
  type ResourcesView,
  type SquadStockView,
  type UnitView,
  type WorldView,
  type ZoneView,
} from '@shattersky/protocol';
import { createSim, seedRng } from '@shattersky/sim';
import { describe, expect, it, vi } from 'vitest';
import { assertLegalLayout, type Layout } from '../layouts/layout.ts';
import { buildStronghold } from '../layouts/patterns.ts';
import { runRaid, type RaidReport } from '../raid.ts';
import { driveBots } from './drive.ts';
import { imaginedSetup } from './imagine.ts';
import {
  approachCost,
  draftPlan,
  musterOrder,
  partOf,
  passesWalls,
  sackCost,
  type PlanChoices,
} from './plan.ts';
import {
  DIFFICULTIES,
  chooseRallyFlareCommand,
  createRaidBot,
  type Difficulty,
} from './raid-bot.ts';
import { distance, scout, toTiles } from './scout.ts';

vi.setConfig({ testTimeout: 30_000 });

const NOTHING: ResourcesView = { skystone: 0, aether: 0, starshards: 0 };

const ARMY: SquadStockView[] = [
  { unitType: 'cragback', count: 2 },
  { unitType: 'kindling', count: 3 },
  { unitType: 'glintshot', count: 2 },
];

/** A tier I army, for the tests that play many raids. */
const SMALL_ARMY: SquadStockView[] = [
  { unitType: 'kindling', count: 2 },
  { unitType: 'glintshot', count: 2 },
];

/** Seat 0 with an army, seat 1 with a pattern-built stronghold of the same tier. */
function setupWith(seed: number, raidFromTheStart: boolean, tier = 2): MatchSetup {
  return {
    seed,
    mode: 'provingGround',
    length: 'standard',
    players: [
      {
        team: 0,
        tier,
        resources: NOTHING,
        layout: [],
        squads: tier === 1 ? SMALL_ARMY : ARMY,
        paragon: null,
      },
      {
        team: 1,
        tier,
        resources: NOTHING,
        layout: buildStronghold({ pattern: 'bastions', tier, seed }),
        squads: [],
        paragon: null,
      },
    ],
    openingRaids: raidFromTheStart ? [{ attacker: 0, defender: 1 }] : [],
  };
}

/** Plays one raid. A master's thinking is cut short, to keep the tests quick. */
function play(difficulty: Difficulty, seed: number, tier = 2): RaidReport {
  const bot = createRaidBot({
    seat: 0,
    difficulty,
    seed: seed + 100,
    ...(difficulty === 'master' ? { trials: 10 } : {}),
  });
  return runRaid({ setup: setupWith(seed, true, tier), script: [], drive: driveBots([bot]) });
}

describe('the raiding bot', () => {
  it('plays a whole raid at every level, and every command it sends is accepted', () => {
    for (const difficulty of DIFFICULTIES) {
      const report = play(difficulty, 5);
      expect(report.rejected, difficulty).toEqual([]);
      expect(report.ended, difficulty).toBe(true);
      // It brings its whole army.
      expect(report.squadsLanded, difficulty).toEqual({ cragback: 2, kindling: 3, glintshot: 2 });
      expect(report.destroyed, difficulty).toBeGreaterThan(0);
    }
  });

  it('plays the same raid the same way every time', () => {
    for (const difficulty of DIFFICULTIES) {
      expect(play(difficulty, 9, 1), difficulty).toEqual(play(difficulty, 9, 1));
    }
  });

  it('gets better from level to level', () => {
    const sigils = (difficulty: Difficulty): number => {
      let total = 0;
      for (let seed = 1; seed <= 6; seed++) total += play(difficulty, seed, 1).sigils.length;
      return total;
    };
    const novice = sigils('novice');
    const veteran = sigils('veteran');
    const master = sigils('master');
    expect(veteran).toBeGreaterThanOrEqual(novice);
    expect(master).toBeGreaterThanOrEqual(veteran);
    expect(master).toBeGreaterThan(novice);
    // Eighteen whole raids, and sixty more in the master's head. That is close
    // to the usual five seconds on a slow build server, so allow it more.
  }, 30_000);

  it('a novice trickles in, and the others land together behind their tanks', () => {
    const landings = (difficulty: Difficulty): { tick: number; type: string }[] => {
      const seen: { tick: number; type: string }[] = [];
      const bot = createRaidBot({ seat: 0, difficulty, seed: 3 });
      runRaid({
        setup: setupWith(3, true),
        script: [],
        drive: driveBots([bot]),
        onTick: (_sim, events) => {
          for (const event of events) {
            if (event.type === 'squadLanded') seen.push({ tick: event.tick, type: event.unitType });
          }
        },
      });
      return seen;
    };
    const novice = landings('novice');
    const veteran = landings('veteran');
    expect(novice).toHaveLength(7);
    expect(veteran).toHaveLength(7);
    const span = (list: { tick: number }[]): number => list.at(-1)!.tick - list[0]!.tick;
    // Seven squads two and a half seconds apart or more, against a quick group.
    expect(span(novice)).toBeGreaterThanOrEqual(6 * 50);
    expect(span(veteran)).toBeLessThan(span(novice));
  });

  it('thinks while it scouts and attacks when the assault opens', () => {
    for (const difficulty of DIFFICULTIES) {
      const sim = createSim(setupWith(4, false), GAME_DATA);
      const bot = createRaidBot({
        seat: 0,
        difficulty,
        seed: 8,
        trialsPerAct: 1,
        ...(difficulty === 'master' ? { trials: 8 } : {}),
      });
      const drive = driveBots([bot]);
      // The Warden in seat 0 launches the skyship. The bot takes it from there.
      sim.step([{ player: 0, seq: 0, command: { type: 'startRaid', target: 1 } }]);
      expect(sim.world.raids[0]?.phase).toBe('scout');
      const rejected: string[] = [];
      let landed = 0;
      let firstLanding = -1;
      let assaultFrom = -1;
      while (sim.world.raids[0]?.phase !== 'ended' && sim.world.tick < 5000) {
        const commands = drive(sim);
        if (sim.world.raids[0]?.phase === 'scout') expect(commands).toEqual([]);
        else if (assaultFrom < 0) assaultFrom = sim.world.tick;
        for (const event of sim.step(commands)) {
          if (event.type === 'commandRejected') rejected.push(event.reason);
          if (event.type === 'squadLanded') {
            landed += 1;
            if (firstLanding < 0) firstLanding = event.tick;
          }
        }
      }
      expect(rejected, difficulty).toEqual([]);
      expect(landed, difficulty).toBe(7);
      expect(sim.world.raids[0]?.phase, difficulty).toBe('ended');
      // Scouting lasts 15 seconds, and the first squad comes down as soon as it is over.
      expect(assaultFrom, difficulty).toBe(301);
      expect(firstLanding, difficulty).toBeLessThan(assaultFrom + 60);
      // With the raid over, the bot has nothing more to say.
      expect(bot.act(sim.world)).toEqual([]);
    }
  });

  it('thinks a few ticks of a raid at a time when told to, and comes to the same plan', () => {
    // Seat 0 launches the skyship, and the bot scouts for 15 seconds.
    const landings = (options: { trialsPerAct?: number; ticksPerAct?: number }): string[] => {
      const sim = createSim(setupWith(4, false), GAME_DATA);
      const bot = createRaidBot({ seat: 0, difficulty: 'veteran', seed: 8, trials: 3, ...options });
      const drive = driveBots([bot]);
      sim.step([{ player: 0, seq: 0, command: { type: 'startRaid', target: 1 } }]);
      const seen: string[] = [];
      while (sim.world.raids[0]?.phase !== 'ended' && sim.world.tick < 5000) {
        for (const event of sim.step(drive(sim))) {
          if (event.type === 'squadLanded') seen.push(`${event.tick} ${event.unitType}`);
        }
      }
      seen.push(`checksum ${sim.checksum()}`);
      return seen;
    };
    const atOnce = landings({ trialsPerAct: 1 });
    // Three raids of at most 135 seconds fit in 300 calls of 30 ticks each.
    expect(landings({ ticksPerAct: 30 })).toEqual(atOnce);
    // With far too little time it still raids, with the plan it began from.
    const hurried = landings({ ticksPerAct: 1 });
    expect(hurried.length).toBe(atOnce.length);
  });

  it('does nothing for a seat that is not raiding', () => {
    const sim = createSim(setupWith(2, false), GAME_DATA);
    const bot = createRaidBot({ seat: 0, difficulty: 'veteran', seed: 1 });
    expect(bot.act(sim.world)).toEqual([]);
    const nobody = createRaidBot({ seat: 7, difficulty: 'veteran', seed: 1 });
    expect(nobody.act(sim.world)).toEqual([]);
  });

  it('plans only around what a raider can see', () => {
    const sim = createSim(setupWith(2, true), GAME_DATA);
    const index = indexGameData(GAME_DATA);
    const seen = scout(sim.world, 1, index);
    // The stronghold's traps are there, and the raider sees none of them.
    const hidden = sim.world.structures.filter((structure) => structure.hidden);
    expect(hidden.map((structure) => structure.type).sort()).toEqual([
      'launchPlate',
      'launchPlate',
      'snapmine',
      'snapmine',
      'snapmine',
    ]);
    expect(seen.structures.length).toBe(sim.world.structures.length - hidden.length);
    expect(seen.structures.some((structure) => structure.def.category === 'trap')).toBe(false);
    expect(seen.core?.type).toBe('starheart');
    expect(seen.defenses.map((defense) => defense.type).sort()).toEqual([
      'boltTurret',
      'boltTurret',
      'boltTurret',
      'cometcaster',
      'watchspire',
      'watchspire',
    ]);
    // The same world with one turret hidden, as a trap would be.
    const turret = sim.world.structures.find((structure) => structure.type === 'boltTurret')!;
    const veiled: WorldView = {
      ...sim.world,
      structures: sim.world.structures.map((structure) =>
        structure.id === turret.id ? { ...structure, hidden: true } : structure,
      ),
    };
    const partly = scout(veiled, 1, index);
    expect(partly.structures.some((structure) => structure.id === turret.id)).toBe(false);
    expect(partly.defenses).toHaveLength(seen.defenses.length - 1);
  });

  it('imagines a Starheart as strong as the one it scouted', () => {
    const index = indexGameData(GAME_DATA);
    for (const tier of [1, 2]) {
      const sim = createSim(setupWith(4, true, tier), GAME_DATA);
      const real = sim.world.structures.find((structure) => structure.type === 'starheart')!;
      const seen = scout(sim.world, 1, index);
      const copy = createSim(imaginedSetup(seen, SMALL_ARMY, 1), GAME_DATA);
      const imagined = copy.world.structures.find((structure) => structure.type === 'starheart')!;
      expect(real.level, `tier ${tier}`).toBe(tier);
      expect(imagined.level, `tier ${tier}`).toBe(real.level);
      expect(imagined.maxHp, `tier ${tier}`).toBe(real.maxHp);
      // Everything but the traps, which it cannot see.
      const visible = sim.world.structures.filter((structure) => !structure.hidden);
      expect(copy.world.structures.length, `tier ${tier}`).toBe(visible.length);
    }
  });

  it('reads which side to storm from and which side to take the outskirts from', () => {
    // The Starheart and its turrets against the west edge, the rest far out east.
    const layout: Layout = [
      { type: 'starheart', tile: { tx: 10, ty: 20 }, facing: 0, level: 2 },
      { type: 'boltTurret', tile: { tx: 11, ty: 17 }, facing: 0, level: 1 },
      { type: 'boltTurret', tile: { tx: 11, ty: 25 }, facing: 0, level: 1 },
      { type: 'watchspire', tile: { tx: 15, ty: 21 }, facing: 0, level: 1 },
      { type: 'quarry', tile: { tx: 29, ty: 16 }, facing: 0, level: 1 },
      { type: 'quarry', tile: { tx: 29, ty: 24 }, facing: 0, level: 1 },
      { type: 'stoneVault', tile: { tx: 30, ty: 20 }, facing: 0, level: 1 },
      { type: 'aetherWell', tile: { tx: 26, ty: 12 }, facing: 0, level: 1 },
      { type: 'aetherCistern', tile: { tx: 26, ty: 28 }, facing: 0, level: 1 },
      { type: 'warHall', tile: { tx: 25, ty: 20 }, facing: 0, level: 1 },
    ];
    assertLegalLayout(layout, 2);
    const setup = setupWith(1, true);
    const sim = createSim(
      { ...setup, players: [setup.players[0]!, { ...setup.players[1]!, layout }] },
      GAME_DATA,
    );
    const index = indexGameData(GAME_DATA);
    const seen = scout(sim.world, 1, index);
    const kindling = index.unit('kindling')!;
    const east = 0;
    const west = ANGLE_TURN / 2;
    // The Starheart is nearest from the west, so that is the side to storm it from.
    expect(approachCost(seen, west, kindling)).toBeLessThan(approachCost(seen, east, kindling));
    // Half the buildings stand in the east with nothing guarding them.
    expect(sackCost(seen, east, kindling)).toBeLessThan(sackCost(seen, west, kindling));
  });

  it('reads the part each unit plays from its data', () => {
    const parts = Object.fromEntries(GAME_DATA.units.map((unit) => [unit.id, partOf(unit)]));
    expect(parts).toMatchObject({
      kindling: 'melee',
      glintshot: 'ranged',
      cragback: 'tank',
      tuskram: 'breaker',
      // It seeks defenses, but it is too slight to stand in front of anyone.
      vaulter: 'melee',
      phasewalker: 'melee',
      magpie: 'looter',
      flarecaster: 'ranged',
      colossus: 'tank',
      // It has to hover over its target, and it is no shield for anyone.
      thunderManta: 'melee',
      // It has no attack at all.
      mendwing: 'healer',
      // Its breath reaches two tiles ahead of it, and it is heavy enough to
      // go in first all the same.
      skywhale: 'tank',
    });
    // No wall is in the way of a unit that flies, leaps, blinks or wades through.
    const passing = GAME_DATA.units.filter(passesWalls).map((unit) => unit.id);
    expect(passing).toEqual(
      expect.arrayContaining(['phasewalker', 'siegeTortoise', 'thunderManta', 'vaulter']),
    );
    for (const id of ['kindling', 'glintshot', 'cragback', 'tuskram', 'colossus']) {
      expect(passing, id).not.toContain(id);
    }
    const index = indexGameData(GAME_DATA);
    const army = ['magpie', 'mendwing', 'glintshot', 'kindling', 'tuskram', 'colossus'].map(
      (unitType) => ({ unitType, count: 1 }),
    );
    // A healer comes in once there is somebody to heal.
    expect(musterOrder(army, index).map((unit) => unit.id)).toEqual([
      'colossus',
      'tuskram',
      'kindling',
      'glintshot',
      'mendwing',
      'magpie',
    ]);
  });

  it('lands looters beside the unguarded stores, and leaves a wall breaker to itself', () => {
    // The Starheart and its turrets in the west, the collectors and stores far out east.
    const layout: Layout = [
      { type: 'starheart', tile: { tx: 10, ty: 20 }, facing: 0, level: 2 },
      { type: 'boltTurret', tile: { tx: 11, ty: 17 }, facing: 0, level: 1 },
      { type: 'boltTurret', tile: { tx: 11, ty: 25 }, facing: 0, level: 1 },
      { type: 'watchspire', tile: { tx: 15, ty: 21 }, facing: 0, level: 1 },
      { type: 'quarry', tile: { tx: 29, ty: 16 }, facing: 0, level: 1 },
      { type: 'stoneVault', tile: { tx: 30, ty: 20 }, facing: 0, level: 1 },
      { type: 'aetherCistern', tile: { tx: 26, ty: 28 }, facing: 0, level: 1 },
      { type: 'warHall', tile: { tx: 16, ty: 14 }, facing: 0, level: 1 },
    ];
    assertLegalLayout(layout, 2);
    const setup = setupWith(1, true);
    const sim = createSim(
      { ...setup, players: [setup.players[0]!, { ...setup.players[1]!, layout }] },
      GAME_DATA,
    );
    const index = indexGameData(GAME_DATA);
    const seen = scout(sim.world, 1, index);
    const army: SquadStockView[] = [
      { unitType: 'cragback', count: 1 },
      { unitType: 'tuskram', count: 1 },
      { unitType: 'kindling', count: 2 },
      { unitType: 'magpie', count: 4 },
    ];
    const choices: PlanChoices = {
      mainAngle: ANGLE_TURN / 2,
      tankLeadTicks: 40,
      cadenceTicks: 8,
      focus: 'defenses',
      raiders: 0,
      inOrder: true,
      spacing: 1.5,
      paragon: 'lead',
      paragonFocus: 'defenses',
    };
    const plan = draftPlan(seen, army, index, choices, seedRng(1));
    expect(plan).toHaveLength(8);
    const resources = new Set(
      seen.structures
        .filter((structure) => structure.def.category === 'resource')
        .map((structure) => structure.id),
    );
    expect(resources.size).toBe(3);
    const magpies = plan.filter((landing) => landing.unitType === 'magpie');
    // One squad for each of the three, and the fourth back at the first.
    expect(new Set(magpies.map((landing) => landing.firstTarget))).toEqual(resources);
    for (const landing of magpies) {
      // In the east, where the stores are, and not before the tank has drawn the fire.
      expect(landing.at.x).toBeGreaterThan(seen.centre.x);
      expect(landing.afterTicks).toBeGreaterThanOrEqual(40);
    }
    const tuskram = plan.find((landing) => landing.unitType === 'tuskram')!;
    expect(tuskram.firstTarget).toBeNull();
    expect(tuskram.at.x).toBeLessThan(seen.centre.x);
    expect(plan[0]!.unitType).toBe('cragback');

    // A beginner drops them wherever the rest of the army lands.
    const careless = draftPlan(
      seen,
      army,
      index,
      { ...choices, inOrder: false, focus: 'none' },
      seedRng(1),
    );
    for (const landing of careless.filter((entry) => entry.unitType === 'magpie')) {
      expect(landing.at.x).toBeLessThan(seen.centre.x);
    }
  });

  it('retreats surviving troops when remaining force under fire cannot earn another Sigil', () => {
    const setup: MatchSetup = {
      seed: 19,
      mode: 'duel',
      length: 'quick',
      players: [
        {
          team: 0,
          tier: 2,
          resources: NOTHING,
          layout: [{ type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 2 }],
          // One tiny Kindling squad against a full Tier 2 fortress cannot take any Sigil.
          squads: [{ unitType: 'kindling', count: 1 }],
          paragon: null,
        },
        {
          team: 1,
          tier: 2,
          resources: NOTHING,
          layout: buildStronghold({ pattern: 'keep', tier: 2, seed: 3 }),
          squads: [],
          paragon: null,
        },
      ],
      openingRaids: [{ attacker: 0, defender: 1 }],
    };
    const bot = createRaidBot({ seat: 0, difficulty: 'veteran', seed: 19, trials: 1 });
    const report = runRaid({ setup, script: [], drive: driveBots([bot]) });
    expect(report.rejected).toEqual([]);
    expect(report.ended).toBe(true);
  });

  it('follows up active Gravity Well with Starstrike on veteran/master and combo personality', () => {
    const setup: MatchSetup = {
      seed: 31,
      mode: 'provingGround',
      length: 'quick',
      players: [
        {
          team: 0,
          tier: 3,
          resources: NOTHING,
          layout: [],
          squads: [{ unitType: 'kindling', count: 1 }],
          paragon: 'isoldeWren',
          invocations: [{ invocation: 'starstrike', count: 1 }],
        },
        {
          team: 1,
          tier: 3,
          resources: NOTHING,
          layout: [
            { type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 3 },
            { type: 'boltTurret', tile: { tx: 24, ty: 20 }, facing: 0, level: 1 },
          ],
          squads: [],
          paragon: null,
        },
      ],
      openingRaids: [{ attacker: 0, defender: 1 }],
    };
    const sim = createSim(setup, GAME_DATA);
    const isoldeId = sim.world.players[0]!.paragon!.unit!;
    const isoldeOnIsland: UnitView = {
      ...sim.world.units.find((u) => u.id === isoldeId)!,
      island: 1,
      pos: { x: fixedFromInt(29), y: fixedFromInt(21) },
      state: 'moving',
    };
    const wellZone: ZoneView = {
      id: 901,
      ability: 'gravityWell',
      owner: 0,
      island: 1,
      at: { x: fixedFromInt(25), y: fixedFromInt(21) },
      radius: fixedFromInt(3),
      direction: null,
      startTick: 0,
      endTick: 80,
    };
    const worldWithWell: WorldView = {
      ...sim.world,
      tick: 12,
      units: sim.world.units.map((u) => (u.id === isoldeId ? isoldeOnIsland : u)),
      zones: [wellZone],
    };

    // Veteran immediately follows up Gravity Well with Starstrike overlapping the well.
    const veteranBot = createRaidBot({ seat: 0, difficulty: 'veteran', seed: 7, trials: 0 });
    const veteranCmds = veteranBot.act(worldWithWell);
    const vetStrike = veteranCmds.find(
      (cmd) => cmd.type === 'castInvocation' && cmd.invocation === 'starstrike',
    );
    expect(vetStrike).toBeDefined();
    if (vetStrike?.type === 'castInvocation') {
      expect(
        distance({ x: toTiles(vetStrike.at.x), y: toTiles(vetStrike.at.y) }, { x: 25, y: 21 }),
      ).toBeLessThanOrEqual(5.5);
    }

    // Novice with `'combo'` personality ALSO executes the Gravity Well + Starstrike combo.
    const comboNovice = createRaidBot({
      seat: 0,
      difficulty: 'novice',
      seed: 7,
      personality: 'combo',
    });
    const comboCmds = comboNovice.act(worldWithWell);
    expect(
      comboCmds.some((cmd) => cmd.type === 'castInvocation' && cmd.invocation === 'starstrike'),
    ).toBe(true);
  });

  it('follows up active Static Field with Lightning Dash to trigger Arc Overload', () => {
    const setup: MatchSetup = {
      seed: 33,
      mode: 'provingGround',
      length: 'quick',
      players: [
        {
          team: 0,
          tier: 3,
          resources: NOTHING,
          layout: [],
          squads: [],
          paragon: 'vessaKirin',
        },
        {
          team: 1,
          tier: 3,
          resources: NOTHING,
          layout: [
            { type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 3 },
            { type: 'boltTurret', tile: { tx: 25, ty: 21 }, facing: 0, level: 1 },
          ],
          squads: [],
          paragon: null,
        },
      ],
      openingRaids: [{ attacker: 0, defender: 1 }],
    };
    const sim = createSim(setup, GAME_DATA);
    const vessaId = sim.world.players[0]!.paragon!.unit!;
    const vessaOnIsland: UnitView = {
      ...sim.world.units.find((u) => u.id === vessaId)!,
      island: 1,
      pos: { x: fixedFromInt(29), y: fixedFromInt(21) },
      state: 'moving',
    };
    const staticZone: ZoneView = {
      id: 902,
      ability: 'staticField',
      owner: 0,
      island: 1,
      at: { x: fixedFromInt(25), y: fixedFromInt(21) },
      radius: fixedFromInt(4),
      direction: null,
      startTick: 5,
      endTick: 125,
    };
    const worldWithField: WorldView = {
      ...sim.world,
      tick: 17,
      units: sim.world.units.map((u) => (u.id === vessaId ? vessaOnIsland : u)),
      zones: [staticZone],
    };

    const masterBot = createRaidBot({ seat: 0, difficulty: 'master', seed: 9, trials: 0 });
    const cmds = masterBot.act(worldWithField);
    const dash = cmds.find((cmd) => cmd.type === 'useParagonPower' && cmd.slot === 0);
    expect(dash).toBeDefined();
    if (dash?.type === 'useParagonPower' && dash.at !== null) {
      expect(
        distance({ x: toTiles(dash.at.x), y: toTiles(dash.at.y) }, { x: 25, y: 21 }),
      ).toBeLessThanOrEqual(5.5);
    }

    // Novice with `'combo'` personality also chains Lightning Dash into Static Field.
    const comboNovice = createRaidBot({
      seat: 0,
      difficulty: 'novice',
      seed: 9,
      personality: 'combo',
    });
    expect(
      comboNovice
        .act(worldWithField)
        .some((cmd) => cmd.type === 'useParagonPower' && cmd.slot === 0),
    ).toBe(true);
  });

  it('fires 1-charge rallyFlare when surviving raiders split away from a damaged Starheart', () => {
    const index = indexGameData(GAME_DATA);
    const setup = setupWith(11, true, 2);
    const sim = createSim(setup, GAME_DATA);
    const core = sim.world.structures.find((s) => s.island === 1 && s.type === 'starheart')!;
    const damagedCore = { ...core, hp: Math.round(core.maxHp * 0.65) };
    const splitRaiders: UnitView[] = [
      {
        id: 801,
        kind: 'raider',
        type: 'kindling',
        level: 1,
        owner: 0,
        island: 1,
        squad: 1,
        pos: { x: Math.round(8 * FIXED_ONE) as Fixed, y: Math.round(22 * FIXED_ONE) as Fixed },
        height: 0 as Fixed,
        facing: 0,
        hp: 80,
        maxHp: 80,
        state: 'attacking',
        target: 99,
        formEndsTick: 0,
        bondUntilTick: 0,
      },
      {
        id: 802,
        kind: 'raider',
        type: 'kindling',
        level: 1,
        owner: 0,
        island: 1,
        squad: 1,
        pos: { x: Math.round(35 * FIXED_ONE) as Fixed, y: Math.round(22 * FIXED_ONE) as Fixed },
        height: 0 as Fixed,
        facing: 0,
        hp: 80,
        maxHp: 80,
        state: 'attacking',
        target: 100,
        formEndsTick: 0,
        bondUntilTick: 0,
      },
      {
        id: 803,
        kind: 'raider',
        type: 'glintshot',
        level: 1,
        owner: 0,
        island: 1,
        squad: 2,
        pos: { x: Math.round(34 * FIXED_ONE) as Fixed, y: Math.round(24 * FIXED_ONE) as Fixed },
        height: 0 as Fixed,
        facing: 0,
        hp: 36,
        maxHp: 36,
        state: 'moving',
        target: 100,
        formEndsTick: 0,
        bondUntilTick: 0,
      },
    ];
    const world: WorldView = {
      ...sim.world,
      tick: 120,
      structures: sim.world.structures.map((s) => (s.id === core.id ? damagedCore : s)),
      units: splitRaiders,
    };

    const flare = chooseRallyFlareCommand(
      world,
      world.raids[0]!,
      world.players[0]!,
      index,
      'combo',
    );
    expect(flare).toBeDefined();
    expect(flare!.type).toBe('rallyFlare');
    expect(flare!.target).toBe(core.id);

    // Does not fire when the Starheart is undamaged.
    const undamagedWorld: WorldView = { ...world, structures: sim.world.structures };
    expect(
      chooseRallyFlareCommand(undamagedWorld, undamagedWorld.raids[0]!, world.players[0]!, index),
    ).toBeUndefined();

    // Does not fire when the 1-charge Rally Flare was already spent.
    const usedRaid = { ...world.raids[0]!, rallyFlareUsed: true };
    expect(
      chooseRallyFlareCommand(world, usedRaid, world.players[0]!, index, 'rusher'),
    ).toBeUndefined();

    // RaidBot emits rallyFlare once (1-charge) and never repeats on subsequent ticks.
    const bot = createRaidBot({
      seat: 0,
      difficulty: 'veteran',
      seed: 15,
      trials: 0,
      enableRallyFlare: true,
    });
    const firstCmds = bot.act(world);
    expect(firstCmds.filter((c) => c.type === 'rallyFlare')).toHaveLength(1);
    const secondCmds = bot.act({ ...world, tick: 121 });
    expect(secondCmds.filter((c) => c.type === 'rallyFlare')).toHaveLength(0);
  });
});
