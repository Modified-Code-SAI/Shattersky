import { GAME_DATA, indexGameData } from '@shattersky/data';
import {
  ANGLE_TURN,
  type MatchSetup,
  type ResourcesView,
  type SquadStockView,
  type WorldView,
} from '@shattersky/protocol';
import { createSim } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import { assertLegalLayout, type Layout } from '../layouts/layout.ts';
import { buildStronghold } from '../layouts/patterns.ts';
import { runRaid, type RaidReport } from '../raid.ts';
import { driveBots } from './drive.ts';
import { imaginedSetup } from './imagine.ts';
import { approachCost, sackCost } from './plan.ts';
import { DIFFICULTIES, createRaidBot, type Difficulty } from './raid-bot.ts';
import { scout } from './scout.ts';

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
    expect(partly.defenses).toHaveLength(5);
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
});
