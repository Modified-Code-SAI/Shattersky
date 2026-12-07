import {
  DATA_FORMAT_VERSION,
  DATA_TICK_MS,
  MAX_TIER,
  RESOURCES,
  STRUCTURE_CATEGORIES,
  STRUCTURE_ROLES,
  type AbilityDef,
  type AttackDef,
  type GameData,
  type MovementLayer,
  type ResourceAmounts,
  type TrapDef,
  type UnitTrait,
} from './format.ts';

/** One thing wrong with a data set: where it is and what is wrong. */
export interface DataIssue {
  /** Path to the value, for example `units[2].attack.cooldownMs`. */
  readonly path: string;
  readonly message: string;
}

const ID_PATTERN = /^[a-z][a-zA-Z0-9]*$/;

/**
 * Checks a data set against the rules of the format. Returns every problem
 * found. An empty list means the data is valid.
 */
export function validateGameData(data: GameData): DataIssue[] {
  const issues: DataIssue[] = [];
  const report = (path: string, message: string): void => {
    issues.push({ path, message });
  };

  checkNumbers(data, '', report);

  if (data.formatVersion !== DATA_FORMAT_VERSION) {
    report('formatVersion', `must be ${DATA_FORMAT_VERSION}`);
  }
  if (!(data.contentVersion >= 1)) report('contentVersion', 'must be at least 1');

  const ids = new Set<string>();
  const checkId = (path: string, id: string): void => {
    if (!ID_PATTERN.test(id)) report(path, `"${id}" must be lower camel case`);
    if (ids.has(id)) report(path, `"${id}" is used more than once`);
    ids.add(id);
  };

  checkRules(data, report);
  checkAscension(data, report);

  data.units.forEach((unit, i) => {
    const path = `units[${i}]`;
    checkId(`${path}.id`, unit.id);
    checkTier(`${path}.unlockTier`, unit.unlockTier, report);
    if (unit.squadSize < 1) report(`${path}.squadSize`, 'must be at least 1');
    if (unit.slot === 'siege' && unit.capacity !== 0) {
      report(`${path}.capacity`, 'must be 0 for a siege unit');
    }
    if (unit.slot === 'army' && unit.capacity < 1) {
      report(`${path}.capacity`, 'must be at least 1');
    }
    checkBody(path, unit, report);
    checkLevels(`${path}.levels`, unit.levels, report);
    // A unit either attacks or mends, and a healer is what looks for the wounded.
    const mends = unit.traits.some((trait) => trait.kind === 'mendsAllies');
    if (mends && unit.attack !== undefined) {
      report(`${path}.attack`, 'must be absent for a unit that mends its allies');
    }
    if (mends !== (unit.seeks === 'woundedAllies')) {
      report(`${path}.seeks`, 'must be woundedAllies for a unit that mends, and for no other');
    }
    unit.levels.forEach((level, l) => {
      if (level.hp < 1) report(`${path}.levels[${l}].hp`, 'must be at least 1');
      if (mends && !(level.heal !== undefined && level.heal >= 1)) {
        report(`${path}.levels[${l}].heal`, 'must be at least 1 for a unit that mends its allies');
      }
      if (!mends && level.heal !== undefined) {
        report(`${path}.levels[${l}].heal`, 'is only for a unit that mends its allies');
      }
      if (unit.attack === undefined && level.damage !== 0) {
        report(`${path}.levels[${l}].damage`, 'must be 0 for a unit with no attack');
      }
      checkAmounts(`${path}.levels[${l}].cost`, level.cost, report);
      // Every level but the first is reached by research.
      const researched = level.researchCost !== undefined && level.researchMs !== undefined;
      if (l === 0 && (level.researchCost !== undefined || level.researchMs !== undefined)) {
        report(`${path}.levels[0].researchCost`, 'the first level needs no research');
      }
      if (l > 0 && !researched) {
        report(
          `${path}.levels[${l}].researchCost`,
          'is required, with researchMs, on every level but the first',
        );
      }
      if (level.researchCost !== undefined) {
        checkAmounts(`${path}.levels[${l}].researchCost`, level.researchCost, report);
      }
    });
    if (unit.attack !== undefined) {
      checkAttack(`${path}.attack`, unit.attack, report);
      checkTurns(`${path}.attack`, unit.attack, report);
    }
    checkTraits(`${path}.traits`, unit.traits, report);
    // The squad aboard belongs to the one unit that landed with it.
    if (unit.squadSize !== 1 && unit.traits.some((trait) => trait.kind === 'carriesSquad')) {
      report(`${path}.squadSize`, 'must be 1 for a unit that carries a squad');
    }
  });

  let cores = 0;
  data.structures.forEach((structure, i) => {
    const path = `structures[${i}]`;
    checkId(`${path}.id`, structure.id);
    checkTier(`${path}.unlockTier`, structure.unlockTier, report);
    if (!STRUCTURE_CATEGORIES.includes(structure.category)) {
      report(`${path}.category`, `"${String(structure.category)}" is not a structure category`);
    }
    if (structure.footprint.w < 1 || structure.footprint.h < 1) {
      report(`${path}.footprint`, 'must be at least 1 by 1');
    }
    if (structure.maxCount.length !== MAX_TIER) {
      report(`${path}.maxCount`, `must have ${MAX_TIER} entries, one per Ascension tier`);
    }
    if (structure.role !== undefined && !STRUCTURE_ROLES.includes(structure.role)) {
      report(`${path}.role`, `"${String(structure.role)}" is not a structure role`);
    }
    if (structure.passableByOwner === true && structure.category !== 'wall') {
      report(`${path}.passableByOwner`, 'only a wall piece can be a gate');
    }
    if ((structure.category === 'trap') !== (structure.trap !== undefined)) {
      report(`${path}.trap`, 'a trap, and only a trap, has trap rules');
    }
    if (structure.category === 'trap') {
      if (!structure.hiddenFromRaiders) {
        report(`${path}.hiddenFromRaiders`, 'must be true for a trap');
      }
      if (structure.countsForDestruction) {
        report(`${path}.countsForDestruction`, 'must be false for a trap');
      }
      if (structure.topples) report(`${path}.topples`, 'must be false for a trap');
    }
    if (structure.trap !== undefined) checkTrap(`${path}.trap`, structure.trap, data, report);
    // What hides is a trap, or a defense that lies in wait and has a weapon to wake to.
    const { ambush } = structure;
    if (structure.category !== 'trap' && structure.hiddenFromRaiders && ambush === undefined) {
      report(`${path}.ambush`, 'is required for a hidden structure that is no trap');
    }
    if (ambush !== undefined) {
      if (structure.category === 'trap') report(`${path}.ambush`, 'must be absent for a trap');
      if (!structure.hiddenFromRaiders) {
        report(`${path}.hiddenFromRaiders`, 'must be true for a structure that lies in wait');
      }
      if (structure.weapon === undefined) {
        report(`${path}.ambush`, 'is only for a structure with a weapon');
      }
      if (ambush.wakeRangeMilli < 1) report(`${path}.ambush.wakeRangeMilli`, 'must be at least 1');
    }
    // What wakes to a mass landing aims at the thick of it, with a blast.
    const { massWatch } = structure;
    if (massWatch !== undefined) {
      if (structure.weapon?.splashRadiusMilli === undefined) {
        report(`${path}.massWatch`, 'is only for a structure whose weapon has a blast');
      }
      if (ambush !== undefined) {
        report(`${path}.massWatch`, 'must be absent for a structure that lies in wait');
      }
      if (!(massWatch.wakeCapacity >= 1)) {
        report(`${path}.massWatch.wakeCapacity`, 'must be at least 1');
      }
    }
    // A weapon that works only once the structure has grown.
    const { weaponFromLevel } = structure;
    if (weaponFromLevel !== undefined) {
      if (structure.weapon === undefined) {
        report(`${path}.weaponFromLevel`, 'is only for a structure with a weapon');
      }
      if (!(weaponFromLevel >= 2 && weaponFromLevel <= structure.levels.length)) {
        report(`${path}.weaponFromLevel`, "must be one of the structure's levels after the first");
      }
    }
    // A defense that can be switched between ways of fighting.
    const { modes } = structure;
    if (modes !== undefined) {
      if (structure.weapon === undefined) {
        report(`${path}.modes`, 'is only for a structure with a weapon');
      }
      if (massWatch !== undefined) {
        report(`${path}.modes`, 'must be absent for a structure that watches for a mass landing');
      }
      if (modes.length < 2) report(`${path}.modes`, 'must hold two modes at least');
      const seen = new Set<string>();
      modes.forEach((mode, m) => {
        const modePath = `${path}.modes[${m}]`;
        if (!ID_PATTERN.test(mode.id)) {
          report(`${modePath}.id`, `"${mode.id}" must be lower camel case`);
        }
        if (seen.has(mode.id)) report(`${modePath}.id`, `"${mode.id}" is used more than once`);
        seen.add(mode.id);
        if (m === 0 && mode.weapon !== undefined) {
          report(
            `${modePath}.weapon`,
            "must be absent: the first mode fights with the structure's weapon",
          );
        }
        if (m > 0 && mode.weapon === undefined) report(`${modePath}.weapon`, 'is required');
        if (mode.weapon !== undefined) checkAttack(`${modePath}.weapon`, mode.weapon, report);
      });
    }
    if (structure.shotCost !== undefined) {
      if (structure.weapon === undefined) {
        report(`${path}.shotCost`, 'is only for a structure with a weapon');
      }
      checkAmounts(`${path}.shotCost`, structure.shotCost, report);
    }
    if (structure.category === 'core') {
      cores += 1;
      if (structure.maxCount.some((count) => count !== 1)) {
        report(`${path}.maxCount`, 'the core structure must be limited to exactly 1');
      }
    }
    checkLevels(`${path}.levels`, structure.levels, report);
    structure.levels.forEach((level, l) => {
      const levelPath = `${path}.levels[${l}]`;
      if (level.hp < 1) report(`${levelPath}.hp`, 'must be at least 1');
      checkAmounts(`${levelPath}.cost`, level.cost, report);
      const armed = structure.weapon !== undefined && l + 1 >= (structure.weaponFromLevel ?? 1);
      if (armed && level.damage === undefined) {
        report(`${levelPath}.damage`, 'is required because the structure has a weapon');
      }
      if (!armed && structure.weaponFromLevel !== undefined && level.damage !== undefined) {
        report(`${levelPath}.damage`, 'must be absent below the level the weapon works from');
      }
      if (structure.trap?.effect.kind === 'blast' && level.damage === undefined) {
        report(`${levelPath}.damage`, 'is required because the trap blasts');
      }
      if (structure.role === 'preparesInvocations' && !((level.invocationSlots ?? 0) >= 1)) {
        report(
          `${levelPath}.invocationSlots`,
          'must be at least 1 because the structure prepares Invocations',
        );
      }
      if (structure.role === 'holdsGarrison' && !((level.garrisonCapacity ?? 0) >= 1)) {
        report(
          `${levelPath}.garrisonCapacity`,
          'must be at least 1 because the structure holds a garrison',
        );
      }
      if (structure.role === 'launchesRaids' && !((level.skyshipRechargeMs ?? 0) >= DATA_TICK_MS)) {
        report(
          `${levelPath}.skyshipRechargeMs`,
          'must be at least one tick because the structure launches raids',
        );
      }
      if (structure.produces !== undefined && level.producedPerMinute === undefined) {
        report(`${levelPath}.producedPerMinute`, 'is required because the structure produces');
      }
      if (structure.stores !== undefined) {
        for (const resource of structure.stores) {
          if (level.storage?.[resource] === undefined) {
            report(
              `${levelPath}.storage.${resource}`,
              'is required because the structure stores it',
            );
          }
        }
      }
      if (level.storage !== undefined) checkAmounts(`${levelPath}.storage`, level.storage, report);
    });
    if (structure.weapon !== undefined) checkAttack(`${path}.weapon`, structure.weapon, report);
  });
  if (cores !== 1) report('structures', `must hold exactly one core structure, found ${cores}`);

  data.paragons.forEach((paragon, i) => {
    const path = `paragons[${i}]`;
    checkId(`${path}.id`, paragon.id);
    checkBody(path, paragon, report);
    checkAttack(`${path}.attack`, paragon.attack, report);
    checkTurns(`${path}.attack`, paragon.attack, report);
    checkTraits(`${path}.traits`, paragon.traits, report);
    if (paragon.traits.some((trait) => trait.kind === 'carriesSquad')) {
      report(`${path}.traits`, 'a Paragon cannot carry a squad');
    }
    // A Paragon always has an attack, and a unit that mends has none.
    if (paragon.traits.some((trait) => trait.kind === 'mendsAllies')) {
      report(`${path}.traits`, 'a Paragon cannot mend its allies');
    }
    checkLevels(`${path}.levels`, paragon.levels, report);
    paragon.levels.forEach((level, l) => {
      if (level.hp < 1) report(`${path}.levels[${l}].hp`, 'must be at least 1');
    });
    if (paragon.powers.length !== 3) report(`${path}.powers`, 'must hold exactly 3 powers');
    paragon.powers.forEach((power, p) => {
      const powerPath = `${path}.powers[${p}]`;
      checkId(`${powerPath}.id`, power.id);
      if (power.slot !== p)
        report(`${powerPath}.slot`, `must be ${p}, the powers go in slot order`);
      checkTier(`${powerPath}.unlockTier`, power.unlockTier, report);
      checkAbility(powerPath, power, report);
    });
  });

  data.invocations.forEach((invocation, i) => {
    const path = `invocations[${i}]`;
    checkId(`${path}.id`, invocation.id);
    checkTier(`${path}.unlockTier`, invocation.unlockTier, report);
    checkAbility(path, invocation, report);
    const upgrades = invocation.upgrades ?? [];
    if (upgrades.length > MAX_TIER - 1) {
      report(`${path}.upgrades`, `must hold no more than ${MAX_TIER - 1} levels`);
    }
    upgrades.forEach((upgrade, u) => {
      const upgradePath = `${path}.upgrades[${u}]`;
      for (const key of Object.keys(upgrade.params)) {
        if (invocation.params[key] === undefined) {
          report(`${upgradePath}.params.${key}`, "is not one of the Invocation's params");
        }
      }
      checkAmounts(`${upgradePath}.researchCost`, upgrade.researchCost, report);
    });
  });

  data.wardenPowers.forEach((power, i) => {
    const path = `wardenPowers[${i}]`;
    checkId(`${path}.id`, power.id);
    checkAbility(path, power, report);
  });

  return issues;
}

/** Throws with a readable list when the data is not valid. */
export function assertValidGameData(data: GameData): void {
  const issues = validateGameData(data);
  if (issues.length > 0) {
    const lines = issues.map((issue) => `  ${issue.path}: ${issue.message}`);
    throw new Error(`Game data is not valid:\n${lines.join('\n')}`);
  }
}

type Report = (path: string, message: string) => void;

/**
 * Walks the whole tree. Every number must be a whole number that is not
 * negative, every `Ms` value must fall on a tick, and `params` values follow
 * the suffix rules by their own key names.
 */
function checkNumbers(value: unknown, path: string, report: Report): void {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      report(path, `must be a whole number, found ${value}`);
      return;
    }
    if (value < 0) report(path, `must not be negative, found ${value}`);
    if (path.endsWith('Ms') && value % DATA_TICK_MS !== 0) {
      report(path, `must be a multiple of ${DATA_TICK_MS} ms, found ${value}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => {
      checkNumbers(item, `${path}[${i}]`, report);
    });
    return;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      checkNumbers(child, path === '' ? key : `${path}.${key}`, report);
    }
  }
}

function checkTier(path: string, tier: number, report: Report): void {
  if (tier < 1 || tier > MAX_TIER) report(path, `must be between 1 and ${MAX_TIER}`);
}

function checkLevels(path: string, levels: readonly unknown[], report: Report): void {
  if (levels.length < 1 || levels.length > MAX_TIER) {
    report(path, `must hold between 1 and ${MAX_TIER} levels`);
  }
}

function checkAmounts(path: string, amounts: ResourceAmounts, report: Report): void {
  for (const key of Object.keys(amounts)) {
    if (!(RESOURCES as readonly string[]).includes(key)) {
      report(`${path}.${key}`, 'is not a resource');
    }
  }
}

function checkBody(
  path: string,
  body: {
    layer: MovementLayer;
    speedMilliPerSec: number;
    radiusMilli: number;
    heightMilli: number;
    flyHeightMilli?: number;
    mass: number;
  },
  report: Report,
): void {
  if (body.speedMilliPerSec < 1) report(`${path}.speedMilliPerSec`, 'must be at least 1');
  if (body.radiusMilli < 1) report(`${path}.radiusMilli`, 'must be at least 1');
  if (body.heightMilli < 1) report(`${path}.heightMilli`, 'must be at least 1');
  if (body.mass < 1) report(`${path}.mass`, 'must be at least 1');
  // What flies has a height to fly at, and nothing else has.
  if (body.layer === 'air' && !(body.flyHeightMilli !== undefined && body.flyHeightMilli >= 1)) {
    report(`${path}.flyHeightMilli`, 'must be at least 1 for a unit that flies');
  }
  if (body.layer !== 'air' && body.flyHeightMilli !== undefined) {
    report(`${path}.flyHeightMilli`, 'is only for a unit whose layer is air');
  }
}

/**
 * A unit or a Paragon turns to what it attacks. Its cone cannot be fixed to
 * its facing, and it has no shockwave that goes off round it without a target.
 * Nor has it lightning that leaps between raiders: what it attacks may be a
 * structure.
 */
function checkTurns(path: string, attack: AttackDef, report: Report): void {
  if (attack.delivery.kind === 'cone' && attack.delivery.fixed !== undefined) {
    report(`${path}.delivery.fixed`, "is only for a structure's weapon");
  }
  if (attack.delivery.kind === 'pulse') {
    report(`${path}.delivery`, "cannot be a pulse: only a structure's weapon has one");
  }
  if (attack.delivery.kind === 'chain') {
    report(`${path}.delivery`, "cannot be a chain: only a structure's weapon has one");
  }
  if (attack.focus !== undefined) {
    report(`${path}.focus`, "is only for a structure's weapon");
  }
}

function checkAttack(path: string, attack: AttackDef, report: Report): void {
  if (attack.rangeMilli < 1) report(`${path}.rangeMilli`, 'must be at least 1');
  if (attack.cooldownMs < DATA_TICK_MS) {
    report(`${path}.cooldownMs`, `must be at least one tick (${DATA_TICK_MS} ms)`);
  }
  if (attack.windupMs > attack.cooldownMs) {
    report(`${path}.windupMs`, 'must not be longer than the cooldown');
  }
  if (attack.minRangeMilli !== undefined && attack.minRangeMilli >= attack.rangeMilli) {
    report(`${path}.minRangeMilli`, 'must be shorter than the range');
  }
  if (attack.delivery.kind === 'projectile' && attack.delivery.speedMilliPerSec < 1) {
    report(`${path}.delivery.speedMilliPerSec`, 'must be at least 1');
  }
  if (attack.delivery.kind !== 'melee' && attack.delivery.visual === '') {
    report(`${path}.delivery.visual`, 'must name a visual');
  }
  if (attack.delivery.kind === 'cone') {
    if (!(attack.delivery.widthMilli >= 1)) {
      report(`${path}.delivery.widthMilli`, 'must be at least 1');
    }
    // A cone is its own area. A blast on top of it would have nowhere to land.
    if (attack.splashRadiusMilli !== undefined) {
      report(`${path}.splashRadiusMilli`, 'must be absent for an attack that is a cone');
    }
    // A wind bends shots as hard as it pushes: with no push it bends nothing.
    if (attack.delivery.wind === true && !((attack.knockback ?? 0) > 0)) {
      report(`${path}.knockback`, 'must be more than 0 for a wind');
    }
  }
  if (attack.delivery.kind === 'pulse') {
    // A pulse is its own area, and it starts at the structure's side.
    if (attack.splashRadiusMilli !== undefined) {
      report(`${path}.splashRadiusMilli`, 'must be absent for an attack that is a pulse');
    }
    if (attack.minRangeMilli !== undefined) {
      report(`${path}.minRangeMilli`, 'must be absent for an attack that is a pulse');
    }
  }
  if (attack.delivery.kind === 'chain') {
    if (!(attack.delivery.jumps >= 1)) report(`${path}.delivery.jumps`, 'must be at least 1');
    if (!(attack.delivery.jumpRangeMilli >= 1)) {
      report(`${path}.delivery.jumpRangeMilli`, 'must be at least 1');
    }
    // A chain picks out who it strikes, one after another. A blast has no place in it.
    if (attack.splashRadiusMilli !== undefined) {
      report(`${path}.splashRadiusMilli`, 'must be absent for an attack that is a chain');
    }
  }
  attack.bonusAgainst?.forEach((bonus, i) => {
    if (!STRUCTURE_CATEGORIES.includes(bonus.category)) {
      report(`${path}.bonusAgainst[${i}].category`, 'is not a structure category');
    }
  });
  if (attack.focus !== undefined) {
    const { stepPermille, maxPermille } = attack.focus;
    // It grows on the raider the weapon is aimed at, so the weapon must aim.
    const aims =
      attack.delivery.kind !== 'pulse' &&
      !(attack.delivery.kind === 'cone' && attack.delivery.fixed === true);
    if (!aims) report(`${path}.focus`, 'needs a weapon that aims at a raider');
    if (!(stepPermille >= 1)) report(`${path}.focus.stepPermille`, 'must be at least 1');
    if (!(maxPermille > 1000)) report(`${path}.focus.maxPermille`, 'must be more than 1000');
  }
}

function checkTrap(path: string, trap: TrapDef, data: GameData, report: Report): void {
  if (trap.triggerRadiusMilli < 1) report(`${path}.triggerRadiusMilli`, 'must be at least 1');
  if (trap.radiusMilli < 1) report(`${path}.radiusMilli`, 'must be at least 1');
  if (trap.effect.kind === 'launch' && trap.effect.push < 1) {
    report(`${path}.effect.push`, 'must be at least 1');
  }
  if (trap.effect.kind === 'vortex' && trap.effect.holdMs < DATA_TICK_MS) {
    report(`${path}.effect.holdMs`, `must be at least ${DATA_TICK_MS}`);
  }
  if (trap.effect.kind === 'phantoms') {
    const { unitType, count, lifeMs } = trap.effect;
    const unit = data.units.find((entry) => entry.id === unitType);
    // A phantom guards the island, so it must be able to fight.
    if (unit?.slot !== 'army' || unit.attack === undefined) {
      report(`${path}.effect.unitType`, `"${unitType}" is not a unit of the army with an attack`);
    }
    if (!(count >= 1)) report(`${path}.effect.count`, 'must be at least 1');
    if (!(lifeMs >= DATA_TICK_MS)) {
      report(`${path}.effect.lifeMs`, `must be at least ${DATA_TICK_MS}`);
    }
  }
  checkAmounts(`${path}.rearmCost`, trap.rearmCost, report);
}

function checkTraits(path: string, traits: readonly UnitTrait[], report: Report): void {
  const seen = new Set<string>();
  traits.forEach((trait, i) => {
    const at = `${path}[${i}]`;
    if (seen.has(trait.kind)) report(at, `"${trait.kind}" appears more than once`);
    seen.add(trait.kind);
    if (trait.kind === 'knockbackResist' && trait.permille > 1000) {
      report(`${at}.permille`, 'must not be more than 1000');
    }
    // A leap or a blink takes one tick at least.
    if (trait.kind === 'leapsWalls' && !(trait.leapMs >= DATA_TICK_MS)) {
      report(`${at}.leapMs`, `must be at least one tick (${DATA_TICK_MS} ms)`);
    }
    if (trait.kind === 'blinksThroughWalls' && !(trait.blinkMs >= DATA_TICK_MS)) {
      report(`${at}.blinkMs`, `must be at least one tick (${DATA_TICK_MS} ms)`);
    }
    if (trait.kind === 'chargesBlows') {
      if (!(trait.perTilePermille >= 1)) report(`${at}.perTilePermille`, 'must be at least 1');
      if (!(trait.maxPermille >= 1)) report(`${at}.maxPermille`, 'must be at least 1');
    }
    if (trait.kind === 'carriesSquad' && !(trait.capacity >= 1)) {
      report(`${at}.capacity`, 'must be at least 1');
    }
    if (trait.kind === 'mendsAllies') {
      if (!(trait.rangeMilli >= 1)) report(`${at}.rangeMilli`, 'must be at least 1');
      if (!(trait.radiusMilli >= 1)) report(`${at}.radiusMilli`, 'must be at least 1');
      if (!(trait.cooldownMs >= DATA_TICK_MS)) {
        report(`${at}.cooldownMs`, `must be at least one tick (${DATA_TICK_MS} ms)`);
      }
      if (!(trait.windupMs <= trait.cooldownMs)) {
        report(`${at}.windupMs`, 'must not be longer than cooldownMs');
      }
    }
  });
  // One way over a wall is enough, and two would have to be told apart.
  const ways = ['leapsWalls', 'blinksThroughWalls', 'walksThroughWalls'].filter((kind) =>
    seen.has(kind),
  );
  if (ways.length > 1) report(path, `has more than one way past a wall: ${ways.join(', ')}`);
}

function checkAbility(path: string, ability: AbilityDef, report: Report): void {
  if (ability.name === '') report(`${path}.name`, 'must not be empty');
  if (!ID_PATTERN.test(ability.behaviour)) {
    report(`${path}.behaviour`, 'must name a simulation rule in lower camel case');
  }
  checkAmounts(`${path}.cost`, ability.cost, report);
}

function checkRules(data: GameData, report: Report): void {
  const { island, raid, sigils, loot, rebuild, match, physics, starfall } = data.rules;
  if (physics.gravityMilliPerSec2 < 1) {
    report('rules.physics.gravityMilliPerSec2', 'must be at least 1');
  }
  if (physics.knockUpPermille < 1) report('rules.physics.knockUpPermille', 'must be at least 1');
  if (!Number.isSafeInteger(physics.shotMass) || physics.shotMass < 1) {
    report('rules.physics.shotMass', 'must be a whole number, at least 1');
  }
  if (physics.rimFallMs < DATA_TICK_MS)
    report('rules.physics.rimFallMs', 'must be at least one tick');
  if (physics.toppleMs < DATA_TICK_MS) {
    report('rules.physics.toppleMs', 'must be at least one tick');
  }
  if (data.rules.paragon.reviveMs < DATA_TICK_MS) {
    report('rules.paragon.reviveMs', 'must be at least one tick');
  }
  if (data.rules.renown.builtUpPermille > 1000) {
    report('rules.renown.builtUpPermille', 'must not be more than 1000');
  }
  if (island.sizeTiles < 1) report('rules.island.sizeTiles', 'must be at least 1');
  if (island.rimRadiusMilli * 2 > island.sizeTiles * 1000) {
    report('rules.island.rimRadiusMilli', 'the rim must fit inside the island square');
  }
  if (island.buildRadiusMilli >= island.rimRadiusMilli) {
    report('rules.island.buildRadiusMilli', 'must leave room for the landing ring');
  }
  if (raid.cometFallMs < DATA_TICK_MS)
    report('rules.raid.cometFallMs', 'must be at least one tick');
  if (raid.assaultMs < DATA_TICK_MS) report('rules.raid.assaultMs', 'must be at least one tick');
  if (raid.survivorHealMs < DATA_TICK_MS) {
    report('rules.raid.survivorHealMs', 'must be at least one tick');
  }
  if (raid.engageMilli < 1) report('rules.raid.engageMilli', 'must be at least 1');
  if (raid.sallyMilli < 1) report('rules.raid.sallyMilli', 'must be at least 1');
  if (sigils.breachPermille < 1 || sigils.breachPermille > 1000) {
    report('rules.sigils.breachPermille', 'must be between 1 and 1000');
  }
  for (const key of ['skystonePermille', 'aetherPermille', 'starshardsPermille'] as const) {
    if (loot[key] > 1000) report(`rules.loot.${key}`, 'must not be more than 1000');
  }
  if (rebuild.minMs > rebuild.maxMs) report('rules.rebuild.minMs', 'must not be more than maxMs');
  if (rebuild.minMs < DATA_TICK_MS) report('rules.rebuild.minMs', 'must be at least one tick');
  if (starfall.timersPermille < 1 || starfall.timersPermille > 1000) {
    report('rules.starfall.timersPermille', 'must be between 1 and 1000');
  }
  for (const length of ['standard', 'quick'] as const) {
    if (match[length].openWarMs < DATA_TICK_MS) {
      report(`rules.match.${length}.openWarMs`, 'must be at least one tick');
    }
  }
}

function checkAscension(data: GameData, report: Report): void {
  if (data.ascension.length !== MAX_TIER) {
    report('ascension', `must hold ${MAX_TIER} tiers`);
  }
  data.ascension.forEach((tier, i) => {
    const path = `ascension[${i}]`;
    if (tier.tier !== i + 1) report(`${path}.tier`, `must be ${i + 1}, the tiers go in order`);
    if (tier.wisps < 1) report(`${path}.wisps`, 'must be at least 1');
    checkAmounts(`${path}.ascendCost`, tier.ascendCost, report);
    const previous = data.ascension[i - 1];
    if (previous !== undefined) {
      if (tier.armyCapacity < previous.armyCapacity) {
        report(`${path}.armyCapacity`, 'must not shrink from the tier before');
      }
      if (tier.structureLimit < previous.structureLimit) {
        report(`${path}.structureLimit`, 'must not shrink from the tier before');
      }
    }
  });
}
