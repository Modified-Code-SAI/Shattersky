/**
 * Shattersky 2.0: Top-center chamfered obsidian & brushed-brass Boss Titan health bar.
 *
 * Displays Boss name & title, HP fill bar with visible 70% & 35% phase notch dividers,
 * Phase Roman numeral (I / II / III), pulsing gold `WEAK POINT EXPOSED` punish badge,
 * and colorblind-safe geometric telegraph alert tags.
 */
import { bossTitanById, type BossTelegraphKind } from '@shattersky/data';
import { TICK_MS, type BossTitanView } from '@shattersky/protocol';
import { memo } from 'preact/compat';
import { amount, roman } from './format.ts';
import type { BossHudModel } from './model.ts';
import { Portrait } from './Portrait.tsx';

export interface TelegraphBadgeInfo {
  readonly shape: string;
  readonly label: string;
  readonly counter: string;
}

const TELEGRAPH_INFO: Record<BossTelegraphKind, TelegraphBadgeInfo> = {
  hexSlam: { shape: '⬡', label: 'Hex Slam', counter: 'Move clear of impact hex' },
  lineSweep: { shape: '▸▸', label: 'Line Sweep', counter: 'Flank outside beam lane' },
  ringNova: { shape: '◎', label: 'Ring Nova', counter: 'Heal or disperse squads' },
  meteorSalvo: { shape: '✦', label: 'Meteor Salvo', counter: 'Spread out from drop zones' },
};

/** Returns a colorblind-safe geometric shape emblem and concise label for a boss telegraph. */
export function telegraphBadgeInfo(kind: BossTelegraphKind): TelegraphBadgeInfo {
  return TELEGRAPH_INFO[kind];
}

/** Clamped 0..100 health percentage for the boss fill track. */
export function bossHpPercent(hp: number, maxHp: number): number {
  if (!Number.isFinite(hp) || !Number.isFinite(maxHp) || maxHp <= 0) return 0;
  return Math.max(0, Math.min(100, (hp / maxHp) * 100));
}

function isBossHudModel(value: BossHudModel | BossTitanView): value is BossHudModel {
  return 'weakPointOpen' in value && 'name' in value;
}

/**
 * Normalizes either a raw simulation `BossTitanView` or a prebuilt `BossHudModel`
 * into a complete `BossHudModel` enriched with `@shattersky/data` boss definitions.
 */
export function resolveBossHud(boss: BossHudModel | BossTitanView, tick?: number): BossHudModel {
  const def = bossTitanById(boss.bossId);
  const phase2Pct = Math.round(def.phase2ThresholdPermille / 10);
  const phase3Pct = Math.round(def.phase3ThresholdPermille / 10);

  if (isBossHudModel(boss)) {
    const phaseAttack = def.phaseAttacks[boss.phase - 1];
    return {
      ...boss,
      phase2ThresholdPct: boss.phase2ThresholdPct ?? phase2Pct,
      phase3ThresholdPct: boss.phase3ThresholdPct ?? phase3Pct,
      accentHex: boss.accentHex ?? def.accentHex,
      telegraphName:
        boss.telegraphName ??
        (boss.telegraphKind === null
          ? null
          : phaseAttack?.kind === boss.telegraphKind
            ? phaseAttack.name
            : telegraphBadgeInfo(boss.telegraphKind).label),
    };
  }

  const telegraph = boss.telegraph;
  let telegraphProgress: number | undefined;
  if (telegraph !== null && tick !== undefined) {
    const span = Math.max(1, telegraph.impactTick - telegraph.startTick);
    telegraphProgress = Math.max(0, Math.min(1, (tick - telegraph.startTick) / span));
  }
  const weakPointSecondsLeft =
    boss.weakPointExposed && tick !== undefined
      ? Math.max(0, Math.ceil(((boss.weakPointEndsTick - tick) * TICK_MS) / 1000))
      : undefined;
  const phaseAttack = def.phaseAttacks[boss.phase - 1];
  const telegraphName =
    telegraph === null
      ? null
      : phaseAttack?.kind === telegraph.kind
        ? phaseAttack.name
        : telegraphBadgeInfo(telegraph.kind).label;

  return {
    id: boss.id,
    bossId: boss.bossId,
    name: def.name,
    title: def.title,
    hp: Math.max(0, boss.hp),
    maxHp: Math.max(1, boss.maxHp),
    phase: boss.phase,
    phase2ThresholdPct: phase2Pct,
    phase3ThresholdPct: phase3Pct,
    weakPointOpen: boss.weakPointExposed,
    ...(weakPointSecondsLeft === undefined ? {} : { weakPointSecondsLeft }),
    telegraphKind: telegraph?.kind ?? null,
    telegraphName,
    ...(telegraphProgress === undefined ? {} : { telegraphProgress }),
    accentHex: def.accentHex,
    defeated: boss.defeated,
  };
}

export const BossBar = memo(function BossBar({
  boss,
  tick,
}: {
  boss: BossHudModel | BossTitanView | null | undefined;
  tick?: number;
}) {
  if (boss === null || boss === undefined) return null;
  const resolved = resolveBossHud(boss, tick);
  if (resolved.defeated === true || resolved.hp <= 0) return null;

  const pct = bossHpPercent(resolved.hp, resolved.maxHp);
  const p2 = resolved.phase2ThresholdPct ?? 70;
  const p3 = resolved.phase3ThresholdPct ?? 35;
  const telegraphInfo =
    resolved.telegraphKind === null ? null : telegraphBadgeInfo(resolved.telegraphKind);
  const telegraphFill =
    resolved.telegraphProgress === undefined
      ? 100
      : Math.max(6, Math.min(100, Math.round(resolved.telegraphProgress * 100)));

  return (
    <section
      class={`panel boss-bar phase-${resolved.phase}${resolved.weakPointOpen ? ' weak-open' : ''}`}
      aria-label={`Boss Titan: ${resolved.name}, ${resolved.title}`}
      data-testid="boss-bar"
      data-boss={resolved.bossId}
      data-phase={resolved.phase}
      style={{ '--boss-accent': resolved.accentHex ?? '#e8c070' }}
    >
      <div class="boss-bar-head">
        <span class="boss-bar-crest" aria-hidden="true">
          <Portrait id={resolved.bossId} />
        </span>
        <span class="boss-phase-badge" data-testid="boss-phase" title={`Phase ${resolved.phase}`}>
          Phase {roman(resolved.phase)}
        </span>
        <div class="boss-identity">
          <strong class="boss-name" data-testid="boss-name">
            {resolved.name}
          </strong>
          <span class="boss-title" data-testid="boss-title">
            {resolved.title}
          </span>
        </div>
        <span class="boss-hp-readout" data-testid="boss-hp">
          {amount(resolved.hp)} / {amount(resolved.maxHp)}
        </span>
      </div>

      <div
        class="boss-hp-track"
        role="progressbar"
        aria-label={`${resolved.name} hit points`}
        aria-valuenow={resolved.hp}
        aria-valuemin={0}
        aria-valuemax={resolved.maxHp}
      >
        <span
          class="boss-hp-fill"
          style={{ width: `${pct.toFixed(1)}%` }}
          data-testid="boss-hp-fill"
        />
        <span
          class={`boss-notch${pct <= p2 ? ' crossed' : ''}`}
          style={{ left: `${p2}%` }}
          aria-hidden="true"
          data-testid="boss-notch-70"
          title={`Phase II threshold (${p2}%)`}
        />
        <span
          class={`boss-notch${pct <= p3 ? ' crossed' : ''}`}
          style={{ left: `${p3}%` }}
          aria-hidden="true"
          data-testid="boss-notch-35"
          title={`Phase III threshold (${p3}%)`}
        />
      </div>

      {resolved.weakPointOpen || telegraphInfo !== null ? (
        <div class="boss-alerts">
          {resolved.weakPointOpen ? (
            <span class="boss-weak-badge" role="status" data-testid="boss-weak-point">
              <span aria-hidden="true">◆</span> WEAK POINT EXPOSED · 1.5× DMG
              {resolved.weakPointSecondsLeft !== undefined && resolved.weakPointSecondsLeft > 0
                ? ` · ${resolved.weakPointSecondsLeft}s`
                : ''}
            </span>
          ) : null}
          {telegraphInfo !== null && resolved.telegraphKind !== null ? (
            <span
              class={`boss-telegraph-tag kind-${resolved.telegraphKind}`}
              role="status"
              data-testid="boss-telegraph"
              data-kind={resolved.telegraphKind}
              title={telegraphInfo.counter}
            >
              <span class="telegraph-shape" aria-hidden="true">
                {telegraphInfo.shape}
              </span>
              <span class="telegraph-label">{resolved.telegraphName ?? telegraphInfo.label}</span>
              <span class="telegraph-counter">· {telegraphInfo.counter}</span>
              {resolved.telegraphProgress !== undefined ? (
                <span class="telegraph-meter" aria-hidden="true">
                  <span style={{ width: `${telegraphFill}%` }} />
                </span>
              ) : null}
            </span>
          ) : null}
        </div>
      ) : null}
    </section>
  );
});
