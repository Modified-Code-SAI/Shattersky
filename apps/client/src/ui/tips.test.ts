import { GAME_DATA, indexGameData } from '@shattersky/data';
import type { Command, PlayerView } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { defaultBindings } from '../game/input/bindings.ts';
import { skirmishScenario } from '../game/scenarios.ts';
import { Session } from '../game/session.ts';
import { PARAGON_ABOUT, STRUCTURE_ABOUT, UNIT_ABOUT, type About } from './about.ts';
import { buildArmy } from './economy.ts';
import { buildBuildModel, type BuildExtras } from './model.ts';
import { paragonTip, pieceTip, placeTip, sendTip, tipText, troopTip } from './tips.ts';

const data = indexGameData(GAME_DATA);

/** A skirmish at its start, seen by the player, with the drawer and the army as the panel shows them. */
function skirmish() {
  const session = new Session(
    { ...skirmishScenario(1), autoplay: false },
    { beforeStep: () => undefined, onEvent: () => undefined },
  );
  const check = (command: Command) => session.check(command);
  const player: PlayerView | undefined = session.sim.world.players[session.localPlayer];
  if (player === undefined) throw new Error('The match has no local player.');
  const extras: BuildExtras = {
    piece: null,
    tab: 'defense',
    power: null,
    heroPower: null,
    selected: null,
    canRemove: false,
    blueprint: null,
    bindings: defaultBindings(),
    sandbox: false,
    check,
  };
  return {
    cards: buildBuildModel(session.sim.world, data, player, extras).cards,
    army: buildArmy(session.sim.world, data, player, check),
  };
}

function wordsOf(about: About): string[] {
  return [about.does, about.use, ...(about.weak === null ? [] : [about.weak])];
}

describe('what every building and troop is for', () => {
  it('has words for every building, troop and Paragon in the game data, and no others', () => {
    // A new piece needs its words in about.ts, in the pull request that adds it.
    expect(Object.keys(STRUCTURE_ABOUT).sort()).toEqual(
      GAME_DATA.structures.map((def) => def.id).sort(),
    );
    expect(Object.keys(UNIT_ABOUT).sort()).toEqual(GAME_DATA.units.map((def) => def.id).sort());
    expect(Object.keys(PARAGON_ABOUT).sort()).toEqual(
      GAME_DATA.paragons.map((def) => def.id).sort(),
    );
  });

  it('keeps the words short and plain, and leaves the numbers to the game data', () => {
    const all = [
      ...Object.values(STRUCTURE_ABOUT),
      ...Object.values(UNIT_ABOUT),
      ...Object.values(PARAGON_ABOUT),
    ];
    for (const about of all) {
      for (const words of wordsOf(about)) {
        // A whole sentence or two, that a quick look takes in.
        expect(words).toMatch(/^[A-Z].*\.$/);
        expect(words.length).toBeLessThanOrEqual(160);
        // Reach, damage and costs change with the balance: the pop-up takes them from the data.
        expect(words).not.toMatch(/\d/);
      }
    }
  });

  it('names only buildings, troops and Invocations that are in the game', () => {
    const names = new Set([
      ...GAME_DATA.structures.map((def) => def.name),
      ...GAME_DATA.units.map((def) => def.name),
      ...GAME_DATA.invocations.map((def) => def.name),
      ...GAME_DATA.paragons.map((def) => def.name),
    ]);
    const words = [
      ...Object.values(STRUCTURE_ABOUT),
      ...Object.values(UNIT_ABOUT),
      ...Object.values(PARAGON_ABOUT),
    ]
      .flatMap(wordsOf)
      .join(' ');
    // Every piece the words name, so that a piece renamed in the data is renamed here too.
    const named = [
      'Aether Cistern',
      'Ambush Coil',
      'Bolt Turret',
      'Colossus',
      'Cometcaster',
      'Cragback',
      'Gale Horn',
      'Great Charge',
      'Isolde Wren',
      'Kindling',
      'Launch Plate',
      'Magpie',
      'Mending Light',
      'Orrin Vale',
      'Prism Tower',
      'Repulsor Pylon',
      'Skyburst Mine',
      'Skywhale',
      'Snapmine',
      'Sol Maren',
      'Star Orrery',
      'Starheart',
      'Starstrike',
      'Stone Vault',
      'Stormpiercer',
      'Sunlance',
      'Thunder Manta',
      'Vessa Kirin',
      'War Hall',
    ];
    for (const name of named) {
      expect(names.has(name), name).toBe(true);
      expect(words).toContain(name);
    }
  });
});

describe('the pop-up over a card', () => {
  it('says what a building is for, then its weapon, its size and its cost', () => {
    const turret = skirmish().cards.find((card) => card.type === 'boltTurret');
    if (turret === undefined) throw new Error('No Bolt Turret in the drawer.');
    const tip = pieceTip(turret);
    expect(tip).toMatchObject({ name: 'Bolt Turret', kind: 'Defense', why: null });
    expect(tip.about).toBe(STRUCTURE_ABOUT.boltTurret);
    expect(tip.facts[0]).toMatch(/^Reach \S+ tiles · ground only · \d+ damage every \S+s\.$/);
    expect(tip.facts[1]).toMatch(/^2 by 2 tiles\. You have 0 of \d+\.$/);
    expect(tip.facts[2]).toMatch(/^Costs \d+ Skystone\. A Wisp builds it in \d+ seconds\.$/);
    expect(tipText(tip)).toBe(
      [
        'Bolt Turret. Defense.',
        STRUCTURE_ABOUT.boltTurret?.does,
        `Use it: ${STRUCTURE_ABOUT.boltTurret?.use}`,
        `Weak against: ${STRUCTURE_ABOUT.boltTurret?.weak}`,
        ...tip.facts,
      ].join(' '),
    );
  });

  it('says when a building unlocks, and leaves out a price the player cannot pay yet', () => {
    const repeater = skirmish().cards.find((card) => card.type === 'aetherRepeater');
    if (repeater === undefined) throw new Error('No Aether Repeater in the drawer.');
    const tip = pieceTip(repeater);
    expect(tip.why).toBe('Unlocks at tier IV.');
    expect(tip.facts.some((fact) => fact.startsWith('Costs'))).toBe(false);
    expect(tip.facts).toContain('3 by 3 tiles.');
    expect(tip.facts).toContain(
      'Switch it at home between its modes: Long reach, or Sky and ground.',
    );
  });

  it('says what a troop is for, what it does in a squad and what a squad costs', () => {
    const { army } = skirmish();
    const kindling = army.cards.find((card) => card.unitType === 'kindling');
    const manta = army.cards.find((card) => card.unitType === 'thunderManta');
    const tortoise = army.cards.find((card) => card.unitType === 'siegeTortoise');
    if (kindling === undefined || manta === undefined || tortoise === undefined) {
      throw new Error('A troop is missing from the army list.');
    }
    const tip = troopTip(kindling);
    expect(tip).toMatchObject({ name: 'Kindling', kind: 'Melee swarm' });
    expect(tip.about).toBe(UNIT_ABOUT.kindling);
    expect(tip.facts).toEqual([
      'Many small fighters, hand to hand.',
      expect.stringMatching(/^\d+ to a squad, \d+ army capacity\.$/),
      expect.stringMatching(/^A squad costs \d+ Aether and trains in [\d.]+ seconds\.$/),
    ]);
    // No War Hall stands at the start of a skirmish: the pop-up says why nothing trains.
    expect(tip.why).toContain('War Hall');
    expect(troopTip(manta).why).toBe('Unlocks at tier III.');
    // Once a squad can be trained, the pop-up says how.
    expect(troopTip({ ...kindling, ready: true, blocked: null })).toMatchObject({
      facts: expect.arrayContaining(['Click to train a squad.']) as unknown,
      why: null,
    });
    expect(troopTip(manta).facts).not.toContain('Click to train a squad.');
    expect(tipText(troopTip(tortoise))).toContain('the siege slot and no army capacity');
  });

  it('says what the Paragon is for, and what a card that sends a squad does', () => {
    const paragon = paragonTip('orrinVale', 'Orrin Vale', ['It can go on a raid.']);
    expect(paragon).toMatchObject({ kind: 'Your Paragon', facts: ['It can go on a raid.'] });
    expect(paragon.about).toBe(PARAGON_ABOUT.orrinVale);
    const send = sendTip(
      { unitType: 'cragback', name: 'Cragback', blocked: 'The hall is full.' },
      'Send inside the Garrison Hall',
      ['A click sends a Cragback squad inside.'],
    );
    expect(tipText(send)).toMatch(
      /^Cragback\. Send inside the Garrison Hall\. A big, tough beast .* The hall is full\.$/,
    );
  });

  it('has a plain pop-up for a piece with no words yet', () => {
    const tip = sendTip({ unitType: 'someday', name: 'Someday', blocked: null }, 'Troop', []);
    expect(tipText(tip)).toBe('Someday. Troop.');
  });
});

describe('where the pop-up opens', () => {
  const view = { width: 1280, height: 720 };
  const size = { width: 300, height: 160 };

  it('opens above a card in the drawer, centred on it', () => {
    const card = { left: 500, top: 620, width: 100, height: 60 };
    expect(placeTip(card, size, view, 'above')).toEqual({ left: 400, top: 450, side: 'above' });
  });

  it('opens below a card with no room above it', () => {
    const card = { left: 500, top: 40, width: 100, height: 60 };
    expect(placeTip(card, size, view, 'above')).toEqual({ left: 400, top: 110, side: 'below' });
  });

  it('opens to the left of a card in the panel at the right', () => {
    const card = { left: 1040, top: 300, width: 220, height: 50 };
    expect(placeTip(card, size, view, 'left')).toEqual({ left: 730, top: 245, side: 'left' });
  });

  it('never runs past the edge of the view', () => {
    // At the bottom right, it is pushed up and in.
    const low = placeTip({ left: 1040, top: 690, width: 220, height: 30 }, size, view, 'left');
    expect(low).toEqual({ left: 730, top: 552, side: 'left' });
    // At the left edge, it starts at the margin.
    const edge = placeTip({ left: 0, top: 620, width: 60, height: 60 }, size, view, 'above');
    expect(edge).toEqual({ left: 8, top: 450, side: 'above' });
    // With no room on the left, it opens above.
    const narrow = placeTip({ left: 100, top: 400, width: 80, height: 40 }, size, view, 'left');
    expect(narrow).toEqual({ left: 8, top: 230, side: 'above' });
  });
});
