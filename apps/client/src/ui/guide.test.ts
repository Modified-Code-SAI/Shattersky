import { GAME_DATA, indexGameData } from '@shattersky/data';
import type { Command, PlayerView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { skirmishScenario } from '../game/scenarios.ts';
import { Session } from '../game/session.ts';
import { GUIDE_STEPS, guideOf, type GuideView } from './guide.ts';
import type { SeatNames } from './names.ts';

const data = indexGameData(GAME_DATA);

/** What the guide may say once the first steps are done and no raid is going on. */
const AFTER_THE_STEPS = [
  'ascendNow',
  'attack',
  'trainMore',
  'build',
  'upgrade',
  'attackSmall',
  'truce',
  'skyshipBack',
  'busy',
];

/**
 * A skirmish, and the guide of its first seat. Its rival follows the script
 * when `rival` is true, and stands still otherwise.
 */
function play(rival = false) {
  const scenario = skirmishScenario(1);
  const session = new Session(
    { ...scenario, rivals: rival ? scenario.rivals : [], autoplay: false },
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
    guide: (view: GuideView = 'home', names: SeatNames = null) =>
      guideOf(session.sim.world, data, player(), {
        check: (command) => session.check(command),
        view,
        names,
      }),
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
    // The drawer marks the card it asks for.
    expect(guide.next?.piece).toBe('quarry');
  });

  it('moves on as soon as a building is placed, before it is finished', () => {
    const match = play();
    match.place('quarry', 25, 24);
    expect(match.guide().next?.id).toBe('aetherWell');
    match.place('aetherWell', 20, 26);
    expect(match.guide().next?.id).toBe('warHall');
    expect(match.guide().next?.piece).toBe('warHall');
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
    expect(waiting?.how).toContain('Nobody can raid until the truce ends');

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

  it('goes on once every step is done', () => {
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
      { check: (command) => match.session.check(command), view: 'home', names: null },
    );
    expect(done.done).toBe(GUIDE_STEPS.length);
    // The first steps are over, and the guide goes on with what to do now.
    expect(done.learning).toBe(false);
    expect(done.next?.urgent).toBe(false);
    expect(AFTER_THE_STEPS).toContain(done.next?.id);
    // A tip to build names the piece, so the drawer can mark it; any other names none.
    if (done.next?.id === 'build') expect(done.next.piece).toEqual(expect.any(String));
    else expect(done.next?.piece).toBeUndefined();
  });
});

describe('the guide in a raid', () => {
  it('warns when a rival comes, and says how to defend once raiders land', () => {
    const match = play(true);
    // The scripted rival of the skirmish scouts at tick 1300 and lands at 1600.
    match.session.skip(1320);
    const coming = match.guide().next;
    expect(coming).toMatchObject({ id: 'defendSoon', urgent: true });
    expect(coming?.how).toContain("Warden 2's skyship is scouting your stronghold");

    match.session.skip(320);
    const landed = match.guide().next;
    expect(landed).toMatchObject({ id: 'defend', urgent: true });
    expect(landed?.how).toContain('Thunderclap on a group of raiders');
    expect(landed?.how).toContain('Mend on a damaged building');
  });

  it('comes before the first steps, and leaves them where they were', () => {
    const match = play(true);
    match.session.skip(1320);
    const guide = match.guide();
    expect(guide.learning).toBe(true);
    expect(guide.next?.id).toBe('defendSoon');
    expect(guide.steps.find((step) => !step.done)?.id).toBe('quarry');
  });

  it('says to scout, then to land, on the player’s own raid', () => {
    const match = play();
    match.place('warHall', 20, 13);
    match.session.skip(1200);
    match.send({ type: 'trainSquad', unitType: 'kindling' });
    match.session.skip(200);
    match.send({ type: 'startRaid', target: 1 });
    expect(match.guide('raid').next?.id).toBe('scout');
    // Looking at home, the guide says how to get back to the raid, with the rival's name.
    const home = match.guide('home', ['Ansel', 'Brindle']).next;
    expect(home?.id).toBe('toRaid');
    expect(home?.title).toBe("Your skyship is over Brindle's island");

    const raid = match.session.sim.world.raids[0];
    match.session.skip((raid?.phaseEndsTick ?? 0) - match.session.sim.world.tick + 1);
    expect(match.session.sim.world.raids[0]?.phase).toBe('assault');
    expect(match.guide('raid').next?.id).toBe('landSquads');
  });
});
