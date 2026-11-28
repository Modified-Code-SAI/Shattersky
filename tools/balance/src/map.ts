/**
 * Draws an island as text, for looking at a raid without the game client.
 */
import { GAME_DATA, indexGameData, type GameData } from '@shattersky/data';
import { FIXED_ONE, type WorldView } from '@shattersky/protocol';

/** What each mark on the map means. */
export const MAP_KEY =
  'Capital letter: a structure, by the first letter of its type. #: wall. =: gate. ' +
  'x: rubble. Small letter: a unit. ^: a unit in the air. v: a unit falling off the rim. ' +
  '*: a shot. Dots: the landing ring. Commas: the build area.';

/**
 * One island as lines of text, one character a tile, north at the bottom as
 * in the game's own coordinates turned to read like a map: x runs right and y
 * runs up.
 */
export function drawIsland(world: WorldView, islandId: number, data: GameData = GAME_DATA): string {
  const island = world.islands[islandId];
  if (island === undefined) return '';
  const index = indexGameData(data);
  const size = island.sizeTiles;
  const rows: string[][] = [];
  const rimSq = (island.rimRadius / FIXED_ONE) ** 2;
  const buildSq = (island.buildRadius / FIXED_ONE) ** 2;
  for (let ty = 0; ty < size; ty++) {
    const row: string[] = [];
    for (let tx = 0; tx < size; tx++) {
      const dx = tx + 0.5 - island.centre.x / FIXED_ONE;
      const dy = ty + 0.5 - island.centre.y / FIXED_ONE;
      const distanceSq = dx * dx + dy * dy;
      row.push(distanceSq > rimSq ? ' ' : distanceSq > buildSq ? '.' : ',');
    }
    rows.push(row);
  }
  const mark = (x: number, y: number, character: string): void => {
    const row = rows[Math.floor(y)];
    if (row !== undefined && x >= 0 && x < size) row[Math.floor(x)] = character;
  };

  for (const structure of world.structures) {
    if (structure.island !== islandId) continue;
    const def = index.structure(structure.type);
    if (def === undefined) continue;
    const turned = structure.facing === 1 || structure.facing === 3;
    const w = turned ? def.footprint.h : def.footprint.w;
    const h = turned ? def.footprint.w : def.footprint.h;
    let character = structure.type.charAt(0).toUpperCase();
    if (structure.state === 'destroyed') character = 'x';
    else if (def.passableByOwner === true) character = '=';
    else if (def.category === 'wall') character = '#';
    for (let ty = structure.tile.ty; ty < structure.tile.ty + h; ty++) {
      for (let tx = structure.tile.tx; tx < structure.tile.tx + w; tx++) mark(tx, ty, character);
    }
  }
  for (const shot of world.projectiles) {
    if (shot.island !== islandId) continue;
    const flight = Math.max(1, shot.landTick - shot.launchTick);
    const done = Math.min(1, Math.max(0, (world.tick - shot.launchTick) / flight));
    mark(
      (shot.from.x + (shot.to.x - shot.from.x) * done) / FIXED_ONE,
      (shot.from.y + (shot.to.y - shot.from.y) * done) / FIXED_ONE,
      '*',
    );
  }
  for (const unit of world.units) {
    if (unit.island !== islandId) continue;
    const character =
      unit.state === 'airborne' ? '^' : unit.state === 'falling' ? 'v' : unit.type.charAt(0);
    mark(unit.pos.x / FIXED_ONE, unit.pos.y / FIXED_ONE, character);
  }
  return rows
    .reverse()
    .map((row) => row.join('').trimEnd())
    .join('\n');
}
