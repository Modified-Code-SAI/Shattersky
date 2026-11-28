import { GAME_DATA, indexGameData } from '@shattersky/data';
import type { Command, PlayerView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { skirmishScenario } from '../game/scenarios.ts';
import { Session } from '../game/session.ts';
import { GUIDE_STEPS, guideOf } from './guide.ts';

const data = indexGameData(GAME_DATA);

/** A skirmish with nobody else moving, and the guide of its first seat. */
function play() {
  const session = new Session(
    { ...skirmishScenario(1), rivals: [], autoplay: false },
    { beforeStep: () => undefined, onEvent: () => undefined },
  );
  const player = (): PlayerView => {
    const found = session.sim.world.players[session.localPlayer];
    if (found === undefined) throw new Error('The match has no local player.');
    return found;
  };
  const send = (command: Command): void => {
    expect(session.check(command)).toBeNull();
    session.send(command);
    session.skip(1);
  };
  return {
    session,
    player,
    send,
    guide: () => guideOf(session.sim.world, data, player()),
    place(structureType: string, tx: number, ty: number): void {
      send({ type: 'placeStructure', structureType, tile: { tx, ty }, facing: 0 });
    },
  };
}

describe('the guide of a first match', () => {
  it('starts at the Quarry, with nothing done', () => {
    const guide = play().guide();
    expect(guide.steps.map((step) => step.id)).toEqual(GUIDE_STEPS);
    expect(guide.done).toBe(0);
    expect(guide.next?.id).toBe('quarry');
    expect(guide.next?.how).toContain('drawer');
  });

  it('moves on as soon as a building is placed, before it is finished', () => {
    const match = play();
    match.place('quarry', 25, 24);
    expect(match.guide().next?.id).toBe('aetherWell');
    match.place('aetherWell', 20, 26);
    expect(match.guide().next?.id).toBe('warHall');
    expect(match.guide().done).toBe(2);
  });

  it('skips a step the Warden took out of order', () => {
    const match = play();
    match.place('warHall', 20, 13);
    const guide = match.guide();
    // The War Hall is ticked, and the Quarry is still what comes next.
    expect(guide.steps.find((step) => step.id === 'warHall')?.done).toBe(true);
    expect(guide.next?.id).toBe('quarry');
  });

  it('counts squads in training, and says why the raid has to wait', () => {
    const match = play();
    match.place('quarry', 25, 24);
    match.place('aetherWell', 20, 26);
    // Two Builder Wisps build two things at a time.
    match.session.skip(200);
    match.place('warHall', 20, 13);
    expect(match.guide().next?.id).toBe('train');
    // Squads are trained once the War Hall stands.
    match.session.skip(400);
    match.send({ type: 'trainSquad', unitType: 'kindling' });
    expect(match.guide().next?.id).toBe('train');
    match.send({ type: 'trainSquad', unitType: 'kindling' });
    expect(match.guide().next?.id).toBe('defense');

    match.place('boltTurret', 18, 27);
    const waiting = match.guide().next;
    expect(waiting?.id).toBe('raid');
    expect(waiting?.how).toContain('Raids open when Founding ends');

    // After the truce the same step says how to go.
    match.session.skip(1200);
    expect(match.session.sim.world.match.phase).not.toBe('founding');
    expect(match.guide().next?.how).toContain('sky chart');
  });

  it('follows a raid from the launch to the first building down', () => {
    const match = play();
    match.place('warHall', 20, 13);
    match.session.skip(1200);
    match.send({ type: 'trainSquad', unitType: 'kindling' });
    match.session.skip(200);
    match.send({ type: 'startRaid', target: 1 });
    const flying = match.guide();
    expect(flying.steps.find((step) => step.id === 'raid')?.done).toBe(true);
    // One squad was enough to raid with, so the step about training is behind the Warden.
    expect(flying.steps.find((step) => step.id === 'train')?.done).toBe(true);
    expect(flying.steps.find((step) => step.id === 'land')?.done).toBe(false);
  });

  it('has nothing next once every step is done', () => {
    const match = play();
    const world = match.session.sim.world;
    // A match in which everything has happened, said in the readable state.
    const done = guideOf(
      {
        ...world,
        structures: [
          ...world.structures,
          ...['quarry', 'aetherWell', 'warHall', 'boltTurret'].map((type, i) => ({
            ...world.structures[0]!,
            id: 9000 + i,
            type,
            owner: 0,
          })),
        ],
        raids: [
          {
            id: 1,
            attackers: [0],
            defender: 1,
            island: 1,
            phase: 'ended',
            phaseEndsTick: null,
            sigils: [],
            destroyed: 1,
            destructible: 9,
            loot: { skystone: 0, aether: 0, starshards: 0 },
            endReason: 'retreat',
          },
        ],
      },
      data,
      { ...match.player(), tier: 2 },
    );
    expect(done.done).toBe(GUIDE_STEPS.length);
    expect(done.next).toBeNull();
  });
});
