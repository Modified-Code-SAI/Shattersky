/**
 * Boss Titan AI targeting and phase-pressure scoring.
 *
 * Pure, deterministic helpers compatible with all four multi-phase Biome Boss
 * Titans (`verdantWarden`, `solarWyrm`, `glacialSovereign`, `tempestLeviathan`)
 * and all four colorblind-safe geometric telegraph patterns (`hexSlam`,
 * `lineSweep`, `ringNova`, `meteorSalvo`).
 *
 * Zero randomness and zero floating-point trig: angles use `@shattersky/sim`'s
 * fixed-point `fx.atan2` / `fx.cos` / `fx.sin` tables, and every tie-break is
 * strictly ordered by score, hits, distance, and coordinates.
 */
import {
  bossTitanById,
  type BossPhaseAttackDef,
  type BossTelegraphKind,
  type DataIndex,
} from '@shattersky/data';
import {
  ANGLE_TURN,
  FIXED_ONE,
  fixedFromMilli,
  type Angle,
  type BossTitanId,
  type BossTitanView,
  type Fixed,
  type IslandView,
  type UnitView,
  type Vec2,
  type WorldView,
} from '@shattersky/protocol';
import { fx } from '@shattersky/sim';
import { distance, toTiles, toVec, type Point } from './scout.ts';

/** How far inside the island rim a Boss telegraph aim center stays, in tiles. */
const TELEGRAPH_RIM_MARGIN = 0.5;
/** Distance from the cliff rim (in tiles) where knockback threats earn rim-push value. */
const RIM_DANGER_BAND = 3.5;

/** Deterministic phase pressure metrics for a Biome Boss Titan. */
export interface BossPhasePressure {
  readonly bossId: BossTitanId;
  readonly phase: 1 | 2 | 3;
  /** Remaining HP in permille (0..1000). */
  readonly hpPermille: number;
  /** Composite pressure multiplier in permille (1000 in phase 1, scaling up in phases 2-3). */
  readonly pressurePermille: number;
  /** Cooldown multiplier in permille (1000 in phase 1, faster in phases 2-3). */
  readonly cooldownScalePermille: number;
  /** Extra weight placed on knocking raiders toward cliff rims or rim crumbles, in permille. */
  readonly rimKnockoffBiasPermille: number;
}

/** Input needed to score and pick a Boss Titan's next telegraph strike. */
export interface BossTelegraphInput {
  readonly boss: BossTitanView;
  readonly island: IslandView;
  readonly raiders: readonly UnitView[];
  /** Optional game data index for accurate unit weights and role scoring. */
  readonly index?: DataIndex;
  /** Optional explicit attack override; defaults to `bossTitanById(boss.bossId).phaseAttacks[boss.phase - 1]`. */
  readonly attack?: BossPhaseAttackDef;
}

/** Selected aim position, heading, and deterministic score for a Boss Titan telegraph. */
export interface BossTelegraphDecision {
  readonly kind: BossTelegraphKind;
  readonly attackName: string;
  readonly at: Vec2;
  readonly radius: Fixed;
  /** Non-null sweep direction (`0..ANGLE_TURN - 1`) for `'lineSweep'`, null for radial attacks. */
  readonly direction: Angle | null;
  /** Deterministic whole-number tactical score for this aim choice. */
  readonly score: number;
  /** Number of active raiders covered by this telegraph zone. */
  readonly raidersHit: number;
  /** Phase pressure multiplier applied in permille. */
  readonly pressurePermille: number;
  /** Phase-adjusted cooldown duration in milliseconds. */
  readonly effectiveCooldownMs: number;
}

/** Biome Boss Titan-specific knockoff/aggression tuning in permille. */
const BOSS_RIM_BIAS: Readonly<Record<BossTitanId, number>> = {
  verdantWarden: 1250,
  solarWyrm: 1100,
  glacialSovereign: 1150,
  tempestLeviathan: 1450,
};

const BOSS_PHASE_PRESSURE_BASE: Readonly<Record<1 | 2 | 3, number>> = {
  1: 1000,
  2: 1250,
  3: 1550,
};

const BOSS_COOLDOWN_SCALE: Readonly<Record<1 | 2 | 3, number>> = {
  1: 1000,
  2: 900,
  3: 780,
};

function pointOf(pos: Vec2): Point {
  return { x: toTiles(pos.x), y: toTiles(pos.y) };
}

function activeRaider(unit: UnitView, islandId: number): boolean {
  return unit.island === islandId && unit.hp > 0 && unit.state !== 'falling';
}

function clampToIsland(island: IslandView, spot: Point): Point {
  const centre = pointOf(island.centre);
  const maxDist = Math.max(0, toTiles(island.rimRadius) - TELEGRAPH_RIM_MARGIN);
  const dx = spot.x - centre.x;
  const dy = spot.y - centre.y;
  const out = Math.sqrt(dx * dx + dy * dy);
  if (out <= maxDist || out === 0) return spot;
  return {
    x: centre.x + (dx * maxDist) / out,
    y: centre.y + (dy * maxDist) / out,
  };
}

function angleBetween(from: Point, to: Point): Angle {
  const angle = fx.atan2(
    Math.round((to.y - from.y) * FIXED_ONE) as Fixed,
    Math.round((to.x - from.x) * FIXED_ONE) as Fixed,
  );
  return ((Math.trunc(angle) % ANGLE_TURN) + ANGLE_TURN) % ANGLE_TURN;
}

/** How valuable one raider is to hit with a Boss Titan telegraph. */
function raiderWeight(
  unit: UnitView,
  attack: BossPhaseAttackDef,
  island: IslandView,
  rimBiasPermille: number,
  index?: DataIndex,
): number {
  let base = 100;
  let isBackline = false;
  let isAir = false;
  if (unit.kind === 'paragon') {
    base = 520;
    isBackline = true;
  } else if (index !== undefined) {
    const def = index.unit(unit.type);
    if (def !== undefined) {
      base = Math.round((def.capacity / Math.max(1, def.squadSize)) * 100);
      isAir = def.layer === 'air';
      const range = def.attack?.rangeMilli ?? 0;
      const heals = def.traits.some((trait) => trait.kind === 'mendsAllies');
      isBackline = range >= 3000 || heals;
    }
  }

  // Stationary / attacking raiders are far less likely to walk out before impact.
  const mobilityFactor =
    unit.state === 'stunned'
      ? 1.25
      : unit.state === 'attacking' || unit.state === 'idle'
        ? 1.0
        : 0.72;
  let value = base * mobilityFactor;

  // Kill-confirm bonus when the telegraph impact can eliminate this raider.
  if (unit.hp <= attack.damage) {
    value += Math.round(base * 0.45);
  }

  // Meteor Salvo prioritizes clustered backline ranged, healers, and heavy flyers.
  if (attack.kind === 'meteorSalvo' && (isBackline || isAir)) {
    value += Math.round(base * 0.35);
  }

  // Rim knockoff bonus: raiders near the island edge or sheared rim-crumble notches
  // are prime knockoff targets for high-knockback Boss attacks.
  if (attack.knockback > 0 && !isAir) {
    const pos = pointOf(unit.pos);
    const centre = pointOf(island.centre);
    const rim = toTiles(island.rimRadius);
    const distFromEdge = rim - distance(pos, centre);
    const nearRim = distFromEdge <= RIM_DANGER_BAND;
    const nearCrumble =
      island.rimCrumbles?.some(
        (crumble) => distance(pos, pointOf(crumble.at)) <= toTiles(crumble.radius) + 2.5,
      ) ?? false;
    if (nearRim || nearCrumble) {
      const knockScale = Math.min(1.5, attack.knockback / 5000);
      const rimBonus = (base * 0.4 * knockScale * rimBiasPermille) / 1000;
      value += nearCrumble ? rimBonus * 1.35 : rimBonus;
    }
  }

  return value;
}

/** Computes deterministic phase-pressure multipliers for a Biome Boss Titan. */
export function bossPhasePressure(
  boss: Pick<BossTitanView, 'bossId' | 'hp' | 'maxHp' | 'phase'>,
): BossPhasePressure {
  const maxHp = Math.max(1, boss.maxHp);
  const hpPermille = Math.max(0, Math.min(1000, Math.round((boss.hp * 1000) / maxHp)));
  const missingPermille = 1000 - hpPermille;
  // Escalates sharply across 70% (phase 2) and 35% (phase 3) thresholds, plus
  // steady missing-HP urgency so a low-HP enraged titan presses relentlessly.
  const urgencyBonus = Math.round((missingPermille * 150) / 1000);
  const pressurePermille = BOSS_PHASE_PRESSURE_BASE[boss.phase] + urgencyBonus;
  const cooldownScalePermille = Math.max(
    680,
    BOSS_COOLDOWN_SCALE[boss.phase] - Math.round((missingPermille * 50) / 1000),
  );
  const rimKnockoffBiasPermille = Math.round(
    (BOSS_RIM_BIAS[boss.bossId] * (1000 + (boss.phase - 1) * 100)) / 1000,
  );
  return {
    bossId: boss.bossId,
    phase: boss.phase,
    hpPermille,
    pressurePermille,
    cooldownScalePermille,
    rimKnockoffBiasPermille,
  };
}

/**
 * Scores a single candidate telegraph spot (and optional sweep direction for
 * `'lineSweep'`) against active raiders on the island.
 */
export function scoreBossTelegraphSpot(params: {
  readonly boss: BossTitanView;
  readonly island: IslandView;
  readonly raiders: readonly UnitView[];
  readonly attack: BossPhaseAttackDef;
  readonly pressure: BossPhasePressure;
  readonly spot: Point;
  readonly direction: Angle | null;
  readonly index?: DataIndex;
}): { readonly score: number; readonly raidersHit: number; readonly avgOffset: number } {
  const { boss, island, raiders, attack, pressure, spot, direction, index } = params;
  const radius = Math.max(0.5, attack.radiusMilli / 1000);
  const bossPos = pointOf(boss.pos);

  let raw = 0;
  let raidersHit = 0;
  let offsetSum = 0;

  if (attack.kind === 'lineSweep' && direction !== null) {
    const dirX = fx.cos(direction) / FIXED_ONE;
    const dirY = fx.sin(direction) / FIXED_ONE;
    const sweepLength = Math.max(radius * 2.2, 10);
    const halfWidth = Math.max(1.8, radius * 0.45);
    for (const unit of raiders) {
      if (!activeRaider(unit, island.id)) continue;
      const pos = pointOf(unit.pos);
      const relX = pos.x - bossPos.x;
      const relY = pos.y - bossPos.y;
      const along = relX * dirX + relY * dirY;
      if (along < -1.0 || along > sweepLength) continue;
      const across = Math.abs(relX * -dirY + relY * dirX);
      if (across > halfWidth) continue;
      raidersHit += 1;
      offsetSum += across;
      raw += raiderWeight(unit, attack, island, pressure.rimKnockoffBiasPermille, index);
    }
  } else {
    for (const unit of raiders) {
      if (!activeRaider(unit, island.id)) continue;
      const pos = pointOf(unit.pos);
      const dist = distance(spot, pos);
      if (dist > radius + 0.35) continue;
      raidersHit += 1;
      offsetSum += dist;
      raw += raiderWeight(unit, attack, island, pressure.rimKnockoffBiasPermille, index);
    }
  }

  if (raidersHit === 0) return { score: 0, raidersHit: 0, avgOffset: Infinity };

  // Cluster density bonus rewards hitting multiple raiders in one telegraph.
  const clusterBonus = raidersHit > 1 ? 1 + Math.min(0.6, (raidersHit - 1) * 0.12) : 1;
  // Ring Nova naturally favors erupting around the boss's own footing when raiders crowd it.
  const novaCenterAffinity =
    attack.kind === 'ringNova' && distance(spot, bossPos) <= 0.75 ? 1.15 : 1.0;

  const score = Math.round(
    (raw * clusterBonus * novaCenterAffinity * pressure.pressurePermille) / 1000,
  );
  return { score, raidersHit, avgOffset: offsetSum / raidersHit };
}

/**
 * Chooses the highest-scoring deterministic telegraph target and aim direction
 * for any of the four Biome Boss Titans against active raiders on its island.
 * Returns `null` when the boss is defeated or no active raiders remain.
 */
export function chooseBossTelegraphTarget(input: BossTelegraphInput): BossTelegraphDecision | null {
  const { boss, island, index } = input;
  if (boss.defeated) return null;

  const raiders = input.raiders.filter((unit) => activeRaider(unit, island.id));
  if (raiders.length === 0) return null;

  const def = bossTitanById(boss.bossId);
  const attack = input.attack ?? def.phaseAttacks[boss.phase - 1] ?? def.phaseAttacks[0];
  const pressure = bossPhasePressure(boss);
  const radiusTiles = Math.max(0.5, attack.radiusMilli / 1000);
  const radiusFixed = fixedFromMilli(attack.radiusMilli);
  const bossPos = pointOf(boss.pos);

  interface Candidate {
    readonly spot: Point;
    readonly direction: Angle | null;
  }

  const candidates: Candidate[] = [];
  const raiderPoints = raiders.map((unit) => pointOf(unit.pos));

  if (attack.kind === 'lineSweep') {
    // Evaluate sweep lanes aimed from the boss through every raider and nearby pair midpoint.
    const seenAngles = new Set<number>();
    const pushAngle = (target: Point): void => {
      const dir =
        distance(bossPos, target) <= 0.1
          ? ((Math.trunc(boss.facing) % ANGLE_TURN) + ANGLE_TURN) % ANGLE_TURN
          : angleBetween(bossPos, target);
      if (seenAngles.has(dir)) return;
      seenAngles.add(dir);
      // Anchor the telegraph center along the sweep direction at the target distance (clamped to island).
      const clamped = clampToIsland(island, target);
      candidates.push({ spot: clamped, direction: dir });
    };
    for (const pt of raiderPoints) pushAngle(pt);
    for (let i = 0; i < raiderPoints.length; i++) {
      for (let j = i + 1; j < raiderPoints.length; j++) {
        const a = raiderPoints[i]!;
        const b = raiderPoints[j]!;
        if (distance(a, b) > radiusTiles * 2) continue;
        pushAngle({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      }
    }
  } else {
    // Radial telegraphs (`hexSlam`, `ringNova`, `meteorSalvo`): consider boss footing,
    // every raider position, pair midpoints, and local cluster centroids.
    if (attack.kind === 'ringNova') {
      candidates.push({ spot: clampToIsland(island, bossPos), direction: null });
    }
    for (const pt of raiderPoints) {
      candidates.push({ spot: clampToIsland(island, pt), direction: null });
      // Local centroid of all raiders within telegraph radius of this raider.
      let sx = 0;
      let sy = 0;
      let count = 0;
      for (const other of raiderPoints) {
        if (distance(pt, other) <= radiusTiles) {
          sx += other.x;
          sy += other.y;
          count += 1;
        }
      }
      if (count >= 2) {
        candidates.push({
          spot: clampToIsland(island, { x: sx / count, y: sy / count }),
          direction: null,
        });
      }
    }
    for (let i = 0; i < raiderPoints.length; i++) {
      for (let j = i + 1; j < raiderPoints.length; j++) {
        const a = raiderPoints[i]!;
        const b = raiderPoints[j]!;
        if (distance(a, b) > radiusTiles * 2) continue;
        candidates.push({
          spot: clampToIsland(island, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }),
          direction: null,
        });
      }
    }
  }

  let best:
    | {
        readonly vec: Vec2;
        readonly spot: Point;
        readonly direction: Angle | null;
        readonly score: number;
        readonly raidersHit: number;
        readonly avgOffset: number;
        readonly distToBoss: number;
      }
    | undefined;

  for (const candidate of candidates) {
    const { score, raidersHit, avgOffset } = scoreBossTelegraphSpot({
      boss,
      island,
      raiders,
      attack,
      pressure,
      spot: candidate.spot,
      direction: candidate.direction,
      index,
    });
    if (score <= 0 || raidersHit <= 0) continue;
    const vec = toVec(candidate.spot);
    const distToBoss = distance(bossPos, candidate.spot);
    const better =
      best === undefined ||
      score > best.score ||
      (score === best.score &&
        (raidersHit > best.raidersHit ||
          (raidersHit === best.raidersHit &&
            (avgOffset < best.avgOffset - 1e-6 ||
              (Math.abs(avgOffset - best.avgOffset) <= 1e-6 &&
                (distToBoss < best.distToBoss ||
                  (distToBoss === best.distToBoss &&
                    (vec.x < best.vec.x || (vec.x === best.vec.x && vec.y < best.vec.y)))))))));
    if (better) {
      best = {
        vec,
        spot: candidate.spot,
        direction: candidate.direction,
        score,
        raidersHit,
        avgOffset,
        distToBoss,
      };
    }
  }

  if (best === undefined) return null;

  return {
    kind: attack.kind,
    attackName: attack.name,
    at: best.vec,
    radius: radiusFixed,
    direction: best.direction,
    score: best.score,
    raidersHit: best.raidersHit,
    pressurePermille: pressure.pressurePermille,
    effectiveCooldownMs: Math.max(
      1500,
      Math.round((attack.cooldownMs * pressure.cooldownScalePermille) / 1000),
    ),
  };
}

/**
 * Convenience wrapper extracting the island and hostile raiders for a Boss
 * Titan straight from a live `WorldView`.
 */
export function chooseBossTelegraphForWorld(
  world: WorldView,
  boss: BossTitanView,
  index?: DataIndex,
): BossTelegraphDecision | null {
  const island = world.islands[boss.island];
  if (island === undefined) return null;
  const defenderTeam = world.players[island.owner]?.team;
  const raiders = world.units.filter(
    (unit) =>
      activeRaider(unit, boss.island) &&
      (defenderTeam === undefined || world.players[unit.owner]?.team !== defenderTeam),
  );
  return chooseBossTelegraphTarget({ boss, island, raiders, index });
}
