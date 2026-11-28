/**
 * How each attack that is a cone looks: a breath, a wind or a burst that
 * fans out over the ground it strikes. The names are the `visual` of the
 * attack's delivery in the game data.
 */
import type { FanLook } from './strokes.ts';

export const FAN_LOOKS: Readonly<Record<string, FanLook>> = {
  // The Skywhale's breath: a heavy roll of cold storm mist with sparks of storm light in it.
  whaleBreath: {
    colour: 0xcfe2ff,
    puffs: 16,
    alpha: 0.3,
    spread: 1.2,
    life: 0.5,
    flecks: 10,
    fleckColour: 0xbfd0ff,
    wash: 1.6,
  },
  // The Gale Horn's wind: pale dust blown flat and fast. It harms nobody, so it lights nothing.
  galeWind: {
    colour: 0xe6dfcc,
    puffs: 16,
    alpha: 0.26,
    spread: 1.1,
    life: 0.4,
    flecks: 0,
    fleckColour: 0xffffff,
    wash: 0,
  },
  // The Shard Scatterer's burst: a spray of bright shards with barely any dust.
  shardBurst: {
    colour: 0xbfeaff,
    puffs: 4,
    alpha: 0.3,
    spread: 0.8,
    life: 0.3,
    flecks: 22,
    fleckColour: 0x9ff0ff,
    wash: 1.2,
  },
};

/** A cone whose name is not known yet still shows where it struck. */
export const DEFAULT_FAN: FanLook = {
  colour: 0xd9d2c0,
  puffs: 10,
  alpha: 0.3,
  spread: 1.1,
  life: 0.45,
  flecks: 6,
  fleckColour: 0xfff0c8,
  wash: 1,
};
