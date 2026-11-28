import { GAME_DATA, indexGameData } from '@shattersky/data';
import { TICK_MS, fixedToFloat, type Command } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { provingGroundScenario } from '../scenarios.ts';
import { Session } from '../session.ts';
import { RaidTool, sameArmed } from './raid-tool.ts';
import type { PointerInfo, ToolHost } from './tool.ts';

const data = indexGameData(GAME_DATA);

/** The middle of the Proving ground island, and spots measured from it. */
const MIDDLE = 22;
const ON_RING = { x: MIDDLE, z: MIDDLE + 19.5 };
const IN_THE_MIDDLE = { x: MIDDLE + 6, z: MIDDLE + 6 };

function at(point: { x: number; z: number }, shift = false): PointerInfo {
  return { ground: point, shift };
}

/** A Proving ground raid with the real simulation under it, and nothing playing by itself. */
function raid() {
  const scenario = provingGroundScenario(1);
  const sent: Command[] = [];
  const session = new Session(
    { setup: scenario.setup, localPlayer: scenario.localPlayer, script: [], autoplay: false },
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
  return {
    tool,
    session,
    island,
    sent,
    said,
    tick: () => session.advance(TICK_MS),
    stock: (unitType: string) =>
      session.sim.world.players[0]?.squads.find((entry) => entry.unitType === unitType)?.count,
  };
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
    const { tool, sent } = raid();
    expect(tool.pickPower(0)).toBe(false);
    expect(tool.act('paragonPower1')).toBe(false);
    // A right click with nothing in hand and no Paragon out does nothing.
    tool.secondary(at(IN_THE_MIDDLE));
    expect(sent).toHaveLength(0);
  });
});
