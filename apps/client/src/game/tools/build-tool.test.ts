import { GAME_DATA, STRUCTURE_CATEGORIES, indexGameData } from '@shattersky/data';
import { TICK_MS, type SimEvent, type StructureSetup } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import { builderScenario, EMPTY_LAYOUT, OPEN_WAR_TICK, skirmishScenario } from '../scenarios.ts';
import { fromVec2, toVec2 } from '../ground.ts';
import { Session } from '../session.ts';
import type { GroundPoint } from '../stage.ts';
import {
  BuildTool,
  DRAWER_CATEGORIES,
  DRAWER_TABS,
  buildDrawer,
  cardsOfTab,
  countedStructures,
  neighbourTab,
  tabOf,
} from './build-tool.ts';
import type { PointerInfo, ToolHost } from './tool.ts';
import { AT_PEACE } from './warden.ts';

const data = indexGameData(GAME_DATA);

function at(x: number, z: number): PointerInfo {
  return { ground: { x, z }, shift: false };
}

/** A builder island with the real simulation under it. */
function workshop(layout: readonly StructureSetup[] = EMPTY_LAYOUT, tier = 1) {
  const scenario = builderScenario(1, tier, layout);
  const session = new Session(
    { setup: scenario.setup, localPlayer: 0, script: [], autoplay: false },
    { beforeStep: () => undefined, onEvent: () => undefined },
  );
  const island = session.sim.world.islands[0];
  if (island === undefined) throw new Error('The builder has no island.');
  const said: string[] = [];
  const host: ToolHost = {
    session,
    data,
    island,
    say: (line) => said.push(line),
    changed: () => undefined,
  };
  const tool = new BuildTool(host);
  return {
    tool,
    host,
    session,
    said,
    /** Lets the simulation take the commands sent so far. */
    tick: () => session.advance(TICK_MS),
    /** A press and a release on one spot. */
    clickAt: (point: GroundPoint): void => {
      const info = { ground: point, shift: false };
      if (tool.wantsPress(info)) {
        tool.press(info);
        tool.release(info);
      } else {
        tool.click(info);
      }
      session.advance(TICK_MS);
    },
    count: (type: string) =>
      session.sim.world.structures.filter((structure) => structure.type === type).length,
  };
}

describe('the build drawer', () => {
  it('offers every piece but the Starheart, with how many are owned and allowed', () => {
    const { session } = workshop();
    const player = session.sim.world.players[0];
    if (player === undefined) throw new Error('No player.');
    const cards = buildDrawer(session.sim.world, data, player);
    expect(cards.map((card) => card.type)).not.toContain('starheart');
    const wall = cards.find((card) => card.type === 'wall');
    expect(wall).toMatchObject({ owned: 0, available: true, lockedUntilTier: null });
    expect(wall?.limit).toBeGreaterThan(0);
  });

  it('does not count walls toward the structure limit', () => {
    const { tool, session, tick } = workshop();
    tool.pick('wall');
    tool.press(at(12.5, 12.5));
    tool.drag(at(15.5, 12.5));
    tool.release(at(15.5, 12.5));
    tick();
    expect(countedStructures(session.sim.world, data, 0)).toBe(1);
  });
});

describe('placing a piece', () => {
  it('places the piece in hand where the grid is clicked', () => {
    const { tool, clickAt, count } = workshop();
    tool.pick('boltTurret');
    expect(tool.placing).toBe(true);
    clickAt({ x: 12, z: 12 });
    expect(count('boltTurret')).toBe(1);
  });

  it('shows a good ghost on open ground and a bad one on the Starheart', () => {
    const { tool } = workshop();
    tool.pick('boltTurret');
    tool.hover(at(12, 12));
    expect(tool.overlay().ghosts.map((ghost) => ghost.valid)).toEqual([true]);
    tool.hover(at(21.5, 21.5));
    expect(tool.overlay().ghosts.map((ghost) => ghost.valid)).toEqual([false]);
  });

  it('says why when a piece cannot go there, and places nothing', () => {
    const { tool, clickAt, count, said } = workshop();
    tool.pick('boltTurret');
    clickAt({ x: 21.5, z: 21.5 });
    expect(count('boltTurret')).toBe(0);
    expect(said).toHaveLength(1);
  });

  it('puts the piece away once the tier allows no more of it', () => {
    const { tool, session, clickAt } = workshop();
    const player = session.sim.world.players[0];
    if (player === undefined) throw new Error('No player.');
    const limit =
      buildDrawer(session.sim.world, data, player).find((card) => card.type === 'boltTurret')
        ?.limit ?? 0;
    tool.pick('boltTurret');
    for (let i = 0; i < limit; i++) {
      expect(tool.piece).toBe('boltTurret');
      clickAt({ x: 12 + i * 4, z: 12 });
    }
    expect(tool.piece).toBeNull();
  });

  it('turns the piece in hand with the turn key', () => {
    const { tool } = workshop();
    tool.pick('boltTurret');
    tool.hover(at(12, 12));
    const before = tool.overlay().ghosts[0]?.facing;
    expect(tool.act('rotatePiece')).toBe(true);
    expect(tool.overlay().ghosts[0]?.facing).not.toBe(before);
  });

  it('draws an arrow at the front of a piece that throws the way it faces', () => {
    const { tool } = workshop(EMPTY_LAYOUT, 2);
    tool.pick('launchPlate');
    tool.hover(at(12.5, 12.5));
    // One tile, at (12, 12). Facing 0 looks along x: the front is its far side.
    expect(tool.overlay().fronts).toEqual([{ x: 13, z: 12.5, facing: 0, tone: 'good' }]);
    tool.act('rotatePiece');
    expect(tool.overlay().fronts).toEqual([{ x: 12.5, z: 13, facing: 1, tone: 'good' }]);
    tool.act('rotatePiece');
    expect(tool.overlay().fronts).toEqual([{ x: 12, z: 12.5, facing: 2, tone: 'good' }]);
    tool.act('rotatePiece');
    expect(tool.overlay().fronts).toEqual([{ x: 12.5, z: 12, facing: 3, tone: 'good' }]);
    // Where it cannot stand, the arrow is as red as the piece.
    tool.hover(at(21.5, 21.5));
    expect(tool.overlay().fronts.map((front) => front.tone)).toEqual(['bad']);
  });

  it('draws the arrow at the door of a Garrison Hall, and none for a piece with no front', () => {
    const { tool } = workshop(EMPTY_LAYOUT, 3);
    tool.pick('garrisonHall');
    tool.hover(at(12.5, 12.5));
    // Three tiles a side, from (11, 11). The door is in the middle of the side it faces.
    expect(tool.overlay().fronts).toEqual([{ x: 14, z: 12.5, facing: 0, tone: 'good' }]);
    tool.pick('boltTurret');
    tool.hover(at(12, 12));
    expect(tool.overlay().fronts).toEqual([]);
  });

  it('shows where a Gale Horn blows, and turns the wedge with the piece', () => {
    const { tool } = workshop(EMPTY_LAYOUT, 3);
    tool.pick('galeHorn');
    tool.hover(at(12, 12));
    // Two tiles a side, from (11, 11). The arrow is at its front, and the wedge
    // runs from its middle: a tile to its side, then the 5 tiles of its range.
    expect(tool.overlay().fronts).toEqual([{ x: 13, z: 12, facing: 0, tone: 'good' }]);
    expect(tool.overlay().cones).toEqual([
      { x: 12, z: 12, facing: 0, length: 6, width: 4, tone: 'good' },
    ]);
    tool.act('rotatePiece');
    expect(tool.overlay().cones).toEqual([
      { x: 12, z: 12, facing: 1, length: 6, width: 4, tone: 'good' },
    ]);
    // Where it cannot stand, the wedge is as red as the piece.
    tool.hover(at(21.5, 21.5));
    expect(tool.overlay().cones.map((cone) => cone.tone)).toEqual(['bad']);
    // It has its wedge, so no line is drawn around it.
    expect(tool.overlay().reaches).toEqual([]);
    // A weapon that turns by itself has no wedge.
    tool.pick('boltTurret');
    tool.hover(at(12, 12));
    expect(tool.overlay().cones).toEqual([]);
  });

  it('shows how far a defense reaches, in hand and where it stands', () => {
    const { tool, session, clickAt } = workshop(EMPTY_LAYOUT, 2);
    const range = (type: string): number => (data.structure(type)?.weapon?.rangeMilli ?? 0) / 1000;
    tool.pick('boltTurret');
    tool.hover(at(12, 12));
    // Two tiles a side, from (11, 11): a line around it, its range from its edge.
    expect(tool.overlay().reaches).toEqual([
      { x: 12, z: 12, w: 2, h: 2, range: range('boltTurret'), blind: 0, tone: 'good' },
    ]);
    // Where it cannot stand, the line is as red as the piece.
    tool.hover(at(21.5, 21.5));
    expect(tool.overlay().reaches.map((reach) => reach.tone)).toEqual(['bad']);

    // Standing and picked out, it shows the same. Let go of, it shows nothing.
    clickAt({ x: 12, z: 12 });
    tool.secondary(at(30, 30));
    expect(session.sim.world.structures.some((entry) => entry.type === 'boltTurret')).toBe(true);
    expect(tool.overlay().reaches).toEqual([]);
    clickAt({ x: 12, z: 12 });
    expect(tool.overlay().reaches).toEqual([
      { x: 12, z: 12, w: 2, h: 2, range: range('boltTurret'), blind: 0, tone: 'selected' },
    ]);

    // A Cometcaster cannot hit close by: its blind spot gets a line of its own.
    tool.pick('cometcaster');
    tool.hover(at(28.5, 12.5));
    const caster = tool.overlay().reaches;
    expect(caster).toHaveLength(1);
    expect(caster[0]).toMatchObject({ w: 3, h: 3, range: range('cometcaster') });
    expect(caster[0]?.blind).toBeGreaterThan(0);

    // A wall and a store have no weapon, and so no line.
    tool.pick('wall');
    tool.hover(at(12.5, 16.5));
    expect(tool.overlay().reaches).toEqual([]);
  });

  it('places a Launch Plate the way it was turned', () => {
    const { tool, session, clickAt } = workshop(EMPTY_LAYOUT, 2);
    tool.pick('launchPlate');
    tool.hover(at(12.5, 12.5));
    tool.act('rotatePiece');
    tool.act('rotatePiece');
    tool.act('rotatePiece');
    clickAt({ x: 12.5, z: 12.5 });
    const plate = session.sim.world.structures.find((entry) => entry.type === 'launchPlate');
    expect(plate).toMatchObject({ tile: { tx: 12, ty: 12 }, facing: 3 });
  });

  it('picks pieces with the number keys', () => {
    const { tool } = workshop();
    expect(tool.act('slot1')).toBe(true);
    expect(tool.piece).not.toBeNull();
  });

  it('counts the number keys along the open tab of the drawer', () => {
    const { tool } = workshop();
    expect(tool.tab).toBe('defense');
    tool.act('slot1');
    expect(tool.piece).toBe('boltTurret');
    tool.openTab('walls');
    tool.act('slot1');
    expect(tool.piece).toBe('wall');
    tool.act('slot2');
    expect(tool.piece).toBe('gate');
    tool.openTab('economy');
    tool.act('slot1');
    expect(tool.piece).toBe('quarry');
    // A key past the end of the tab picks nothing, and the piece stays in hand.
    expect(tool.act('slot9')).toBe(false);
    expect(tool.piece).toBe('quarry');
  });

  it('steps through the tabs with the keys, round and round', () => {
    const { tool } = workshop();
    const seen = [tool.tab];
    DRAWER_TABS.forEach(() => {
      expect(tool.act('nextDrawerTab')).toBe(true);
      seen.push(tool.tab);
    });
    expect(seen).toEqual(['defense', 'laterDefense', 'walls', 'economy', 'army', 'defense']);
    tool.act('prevDrawerTab');
    expect(tool.tab).toBe('army');
  });

  it('keeps the piece in hand when another tab is opened', () => {
    const { tool } = workshop();
    tool.pick('boltTurret');
    tool.openTab('army');
    expect(tool.piece).toBe('boltTurret');
  });

  it('opens at the tab it is given', () => {
    const { host } = workshop();
    expect(new BuildTool(host, 'economy').tab).toBe('economy');
  });

  it('puts the piece away on a right click', () => {
    const { tool } = workshop();
    tool.pick('wall');
    tool.secondary(at(30, 30));
    expect(tool.piece).toBeNull();
    expect(tool.cancel()).toBe(false);
  });
});

describe('the tabs of the drawer', () => {
  it('puts every category of the drawer under exactly one tab', () => {
    // Every category the game data knows is in the drawer, but for the Starheart's own.
    expect([...DRAWER_CATEGORIES, 'core'].sort()).toEqual([...STRUCTURE_CATEGORIES].sort());
    // The defenses have two tabs, one after the other, so their category is named twice.
    const under = DRAWER_TABS.flatMap((tab) => tab.categories).filter(
      (category, at, all) => all.indexOf(category) === at,
    );
    // In the drawer's own order, so the cards of a tab stay in the order they always had.
    expect(under).toEqual(DRAWER_CATEGORIES);
    // A piece of any category and any tier is under one tab, and only one.
    for (const category of DRAWER_CATEGORIES) {
      for (const tier of [1, 2, 3, 4, 5]) {
        const holding = DRAWER_TABS.filter(
          (tab) =>
            tab.categories.includes(category) &&
            (tab.tiers === undefined || (tier >= tab.tiers[0] && tier <= tab.tiers[1])),
        );
        expect(holding.map((tab) => tab.id)).toEqual([tabOf({ category, tier })]);
      }
    }
  });

  it('keeps the defenses of the first three tiers apart from the later ones', () => {
    expect(tabOf({ category: 'defense', tier: 1 })).toBe('defense');
    expect(tabOf({ category: 'defense', tier: 3 })).toBe('defense');
    expect(tabOf({ category: 'defense', tier: 4 })).toBe('laterDefense');
    expect(tabOf({ category: 'defense', tier: 5 })).toBe('laterDefense');
    // Nothing else is split by tier.
    expect(tabOf({ category: 'army', tier: 5 })).toBe('army');
    expect(tabOf({ category: 'trap', tier: 4 })).toBe('walls');
  });

  it('shares every card out, and loses none', () => {
    const { session } = workshop(EMPTY_LAYOUT, 5);
    const player = session.sim.world.players[0];
    if (player === undefined) throw new Error('No player.');
    const cards = buildDrawer(session.sim.world, data, player);
    const shared = DRAWER_TABS.flatMap((tab) => cardsOfTab(cards, tab.id));
    // Each card is under one tab. Within a tab the cards keep the drawer's order.
    expect(shared.map((card) => card.type).sort()).toEqual(cards.map((card) => card.type).sort());
    for (const tab of DRAWER_TABS) {
      const places = cardsOfTab(cards, tab.id).map((card) => cards.indexOf(card));
      expect(places).toEqual([...places].sort((a, b) => a - b));
    }
    // The number keys reach every card: no tab holds more than nine.
    for (const tab of DRAWER_TABS) {
      expect(cardsOfTab(cards, tab.id).length).toBeGreaterThan(0);
      expect(cardsOfTab(cards, tab.id).length).toBeLessThanOrEqual(9);
    }
  });

  it('finds the neighbour of a tab, going round at the ends', () => {
    expect(neighbourTab('defense', 1)).toBe('laterDefense');
    expect(neighbourTab('laterDefense', 1)).toBe('walls');
    expect(neighbourTab('army', 1)).toBe('defense');
    expect(neighbourTab('defense', -1)).toBe('army');
    expect(neighbourTab('economy', 0)).toBe('economy');
  });
});

describe('painting walls', () => {
  it('lays a wall along a drag, corner to corner with no gaps', () => {
    const { tool, tick, count, session } = workshop();
    tool.pick('wall');
    tool.press(at(10.5, 10.5));
    tool.drag(at(14.5, 10.5));
    tool.drag(at(14.5, 13.5));
    expect(tool.overlay().ghosts).toHaveLength(8);
    tool.release(at(14.5, 13.5));
    tick();
    expect(count('wall')).toBe(8);
    const tiles = session.sim.world.structures
      .filter((structure) => structure.type === 'wall')
      .map((structure) => `${structure.tile.tx},${structure.tile.ty}`);
    expect(tiles).toContain('14,10');
    expect(tiles).toContain('14,13');
    // The wall stays in hand for the next stroke.
    expect(tool.piece).toBe('wall');
  });

  it('lays the wall to where the button came up, even if no drag was reported there', () => {
    // On a slow machine the button can come up before a frame has shown the move.
    const { tool, tick, count, session } = workshop();
    tool.pick('wall');
    tool.press(at(10.5, 10.5));
    tool.release(at(14.5, 10.5));
    tick();
    expect(count('wall')).toBe(5);
    const tiles = session.sim.world.structures
      .filter((structure) => structure.type === 'wall')
      .map((structure) => `${structure.tile.tx},${structure.tile.ty}`);
    expect(tiles).toContain('10,10');
    expect(tiles).toContain('14,10');
  });

  it('skips tiles that are taken and still lays the rest', () => {
    const { tool, tick, count } = workshop();
    tool.pick('wall');
    // Straight across the Starheart in the middle.
    tool.press(at(17.5, 21.5));
    tool.drag(at(26.5, 21.5));
    const marks = tool.overlay().ghosts;
    expect(marks.some((mark) => !mark.valid)).toBe(true);
    tool.release(at(26.5, 21.5));
    tick();
    expect(count('wall')).toBe(marks.filter((mark) => mark.valid).length);
    expect(count('wall')).toBeGreaterThan(0);
  });

  it('drops the stroke but keeps the wall in hand when the press is cut short', () => {
    const { tool, tick, count } = workshop();
    tool.pick('wall');
    tool.press(at(10.5, 10.5));
    tool.drag(at(14.5, 10.5));
    tool.abandon();
    tick();
    expect(count('wall')).toBe(0);
    expect(tool.piece).toBe('wall');
  });
});

describe('selecting and moving', () => {
  it('selects a structure with a click and lets go on open ground', () => {
    const { tool, clickAt } = workshop();
    tool.pick('boltTurret');
    clickAt({ x: 16.5, z: 18.5 });
    tool.secondary(at(30, 30));
    expect(tool.piece).toBeNull();

    expect(tool.wantsPress(at(17, 19))).toBe(true);
    clickAt({ x: 17, z: 19 });
    expect(tool.selected?.type).toBe('boltTurret');
    expect(tool.overlay().highlights.map((mark) => mark.tone)).toContain('selected');

    clickAt({ x: 8, z: 30 });
    expect(tool.selected).toBeNull();
  });

  it('leaves the camera a press on open ground', () => {
    const { tool } = workshop();
    expect(tool.wantsPress(at(8, 30))).toBe(false);
  });

  it('moves a structure by dragging it', () => {
    const { tool, session, tick } = workshop();
    tool.pick('boltTurret');
    tool.press(at(12, 12));
    tool.release(at(12, 12));
    tick();
    tool.secondary(at(30, 30));
    const turret = session.sim.world.structures.find((entry) => entry.type === 'boltTurret');
    expect(turret?.tile).toEqual({ tx: 11, ty: 11 });

    tool.press(at(12, 12));
    tool.drag(at(30, 14));
    expect(tool.overlay().ghosts.map((ghost) => ghost.valid)).toEqual([true]);
    tool.release(at(30, 14));
    tick();
    const moved = session.sim.world.structures.find((entry) => entry.type === 'boltTurret');
    expect(moved?.tile).toEqual({ tx: 29, ty: 13 });
    // It stays selected where it landed.
    expect(tool.selected?.id).toBe(moved?.id);
  });

  it('moves a structure to where the button came up, even if no drag was reported there', () => {
    // On a slow machine the button can come up before a frame has shown the move.
    const { tool, session, tick, clickAt } = workshop();
    tool.pick('boltTurret');
    clickAt({ x: 12, z: 12 });
    tool.secondary(at(30, 30));

    tool.press(at(12, 12));
    tool.release(at(30, 14));
    tick();
    const moved = session.sim.world.structures.find((entry) => entry.type === 'boltTurret');
    expect(moved?.tile).toEqual({ tx: 29, ty: 13 });
    expect(tool.selected?.id).toBe(moved?.id);
  });

  it('does not move a structure that was pressed and never dragged', () => {
    const { tool, session, tick } = workshop();
    tool.pick('boltTurret');
    tool.press(at(12, 12));
    tool.release(at(12, 12));
    tick();
    tool.secondary(at(30, 30));
    tool.press(at(12.4, 12.4));
    // The game reports the pointer every frame, moved or not.
    tool.drag(at(12.4, 12.4));
    expect(tool.overlay().ghosts).toHaveLength(0);
    tool.release(at(12.4, 12.4));
    tick();
    const turret = session.sim.world.structures.find((entry) => entry.type === 'boltTurret');
    expect(turret?.tile).toEqual({ tx: 11, ty: 11 });
  });

  it('turns the selected structure a quarter', () => {
    const { tool, session, tick, clickAt } = workshop();
    tool.pick('boltTurret');
    clickAt({ x: 12, z: 12 });
    tool.secondary(at(30, 30));
    clickAt({ x: 12, z: 12 });
    const before = tool.selected?.facing;
    tool.rotateSelected();
    tick();
    const after = session.sim.world.structures.find((entry) => entry.type === 'boltTurret');
    expect(after?.facing).not.toBe(before);
  });

  it('switches the selected defense to another of its modes, and draws the reach of that one', () => {
    const repeater: StructureSetup = {
      type: 'aetherRepeater',
      tile: { tx: 12, ty: 12 },
      facing: 0,
      level: 1,
    };
    const { tool, session, tick, clickAt } = workshop([...EMPTY_LAYOUT, repeater], 4);
    clickAt({ x: 13.5, z: 13.5 });
    expect(tool.selected?.mode).toBe('longReach');
    const reach = () => tool.overlay().reaches[0]?.range;
    expect(reach()).toBe(11);
    expect(tool.setSelectedMode('skyAndGround')).toBe(true);
    tick();
    const after = session.sim.world.structures.find((entry) => entry.type === 'aetherRepeater');
    expect(after?.mode).toBe('skyAndGround');
    expect(reach()).toBe(7);
  });
});

describe('turning a structure that stands', () => {
  const PLATE: StructureSetup = {
    type: 'launchPlate',
    tile: { tx: 12, ty: 12 },
    facing: 0,
    level: 1,
  };

  it('shows which way the selected piece faces, and turns it with the turn key', () => {
    const { tool, session, tick, clickAt } = workshop([...EMPTY_LAYOUT, PLATE], 2);
    // Nothing is picked out yet, so the turn key is not listening.
    expect(tool.placing).toBe(false);
    expect(tool.act('rotatePiece')).toBe(false);

    clickAt({ x: 12.5, z: 12.5 });
    expect(tool.selected?.type).toBe('launchPlate');
    expect(tool.placing).toBe(true);
    expect(tool.overlay().fronts).toEqual([{ x: 13, z: 12.5, facing: 0, tone: 'selected' }]);

    expect(tool.act('rotatePiece')).toBe(true);
    tick();
    const plate = session.sim.world.structures.find((entry) => entry.type === 'launchPlate');
    expect(plate?.facing).toBe(1);
    expect(tool.overlay().fronts).toEqual([{ x: 12.5, z: 13, facing: 1, tone: 'selected' }]);
  });

  it('carries the arrow along with a piece that is being moved', () => {
    const { tool } = workshop([...EMPTY_LAYOUT, PLATE], 2);
    tool.press(at(12.5, 12.5));
    tool.drag(at(15.5, 12.5));
    // One arrow, where the piece would land, and none where it still stands.
    expect(tool.overlay().fronts).toEqual([{ x: 16, z: 12.5, facing: 0, tone: 'good' }]);
  });
});

describe('removing a structure', () => {
  const TURRET: StructureSetup = {
    type: 'boltTurret',
    tile: { tx: 11, ty: 11 },
    facing: 0,
    level: 1,
  };

  it('takes the selected structure off the island and lets go of it', () => {
    const { tool, tick, clickAt, count, said } = workshop([...EMPTY_LAYOUT, TURRET]);
    clickAt({ x: 12, z: 12 });
    expect(tool.selected?.type).toBe('boltTurret');
    expect(tool.canRemoveSelected).toBe(true);
    expect(tool.removeSelected()).toBe(true);
    tick();
    expect(count('boltTurret')).toBe(0);
    expect(tool.selected).toBeNull();
    expect(tool.overlay().highlights).toHaveLength(0);
    expect(said).toEqual([]);
  });

  it('frees the ground and the place in the tier limit', () => {
    const { tool, session, tick, clickAt, count } = workshop([...EMPTY_LAYOUT, TURRET]);
    expect(countedStructures(session.sim.world, data, 0)).toBe(2);
    clickAt({ x: 12, z: 12 });
    tool.removeSelected();
    tick();
    expect(countedStructures(session.sim.world, data, 0)).toBe(1);
    // Another piece fits where it stood.
    tool.pick('quarry');
    clickAt({ x: 12, z: 12 });
    expect(count('quarry')).toBe(1);
  });

  it('removes with the key, and the key means nothing with no structure selected', () => {
    const { tool, tick, clickAt, count } = workshop([...EMPTY_LAYOUT, TURRET]);
    expect(tool.act('removePiece')).toBe(false);
    clickAt({ x: 12, z: 12 });
    expect(tool.act('removePiece')).toBe(true);
    tick();
    expect(count('boltTurret')).toBe(0);
  });

  it('leaves a structure alone while it is being carried', () => {
    const { tool, tick, count } = workshop([...EMPTY_LAYOUT, TURRET]);
    tool.press(at(12, 12));
    tool.drag(at(30, 14));
    expect(tool.act('removePiece')).toBe(false);
    tool.release(at(30, 14));
    tick();
    expect(count('boltTurret')).toBe(1);
  });

  it('never removes the Starheart, and says so', () => {
    const { tool, tick, clickAt, count, said } = workshop();
    clickAt({ x: 21.5, z: 21.5 });
    expect(tool.selected?.type).toBe('starheart');
    expect(tool.canRemoveSelected).toBe(false);
    expect(tool.removeSelected()).toBe(false);
    tick();
    expect(count('starheart')).toBe(1);
    expect(said).toEqual(['The Starheart cannot be removed. Drag it to move it.']);
    // It stays selected, so it can still be moved.
    expect(tool.selected?.type).toBe('starheart');
  });

  it('does nothing with nothing selected', () => {
    const { tool, said } = workshop([...EMPTY_LAYOUT, TURRET]);
    expect(tool.canRemoveSelected).toBe(false);
    expect(tool.removeSelected()).toBe(false);
    expect(said).toEqual([]);
  });
});

describe('building from a blueprint', () => {
  it('places the blueprint one piece at a time, then says it is done', () => {
    const { tool, tick, count, said } = workshop();
    const blueprint = {
      tier: 1,
      layout: [
        { type: 'starheart', tile: { tx: 24, ty: 24 }, facing: 0, level: 1 },
        { type: 'boltTurret', tile: { tx: 12, ty: 12 }, facing: 0, level: 1 },
        { type: 'wall', tile: { tx: 15, ty: 15 }, facing: 0, level: 1 },
      ] satisfies StructureSetup[],
    };
    for (let i = 0; i < 3; i++) {
      expect(tool.buildNext(blueprint)).toBe(true);
      tick();
    }
    expect(count('boltTurret')).toBe(1);
    expect(count('wall')).toBe(1);
    expect(tool.buildNext(blueprint)).toBe(false);
    expect(said[said.length - 1]).toBe('Your blueprint is fully built.');
  });
});

/** The player's own stronghold in a skirmish, which the rival scouts and then raids. */
function stronghold() {
  const scenario = skirmishScenario(1);
  const events: SimEvent[] = [];
  const session = new Session(
    { ...scenario, autoplay: false },
    { beforeStep: () => undefined, onEvent: (event) => events.push(event) },
  );
  const island = session.sim.world.islands[session.localPlayer];
  if (island === undefined) throw new Error('The player has no island.');
  const said: string[] = [];
  const host: ToolHost = {
    session,
    data,
    island,
    say: (line) => said.push(line),
    changed: () => undefined,
  };
  const tool = new BuildTool(host);
  const own = (type: string) => {
    const found = session.sim.world.structures.find(
      (structure) => structure.owner === session.localPlayer && structure.type === type,
    );
    if (found === undefined) throw new Error(`The player has no ${type}.`);
    return found;
  };
  return {
    tool,
    session,
    said,
    events,
    own,
    /** The middle of one of the player's buildings. */
    middleOf: (type: string): GroundPoint => {
      const structure = own(type);
      const size = data.structure(type)?.footprint ?? { w: 1, h: 1 };
      return { x: structure.tile.tx + size.w / 2, z: structure.tile.ty + size.h / 2 };
    },
    aether: () => session.sim.world.players[session.localPlayer]?.resources.aether ?? 0,
    used: () => events.filter((event) => event.type === 'wardenPowerUsed'),
    /** A press and a release on one spot, and the tick that takes what was sent. */
    clickAt: (point: GroundPoint): void => {
      const info = { ground: point, shift: false };
      if (tool.wantsPress(info)) {
        tool.press(info);
        tool.release(info);
      } else {
        tool.click(info);
      }
      session.skip(1);
    },
  };
}

/** A tick at which the rival of the skirmish is scouting the player's stronghold. */
const SCOUTED = OPEN_WAR_TICK + 120;
/** Open ground on the player's island, away from every building it starts with. */
const OPEN_GROUND: GroundPoint = { x: 21.5, z: 32.5 };

describe('defending with the Warden powers', () => {
  it('leaves the powers asleep while the stronghold is at peace', () => {
    const { tool, said } = stronghold();
    expect(tool.defending).toBe(false);
    expect(tool.act('wardenPower1')).toBe(true);
    expect(tool.power).toBeNull();
    expect(said).toEqual([AT_PEACE]);
    expect(tool.overlay().showGrid).toBe(true);
  });

  it('takes a power in hand with its key during a raid, and puts it back the same way', () => {
    const { tool, session, said } = stronghold();
    session.skip(SCOUTED);
    expect(tool.defending).toBe(true);
    expect(tool.act('wardenPower1')).toBe(true);
    expect(tool.power).toBe('mend');
    // Every press now belongs to the power, wherever it falls.
    expect(tool.wantsPress(at(OPEN_GROUND.x, OPEN_GROUND.z))).toBe(true);
    tool.act('wardenPower3');
    expect(tool.power).toBe('thunderclap');
    tool.act('wardenPower3');
    expect(tool.power).toBeNull();
    expect(said).toEqual([]);
  });

  it('reports placing=false while defending and lets rotatePiece fall through to paragonPower3', () => {
    const { tool, session, middleOf, clickAt } = stronghold();
    tool.pick('wall');
    expect(tool.placing).toBe(true);
    session.skip(SCOUTED);
    expect(tool.defending).toBe(true);
    expect(tool.placing).toBe(false);
    clickAt(middleOf('starheart'));
    expect(tool.act('rotatePiece')).toBe(false);
    expect(tool.act('paragonPower3')).toBe(true);
  });

  it('uses Mend on the building that is clicked, for its price, and then makes it wait', () => {
    const { tool, session, said, own, middleOf, aether, used, clickAt } = stronghold();
    session.skip(SCOUTED);
    const before = aether();
    tool.armPower('mend');
    clickAt(middleOf('starheart'));
    expect(used()).toMatchObject([
      { power: 'mend', island: session.localPlayer, structure: own('starheart').id, at: null },
    ]);
    expect(aether()).toBe(before - 80);
    expect(tool.power).toBeNull();

    expect(tool.armPower('mend')).toBe(false);
    expect(tool.power).toBeNull();
    expect(said).toEqual(['Mend is ready again in 30 seconds.']);
  });

  it('keeps the power in hand when the click falls on open ground', () => {
    const { tool, session, said, used, clickAt } = stronghold();
    session.skip(SCOUTED);
    tool.armPower('ward');
    clickAt(OPEN_GROUND);
    expect(used()).toEqual([]);
    expect(tool.power).toBe('ward');
    expect(said).toEqual(['Click one of your buildings that still stands to use Ward on it.']);
  });

  it('marks the building a power would fall on, and only one of the player’s own', () => {
    const { tool, session, own, middleOf } = stronghold();
    session.skip(SCOUTED);
    tool.armPower('ward');
    tool.hover({ ground: middleOf('starheart'), shift: false });
    expect(tool.overlay()).toMatchObject({
      highlights: [{ structure: own('starheart').id, tone: 'target' }],
      rings: [],
      showGrid: false,
    });
    tool.hover(at(OPEN_GROUND.x, OPEN_GROUND.z));
    expect(tool.overlay().highlights).toEqual([]);
  });

  it('aims Thunderclap at a spot, with a ring that says where it cannot strike', () => {
    const { tool, session, said, used, clickAt } = stronghold();
    session.skip(SCOUTED);
    tool.armPower('thunderclap');
    tool.hover(at(OPEN_GROUND.x, OPEN_GROUND.z));
    expect(tool.overlay().rings).toEqual([
      { x: OPEN_GROUND.x, z: OPEN_GROUND.z, radius: 2, tone: 'cast' },
    ]);
    tool.hover(at(400, 400));
    expect(tool.overlay().rings).toMatchObject([{ tone: 'blocked' }]);

    clickAt({ x: 400, z: 400 });
    expect(used()).toEqual([]);
    expect(tool.power).toBe('thunderclap');
    expect(said).toEqual(['Thunderclap can only strike on your own island.']);

    clickAt(OPEN_GROUND);
    expect(used()).toMatchObject([{ power: 'thunderclap', structure: null }]);
    expect(tool.power).toBeNull();
  });

  it('puts the power away before anything else when the player backs out', () => {
    const { tool, session } = stronghold();
    session.skip(SCOUTED);
    tool.armPower('mend');
    expect(tool.cancel()).toBe(true);
    expect(tool.power).toBeNull();
    expect(tool.cancel()).toBe(false);
  });

  it('builds nothing during a raid: the number keys sleep and the hand is emptied', () => {
    const { tool, session } = stronghold();
    tool.pick('wall');
    expect(tool.piece).toBe('wall');
    session.skip(SCOUTED);
    // The game empties the hand when the raid begins.
    tool.putAway();
    expect(tool.piece).toBeNull();
    expect(tool.act('slot1')).toBe(false);
    expect(tool.piece).toBeNull();
    expect(tool.overlay().showGrid).toBe(false);
  });
});

describe('steering the Paragon at home', () => {
  /** A tick at which the rival's squad has landed on the player's island. */
  const RAIDED = OPEN_WAR_TICK + 520;

  /** The orders the player has given their Paragon so far. */
  function ordersOf(session: Session) {
    return session.record
      .map((entry) => entry.command)
      .filter((entry) => entry.player === session.localPlayer)
      .map((entry) => entry.command)
      .filter((command) => command.type === 'orderParagon')
      .map((command) => command.order);
  }

  /** Where the player's Paragon stands, in tiles. */
  function paragonSpot(session: Session): GroundPoint {
    const world = session.sim.world;
    const id = world.players[session.localPlayer]?.paragon?.unit ?? null;
    const unit = world.units.find((entry) => entry.id === id);
    if (unit === undefined) throw new Error('The Paragon is not on an island.');
    return fromVec2(unit.pos);
  }

  it('leaves the Paragon alone while the stronghold is at peace', () => {
    const { tool, session, said } = stronghold();
    expect(tool.act('paragonPower1')).toBe(false);
    expect(tool.heroPower).toBeNull();
    tool.secondary(at(OPEN_GROUND.x, OPEN_GROUND.z));
    session.skip(1);
    expect(ordersOf(session)).toEqual([]);
    expect(said).toEqual([]);
  });

  it('takes Boulder Hurl in hand with its key during a raid, and puts it back the same way', () => {
    const { tool, session, said } = stronghold();
    session.skip(SCOUTED);
    expect(tool.act('paragonPower1')).toBe(true);
    expect(tool.heroPower).toBe(0);
    // Every press now belongs to the power, wherever it falls.
    expect(tool.wantsPress(at(OPEN_GROUND.x, OPEN_GROUND.z))).toBe(true);
    expect(tool.overlay().showGrid).toBe(false);
    tool.act('paragonPower1');
    expect(tool.heroPower).toBeNull();
    expect(said).toEqual([]);
  });

  it('shows how far the power reaches, and brings a far aim back within reach', () => {
    const { tool, session } = stronghold();
    session.skip(SCOUTED);
    const from = paragonSpot(session);
    tool.pickHeroPower(0);
    const near = { x: from.x - 3, z: from.z + 4 };
    tool.hover({ ground: near, shift: false });
    expect(tool.overlay().rings).toEqual([
      { x: from.x, z: from.z, radius: 9, tone: 'range' },
      { x: near.x, z: near.z, radius: 1.2, tone: 'cast' },
    ]);
    // Thirty tiles away along the island: the boulder falls nine tiles out.
    tool.hover({ ground: { x: from.x, z: from.z + 30 }, shift: false });
    const strike = tool.overlay().rings[1];
    expect(strike?.x).toBeCloseTo(from.x, 5);
    expect(strike?.z).toBeCloseTo(from.z + 9, 5);
  });

  it('hurls the boulder where the click falls, and then the power waits', () => {
    const { tool, session, said, events, clickAt } = stronghold();
    session.skip(SCOUTED);
    const from = paragonSpot(session);
    tool.pickHeroPower(0);
    clickAt({ x: from.x - 3, z: from.z + 4 });
    expect(events.filter((event) => event.type === 'paragonPowerUsed')).toMatchObject([
      { player: session.localPlayer, slot: 0 },
    ]);
    expect(tool.heroPower).toBeNull();

    expect(tool.pickHeroPower(0)).toBe(true);
    expect(tool.heroPower).toBeNull();
    expect(said).toEqual(['That is not ready yet.']);
  });

  it('says why a power the Ascension tier has not unlocked stays put', () => {
    const { tool, session, said, events } = stronghold();
    session.skip(SCOUTED);
    expect(tool.act('paragonPower2')).toBe(true);
    session.skip(1);
    expect(tool.heroPower).toBeNull();
    expect(events.filter((event) => event.type === 'paragonPowerUsed')).toEqual([]);
    expect(said).toEqual(['Your Ascension tier does not unlock that yet.']);
  });

  it('holds one power at a time: a Warden power and the Paragon’s give way to each other', () => {
    const { tool, session } = stronghold();
    session.skip(SCOUTED);
    tool.armPower('mend');
    tool.pickHeroPower(0);
    expect(tool.power).toBeNull();
    expect(tool.heroPower).toBe(0);
    tool.armPower('mend');
    expect(tool.power).toBe('mend');
    expect(tool.heroPower).toBeNull();
  });

  it('sends the Paragon at the raider that is right-clicked, and else to the spot', () => {
    const { tool, session, said } = stronghold();
    session.skip(RAIDED);
    const world = session.sim.world;
    const raider = world.units.find(
      (unit) => unit.island === session.localPlayer && unit.owner !== session.localPlayer,
    );
    if (raider === undefined) throw new Error('No raider has landed.');
    tool.secondary({ ground: fromVec2(raider.pos), shift: false });
    session.skip(1);
    expect(ordersOf(session)).toEqual([{ kind: 'attack', target: raider.id }]);

    tool.secondary(at(OPEN_GROUND.x, OPEN_GROUND.z));
    session.skip(1);
    expect(ordersOf(session)[1]).toEqual({ kind: 'move', to: toVec2(OPEN_GROUND) });
    expect(said).toEqual([]);
  });

  it('puts away what is in hand before a right click orders anything', () => {
    const { tool, session } = stronghold();
    session.skip(RAIDED);
    tool.pickHeroPower(0);
    tool.secondary(at(OPEN_GROUND.x, OPEN_GROUND.z));
    session.skip(1);
    expect(tool.heroPower).toBeNull();
    expect(ordersOf(session)).toEqual([]);
  });

  it('says where the Paragon is when it is away on the player’s own raid', () => {
    const { tool, session, said } = stronghold();
    session.skip(OPEN_WAR_TICK);
    session.send({ type: 'startRaid', target: 1 });
    session.skip(302);
    session.send({ type: 'landParagon', at: toVec2({ x: 22, z: 41.5 }) });
    session.skip(60);
    // The rival is scouting the player's stronghold by now, and its Paragon is not there.
    expect(tool.defending).toBe(true);
    expect(tool.pickHeroPower(0)).toBe(true);
    expect(tool.heroPower).toBeNull();
    expect(said).toEqual(['Orrin Vale is away on your raid.']);
    // And a right click at home orders nobody.
    tool.secondary(at(OPEN_GROUND.x, OPEN_GROUND.z));
    session.skip(1);
    expect(ordersOf(session)).toEqual([]);
  });
});

describe('building from a blueprint in a match', () => {
  const blueprint = {
    tier: 1,
    layout: [
      // What every Warden of the skirmish starts with, where it stands.
      { type: 'starheart', tile: { tx: 20, ty: 20 }, facing: 0, level: 1 },
      { type: 'musterField', tile: { tx: 14, ty: 20 }, facing: 0, level: 1 },
      { type: 'skyDock', tile: { tx: 28, ty: 20 }, facing: 0, level: 1 },
      { type: 'paragonSanctum', tile: { tx: 25, ty: 13 }, facing: 0, level: 1 },
      { type: 'quarry', tile: { tx: 26, ty: 25 }, facing: 0, level: 1 },
      { type: 'warHall', tile: { tx: 20, ty: 13 }, facing: 0, level: 1 },
      { type: 'boltTurret', tile: { tx: 18, ty: 27 }, facing: 0, level: 1 },
      { type: 'wall', tile: { tx: 22, ty: 30 }, facing: 0, level: 1 },
    ] satisfies StructureSetup[],
  };

  it('builds what the Warden has the means for, and pays for it', () => {
    const { tool, session, said } = stronghold();
    const skystone = () => session.sim.world.players[session.localPlayer]?.resources.skystone ?? 0;
    const has = (type: string) =>
      session.sim.world.structures.some(
        (structure) => structure.owner === session.localPlayer && structure.type === type,
      );
    const before = skystone();

    // The Quarry and the War Hall take the two Wisps.
    expect(tool.buildNext(blueprint)).toBe(true);
    session.skip(1);
    expect(has('quarry')).toBe(true);
    expect(skystone()).toBeLessThan(before);
    expect(tool.buildNext(blueprint)).toBe(true);
    session.skip(1);
    expect(has('warHall')).toBe(true);

    // The turret would need a third. The wall needs none, so it comes first.
    expect(tool.buildNext(blueprint)).toBe(true);
    session.skip(1);
    expect(has('wall')).toBe(true);
    expect(has('boltTurret')).toBe(false);
    expect(said).toEqual([]);

    // Now only the turret is left, and the game says what it waits for.
    expect(tool.buildNext(blueprint)).toBe(false);
    expect(said).toEqual(['Every one of your Wisps is busy building.']);

    // Eight seconds later the Quarry is done and its Wisp is free.
    session.skip(8 * 20 + 2);
    expect(tool.buildNext(blueprint)).toBe(true);
    session.skip(1);
    expect(has('boltTurret')).toBe(true);
    expect(tool.buildNext(blueprint)).toBe(false);
    expect(said[said.length - 1]).toBe('Your blueprint is fully built.');
  });

  it('moves a building the match began with to where the blueprint has it', () => {
    const { tool, session, own } = stronghold();
    const elsewhere = {
      tier: 1,
      layout: blueprint.layout.map((piece) =>
        piece.type === 'musterField' ? { ...piece, tile: { tx: 20, ty: 27 } } : piece,
      ),
    };
    const field = own('musterField').id;
    expect(tool.buildNext(elsewhere)).toBe(true);
    session.skip(1);
    expect(own('musterField')).toMatchObject({ id: field, tile: { tx: 20, ty: 27 } });
  });
});

describe('multi-wall selection and bulk upgrades', () => {
  it('selects a wall row, connected walls, or Shift-drag box and bulk upgrades walls & gates', () => {
    const { tool, session } = stronghold();
    // Place an L-shaped wall + gate run: (15,28)-(16,28)-(17,28 gate)-(18,28) and branch (18,29)-(18,30)
    const tiles: { type: string; tx: number; ty: number }[] = [
      { type: 'wall', tx: 15, ty: 28 },
      { type: 'wall', tx: 16, ty: 28 },
      { type: 'gate', tx: 17, ty: 28 },
      { type: 'wall', tx: 18, ty: 28 },
      { type: 'wall', tx: 18, ty: 29 },
      { type: 'wall', tx: 18, ty: 30 },
    ];
    for (const piece of tiles) {
      session.send({
        type: 'placeStructure',
        structureType: piece.type,
        tile: { tx: piece.tx, ty: piece.ty },
        facing: 0,
      });
    }
    session.skip(2);

    // Click wall at (16, 28) -> Select Row gets the 4 horizontal tiles including the gate.
    const info16 = { ground: { x: 16.5, z: 28.5 }, shift: false };
    tool.press(info16);
    tool.release(info16, false);
    expect(tool.selected?.tile).toEqual({ tx: 16, ty: 28 });
    expect(tool.selectWallRow()).toBe(true);
    expect(tool.selectedWalls).toHaveLength(4);
    expect(tool.bulkWallSummary()).toMatchObject({ total: 4, wallCount: 3, gateCount: 1 });

    // Select Connected from (16, 28) grabs all 6 connected wall & gate tiles.
    tool.clearWallSelection();
    tool.press(info16);
    tool.release(info16, false);
    expect(tool.selectConnectedWalls()).toBe(true);
    expect(tool.selectedWalls).toHaveLength(6);

    // Drag-to-select with toggleWallSelectMode selects a sub-box without Shift.
    tool.clearWallSelection();
    tool.toggleWallSelectMode();
    expect(tool.wallSelectMode).toBe(true);
    tool.press({ ground: { x: 15.1, z: 28.1 }, shift: false });
    tool.drag({ ground: { x: 17.9, z: 28.9 }, shift: false });
    tool.release({ ground: { x: 17.9, z: 28.9 }, shift: false }, true);
    expect(tool.selectedWalls).toHaveLength(3);

    // Bulk remove deletes all 3 selected walls/gates in one command.
    expect(tool.removeSelectedWalls()).toBe(true);
    session.skip(1);
    const left = session.sim.world.structures.filter(
      (s) => s.owner === session.localPlayer && (s.type === 'wall' || s.type === 'gate'),
    );
    expect(left).toHaveLength(3);
  });
});
