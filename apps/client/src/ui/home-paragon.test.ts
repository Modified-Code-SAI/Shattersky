import { GAME_DATA, indexGameData } from '@shattersky/data';
import {
  fixedFromMilli,
  type Command,
  type PlayerView,
  type WorldView,
} from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import {
  builderScenario,
  EMPTY_LAYOUT,
  OPEN_WAR_TICK,
  type Scenario,
  SKIRMISH_RIVAL,
  skirmishScenario,
} from '../game/scenarios.ts';
import { Session } from '../game/session.ts';
import { WAITS_FOR_SANCTUM, homeParagonOf } from './home-paragon.ts';

const data = indexGameData(GAME_DATA);

/** A match with nobody watching. */
function play(scenario: Scenario) {
  const session = new Session(
    { ...scenario, autoplay: false },
    { beforeStep: () => undefined, onEvent: () => undefined },
  );
  const player = (): PlayerView => {
    const found = session.sim.world.players[session.localPlayer];
    if (found === undefined) throw new Error('The match has no local player.');
    return found;
  };
  return {
    session,
    player,
    get world(): WorldView {
      return session.sim.world;
    },
    send(command: Command): void {
      session.send(command);
      session.skip(1);
    },
    paragon: () => homeParagonOf(session.sim.world, data, player()),
  };
}

/** The skirmish with the rival sitting still. */
const alone = () => play({ ...skirmishScenario(1), rivals: [] });

describe('the Paragon in the stronghold panel', () => {
  it('stands at home from the first tick, ready to raid', () => {
    const match = alone();
    const hp = data.paragon('orrinVale')?.levels[0]?.hp;
    expect(match.paragon()).toEqual({
      type: 'orrinVale',
      name: 'Orrin Vale',
      state: 'home',
      hp,
      maxHp: hp,
      line: 'At home, ready to raid.',
    });
  });

  it('is nothing for a Warden with no Paragon, and in the builder', () => {
    const match = alone();
    expect(homeParagonOf(match.world, data, { ...match.player(), paragon: null })).toBeNull();
    const builder = play(builderScenario(1, 1, EMPTY_LAYOUT));
    expect(builder.paragon()).toBeNull();
  });

  it('follows the Paragon down to a raid and home again', () => {
    const match = alone();
    match.session.skip(OPEN_WAR_TICK);
    match.send({ type: 'startRaid', target: SKIRMISH_RIVAL });
    // Aboard the skyship the Paragon is still at home.
    expect(match.paragon()).toMatchObject({ state: 'home' });
    match.session.skip(301);
    match.send({
      type: 'landParagon',
      at: { x: fixedFromMilli(22000), y: fixedFromMilli(41500) },
    });
    expect(match.paragon()).toEqual({
      type: 'orrinVale',
      name: 'Orrin Vale',
      state: 'away',
      hp: 0,
      maxHp: 0,
      line: 'On the way down to your raid.',
    });
    match.session.skip(60);
    expect(match.paragon()).toMatchObject({ state: 'away', line: 'Away on your raid.' });
    expect(match.paragon()?.hp).toBeGreaterThan(0);

    match.send({ type: 'retreat' });
    expect(match.paragon()).toMatchObject({ state: 'home' });
  });

  it('says that the Paragon defends while the stronghold is raided', () => {
    const match = play(skirmishScenario(1));
    match.session.skip(OPEN_WAR_TICK + 300);
    expect(match.world.raids.some((raid) => raid.defender === 0 && raid.phase !== 'ended')).toBe(
      true,
    );
    expect(match.paragon()).toMatchObject({ state: 'home', line: 'Defending your stronghold.' });
  });

  it('says that a hurt Paragon heals at home', () => {
    const match = alone();
    const own = match.player().paragon?.unit;
    const world: WorldView = {
      ...match.world,
      units: match.world.units.map((unit) => (unit.id === own ? { ...unit, hp: 300 } : unit)),
    };
    expect(homeParagonOf(world, data, match.player())).toMatchObject({
      state: 'home',
      hp: 300,
      line: 'At home, healing.',
    });
  });

  it('counts a fallen Paragon back, but only while the Sanctum stands and works', () => {
    const match = alone();
    const own = match.player().paragon;
    if (own === null) throw new Error('The player has no Paragon.');
    const fallen: PlayerView = {
      ...match.player(),
      paragon: { ...own, unit: null, revivesTick: match.world.tick + 900 },
    };
    expect(homeParagonOf(match.world, data, fallen)).toEqual({
      type: 'orrinVale',
      name: 'Orrin Vale',
      state: 'fallen',
      hp: 0,
      maxHp: 0,
      line: 'Fallen. Back in 0:45.',
    });
    // With the Sanctum in ruins the wait stands still, and a clock would lie.
    const ruined: WorldView = {
      ...match.world,
      structures: match.world.structures.map((structure) =>
        structure.type === 'paragonSanctum' ? { ...structure, state: 'destroyed' } : structure,
      ),
    };
    expect(homeParagonOf(ruined, data, fallen)?.line).toBe(WAITS_FOR_SANCTUM);
  });
});
