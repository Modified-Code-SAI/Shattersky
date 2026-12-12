/**
 * A show for the look lab: every power in the game used in turn on the meadow
 * before the gate, over and over. `?powers` turns it on.
 *
 * Orrin Vale throws his boulder, slams the ground and takes his Titanform.
 * Vessa Kirin dashes across the meadow, raises a Static Field and leaps from
 * spot to spot in a Tempest Run. Isolde Wren raises a Gravity Well, hurls the
 * wreckage of a fallen building and pulls a boulder down in a Skyfall. Sol
 * Maren calls the Dawnbreak round her, raises a Hardlight Wall that stops a
 * Bolt Turret's bolt, and heals with a Radiance. A Starstrike falls, a Mending Light, a Battle Hymn, a Stasis, a Lightstep and
 * a Veil are laid, a Gust blows east, and a Tremor shakes the meadow. The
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
  dawnbreak: 5,
  boulderHurl: 10,
  lightstep: 25,
  battleHymn: 40,
  lightningDash: 55,
  starstrike: 70,
  veil: 90,
  groundSlam: 110,
  staticField: 120,
  stasis: 130,
  thunderclap: 150,
  gravityWell: 160,
  hardlightWall: 170,
  mendingLight: 180,
  mend: 200,
  wreckageHurl: 210,
  ward: 230,
  skyfall: 240,
  titanform: 260,
  gust: 275,
  tempestRun: 285,
  tremor: 300,
  radiance: 315,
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
const VESSA_ID = FIRST_ID + 11;
const FIELD_ID = FIRST_ID + 12;
const ISOLDE_ID = FIRST_ID + 13;
const WELL_ID = FIRST_ID + 14;
const WRECKAGE_ID = FIRST_ID + 15;
const SKYFALL_ID = FIRST_ID + 16;
const SOL_ID = FIRST_ID + 17;
const HARDLIGHT_ID = FIRST_ID + 18;
const DAWN_ID = FIRST_ID + 19;
const BLOCKED_ID = FIRST_ID + 20;
/** The way the show's Gust blows: east, as the simulation writes directions. */
const GUST_HEADING = 0;
/** How high a Starstrike's shard starts its fall, as in the simulation. */
const SHARD_HEIGHT = 20;
/** How high a thrown boulder climbs above the straight line to where it lands. */
const BOULDER_APEX = 1.4;
/** How high a Skyfall's boulder floats before it falls, as in the simulation. */
const SKYFALL_HEIGHT = 30;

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
  vessa: [-6, 9.5],
  dash: [2, 9.5],
  isolde: [9, 10.5],
  well: [1, 13.5],
  // Where the fallen building lies whose wreckage she lifts, as if one lay there.
  wreckage: [10.5, 13],
  hurl: [-3, 14],
  skyfall: [5.5, 16],
  sol: [-4, 8.5],
  hardlight: [-7.5, 12.5],
  // Where the bolt the wall stops comes from, as if a Bolt Turret stood there.
  bolt: [-7.5, 18.5],
} as const;

/** The spots Vessa Kirin leaps to in her Tempest Run, in turn, as if a raider stood on each. */
const TEMPEST_MARKS: readonly (readonly [number, number])[] = [
  [6, 12],
  [8, 15.5],
  [5, 17.5],
  [1.5, 15],
  [-2.5, 13],
  [-6, 13.5],
  [-8.5, 16.5],
  [-5, 18.5],
  [-1, 17],
  [3, 12.5],
];

const ticks = (ms: number | undefined): number => Math.round((ms ?? 0) / 50);

/**
 * `data` gives each power's timings. The Paragons are Orrin Vale, Vessa Kirin,
 * Isolde Wren and Sol Maren, sent by the seat after the island's owner. The
 * Warden's powers are the owner's, and so is the bolt the wall stops.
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

  // Vessa Kirin: the Paragon whose first power is a dash.
  const vessa = data.data.paragons.find((each) =>
    each.powers.some((power) => power.behaviour === 'lightningDash'),
  );
  const vessaPowerOf = (behaviour: string): (AbilityDef & { slot: 0 | 1 | 2 }) | undefined =>
    vessa?.powers.find((power) => power.behaviour === behaviour);
  const dash = vessaPowerOf('lightningDash');
  const field = vessaPowerOf('staticField');
  const run = vessaPowerOf('tempestRun');
  const vessaStands = spot(SPOTS.vessa);
  const dashEnds = spot(SPOTS.dash);
  // Each power takes effect when its wind-up ends, as in the simulation.
  const dashAt = POWER_MOMENTS.lightningDash + ticks(dash?.windupMs);
  const fieldFrom = POWER_MOMENTS.staticField + ticks(field?.windupMs);
  const fieldEnds = fieldFrom + ticks(field?.durationMs);
  const marks = TEMPEST_MARKS.slice(0, run?.params.strikes ?? TEMPEST_MARKS.length).map(spot);
  const firstLeap = POWER_MOMENTS.tempestRun + ticks(run?.windupMs);
  const leapEvery = Math.max(1, ticks(run?.params.everyMs));
  const leapAt = (leap: number): number => firstLeap + leapEvery * leap;
  const lastLeap = leapAt(marks.length - 1);

  /** Where she stands on a step of the round, and where she came there from. */
  const vessaPlace = (moment: number): { at: Vec2; from: Vec2 } => {
    let at = vessaStands;
    let from = vessaStands;
    if (dash !== undefined && moment >= dashAt) at = dashEnds;
    if (run !== undefined) {
      for (let leap = 0; leap < marks.length; leap++) {
        const mark = marks[leap];
        if (mark === undefined || moment < leapAt(leap)) break;
        from = at;
        at = mark;
      }
    }
    return { at, from };
  };

  const vessaAt = (tick: number): UnitView | null => {
    if (vessa === undefined) return null;
    const moment = tick % POWER_ROUND;
    const { at, from } = vessaPlace(moment);
    // She faces along the way she last went, and otherwise along her dash.
    const way =
      at === from
        ? Math.atan2(
            toFloat(dashEnds.y) - toFloat(vessaStands.y),
            toFloat(dashEnds.x) - toFloat(vessaStands.x),
          )
        : Math.atan2(toFloat(at.y) - toFloat(from.y), toFloat(at.x) - toFloat(from.x));
    // She holds still through a wind-up, and is busy from the start of the run to its last leap.
    const busy =
      (dash !== undefined && moment >= POWER_MOMENTS.lightningDash && moment < dashAt) ||
      (field !== undefined && moment >= POWER_MOMENTS.staticField && moment < fieldFrom) ||
      (run !== undefined && moment >= POWER_MOMENTS.tempestRun && moment <= lastLeap);
    return {
      id: VESSA_ID,
      kind: 'paragon',
      type: vessa.id,
      level: 1,
      owner: raider,
      island: islandId,
      squad: null,
      pos: at,
      height: fixedFromFloat(0),
      facing: angleFromRadians(way),
      hp: 100,
      maxHp: 100,
      state: busy ? 'attacking' : 'idle',
      target: null,
      formEndsTick: 0,
      bondUntilTick: 0,
    };
  };

  // Isolde Wren: the Paragon whose first power is a Gravity Well.
  const isolde = data.data.paragons.find((each) =>
    each.powers.some((power) => power.behaviour === 'gravityWell'),
  );
  const isoldePowerOf = (behaviour: string): (AbilityDef & { slot: 0 | 1 | 2 }) | undefined =>
    isolde?.powers.find((power) => power.behaviour === behaviour);
  const well = isoldePowerOf('gravityWell');
  const wreckageHurl = isoldePowerOf('wreckageHurl');
  const skyfall = isoldePowerOf('skyfall');
  const isoldeStands = spot(SPOTS.isolde);
  const wellFrom = POWER_MOMENTS.gravityWell + ticks(well?.windupMs);
  const wellEnds = wellFrom + ticks(well?.durationMs);
  const wreckageAt = spot(SPOTS.wreckage);
  const hurlAim = spot(SPOTS.hurl);
  const hurlLeaves = POWER_MOMENTS.wreckageHurl + ticks(wreckageHurl?.windupMs);
  const hurlFar = Math.hypot(
    toFloat(hurlAim.x) - toFloat(wreckageAt.x),
    toFloat(hurlAim.y) - toFloat(wreckageAt.y),
  );
  const hurlSpeed = (wreckageHurl?.params.speedMilliPerSec ?? 12_000) / 1000;
  const hurlFlight = Math.max(1, Math.ceil((hurlFar / hurlSpeed) * TICKS_PER_SECOND));
  const hurlLands = hurlLeaves + hurlFlight;
  // A true arc under the game's gravity, as the simulation throws it.
  const gravity = data.data.rules.physics.gravityMilliPerSec2 / 1000;
  const hurlApex = (gravity * hurlFlight * hurlFlight) / (8 * TICKS_PER_SECOND * TICKS_PER_SECOND);
  const skyfallAim = spot(SPOTS.skyfall);
  const skyfallLeaves = POWER_MOMENTS.skyfall + ticks(skyfall?.windupMs);
  const skyfallLands = skyfallLeaves + Math.max(1, ticks(skyfall?.params.fallMs));

  /** Where she aims on a step of the round: the power she winds up last. */
  const isoldeAim = (moment: number): Vec2 => {
    if (skyfall !== undefined && moment >= POWER_MOMENTS.skyfall) return skyfallAim;
    if (wreckageHurl !== undefined && moment >= POWER_MOMENTS.wreckageHurl) return hurlAim;
    return spot(SPOTS.well);
  };

  const isoldeAt = (tick: number): UnitView | null => {
    if (isolde === undefined) return null;
    const moment = tick % POWER_ROUND;
    const aim = isoldeAim(moment);
    // She holds still through each wind-up.
    const busy =
      (well !== undefined && moment >= POWER_MOMENTS.gravityWell && moment < wellFrom) ||
      (wreckageHurl !== undefined && moment >= POWER_MOMENTS.wreckageHurl && moment < hurlLeaves) ||
      (skyfall !== undefined && moment >= POWER_MOMENTS.skyfall && moment < skyfallLeaves);
    return {
      id: ISOLDE_ID,
      kind: 'paragon',
      type: isolde.id,
      level: 1,
      owner: raider,
      island: islandId,
      squad: null,
      pos: isoldeStands,
      height: fixedFromFloat(0),
      facing: angleFromRadians(
        Math.atan2(
          toFloat(aim.y) - toFloat(isoldeStands.y),
          toFloat(aim.x) - toFloat(isoldeStands.x),
        ),
      ),
      hp: 100,
      maxHp: 100,
      state: busy ? 'attacking' : 'idle',
      target: null,
      formEndsTick: 0,
      bondUntilTick: 0,
    };
  };

  // Sol Maren: the Paragon whose first power is a Hardlight Wall.
  const sol = data.data.paragons.find((each) =>
    each.powers.some((power) => power.behaviour === 'hardlightWall'),
  );
  const solPowerOf = (behaviour: string): (AbilityDef & { slot: 0 | 1 | 2 }) | undefined =>
    sol?.powers.find((power) => power.behaviour === behaviour);
  const hardlight = solPowerOf('hardlightWall');
  const radiance = solPowerOf('radiance');
  const dawnbreak = solPowerOf('dawnbreak');
  const solStands = spot(SPOTS.sol);
  const wallAt = spot(SPOTS.hardlight);
  const wallFrom = POWER_MOMENTS.hardlightWall + ticks(hardlight?.windupMs);
  const wallEnds = wallFrom + ticks(hardlight?.durationMs);
  const dawnFrom = POWER_MOMENTS.dawnbreak + ticks(dawnbreak?.windupMs);
  const dawnEnds = dawnFrom + ticks(dawnbreak?.durationMs);
  const radianceAt = POWER_MOMENTS.radiance + ticks(radiance?.windupMs);
  // A bolt flies at the middle of the wall while it stands, and stops where
  // it meets the ring, as the simulation stops it.
  const boltFrom = spot(SPOTS.bolt);
  const wallRadius = (hardlight?.radiusMilli ?? 2500) / 1000;
  const boltLeaves = wallFrom + 20;
  const boltFlight = 6;
  const boltFar = SPOTS.bolt[1] - SPOTS.hardlight[1];
  const boltStops = boltLeaves + Math.ceil((boltFlight * (boltFar - wallRadius)) / boltFar);
  const boltMeets = spot([SPOTS.hardlight[0], SPOTS.hardlight[1] + wallRadius]);

  const solAt = (tick: number): UnitView | null => {
    if (sol === undefined) return null;
    const moment = tick % POWER_ROUND;
    const aim = moment >= POWER_MOMENTS.hardlightWall && moment < radianceAt ? wallAt : null;
    // She holds still through each wind-up.
    const busy =
      (dawnbreak !== undefined && moment >= POWER_MOMENTS.dawnbreak && moment < dawnFrom) ||
      (hardlight !== undefined && moment >= POWER_MOMENTS.hardlightWall && moment < wallFrom) ||
      (radiance !== undefined && moment >= POWER_MOMENTS.radiance && moment < radianceAt);
    return {
      id: SOL_ID,
      kind: 'paragon',
      type: sol.id,
      level: 1,
      owner: raider,
      island: islandId,
      squad: null,
      pos: solStands,
      height: fixedFromFloat(0),
      facing:
        aim === null
          ? angleFromRadians(Math.PI / 2)
          : angleFromRadians(
              Math.atan2(
                toFloat(aim.y) - toFloat(solStands.y),
                toFloat(aim.x) - toFloat(solStands.x),
              ),
            ),
      hp: 100,
      maxHp: 100,
      state: busy ? 'attacking' : 'idle',
      target: null,
      formEndsTick: 0,
      bondUntilTick: 0,
    };
  };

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
      bondUntilTick: 0,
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

      // The wreckage she lifts flies in an arc from over where it lay.
      if (wreckageHurl !== undefined && moment >= hurlLeaves && moment < hurlLands) {
        projectiles.push({
          id: WRECKAGE_ID,
          visual: wreckageHurl.id,
          owner: raider,
          island: islandId,
          from: {
            x: wreckageAt.x,
            y: wreckageAt.y,
            z: fixedFromFloat((wreckageHurl.params.liftMilli ?? 3000) / 1000),
          },
          to: { x: hurlAim.x, y: hurlAim.y, z: fixedFromFloat(0) },
          launchTick: began + hurlLeaves,
          landTick: began + hurlLands,
          apex: fixedFromFloat(hurlApex),
          target: null,
        });
      }
      if (skyfall !== undefined && moment >= skyfallLeaves && moment < skyfallLands) {
        projectiles.push({
          id: SKYFALL_ID,
          visual: skyfall.id,
          owner: raider,
          island: islandId,
          from: { x: skyfallAim.x, y: skyfallAim.y, z: fixedFromFloat(SKYFALL_HEIGHT) },
          to: { x: skyfallAim.x, y: skyfallAim.y, z: fixedFromFloat(0) },
          launchTick: began + skyfallLeaves,
          landTick: began + skyfallLands,
          apex: fixedFromFloat(0),
          target: null,
        });
      }
      // The island's bolt, on its way to the wall's middle until the wall stops it.
      if (hardlight !== undefined && moment >= boltLeaves && moment < boltStops) {
        projectiles.push({
          id: BLOCKED_ID,
          visual: 'bolt',
          owner: defender,
          island: islandId,
          from: { x: boltFrom.x, y: boltFrom.y, z: fixedFromFloat(1) },
          to: { x: wallAt.x, y: wallAt.y, z: fixedFromFloat(1) },
          launchTick: began + boltLeaves,
          landTick: began + boltLeaves + boltFlight,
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
      // The Static Field lies where she stood when it went up: at the end of her dash.
      if (field !== undefined) {
        const radius = (field.radiusMilli ?? 4000) / 1000;
        zone(FIELD_ID, field, raider, vessaPlace(fieldFrom).at, radius, fieldFrom, fieldEnds);
      }

      // The Gravity Well lies where she aimed it, from the end of its wind-up.
      if (well !== undefined) {
        const radius = (well.radiusMilli ?? 3000) / 1000;
        zone(WELL_ID, well, raider, spot(SPOTS.well), radius, wellFrom, wellEnds);
      }

      // The Hardlight Wall stands where she aimed it, and the Dawnbreak lies
      // round her, each from the end of its wind-up.
      if (hardlight !== undefined) {
        zone(HARDLIGHT_ID, hardlight, raider, wallAt, wallRadius, wallFrom, wallEnds);
      }
      if (dawnbreak !== undefined) {
        const radius = (dawnbreak.radiusMilli ?? 4000) / 1000;
        zone(DAWN_ID, dawnbreak, raider, solStands, radius, dawnFrom, dawnEnds);
      }

      // Orrin Vale comes last, after the three of them.
      const vessaUnit = vessaAt(tick);
      const isoldeUnit = isoldeAt(tick);
      const solUnit = solAt(tick);
      return {
        ...shown,
        units: [
          ...shown.units,
          ...(vessaUnit === null ? [] : [vessaUnit]),
          ...(isoldeUnit === null ? [] : [isoldeUnit]),
          ...(solUnit === null ? [] : [solUnit]),
          paragonAt(tick),
        ],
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
      const vessaUsed = (
        power: (AbilityDef & { slot: 0 | 1 | 2 }) | undefined,
        at: Vec2 | null,
      ): void => {
        if (power === undefined || vessa === undefined) return;
        events.push({
          tick,
          type: 'paragonPowerUsed',
          player: raider,
          paragon: vessa.id,
          unit: VESSA_ID,
          power: power.id,
          slot: power.slot,
          island: islandId,
          from: vessaPlace(moment).at,
          at,
        });
      };
      const isoldeUsed = (
        power: (AbilityDef & { slot: 0 | 1 | 2 }) | undefined,
        at: Vec2,
      ): void => {
        if (power === undefined || isolde === undefined) return;
        events.push({
          tick,
          type: 'paragonPowerUsed',
          player: raider,
          paragon: isolde.id,
          unit: ISOLDE_ID,
          power: power.id,
          slot: power.slot,
          island: islandId,
          from: isoldeStands,
          at,
        });
      };
      const solUsed = (
        power: (AbilityDef & { slot: 0 | 1 | 2 }) | undefined,
        at: Vec2 | null,
      ): void => {
        if (power === undefined || sol === undefined) return;
        events.push({
          tick,
          type: 'paragonPowerUsed',
          player: raider,
          paragon: sol.id,
          unit: SOL_ID,
          power: power.id,
          slot: power.slot,
          island: islandId,
          from: solStands,
          at,
        });
      };
      // She streaks from where she stood to where she stands now. Nothing in the show is hurt.
      const dashed = (power: AbilityDef | undefined): void => {
        if (power === undefined || vessa === undefined) return;
        const { at, from } = vessaPlace(moment);
        events.push({
          tick,
          type: 'paragonDashed',
          player: raider,
          paragon: vessa.id,
          unit: VESSA_ID,
          power: power.id,
          island: islandId,
          from,
          to: at,
          struck: [],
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
      if (moment === POWER_MOMENTS.lightningDash) vessaUsed(dash, dashEnds);
      if (moment === dashAt) dashed(dash);
      if (moment === POWER_MOMENTS.staticField) vessaUsed(field, null);
      if (moment === POWER_MOMENTS.tempestRun) vessaUsed(run, null);
      for (let leap = 0; leap < marks.length; leap++) {
        if (moment === leapAt(leap)) dashed(run);
      }
      if (moment === POWER_MOMENTS.gravityWell) isoldeUsed(well, spot(SPOTS.well));
      if (moment === POWER_MOMENTS.wreckageHurl) isoldeUsed(wreckageHurl, hurlAim);
      if (moment === hurlLands && wreckageHurl !== undefined) {
        landed(WRECKAGE_ID, wreckageHurl.id, hurlAim);
      }
      if (moment === POWER_MOMENTS.skyfall) isoldeUsed(skyfall, skyfallAim);
      if (moment === skyfallLands && skyfall !== undefined) {
        landed(SKYFALL_ID, skyfall.id, skyfallAim);
      }
      if (moment === POWER_MOMENTS.dawnbreak) solUsed(dawnbreak, null);
      if (moment === POWER_MOMENTS.hardlightWall) solUsed(hardlight, wallAt);
      if (hardlight !== undefined && moment === boltLeaves) {
        events.push({
          tick,
          type: 'projectileFired',
          projectile: BLOCKED_ID,
          visual: 'bolt',
          island: islandId,
          source: 0,
          from: { x: boltFrom.x, y: boltFrom.y, z: fixedFromFloat(1) },
          to: { x: wallAt.x, y: wallAt.y, z: fixedFromFloat(1) },
          landTick: tick + boltFlight,
        });
      }
      if (hardlight !== undefined && moment === boltStops) {
        const at = { x: boltMeets.x, y: boltMeets.y, z: fixedFromFloat(1) };
        events.push(
          {
            tick,
            type: 'projectileLanded',
            projectile: BLOCKED_ID,
            visual: 'bolt',
            island: islandId,
            at,
          },
          {
            tick,
            type: 'shotBlocked',
            projectile: BLOCKED_ID,
            visual: 'bolt',
            island: islandId,
            zone: HARDLIGHT_ID,
            at: { ...at },
          },
        );
      }
      if (moment === POWER_MOMENTS.radiance) solUsed(radiance, null);
      if (radiance !== undefined && sol !== undefined && moment === radianceAt) {
        events.push({
          tick,
          type: 'unitMended',
          unit: SOL_ID,
          unitType: sol.id,
          island: islandId,
          target: SOL_ID,
          at: solStands,
          units: [SOL_ID],
        });
      }
      return events;
    },
  };
}
