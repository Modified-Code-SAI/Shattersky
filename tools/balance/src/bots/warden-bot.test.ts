import { GAME_DATA, indexGameData } from '@shattersky/data';
import { TICK_RATE } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { playBotMatch, startingMatch } from './bot-match.ts';
import { ARMY_MIX, createWardenBot } from './warden-bot.ts';

const INDEX = indexGameData(GAME_DATA);
const MINUTE = 60 * TICK_RATE;

/**
 * Refusals that say nothing against a bot: a raid that began on the very tick
 * it built, a Paragon's power asked for a moment early, and a rival that
 * another Warden began to raid on the same tick.
 */
const HARMLESS = new Set(['underRaid', 'onCooldown', 'targetUnderRaid']);

describe('the Warden bot', () => {
  it('plays a whole match against another: builds, trains, raids and ascends', () => {
    const bots = [
      createWardenBot({ seat: 0, difficulty: 'veteran', seed: 11 }),
      createWardenBot({ seat: 1, difficulty: 'master', seed: 18 }),
    ];
    const setup = startingMatch(7, 'duel', 'quick', [0, 1]);
    // A quick match is 14 minutes.
    const { sim, rejected, raids } = playBotMatch(setup, bots, 15 * MINUTE);
    expect(sim.world.match.phase).toBe('ended');
    expect(rejected.filter((entry) => !HARMLESS.has(entry.reason))).toEqual([]);
    // A bot that asks for what it may not have asks every second: hundreds of times.
    expect(rejected.length).toBeLessThan(20);
    for (const player of sim.world.players) {
      const mine = raids.filter((raid) => raid.attackers.includes(player.id));
      expect(mine.length, `raids by seat ${player.id}`).toBeGreaterThanOrEqual(2);
      expect(player.tier, `seat ${player.id}`).toBeGreaterThanOrEqual(2);
    }
    // Nobody raids during the Founding.
    expect(raids[0]!.tick).toBeGreaterThanOrEqual(GAME_DATA.rules.match.quick.foundingMs / 50);
    const renown = sim.world.players.reduce((sum, player) => sum + player.renown, 0);
    expect(renown).toBeGreaterThan(0);
    // Two whole armies, a stronghold each and eleven raids thought through.
  }, 30_000);

  it('never raids a Warden of its own team', () => {
    const teams = [0, 0, 1, 1];
    const bots = teams.map((_, seat) =>
      createWardenBot({ seat, difficulty: seat % 2 === 0 ? 'novice' : 'veteran', seed: 30 + seat }),
    );
    const setup = startingMatch(5, 'teams', 'quick', teams);
    const { rejected, raids } = playBotMatch(setup, bots, 6 * MINUTE);
    expect(rejected.filter((entry) => !HARMLESS.has(entry.reason))).toEqual([]);
    expect(raids.length).toBeGreaterThan(0);
    const truceOver = GAME_DATA.rules.match.quick.foundingMs / 50;
    for (const raid of raids) {
      for (const attacker of raid.attackers) {
        expect(teams[attacker], `raid at tick ${raid.tick}`).not.toBe(teams[raid.defender]);
        // A novice leaves everyone a minute of peace after the truce, a veteran 20 seconds.
        const peace = attacker % 2 === 0 ? 60 : 20;
        expect(raid.tick, `seat ${attacker}`).toBeGreaterThan(truceOver + peace * TICK_RATE);
      }
    }
  }, 30_000);

  it('leaves the stronghold as it stands when told not to build', () => {
    // Seat 0 as a player left it: a War Hall, and nothing where a pattern would put it.
    const setup = startingMatch(7, 'duel', 'quick', [0, 1]);
    const left = {
      ...setup,
      players: setup.players.map((player, seat) =>
        seat === 0
          ? {
              ...player,
              layout: [
                ...player.layout,
                { type: 'warHall', tile: { tx: 8, ty: 26 }, facing: 0 as const, level: 1 },
              ],
            }
          : player,
      ),
    };
    const bots = [
      createWardenBot({ seat: 0, difficulty: 'veteran', seed: 11, builds: false }),
      createWardenBot({ seat: 1, difficulty: 'novice', seed: 12 }),
    ];
    const before = left.players[0]!.layout.map(
      (entry) => `${entry.type} ${entry.tile.tx},${entry.tile.ty}`,
    );
    const { sim, rejected, raids } = playBotMatch(left, bots, 4 * MINUTE);
    expect(rejected.filter((entry) => !HARMLESS.has(entry.reason))).toEqual([]);
    const after = sim.world.structures
      .filter((structure) => structure.owner === 0)
      .map((structure) => `${structure.type} ${structure.tile.tx},${structure.tile.ty}`);
    expect(after).toEqual(before);
    // It still trains and raids with what the player had built.
    expect(raids.some((raid) => raid.attackers.includes(0))).toBe(true);
  }, 30_000);

  it('plays the same match the same way every time', () => {
    const play = (): number => {
      const bots = [
        createWardenBot({ seat: 0, difficulty: 'veteran', seed: 3 }),
        createWardenBot({ seat: 1, difficulty: 'novice', seed: 4 }),
      ];
      const setup = startingMatch(9, 'duel', 'quick', [0, 1]);
      return playBotMatch(setup, bots, 4 * MINUTE).sim.checksum();
    };
    expect(play()).toBe(play());
  }, 30_000);

  it('a veteran raises the mix of troops its tier does well with', () => {
    const bot = createWardenBot({ seat: 0, difficulty: 'veteran', seed: 11 });
    // Against a seat that does nothing, during the Founding: nothing is lost.
    const setup = startingMatch(7, 'duel', 'standard', [0, 1]);
    const { sim } = playBotMatch(setup, [bot], 2 * MINUTE - 1);
    const player = sim.world.players[0]!;
    const mix = ARMY_MIX[0]!;
    expect(
      player.squads
        .filter((stock) => stock.count > 0)
        .map((stock) => stock.unitType)
        .sort(),
    ).toEqual(Object.keys(mix).sort());
    expect(player.armyUsed).toBeGreaterThanOrEqual(0.8 * player.armyCapacity);
  });

  it('fields only troops that are in the game, in shares that fill the army', () => {
    ARMY_MIX.forEach((mix, i) => {
      let total = 0;
      for (const [unitType, share] of Object.entries(mix)) {
        const unit = INDEX.unit(unitType);
        expect(unit, unitType).toBeDefined();
        expect(unit!.unlockTier, unitType).toBeLessThanOrEqual(i + 1);
        expect(unit!.slot, unitType).toBe('army');
        total += share;
      }
      expect(total).toBeCloseTo(1, 5);
    });
  });

  it('garrisons halls, trains and loads siege carriers, and switches defense modes against air', () => {
    const base = startingMatch(13, 'duel', 'standard', [0, 1]);
    const setup = {
      ...base,
      players: base.players.map((player, seat) =>
        seat === 0
          ? {
              ...player,
              tier: 5,
              resources: { skystone: 8000, aether: 8000, starshards: 20 },
              squads: [
                { unitType: 'kindling', count: 4 },
                { unitType: 'glintshot', count: 4 },
              ],
              layout: [
                { type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0 as const, level: 5 },
                { type: 'musterField', tile: { tx: 14, ty: 20 }, facing: 0 as const, level: 5 },
                { type: 'warHall', tile: { tx: 26, ty: 20 }, facing: 0 as const, level: 5 },
                { type: 'skyDock', tile: { tx: 20, ty: 14 }, facing: 0 as const, level: 1 },
                { type: 'garrisonHall', tile: { tx: 20, ty: 26 }, facing: 0 as const, level: 3 },
                { type: 'aetherRepeater', tile: { tx: 14, ty: 14 }, facing: 0 as const, level: 1 },
              ],
            }
          : {
              ...player,
              tier: 4,
              squads: [{ unitType: 'thunderManta', count: 4 }],
            },
      ),
    };
    const bot = createWardenBot({ seat: 0, difficulty: 'veteran', seed: 21, builds: false });
    // Note: builds: false leaves the stronghold untouched, whereas a regular bot manages it.
    const standIn = playBotMatch(setup, [bot], 5 * TICK_RATE);
    expect(
      standIn.sim.world.structures.find((s) => s.owner === 0 && s.type === 'aetherRepeater')?.mode,
    ).toBe('longReach');

    const activeBot = createWardenBot({ seat: 0, difficulty: 'veteran', seed: 21 });
    const { sim, rejected } = playBotMatch(setup, [activeBot], 45 * TICK_RATE);
    expect(rejected.filter((entry) => !HARMLESS.has(entry.reason))).toEqual([]);
    const p0 = sim.world.players[0]!;
    // Switched Aether Repeater to anti-air mode because rival fields Thunder Mantas.
    const repeater = sim.world.structures.find((s) => s.owner === 0 && s.type === 'aetherRepeater');
    expect(repeater?.mode).toBe('skyAndGround');
    // Garrisoned at least one squad inside the Garrison Hall.
    expect(p0.garrison.reduce((sum, s) => sum + s.count, 0)).toBeGreaterThan(0);
    // Trained a Siege Tortoise and loaded a squad aboard once ready.
    expect(p0.carried.reduce((sum, s) => sum + s.count, 0)).toBeGreaterThan(0);
  });
});
