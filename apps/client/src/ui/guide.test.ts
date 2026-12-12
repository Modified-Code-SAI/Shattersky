import { GAME_DATA, indexGameData } from '@shattersky/data';
import type { Command, PlayerView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { OPEN_WAR_TICK, skirmishScenario } from '../game/scenarios.ts';
import { Session } from '../game/session.ts';
import { GUIDE_STEPS, guideOf, type GuideView } from './guide.ts';
import type { SeatNames } from './names.ts';

const data = indexGameData(GAME_DATA);

/** What the guide may say once the first steps are done and no raid is going on. */
const AFTER_THE_STEPS = [
  'ascendNow',
  'skyDrop',
  'upgradeWarHall',
  'rearm',
  'attack',
  'trainMore',
  'antiAir',
  'walls',
  'trap',
  'storage',
  'buildForge',
  'buildResearch',
  'buildGarrison',
  'build',
  'upgradeSkyDock',
  'upgrade',
  'prepareSpell',
  'research',
  'garrison',
  'partnerGarrison',
  'attackSmall',
  'truce',
  'skyshipBack',
  'busy',
];

/** The tips that ask for a piece from the drawer. */
const BUILD_TIPS = [
  'antiAir',
  'walls',
  'trap',
  'storage',
  'buildForge',
  'buildResearch',
  'buildGarrison',
  'build',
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

  it('guides Starheart Ascension and base prep during the Founding truce, then raids in Open War', () => {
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
    // While waiting for the Founding truce to end, immediately guide Starheart Ascension to Tier II!
    const ascend = match.guide().next;
    expect(ascend?.id).toBe('ascend');
    expect(ascend?.worldTarget?.kind).toBe('structure');

    // Selecting the Starheart switches the pointer straight to the Ascend button!
    const heart = match.session.sim.world.structures.find(
      (s) => s.owner === 0 && s.type === 'starheart',
    );
    expect(heart).toBeDefined();
    const selectedAscend = guideOf(match.session.sim.world, data, match.player(), {
      check: (command) => match.session.check(command),
      view: 'home',
      names: null,
      selectedStructureId: heart?.id ?? null,
    }).next;
    expect(selectedAscend?.uiTarget?.testid).toBe('upgrade');

    // Start ascending! While Starheart upgrades during truce, coach productive prep (walls/troops).
    match.send({ type: 'upgradeStructure', structure: heart!.id });
    const whileUpgrading = match.guide().next;
    expect(whileUpgrading?.id).not.toBe('ascend');

    // Finish ascending to Tier II still during Founding truce -> coaches claiming the landed Sky-Drop,
    // then immediately guides War Hall Lv 2!
    match.session.skip(620);
    expect(match.player().tier).toBe(2);
    expect(match.session.sim.world.match.phase).toBe('founding');
    expect(match.guide().next?.id).toBe('skyDrop');
    for (const drop of match.session.sim.world.skyDrops.filter((d) => d.island === 0)) {
      match.send({ type: 'claimSkyDrop', drop: drop.id });
    }
    expect(['ascendNow', 'upgradeWarHall']).toContain(match.guide().next?.id);

    // After the truce ends, the raid step points straight at the sky chart!
    match.session.skip(OPEN_WAR_TICK);
    expect(match.session.sim.world.match.phase).not.toBe('founding');
    expect(match.guide().next?.id).toBe('raid');
    expect(match.guide().next?.how).toContain('sky chart');
  });

  it('follows a raid from the launch to the first building down', () => {
    const match = play();
    match.place('warHall', 20, 13);
    match.session.skip(OPEN_WAR_TICK);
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
            renownSigils: 3,
            destroyed: 1,
            destructible: 9,
            loot: { skystone: 0, aether: 0, starshards: 0 },
            endReason: 'retreat',
            teamBondCharge: 0,
            teamBondActive: false,
            teamComboCount: 0,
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
    if (BUILD_TIPS.includes(done.next?.id ?? '')) {
      expect(done.next?.piece).toEqual(expect.any(String));
    } else {
      expect(done.next?.piece).toBeUndefined();
    }
  });
});

describe('the guide in a raid', () => {
  it('warns when a rival comes, and says how to defend once raiders land', () => {
    const match = play(true);
    // The scripted rival of the skirmish scouts 100 ticks into open war and lands 300 later.
    match.session.skip(OPEN_WAR_TICK + 120);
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
    match.session.skip(OPEN_WAR_TICK + 120);
    const guide = match.guide();
    expect(guide.learning).toBe(true);
    expect(guide.next?.id).toBe('defendSoon');
    expect(guide.steps.find((step) => !step.done)?.id).toBe('quarry');
  });

  it('says to scout, then to land, on the player’s own raid', () => {
    const match = play();
    match.place('warHall', 20, 13);
    match.session.skip(OPEN_WAR_TICK);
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

/**
 * The guide once every first step is done, in a match told in the readable
 * state: the player's buildings besides the ones a match starts with, their
 * tier and their rival's, and one raid behind them on the rival. Nothing can
 * be upgraded but the buildings `upgradable` names, so that the Starheart's
 * next tier does not come first. The buildings of `types` are 9000 onwards.
 */
function afterSteps(
  match: ReturnType<typeof play>,
  {
    types = ['quarry', 'aetherWell', 'warHall', 'boltTurret'],
    tier = 2,
    rivalTier = 1,
    upgradable = [],
  }: { types?: string[]; tier?: number; rivalTier?: number; upgradable?: number[] } = {},
) {
  const world = match.session.sim.world;
  const first = world.structures[0];
  if (first === undefined) throw new Error('The match has no structures.');
  return guideOf(
    {
      ...world,
      players: world.players.map((other) =>
        other.id === 1 ? { ...other, tier: rivalTier } : other,
      ),
      structures: [
        ...world.structures,
        ...types.map((type, i) => ({ ...first, id: 9000 + i, type, owner: 0 })),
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
          renownSigils: 3,
          destroyed: 1,
          destructible: 9,
          loot: { skystone: 0, aether: 0, starshards: 0 },
          endReason: 'retreat',
          teamBondCharge: 0,
          teamBondActive: false,
          teamComboCount: 0,
        },
      ],
    },
    data,
    { ...match.player(), tier },
    {
      check: (command) =>
        command.type === 'upgradeStructure'
          ? upgradable.includes(command.structure)
            ? null
            : 'notEnoughResources'
          : match.session.check(command),
      view: 'home',
      names: null,
    },
  ).next;
}

describe('the guide on what the stronghold lacks', () => {
  it('asks for a defense that shoots flyers once a rival can send them', () => {
    const match = play();
    // A rival of tier I cannot train flyers yet.
    expect(afterSteps(match)?.id).not.toBe('antiAir');
    const tip = afterSteps(match, { rivalTier: 3 });
    expect(tip?.id).toBe('antiAir');
    expect(tip?.how).toContain('Rivals of tier III can send flyers');
    expect(tip?.piece).toBe('watchspire');
    // One defense that shoots flyers is enough.
    const covered = afterSteps(match, {
      types: ['quarry', 'aetherWell', 'warHall', 'boltTurret', 'watchspire'],
      rivalTier: 3,
    });
    expect(covered?.id).not.toBe('antiAir');
  });

  it('asks for the War Hall to be upgraded once the tier has troops it cannot train', () => {
    const match = play();
    // The War Hall is 9002, at level 1, and the player is at tier II.
    const tip = afterSteps(match, { upgradable: [9002] });
    expect(tip?.id).toBe('upgradeWarHall');
    expect(tip?.title).toBe('Upgrade your War Hall');
    expect(tip?.how).toContain('"Upgrade to level 2"');
    expect(tip?.how).toContain('the Cragback');
    // At tier I it has every troop the tier gives, and other upgrades come later.
    expect(afterSteps(match, { tier: 1, upgradable: [9002] })?.id).not.toBe('upgradeWarHall');
    // Nor is it asked for when it cannot be upgraded now.
    expect(afterSteps(match)?.id).not.toBe('upgradeWarHall');
  });

  it('asks for walls from tier II, and for a trap once two defenses stand', () => {
    const match = play();
    const walls = afterSteps(match);
    expect(walls?.id).toBe('walls');
    expect(walls?.how).toContain('press and drag');
    expect(walls?.piece).toBe('wall');

    const trap = afterSteps(match, {
      types: ['quarry', 'aetherWell', 'warHall', 'boltTurret', 'boltTurret', 'wall'],
    });
    expect(trap?.id).toBe('trap');
    expect(trap?.title).toBe('Hide a Snapmine');
    expect(trap?.piece).toBe('snapmine');
  });
});

describe('the guide on which troops to land', () => {
  it("gives a hint on the player's own raid when the island calls for one", () => {
    const match = play();
    match.place('warHall', 20, 13);
    match.session.skip(OPEN_WAR_TICK);
    match.send({ type: 'trainSquad', unitType: 'kindling' });
    match.session.skip(200);
    match.send({ type: 'startRaid', target: 1 });
    // The rival of the skirmish has a Bolt Turret, a Watchspire and a few walls: nothing stands out.
    expect(match.guide('raid').next?.hint).toBeUndefined();

    // A Cometcaster in sight hits a whole group of Kindling at once.
    const world = match.session.sim.world;
    const first = world.structures.find((structure) => structure.owner === 1);
    if (first === undefined) throw new Error('The rival has no structures.');
    const tip = guideOf(
      {
        ...world,
        structures: [...world.structures, { ...first, id: 9100, type: 'cometcaster' }],
      },
      data,
      match.player(),
      { check: (command) => match.session.check(command), view: 'raid', names: null },
    ).next;
    expect(tip?.id).toBe('scout');
    expect(tip?.hint).toContain('The Cometcaster here hits a whole group at once');
    expect(tip?.unit).toBe('kindling');
  });
});

describe('the live tutorial pointers and all game modes', () => {
  it('points at the tab, then the card, then open grass while placing a building', () => {
    const match = play();
    const world = match.session.sim.world;
    const player = match.player();
    const check = (command: Command) => match.session.check(command);

    // Closed tab -> points at the Economy tab first.
    const wrongTab = guideOf(world, data, player, {
      check,
      view: 'home',
      names: null,
      openTab: 'defense',
      pickedPiece: null,
    });
    expect(wrongTab.next?.uiTarget?.testid).toBe('tab-economy');
    expect(wrongTab.next?.worldTarget).toBeUndefined();

    // Correct tab open -> points directly at the Quarry card.
    const openTab = guideOf(world, data, player, {
      check,
      view: 'home',
      names: null,
      openTab: 'economy',
      pickedPiece: null,
    });
    expect(openTab.next?.uiTarget?.testid).toBe('piece-quarry');
    expect(openTab.next?.actions.length).toBeGreaterThan(0);
    expect(openTab.next?.why.length).toBeGreaterThan(0);

    // Quarry already in hand -> switches to a 3D buildSpot beacon on the island grass!
    const inHand = guideOf(world, data, player, {
      check,
      view: 'home',
      names: null,
      openTab: 'economy',
      pickedPiece: 'quarry',
    });
    expect(inHand.next?.uiTarget).toBeUndefined();
    expect(inHand.next?.worldTarget?.kind).toBe('buildSpot');
  });

  it('guides the Proving ground raid mode step by step', () => {
    const match = play();
    const world = match.session.sim.world;
    const player = {
      ...match.player(),
      squads: [{ unitType: 'kindling', count: 3 }],
    };
    const check = (command: Command) => match.session.check(command);

    const pickSquad = guideOf(world, data, player, {
      check,
      view: 'raid',
      names: null,
      scenario: 'provingGround',
      armedKind: null,
    });
    expect(pickSquad.mode).toBe('provingGround');
    expect(pickSquad.next?.id).toBe('pgLandSquad');
    expect(pickSquad.next?.uiTarget?.testid).toBe('squad-kindling');

    const dropSquad = guideOf(world, data, player, {
      check,
      view: 'raid',
      names: null,
      scenario: 'provingGround',
      armedKind: 'squad',
    });
    expect(dropSquad.next?.uiTarget).toBeUndefined();
    expect(dropSquad.next?.worldTarget?.kind).toBe('landingRing');
  });

  it('guides the Stronghold builder mode from defenses to walls to saving', () => {
    const match = play();
    const world = match.session.sim.world;
    const player = match.player();
    const check = (command: Command) => match.session.check(command);

    const first = guideOf(world, data, player, {
      check,
      view: 'home',
      names: null,
      scenario: 'builder',
      openTab: 'defense',
      pickedPiece: null,
    });
    expect(first.mode).toBe('builder');
    expect(first.next?.id).toBe('bldDefense');
    expect(first.next?.uiTarget?.testid).toBe('piece-boltTurret');

    const withDefense = guideOf(
      {
        ...world,
        structures: [
          ...world.structures,
          { ...world.structures[0]!, id: 9500, type: 'boltTurret', owner: 0 },
        ],
      },
      data,
      player,
      {
        check,
        view: 'home',
        names: null,
        scenario: 'builder',
        openTab: 'defense',
      },
    );
    expect(withDefense.next?.id).toBe('bldWall');
    expect(withDefense.next?.uiTarget?.testid).toBe('tab-walls');
  });

  it('guides Tier II Invocation Forge, Research Spire, and Tier III Garrison Hall milestones', () => {
    const match = play();
    const base = [
      'quarry',
      'aetherWell',
      'warHall',
      'boltTurret',
      'boltTurret',
      'wall',
      'snapmine',
      'stoneVault',
      'aetherCistern',
    ];
    const forge = afterSteps(match, { types: base, tier: 2 });
    expect(forge?.id).toBe('buildForge');
    expect(forge?.piece).toBe('invocationForge');

    const research = afterSteps(match, { types: [...base, 'invocationForge'], tier: 2 });
    expect(research?.id).toBe('buildResearch');
    expect(research?.piece).toBe('researchSpire');

    const garrison = afterSteps(match, {
      types: [...base, 'invocationForge', 'researchSpire'],
      tier: 3,
    });
    expect(garrison?.id).toBe('buildGarrison');
    expect(garrison?.piece).toBe('garrisonHall');
  });

  it('points at a ready Paragon power while your Hero fights on a live raid', () => {
    const match = play();
    match.place('warHall', 20, 13);
    match.session.skip(OPEN_WAR_TICK);
    match.send({ type: 'trainSquad', unitType: 'kindling' });
    match.session.skip(200);
    match.send({ type: 'startRaid', target: 1 });
    const raid = match.session.sim.world.raids[0]!;
    match.session.skip((raid.phaseEndsTick ?? 0) - match.session.sim.world.tick + 1);

    // Simulate all squads landed and Orrin Vale already fighting on island 1 with Boulder Hurl ready.
    const world = match.session.sim.world;
    const player = match.player();
    const heroUnitId = player.paragon?.unit;
    expect(heroUnitId).toBeDefined();
    const fighting = guideOf(
      {
        ...world,
        units: world.units.map((u) => (u.id === heroUnitId ? { ...u, island: 1 } : u)),
      },
      data,
      { ...player, squads: [] },
      { check: (command) => match.session.check(command), view: 'raid', names: null },
    ).next;
    expect(fighting?.title).toContain('Boulder Hurl');
    expect(fighting?.uiTarget?.testid).toBe('power-1');
  });

  it('adapts Proving Ground hero and power tips to whichever Paragon the player selected', () => {
    const match = play();
    match.place('warHall', 20, 13);
    match.session.skip(OPEN_WAR_TICK);
    match.send({ type: 'trainSquad', unitType: 'kindling' });
    match.session.skip(200);
    match.send({ type: 'startRaid', target: 1 });
    const raid = match.session.sim.world.raids[0]!;
    match.session.skip((raid.phaseEndsTick ?? 0) - match.session.sim.world.tick + 1);
    const world = match.session.sim.world;
    const player = match.player();
    const vessaPlayer = {
      ...player,
      squads: [],
      paragon:
        player.paragon === null
          ? null
          : { ...player.paragon, type: 'vessaKirin' as const, powerReadyTicks: [0, 0, 0] as const },
    };

    const heroUnitId = vessaPlayer.paragon?.unit;
    const baseUnit = world.units[0]!;
    const withSquadLanded = {
      ...world,
      units: [
        ...world.units,
        {
          ...baseUnit,
          id: 9999,
          owner: player.id,
          island: 1,
          kind: 'raider' as const,
          type: 'kindling' as const,
        },
      ],
    };

    const dropStep = guideOf(withSquadLanded, data, vessaPlayer, {
      check: (command) => match.session.check(command),
      view: 'raid',
      names: null,
      scenario: 'provingGround',
    }).next;
    expect(dropStep?.id).toBe('pgParagon');
    expect(dropStep?.how).toContain('Vessa Kirin');
    expect(dropStep?.how).not.toContain('Orrin');

    const powerStep = guideOf(
      {
        ...withSquadLanded,
        units: withSquadLanded.units.map((u) => (u.id === heroUnitId ? { ...u, island: 1 } : u)),
      },
      data,
      vessaPlayer,
      {
        check: (command) => match.session.check(command),
        view: 'raid',
        names: null,
        scenario: 'provingGround',
      },
    ).next;
    expect(powerStep?.id).toBe('pgPower');
    expect(powerStep?.why).toContain('Lightning Dash');
    expect(powerStep?.why).not.toContain('Boulder Hurl');
  });
});
