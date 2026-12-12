/**
 * Every line the game speaks, and who speaks it.
 *
 * Each line is a small sound file, `public/audio/voice/<name>.mp3`, made by
 * `tools/assets/voice/make_voices.py` from the same words in
 * `tools/assets/voice/lines.json`. `lines.test.ts` checks that the two lists
 * and the files agree. To change a line, change it in both, run the tool and
 * commit what it writes. To add a speaker, give them a voice in `lines.json`.
 *
 * The words here are what the player reads on screen while the line is
 * spoken, so they must be the words that are said.
 */

/** Who can speak. */
export type Speaker = 'announcer' | 'orrinVale' | 'vessaKirin' | 'isoldeWren' | 'solMaren';

export interface VoiceLine {
  readonly speaker: Speaker;
  readonly text: string;
}

const LINE_LIST = {
  scouted: { speaker: 'announcer', text: 'Raiders sighted. They are scouting your stronghold.' },
  underRaid: { speaker: 'announcer', text: 'Your stronghold is under raid.' },
  defended: { speaker: 'announcer', text: 'The raiders are gone. Your stronghold stands.' },
  raidOver: { speaker: 'announcer', text: 'The raid is over.' },
  raidAway: { speaker: 'announcer', text: 'Your skyship is away.' },
  assault: { speaker: 'announcer', text: 'The assault begins.' },
  sigilBreach: { speaker: 'announcer', text: 'Breach. A Sigil is yours.' },
  sigilHeartfall: { speaker: 'announcer', text: 'Heartfall. The Starheart is broken.' },
  sigilRuin: { speaker: 'announcer', text: 'Ruin. Nothing is left standing.' },
  heartLost: { speaker: 'announcer', text: 'Your Starheart has fallen.' },
  victory: { speaker: 'announcer', text: 'Victory. The raid is won.' },
  raidFailed: { speaker: 'announcer', text: 'The raid has failed.' },
  openWar: { speaker: 'announcer', text: 'Open war. Raids are open.' },
  starfall: { speaker: 'announcer', text: 'Starfall. Every gain of Renown is doubled.' },
  matchOver: { speaker: 'announcer', text: 'The match is over.' },
  ascended: { speaker: 'announcer', text: 'You have ascended.' },
  shield: { speaker: 'announcer', text: 'Your shield is raised.' },
  research: { speaker: 'announcer', text: 'Your research is done.' },
  paragonBack: { speaker: 'announcer', text: 'Your Paragon is back at your stronghold.' },
  orrinLands1: { speaker: 'orrinVale', text: 'The mountain has come to you.' },
  orrinLands2: { speaker: 'orrinVale', text: 'Stone does not knock.' },
  orrinHurl1: { speaker: 'orrinVale', text: 'Mind your walls.' },
  orrinHurl2: { speaker: 'orrinVale', text: 'Catch this, little ones.' },
  orrinSlam1: { speaker: 'orrinVale', text: 'Feel the ground break.' },
  orrinSlam2: { speaker: 'orrinVale', text: 'Down you go, all of you.' },
  orrinTitan1: { speaker: 'orrinVale', text: 'Now see how tall a mountain stands.' },
  orrinTitan2: { speaker: 'orrinVale', text: 'No wall will hold me.' },
  orrinFalls: { speaker: 'orrinVale', text: 'Even mountains fall.' },
  orrinRises: { speaker: 'orrinVale', text: 'Stone remembers. I rise again.' },
  vessaLands1: { speaker: 'vessaKirin', text: 'Blink and you miss the thunder.' },
  vessaLands2: { speaker: 'vessaKirin', text: 'The storm arrives ahead of schedule.' },
  vessaDash1: { speaker: 'vessaKirin', text: 'Flash-step! Catch me if you can.' },
  vessaDash2: { speaker: 'vessaKirin', text: 'Right through their lines!' },
  vessaStatic1: { speaker: 'vessaKirin', text: 'Lock their gears in lightning!' },
  vessaStatic2: { speaker: 'vessaKirin', text: 'Every turret slows to a crawl.' },
  vessaTempest1: { speaker: 'vessaKirin', text: 'Ten strikes before your next breath!' },
  vessaTempest2: { speaker: 'vessaKirin', text: 'Ride the tempest!' },
  vessaFalls: { speaker: 'vessaKirin', text: 'Static fading out.' },
  vessaRises: { speaker: 'vessaKirin', text: 'Lightning never stays grounded.' },
  isoldeLands1: { speaker: 'isoldeWren', text: 'Weight is merely a suggestion.' },
  isoldeLands2: { speaker: 'isoldeWren', text: 'The sky bends at my word.' },
  isoldeWell1: { speaker: 'isoldeWren', text: 'Gather close, little garrison.' },
  isoldeWell2: { speaker: 'isoldeWren', text: 'Nothing escapes the pull.' },
  isoldeHurl1: { speaker: 'isoldeWren', text: 'Your own walls return to you.' },
  isoldeHurl2: { speaker: 'isoldeWren', text: 'Rubble makes a fine spear.' },
  isoldeSkyfall1: { speaker: 'isoldeWren', text: 'Look up. The sky is falling!' },
  isoldeSkyfall2: { speaker: 'isoldeWren', text: 'Witness the weight of heaven!' },
  isoldeFalls: { speaker: 'isoldeWren', text: 'Gravity claims its debt.' },
  isoldeRises: { speaker: 'isoldeWren', text: 'Unbound once more.' },
  solLands1: { speaker: 'solMaren', text: 'Dawn breaks over these walls.' },
  solLands2: { speaker: 'solMaren', text: 'Stand firm beneath the light.' },
  solWall1: { speaker: 'solMaren', text: 'Hold behind the golden aegis!' },
  solWall2: { speaker: 'solMaren', text: 'No bolt pierces the dawn!' },
  solRadiance1: { speaker: 'solMaren', text: 'Rise renewed, vanguard!' },
  solRadiance2: { speaker: 'solMaren', text: 'Light mend every wound!' },
  solDawnbreak1: { speaker: 'solMaren', text: 'Behold unyielding daybreak!' },
  solDawnbreak2: { speaker: 'solMaren', text: 'Blind their towers with the sun!' },
  solFalls: { speaker: 'solMaren', text: 'Even the sun must set briefly.' },
  solRises: { speaker: 'solMaren', text: 'Morning returns to the archipelago.' },
} as const satisfies Record<string, VoiceLine>;

export type LineId = keyof typeof LINE_LIST;

export const VOICE_LINES: Readonly<Record<LineId, VoiceLine>> = LINE_LIST;

export const LINE_IDS = Object.keys(LINE_LIST) as LineId[];
