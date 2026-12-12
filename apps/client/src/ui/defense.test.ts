import { GAME_DATA, indexGameData } from '@shattersky/data';
import type { Command, PlayerView, RejectReason, WorldView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { toVec2 } from '../game/ground.ts';
import { defaultBindings } from '../game/input/bindings.ts';
import {
  builderScenario,
  EMPTY_LAYOUT,
  OPEN_WAR_TICK,
  skirmishScenario,
  TEAM_PARTNER,
  teamScenario,
} from '../game/scenarios.ts';
import { Session } from '../game/session.ts';
import { wardenCommand } from '../game/tools/warden.ts';
import {
  NOTHING_STANDS,
  NOTHING_STANDS_THERE,
  aidOf,
  defenseOf,
  homeCallOf,
  wardenDoes,
  type DefenseExtras,
} from './defense.ts';
import { buildBuildModel } from './model.ts';

const data = indexGameData(GAME_DATA);

/** A tick at which the rival of the skirmish is scouting the player's stronghold. */
const SCOUTED = OPEN_WAR_TICK + 120;
/** A tick at which its assault has begun. */
const ASSAULTED = OPEN_WAR_TICK + 420;

/** A skirmish with nobody watching, and a few ways to ask about its defense. */
function match() {
  const session = new Session(
    { ...skirmishScenario(1), autoplay: false },
    { beforeStep: () => undefined, onEvent: () => undefined },
  );
  const check = (command: Command) => session.check(command);
  const player = (): PlayerView => {
    const found = session.sim.world.players[session.localPlayer];
    if (found === undefined) throw new Error('The match has no local player.');
    return found;
  };
  const extras: DefenseExtras = {
    power: null,
    heroPower: null,
    bindings: defaultBindings(),
    check,
  };
  return {
    session,
    player,
    extras,
    defense: (more: Partial<DefenseExtras> = {}, world: WorldView = session.sim.world) =>
      defenseOf(world, data, player(), { ...extras, ...more }),
    /** Uses a power on the player's Starheart, or on the middle of their island. */
    use: (power: string): void => {
      const def = data.data.wardenPowers.find((entry) => entry.id === power);
      const world = session.sim.world;
      const heart = world.structures.find(
        (entry) => entry.owner === session.localPlayer && entry.type === 'starheart',
      );
      const island = world.islands[session.localPlayer];
      if (def === undefined || heart === undefined || island === undefined) {
        throw new Error(`Nothing to use ${power} on.`);
      }
      session.send(
        wardenCommand(
          def,
          session.localPlayer,
          def.targeting === 'structure' ? { structure: heart.id } : { at: island.centre },
        ),
      );
      session.skip(1);
    },
  };
}

describe('what a Warden power does, in words', () => {
  it('is said with the numbers of the game data', () => {
    expect(data.data.wardenPowers.map(wardenDoes)).toEqual([
      'Repairs one building by 40% over 5 seconds.',
      'One building cannot be harmed for 4 seconds.',
      'Stuns raiders in a small circle for 1.5 seconds.',
    ]);
  });

  it('follows the data when a number changes', () => {
    const mend = data.data.wardenPowers.find((entry) => entry.id === 'mend');
    if (mend === undefined) throw new Error('The game has no Mend.');
    expect(wardenDoes({ ...mend, durationMs: 1000, params: { repairPermille: 250 } })).toBe(
      'Repairs one building by 25% over 1 second.',
    );
    expect(wardenDoes({ ...mend, behaviour: 'somethingNew' })).toBe('');
  });
});

describe('the defense of the stronghold', () => {
  it('is not shown while the stronghold is at peace, or in the builder', () => {
    const { defense, session } = match();
    expect(defense()).toBeNull();
    session.skip(600);
    expect(defense()).toBeNull();

    const builder = new Session(
      { ...builderScenario(1, 1, EMPTY_LAYOUT), autoplay: false },
      { beforeStep: () => undefined, onEvent: () => undefined },
    );
    const owner = builder.sim.world.players[0];
    if (owner === undefined) throw new Error('The builder has no player.');
    const model = buildBuildModel(builder.sim.world, data, owner, {
      piece: null,
      tab: 'defense',
      power: null,
      heroPower: null,
      selected: null,
      canRemove: false,
      blueprint: null,
      bindings: defaultBindings(),
      sandbox: true,
      check: (command) => builder.check(command),
    });
    expect(model.defense).toBeNull();
  });

  it('shows the three powers with their keys, prices and what they do while a rival scouts', () => {
    const { defense, session } = match();
    session.skip(SCOUTED);
    const model = defense();
    expect(model).toMatchObject({ phase: 'scout', destroyed: 0 });
    expect(model?.secondsLeft).toBeGreaterThan(0);
    expect(model?.destructible).toBeGreaterThan(0);
    expect(model?.hint).toBe(
      'A rival is scouting your stronghold. Your Warden powers are for the assault that follows.',
    );
    expect(model?.powers).toEqual([
      {
        id: 'mend',
        name: 'Mend',
        does: 'Repairs one building by 40% over 5 seconds.',
        key: 'T',
        price: [{ resource: 'aether', amount: 80, affordable: true }],
        cooldown: 0,
        ready: true,
        blocked: null,
        selected: false,
      },
      {
        id: 'ward',
        name: 'Ward',
        does: 'One building cannot be harmed for 4 seconds.',
        key: 'Y',
        price: [{ resource: 'aether', amount: 100, affordable: true }],
        cooldown: 0,
        ready: true,
        blocked: null,
        selected: false,
      },
      {
        id: 'thunderclap',
        name: 'Thunderclap',
        does: 'Stuns raiders in a small circle for 1.5 seconds.',
        key: 'U',
        price: [{ resource: 'aether', amount: 120, affordable: true }],
        cooldown: 0,
        ready: true,
        blocked: null,
        selected: false,
      },
    ]);
  });

  it('tells the Warden what to do next, by the phase and the power in hand', () => {
    const { defense, session, extras } = match();
    session.skip(ASSAULTED);
    expect(defense()).toMatchObject({
      phase: 'assault',
      hint: 'Your stronghold is under raid. Pick a power, then click where to use it. Right click sends Orrin Vale at a raider.',
    });
    // A Warden with no Paragon at home is told of the Warden powers only.
    const alone = session.sim.world.players[session.localPlayer];
    if (alone === undefined) throw new Error('The match has no local player.');
    expect(defenseOf(session.sim.world, data, { ...alone, paragon: null }, extras)).toMatchObject({
      paragon: null,
      hint: 'Your stronghold is under raid. Pick a Warden power, then click where to use it.',
    });
    const mending = defense({ power: 'mend' });
    expect(mending?.hint).toBe(
      'Click one of your buildings to use Mend on it. Right click puts it away.',
    );
    expect(mending?.powers.map((power) => power.selected)).toEqual([true, false, false]);
    expect(defense({ power: 'thunderclap' })?.hint).toBe(
      'Click where Thunderclap should strike. Right click puts it away.',
    );
  });

  it('counts a used power down until it is ready again', () => {
    const { defense, session, use } = match();
    session.skip(SCOUTED);
    use('mend');
    expect(defense()?.powers[0]).toMatchObject({
      cooldown: 30,
      ready: false,
      blocked: 'Mend is ready again in 30 seconds.',
    });
    // The others have clocks of their own.
    expect(defense()?.powers[1]).toMatchObject({ cooldown: 0, ready: true });
    session.skip(29 * 20);
    expect(defense()?.powers[0]).toMatchObject({
      cooldown: 1,
      blocked: 'Mend is ready again in 1 second.',
    });
    session.skip(20);
    expect(defense()?.powers[0]).toMatchObject({ cooldown: 0, ready: true, blocked: null });
  });

  it('greys a power the Warden cannot pay for, and says so', () => {
    const { defense, session } = match();
    session.skip(SCOUTED);
    const poor = (command: Command): RejectReason | null =>
      command.type === 'useWardenPower' && command.power === 'ward' ? 'notEnoughResources' : null;
    expect(defense({ check: poor })?.powers.map((power) => power.blocked)).toEqual([
      null,
      'You cannot afford Ward yet.',
      null,
    ]);
  });

  it('has nothing to mend or ward once every building has fallen', () => {
    const { defense, session } = match();
    session.skip(SCOUTED);
    const world = session.sim.world;
    const razed: WorldView = {
      ...world,
      structures: world.structures.map((structure) => ({ ...structure, state: 'destroyed' })),
    };
    expect(defense({}, razed)?.powers.map((power) => power.blocked)).toEqual([
      NOTHING_STANDS,
      NOTHING_STANDS,
      null,
    ]);
  });

  it('shows the Paragon that guards the island, with its powers as on a raid', () => {
    const { defense, session } = match();
    session.skip(ASSAULTED);
    const model = defense();
    expect(model?.paragon).toMatchObject({
      name: 'Orrin Vale',
      state: 'home',
      hp: 800,
      maxHp: 800,
      line: 'Defending your stronghold.',
    });
    expect(model?.paragon?.powers).toEqual([
      {
        id: 'boulderHurl',
        name: 'Boulder Hurl',
        key: 'F',
        selected: false,
        ready: true,
        cooldown: 0,
        count: null,
        price: [],
        lockedUntilTier: null,
      },
      {
        id: 'groundSlam',
        name: 'Ground Slam',
        key: 'G',
        selected: false,
        ready: false,
        cooldown: 0,
        count: null,
        price: [],
        lockedUntilTier: 2,
      },
      {
        id: 'titanform',
        name: 'Titanform',
        key: 'R',
        selected: false,
        ready: false,
        cooldown: 0,
        count: null,
        // The Starheart has brought in more than ten Starshards by now.
        price: [{ resource: 'starshards', amount: 10, affordable: true }],
        lockedUntilTier: 3,
      },
    ]);
  });

  it('marks the Paragon’s power in hand and says how to aim it', () => {
    const { defense, session } = match();
    session.skip(ASSAULTED);
    const aiming = defense({ heroPower: 0 });
    expect(aiming?.paragon?.powers.map((power) => power.selected)).toEqual([true, false, false]);
    expect(aiming?.hint).toBe('Click where Boulder Hurl should strike. Right click puts it away.');
  });

  it('counts the Paragon’s used power down, as the raid deck does', () => {
    const { defense, session, player } = match();
    session.skip(ASSAULTED);
    const own = player().paragon;
    const unit = session.sim.world.units.find((entry) => entry.id === own?.unit);
    if (unit === undefined) throw new Error('The Paragon is not at home.');
    session.send({ type: 'useParagonPower', slot: 0, at: unit.pos, target: null });
    session.skip(1);
    expect(defense()?.paragon?.powers[0]).toMatchObject({ ready: false, cooldown: 12 });
  });

  it('lights no power while the Paragon is away on the player’s own raid', () => {
    const { defense, session } = match();
    session.skip(OPEN_WAR_TICK);
    session.send({ type: 'startRaid', target: 1 });
    session.skip(302);
    session.send({ type: 'landParagon', at: toVec2({ x: 22, z: 41.5 }) });
    session.skip(60);
    const model = defense();
    expect(model?.paragon).toMatchObject({ state: 'away', line: 'Away on your raid.' });
    expect(model?.paragon?.powers.map((power) => power.ready)).toEqual([false, false, false]);
    session.skip(ASSAULTED - session.sim.world.tick);
    // With nobody at home to steer, the hint speaks of the Warden powers only.
    expect(defense()?.hint).toBe(
      'Your stronghold is under raid. Pick a Warden power, then click where to use it.',
    );
  });

  it('takes the place of the build hint while the raid lasts', () => {
    const { session, player, extras } = match();
    const build = () =>
      buildBuildModel(session.sim.world, data, player(), {
        ...extras,
        piece: null,
        tab: 'defense',
        selected: null,
        canRemove: false,
        blueprint: null,
        sandbox: false,
      });
    expect(build().defense).toBeNull();
    expect(build().hint).toBe(
      'Pick a piece from the drawer, click a structure to move it, or Shift + drag to select walls.',
    );
    session.skip(SCOUTED);
    expect(build().defense?.phase).toBe('scout');
    expect(build().hint).toBe(build().defense?.hint);
  });
});

describe('the call home', () => {
  it('is silent while the stronghold is at peace', () => {
    const { session, player, extras } = match();
    expect(homeCallOf(session.sim.world, player(), extras.bindings)).toBeNull();
    session.skip(600);
    expect(homeCallOf(session.sim.world, player(), extras.bindings)).toBeNull();
  });

  it('says a rival is scouting, then that the stronghold is under raid, with the key home', () => {
    const { session, player, extras } = match();
    session.skip(SCOUTED);
    expect(homeCallOf(session.sim.world, player(), extras.bindings)).toMatchObject({
      phase: 'scout',
      title: 'A rival is scouting your stronghold',
      secondsLeft: 14,
      key: 'Space',
    });
    session.skip(ASSAULTED - SCOUTED);
    const call = homeCallOf(session.sim.world, player(), extras.bindings);
    expect(call).toMatchObject({
      phase: 'assault',
      title: 'Your stronghold is under raid',
      destroyed: 0,
      key: 'Space',
    });
    expect(call?.destructible).toBeGreaterThan(0);
  });

  it('shows no key when the player has taken it away', () => {
    const { session, player, extras } = match();
    session.skip(SCOUTED);
    const bare = { ...extras.bindings, jumpToAlert: [] };
    expect(homeCallOf(session.sim.world, player(), bare)?.key).toBe('');
  });

  it('ends with the raid', () => {
    const { session, player, extras } = match();
    // Left alone, the rival's squad brings everything down in about ninety seconds.
    session.skip(OPEN_WAR_TICK + 2200);
    expect(homeCallOf(session.sim.world, player(), extras.bindings)).toBeNull();
  });

  it('names the attacking seats and summarizes ready home defenses when given game data', () => {
    const { session, player, extras } = match();
    session.skip(SCOUTED);
    const scoutCall = homeCallOf(
      session.sim.world,
      player(),
      extras.bindings,
      null,
      data,
      extras.check,
    );
    expect(scoutCall?.attackers.length).toBeGreaterThan(0);
    expect(scoutCall?.readiness).toContain('on guard');

    session.skip(ASSAULTED - SCOUTED);
    const assaultCall = homeCallOf(
      session.sim.world,
      player(),
      extras.bindings,
      null,
      data,
      extras.check,
    );
    expect(assaultCall?.attackers.length).toBeGreaterThan(0);
    expect(assaultCall?.readiness).toContain('on guard');
  });
});

describe('a partner’s stronghold under raid', () => {
  /** Ticks of the team match: the second rival scouts the partner, then its assault is on. */
  const PARTNER_SCOUTED = OPEN_WAR_TICK + 240;
  const PARTNER_ASSAULTED = OPEN_WAR_TICK + 560;

  function team(tick: number) {
    const session = new Session(
      { ...teamScenario(1), autoplay: false },
      { beforeStep: () => undefined, onEvent: () => undefined },
    );
    session.skip(tick);
    const player = (): PlayerView => {
      const found = session.sim.world.players[session.localPlayer];
      if (found === undefined) throw new Error('The match has no local player.');
      return found;
    };
    const extras = {
      power: null,
      bindings: defaultBindings(),
      check: (command: Command) => session.check(command),
    };
    return {
      session,
      player,
      extras,
      aid: (seat: number = TEAM_PARTNER, power: string | null = null) =>
        aidOf(session.sim.world, data, player(), seat, { ...extras, power }),
    };
  }

  it('is nothing while the partner is at peace, and for a stronghold that is not a partner’s', () => {
    expect(team(100).aid()).toBeNull();
    const match = team(PARTNER_SCOUTED);
    expect(match.aid()).not.toBeNull();
    // The player's own stronghold has its own drawer, and a rival's is never helped.
    expect(match.aid(0)).toBeNull();
    expect(match.aid(2)).toBeNull();
    expect(match.aid(9)).toBeNull();
  });

  it('says how the raid there is going and who flies it, with the key home', () => {
    const scouted = team(PARTNER_SCOUTED).aid();
    expect(scouted).toMatchObject({
      seat: TEAM_PARTNER,
      phase: 'scout',
      raiders: [3],
      destroyed: 0,
      homeKey: 'Tab',
      hint: "A rival is scouting your partner's stronghold. Prepare Warden powers, your Champion, or reinforcements for the assault.",
    });
    expect(scouted?.secondsLeft).toBeGreaterThan(0);
    const assaulted = team(PARTNER_ASSAULTED).aid();
    expect(assaulted).toMatchObject({
      phase: 'assault',
      hint: "Your partner's stronghold is under raid! Cast Warden powers, deploy your Champion, or drop reinforcement squads.",
    });
    expect(assaulted?.destructible).toBeGreaterThan(0);
  });

  it('offers the player’s own three powers, lit as the game would take them there', () => {
    const match = team(PARTNER_ASSAULTED);
    const aid = match.aid();
    expect(aid?.powers.map((power) => [power.id, power.key, power.ready, power.blocked])).toEqual([
      ['mend', 'T', true, null],
      ['ward', 'Y', true, null],
      ['thunderclap', 'U', true, null],
    ]);
    // The price is the player's own to pay.
    expect(aid?.powers[1]?.price).toEqual([{ resource: 'aether', amount: 100, affordable: true }]);
    expect(match.aid(TEAM_PARTNER, 'ward')).toMatchObject({
      hint: "Click one of your partner's buildings to use Ward on it. Right click puts it away.",
    });
    expect(match.aid(TEAM_PARTNER, 'ward')?.powers.map((power) => power.selected)).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('counts down a power the player has just used, wherever it was used', () => {
    const match = team(PARTNER_ASSAULTED);
    const def = data.data.wardenPowers.find((entry) => entry.id === 'thunderclap');
    const island = match.session.sim.world.islands[TEAM_PARTNER];
    if (def === undefined || island === undefined) throw new Error('No Thunderclap to use.');
    match.session.send(wardenCommand(def, TEAM_PARTNER, { at: island.centre }));
    match.session.skip(1);
    const clap = match.aid()?.powers[2];
    expect(clap?.ready).toBe(false);
    expect(clap?.cooldown).toBeGreaterThan(0);
    expect(clap?.blocked).toMatch(/^Thunderclap is ready again in \d+ seconds?\.$/);
  });

  it('has nothing to mend or ward once every building there has fallen', () => {
    const match = team(PARTNER_ASSAULTED);
    const world = match.session.sim.world;
    const razed: WorldView = {
      ...world,
      structures: world.structures.map((entry) =>
        entry.island === TEAM_PARTNER ? { ...entry, state: 'destroyed' as const } : entry,
      ),
    };
    const aid = aidOf(razed, data, match.player(), TEAM_PARTNER, match.extras);
    expect(aid?.powers.map((power) => power.blocked)).toEqual([
      NOTHING_STANDS_THERE,
      NOTHING_STANDS_THERE,
      null,
    ]);
  });
});
