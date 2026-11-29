import { GAME_DATA, indexGameData } from '@shattersky/data';
import { fixedFromFloat, type PlayerView, type WorldView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { OPEN_WAR_TICK, skirmishScenario } from '../game/scenarios.ts';
import { Session } from '../game/session.ts';
import { homeMapOf } from './home-map.ts';

const data = indexGameData(GAME_DATA);

const at = (x: number, y: number) => ({ x: fixedFromFloat(x), y: fixedFromFloat(y) });

/** A team match of four seats, seen from seat 0, whose partner is seat 2. */
const players = [0, 1, 0, 1].map((team, id) => ({ id, team }));
const me = players[0] as unknown as PlayerView;

function structure(type: string, tx: number, ty: number, more: object = {}) {
  return {
    type,
    island: 0,
    owner: 0,
    tile: { tx, ty },
    facing: 0,
    state: 'active',
    hp: 100,
    maxHp: 100,
    ...more,
  };
}

function unit(kind: string, owner: number, x: number, y: number, island = 0) {
  return { kind, owner, island, pos: at(x, y) };
}

const world = {
  players,
  islands: [0, 1, 2, 3].map((id) => ({
    id,
    owner: id,
    sizeTiles: 44,
    centre: at(22, 22),
    buildRadius: fixedFromFloat(15),
    rimRadius: fixedFromFloat(20),
  })),
  structures: [
    structure('starheart', 20, 20),
    structure('boltTurret', 10, 12, { hp: 40 }),
    structure('quarry', 28, 14, { state: 'destroyed', hp: 0 }),
    structure('wall', 12, 30),
    structure('snapmine', 16, 16),
    // Another Warden's island is not on the map.
    structure('boltTurret', 10, 12, { island: 1, owner: 1 }),
  ],
  units: [
    unit('raider', 1, 5.5, 22),
    // A raiding Paragon is a raider too.
    unit('paragon', 1, 6, 23),
    // The player's own Paragon, and a squad of the partner's from the hall.
    unit('paragon', 0, 21, 25),
    unit('defender', 2, 18, 24),
    // Troops on another island are not on the map.
    unit('raider', 0, 22, 22, 1),
  ],
} as unknown as WorldView;

describe('the small map of home', () => {
  it('draws the island and its buildings, with how each is doing', () => {
    const map = homeMapOf(world, data, me, 0);
    expect(map).toMatchObject({ size: 44, centreX: 22, centreY: 22, buildRadius: 15 });
    expect(map?.rimRadius).toBe(20);
    expect(map?.pieces).toEqual([
      { x: 20, y: 20, w: 4, h: 4, look: 'whole', wall: false },
      { x: 10, y: 12, w: 2, h: 2, look: 'hurt', wall: false },
      { x: 28, y: 14, w: 3, h: 3, look: 'fallen', wall: false },
      // A wall, but no trap: one is too small to make out.
      { x: 12, y: 30, w: 1, h: 1, look: 'whole', wall: true },
    ]);
  });

  it('marks the raiders and the troops that guard the island', () => {
    const map = homeMapOf(world, data, me, 0);
    expect(map?.raiders).toEqual([
      { x: 5.5, y: 22 },
      { x: 6, y: 23 },
    ]);
    expect(map?.guards).toEqual([
      { x: 21, y: 25 },
      { x: 18, y: 24 },
    ]);
  });

  it('turns the way the camera looks at home', () => {
    expect(homeMapOf(world, data, me, 0)?.turn).toBe(0);
    expect(homeMapOf(world, data, me, 0.66)?.turn).toBe(37.8);
    expect(homeMapOf(world, data, me, -Math.PI / 2)?.turn).toBe(-90);
  });

  it('follows a raid on the stronghold in a match', () => {
    const session = new Session(
      { ...skirmishScenario(1), autoplay: false },
      { beforeStep: () => undefined, onEvent: () => undefined },
    );
    const player = (): PlayerView => {
      const found = session.sim.world.players[session.localPlayer];
      if (found === undefined) throw new Error('The match has no local player.');
      return found;
    };
    const home = session.sim.world.structures.filter(
      (entry) =>
        entry.island === session.localPlayer && data.structure(entry.type)?.category !== 'trap',
    );
    const before = homeMapOf(session.sim.world, data, player(), 0.66);
    expect(before?.pieces).toHaveLength(home.length);
    expect(before?.raiders).toEqual([]);
    // The rival of the skirmish lands its squads a while after its assault begins.
    session.skip(OPEN_WAR_TICK + 700);
    expect(homeMapOf(session.sim.world, data, player(), 0.66)?.raiders.length).toBeGreaterThan(0);
  });
});
