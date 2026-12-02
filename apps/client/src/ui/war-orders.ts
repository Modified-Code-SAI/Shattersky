/**
 * Live Tactical War Orders presentation & dramatic warlike battle banners.
 *
 * Pure formatting and event-to-callout helpers, kept separate from Preact so
 * they can be tested directly without a browser.
 */
import type { DataIndex } from '@shattersky/data';
import type {
  ResourcesView,
  SimEvent,
  WarOrderKind,
  WarOrderView,
  WorldView,
} from '@shattersky/protocol';
import { roman } from './format.ts';

export interface WarOrderModel {
  readonly serial: number;
  readonly kind: WarOrderKind;
  readonly title: string;
  readonly objective: string;
  readonly progress: number;
  readonly target: number;
  readonly ratio: number;
  readonly rewardText: string;
}

export type WarBannerTone = 'gold' | 'crimson' | 'victory' | 'order' | 'starfall';

export interface WarBannerModel {
  readonly id: number;
  readonly kicker: string;
  readonly title: string;
  readonly detail: string;
  readonly tone: WarBannerTone;
}

const ORDER_COPY: Readonly<
  Record<WarOrderKind, { readonly title: string; readonly verb: string }>
> = {
  trainSquads: { title: 'Muster for War', verb: 'Train squads' },
  claimSkyDrop: { title: 'Sky-Drop Recovery', verb: 'Claim a Sky-Drop relic' },
  fortifyWalls: { title: 'Fortify the Core', verb: 'Place walls' },
  ascendTier: { title: 'Ascendant Warden', verb: 'Ascend your Starheart' },
  firstBlood: { title: 'Shatter the Line', verb: 'Destroy enemy defenses' },
  siegeBreaker: { title: 'Siege Breaker', verb: 'Destroy enemy buildings' },
  sigilHunter: { title: 'Claim the Skies', verb: 'Earn raid Sigils' },
  ironBastion: { title: 'Iron Bastion', verb: 'Cast Warden powers or hold a raid' },
  spellMaster: { title: 'Arcane Fire', verb: 'Prepare or cast an Invocation' },
  starfallSurge: { title: 'Starfall Conqueror', verb: 'Destroy buildings in Starfall' },
};

/** Turns a resource reward into a concise badge string, e.g. "+120 Skystone · +2 Starshards". */
export function formatReward(reward: ResourcesView): string {
  const parts: string[] = [];
  if (reward.skystone > 0) parts.push(`+${reward.skystone} Skystone`);
  if (reward.aether > 0) parts.push(`+${reward.aether} Aether`);
  if (reward.starshards > 0) parts.push(`+${reward.starshards} Starshards`);
  return parts.join(' · ');
}

export function warOrderModelOf(order: WarOrderView | null | undefined): WarOrderModel | null {
  if (order === null || order === undefined) return null;
  const copy = ORDER_COPY[order.kind];
  const target = Math.max(1, order.target);
  const progress = Math.min(target, Math.max(0, order.progress));
  return {
    serial: order.serial,
    kind: order.kind,
    title: copy.title,
    objective: `${copy.verb} (${progress}/${target})`,
    progress,
    target,
    ratio: progress / target,
    rewardText: formatReward(order.reward),
  };
}

/**
 * Turns high-impact combat & match events into dramatic, serious warlike
 * callout banners. Returns null for routine events so big moments stay punchy.
 */
export function battleBannerFor(
  event: SimEvent,
  world: WorldView,
  data: DataIndex,
  localPlayer: number,
  raidStreak: number,
): Omit<WarBannerModel, 'id'> | null {
  switch (event.type) {
    case 'matchPhaseChanged':
      if (event.phase === 'openWar') {
        return {
          kicker: 'TRUCE ENDED',
          title: 'OPEN WAR',
          detail: 'Skyships cleared for launch — strike for Renown!',
          tone: 'crimson',
        };
      }
      if (event.phase === 'starfall') {
        return {
          kicker: 'FINAL PHASE',
          title: 'STARFALL — 2× RENOWN',
          detail: 'Double Renown on every Sigil & Defense · Skyships recharge twice as fast!',
          tone: 'starfall',
        };
      }
      return null;

    case 'sigilEarned': {
      const raid = world.raids.find((r) => r.id === event.raid);
      const attacking = raid?.attackers.includes(localPlayer) === true;
      const defending = raid?.defender === localPlayer;
      if (attacking) {
        if (event.sigil === 'ruin') {
          return {
            kicker: 'TOTAL VICTORY',
            title: 'TOTAL RUIN!',
            detail: '100% Stronghold annihilated — all 3 Sigils claimed!',
            tone: 'victory',
          };
        }
        if (event.sigil === 'heartfall') {
          return {
            kicker: 'CORE SHATTERED',
            title: 'HEARTFALL!',
            detail: 'Enemy Starheart destroyed — Sigil claimed!',
            tone: 'victory',
          };
        }
        return {
          kicker: 'SIGIL CLAIMED',
          title: 'FIRST BREACH!',
          detail: 'Half the enemy stronghold lies in ruins!',
          tone: 'gold',
        };
      }
      if (defending && event.sigil === 'heartfall') {
        return {
          kicker: 'ALERT',
          title: 'STARHEART FALLEN',
          detail: 'Hold the line with your Warden powers!',
          tone: 'crimson',
        };
      }
      return null;
    }

    case 'raidEnded': {
      if (event.defender === localPlayer && event.sigils.length === 0) {
        return {
          kicker: 'CLEAN DEFENSE',
          title: 'STRONGHOLD HELD!',
          detail: '0 Sigils yielded — +1 Renown earned!',
          tone: 'victory',
        };
      }
      return null;
    }

    case 'structureDestroyed': {
      const raid = world.raids.find((r) => r.island === event.island && r.phase !== 'ended');
      if (raid?.attackers.includes(localPlayer) !== true) return null;
      const def = data.structure(event.structureType);
      if (event.toppleDirection !== null) {
        return {
          kicker: 'COLLAPSE',
          title: `${(def?.name ?? 'TOWER').toUpperCase()} TOPPLED!`,
          detail: 'Crushing everything in its fall path!',
          tone: 'gold',
        };
      }
      if (raidStreak === 3 || raidStreak === 6 || raidStreak === 9) {
        return {
          kicker: 'MOMENTUM',
          title:
            raidStreak >= 6
              ? `UNSTOPPABLE — ${raidStreak} RAZED!`
              : `ONSLAUGHT — ${raidStreak} RAZED!`,
          detail: 'Enemy stronghold is crumbling under your assault!',
          tone: 'gold',
        };
      }
      return null;
    }

    case 'ascended':
      if (event.player === localPlayer) {
        return {
          kicker: 'ASCENSION',
          title: `TIER ${roman(event.tier)} REACHED!`,
          detail: 'New defenses, stronger troops, and expanded army unlocked!',
          tone: 'victory',
        };
      }
      return null;

    case 'warOrderCompleted':
      if (event.player === localPlayer) {
        return {
          kicker: `WAR ORDER #${event.serial} COMPLETE`,
          title: ORDER_COPY[event.kind].title.toUpperCase(),
          detail: `Reward claimed: ${formatReward(event.reward)}`,
          tone: 'order',
        };
      }
      return null;

    case 'skyDropLanded':
      if (event.island === localPlayer) {
        const label =
          event.kind === 'skystone'
            ? 'Skystone Meteor'
            : event.kind === 'aether'
              ? 'Aether Crystal'
              : event.kind === 'starshards'
                ? 'Starshard Comet'
                : 'Chrono Spark';
        return {
          kicker: 'SKY-DROP ON YOUR ISLAND',
          title: `${label.toUpperCase()} LANDED!`,
          detail: 'Click the glowing relic on your island before it fades!',
          tone: 'gold',
        };
      }
      return null;

    default:
      return null;
  }
}
