/**
 * What the eye sees when a power is used: a Paragon's three powers, the
 * Warden's Invocations in a raid, and the Warden's powers in defence.
 *
 * A show belongs to a rule of the simulation (the power's `behaviour` in the
 * game data), not to one power, so a new power that reuses a rule is drawn
 * without a line of code here. Its timing and its size are read from the game
 * data too: a shockwave leaves when the wind-up ends and stops at the edge of
 * the area that was hit, whatever the balance thread makes those numbers.
 *
 * Every show is built from the few strokes in `strokes.ts`, so it costs
 * particles and nothing else.
 */
import type { AbilityDef, GameData, StructureDef } from '@shattersky/data';
import { DEFAULT_FAN, FAN_LOOKS } from './fans.ts';
import type { Particles } from './particles.ts';
import { closingRing, dustCrown, fan, flash, motes, puffs, ring, sparks } from './strokes.ts';
import { DAWN, GRAVITY, HARDLIGHT, STORM, ZONE_LOOKS } from './zone-looks.ts';

/** What a show needs to know of a power, in seconds and tiles. */
export interface PowerFacts {
  /** The rule of the simulation that carries the power out. It names the show. */
  readonly behaviour: string;
  /** From the start of the cast to the moment the effect happens. */
  readonly windup: number;
  /** How far the effect reaches. 0 for a power with no area. */
  readonly radius: number;
  /** How long the effect lasts. 0 for one that is over at once. */
  readonly duration: number;
  /** How long the thing it drops takes to fall, for a power that drops one. */
  readonly fall: number;
  /** How many times its size the caster becomes. 1 for a power that does not change it. */
  readonly grows: number;
}

/** The facts of every power in the game data, by the power's id. */
export function powerFacts(data: GameData): Map<string, PowerFacts> {
  const facts = new Map<string, PowerFacts>();
  const add = (def: AbilityDef): void => {
    facts.set(def.id, {
      behaviour: def.behaviour,
      windup: (def.windupMs ?? 0) / 1000,
      radius: (def.radiusMilli ?? 0) / 1000,
      duration: (def.durationMs ?? 0) / 1000,
      fall: (def.params.fallMs ?? 0) / 1000,
      grows: (def.params.sizePermille ?? 1000) / 1000,
    });
  };
  for (const paragon of data.paragons) for (const power of paragon.powers) add(power);
  for (const invocation of data.invocations) add(invocation);
  for (const power of data.wardenPowers) add(power);
  return facts;
}

/**
 * How far each mending unit's mend reaches from the ally it tends, in tiles,
 * by the unit's type. A unit that does not mend is not in it.
 */
export function mendReaches(data: GameData): Map<string, number> {
  const reaches = new Map<string, number>();
  for (const unit of data.units) {
    for (const trait of unit.traits) {
      if (trait.kind === 'mendsAllies') reaches.set(unit.id, trait.radiusMilli / 1000);
    }
  }
  return reaches;
}

/**
 * How far each trap reaches from its middle when it goes off, in tiles, by
 * the trap's type.
 */
export function trapReaches(data: GameData): Map<string, number> {
  const reaches = new Map<string, number>();
  for (const structure of data.structures) {
    if (structure.trap !== undefined) reaches.set(structure.id, structure.trap.radiusMilli / 1000);
  }
  return reaches;
}

/**
 * How far a beam that grows on one raider has grown, as a share of the way
 * to its strongest, for the strike just made. `focus` is the count of
 * strikes in a row on the raider, that one included, as the state holds it;
 * the strike was made at the strength of those before it. 0 for a structure
 * whose weapon in its mode does not grow.
 */
export function focusShare(
  def: StructureDef | undefined,
  mode: string | null,
  focus: number,
): number {
  const weapon = def?.modes?.find((one) => one.id === mode)?.weapon ?? def?.weapon;
  const grow = weapon?.focus;
  if (grow === undefined) return 0;
  const most = grow.maxPermille - 1000;
  if (most <= 0) return 0;
  return Math.min(1, Math.max(0, ((focus - 1) * grow.stepPermille) / most));
}

/**
 * How far the wave of each structure that pulses reaches from its middle, in
 * tiles, by the structure's type. A weapon's range is counted from the
 * structure's side, so half its footprint is added.
 */
export function pulseReaches(data: GameData): Map<string, number> {
  const reaches = new Map<string, number>();
  for (const structure of data.structures) {
    const weapon = structure.weapon;
    if (weapon?.delivery.kind !== 'pulse') continue;
    const half = Math.min(structure.footprint.w, structure.footprint.h) / 2;
    reaches.set(structure.id, weapon.rangeMilli / 1000 + half);
  }
  return reaches;
}

/** One use of a power, as the show needs it. */
export interface Cast {
  readonly facts: PowerFacts;
  /** The colour of the seat that used it. */
  readonly colour: number;
  /** Where the caster stands, or the middle of the building the power is used on. */
  readonly x: number;
  readonly z: number;
  /** Where it is aimed. The same spot for a power with no aim. */
  readonly aimX: number;
  readonly aimZ: number;
  /** How wide and how tall the caster or the building is, in tiles. */
  readonly size: number;
  readonly height: number;
  /**
   * Asked at the moment a wound-up effect is due. False if the caster was
   * thrown, stunned or felled first, and then the effect is not shown, because
   * it did not happen.
   */
  readonly holds: () => boolean;
  /** The way an aimed power goes, in radians from east toward north. Null or left out for one with no aim. */
  readonly heading?: number | null;
}

/** Shows something after a wait, in seconds. */
export type Later = (wait: number, show: () => void) => void;

/** What a show is made with. */
export interface ShowTools {
  readonly particles: Particles;
  readonly later: Later;
  /**
   * Shudders the camera for something heavy that happens at a spot. `amount`
   * is how heavy, from 0 to 1. See `shake.ts`.
   */
  readonly jolt: (x: number, z: number, amount: number) => void;
}

const DUST = 0xb9a98a;
const STONE_DUST = 0xc9bfae;
/** The pale flash of struck rock. */
const STONE_FLASH = 0xffe9c8;
/** Orrin Vale's Titanform: old gold. */
const TITAN = 0xffd27a;
/** A falling star, as the shot itself is drawn. */
const STAR = 0xfff0c0;
const EMBER = 0xffb060;
/** Mending: the same soft green as the area drawn on the ground. */
const MENDING = 0xb6f08a;
/** A ward: the same pale blue as the area drawn on the ground. */
const WARD = 0x9fd0ff;
/** Thunder: white with a breath of violet. */
const THUNDER = 0xe6dcff;
/** The Invocations that lie on the ground show in the colours of their zones. */
const HYMN = ZONE_LOOKS.battleHymn?.colour ?? 0xffc27a;
const STASIS = ZONE_LOOKS.stasis?.colour ?? 0xc4ecff;
const LIGHTSTEP = ZONE_LOOKS.lightstep?.colour ?? 0xd6c8ff;
const VEIL = ZONE_LOOKS.veil?.colour ?? 0xc9c3dc;
const GUST = ZONE_LOOKS.gust?.colour ?? 0xdff3e6;
/** The warm brown-gold of heaving earth. */
const EARTH = 0xe0c08e;
/** The near white at the heart of Sol Maren's light. */
const SUNWHITE = 0xfff6e2;
/** How high above her the sun gathers in a Dawnbreak's wind-up, in tiles over her head. */
const SUN_ABOVE = 2.2;
/** A Dawnbreak's column of light reaches this high, in tiles, strung from this many lights. */
const SUNBEAM_HEIGHT = 9;
const SUNBEAM_LINKS = 12;

/** The band of a ring sits a little inside its size. This puts it on the edge of an area. */
const TO_EDGE = 1.12;
/** The marks of a Lightning Dash's line on the ground are this far apart, in tiles, and this many at most. */
const DASH_MARK_GAP = 0.55;
const DASH_MARKS = 24;
/** How high a Thunderclap's bolt starts, in tiles, and how many lights it is strung from. */
const BOLT_HEIGHT = 10;
const BOLT_LINKS = 30;

/**
 * Starts the show for a power that was just used. Returns false if the power's
 * rule has no show of its own, so the caller can fall back on a plain ring.
 */
export function showPower(tools: ShowTools, cast: Cast, busy: boolean): boolean {
  const { particles, later } = tools;
  const { facts, x, z } = cast;
  switch (facts.behaviour) {
    case 'boulderHurl':
      // He heaves the rock up: dust at his feet, and grit flying as it leaves
      // his hands. The rock itself is a shot, and its landing has its own show.
      puffs(particles, x, 0.1, z, 4, 0.5, DUST, 0.5);
      later(facts.windup, () => {
        if (!cast.holds()) return;
        sparks(particles, x, cast.height, z, 6, STONE_FLASH, 2.6, 0.08);
        puffs(particles, x, cast.height * 0.8, z, 2, 0.45, STONE_DUST, 0.4);
      });
      return true;

    case 'groundSlam': {
      const reach = Math.max(1, facts.radius);
      // The ground draws breath: a ring closes on him while he winds up.
      closingRing(particles, x, z, reach * 0.7, STONE_FLASH, Math.max(0.2, facts.windup));
      later(facts.windup, () => {
        if (!cast.holds()) return;
        shockwave(tools, x, z, reach, busy);
      });
      return true;
    }

    case 'titanform': {
      const around = Math.max(0.6, cast.size);
      // What he becomes: so many times as wide and as tall.
      const grown = Math.max(1, facts.grows);
      // Gold gathers round him and climbs for as long as the change takes.
      closingRing(particles, x, z, around * 2.4, TITAN, Math.max(0.2, facts.windup));
      for (let wait = 0; wait < facts.windup; wait += 0.2) {
        later(wait, () => {
          if (cast.holds()) motes(particles, x, z, around * 1.4, 5, TITAN, cast.height, 0.6);
        });
      }
      later(facts.windup, () => {
        if (!cast.holds()) return;
        // And bursts off him as he stands up: a glow about his head as big as
        // he now is, a ring thrown out from his feet, and sparks from his shoulders.
        const tall = cast.height * grown;
        flash(particles, x, tall, z, around * grown * 1.7, TITAN, 4, 0.35);
        ring(particles, x, z, around * grown * 2.2, TITAN, 0.6);
        if (!busy) sparks(particles, x, tall * 0.8, z, 16, TITAN, 4.5, 0.14);
        puffs(particles, x, 0.15, z, 6, 0.6 * grown, DUST, 0.5);
        tools.jolt(x, z, 0.55);
      });
      return true;
    }

    case 'lightningDash': {
      // She gathers herself: sparks crawl over her, the grass at her feet is
      // lit, and a faint line runs out over the ground to where she aims. The
      // dash itself is drawn when she goes (`paragonDashed`).
      const wind = Math.max(0.1, facts.windup);
      closingRing(particles, x, z, 1.2, STORM, wind);
      crackle(particles, x, cast.height, z, busy ? 3 : 6);
      later(wind * 0.5, () => {
        if (cast.holds()) crackle(particles, x, cast.height, z, busy ? 2 : 5);
      });
      dashLine(particles, x, z, cast.aimX, cast.aimZ, wind + 0.12);
      return true;
    }

    case 'staticField': {
      const reach = Math.max(1, facts.radius);
      const wind = Math.max(0.1, facts.windup);
      // The air round her charges: sparks crawl over her and a glow swells at
      // her chest. Then the field bursts out to its edge with a crack, and its
      // zone goes on crackling while it holds.
      for (let wait = 0; wait < wind; wait += 0.12) {
        later(wait, () => {
          if (cast.holds()) crackle(particles, x, cast.height, z, busy ? 2 : 4);
        });
      }
      particles.light({
        x,
        y: cast.height * 0.6,
        z,
        size: 0.3,
        grow: 1.1,
        life: wind,
        colour: STORM,
        bright: 2,
        alpha: 0.6,
      });
      later(wind, () => {
        if (!cast.holds()) return;
        flash(particles, x, cast.height * 0.6, z, reach * 0.6, STORM, 4, 0.22);
        ring(particles, x, z, reach * TO_EDGE, STORM, 0.4);
        later(0.1, () => ring(particles, x, z, reach * TO_EDGE * 0.75, 0xffffff, 0.35));
        if (!busy) sparks(particles, x, cast.height * 0.6, z, 14, STORM, 5, 0.08);
      });
      return true;
    }

    case 'tempestRun': {
      const wind = Math.max(0.1, facts.windup);
      // The storm gathers in her: a ring draws in, light streams in to her
      // from all round, and sparks crawl over her. Then she is gone, and each
      // leap is drawn as she makes it (`paragonDashed`).
      closingRing(particles, x, z, 2.4, STORM, wind);
      for (let wait = 0; wait < wind; wait += 0.1) {
        later(wait, () => {
          if (!cast.holds()) return;
          crackle(particles, x, cast.height, z, busy ? 2 : 4);
          if (!busy) streamIn(particles, x, cast.height * 0.6, z, 3);
        });
      }
      later(wind, () => {
        if (cast.holds()) flash(particles, x, cast.height * 0.6, z, 2.2, STORM, 4.5, 0.2);
      });
      return true;
    }

    case 'gravityWell': {
      const reach = Math.max(1, facts.radius);
      const wind = Math.max(0.1, facts.windup);
      // Violet gathers in her hands while the ground where she aims is marked
      // by a ring closing on its middle. Then the well opens: light rushes in
      // to the middle from all round, and its edge is drawn. Its zone keeps
      // drawing motes in while it lasts.
      gripGlow(particles, x, cast.height, z, wind, busy);
      closingRing(particles, cast.aimX, cast.aimZ, reach * TO_EDGE * 1.2, GRAVITY, wind);
      later(wind, () => {
        if (!cast.holds()) return;
        particles.light({
          x: cast.aimX,
          y: 0.6,
          z: cast.aimZ,
          size: reach * 1.4,
          grow: reach * 0.2,
          life: 0.4,
          colour: GRAVITY,
          bright: 1.6,
          alpha: 0.5,
        });
        ring(particles, cast.aimX, cast.aimZ, reach * TO_EDGE, GRAVITY, 0.45);
        streamIn(particles, cast.aimX, 0.7, cast.aimZ, busy ? 6 : 16, GRAVITY, reach * 0.8);
      });
      return true;
    }

    case 'wreckageHurl': {
      // She reaches for the ruin: violet gathers in her hands through the
      // wind-up. The wreckage rising and flying is the shot's own
      // (`showPowerFired`), and its crash is its landing.
      gripGlow(particles, x, cast.height, z, Math.max(0.1, facts.windup), busy);
      return true;
    }

    case 'skyfall': {
      const reach = Math.max(1, facts.radius);
      // She pulls a boulder down out of the sky: violet gathers in her hands,
      // and the ground where it will fall is marked by a ring that closes as
      // it nears, from her cast to its landing.
      const wind = Math.max(0.1, facts.windup);
      gripGlow(particles, x, cast.height, z, wind, busy);
      closingRing(particles, cast.aimX, cast.aimZ, reach * TO_EDGE, GRAVITY, wind + facts.fall);
      ring(particles, cast.aimX, cast.aimZ, reach * 0.5, GRAVITY, 0.4);
      later(wind, () => {
        if (cast.holds()) ring(particles, cast.aimX, cast.aimZ, reach * TO_EDGE, 0xe8dcff, 0.5);
      });
      return true;
    }

    case 'hardlightWall': {
      const reach = Math.max(1, facts.radius);
      const wind = Math.max(0.1, facts.windup);
      // Gold gathers in her hands while a ring closes on the spot where the
      // wall will stand. Then it goes up: a flash at its foot all round, and
      // light running up its edge. The wall itself is the zone's, drawn while
      // it stands (`hardlight.ts`).
      gripGlow(particles, x, cast.height, z, wind, busy, DAWN);
      closingRing(particles, cast.aimX, cast.aimZ, reach * TO_EDGE * 1.15, HARDLIGHT, wind);
      later(wind, () => {
        if (!cast.holds()) return;
        ring(particles, cast.aimX, cast.aimZ, reach * TO_EDGE, SUNWHITE, 0.35);
        risingEdge(particles, cast.aimX, cast.aimZ, reach, busy ? 10 : 24, HARDLIGHT);
        flash(particles, x, cast.height * 0.6, z, 0.9, DAWN, 3, 0.18);
      });
      return true;
    }

    case 'radiance': {
      const reach = Math.max(1, facts.radius);
      const wind = Math.max(0.1, facts.windup);
      // Light gathers at her heart and the air round her draws in. Then it
      // pulses out: a burst of warm light from her, a ring to the edge of all
      // it heals and a paler one after it, and the ground lit gold for a
      // moment. Those it heals are shown by its mend (`unitMended`).
      closingRing(particles, x, z, 1.6, DAWN, wind);
      particles.light({
        x,
        y: cast.height * 0.6,
        z,
        size: 0.3,
        grow: 1.2,
        life: wind,
        colour: DAWN,
        bright: 2.4,
        alpha: 0.7,
      });
      if (!busy) streamIn(particles, x, cast.height * 0.6, z, 8, DAWN, 1.3);
      later(wind, () => {
        if (!cast.holds()) return;
        flash(particles, x, cast.height * 0.6, z, 2.4, DAWN, 4, 0.3);
        ring(particles, x, z, reach * TO_EDGE, DAWN, 0.55);
        later(0.12, () => ring(particles, x, z, reach * TO_EDGE * 0.8, SUNWHITE, 0.45));
        particles.light({
          x,
          y: 0.1,
          z,
          size: reach * 0.6,
          grow: reach * 1.9,
          life: 0.7,
          colour: DAWN,
          bright: 1.3,
          alpha: 0.35,
          flat: true,
        });
        if (!busy) motes(particles, x, z, reach * 0.8, 10, DAWN, 0.8);
      });
      return true;
    }

    case 'dawnbreak': {
      const reach = Math.max(1, facts.radius);
      const wind = Math.max(0.1, facts.windup);
      const sunY = cast.height + SUN_ABOVE;
      // A sun gathers over her head while a ring closes on her, out at the
      // edge of the dawn. Then the dawn breaks: a column of light comes down
      // on her, a burst of warm light rolls out to the edge, and the ground is
      // lit. Its zone goes on lifting motes of morning light while it lasts.
      particles.light({
        x,
        y: sunY,
        z,
        size: 0.3,
        grow: 1.6,
        life: wind,
        colour: DAWN,
        bright: 3,
        alpha: 0.8,
      });
      closingRing(particles, x, z, reach * TO_EDGE * 1.1, DAWN, wind);
      for (let wait = 0; wait < wind; wait += 0.15) {
        later(wait, () => {
          if (cast.holds() && !busy) streamIn(particles, x, sunY, z, 4, DAWN, 1.6);
        });
      }
      later(wind, () => {
        if (!cast.holds()) return;
        sunbeam(particles, x, z, busy);
        flash(particles, x, cast.height * 0.7, z, reach * 0.5, DAWN, 3, 0.35);
        ring(particles, x, z, reach * TO_EDGE, DAWN, 0.7);
        later(0.15, () => ring(particles, x, z, reach * TO_EDGE * 0.7, SUNWHITE, 0.5));
        particles.light({
          x,
          y: 0.1,
          z,
          size: reach * 0.5,
          grow: reach * 2.1,
          life: 0.9,
          colour: DAWN,
          bright: 1.2,
          alpha: 0.4,
          flat: true,
        });
        if (!busy) sparks(particles, x, cast.height, z, 12, SUNWHITE, 3.5, 0.1);
      });
      return true;
    }

    case 'starstrike': {
      const reach = Math.max(1, facts.radius);
      // The ground is marked where the star will fall, and the mark closes as it nears.
      closingRing(particles, cast.aimX, cast.aimZ, reach * TO_EDGE, cast.colour, facts.fall);
      ring(particles, cast.aimX, cast.aimZ, reach * 0.5, STAR, 0.3);
      return true;
    }

    case 'mendingLight': {
      const reach = Math.max(1, facts.radius);
      // Light wells up where it is cast, and motes keep rising while it lasts.
      particles.light({
        x: cast.aimX,
        y: 0.5,
        z: cast.aimZ,
        size: reach * 0.3,
        grow: reach * 0.9,
        life: 0.7,
        colour: MENDING,
        bright: 1.4,
        alpha: 0.5,
      });
      ring(particles, cast.aimX, cast.aimZ, reach * TO_EDGE, MENDING, 0.6);
      steadily(later, facts.duration, 0.3, () =>
        motes(particles, cast.aimX, cast.aimZ, reach * 0.9, busy ? 2 : 5, MENDING),
      );
      return true;
    }

    case 'mend': {
      // Just outside its walls, which would hide a mote that rose within them.
      const around = Math.max(0.8, cast.size * 0.7);
      const climbs = Math.max(0.6, cast.height * 0.7);
      // The building is put right: light climbs its walls for as long as the mending takes.
      ring(particles, x, z, around * 1.6, MENDING, 0.5);
      steadily(later, facts.duration, 0.3, () => {
        if (!cast.holds()) return;
        motes(particles, x, z, around, busy ? 2 : 5, MENDING, climbs, 0.85);
      });
      return true;
    }

    case 'ward': {
      const around = Math.max(0.9, cast.size * 0.75);
      // A ward snaps shut round the building, and pulses until it lets go.
      particles.light({
        x,
        y: cast.height * 0.5,
        z,
        size: around * 1.8,
        grow: around * 1.2,
        life: 0.35,
        colour: WARD,
        bright: 1.8,
        alpha: 0.6,
      });
      closingRing(particles, x, z, around * 2.2, WARD, 0.3);
      steadily(later, facts.duration, 0.7, () => {
        if (!cast.holds()) return;
        ring(particles, x, z, around * 1.5, WARD, 0.65);
        if (!busy) motes(particles, x, z, around, 3, WARD, Math.max(0.6, cast.height), 0.85);
      });
      return true;
    }

    case 'thunderclap': {
      const reach = Math.max(1, facts.radius);
      thunder(tools, cast.aimX, cast.aimZ, reach, busy);
      return true;
    }

    case 'battleHymn': {
      const reach = Math.max(1, facts.radius);
      // A war song rings out: a warm glow, a ring of gold to the edge and a
      // second inside it, and sparks thrown up. Its zone keeps sparking.
      flash(particles, cast.aimX, 0.7, cast.aimZ, reach * 0.9, HYMN, 3, 0.35);
      ring(particles, cast.aimX, cast.aimZ, reach * TO_EDGE, HYMN, 0.55);
      later(0.15, () => ring(particles, cast.aimX, cast.aimZ, reach * 0.7, 0xfff1d6, 0.5));
      motes(particles, cast.aimX, cast.aimZ, reach * 0.8, busy ? 4 : 12, HYMN, 0.8);
      return true;
    }

    case 'stasis': {
      const reach = Math.max(1, facts.radius);
      // Frost closes in from beyond the edge, and snaps shut in a cold white
      // flash. Its zone hangs frost in the air while it holds.
      closingRing(particles, cast.aimX, cast.aimZ, reach * TO_EDGE * 1.3, STASIS, 0.22);
      later(0.22, () => {
        flash(particles, cast.aimX, 0.8, cast.aimZ, reach, STASIS, 3.2, 0.3);
        ring(particles, cast.aimX, cast.aimZ, reach * TO_EDGE, 0xffffff, 0.35);
        if (!busy) sparks(particles, cast.aimX, 1, cast.aimZ, 14, STASIS, 2.4, 0.09);
      });
      return true;
    }

    case 'tremor': {
      const reach = Math.max(1, facts.radius);
      // The ground heaves three times, each smaller: rings of dust roll out,
      // earth is thrown up, and the camera shakes hard and then again.
      flash(particles, cast.aimX, 0.3, cast.aimZ, reach * 0.8, EARTH, 2.2, 0.25);
      [1, 0.75, 0.5].forEach((share, beat) => {
        later(beat * 0.18, () =>
          ring(particles, cast.aimX, cast.aimZ, reach * TO_EDGE * share, EARTH, 0.5),
        );
      });
      dustCrown(particles, cast.aimX, cast.aimZ, 0.4, reach * 2.4, busy ? 10 : 22, DUST);
      later(0.18, () =>
        dustCrown(
          particles,
          cast.aimX,
          cast.aimZ,
          reach * 0.5,
          reach * 1.6,
          busy ? 4 : 10,
          STONE_DUST,
        ),
      );
      if (!busy) sparks(particles, cast.aimX, 0.3, cast.aimZ, 10, STONE_FLASH, 3.5, 0.1);
      tools.jolt(cast.aimX, cast.aimZ, 0.85);
      later(0.2, () => tools.jolt(cast.aimX, cast.aimZ, 0.4));
      return true;
    }

    case 'lightstep': {
      const reach = Math.max(1, facts.radius);
      // The air goes light: a soft violet glow wells up and motes start to float.
      particles.light({
        x: cast.aimX,
        y: 0.5,
        z: cast.aimZ,
        size: reach * 0.3,
        grow: reach * 0.9,
        life: 0.8,
        colour: LIGHTSTEP,
        bright: 1.3,
        alpha: 0.5,
      });
      ring(particles, cast.aimX, cast.aimZ, reach * TO_EDGE, LIGHTSTEP, 0.6);
      motes(particles, cast.aimX, cast.aimZ, reach * 0.85, busy ? 4 : 10, LIGHTSTEP, 0.4);
      return true;
    }

    case 'veil': {
      const reach = Math.max(1, facts.radius);
      // A mist rolls out from where it is cast to the edge, and stays while it hides.
      dustCrown(particles, cast.aimX, cast.aimZ, 0.3, reach * 1.6, busy ? 8 : 16, VEIL);
      ring(particles, cast.aimX, cast.aimZ, reach * TO_EDGE, VEIL, 0.7);
      return true;
    }

    case 'gust': {
      const reach = Math.max(1, facts.radius);
      const heading = cast.heading ?? 0;
      // The wind sets off the way it was aimed: dust is blown flat across the
      // whole zone, from its upwind side.
      const backX = cast.aimX - Math.cos(heading) * reach * 0.9;
      const backZ = cast.aimZ - Math.sin(heading) * reach * 0.9;
      const look = FAN_LOOKS.galeWind ?? DEFAULT_FAN;
      fan(particles, backX, 0.4, backZ, heading, reach * 2, reach * 1.6, look, busy);
      ring(particles, cast.aimX, cast.aimZ, reach * TO_EDGE, GUST, 0.5);
      return true;
    }

    default:
      return false;
  }
}

/**
 * The show for a power's shot coming down: the thrown boulder, the falling
 * star. Returns false for a shot that is no power's, which keeps its plain sparks.
 */
export function showPowerLanding(
  tools: ShowTools,
  facts: PowerFacts,
  x: number,
  z: number,
  busy: boolean,
): boolean {
  const { particles, later } = tools;
  const reach = Math.max(1, facts.radius);
  switch (facts.behaviour) {
    case 'boulderHurl':
      // Rock on rock: a pale flash, chips, and a low wall of dust thrown outward.
      flash(particles, x, 0.5, z, reach * 1.4, STONE_FLASH, 3.5, 0.2);
      ring(particles, x, z, reach * TO_EDGE, STONE_FLASH, 0.4);
      dustCrown(particles, x, z, 0.3, reach * 2.2, busy ? 6 : 12, STONE_DUST);
      sparks(particles, x, 0.3, z, busy ? 6 : 14, STONE_FLASH, 5, 0.12);
      tools.jolt(x, z, 0.45);
      return true;

    case 'wreckageHurl':
      // The wreckage crashes down: stone dust thrown out, chips, a violet
      // flash as her grip lets go, and the camera shakes.
      flash(particles, x, 0.6, z, reach * 1.3, GRAVITY, 3, 0.22);
      ring(particles, x, z, reach * TO_EDGE, STONE_FLASH, 0.4);
      dustCrown(particles, x, z, 0.4, reach * 2.4, busy ? 8 : 16, STONE_DUST);
      sparks(particles, x, 0.4, z, busy ? 6 : 16, STONE_FLASH, 5, 0.13);
      if (!busy) motes(particles, x, z, reach * 0.6, 6, GRAVITY, 0.6);
      tools.jolt(x, z, 0.6);
      return true;

    case 'skyfall':
      // A boulder out of the sky: a huge violet-white flash, a ring to the
      // edge and a second beyond it, a crater's worth of dust thrown out, a
      // rim of dust that hangs, and the camera shaken hard.
      flash(particles, x, 1, z, reach * 1.6, 0xd8c4ff, 4.5, 0.3);
      ring(particles, x, z, reach * TO_EDGE, GRAVITY, 0.5);
      later(0.1, () => ring(particles, x, z, reach * TO_EDGE * 1.5, STONE_DUST, 0.8));
      dustCrown(particles, x, z, 0.6, reach * 3, busy ? 10 : 22, STONE_DUST);
      later(0.15, () => dustCrown(particles, x, z, reach * 0.8, reach * 1.4, busy ? 6 : 14, DUST));
      sparks(particles, x, 0.5, z, busy ? 10 : 24, STONE_FLASH, 7, 0.16);
      tools.jolt(x, z, 1);
      later(0.2, () => tools.jolt(x, z, 0.5));
      if (!busy) later(0.3, () => motes(particles, x, z, reach * 0.8, 10, GRAVITY, 1.2));
      return true;

    case 'starstrike':
      // A star hits the island: white light, two rings, dust, and embers that hang in the air.
      flash(particles, x, 0.8, z, reach * 1.6, STAR, 7, 0.32);
      ring(particles, x, z, reach * TO_EDGE, STAR, 0.45);
      later(0.08, () => ring(particles, x, z, reach * TO_EDGE * 1.5, EMBER, 0.7));
      dustCrown(particles, x, z, 0.5, reach * 2.4, busy ? 8 : 16, DUST);
      sparks(particles, x, 0.4, z, busy ? 10 : 24, STAR, 7, 0.16);
      tools.jolt(x, z, 0.9);
      if (!busy) {
        later(0.15, () => motes(particles, x, z, reach * 0.8, 10, EMBER, 1.4));
        later(0.45, () => motes(particles, x, z, reach * 0.6, 6, EMBER, 1.0));
      }
      return true;

    default:
      return false;
  }
}

/**
 * The show for a power's shot as it leaves, where the shot does not leave
 * from the caster: the wreckage of Isolde Wren's Hurl rises out of its ruin
 * and flies from over it. `from` is where it leaves, `y` its height there.
 * Returns false for a shot that has no such show.
 */
export function showPowerFired(
  tools: ShowTools,
  facts: PowerFacts,
  x: number,
  y: number,
  z: number,
  busy: boolean,
): boolean {
  const { particles } = tools;
  switch (facts.behaviour) {
    case 'wreckageHurl':
      // It tears free: dust and grit fall from it to the ruin below, a violet
      // flash where her grip throws it, and a column of light from the ground.
      flash(particles, x, y, z, 1.8, GRAVITY, 3.2, 0.25);
      puffs(particles, x, 0.2, z, busy ? 2 : 5, 0.7, STONE_DUST, 0.5);
      if (!busy) {
        for (let i = 0; i < 8; i++) {
          const random = particles.random;
          particles.dust({
            x: x + (random() - 0.5) * 1.2,
            y: y - 0.3,
            z: z + (random() - 0.5) * 1.2,
            vy: -0.5 - random(),
            size: 0.3 + random() * 0.2,
            grow: 0.8,
            life: 0.8 + random() * 0.4,
            colour: STONE_DUST,
            alpha: 0.5,
            gravity: 3,
          });
        }
        motes(particles, x, z, 0.8, 6, GRAVITY, y);
      }
      return true;
    default:
      return false;
  }
}

/** A blow on the ground that runs outward to the edge of what it hit. */
function shockwave(tools: ShowTools, x: number, z: number, reach: number, busy: boolean): void {
  const { particles, later } = tools;
  flash(particles, x, 0.4, z, reach * 0.9, STONE_FLASH, 4, 0.22);
  ring(particles, x, z, reach * TO_EDGE, STONE_FLASH, 0.4);
  // A second, slower ring makes the first read as a wave and not a flash.
  later(0.1, () => ring(particles, x, z, reach * TO_EDGE * 0.8, DUST, 0.6));
  dustCrown(particles, x, z, 0.6, reach * 2.6, busy ? 8 : 18, DUST);
  if (!busy) sparks(particles, x, 0.3, z, 12, STONE_FLASH, 4.5, 0.11);
  tools.jolt(x, z, 0.7);
}

/** A bolt out of the sky, a flash, and crackles running out to the edge of the stun. */
function thunder(tools: ShowTools, x: number, z: number, reach: number, busy: boolean): void {
  const { particles, later } = tools;
  // The bolt: a jagged string of lights from high above, gone in an instant.
  const random = particles.random;
  const links = busy ? BOLT_LINKS / 2 : BOLT_LINKS;
  const apart = BOLT_HEIGHT / links;
  let boltX = x;
  let boltZ = z;
  for (let i = 0; i < links; i++) {
    particles.light({
      x: boltX,
      y: 0.4 + i * apart,
      z: boltZ,
      size: apart,
      grow: apart * 0.8,
      life: 0.12 + i * 0.003,
      colour: THUNDER,
      bright: 5,
    });
    boltX += (random() - 0.5) * apart;
    boltZ += (random() - 0.5) * apart;
  }
  flash(particles, x, 0.5, z, reach * 1.5, THUNDER, 6, 0.18);
  tools.jolt(x, z, 0.55);
  ring(particles, x, z, reach * TO_EDGE, THUNDER, 0.28);
  sparks(particles, x, 0.4, z, busy ? 6 : 16, THUNDER, 6, 0.1);
  // The air goes on crackling over the stunned for a moment.
  later(0.18, () => ring(particles, x, z, reach * TO_EDGE * 0.7, THUNDER, 0.3));
  if (!busy) later(0.4, () => sparks(particles, x, 0.5, z, 6, THUNDER, 2.5, 0.07));
}

/**
 * Small sparks that crawl over someone charged with lightning, from their
 * feet to their head: they flicker out in a moment, as a crackle does.
 */
export function crackle(
  particles: Particles,
  x: number,
  height: number,
  z: number,
  count: number,
): void {
  const random = particles.random;
  for (let i = 0; i < count; i++) {
    const angle = random() * Math.PI * 2;
    const out = 0.15 + random() * 0.25;
    particles.light({
      x: x + Math.cos(angle) * out,
      y: 0.1 + random() * Math.max(0.4, height),
      z: z + Math.sin(angle) * out,
      vx: (random() - 0.5) * 1.2,
      vy: (random() - 0.3) * 1.2,
      vz: (random() - 0.5) * 1.2,
      size: 0.08 + random() * 0.06,
      grow: 0.02,
      life: 0.08 + random() * 0.1,
      colour: random() < 0.4 ? 0xffffff : STORM,
      bright: 3.6,
    });
  }
}

/** A faint line of marks on the ground from one spot to another, where a dash will go. */
function dashLine(
  particles: Particles,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  life: number,
): void {
  const length = Math.hypot(toX - fromX, toZ - fromZ);
  const count = Math.min(DASH_MARKS, Math.floor(length / DASH_MARK_GAP));
  for (let i = 1; i <= count; i++) {
    const t = i / (count + 1);
    particles.light({
      x: fromX + (toX - fromX) * t,
      y: 0.08,
      z: fromZ + (toZ - fromZ) * t,
      size: 0.26,
      grow: 0.18,
      // The marks nearest her fade first, as if the line were being drawn away from her.
      life: life * (0.6 + 0.4 * t),
      colour: STORM,
      bright: 1.6,
      alpha: 0.45,
      flat: true,
    });
  }
}

/** Light drawn in to a point from all round it, from about `far` tiles out. */
function streamIn(
  particles: Particles,
  x: number,
  y: number,
  z: number,
  count: number,
  colour = STORM,
  far = 1.4,
): void {
  const random = particles.random;
  for (let i = 0; i < count; i++) {
    const angle = random() * Math.PI * 2;
    const out = far * (1 + random() * 0.6);
    const life = 0.3 + random() * 0.1;
    const fromY = y + (random() - 0.3) * 1.2;
    particles.light({
      x: x + Math.cos(angle) * out,
      y: fromY,
      z: z + Math.sin(angle) * out,
      vx: (-Math.cos(angle) * out) / life,
      vy: (y - fromY) / life,
      vz: (-Math.sin(angle) * out) / life,
      size: 0.14,
      grow: 0.05,
      life,
      colour,
      bright: 2.6,
    });
  }
}

/**
 * Light gathering in a caster's hands over a wind-up, Isolde Wren's violet
 * unless told otherwise: a glow at her chest that swells, and motes drawn in
 * to it now and then.
 */
function gripGlow(
  particles: Particles,
  x: number,
  height: number,
  z: number,
  wind: number,
  busy: boolean,
  colour = GRAVITY,
): void {
  const y = height * 0.6;
  particles.light({
    x,
    y,
    z,
    size: 0.25,
    grow: 0.9,
    life: wind,
    colour,
    bright: 2.4,
    alpha: 0.7,
  });
  if (!busy) streamIn(particles, x, y, z, 6, colour, 1);
}

/**
 * A wall of light going up round a spot: sparks of light that shoot up from
 * all round its edge at once, as if drawing it.
 */
function risingEdge(
  particles: Particles,
  x: number,
  z: number,
  radius: number,
  count: number,
  colour: number,
): void {
  const random = particles.random;
  for (let i = 0; i < count; i++) {
    const angle = ((i + random() * 0.5) / count) * Math.PI * 2;
    particles.light({
      x: x + Math.cos(angle) * radius,
      y: 0.1,
      z: z + Math.sin(angle) * radius,
      vy: 5 + random() * 2,
      size: 0.16,
      grow: 0.05,
      life: 0.45 + random() * 0.15,
      colour: i % 3 === 0 ? SUNWHITE : colour,
      bright: 3.2,
      drag: 2.5,
    });
  }
}

/** A column of warm light that comes down out of the sky on a spot, and fades from the top. */
function sunbeam(particles: Particles, x: number, z: number, busy: boolean): void {
  const links = busy ? SUNBEAM_LINKS / 2 : SUNBEAM_LINKS;
  const apart = SUNBEAM_HEIGHT / links;
  for (let i = 0; i < links; i++) {
    const up = i / links;
    particles.light({
      x,
      y: 0.4 + i * apart,
      z,
      size: 0.55,
      grow: 0.9,
      // The top goes first, so that the light seems to settle on her.
      life: 0.75 - up * 0.4,
      colour: i < 2 ? SUNWHITE : DAWN,
      bright: 1.6 - up * 0.9,
      alpha: 0.45 - up * 0.25,
    });
  }
}

/** Calls `show` now and then every `every` seconds, for as long as `duration`. */
function steadily(later: Later, duration: number, every: number, show: () => void): void {
  show();
  for (let wait = every; wait < duration; wait += every) later(wait, show);
}
