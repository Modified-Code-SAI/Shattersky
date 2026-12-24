import { GAME_DATA, indexGameData } from '@shattersky/data';
import {
  TICK_MS,
  fixedToFloat,
  type Command,
  type MatchSetup,
  type PlayerSetup,
} from '@shattersky/protocol';
import { createDemoSetup } from '@shattersky/sim';
import { describe, expect, it } from 'vitest';
import { distance, fromVec2 } from '../ground.ts';
import { provingGroundScenario } from '../scenarios.ts';
import { Session } from '../session.ts';
import { RaidTool, fights, paragonStatus, sameArmed } from './raid-tool.ts';
import type { PointerInfo, ToolHost } from './tool.ts';

const data = indexGameData(GAME_DATA);

/** The middle of the Proving ground island, and spots measured from it. */
const MIDDLE = 22;
const ON_RING = { x: MIDDLE, z: MIDDLE + 19.5 };
const IN_THE_MIDDLE = { x: MIDDLE + 6, z: MIDDLE + 6 };

function at(point: { x: number; z: number }, shift = false): PointerInfo {
  return { ground: point, shift };
}

/**
 * A Proving ground raid with the real simulation under it, and nothing playing
 * by itself. Another `setup` gives the same raid with something changed.
 */
function raid(setup: MatchSetup = provingGroundScenario(1).setup) {
  const scenario = provingGroundScenario(1);
  const sent: Command[] = [];
  const session = new Session(
    { setup, localPlayer: scenario.localPlayer, script: [], autoplay: false },
    { beforeStep: () => undefined, onEvent: () => undefined },
  );
  const send = session.send.bind(session);
  session.send = (command) => {
    sent.push(command);
    return send(command);
  };
  const island = session.sim.world.islands[scenario.viewIsland];
  if (island === undefined) throw new Error('The raid has no island.');
  const said: string[] = [];
  const host: ToolHost = {
    session,
    data,
    island,
    say: (line) => said.push(line),
    changed: () => undefined,
  };
  const tool = new RaidTool(host);
  const tick = (): number => session.advance(TICK_MS);
  const raider = () => {
    const player = session.sim.world.players[0];
    if (player === undefined) throw new Error('The raid has no raider.');
    return player;
  };
  /** The raider's Paragon, once it stands on the island. */
  const paragon = () => {
    const id = raider().paragon?.unit ?? null;
    const unit = session.sim.world.units.find((entry) => entry.id === id);
    if (unit?.island !== island.id) throw new Error('The Paragon is not on the island.');
    return unit;
  };
  return {
    tool,
    session,
    island,
    sent,
    said,
    tick,
    raider,
    paragon,
    status: () => paragonStatus(session.sim.world, raider(), island.id),
    /** Sends the Paragon down onto the ring and waits until it stands there. */
    landParagon: (): void => {
      tool.arm({ kind: 'paragon' });
      tool.press(at(ON_RING));
      tool.release(at(ON_RING), false);
      for (let i = 0; i < 200; i++) {
        tick();
        if (paragonStatus(session.sim.world, raider(), island.id) === 'fighting') return;
      }
      throw new Error('The Paragon never landed.');
    },
    stock: (unitType: string) =>
      raider().squads.find((entry) => entry.unitType === unitType)?.count,
  };
}

/** The Proving ground with something about the raider changed. */
function withRaider(change: Partial<PlayerSetup>): MatchSetup {
  const setup = provingGroundScenario(1).setup;
  const [raider, ...others] = setup.players;
  if (raider === undefined) throw new Error('The Proving ground has no raider.');
  return { ...setup, players: [{ ...raider, ...change }, ...others] };
}

describe('sameArmed', () => {
  it('tells what is in hand apart', () => {
    expect(sameArmed(null, null)).toBe(true);
    expect(sameArmed({ kind: 'paragon' }, null)).toBe(false);
    expect(
      sameArmed({ kind: 'squad', unitType: 'kindling' }, { kind: 'squad', unitType: 'kindling' }),
    ).toBe(true);
    expect(
      sameArmed({ kind: 'squad', unitType: 'kindling' }, { kind: 'squad', unitType: 'cragback' }),
    ).toBe(false);
    expect(sameArmed({ kind: 'power', slot: 0 }, { kind: 'power', slot: 1 })).toBe(false);
  });
});

describe('picking a squad', () => {
  it('picks a card up and puts it down again', () => {
    const { tool } = raid();
    expect(tool.wantsPress()).toBe(false);
    tool.arm({ kind: 'squad', unitType: 'kindling' });
    expect(tool.armed).toEqual({ kind: 'squad', unitType: 'kindling' });
    expect(tool.wantsPress()).toBe(true);
    tool.arm({ kind: 'squad', unitType: 'kindling' });
    expect(tool.armed).toBeNull();
  });

  it('picks cards with the number keys, in the order of the deck', () => {
    const { tool } = raid();
    expect(tool.act('slot2')).toBe(true);
    expect(tool.armed).toEqual({ kind: 'squad', unitType: 'glintshot' });
    expect(tool.act('slot9')).toBe(false);
    expect(tool.act('jumpToAlert')).toBe(false);
  });

  it('puts the card down on a right click or Escape', () => {
    const { tool } = raid();
    tool.arm({ kind: 'squad', unitType: 'kindling' });
    tool.secondary(at(ON_RING));
    expect(tool.armed).toBeNull();
    expect(tool.cancel()).toBe(false);
  });

  it('draws enemy defense threat range and highlight when hovering a standing defense, scaled on elevated terraces', () => {
    const { tool, session, island } = raid();
    const turret = session.sim.world.structures.find(
      (entry) => entry.island === island.id && entry.type === 'boltTurret',
    );
    expect(turret).toBeDefined();
    if (turret === undefined) return;
    tool.hover(at({ x: turret.tile.tx + 1, z: turret.tile.ty + 1 }));
    expect(tool.hoveredStructureId).toBe(turret.id);
    const over = tool.overlay();
    expect(over.highlights).toHaveLength(1);
    expect(over.highlights[0]?.structure).toBe(turret.id);
    expect(over.reaches).toHaveLength(1);
    expect(over.reaches[0]?.tone).toBe('bad');
    expect(over.reaches[0]?.range).toBeCloseTo(6, 3);

    // Leaving the canvas clears the hover highlight & threat ring cleanly.
    tool.leave();
    expect(tool.hoveredStructureId).toBeNull();
    expect(tool.overlay().reaches).toHaveLength(0);
  });
});

describe('landing a squad', () => {
  it('lands the squad in hand where the ring is clicked', () => {
    const { tool, sent, tick, stock, session } = raid();
    tool.arm({ kind: 'squad', unitType: 'kindling' });
    tool.press(at(ON_RING));
    tool.release(at(ON_RING), false);
    tick();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'landSquad', unitType: 'kindling', firstTarget: null });
    expect(stock('kindling')).toBe(2);
    // The squad falls for a moment before it stands on the island.
    for (let i = 0; i < 60; i++) tick();
    expect(session.sim.world.units.length).toBeGreaterThan(0);
    // More of them are left, so the card stays in hand.
    expect(tool.armed).not.toBeNull();
  });

  it('refuses a landing off the ring and says why', () => {
    const { tool, sent, said } = raid();
    tool.arm({ kind: 'squad', unitType: 'kindling' });
    tool.press(at(IN_THE_MIDDLE));
    tool.release(at(IN_THE_MIDDLE), false);
    expect(sent).toHaveLength(0);
    expect(said).toEqual(['Squads can only land on the sandy ring.']);
  });

  it('marks the landing spot good on the ring and bad off it', () => {
    const { tool } = raid();
    tool.arm({ kind: 'squad', unitType: 'kindling' });
    tool.hover(at(ON_RING));
    expect(tool.overlay().landings).toEqual([{ ...ON_RING, valid: true }]);
    tool.hover(at(IN_THE_MIDDLE));
    expect(tool.overlay().landings[0]?.valid).toBe(false);
    tool.leave();
    expect(tool.overlay().landings).toHaveLength(0);
  });

  it('puts the card down after the last squad of its kind', () => {
    const { tool, tick } = raid();
    tool.arm({ kind: 'squad', unitType: 'glintshot' });
    for (let i = 0; i < 2; i++) {
      tool.press(at(ON_RING));
      tool.release(at(ON_RING), false);
      tick();
    }
    expect(tool.armed).toBeNull();
    // A spent card cannot be picked with its key.
    expect(tool.act('slot2')).toBe(false);
  });
});

describe('a first target', () => {
  it('sends the squad at the building the drag ends on', () => {
    const { tool, sent, session, island } = raid();
    const starheart = session.sim.world.structures.find(
      (entry) => entry.type === 'starheart' && entry.island === island.id,
    );
    if (starheart === undefined) throw new Error('No Starheart.');
    const onIt = { x: starheart.tile.tx + 1.5, z: starheart.tile.ty + 1.5 };

    tool.arm({ kind: 'squad', unitType: 'cragback' });
    tool.press(at(ON_RING));
    tool.drag(at(onIt));
    const marks = tool.overlay();
    expect(marks.arrow).not.toBeNull();
    expect(marks.highlights).toMatchObject([{ structure: starheart.id, tone: 'target' }]);

    tool.release(at(onIt), true);
    expect(sent[0]).toMatchObject({
      type: 'landSquad',
      unitType: 'cragback',
      firstTarget: { kind: 'structure', structure: starheart.id },
    });
  });

  it('sends the squad at a spot when the drag ends on open ground', () => {
    const { tool, sent } = raid();
    const open = { x: MIDDLE - 12, z: MIDDLE + 10 };
    tool.arm({ kind: 'squad', unitType: 'cragback' });
    tool.press(at(ON_RING));
    tool.drag(at(open));
    tool.release(at(open), true);
    const command = sent[0];
    if (command?.type !== 'landSquad' || command.firstTarget?.kind !== 'point') {
      throw new Error('Expected a landing aimed at a spot.');
    }
    expect(fixedToFloat(command.firstTarget.at.x)).toBeCloseTo(open.x, 3);
    expect(fixedToFloat(command.firstTarget.at.y)).toBeCloseTo(open.z, 3);
  });

  it('sends a troop that cannot fight to the spot, though the drag ends on a building', () => {
    const { tool, sent, session, island } = raid(
      withRaider({ tier: 4, squads: [{ unitType: 'mendwing', count: 1 }] }),
    );
    const starheart = session.sim.world.structures.find(
      (entry) => entry.type === 'starheart' && entry.island === island.id,
    );
    if (starheart === undefined) throw new Error('No Starheart.');
    const onIt = { x: starheart.tile.tx + 1.5, z: starheart.tile.ty + 1.5 };

    tool.arm({ kind: 'squad', unitType: 'mendwing' });
    tool.press(at(ON_RING));
    tool.drag(at(onIt));
    // An arrow to the spot, and no building lit: a healer goes at none.
    const marks = tool.overlay();
    expect(marks.arrow).toMatchObject({ toX: onIt.x, toZ: onIt.z });
    expect(marks.highlights).toEqual([]);

    tool.release(at(onIt), true);
    const command = sent[0];
    if (command?.type !== 'landSquad' || command.firstTarget?.kind !== 'point') {
      throw new Error('Expected a landing aimed at a spot.');
    }
    expect(command.unitType).toBe('mendwing');
    expect(fixedToFloat(command.firstTarget.at.x)).toBeCloseTo(onIt.x, 3);
    expect(fixedToFloat(command.firstTarget.at.y)).toBeCloseTo(onIt.z, 3);
  });

  it('tells a troop that fights from one that only mends', () => {
    expect(fights(data.unit('kindling'))).toBe(true);
    expect(fights(data.unit('siegeTortoise'))).toBe(true);
    expect(fights(data.unit('mendwing'))).toBe(false);
    expect(fights(undefined)).toBe(false);
  });

  it('treats a drag shorter than a tile as a plain click', () => {
    const { tool, sent } = raid();
    const near = { x: ON_RING.x + 0.4, z: ON_RING.z };
    tool.arm({ kind: 'squad', unitType: 'cragback' });
    tool.press(at(ON_RING));
    tool.drag(at(near));
    expect(tool.overlay().arrow).toBeNull();
    tool.release(at(near), true);
    expect(sent[0]).toMatchObject({ type: 'landSquad', firstTarget: null });
  });

  it('lands nothing when the press is cut short', () => {
    const { tool, sent } = raid();
    tool.arm({ kind: 'squad', unitType: 'cragback' });
    tool.press(at(ON_RING));
    tool.abandon();
    tool.release(at(ON_RING), false);
    expect(sent).toHaveLength(0);
  });
});

describe('a line of squads', () => {
  it('lands every squad of the kind along a Shift drag', () => {
    const { tool, sent, tick, stock } = raid();
    const from = { x: MIDDLE - 8, z: MIDDLE + 18 };
    const to = { x: MIDDLE + 8, z: MIDDLE + 18 };
    tool.arm({ kind: 'squad', unitType: 'kindling' });
    tool.press(at(from, true));
    tool.drag(at(to, true));
    const marks = tool.overlay().landings;
    expect(marks).toHaveLength(3);
    expect(marks.every((mark) => mark.valid)).toBe(true);

    tool.release(at(to, true), true);
    tick();
    expect(sent).toHaveLength(3);
    expect(stock('kindling')).toBe(0);
    expect(tool.armed).toBeNull();
  });

  it('bends a line drawn across the island onto the ring', () => {
    const { tool, sent } = raid();
    // Straight through the middle: every spot is pushed out to the ring.
    const from = { x: MIDDLE - 19, z: MIDDLE };
    const to = { x: MIDDLE + 19, z: MIDDLE };
    tool.arm({ kind: 'squad', unitType: 'kindling' });
    tool.press(at(from, true));
    tool.drag(at(to, true));
    tool.release(at(to, true), true);
    expect(sent).toHaveLength(3);
  });

  it('lands fewer squads on a short line', () => {
    const { tool, sent } = raid();
    const from = { x: MIDDLE, z: MIDDLE + 19 };
    const to = { x: MIDDLE + 3, z: MIDDLE + 19 };
    tool.arm({ kind: 'squad', unitType: 'kindling' });
    tool.press(at(from, true));
    tool.drag(at(to, true));
    tool.release(at(to, true), true);
    expect(sent).toHaveLength(2);
  });
});

describe('the Paragon', () => {
  it('has no powers to pick when the raider brought no Paragon', () => {
    const { tool, sent, status } = raid(createDemoSetup(1));
    expect(status()).toBeNull();
    expect(tool.pickPower(0)).toBe(false);
    expect(tool.act('paragonPower1')).toBe(false);
    // The key after the squads' keys has no card behind it.
    expect(tool.act('slot4')).toBe(false);
    // A right click with nothing in hand and no Paragon out does nothing.
    tool.secondary(at(IN_THE_MIDDLE));
    expect(sent).toHaveLength(0);
  });

  it('waits to be sent, falls as a comet, and then fights on the island', () => {
    const { tool, sent, tick, status, paragon } = raid();
    expect(status()).toBe('ready');
    // Its card comes after the three kinds of squad.
    expect(tool.act('slot4')).toBe(true);
    expect(tool.armed).toEqual({ kind: 'paragon' });
    tool.hover(at(ON_RING));
    expect(tool.overlay().landings).toEqual([{ ...ON_RING, valid: true }]);

    tool.press(at(ON_RING));
    tool.release(at(ON_RING), false);
    expect(sent).toEqual([{ type: 'landParagon', at: expect.anything() as unknown }]);
    // There is only one of him, so the card goes back.
    expect(tool.armed).toBeNull();
    tick();
    expect(status()).toBe('landing');
    // He cannot be sent twice.
    expect(tool.act('slot4')).toBe(false);

    for (let i = 0; i < 200 && status() !== 'fighting'; i++) tick();
    expect(status()).toBe('fighting');
    expect(distance(fromVec2(paragon().pos), ON_RING)).toBeLessThan(3);
    expect(tool.act('slot4')).toBe(false);
  });

  it('cannot land off the ring', () => {
    const { tool, sent, said } = raid();
    tool.arm({ kind: 'paragon' });
    tool.hover(at(IN_THE_MIDDLE));
    expect(tool.overlay().landings[0]?.valid).toBe(false);
    tool.press(at(IN_THE_MIDDLE));
    tool.release(at(IN_THE_MIDDLE), false);
    expect(sent).toHaveLength(0);
    expect(said).toEqual(['Squads can only land on the sandy ring.']);
    expect(tool.armed).toEqual({ kind: 'paragon' });
  });

  it('goes where a right click sends it, and attacks what a right click names', () => {
    const { tool, sent, session, island, landParagon } = raid();
    landParagon();
    const world = session.sim.world;

    // Open ground: walk there.
    const open = { x: MIDDLE + 6, z: MIDDLE + 12 };
    tool.secondary(at(open));
    expect(sent.at(-1)).toMatchObject({ type: 'orderParagon', order: { kind: 'move' } });

    // A building of the defender's: attack it.
    const starheart = world.structures.find(
      (entry) => entry.type === 'starheart' && entry.island === island.id,
    );
    tool.secondary(at({ x: MIDDLE, z: MIDDLE }));
    expect(sent.at(-1)).toEqual({
      type: 'orderParagon',
      order: { kind: 'attack', target: starheart?.id },
    });

    // The defender's own Paragon: attack him.
    const rival = world.units.find((entry) => entry.owner === 1 && entry.island === island.id);
    if (rival === undefined) throw new Error('The defender has no Paragon at home.');
    tool.secondary(at(fromVec2(rival.pos)));
    expect(sent.at(-1)).toEqual({
      type: 'orderParagon',
      order: { kind: 'attack', target: rival.id },
    });
  });

  it('puts down what is in hand on a right click before it gives an order', () => {
    const { tool, sent, landParagon } = raid();
    landParagon();
    const before = sent.length;
    tool.arm({ kind: 'squad', unitType: 'kindling' });
    tool.secondary(at(IN_THE_MIDDLE));
    expect(tool.armed).toBeNull();
    expect(sent).toHaveLength(before);
  });
});

describe('the Paragon’s powers', () => {
  it('says the Paragon is not there yet, and picks nothing up', () => {
    const { tool, sent, said } = raid();
    expect(tool.act('paragonPower1')).toBe(true);
    expect(tool.armed).toBeNull();
    expect(tool.pickPower(1)).toBe(true);
    expect(sent).toHaveLength(0);
    expect(said).toEqual([
      'Orrin Vale is not on the island yet.',
      'Orrin Vale is not on the island yet.',
    ]);
  });

  it('aims a power with a click, no further than the power reaches', () => {
    const { tool, sent, tick, paragon, landParagon, session } = raid();
    landParagon();
    const before = sent.length;
    expect(tool.act('paragonPower1')).toBe(true);
    expect(tool.armed).toEqual({ kind: 'power', slot: 0 });

    // Boulder Hurl reaches nine tiles. The far side of the island is much further.
    const far = { x: MIDDLE, z: MIDDLE - 19 };
    const from = fromVec2(paragon().pos);
    tool.hover(at(far));
    const rings = tool.overlay().rings;
    expect(rings.map((ring) => ring.tone)).toEqual(['range', 'cast']);
    expect(rings[0]).toMatchObject({ x: from.x, z: from.z, radius: 9 });
    const strike = rings[1];
    if (strike === undefined) throw new Error('No ring for the strike.');
    expect(distance(from, strike)).toBeCloseTo(9);
    expect(strike.radius).toBeCloseTo(1.2);

    tool.press(at(far));
    tool.release(at(far), false);
    expect(sent).toHaveLength(before + 1);
    const command = sent.at(-1);
    if (command?.type !== 'useParagonPower' || command.at === null) {
      throw new Error('The power was not aimed.');
    }
    expect(distance(from, fromVec2(command.at))).toBeCloseTo(9, 1);
    // One use, then it recharges: the card goes back.
    expect(tool.armed).toBeNull();
    tick();
    const ready = session.sim.world.players[0]?.paragon?.powerReadyTicks[0] ?? 0;
    expect(ready).toBeGreaterThan(session.sim.world.tick);
  });

  it('leaves a click within reach where it is', () => {
    const { tool, sent, paragon, landParagon } = raid();
    landParagon();
    const from = fromVec2(paragon().pos);
    const near = { x: from.x + 2, z: from.z - 4 };
    tool.pickPower(0);
    tool.press(at(near));
    tool.release(at(near), false);
    const command = sent.at(-1);
    if (command?.type !== 'useParagonPower' || command.at === null) {
      throw new Error('The power was not aimed.');
    }
    expect(fromVec2(command.at)).toEqual(near);
  });

  it('puts an aimed power down when its key is pressed again', () => {
    const { tool, landParagon } = raid();
    landParagon();
    tool.act('paragonPower1');
    tool.act('paragonPower1');
    expect(tool.armed).toBeNull();
  });

  it('uses a power with nothing to aim at once', () => {
    const { tool, sent, landParagon } = raid();
    landParagon();
    expect(tool.act('paragonPower2')).toBe(true);
    expect(tool.armed).toBeNull();
    expect(sent.at(-1)).toEqual({ type: 'useParagonPower', slot: 1, at: null, target: null });
  });

  it('pays for a power that costs something', () => {
    const { tool, sent, tick, raider, landParagon } = raid();
    landParagon();
    expect(raider().resources.starshards).toBe(10);
    tool.act('paragonPower3');
    tick();
    expect(sent.at(-1)).toMatchObject({ type: 'useParagonPower', slot: 2 });
    expect(raider().resources.starshards).toBe(0);
  });

  it('says so when the player cannot pay, and sends nothing', () => {
    const poor = withRaider({ resources: { skystone: 0, aether: 0, starshards: 3 } });
    const { tool, sent, said, landParagon } = raid(poor);
    landParagon();
    const before = sent.length;
    tool.act('paragonPower3');
    expect(sent).toHaveLength(before);
    expect(said.at(-1)).toBe('You cannot afford that yet.');
  });

  it('says so when the tier has not unlocked a power, and sends nothing', () => {
    const { tool, sent, said, landParagon } = raid(withRaider({ tier: 2 }));
    landParagon();
    const before = sent.length;
    // Ground Slam comes with the second tier. Titanform waits for the third.
    tool.act('paragonPower2');
    expect(sent).toHaveLength(before + 1);
    tool.act('paragonPower3');
    expect(sent).toHaveLength(before + 1);
    expect(said.at(-1)).toBe('Your Ascension tier does not unlock that yet.');
  });

  it('does not pick up an aimed power that is still recharging', () => {
    const { tool, said, tick, paragon, landParagon } = raid();
    landParagon();
    const from = fromVec2(paragon().pos);
    tool.pickPower(0);
    tool.press(at(from));
    tool.release(at(from), false);
    tick();
    tool.pickPower(0);
    expect(tool.armed).toBeNull();
    expect(said.at(-1)).toBe('That is not ready yet.');
  });
});

describe('Invocations', () => {
  it('are picked with their keys and cast with a click', () => {
    const { tool, sent, tick, raider } = raid();
    expect(tool.act('invocation1')).toBe(true);
    expect(tool.armed).toEqual({ kind: 'invocation', invocation: 'starstrike' });
    // A ring shows how much ground it covers.
    tool.hover(at(IN_THE_MIDDLE));
    expect(tool.overlay().rings).toEqual([{ ...IN_THE_MIDDLE, radius: 2.5, tone: 'cast' }]);

    tool.press(at(IN_THE_MIDDLE));
    tool.release(at(IN_THE_MIDDLE), false);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'castInvocation', invocation: 'starstrike' });
    tick();
    expect(raider().invocations.find((entry) => entry.invocation === 'starstrike')?.count).toBe(0);
    // That was the only one prepared, so the card went back, and its key picks nothing now.
    expect(tool.armed).toBeNull();
    expect(tool.act('invocation1')).toBe(false);
    // The second Invocation is still there.
    expect(tool.act('invocation2')).toBe(true);
    expect(tool.armed).toEqual({ kind: 'invocation', invocation: 'mendingLight' });
  });

  it('have no key to answer when none are prepared', () => {
    const { tool } = raid(createDemoSetup(1));
    expect(tool.act('invocation1')).toBe(false);
  });
});
