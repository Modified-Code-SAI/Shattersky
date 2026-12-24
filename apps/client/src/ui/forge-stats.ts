/**
 * Pure stat-comparison & next-rank delta helpers for the War-Forge Arsenal.
 * Reads exact unit & invocation progression curves directly from `@shattersky/data`
 * so upgrade cards show real HP/DPS/Heal/Spell gains with zero hardcoded strings.
 */
import type { InvocationDef, UnitDef } from '@shattersky/data';

function roundTenth(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Formats a unit's stats at 1-based `rank`. */
export function unitRankStats(unit: UnitDef, rank: number): string {
  const idx = Math.max(0, Math.min(unit.levels.length - 1, rank - 1));
  const lvl = unit.levels[idx];
  if (lvl === undefined) return '';
  if (unit.attack !== undefined && lvl.damage > 0) {
    const dps = Math.round((lvl.damage * 1000) / Math.max(1, unit.attack.cooldownMs));
    return `${lvl.hp} HP · ${dps} DPS`;
  }
  if (lvl.heal !== undefined && lvl.heal > 0) {
    return `${lvl.hp} HP · ${lvl.heal} Heal`;
  }
  return `${lvl.hp} HP`;
}

/** Returns concrete positive delta chips gained by forging `unit` from `rank` to `nextRank`. */
export function unitDeltaChips(unit: UnitDef, rank: number, nextRank: number): string[] {
  const cur = unit.levels[Math.max(0, Math.min(unit.levels.length - 1, rank - 1))];
  const next = unit.levels[Math.max(0, Math.min(unit.levels.length - 1, nextRank - 1))];
  if (cur === undefined || next === undefined || nextRank <= rank) return [];
  const chips: string[] = [];
  const hpGain = next.hp - cur.hp;
  if (hpGain > 0) chips.push(`+${hpGain} HP`);
  if (unit.attack !== undefined && next.damage > cur.damage) {
    const curDps = Math.round((cur.damage * 1000) / Math.max(1, unit.attack.cooldownMs));
    const nextDps = Math.round((next.damage * 1000) / Math.max(1, unit.attack.cooldownMs));
    if (nextDps > curDps) chips.push(`+${nextDps - curDps} DPS`);
    else chips.push(`+${next.damage - cur.damage} DMG`);
  }
  if (next.heal !== undefined && cur.heal !== undefined && next.heal > cur.heal) {
    chips.push(`+${next.heal - cur.heal} Heal`);
  }
  chips.push('+35 PWR');
  return chips;
}

interface ResolvedInvocationRank {
  readonly params: Readonly<Record<string, number>>;
  readonly radiusMilli: number | undefined;
  readonly durationMs: number | undefined;
}

function resolveInvocationRank(inv: InvocationDef, rank: number): ResolvedInvocationRank {
  if (rank <= 1 || inv.upgrades === undefined || inv.upgrades.length === 0) {
    return {
      params: inv.params,
      radiusMilli: inv.radiusMilli,
      durationMs: inv.durationMs,
    };
  }
  const idx = Math.max(0, Math.min(inv.upgrades.length - 1, rank - 2));
  const up = inv.upgrades[idx];
  if (up === undefined) {
    return {
      params: inv.params,
      radiusMilli: inv.radiusMilli,
      durationMs: inv.durationMs,
    };
  }
  return {
    params: { ...inv.params, ...up.params },
    radiusMilli: up.radiusMilli ?? inv.radiusMilli,
    durationMs: up.durationMs ?? inv.durationMs,
  };
}

/** Formats an Invocation's live spell numbers at 1-based `rank`. */
export function invocationRankStats(inv: InvocationDef, rank: number): string {
  const resolved = resolveInvocationRank(inv, rank);
  const parts: string[] = [];
  const p = resolved.params;
  if (typeof p.damage === 'number' && p.damage > 0) parts.push(`${p.damage} DMG`);
  if (typeof p.healPerSecond === 'number' && p.healPerSecond > 0) {
    parts.push(`${p.healPerSecond} HP/s Heal`);
  }
  if (typeof p.sharePermille === 'number' && p.sharePermille > 0) {
    parts.push(`${Math.round(p.sharePermille / 10)}% Building HP`);
  }
  if (typeof p.wallSharePermille === 'number' && p.wallSharePermille > 0) {
    parts.push(`${Math.round(p.wallSharePermille / 10)}% Wall HP`);
  }
  if (typeof p.speedPermille === 'number' && p.speedPermille > 1000) {
    parts.push(`+${Math.round((p.speedPermille - 1000) / 10)}% Speed`);
  }
  if (typeof p.damagePermille === 'number' && p.damagePermille > 1000) {
    parts.push(`+${Math.round((p.damagePermille - 1000) / 10)}% DMG`);
  }
  if (typeof p.attackSpeedPermille === 'number' && p.attackSpeedPermille > 1000) {
    parts.push(`+${Math.round((p.attackSpeedPermille - 1000) / 10)}% Atk Spd`);
  }
  if (typeof p.push === 'number' && p.push > 0) {
    parts.push(`${Math.round(p.push / 1000)} Wind Force`);
  }
  if (typeof p.stunMs === 'number' && p.stunMs > 0) {
    parts.push(`${roundTenth(p.stunMs / 1000)}s Stun`);
  }
  if (resolved.radiusMilli !== undefined && resolved.radiusMilli > 0) {
    parts.push(`${roundTenth(resolved.radiusMilli / 1000)}t Radius`);
  }
  if (resolved.durationMs !== undefined && resolved.durationMs > 0) {
    parts.push(`${roundTenth(resolved.durationMs / 1000)}s`);
  }
  return parts.length > 0 ? parts.join(' · ') : `Tier ${inv.unlockTier} Spell Power`;
}

/** Returns concrete positive delta chips gained by forging `inv` from `rank` to `nextRank`. */
export function invocationDeltaChips(inv: InvocationDef, rank: number, nextRank: number): string[] {
  if (nextRank <= rank) return [];
  const cur = resolveInvocationRank(inv, rank);
  const next = resolveInvocationRank(inv, nextRank);
  const chips: string[] = [];

  const checkParam = (
    key: string,
    label: string,
    scale: 'raw' | 'permille' | 'kilo' = 'raw',
  ): void => {
    const a = cur.params[key];
    const b = next.params[key];
    if (typeof a === 'number' && typeof b === 'number' && b > a) {
      if (scale === 'permille') chips.push(`+${Math.round((b - a) / 10)}% ${label}`);
      else if (scale === 'kilo') chips.push(`+${Math.round((b - a) / 1000)} ${label}`);
      else chips.push(`+${b - a} ${label}`);
    }
  };
  checkParam('damage', 'DMG');
  checkParam('healPerSecond', 'HP/s Heal');
  checkParam('sharePermille', 'Shatter', 'permille');
  checkParam('wallSharePermille', 'Wall Shatter', 'permille');
  checkParam('speedPermille', 'Speed', 'permille');
  checkParam('damagePermille', 'DMG', 'permille');
  checkParam('attackSpeedPermille', 'Atk Spd', 'permille');
  checkParam('push', 'Wind Force', 'kilo');
  if (
    typeof cur.params.stunMs === 'number' &&
    typeof next.params.stunMs === 'number' &&
    next.params.stunMs > cur.params.stunMs
  ) {
    chips.push(`+${roundTenth((next.params.stunMs - cur.params.stunMs) / 1000)}s Stun`);
  }

  if (
    cur.radiusMilli !== undefined &&
    next.radiusMilli !== undefined &&
    next.radiusMilli > cur.radiusMilli
  ) {
    chips.push(`+${roundTenth((next.radiusMilli - cur.radiusMilli) / 1000)}t Radius`);
  }
  if (
    cur.durationMs !== undefined &&
    next.durationMs !== undefined &&
    next.durationMs > cur.durationMs
  ) {
    chips.push(`+${roundTenth((next.durationMs - cur.durationMs) / 1000)}s`);
  }
  chips.push('+35 PWR');
  return chips;
}
