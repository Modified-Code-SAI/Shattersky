/**
 * Battle callouts for all four Paragons (especially Vessa Kirin, Isolde Wren,
 * and Sol Maren) and Campaign Boss Commanders.
 *
 * Complements the pre-recorded announcer & Orrin Vale `.mp3` voice bank in
 * `lines.ts` so every Paragon and Campaign Boss has crisp spoken-cadence
 * callouts and live on-screen subtitles without breaking `lines.test.ts`.
 */
import type { SimEvent } from '@shattersky/protocol';
import type { Hearer } from './cues.ts';

export type CalloutSpeaker =
  'vessaKirin' | 'isoldeWren' | 'solMaren' | 'orrinVale' | 'bossCommander';

export interface BattleCallout {
  readonly speaker: CalloutSpeaker;
  readonly speakerName: string;
  readonly text: string;
  /** Fundamental frequency in Hz for the subtle herald chime. */
  readonly pitchHz: number;
  /** Display duration in seconds. */
  readonly durationSec: number;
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
    pitchHz: 523.25, // C5 — brisk storm chime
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
    pitchHz: 440.0, // A4 — resonant gravity chime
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
    pitchHz: 392.0, // G4 — warm brass dawn chord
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
  return {
    speaker: paragonId as CalloutSpeaker,
    speakerName: bank.name,
    text: `${bank.name}: "${line}"`,
    pitchHz: bank.pitchHz,
    durationSec: 3.1,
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
    pitchHz: 220,
    durationSec: 4.0,
  };
}
