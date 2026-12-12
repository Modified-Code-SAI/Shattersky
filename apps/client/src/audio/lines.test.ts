import { describe, expect, it } from 'vitest';
import { LINE_IDS, VOICE_LINES } from './lines.ts';
import { PARAGON_LINES } from './speech.ts';

interface Script {
  readonly voices: Readonly<Record<string, unknown>>;
  readonly lines: Readonly<Record<string, { readonly voice: string; readonly text: string }>>;
}

/** The script the lines were spoken from, read from where the tool that speaks them keeps it. */
const SCRIPTS = import.meta.glob<Script>('../../../../tools/assets/voice/lines.json', {
  eager: true,
  import: 'default',
});
const script: Script = Object.values(SCRIPTS)[0] ?? { voices: {}, lines: {} };

/** The sound files, read from where the game serves them: each as its contents, written out as text. */
const FILES = import.meta.glob<string>('../../public/audio/voice/*.mp3', {
  eager: true,
  query: '?inline',
  import: 'default',
});
const files = new Map(
  Object.entries(FILES).map(([path, contents]) => [path.split('/').at(-1) ?? path, contents]),
);

describe('the voice lines', () => {
  it('are the same words in the game as in the script they were spoken from', () => {
    expect(Object.keys(script.lines).sort()).toEqual([...LINE_IDS].sort());
    for (const line of LINE_IDS) {
      expect(script.lines[line]?.text, line).toBe(VOICE_LINES[line].text);
      expect(script.lines[line]?.voice, line).toBe(VOICE_LINES[line].speaker);
      expect(Object.keys(script.voices)).toContain(VOICE_LINES[line].speaker);
    }
  });

  it('each have their sound file, small enough to fetch in a moment, and no file is left over', () => {
    for (const line of LINE_IDS) {
      const contents = files.get(`${line}.mp3`);
      expect(contents, `${line}.mp3`).toBeDefined();
      // Written out as text, a file takes four letters for every three bytes.
      const bytes = ((contents?.length ?? 0) * 3) / 4;
      expect(bytes, line).toBeGreaterThan(2000);
      expect(bytes, line).toBeLessThan(60_000);
    }
    expect([...files.keys()].sort()).toEqual(LINE_IDS.map((line) => `${line}.mp3`).sort());
  });

  it('are short enough to read on screen while they are heard', () => {
    for (const line of LINE_IDS) {
      expect(VOICE_LINES[line].text.length, line).toBeLessThanOrEqual(60);
      expect(VOICE_LINES[line].text, line).toMatch(/[.!?]$/);
    }
  });

  it('are all given to somebody to say', () => {
    const said = new Set<string>();
    for (const paragon of Object.values(PARAGON_LINES)) {
      for (const line of [...paragon.lands, ...paragon.falls, ...paragon.rises]) said.add(line);
      for (const lines of Object.values(paragon.powers)) for (const line of lines) said.add(line);
    }
    // The announcer's lines are checked one by one in `speech.test.ts`.
    for (const line of LINE_IDS) {
      if (VOICE_LINES[line].speaker !== 'announcer') expect(said, line).toContain(line);
    }
    for (const paragon of ['orrinVale', 'vessaKirin', 'isoldeWren', 'solMaren'] as const) {
      expect(Object.hasOwn(PARAGON_LINES, paragon), paragon).toBe(true);
      const count = LINE_IDS.filter((line) => VOICE_LINES[line].speaker === paragon).length;
      expect(count, paragon).toBe(10);
    }
  });
});
