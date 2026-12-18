/**
 * Battle callouts and characterful multi-note formant herald motifs for
 * Campaign Boss Commanders and fallback Paragon battle callouts.
 *
 * All four Paragons (`orrinVale`, `vessaKirin`, `isoldeWren`, `solMaren`) now
 * carry Kokoro-82M `.mp3` spoken voice banks in `lines.ts`; this module supplies
 * Campaign Boss Commander vocal-formant herald motifs and fallback callouts.
 */
import { BOSS_TITANS, relicById, type BossTitanDef } from '@shattersky/data';
import type { SimEvent } from '@shattersky/protocol';
import type { Hearer } from './cues.ts';

export type CalloutSpeaker =
  'vessaKirin' | 'isoldeWren' | 'solMaren' | 'orrinVale' | 'bossCommander' | 'announcer';

export interface HeraldNote {
  readonly hz: number;
  readonly delaySec: number;
  readonly durationSec: number;
  readonly wave: OscillatorType;
  readonly gain: number;
  /** Optional overtone multiplier (e.g. 1.5 or 2) layered softly on top. */
  readonly overtone?: number;
  /** Optional warm lower-octave or fifth support multiplier (e.g. 0.5). */
  readonly subOvertone?: number;
}

export interface HeraldMotif {
  readonly filterHz: number;
  /** Optional pair of vocal vowel-formant center frequencies (F1, F2 in Hz) layered in parallel. */
  readonly formants?: readonly [number, number];
  readonly notes: readonly HeraldNote[];
}

export interface BattleCallout {
  readonly speaker: CalloutSpeaker;
  readonly speakerName: string;
  readonly text: string;
  /** Fundamental frequency in Hz for the subtle herald chime. */
  readonly pitchHz: number;
  /** Display duration in seconds. */
  readonly durationSec: number;
  /** Optional Campaign Boss id for per-boss brass motifs. */
  readonly bossId?: string;
  /** Optional pre-resolved multi-note heroic herald motif. */
  readonly motif?: HeraldMotif;
}

interface ParagonCalloutBank {
  readonly name: string;
  readonly pitchHz: number;
  readonly lands: readonly string[];
  readonly falls: readonly string[];
  readonly rises: readonly string[];
  readonly powers: Readonly<Record<string, readonly string[]>>;
}

export const PARAGON_CALLOUTS: Readonly<Record<string, ParagonCalloutBank>> = {
  vessaKirin: {
    name: 'Vessa Kirin',
    pitchHz: 523.25, // C5 — brisk storm arpeggio
    lands: ['Blink and you miss the thunder.', 'The storm arrives ahead of schedule.'],
    falls: ['Static... fading out.'],
    rises: ['Lightning never stays grounded.'],
    powers: {
      lightningDash: ['Flash-step! Catch me if you can.', 'Right through their lines!'],
      staticField: ['Lock their gears in lightning!', 'Every turret slows to a crawl.'],
      tempestRun: ['Ten strikes before your next breath!', 'Ride the tempest!'],
    },
  },
  isoldeWren: {
    name: 'Isolde Wren',
    pitchHz: 440.0, // A4 — crystalline gravity chord
    lands: ['Weight is merely a suggestion.', 'The sky bends at my word.'],
    falls: ['Gravity... claims its debt.'],
    rises: ['Unbound once more.'],
    powers: {
      gravityWell: ['Gather close, little garrison.', 'Nothing escapes the pull.'],
      wreckageHurl: ['Your own walls return to you.', 'Rubble makes a fine spear.'],
      skyfall: ['Look up—the sky is falling!', 'Witness the weight of heaven!'],
    },
  },
  solMaren: {
    name: 'Sol Maren',
    pitchHz: 392.0, // G4 — radiant golden fifth fanfare
    lands: ['Dawn breaks over these walls.', 'Stand firm beneath the light.'],
    falls: ['Even the sun must set... briefly.'],
    rises: ['Morning returns to the archipelago.'],
    powers: {
      hardlightWall: ['Hold behind the golden aegis!', 'No bolt pierces the dawn!'],
      radiance: ['Rise renewed, vanguard!', 'Light mend every wound!'],
      dawnbreak: ['Behold unyielding daybreak!', 'Blind their towers with the sun!'],
    },
  },
};

export interface BossCalloutScript {
  readonly commander: string;
  readonly intro: string;
  readonly breach: string;
  readonly defeated: string;
}

export const BOSS_CALLOUTS: Readonly<Record<string, BossCalloutScript>> = {
  highmeadowBoss: {
    commander: 'Warden Aurelia',
    intro: 'Highmeadow has stood a century—test your steel against my spires!',
    breach: 'You breached the outer ring? Raise the Starheart wards!',
    defeated: 'Well struck, Warden. Highmeadow salutes your banner.',
  },
  suncrestBoss: {
    commander: 'Khalid Sunblade',
    intro: 'The Mesa swallows careless raiders. Step into the dust!',
    breach: 'My sun-baked bastions crack—turn every turret to the gate!',
    defeated: 'The desert remembers strength. Suncrest is yours.',
  },
  frostspireBoss: {
    commander: 'Jarl Kael of the Glacier',
    intro: 'Cold steel and glacial walls await you. Do not shiver now!',
    breach: 'You melt my outer ramparts? Feel the glacier bite back!',
    defeated: 'A fire worthy of the peaks. Frostspire yields.',
  },
  stormpeakBoss: {
    commander: 'Obsidian Sovereign Vorn',
    intro: 'Ash and lightning forged this citadel. Come—claim the sky if you can!',
    breach: 'My caldera burns hotter! Unleash every obsidian spire!',
    defeated: 'The Stormpeak falls silent... the archipelago bows to you.',
  },
};

type ParagonCalloutSpeaker = Exclude<CalloutSpeaker, 'bossCommander' | 'announcer'>;

const PARAGON_MOTIFS: Readonly<Record<ParagonCalloutSpeaker, HeraldMotif>> = {
  // Swift crackling storm arpeggio with bright airy vocal formants (D5 -> F5 -> A5 -> D6).
  vessaKirin: {
    filterHz: 5200,
    formants: [540, 2150],
    notes: [
      { hz: 587.33, delaySec: 0, durationSec: 0.14, wave: 'triangle', gain: 0.085, overtone: 2 },
      { hz: 698.46, delaySec: 0.055, durationSec: 0.14, wave: 'triangle', gain: 0.09, overtone: 2 },
      {
        hz: 880.0,
        delaySec: 0.11,
        durationSec: 0.16,
        wave: 'triangle',
        gain: 0.095,
        overtone: 1.5,
      },
      {
        hz: 1174.66,
        delaySec: 0.17,
        durationSec: 0.28,
        wave: 'sine',
        gain: 0.1,
        overtone: 2,
        subOvertone: 0.5,
      },
    ],
  },
  // Ethereal crystalline gravity chord with poised alto formants (D4 -> Bb4 -> A4 -> F5).
  isoldeWren: {
    filterHz: 4200,
    formants: [460, 1650],
    notes: [
      {
        hz: 293.66,
        delaySec: 0,
        durationSec: 0.44,
        wave: 'sine',
        gain: 0.08,
        overtone: 2,
        subOvertone: 0.5,
      },
      { hz: 466.16, delaySec: 0.075, durationSec: 0.38, wave: 'sine', gain: 0.075, overtone: 2 },
      {
        hz: 440.0,
        delaySec: 0.16,
        durationSec: 0.36,
        wave: 'triangle',
        gain: 0.075,
        overtone: 1.5,
      },
      { hz: 698.46, delaySec: 0.24, durationSec: 0.42, wave: 'sine', gain: 0.085, overtone: 2 },
    ],
  },
  // Radiant golden fifth fanfare with noble baritone choir formants (D4 -> A4 -> D5).
  solMaren: {
    filterHz: 3100,
    formants: [620, 1280],
    notes: [
      {
        hz: 293.66,
        delaySec: 0,
        durationSec: 0.2,
        wave: 'sawtooth',
        gain: 0.075,
        overtone: 1.5,
        subOvertone: 0.5,
      },
      {
        hz: 440.0,
        delaySec: 0.12,
        durationSec: 0.24,
        wave: 'sawtooth',
        gain: 0.085,
        overtone: 1.5,
      },
      {
        hz: 587.33,
        delaySec: 0.24,
        durationSec: 0.42,
        wave: 'triangle',
        gain: 0.1,
        overtone: 2,
        subOvertone: 0.5,
      },
    ],
  },
  // Grounded stone mountain fifth with deep resonant bass formants (D3 -> A3 -> D4).
  orrinVale: {
    filterHz: 1550,
    formants: [420, 960],
    notes: [
      {
        hz: 146.83,
        delaySec: 0,
        durationSec: 0.24,
        wave: 'sawtooth',
        gain: 0.085,
        subOvertone: 0.5,
      },
      { hz: 220.0, delaySec: 0.15, durationSec: 0.26, wave: 'sawtooth', gain: 0.09, overtone: 1.5 },
      {
        hz: 293.66,
        delaySec: 0.3,
        durationSec: 0.38,
        wave: 'triangle',
        gain: 0.085,
        subOvertone: 0.5,
      },
    ],
  },
};

const BOSS_MOTIFS: Readonly<Record<string, HeraldMotif>> = {
  // Warden Aurelia: regal minor citadel brass & choir formant fanfare (D3 -> F3 -> A3 -> D3).
  highmeadowBoss: {
    filterHz: 1750,
    formants: [540, 1380],
    notes: [
      {
        hz: 146.83,
        delaySec: 0,
        durationSec: 0.22,
        wave: 'sawtooth',
        gain: 0.09,
        subOvertone: 0.5,
      },
      { hz: 174.61, delaySec: 0.16, durationSec: 0.22, wave: 'sawtooth', gain: 0.095, overtone: 2 },
      { hz: 220.0, delaySec: 0.32, durationSec: 0.28, wave: 'sawtooth', gain: 0.1, overtone: 1.5 },
      {
        hz: 146.83,
        delaySec: 0.5,
        durationSec: 0.48,
        wave: 'sawtooth',
        gain: 0.095,
        overtone: 1.5,
        subOvertone: 0.5,
      },
    ],
  },
  // Khalid Sunblade: desert Phrygian brass warning with bronze vocal formants (D3 -> Eb3 -> F#3 -> D3).
  suncrestBoss: {
    filterHz: 1950,
    formants: [680, 1480],
    notes: [
      { hz: 146.83, delaySec: 0, durationSec: 0.2, wave: 'sawtooth', gain: 0.09, subOvertone: 0.5 },
      { hz: 155.56, delaySec: 0.14, durationSec: 0.22, wave: 'sawtooth', gain: 0.095, overtone: 2 },
      { hz: 185.0, delaySec: 0.28, durationSec: 0.28, wave: 'sawtooth', gain: 0.1, overtone: 1.5 },
      {
        hz: 146.83,
        delaySec: 0.46,
        durationSec: 0.48,
        wave: 'sawtooth',
        gain: 0.095,
        overtone: 1.5,
        subOvertone: 0.5,
      },
    ],
  },
  // Jarl Kael: glacial horn + icy upper crystalline chime with cavernous formants (D3 -> A2 -> F3 + D5).
  frostspireBoss: {
    filterHz: 2400,
    formants: [440, 1180],
    notes: [
      {
        hz: 146.83,
        delaySec: 0,
        durationSec: 0.28,
        wave: 'sawtooth',
        gain: 0.09,
        subOvertone: 0.5,
      },
      { hz: 110.0, delaySec: 0.2, durationSec: 0.32, wave: 'sawtooth', gain: 0.095, overtone: 2 },
      {
        hz: 174.61,
        delaySec: 0.4,
        durationSec: 0.46,
        wave: 'sawtooth',
        gain: 0.09,
        subOvertone: 0.5,
      },
      { hz: 587.33, delaySec: 0.42, durationSec: 0.38, wave: 'sine', gain: 0.07, overtone: 2 },
    ],
  },
  // Obsidian Sovereign Vorn: menacing low tritone-to-octave obsidian brass with dark bass formants.
  stormpeakBoss: {
    filterHz: 1380,
    formants: [380, 880],
    notes: [
      { hz: 146.83, delaySec: 0, durationSec: 0.24, wave: 'sawtooth', gain: 0.1, subOvertone: 0.5 },
      { hz: 103.83, delaySec: 0.18, durationSec: 0.26, wave: 'sawtooth', gain: 0.1, overtone: 1.5 },
      {
        hz: 98.0,
        delaySec: 0.36,
        durationSec: 0.28,
        wave: 'sawtooth',
        gain: 0.1,
        subOvertone: 0.5,
      },
      {
        hz: 73.42,
        delaySec: 0.54,
        durationSec: 0.56,
        wave: 'sawtooth',
        gain: 0.11,
        overtone: 2,
        subOvertone: 0.5,
      },
    ],
  },
};

/** Biome Boss Titan herald motifs keyed by BossTitanId. */
const BOSS_TITAN_MOTIFS: Readonly<Record<string, HeraldMotif>> = {
  verdantWarden: BOSS_MOTIFS.highmeadowBoss!,
  solarWyrm: BOSS_MOTIFS.suncrestBoss!,
  glacialSovereign: BOSS_MOTIFS.frostspireBoss!,
  tempestLeviathan: BOSS_MOTIFS.stormpeakBoss!,
};

const BOSS_TITAN_BY_ID: Readonly<Record<string, BossTitanDef>> = Object.fromEntries(
  BOSS_TITANS.map((titan) => [titan.id, titan]),
);

/** Crisp tactical herald motifs for Shattersky 2.0 event callouts. */
const TACTICAL_MOTIFS = {
  combo: {
    filterHz: 3400,
    formants: [540, 1650] as readonly [number, number],
    notes: [
      {
        hz: 293.66,
        delaySec: 0,
        durationSec: 0.16,
        wave: 'sawtooth' as const,
        gain: 0.085,
        subOvertone: 0.5,
      },
      {
        hz: 440.0,
        delaySec: 0.08,
        durationSec: 0.2,
        wave: 'triangle' as const,
        gain: 0.09,
        overtone: 1.5,
      },
      {
        hz: 587.33,
        delaySec: 0.17,
        durationSec: 0.34,
        wave: 'sine' as const,
        gain: 0.095,
        overtone: 2,
      },
    ],
  },
  perfectWard: {
    filterHz: 4600,
    formants: [620, 1980] as readonly [number, number],
    notes: [
      {
        hz: 587.33,
        delaySec: 0,
        durationSec: 0.16,
        wave: 'triangle' as const,
        gain: 0.08,
        overtone: 2,
      },
      {
        hz: 880.0,
        delaySec: 0.07,
        durationSec: 0.28,
        wave: 'sine' as const,
        gain: 0.09,
        overtone: 1.5,
      },
    ],
  },
  rallyFlare: {
    filterHz: 2800,
    formants: [560, 1420] as readonly [number, number],
    notes: [
      { hz: 293.66, delaySec: 0, durationSec: 0.18, wave: 'sawtooth' as const, gain: 0.08 },
      {
        hz: 440.0,
        delaySec: 0.12,
        durationSec: 0.2,
        wave: 'sawtooth' as const,
        gain: 0.085,
        overtone: 1.5,
      },
      {
        hz: 587.33,
        delaySec: 0.24,
        durationSec: 0.36,
        wave: 'triangle' as const,
        gain: 0.095,
        overtone: 2,
      },
    ],
  },
  hazard: {
    filterHz: 2100,
    formants: [460, 1220] as readonly [number, number],
    notes: [
      {
        hz: 220.0,
        delaySec: 0,
        durationSec: 0.2,
        wave: 'sawtooth' as const,
        gain: 0.08,
        subOvertone: 0.5,
      },
      { hz: 233.08, delaySec: 0.12, durationSec: 0.24, wave: 'triangle' as const, gain: 0.085 },
      { hz: 196.0, delaySec: 0.26, durationSec: 0.3, wave: 'sawtooth' as const, gain: 0.08 },
    ],
  },
  worldEvent: {
    filterHz: 4200,
    formants: [580, 1780] as readonly [number, number],
    notes: [
      {
        hz: 293.66,
        delaySec: 0,
        durationSec: 0.22,
        wave: 'triangle' as const,
        gain: 0.08,
        subOvertone: 0.5,
      },
      {
        hz: 440.0,
        delaySec: 0.1,
        durationSec: 0.24,
        wave: 'sine' as const,
        gain: 0.085,
        overtone: 2,
      },
      {
        hz: 554.37,
        delaySec: 0.2,
        durationSec: 0.26,
        wave: 'sine' as const,
        gain: 0.09,
        overtone: 1.5,
      },
      {
        hz: 587.33,
        delaySec: 0.3,
        durationSec: 0.42,
        wave: 'sine' as const,
        gain: 0.095,
        overtone: 2,
      },
    ],
  },
  relicDraft: {
    filterHz: 4800,
    formants: [600, 1920] as readonly [number, number],
    notes: [
      {
        hz: 440.0,
        delaySec: 0,
        durationSec: 0.16,
        wave: 'sine' as const,
        gain: 0.075,
        overtone: 2,
      },
      {
        hz: 587.33,
        delaySec: 0.08,
        durationSec: 0.2,
        wave: 'sine' as const,
        gain: 0.085,
        overtone: 1.5,
      },
      {
        hz: 739.99,
        delaySec: 0.16,
        durationSec: 0.32,
        wave: 'triangle' as const,
        gain: 0.09,
        overtone: 2,
      },
    ],
  },
} as const satisfies Record<string, HeraldMotif>;

const COMBO_CALLOUT_TEXT: Readonly<Record<string, string>> = {
  singularity: 'Singularity Combo! Gravity and starfire collapse the front!',
  arcOverload: 'Arc Overload! Chain lightning surges through enemy ranks!',
  firestormSweep: 'Firestorm Sweep! Blazing gale strips every ward!',
};

const HAZARD_CALLOUT_TEXT: Readonly<Record<string, string>> = {
  tailwindGust: 'Highmeadow Tailwind! Gale gusts surge across the island!',
  magmaFissure: 'Suncrest Magma Fissure! Molten vents erupt underfoot!',
  frostSquall: 'Frostspire Squall! Glacial chill locks the approach!',
  lightningConduit: 'Stormpeak Conduit! Arc lightning sweeps the rim!',
};

/** Resolves the characterful multi-note herald motif for a Paragon, Boss Titan, or Campaign Boss callout. */
export function heraldMotifFor(
  callout: Pick<BattleCallout, 'speaker' | 'pitchHz' | 'bossId' | 'motif'>,
): HeraldMotif {
  if (callout.motif !== undefined) return callout.motif;
  if (
    callout.speaker !== 'bossCommander' &&
    callout.speaker !== 'announcer' &&
    Object.hasOwn(PARAGON_MOTIFS, callout.speaker)
  ) {
    return PARAGON_MOTIFS[callout.speaker];
  }
  if (callout.speaker === 'bossCommander' && callout.bossId !== undefined) {
    if (Object.hasOwn(BOSS_MOTIFS, callout.bossId)) {
      const bossMotif = BOSS_MOTIFS[callout.bossId];
      if (bossMotif !== undefined) return bossMotif;
    }
    if (Object.hasOwn(BOSS_TITAN_MOTIFS, callout.bossId)) {
      const titanMotif = BOSS_TITAN_MOTIFS[callout.bossId];
      if (titanMotif !== undefined) return titanMotif;
    }
  }
  const rawPitch = Number.isFinite(callout.pitchHz) ? callout.pitchHz : 146.83;
  const base = Math.max(80, Math.min(440, rawPitch));
  return {
    filterHz: 1550,
    formants: [480, 1180],
    notes: [
      { hz: base, delaySec: 0, durationSec: 0.22, wave: 'sawtooth', gain: 0.09, subOvertone: 0.5 },
      { hz: base * 0.75, delaySec: 0.18, durationSec: 0.26, wave: 'sawtooth', gain: 0.095 },
      {
        hz: base * 0.5,
        delaySec: 0.38,
        durationSec: 0.44,
        wave: 'sawtooth',
        gain: 0.1,
        overtone: 2,
        subOvertone: 0.5,
      },
    ],
  };
}

let calloutTurn = 0;

function pickLine(lines: readonly string[] | undefined, turn?: number): string | null {
  if (lines === undefined || lines.length === 0) return null;
  const index = turn ?? calloutTurn++;
  return lines[index % lines.length] ?? lines[0] ?? null;
}

/**
 * Resolves a battle callout & herald motif for Shattersky 2.0 events (Boss Titans,
 * Combos, Perfect Ward, Rally Flare, World Events, Relics, Hazards, Rim Crumbles,
 * Chain Topples) and fallback Paragon callouts when pre-recorded lines are not matched.
 */
export function calloutFor(event: SimEvent, hearer: Hearer, turn?: number): BattleCallout | null {
  switch (event.type) {
    case 'comboTriggered': {
      if (event.island !== hearer.island) return null;
      const text = Object.hasOwn(COMBO_CALLOUT_TEXT, event.kind)
        ? COMBO_CALLOUT_TEXT[event.kind]!
        : 'Elemental Combo triggered!';
      return {
        speaker: 'announcer',
        speakerName: 'Elemental Combo',
        text,
        pitchHz: 440,
        durationSec: 2.8,
        motif: TACTICAL_MOTIFS.combo,
      };
    }
    case 'perfectWard': {
      if (event.island !== hearer.island && event.defender !== hearer.localPlayer) return null;
      return {
        speaker: 'announcer',
        speakerName: 'Perfect Ward',
        text: 'Perfect Ward! Strike deflected and Aether refunded!',
        pitchHz: 587.33,
        durationSec: 2.6,
        motif: TACTICAL_MOTIFS.perfectWard,
      };
    }
    case 'rallyFlareUsed': {
      if (event.island !== hearer.island && event.player !== hearer.localPlayer) return null;
      return {
        speaker: 'announcer',
        speakerName: 'Rally Flare',
        text: 'Rally Flare! Squads converging on the signal!',
        pitchHz: 440,
        durationSec: 2.6,
        motif: TACTICAL_MOTIFS.rallyFlare,
      };
    }
    case 'bossPhaseShift': {
      if (event.island !== hearer.island) return null;
      const titan = Object.hasOwn(BOSS_TITAN_BY_ID, event.bossId)
        ? BOSS_TITAN_BY_ID[event.bossId]
        : undefined;
      if (titan === undefined) return null;
      const bosses = hearer.world.bosses;
      const liveBoss =
        bosses !== undefined && typeof bosses.find === 'function'
          ? bosses.find((entry) => entry.id === event.boss)
          : undefined;
      const motif = BOSS_TITAN_MOTIFS[titan.id];
      if (liveBoss?.defeated) {
        return {
          speaker: 'bossCommander',
          speakerName: titan.name,
          text: `${titan.name} falls! The Titan's grip on the archipelago breaks!`,
          pitchHz: 146.83,
          durationSec: 3.8,
          bossId: titan.id,
          motif,
        };
      }
      if (event.weakPointExposed) {
        return {
          speaker: 'bossCommander',
          speakerName: titan.name,
          text: `${titan.name}: Weak point exposed — strike now!`,
          pitchHz: 220,
          durationSec: 2.8,
          bossId: titan.id,
          motif,
        };
      }
      const phaseIndex = Math.max(0, Math.min(2, (event.phase ?? 1) - 1));
      const line = titan.phaseLines[phaseIndex] ?? titan.phaseLines[0];
      return {
        speaker: 'bossCommander',
        speakerName: titan.name,
        text: `${titan.name}: "${line}"`,
        pitchHz: 146.83,
        durationSec: 3.6,
        bossId: titan.id,
        motif,
      };
    }
    case 'rimCrumble': {
      if (event.island !== hearer.island) return null;
      return {
        speaker: 'announcer',
        speakerName: 'Island Rim',
        text: 'Cliff rim sheared away — new drop hazard opened!',
        pitchHz: 220,
        durationSec: 2.5,
        motif: TACTICAL_MOTIFS.hazard,
      };
    }
    case 'chainTopple': {
      if (event.island !== hearer.island) return null;
      return {
        speaker: 'announcer',
        speakerName: 'Chain Topple',
        text: 'Domino collapse! Falling spire crushes the next!',
        pitchHz: 246.94,
        durationSec: 2.5,
        motif: TACTICAL_MOTIFS.hazard,
      };
    }
    case 'biomeHazardPulse': {
      if (event.island !== hearer.island) return null;
      const text = Object.hasOwn(HAZARD_CALLOUT_TEXT, event.kind)
        ? HAZARD_CALLOUT_TEXT[event.kind]!
        : 'Biome hazard surging across the island!';
      return {
        speaker: 'announcer',
        speakerName: 'Biome Hazard',
        text,
        pitchHz: 220,
        durationSec: 2.4,
        motif: TACTICAL_MOTIFS.hazard,
      };
    }
    case 'worldEventTriggered': {
      const claimed = event.claimedBy !== null && event.claimedBy !== undefined;
      const text = claimed
        ? event.claimedBy === hearer.localPlayer
          ? 'World Event claimed! Bonus Renown and Starshards secured!'
          : 'A rival Warden claimed the contested World Event!'
        : event.kind === 'bountySurge'
          ? 'Bounty Surge! Bold raids earn extra Renown!'
          : 'Starheart Meteor falling — claim the celestial shard!';
      return {
        speaker: 'announcer',
        speakerName: 'Sky Herald',
        text,
        pitchHz: 392,
        durationSec: 3.2,
        motif: TACTICAL_MOTIFS.worldEvent,
      };
    }
    case 'relicDrafted': {
      if (event.player !== hearer.localPlayer) return null;
      const relic = relicById(event.relicId);
      const text =
        relic !== undefined
          ? `Relic Bound: ${relic.name} — ${relic.tagline}`
          : 'Expedition Relic bound to your sky-fleet!';
      return {
        speaker: 'announcer',
        speakerName: 'Sky Astrolabe',
        text,
        pitchHz: 440,
        durationSec: 3.0,
        motif: TACTICAL_MOTIFS.relicDraft,
      };
    }
    case 'squadLanded':
    case 'paragonPowerUsed':
    case 'unitDied':
    case 'paragonRevived':
      break;
    default:
      return null;
  }

  if (event.island !== hearer.island) return null;

  const paragonId =
    event.type === 'squadLanded' || event.type === 'unitDied' ? event.unitType : event.paragon;
  if (!Object.hasOwn(PARAGON_CALLOUTS, paragonId)) return null;
  const bank = PARAGON_CALLOUTS[paragonId];
  if (bank === undefined) return null;

  let line: string | null;
  if (event.type === 'squadLanded') {
    line = pickLine(bank.lands, turn);
  } else if (event.type === 'paragonPowerUsed') {
    line = Object.hasOwn(bank.powers, event.power)
      ? pickLine(bank.powers[event.power], turn)
      : null;
  } else if (event.type === 'unitDied') {
    if (event.cause === 'retreated' || event.cause === 'faded') return null;
    line = pickLine(bank.falls, turn);
  } else {
    line = pickLine(bank.rises, turn);
  }

  if (line === null) return null;
  const speaker = paragonId as ParagonCalloutSpeaker;
  return {
    speaker,
    speakerName: bank.name,
    text: `${bank.name}: "${line}"`,
    pitchHz: bank.pitchHz,
    durationSec: 3.1,
    motif: PARAGON_MOTIFS[speaker],
  };
}

const BOSS_MOMENTS: ReadonlySet<string> = new Set(['intro', 'breach', 'defeated']);

export function bossCallout(
  bossId: string,
  moment: 'intro' | 'breach' | 'defeated',
): BattleCallout | null {
  if (!BOSS_MOMENTS.has(moment)) return null;
  if (!Object.hasOwn(BOSS_CALLOUTS, bossId)) return null;
  const script = BOSS_CALLOUTS[bossId];
  if (script === undefined || !Object.hasOwn(script, moment)) return null;
  return {
    speaker: 'bossCommander',
    speakerName: script.commander,
    text: `${script.commander}: "${script[moment]}"`,
    pitchHz: 146.83,
    durationSec: 4.0,
    bossId,
    motif: Object.hasOwn(BOSS_MOTIFS, bossId) ? BOSS_MOTIFS[bossId] : undefined,
  };
}
