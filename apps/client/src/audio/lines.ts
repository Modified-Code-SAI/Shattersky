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
export type Speaker = 'announcer' | 'orrinVale';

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
} as const satisfies Record<string, VoiceLine>;

export type LineId = keyof typeof LINE_LIST;

export const VOICE_LINES: Readonly<Record<LineId, VoiceLine>> = LINE_LIST;

export const LINE_IDS = Object.keys(LINE_LIST) as LineId[];
