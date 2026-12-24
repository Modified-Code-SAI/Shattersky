import { describe, expect, it } from 'vitest';
import { SoundEngine } from './engine.ts';
import { fakeContext } from './fake-context.ts';
import { LINE_IDS, type LineId } from './lines.ts';
import { VoicePlayer, type Caption, type LineLoader } from './voice.ts';

/** Every line's file is "two seconds long". */
const twoSeconds: LineLoader = () => Promise.resolve(new ArrayBuffer(2000));

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** A voice with the audio running and every line fetched. */
async function ready(load: LineLoader = twoSeconds) {
  const fake = fakeContext();
  const engine = new SoundEngine(() => fake.context);
  engine.unlock();
  const voice = new VoicePlayer(engine, load);
  const captions: (Caption | null)[] = [];
  voice.onCaption = (caption) => captions.push(caption);
  for (let i = 0; i < LINE_IDS.length + 2; i += 1) {
    voice.frame();
    await tick();
  }
  /** Moves the audio's clock on and lets the voice have a frame. */
  const at = (seconds: number): void => {
    fake.raw.currentTime = seconds;
    voice.frame();
  };
  at(10);
  // The engine makes its channels in a fixed order: everything, effects, music, voices.
  return { fake, engine, voice, captions, at, music: fake.gains[2]! };
}

describe('the voices', () => {
  it('say nothing and fetch nothing before the audio has started', () => {
    let fetched = 0;
    const engine = new SoundEngine(() => {
      throw new Error('Not before a click.');
    });
    const voice = new VoicePlayer(engine, () => {
      fetched += 1;
      return twoSeconds('assault');
    });
    voice.say({ lines: ['assault'], weight: 3 });
    expect(() => voice.frame()).not.toThrow();
    expect(fetched).toBe(0);
    expect(voice.said).toBe(0);
  });

  it('fetch every line once the audio runs', async () => {
    const asked: LineId[] = [];
    const { voice } = await ready((line) => {
      asked.push(line);
      return twoSeconds(line);
    });
    expect(voice.ready).toBe(LINE_IDS.length);
    expect(asked).toEqual(LINE_IDS);
  });

  it('speak a line, show its words, and step the music back while it lasts', async () => {
    const { voice, captions, at, music } = await ready();
    const before = music.target;
    voice.say({ lines: ['underRaid'], weight: 3 });
    at(10);
    expect(voice.said).toBe(1);
    expect(captions).toEqual([{ speaker: 'announcer', text: 'Your stronghold is under raid.' }]);
    expect(music.target).toBeCloseTo(before / 2);
    at(11);
    expect(captions).toHaveLength(1);
    // The line was two seconds long.
    at(12.1);
    expect(captions).toEqual([expect.anything(), null]);
    expect(music.target).toBeCloseTo(before);
  });

  it('speak one at a time: news that comes while a line is said waits its turn', async () => {
    const { voice, captions, at } = await ready();
    voice.say({ lines: ['assault'], weight: 2 });
    at(10);
    voice.say({ lines: ['sigilBreach'], weight: 3 });
    at(11);
    expect(voice.said).toBe(1);
    at(12.1);
    // A breath between the two.
    expect(voice.said).toBe(1);
    at(12.6);
    expect(voice.said).toBe(2);
    expect(captions.at(-1)).toEqual({ speaker: 'announcer', text: 'Breach. A Sigil is yours.' });
  });

  it('leave out news that has waited too long, and the least of it when too much waits', async () => {
    const { voice, captions, at } = await ready();
    voice.say({ lines: ['starfall'], weight: 3 });
    at(10);
    // Three things happen while Starfall is announced. Only two may wait.
    voice.say({ lines: ['research'], weight: 1 });
    voice.say({ lines: ['sigilRuin'], weight: 3 });
    voice.say({ lines: ['raidAway'], weight: 2 });
    at(12.5);
    expect(captions.at(-1)?.text).toBe('Ruin. Nothing is left standing.');
    // By the time that is said, the skyship leaving is five seconds old: no longer news.
    at(15);
    at(16);
    expect(voice.said).toBe(2);
    expect(captions.at(-1)).toBeNull();
  });

  it('take the ways to say a thing in turn, and do not say the same thing twice running', async () => {
    const { voice, captions, at } = await ready();
    const lands = { lines: ['orrinLands1', 'orrinLands2'], weight: 2 } as const;
    voice.say(lands);
    at(10);
    voice.say(lands);
    at(13);
    expect(captions.filter((caption) => caption !== null).map((caption) => caption.text)).toEqual([
      'The mountain has come to you.',
      'Stone does not knock.',
    ]);
    // Both were said a moment ago: a third landing goes unremarked.
    at(16);
    voice.say(lands);
    at(16);
    expect(voice.said).toBe(2);
    // Later it is worth saying again.
    at(40);
    voice.say(lands);
    at(40);
    expect(voice.said).toBe(3);
  });

  it('keep small talk rare: a Paragon that uses three powers in a row remarks on one', async () => {
    const { voice, at } = await ready();
    voice.say({ lines: ['orrinSlam1', 'orrinSlam2'], weight: 1 });
    at(10);
    at(13);
    voice.say({ lines: ['orrinHurl1', 'orrinHurl2'], weight: 1 });
    at(13);
    at(16);
    voice.say({ lines: ['orrinTitan1', 'orrinTitan2'], weight: 1 });
    at(16);
    expect(voice.said).toBe(1);
    // News that matters is never held back by it.
    voice.say({ lines: ['orrinFalls'], weight: 2 });
    at(16.5);
    expect(voice.said).toBe(2);
    at(30);
    voice.say({ lines: ['orrinHurl1', 'orrinHurl2'], weight: 1 });
    at(30);
    expect(voice.said).toBe(3);
  });

  it('leave a line unsaid, quietly, when its file is missing', async () => {
    const { voice, captions, at, engine } = await ready(() => Promise.reject(new Error('404')));
    expect(voice.ready).toBe(0);
    voice.say({ lines: ['assault'], weight: 3 });
    expect(() => at(10)).not.toThrow();
    expect(voice.said).toBe(0);
    expect(captions).toEqual([]);
    engine.play('uiClick');
    expect(engine.report().played).toBe(1);
  });

  it('do not cascade into further fetches when requests fail or after dispose', async () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    let calls = 0;
    const voice = new VoicePlayer(engine, () => {
      calls += 1;
      return Promise.reject(new Error('aborted during reload'));
    });
    // A single frame starts only the initial concurrent batch and never cascades on rejection.
    voice.frame();
    await tick();
    await tick();
    expect(calls).toBe(4);
    voice.dispose();
    voice.frame();
    await tick();
    expect(calls).toBe(4);
  });
});
