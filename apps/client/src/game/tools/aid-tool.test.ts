import { GAME_DATA, indexGameData } from '@shattersky/data';
import type { SimEvent } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { OPEN_WAR_TICK, TEAM_PARTNER, teamScenario } from '../scenarios.ts';
import { Session } from '../session.ts';
import { AidTool, PARTNER_AT_PEACE } from './aid-tool.ts';
import type { PointerInfo, ToolHost } from './tool.ts';

const data = indexGameData(GAME_DATA);

/** A tick of the team match at which a rival's assault on the partner has begun. */
const ASSAULTED = OPEN_WAR_TICK + 560;

function at(x: number, z: number): PointerInfo {
  return { ground: { x, z }, shift: false };
}

/** The team match with the partner's island on screen, and the real simulation under it. */
function helping(tick = ASSAULTED) {
  const events: SimEvent[] = [];
  const session = new Session(
    { ...teamScenario(1), autoplay: false },
    { beforeStep: () => undefined, onEvent: (event) => events.push(event) },
  );
  session.skip(tick);
  const island = session.sim.world.islands[TEAM_PARTNER];
  if (island === undefined) throw new Error('The partner has no island.');
  const said: string[] = [];
  let changes = 0;
  const host: ToolHost = {
    session,
    data,
    island,
    say: (line) => said.push(line),
    changed: () => {
      changes += 1;
    },
  };
  const tool = new AidTool(host);
  const player = () => {
    const found = session.sim.world.players[session.localPlayer];
    if (found === undefined) throw new Error('The match has no local player.');
    return found;
  };
  return {
    tool,
    session,
    said,
    events,
    player,
    changes: () => changes,
    /** A press and a release on one spot, and the tick that takes what they sent. */
    clickAt: (x: number, z: number): void => {
      const info = at(x, z);
      if (tool.wantsPress()) {
        tool.press(info);
        tool.release(info);
      } else {
        tool.click();
      }
      session.skip(1);
    },
    /** The middle of one of the partner's buildings that stands. */
    building: (type: string): { x: number; z: number; id: number } => {
      const found = session.sim.world.structures.find(
        (entry) =>
          entry.island === TEAM_PARTNER && entry.type === type && entry.state !== 'destroyed',
      );
      const def = data.structure(type);
      if (found === undefined || def === undefined) throw new Error(`The partner has no ${type}.`);
      return {
        x: found.tile.tx + def.footprint.w / 2,
        z: found.tile.ty + def.footprint.h / 2,
        id: found.id,
      };
    },
  };
}

describe('helping a partner defend', () => {
  it('uses the player’s own Ward on one of the partner’s buildings', () => {
    const match = helping();
    const before = match.player().resources.aether;
    expect(match.tool.armPower('ward')).toBe(true);
    expect(match.tool.power).toBe('ward');
    expect(match.tool.wantsPress()).toBe(true);

    const heart = match.building('starheart');
    match.tool.hover(at(heart.x, heart.z));
    // The building under the pointer is marked as the one the power would fall on.
    expect(match.tool.overlay().highlights).toMatchObject([
      { structure: heart.id, tone: 'target' },
    ]);
    match.clickAt(heart.x, heart.z);

    expect(match.events).toContainEqual(
      expect.objectContaining({
        type: 'wardenPowerUsed',
        player: 0,
        power: 'ward',
        island: TEAM_PARTNER,
        structure: heart.id,
      }),
    );
    // It is paid from the player's own Aether, and is out of hand once used.
    expect(match.player().resources.aether).toBeLessThan(before);
    expect(match.tool.power).toBeNull();
    expect(match.said).toEqual([]);
  });

  it('strikes a spot on the partner’s island with Thunderclap, and shows its circle first', () => {
    const match = helping();
    match.tool.act('wardenPower3');
    expect(match.tool.power).toBe('thunderclap');
    match.tool.hover(at(22, 22));
    expect(match.tool.overlay().rings).toMatchObject([{ x: 22, z: 22, tone: 'cast' }]);
    match.clickAt(22, 22);
    expect(match.events).toContainEqual(
      expect.objectContaining({ type: 'wardenPowerUsed', power: 'thunderclap', island: 1 }),
    );
    // The player's own power sleeps now, at home as well as here.
    expect(match.tool.armPower('thunderclap')).toBe(false);
    expect(match.said.at(-1)).toMatch(/^Thunderclap is ready again in \d+ seconds?\.$/);
  });

  it('keeps a power for buildings in hand when the click finds none, and says whose it wants', () => {
    const match = helping();
    match.tool.armPower('mend');
    // Open ground near the rim.
    match.clickAt(22, 4);
    expect(match.said).toEqual([
      "Click one of your partner's buildings that still stands to use Mend on it.",
    ]);
    expect(match.tool.power).toBe('mend');
    expect(match.events.some((event) => event.type === 'wardenPowerUsed')).toBe(false);
  });

  it('puts the power back with a second pick, a right click or cancel', () => {
    const match = helping();
    match.tool.armPower('ward');
    match.tool.armPower('ward');
    expect(match.tool.power).toBeNull();
    match.tool.armPower('ward');
    match.tool.secondary();
    expect(match.tool.power).toBeNull();
    match.tool.armPower('ward');
    expect(match.tool.cancel()).toBe(true);
    expect(match.tool.cancel()).toBe(false);
    expect(match.changes()).toBeGreaterThanOrEqual(6);
  });

  it('holds nothing while the partner’s stronghold is at peace', () => {
    // Founding: nobody raids anybody.
    const match = helping(100);
    expect(match.tool.defending).toBe(false);
    expect(match.tool.armPower('ward')).toBe(false);
    expect(match.said).toEqual([PARTNER_AT_PEACE]);
    expect(match.tool.wantsPress()).toBe(false);
    expect(match.tool.overlay().highlights).toEqual([]);
  });

  it('never places or selects anything', () => {
    const match = helping();
    const heart = match.building('starheart');
    expect(match.tool.placing).toBe(false);
    expect(match.tool.wantsPress()).toBe(false);
    match.clickAt(heart.x, heart.z);
    expect(match.tool.act('slot1')).toBe(false);
    expect(match.tool.act('rotatePiece')).toBe(false);
    expect(match.events.some((event) => event.type === 'commandRejected')).toBe(false);
  });
});
