/**
 * What the interface shows, gathered from the world once per tick.
 */
import type { DataIndex } from '@shattersky/data';
import { TICK_RATE, type RaidEndReason, type Sigil, type WorldView } from '@shattersky/protocol';
import { DEFENDER, LOCAL_PLAYER } from '../game/session.ts';

export interface SquadButton {
  readonly unitType: string;
  readonly name: string;
  readonly role: string;
  readonly count: number;
}

export interface HudModel {
  readonly backend: string;
  readonly tick: number;
  readonly checksum: number;
  /** Null while the check runs. True when this machine matches the reference run. */
  readonly selfCheck: boolean | null;
  readonly framesPerSecond: number;
  readonly phase: 'scout' | 'assault' | 'ended';
  readonly secondsLeft: number;
  readonly destroyed: number;
  readonly destructible: number;
  readonly sigils: readonly Sigil[];
  readonly endReason: RaidEndReason | null;
  readonly renown: number;
  readonly squads: readonly SquadButton[];
  readonly selected: string | null;
  readonly autoplay: boolean;
  readonly units: number;
  readonly log: readonly string[];
}

export interface HudExtras {
  readonly backend: string;
  readonly checksum: number;
  readonly selfCheck: boolean | null;
  readonly framesPerSecond: number;
  readonly selected: string | null;
  readonly autoplay: boolean;
  readonly log: readonly string[];
}

export function buildHudModel(world: WorldView, data: DataIndex, extras: HudExtras): HudModel {
  const raid = world.raids[0];
  const player = world.players[LOCAL_PLAYER];
  const ticksLeft = raid?.phaseEndsTick == null ? 0 : Math.max(0, raid.phaseEndsTick - world.tick);
  return {
    ...extras,
    tick: world.tick,
    phase: raid?.phase ?? 'ended',
    secondsLeft: Math.ceil(ticksLeft / TICK_RATE),
    destroyed: raid?.destroyed ?? 0,
    destructible: raid?.destructible ?? 0,
    sigils: raid?.sigils ?? [],
    endReason: raid?.endReason ?? null,
    renown: player?.renown ?? 0,
    squads: (player?.squads ?? []).map((stock) => {
      const def = data.unit(stock.unitType);
      return {
        unitType: stock.unitType,
        name: def?.name ?? stock.unitType,
        role: def?.role ?? '',
        count: stock.count,
      };
    }),
    units: world.units.filter((unit) => unit.island === DEFENDER).length,
  };
}
