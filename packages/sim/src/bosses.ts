/**
 * Shattersky 2.0: Multi-Phase Biome Boss Titans.
 *
 * Drives the four deterministic Biome Boss Titans (`verdantWarden`,
 * `solarWyrm`, `glacialSovereign`, `tempestLeviathan`) with:
 * - 70% (`phase = 2`) and 35% (`phase = 3`) HP threshold transitions with a
 *   brief radial knockback burst and `bossPhaseShift` event.
 * - Colorblind-safe geometric ground telegraphs (`hexSlam`, `lineSweep`,
 *   `ringNova`, `meteorSalvo`) aimed at the densest living raider cluster.
 * - Impact damage + knockback on `impactTick`, immediately opening the
 *   post-telegraph `weakPointMs` punish window (`bossPhaseShift` event).
 * - Relic `bossDamagePermille` and `weakPointBonusPermille` integration.
 *
 * 100% deterministic integer / Fixed-point math (zero Math.random, zero floats).
 */
import { bossTitanById, sumRelicModifiers, type BossPhaseAttackDef } from '@shattersky/data';
import {
  ANGLE_TURN,
  fixedFromInt,
  fixedFromMilli,
  ticksFromMs,
  type Angle,
  type BossTelegraphView,
  type BossTitanId,
  type EntityId,
  type Fixed,
  type IslandId,
  type Vec2,
} from '@shattersky/protocol';
import { bodyOf, damageOf, radiusOf } from './bodies.ts';
import { knockBack, strikeUnit, type Blow } from './combat.ts';
import {
  defendsIsland,
  findById,
  hasMutator,
  inTheFight,
  insertById,
  newEntityId,
  type Ctx,
} from './context.ts';
import * as fx from './fx.ts';
import type { SimBossTitan, SimState, SimUnit } from './state.ts';

/** Delay before a newly spawned Boss Titan schedules its first telegraph (2s). */
export const BOSS_INITIAL_ATTACK_DELAY_TICKS = ticksFromMs(2000);

/** Radius of the radial knockback burst emitted on 70% and 35% phase transitions (5 tiles). */
export const PHASE_SHIFT_BURST_RADIUS = fixedFromMilli(5000);

/** Knockback impulse applied to nearby raiders during a phase transition burst. */
export const PHASE_SHIFT_KNOCKBACK_PUSH = 240_000;

/**
 * Multiplier converting `BossPhaseAttackDef.knockback` (milli-tiles/sec impulse
 * rating, ~4200..8200) into `combat.ts` knockback push units (~252k..492k).
 */
export const BOSS_KNOCKBACK_PUSH_SCALE = 60;

/** Living enemy raiders on `islandId` in rising id order (works with or without `gather()`). */
function raidersOnIsland(ctx: Ctx, islandId: IslandId): SimUnit[] {
  const source =
    ctx.raidersOn.length > 0
      ? (ctx.raidersOn[islandId] ?? [])
      : ctx.state.units.filter(
          (unit) => unit.island === islandId && !defendsIsland(ctx.state, unit),
        );
  const alive: SimUnit[] = [];
  for (const unit of source) {
    if (inTheFight(unit)) alive.push(unit);
  }
  return alive;
}

/**
 * Spawns a Biome Boss Titan defending `islandId`, anchored at the island's
 * Starheart centre (or island centre if no Starheart is present), and inserts
 * it into `state.bosses` in rising entity id order.
 */
export function spawnBossTitan(
  state: SimState,
  bossId: BossTitanId,
  islandId: IslandId,
): SimBossTitan {
  const def = bossTitanById(bossId);
  const island = state.islands[islandId];
  const starheart = state.structures.find(
    (structure) => structure.island === islandId && structure.type === 'starheart',
  );

  let spawnX: Fixed;
  let spawnY: Fixed;
  if (starheart !== undefined) {
    spawnX = fixedFromInt(starheart.tile.tx + 2);
    spawnY = fixedFromInt(starheart.tile.ty + 2);
  } else if (island !== undefined) {
    spawnX = island.centre.x;
    spawnY = island.centre.y;
  } else {
    spawnX = fixedFromInt(22);
    spawnY = fixedFromInt(22);
  }

  const maxHp = hasMutator(state, 'bossEnrage')
    ? Math.trunc((def.baseHp * 1350) / 1000)
    : def.baseHp;

  const boss: SimBossTitan = {
    id: newEntityId(state),
    bossId: def.id,
    island: islandId,
    pos: { x: spawnX, y: spawnY },
    // Face south (49152) toward the primary raid approach.
    facing: (ANGLE_TURN * 3) / 4,
    hp: maxHp,
    maxHp,
    phase: 1,
    weakPointExposed: false,
    weakPointEndsTick: 0,
    telegraph: null,
    defeated: false,
    nextAttackTick: state.tick + BOSS_INITIAL_ATTACK_DELAY_TICKS,
  };

  insertById(state.bosses, boss);
  return boss;
}

/**
 * Emits a radial knockback burst around `boss` when transitioning into Phase 2
 * or Phase 3, pushing nearby raiders back without dealing lethal damage.
 */
function emitPhaseShiftKnockback(ctx: Ctx, boss: SimBossTitan): void {
  const raiders = raidersOnIsland(ctx, boss.island);
  const limitSq = PHASE_SHIFT_BURST_RADIUS * PHASE_SHIFT_BURST_RADIUS;
  for (const unit of raiders) {
    const body = bodyOf(ctx, unit);
    if (body === undefined) continue;
    const dx = fx.sub(unit.pos.x, boss.pos.x);
    const dy = fx.sub(unit.pos.y, boss.pos.y);
    if (fx.lengthSq(dx, dy) > limitSq) continue;
    const dir: Angle = dx === 0 && dy === 0 ? boss.facing : fx.atan2(dy, dx);
    knockBack(ctx, unit, body, PHASE_SHIFT_KNOCKBACK_PUSH, dir);
  }
}

/**
 * Applies damage to a Boss Titan:
 * - Scales `rawDamage` by active Expedition relic `bossDamagePermille`.
 * - When `boss.weakPointExposed` is true, applies the boss's
 *   `weakPointBonusPermille` plus any relic `weakPointBonusPermille`.
 * - Triggers 70% (`phase = 2`) and 35% (`phase = 3`) phase transitions with a
 *   brief knockback burst and emits `bossPhaseShift`.
 * - Marks `boss.defeated = true` at 0 HP and returns actual damage applied.
 */
export function damageBossTitan(
  ctx: Ctx,
  boss: SimBossTitan,
  rawDamage: number,
  sourceId: EntityId | null = null,
): number {
  if (boss.defeated || boss.hp <= 0 || rawDamage <= 0) return 0;

  const { state, events } = ctx;
  const def = bossTitanById(boss.bossId);
  const relicMods = sumRelicModifiers(state.expedition?.activeRelics ?? []);

  let scaled = Math.trunc((rawDamage * (1000 + relicMods.bossDamagePermille)) / 1000);
  if (boss.weakPointExposed) {
    const weakPointMult = def.weakPointBonusPermille + relicMods.weakPointBonusPermille;
    scaled = Math.trunc((scaled * weakPointMult) / 1000);
  }
  const amount = Math.max(1, scaled);

  if (boss.telegraph === null && sourceId !== null) {
    const attacker = findById(state.units, sourceId);
    if (attacker?.island === boss.island && inTheFight(attacker)) {
      const dx = fx.sub(attacker.pos.x, boss.pos.x);
      const dy = fx.sub(attacker.pos.y, boss.pos.y);
      if (dx !== 0 || dy !== 0) boss.facing = fx.atan2(dy, dx);
    }
  }

  const applied = Math.min(boss.hp, amount);
  boss.hp = Math.max(0, boss.hp - amount);

  if (boss.hp <= 0) {
    boss.hp = 0;
    boss.defeated = true;
    boss.telegraph = null;
    boss.weakPointExposed = false;
    boss.weakPointEndsTick = 0;
    events.push({
      tick: state.tick,
      type: 'bossPhaseShift',
      boss: boss.id,
      bossId: boss.bossId,
      island: boss.island,
      phase: boss.phase,
      weakPointExposed: false,
      at: { x: boss.pos.x, y: boss.pos.y },
    });
    return applied;
  }

  let nextPhase: 1 | 2 | 3 = boss.phase;
  if (boss.hp * 1000 <= boss.maxHp * def.phase3ThresholdPermille) {
    nextPhase = 3;
  } else if (boss.hp * 1000 <= boss.maxHp * def.phase2ThresholdPermille) {
    nextPhase = 2;
  }

  if (nextPhase > boss.phase) {
    boss.phase = nextPhase;
    boss.telegraph = null;
    boss.nextAttackTick = Math.min(boss.nextAttackTick, state.tick + ticksFromMs(1500));
    emitPhaseShiftKnockback(ctx, boss);
    events.push({
      tick: state.tick,
      type: 'bossPhaseShift',
      boss: boss.id,
      bossId: boss.bossId,
      island: boss.island,
      phase: boss.phase,
      weakPointExposed: boss.weakPointExposed,
      at: { x: boss.pos.x, y: boss.pos.y },
    });
  }

  return applied;
}

/**
 * Deterministically picks the centroid of the densest living raider cluster
 * within `clusterRadius` using exact integer arithmetic. Tie-breaks by total
 * cluster HP, then closeness to `bossPos`, then lower unit id.
 */
export function pickDensestRaiderCluster(
  raiders: readonly SimUnit[],
  bossPos: Vec2,
  clusterRadius: Fixed,
): { x: Fixed; y: Fixed } {
  const first = raiders[0];
  if (first === undefined) return { x: bossPos.x, y: bossPos.y };

  const rSq = clusterRadius * clusterRadius;
  let bestCount = -1;
  let bestHp = -1;
  let bestDistSq = Number.MAX_SAFE_INTEGER;
  let bestX = first.pos.x;
  let bestY = first.pos.y;

  for (const anchor of raiders) {
    let count = 0;
    let totalHp = 0;
    let sumX = 0;
    let sumY = 0;
    for (const other of raiders) {
      const dx = fx.sub(other.pos.x, anchor.pos.x);
      const dy = fx.sub(other.pos.y, anchor.pos.y);
      if (fx.lengthSq(dx, dy) <= rSq) {
        count += 1;
        totalHp += other.hp;
        sumX += other.pos.x;
        sumY += other.pos.y;
      }
    }
    const cx = (Math.trunc(sumX / count) + 0) as Fixed;
    const cy = (Math.trunc(sumY / count) + 0) as Fixed;
    const distSq = fx.lengthSq(fx.sub(cx, bossPos.x), fx.sub(cy, bossPos.y));

    if (
      count > bestCount ||
      (count === bestCount && totalHp > bestHp) ||
      (count === bestCount && totalHp === bestHp && distSq < bestDistSq)
    ) {
      bestCount = count;
      bestHp = totalHp;
      bestDistSq = distSq;
      bestX = cx;
      bestY = cy;
    }
  }

  return { x: bestX, y: bestY };
}

/** True when a unit stands inside the impact area of `telegraph`. */
function inTelegraphArea(
  boss: SimBossTitan,
  telegraph: BossTelegraphView,
  unitPos: Vec2,
  unitRadius: Fixed,
): boolean {
  if (telegraph.kind === 'lineSweep') {
    const dir = telegraph.direction ?? boss.facing;
    const ax = fx.cos(dir);
    const ay = fx.sin(dir);
    const dx = fx.sub(unitPos.x, boss.pos.x);
    const dy = fx.sub(unitPos.y, boss.pos.y);
    const along = fx.add(fx.mul(dx, ax), fx.mul(dy, ay));
    const aside = Math.abs(fx.sub(fx.mul(dy, ax), fx.mul(dx, ay)));

    const targetDist = fx.length(
      fx.sub(telegraph.at.x, boss.pos.x),
      fx.sub(telegraph.at.y, boss.pos.y),
    );
    const minLength = fx.scale(telegraph.radius, 2, 1);
    const sweepLength = fx.max(minLength, fx.add(targetDist, telegraph.radius));
    const halfWidth = fx.scale(telegraph.radius, 1, 2);

    return (
      along >= fx.neg(unitRadius) &&
      along <= fx.add(sweepLength, unitRadius) &&
      aside <= fx.add(halfWidth, unitRadius)
    );
  }

  // `hexSlam`, `ringNova`, and `meteorSalvo` strike within `telegraph.radius` of `telegraph.at`.
  const dx = fx.sub(unitPos.x, telegraph.at.x);
  const dy = fx.sub(unitPos.y, telegraph.at.y);
  const reach = fx.add(telegraph.radius, unitRadius);
  return fx.lengthSq(dx, dy) <= reach * reach;
}

/** Executes a Boss Titan's telegraph strike on `impactTick` and opens the punish window. */
function executeTelegraphImpact(
  ctx: Ctx,
  boss: SimBossTitan,
  telegraph: BossTelegraphView,
  attack: BossPhaseAttackDef,
): void {
  const { state, events } = ctx;
  const raiders = raidersOnIsland(ctx, boss.island);
  const blow: Blow = {
    damage: attack.damage,
    bonus: [],
    knockback: attack.knockback * BOSS_KNOCKBACK_PUSH_SCALE,
    source: boss.id,
  };

  for (const unit of raiders) {
    const body = bodyOf(ctx, unit);
    if (body === undefined) continue;
    if (!inTelegraphArea(boss, telegraph, unit.pos, radiusOf(body))) continue;

    let pushDir: Angle;
    if (telegraph.kind === 'lineSweep') {
      pushDir = telegraph.direction ?? boss.facing;
    } else {
      const dx = fx.sub(unit.pos.x, telegraph.at.x);
      const dy = fx.sub(unit.pos.y, telegraph.at.y);
      pushDir = dx === 0 && dy === 0 ? boss.facing : fx.atan2(dy, dx);
    }
    strikeUnit(ctx, unit, blow, pushDir);
  }

  boss.weakPointExposed = true;
  boss.weakPointEndsTick = state.tick + ticksFromMs(attack.weakPointMs);

  const baseCooldown = ticksFromMs(attack.cooldownMs);
  const effectiveCooldown = hasMutator(state, 'bossEnrage')
    ? Math.max(10, Math.trunc((baseCooldown * 750) / 1000))
    : baseCooldown;
  boss.nextAttackTick = state.tick + effectiveCooldown;

  events.push({
    tick: state.tick,
    type: 'bossPhaseShift',
    boss: boss.id,
    bossId: boss.bossId,
    island: boss.island,
    phase: boss.phase,
    weakPointExposed: true,
    at: { x: boss.pos.x, y: boss.pos.y },
  });
}

/**
 * Advances every living Boss Titan by one simulation tick:
 * 1. Expires finished weak-point punish windows.
 * 2. Transfers damage from raiders hitting the Starheart or fighting within
 *    weapon reach of the Boss Titan.
 * 3. Resolves active ground telegraphs on `impactTick`, dealing impact damage +
 *    knockback and opening the post-telegraph `weakPointMs` punish window.
 * 4. Schedules the next phase telegraph targeting the densest raider cluster.
 */
export function advanceBossTitans(ctx: Ctx): void {
  const { state, events } = ctx;
  if (state.bosses.length === 0) return;

  // Snapshot incoming event count so events emitted by bosses aren't re-scanned.
  const incomingEventCount = events.length;
  const relicMods = sumRelicModifiers(state.expedition?.activeRelics ?? []);

  for (const boss of state.bosses) {
    if (boss.defeated) continue;
    const def = bossTitanById(boss.bossId);

    // 1. Update weak-point window expiry.
    if (boss.weakPointExposed && state.tick >= boss.weakPointEndsTick) {
      boss.weakPointExposed = false;
      boss.weakPointEndsTick = 0;
      events.push({
        tick: state.tick,
        type: 'bossPhaseShift',
        boss: boss.id,
        bossId: boss.bossId,
        island: boss.island,
        phase: boss.phase,
        weakPointExposed: false,
        at: { x: boss.pos.x, y: boss.pos.y },
      });
    }

    // 2. Raiders attacking the Starheart or fighting in the boss vicinity damage the boss.
    const damagedByThisTick = new Set<number>();
    for (let i = 0; i < incomingEventCount; i += 1) {
      const event = events[i];
      if (event?.type !== 'structureDamaged' || event.island !== boss.island) {
        continue;
      }
      const structure = findById(state.structures, event.structure);
      if (structure?.type !== 'starheart') continue;
      if (event.source !== null) damagedByThisTick.add(event.source);
      damageBossTitan(ctx, boss, event.amount, event.source);
      if (boss.defeated) break;
    }

    if (!boss.defeated) {
      const raiders = raidersOnIsland(ctx, boss.island);
      for (const unit of raiders) {
        if (damagedByThisTick.has(unit.id)) continue;
        if (state.tick < unit.attackReadyTick) continue;
        const body = bodyOf(ctx, unit);
        const weapon = body?.attack;
        if (body === undefined || weapon === undefined) continue;

        const reach = fixedFromMilli(def.radiusMilli + body.radiusMilli + weapon.rangeMilli + 1000);
        const dx = fx.sub(unit.pos.x, boss.pos.x);
        const dy = fx.sub(unit.pos.y, boss.pos.y);
        if (fx.lengthSq(dx, dy) > reach * reach) continue;

        const baseDmg = damageOf(body, unit.level);
        if (baseDmg <= 0) continue;
        const rawDmg =
          relicMods.raiderDamagePermille > 0
            ? Math.trunc((baseDmg * (1000 + relicMods.raiderDamagePermille)) / 1000)
            : baseDmg;

        unit.attackReadyTick = state.tick + Math.max(1, ticksFromMs(weapon.cooldownMs));
        damageBossTitan(ctx, boss, rawDmg, unit.id);
        if (boss.defeated) break;
      }
    }

    if (boss.defeated) continue;

    const attack = def.phaseAttacks[boss.phase - 1]!;

    // 3. Execute active telegraph impact on `impactTick`.
    if (boss.telegraph !== null) {
      if (state.tick >= boss.telegraph.impactTick) {
        const telegraph = boss.telegraph;
        boss.telegraph = null;
        executeTelegraphImpact(ctx, boss, telegraph, attack);
      }
      continue;
    }

    // 4. Schedule next ground telegraph targeting the densest raider cluster.
    if (boss.weakPointExposed || state.tick < boss.nextAttackTick) continue;

    const raiders = raidersOnIsland(ctx, boss.island);
    if (raiders.length === 0) continue;

    const radius = fixedFromMilli(attack.radiusMilli);
    const targetAt = pickDensestRaiderCluster(raiders, boss.pos, radius);
    const dx = fx.sub(targetAt.x, boss.pos.x);
    const dy = fx.sub(targetAt.y, boss.pos.y);
    const dir: Angle = dx === 0 && dy === 0 ? boss.facing : fx.atan2(dy, dx);
    boss.facing = dir;

    boss.telegraph = {
      kind: attack.kind,
      at: targetAt,
      radius,
      direction: attack.kind === 'lineSweep' ? dir : null,
      startTick: state.tick,
      impactTick: state.tick + ticksFromMs(attack.windupMs),
    };
  }
}
