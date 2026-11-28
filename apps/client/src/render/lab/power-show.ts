/**
 * A show for the look lab: every power in the game used in turn on the meadow
 * before the gate, over and over. `?powers` turns it on.
 *
 * Orrin Vale throws his boulder, slams the ground and takes his Titanform. A
 * Starstrike falls, a Mending Light, a Battle Hymn, a Stasis, a Lightstep and a
 * Veil are laid, a Gust blows east, and a Tremor shakes the meadow. The
 * island's Warden mends one building, wards another and calls a Thunderclap.
 *
 * None of it is in the simulation, and nothing is hurt. The show says what
 * the simulation would say (the same events, the same shots and areas in the
 * world, with the timings of the game data), so the stage draws each power
 * exactly as it will in a match.
 */
import type { AbilityDef, DataIndex } from '@shattersky/data';
import {
  angleFromRadians,
  fixedFromFloat,
  type ProjectileView,
  type SimEvent,
  type UnitView,
  type Vec2,
  type WorldView,
  type ZoneView,
} from '@shattersky/protocol';
import { toFloat } from '../coords.ts';

export interface PowerShow {
  /** The world with the Paragon, the shots in the air and the areas on the ground, on this step. */
  view(world: WorldView, tick: number): WorldView;
  /** What the show makes happen on one step. */
  events(tick: number): SimEvent[];
}

/** One round of the show, in steps: eighteen seconds. */
export const POWER_ROUND = 360;
/** The step of the round on which each power is used. */
export const POWER_MOMENTS = {
  boulderHurl: 10,
  lightstep: 25,
  battleHymn: 40,
  starstrike: 70,
  veil: 90,
  groundSlam: 110,
  stasis: 130,
  thunderclap: 150,
  mendingLight: 180,
  mend: 200,
  ward: 230,
  titanform: 260,
  gust: 275,
  tremor: 300,
} as const;

const TICKS_PER_SECOND = 20;
/** Ids far above any the simulation hands out, and clear of the other shows'. */
const FIRST_ID = 9_700_000;
const PARAGON_ID = FIRST_ID;
const BOULDER_ID = FIRST_ID + 1;
const STAR_ID = FIRST_ID + 2;
const LIGHT_ID = FIRST_ID + 3;
const MEND_ID = FIRST_ID + 4;
const WARD_ID = FIRST_ID + 5;
const HYMN_ID = FIRST_ID + 6;
const STASIS_ID = FIRST_ID + 7;
const LIGHTSTEP_ID = FIRST_ID + 8;
const VEIL_ID = FIRST_ID + 9;
const GUST_ID = FIRST_ID + 10;
/** The way the show's Gust blows: east, as the simulation writes directions. */
const GUST_HEADING = 0;
/** How high a Starstrike's shard starts its fall, as in the simulation. */
const SHARD_HEIGHT = 20;
/** How high a thrown boulder climbs above the straight line to where it lands. */
const BOULDER_APEX = 1.4;

/**
 * Where things happen, in tiles east and north of the island's middle: all on
 * the open meadow before the gate, where the lab's `powers` view looks.
 */
const SPOTS = {
  paragon: [-2, 10.5],
  boulder: [4.5, 9.5],
  star: [-7, 11.5],
  thunder: [-4, 15.5],
  light: [3.5, 14.5],
  hymn: [7.5, 13],
  stasis: [-8, 15.5],
  tremor: [0, 17],
  lightstep: [8, 17],
  veil: [-5, 18],
  gust: [4, 18.5],
} as const;

const ticks = (ms: number | undefined): number => Math.round((ms ?? 0) / 50);

/**
 * `data` gives each power's timings. The Paragon is Orrin Vale, sent by the
 * seat after the island's owner. The Warden's powers are the owner's.
 */
export function createPowerShow(world: WorldView, islandId: number, data: DataIndex): PowerShow {
  const island = world.islands.find((each) => each.id === islandId);
  if (island === undefined) throw new Error('The power show has no island to stand on.');
  const centreX = toFloat(island.centre.x);
  const centreZ = toFloat(island.centre.y);
  const spot = ([east, north]: readonly [number, number]): Vec2 => ({
    x: fixedFromFloat(centreX + east),
    y: fixedFromFloat(centreZ + north),
  });
  const stands = spot(SPOTS.paragon);
  const defender = island.owner;
  const raider = (island.owner + 1) % 4;

  const paragon = data.data.paragons[0];
  if (paragon === undefined) throw new Error('The game data has no Paragon for the power show.');
  const powerOf = (behaviour: string): (AbilityDef & { slot: 0 | 1 | 2 }) | undefined =>
    paragon.powers.find((power) => power.behaviour === behaviour);
  const invocationOf = (behaviour: string): AbilityDef | undefined =>
    data.data.invocations.find((each) => each.behaviour === behaviour);
  const wardenOf = (behaviour: string): AbilityDef | undefined =>
    data.data.wardenPowers.find((each) => each.behaviour === behaviour);

  const hurl = powerOf('boulderHurl');
  const slam = powerOf('groundSlam');
  const titan = powerOf('titanform');
  const star = invocationOf('starstrike');
  const light = invocationOf('mendingLight');
  const hymn = invocationOf('battleHymn');
  const stasis = invocationOf('stasis');
  const tremor = invocationOf('tremor');
  const lightstep = invocationOf('lightstep');
  const veil = invocationOf('veil');
  const gust = invocationOf('gust');
  const mend = wardenOf('mend');
  const ward = wardenOf('ward');
  const clap = wardenOf('thunderclap');

  // The two buildings the Warden's powers are used on: the first two that are
  // not the Starheart and not a piece of wall.
  const buildings = world.structures.filter((structure) => {
    if (structure.island !== islandId || structure.state === 'destroyed') return false;
    const def = data.structure(structure.type);
    return def !== undefined && def.category !== 'wall' && def.category !== 'core';
  });
  const mended = buildings[0];
  const warded = buildings[1] ?? buildings[0];

  // The boulder leaves his hands when the wind-up ends, and flies at its own speed.
  const boulderAim = spot(SPOTS.boulder);
  const boulderLeaves = POWER_MOMENTS.boulderHurl + ticks(hurl?.windupMs);
  const boulderFar = Math.hypot(
    toFloat(boulderAim.x) - toFloat(stands.x),
    toFloat(boulderAim.y) - toFloat(stands.y),
  );
  const boulderSpeed = (hurl?.params.speedMilliPerSec ?? 12_000) / 1000;
  const boulderLands =
    boulderLeaves + Math.max(1, Math.round((boulderFar / boulderSpeed) * TICKS_PER_SECOND));
  const starAim = spot(SPOTS.star);
  const starLands = POWER_MOMENTS.starstrike + Math.max(1, ticks(star?.params.fallMs));
  const lightEnds = POWER_MOMENTS.mendingLight + ticks(light?.durationMs);
  const mendEnds = POWER_MOMENTS.mend + ticks(mend?.durationMs);
  const wardEnds = POWER_MOMENTS.ward + ticks(ward?.durationMs);
  const titanFrom = POWER_MOMENTS.titanform + ticks(titan?.windupMs);

  /** True while he is winding a power up, and so holds still with his arms raised. */
  const casting = (moment: number): boolean =>
    (hurl !== undefined && moment >= POWER_MOMENTS.boulderHurl && moment < boulderLeaves) ||
    (slam !== undefined &&
      moment >= POWER_MOMENTS.groundSlam &&
      moment < POWER_MOMENTS.groundSlam + ticks(slam.windupMs)) ||
    (titan !== undefined && moment >= POWER_MOMENTS.titanform && moment < titanFrom);

  const paragonAt = (tick: number): UnitView => {
    const moment = tick % POWER_ROUND;
    const began = tick - moment;
    // He turns to where he throws, and otherwise faces the camera's side of the meadow.
    const towardBoulder = Math.atan2(
      toFloat(boulderAim.y) - toFloat(stands.y),
      toFloat(boulderAim.x) - toFloat(stands.x),
    );
    const throwing = moment >= POWER_MOMENTS.boulderHurl && moment < boulderLands;
    return {
      id: PARAGON_ID,
      kind: 'paragon',
      type: paragon.id,
      level: 1,
      owner: raider,
      island: islandId,
      squad: null,
      pos: stands,
      height: fixedFromFloat(0),
      facing: angleFromRadians(throwing ? towardBoulder : Math.PI / 2),
      hp: 100,
      maxHp: 100,
      state: casting(moment) ? 'attacking' : 'idle',
      target: null,
      // Titanform holds from the end of its wind-up to the end of the round.
      formEndsTick: titan !== undefined && moment >= titanFrom ? began + POWER_ROUND : 0,
    };
  };

  return {
    view(shown: WorldView, tick: number): WorldView {
      const moment = tick % POWER_ROUND;
      const began = tick - moment;
      const projectiles: ProjectileView[] = [];
      if (hurl !== undefined && moment >= boulderLeaves && moment < boulderLands) {
        projectiles.push({
          id: BOULDER_ID,
          visual: hurl.id,
          owner: raider,
          island: islandId,
          from: { x: stands.x, y: stands.y, z: fixedFromFloat(2.2) },
          to: { x: boulderAim.x, y: boulderAim.y, z: fixedFromFloat(0) },
          launchTick: began + boulderLeaves,
          landTick: began + boulderLands,
          apex: fixedFromFloat(BOULDER_APEX),
          target: null,
        });
      }
      if (star !== undefined && moment >= POWER_MOMENTS.starstrike && moment < starLands) {
        projectiles.push({
          id: STAR_ID,
          visual: star.id,
          owner: raider,
          island: islandId,
          from: { x: starAim.x, y: starAim.y, z: fixedFromFloat(SHARD_HEIGHT) },
          to: { x: starAim.x, y: starAim.y, z: fixedFromFloat(0) },
          launchTick: began + POWER_MOMENTS.starstrike,
          landTick: began + starLands,
          apex: fixedFromFloat(0),
          target: null,
        });
      }

      const zones: ZoneView[] = [];
      const zone = (
        id: number,
        ability: AbilityDef,
        owner: number,
        at: Vec2,
        radius: number,
        from: number,
        to: number,
        direction: number | null = null,
      ): void => {
        if (moment < from || moment >= to) return;
        zones.push({
          id,
          ability: ability.id,
          owner,
          island: islandId,
          at,
          radius: fixedFromFloat(radius),
          direction,
          startTick: began + from,
          endTick: began + to,
        });
      };
      if (light !== undefined) {
        const radius = (light.radiusMilli ?? 3000) / 1000;
        const from = POWER_MOMENTS.mendingLight;
        zone(LIGHT_ID, light, raider, spot(SPOTS.light), radius, from, lightEnds);
      }
      // The other Invocations that last are laid on the meadow the same way.
      const laid = (
        id: number,
        invocation: AbilityDef | undefined,
        at: readonly [number, number],
        from: number,
        direction: number | null = null,
      ): void => {
        if (invocation === undefined) return;
        const radius = (invocation.radiusMilli ?? 3000) / 1000;
        const to = from + ticks(invocation.durationMs);
        zone(id, invocation, raider, spot(at), radius, from, to, direction);
      };
      laid(HYMN_ID, hymn, SPOTS.hymn, POWER_MOMENTS.battleHymn);
      laid(STASIS_ID, stasis, SPOTS.stasis, POWER_MOMENTS.stasis);
      laid(LIGHTSTEP_ID, lightstep, SPOTS.lightstep, POWER_MOMENTS.lightstep);
      laid(VEIL_ID, veil, SPOTS.veil, POWER_MOMENTS.veil);
      laid(GUST_ID, gust, SPOTS.gust, POWER_MOMENTS.gust, GUST_HEADING);
      // A power used on a building is an area that sits on its middle and covers it.
      const over = (structure: (typeof buildings)[number]): { at: Vec2; radius: number } => {
        const def = data.structure(structure.type);
        const w = def?.footprint.w ?? 2;
        const h = def?.footprint.h ?? 2;
        const turned = structure.facing === 1 || structure.facing === 3;
        return {
          at: {
            x: fixedFromFloat(structure.tile.tx + (turned ? h : w) / 2),
            y: fixedFromFloat(structure.tile.ty + (turned ? w : h) / 2),
          },
          radius: Math.max(w, h) * 0.75,
        };
      };
      if (mend !== undefined && mended !== undefined) {
        const on = over(mended);
        zone(MEND_ID, mend, defender, on.at, on.radius, POWER_MOMENTS.mend, mendEnds);
      }
      if (ward !== undefined && warded !== undefined) {
        const on = over(warded);
        zone(WARD_ID, ward, defender, on.at, on.radius, POWER_MOMENTS.ward, wardEnds);
      }

      return {
        ...shown,
        units: [...shown.units, paragonAt(tick)],
        projectiles: [...shown.projectiles, ...projectiles],
        zones: [...shown.zones, ...zones],
      };
    },

    events(tick: number): SimEvent[] {
      const moment = tick % POWER_ROUND;
      const events: SimEvent[] = [];
      const used = (
        power: (AbilityDef & { slot: 0 | 1 | 2 }) | undefined,
        at: Vec2 | null,
      ): void => {
        if (power === undefined) return;
        events.push({
          tick,
          type: 'paragonPowerUsed',
          player: raider,
          paragon: paragon.id,
          unit: PARAGON_ID,
          power: power.id,
          slot: power.slot,
          island: islandId,
          from: stands,
          at,
        });
      };
      const cast = (
        invocation: AbilityDef | undefined,
        at: Vec2,
        direction: number | null = null,
      ): void => {
        if (invocation === undefined) return;
        events.push({
          tick,
          type: 'invocationCast',
          player: raider,
          invocation: invocation.id,
          island: islandId,
          at,
          direction,
        });
      };
      const warden = (
        power: AbilityDef | undefined,
        at: Vec2 | null,
        structure: number | null,
      ): void => {
        if (power === undefined) return;
        events.push({
          tick,
          type: 'wardenPowerUsed',
          player: defender,
          power: power.id,
          island: islandId,
          at,
          structure,
        });
      };
      const landed = (id: number, visual: string, at: Vec2): void => {
        events.push({
          tick,
          type: 'projectileLanded',
          projectile: id,
          visual,
          island: islandId,
          at: { x: at.x, y: at.y, z: fixedFromFloat(0) },
        });
      };

      if (moment === POWER_MOMENTS.boulderHurl) used(hurl, boulderAim);
      if (moment === boulderLands && hurl !== undefined) landed(BOULDER_ID, hurl.id, boulderAim);
      if (moment === POWER_MOMENTS.starstrike) cast(star, starAim);
      if (moment === starLands && star !== undefined) landed(STAR_ID, star.id, starAim);
      if (moment === POWER_MOMENTS.groundSlam) used(slam, null);
      if (moment === POWER_MOMENTS.thunderclap) warden(clap, spot(SPOTS.thunder), null);
      if (moment === POWER_MOMENTS.mendingLight) cast(light, spot(SPOTS.light));
      if (moment === POWER_MOMENTS.battleHymn) cast(hymn, spot(SPOTS.hymn));
      if (moment === POWER_MOMENTS.stasis) cast(stasis, spot(SPOTS.stasis));
      if (moment === POWER_MOMENTS.tremor) cast(tremor, spot(SPOTS.tremor));
      if (moment === POWER_MOMENTS.lightstep) cast(lightstep, spot(SPOTS.lightstep));
      if (moment === POWER_MOMENTS.veil) cast(veil, spot(SPOTS.veil));
      if (moment === POWER_MOMENTS.gust) cast(gust, spot(SPOTS.gust), GUST_HEADING);
      if (moment === POWER_MOMENTS.mend && mended !== undefined) warden(mend, null, mended.id);
      if (moment === POWER_MOMENTS.ward && warded !== undefined) warden(ward, null, warded.id);
      if (moment === POWER_MOMENTS.titanform) used(titan, null);
      return events;
    },
  };
}
