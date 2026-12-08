/**
 * Battle callouts for all four Paragons (especially Vessa Kirin, Isolde Wren,
 * and Sol Maren) and Campaign Boss Commanders, each paired with a distinct,
 * characterful multi-note heroic herald motif.
 *
 * Complements the pre-recorded announcer & Orrin Vale `.mp3` voice bank in
 * `lines.ts` so every Paragon and Campaign Boss has crisp spoken-cadence
 * callouts and live on-screen subtitles without breaking `lines.test.ts`.
 */
import type { SimEvent } from '@shattersky/protocol';
import type { Hearer } from './cues.ts';

export type CalloutSpeaker =
  'vessaKirin' | 'isoldeWren' | 'solMaren' | 'orrinVale' | 'bossCommander';

export interface HeraldNote {
  readonly hz: number;
  readonly delaySec: number;
  readonly durationSec: number;
  readonly wave: OscillatorType;
  readonly gain: number;
  /** Optional overtone multiplier (e.g. 1.5 or 2) layered softly on top. */
  readonly overtone?: number;
}

export interface HeraldMotif {
  readonly filterHz: number;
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

const PARAGON_MOTIFS: Readonly<Record<Exclude<CalloutSpeaker, 'bossCommander'>, HeraldMotif>> = {
  // Swift crackling storm arpeggio (D5 -> F5 -> A5 -> D6).
  vessaKirin: {
    filterHz: 5200,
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
      { hz: 1174.66, delaySec: 0.17, durationSec: 0.28, wave: 'sine', gain: 0.1, overtone: 2 },
    ],
  },
  // Ethereal crystalline gravity chord (D4 -> Bb4 -> A4 -> F5).
  isoldeWren: {
    filterHz: 4200,
    notes: [
      { hz: 293.66, delaySec: 0, durationSec: 0.44, wave: 'sine', gain: 0.08, overtone: 2 },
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
  // Radiant golden fifth fanfare (D4 -> A4 -> D5).
  solMaren: {
    filterHz: 2900,
    notes: [
      { hz: 293.66, delaySec: 0, durationSec: 0.2, wave: 'sawtooth', gain: 0.075, overtone: 1.5 },
      {
        hz: 440.0,
        delaySec: 0.12,
        durationSec: 0.24,
        wave: 'sawtooth',
        gain: 0.085,
        overtone: 1.5,
      },
      { hz: 587.33, delaySec: 0.24, durationSec: 0.42, wave: 'triangle', gain: 0.1, overtone: 2 },
    ],
  },
  // Grounded stone mountain fifth (D3 -> A3 -> D4).
  orrinVale: {
    filterHz: 1500,
    notes: [
      { hz: 146.83, delaySec: 0, durationSec: 0.24, wave: 'sawtooth', gain: 0.085 },
      { hz: 220.0, delaySec: 0.15, durationSec: 0.26, wave: 'sawtooth', gain: 0.09 },
      { hz: 293.66, delaySec: 0.3, durationSec: 0.38, wave: 'triangle', gain: 0.085 },
    ],
  },
};

const BOSS_MOTIFS: Readonly<Record<string, HeraldMotif>> = {
  // Warden Aurelia: regal minor citadel brass fanfare (D3 -> F3 -> A3 -> D3).
  highmeadowBoss: {
    filterHz: 1650,
    notes: [
      { hz: 146.83, delaySec: 0, durationSec: 0.22, wave: 'sawtooth', gain: 0.09 },
      { hz: 174.61, delaySec: 0.16, durationSec: 0.22, wave: 'sawtooth', gain: 0.095 },
      { hz: 220.0, delaySec: 0.32, durationSec: 0.28, wave: 'sawtooth', gain: 0.1 },
      {
        hz: 146.83,
        delaySec: 0.5,
        durationSec: 0.44,
        wave: 'sawtooth',
        gain: 0.095,
        overtone: 1.5,
      },
    ],
  },
  // Khalid Sunblade: desert Phrygian brass warning (D3 -> Eb3 -> F#3 -> D3).
  suncrestBoss: {
    filterHz: 1850,
    notes: [
      { hz: 146.83, delaySec: 0, durationSec: 0.2, wave: 'sawtooth', gain: 0.09 },
      { hz: 155.56, delaySec: 0.14, durationSec: 0.22, wave: 'sawtooth', gain: 0.095 },
      { hz: 185.0, delaySec: 0.28, durationSec: 0.28, wave: 'sawtooth', gain: 0.1 },
      {
        hz: 146.83,
        delaySec: 0.46,
        durationSec: 0.44,
        wave: 'sawtooth',
        gain: 0.095,
        overtone: 1.5,
      },
    ],
  },
  // Jarl Kael: glacial horn + icy upper crystalline chime (D3 -> A2 -> F3 + D5).
  frostspireBoss: {
    filterHz: 2300,
    notes: [
      { hz: 146.83, delaySec: 0, durationSec: 0.28, wave: 'sawtooth', gain: 0.09 },
      { hz: 110.0, delaySec: 0.2, durationSec: 0.32, wave: 'sawtooth', gain: 0.095 },
      { hz: 174.61, delaySec: 0.4, durationSec: 0.44, wave: 'sawtooth', gain: 0.09 },
      { hz: 587.33, delaySec: 0.42, durationSec: 0.36, wave: 'sine', gain: 0.065, overtone: 2 },
    ],
  },
  // Obsidian Sovereign Vorn: menacing low tritone-to-octave obsidian brass (D3 -> Ab2 -> G2 -> D2).
  stormpeakBoss: {
    filterHz: 1300,
    notes: [
      { hz: 146.83, delaySec: 0, durationSec: 0.24, wave: 'sawtooth', gain: 0.1 },
      { hz: 103.83, delaySec: 0.18, durationSec: 0.26, wave: 'sawtooth', gain: 0.1 },
      { hz: 98.0, delaySec: 0.36, durationSec: 0.28, wave: 'sawtooth', gain: 0.1 },
      { hz: 73.42, delaySec: 0.54, durationSec: 0.52, wave: 'sawtooth', gain: 0.11, overtone: 2 },
    ],
  },
};

/** Resolves the characterful multi-note herald motif for a Paragon or Campaign Boss callout. */
export function heraldMotifFor(
  callout: Pick<BattleCallout, 'speaker' | 'pitchHz' | 'bossId' | 'motif'>,
): HeraldMotif {
  if (callout.motif !== undefined) return callout.motif;
  if (callout.speaker !== 'bossCommander') {
    return PARAGON_MOTIFS[callout.speaker];
  }
  if (callout.bossId !== undefined && Object.hasOwn(BOSS_MOTIFS, callout.bossId)) {
    return BOSS_MOTIFS[callout.bossId]!;
  }
  const base = Math.max(80, Math.min(440, callout.pitchHz));
  return {
    filterHz: 1500,
    notes: [
      { hz: base, delaySec: 0, durationSec: 0.22, wave: 'sawtooth', gain: 0.09 },
      { hz: base * 0.75, delaySec: 0.18, durationSec: 0.26, wave: 'sawtooth', gain: 0.095 },
      {
        hz: base * 0.5,
        delaySec: 0.38,
        durationSec: 0.44,
        wave: 'sawtooth',
        gain: 0.1,
        overtone: 2,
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
 * Resolves a spoken battle callout for events involving Paragons without
 * pre-recorded `.mp3` voice packs (`vessaKirin`, `isoldeWren`, `solMaren`).
 */
export function calloutFor(event: SimEvent, hearer: Hearer, turn?: number): BattleCallout | null {
  if (
    event.type !== 'squadLanded' &&
    event.type !== 'paragonPowerUsed' &&
    event.type !== 'unitDied' &&
    event.type !== 'paragonRevived'
  ) {
    return null;
  }

  if (event.island !== hearer.island) return null;

  let paragonId: string;
  let line: string | null;

  if (event.type === 'squadLanded') {
    paragonId = event.unitType;
    line = pickLine(PARAGON_CALLOUTS[paragonId]?.lands, turn);
  } else if (event.type === 'paragonPowerUsed') {
    paragonId = event.paragon;
    line = pickLine(PARAGON_CALLOUTS[paragonId]?.powers[event.power], turn);
  } else if (event.type === 'unitDied') {
    if (event.cause === 'retreated' || event.cause === 'faded') return null;
    paragonId = event.unitType;
    line = pickLine(PARAGON_CALLOUTS[paragonId]?.falls, turn);
  } else {
    paragonId = event.paragon;
    line = pickLine(PARAGON_CALLOUTS[paragonId]?.rises, turn);
  }

  const bank = PARAGON_CALLOUTS[paragonId];
  if (bank === undefined || line === null) return null;
  const speaker = paragonId as Exclude<CalloutSpeaker, 'bossCommander'>;
  return {
    speaker,
    speakerName: bank.name,
    text: `${bank.name}: "${line}"`,
    pitchHz: bank.pitchHz,
    durationSec: 3.1,
    motif: PARAGON_MOTIFS[speaker],
  };
}

export function bossCallout(
  bossId: string,
  moment: 'intro' | 'breach' | 'defeated',
): BattleCallout | null {
  const script = BOSS_CALLOUTS[bossId];
  if (script === undefined) return null;
  return {
    speaker: 'bossCommander',
    speakerName: script.commander,
    text: `${script.commander}: "${script[moment]}"`,
    pitchHz: 146.83,
    durationSec: 4.0,
    bossId,
    motif: BOSS_MOTIFS[bossId],
  };
}
