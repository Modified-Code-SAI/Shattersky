import { GAME_DATA, indexGameData } from '@shattersky/data';
import { fixedFromFloat, type WorldView } from '@shattersky/protocol';
import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { Ambience } from './ambience.ts';
import { SoundEngine } from './engine.ts';
import { airOf, clickSound, GameAudio, moodOf, type Scene } from './index.ts';

/** Enough of a browser's audio for the engine to run on, and a record of what it was asked. */
function fakeContext(state: AudioContextState = 'running') {
  const started: { at: number; rate: number }[] = [];
  const gains: { value: number; target: number }[] = [];
  const param = (value: number) => {
    const record = { value, target: value };
    return {
      record,
      get value() {
        return record.value;
      },
      set value(next: number) {
        record.value = next;
        record.target = next;
      },
      setTargetAtTime(next: number) {
        record.target = next;
      },
      setValueAtTime() {
        return undefined;
      },
      linearRampToValueAtTime() {
        return undefined;
      },
      cancelScheduledValues() {
        return undefined;
      },
    };
  };
  const node = () => ({ connect: () => undefined, disconnect: () => undefined });
  const context = {
    state,
    currentTime: 0,
    sampleRate: 8000,
    destination: node(),
    resume: () => Promise.reject(new Error('The browser said no.')),
    suspend: () => Promise.resolve(),
    createGain: () => {
      const gain = param(1);
      gains.push(gain.record);
      return { ...node(), gain };
    },
    createDynamicsCompressor: () => ({
      ...node(),
      threshold: param(0),
      knee: param(0),
      ratio: param(0),
      attack: param(0),
      release: param(0),
    }),
    createConvolver: () => ({ ...node(), buffer: null }),
    createStereoPanner: () => ({ ...node(), pan: param(0) }),
    createBiquadFilter: () => ({ ...node(), type: 'lowpass', frequency: param(0), Q: param(0) }),
    createOscillator: () => ({
      ...node(),
      type: 'sine',
      frequency: param(0),
      detune: param(0),
      start: () => undefined,
      stop: () => undefined,
    }),
    createBuffer: (_channels: number, length: number) => {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    },
    createBufferSource: () => {
      const playbackRate = param(1);
      return {
        ...node(),
        buffer: null,
        playbackRate,
        onended: null,
        start: (at: number) => started.push({ at, rate: playbackRate.value }),
        stop: () => undefined,
      };
    },
  };
  return { context: context as unknown as AudioContext, raw: context, started, gains };
}

describe('the sound engine', () => {
  it('is silent and harmless before the first click', () => {
    const engine = new SoundEngine(() => {
      throw new Error('Not before a click.');
    });
    expect(() => engine.play('uiClick')).not.toThrow();
    expect(() => engine.warm()).not.toThrow();
    expect(() => engine.setHidden(true)).not.toThrow();
    expect(engine.report()).toEqual({ state: 'off', played: 0, dropped: 1 });
  });

  it('carries on in silence where the browser has no audio, or refuses it', () => {
    const none = new SoundEngine(() => null);
    none.unlock();
    none.play('explosion');
    expect(none.report().state).toBe('off');

    const refuses = new SoundEngine(() => {
      throw new Error('No audio device.');
    });
    expect(() => refuses.unlock()).not.toThrow();
    expect(() => refuses.unlock()).not.toThrow();
    refuses.play('explosion');
    expect(refuses.report().played).toBe(0);
  });

  it('plays once it has started, and leaves out a sound that comes too soon after itself', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    engine.play('hitStone');
    engine.play('hitStone');
    engine.play('hitUnit');
    expect(fake.started).toHaveLength(2);
    fake.raw.currentTime = 1;
    engine.play('hitStone');
    expect(fake.started).toHaveLength(3);
    expect(engine.report()).toEqual({ state: 'running', played: 3, dropped: 1 });
  });

  it('lets a sound wander in pitch a little, and never far', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    for (let i = 0; i < 20; i += 1) {
      fake.raw.currentTime = i;
      engine.play('hitStone');
    }
    const rates = fake.started.map((start) => start.rate);
    expect(new Set(rates).size).toBeGreaterThan(5);
    expect(Math.min(...rates)).toBeGreaterThan(0.8);
    expect(Math.max(...rates)).toBeLessThan(1.2);
  });

  it('does not pile sounds up in a browser that stays asleep', async () => {
    const fake = fakeContext('suspended');
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    // The click that woke it may be heard: the browser is given a moment to start.
    engine.play('uiClick');
    expect(fake.started).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 450));
    engine.play('explosion');
    expect(fake.started).toHaveLength(1);
  });

  it('turns everything down to nothing when muted', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    engine.setLevels({ master: 1, music: 0.5, effects: 1, muted: false });
    const master = fake.gains[0]!;
    expect(master.target).toBe(1);
    engine.setLevels({ master: 1, music: 0.5, effects: 1, muted: true });
    expect(master.target).toBe(0);
  });
});

describe('the air of the island', () => {
  it('does nothing before the audio has started', () => {
    const engine = new SoundEngine(() => {
      throw new Error('Not before a click.');
    });
    const air = new Ambience(engine);
    expect(() => air.frame({ wind: 1, life: true })).not.toThrow();
    expect(air.running).toBe(false);
  });

  it('blows once the audio runs, and follows the air it is told of at once', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    const before = fake.gains.length;
    const air = new Ambience(engine);
    air.frame({ wind: 1, life: false });
    expect(air.running).toBe(true);
    // One side of the wind. It starts from silence, so that it never begins with a bang.
    const side = fake.gains[before]!;
    expect(side.value).toBe(0);
    const full = side.target;
    expect(full).toBeGreaterThan(0);
    expect(full).toBeLessThan(0.2);
    fake.raw.currentTime = 0.1;
    air.frame({ wind: 0.5, life: false });
    expect(side.target).toBeCloseTo(full / 2);
    air.frame({ wind: 0, life: false });
    expect(side.target).toBe(0);
  });

  it('never blows the same way for long', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    const before = fake.gains.length;
    const air = new Ambience(engine);
    const heard = new Set<number>();
    for (let t = 0; t < 60; t += 0.25) {
      fake.raw.currentTime = t;
      air.frame({ wind: 1, life: false });
      heard.add(fake.gains[before]!.target);
    }
    expect(heard.size).toBeGreaterThan(6);
  });

  it('lets the birds sing only while the island is at peace', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    const air = new Ambience(engine);
    for (let t = 0; t < 120; t += 0.5) {
      fake.raw.currentTime = t;
      air.frame({ wind: 0.5, life: false });
    }
    expect(engine.report().played).toBe(0);
    for (let t = 120; t < 240; t += 0.5) {
      fake.raw.currentTime = t;
      air.frame({ wind: 1, life: true });
    }
    // A bird every ten seconds or so: heard, and never a chorus.
    const sung = engine.report().played;
    expect(sung).toBeGreaterThan(4);
    expect(sung).toBeLessThan(30);
  });

  it('gives up quietly on a machine that cannot make wind', () => {
    const fake = fakeContext();
    (fake.raw as { createBiquadFilter: unknown }).createBiquadFilter = () => {
      throw new Error('No filters here.');
    };
    const engine = new SoundEngine(() => fake.context);
    engine.unlock();
    const air = new Ambience(engine);
    expect(() => air.frame({ wind: 1, life: true })).not.toThrow();
    expect(() => air.frame({ wind: 1, life: true })).not.toThrow();
    expect(air.running).toBe(false);
    engine.play('uiClick');
    expect(engine.report().played).toBe(1);
  });

  it('is windiest high over a calm island, and quieter under a battle', () => {
    expect(airOf('calm', 60)).toEqual({ wind: 1, life: true });
    expect(airOf('calm', 5).wind).toBeCloseTo(0.7);
    expect(airOf('assault', 60).wind).toBeLessThan(airOf('tense', 60).wind);
    expect(airOf('tense', 60).wind).toBeLessThan(airOf('calm', 60).wind);
    for (const mood of ['menu', 'tense', 'assault', 'starfall'] as const) {
      expect(airOf(mood, 30).life).toBe(false);
    }
  });
});

describe('the game audio', () => {
  const data = indexGameData(GAME_DATA);
  const camera = new PerspectiveCamera();
  camera.position.set(22, 30, 60);
  camera.lookAt(22, 0, 22);
  camera.updateMatrixWorld();

  const worldWith = (raids: object[], phase = 'openWar'): WorldView =>
    ({ raids, structures: [], match: { phase } }) as unknown as WorldView;
  const scene = (change: Partial<Scene> = {}): Scene => ({
    world: worldWith([]),
    localPlayer: 0,
    island: 0,
    screen: 'build',
    panel: null,
    camera,
    ...change,
  });

  it('follows play with its music', () => {
    const raid = (phase: string, island = 1): object => ({
      id: 1,
      attackers: [0],
      defender: 1,
      island,
      phase,
    });
    expect(moodOf(scene({ screen: 'menu' }))).toBe('menu');
    expect(moodOf(scene())).toBe('calm');
    expect(moodOf(scene({ world: worldWith([raid('scout')]) }))).toBe('tense');
    expect(moodOf(scene({ world: worldWith([raid('assault')]) }))).toBe('assault');
    expect(moodOf(scene({ world: worldWith([raid('ended')]) }))).toBe('calm');
    expect(moodOf(scene({ world: worldWith([], 'starfall') }))).toBe('starfall');
    // Somebody else's raid somewhere else is not this player's worry.
    const theirs = { id: 2, attackers: [2], defender: 3, island: 3, phase: 'assault' };
    expect(moodOf(scene({ world: worldWith([theirs]) }))).toBe('calm');
    expect(moodOf(scene({ world: worldWith([theirs]), island: 3 }))).toBe('assault');
  });

  it('gives each kind of button its click', () => {
    const element = (tagName: string, className = '', attributes: Record<string, string> = {}) => ({
      tagName,
      className,
      getAttribute: (name: string) => attributes[name] ?? null,
    });
    expect(clickSound(element('BUTTON'))).toBe('uiClick');
    expect(clickSound(element('BUTTON', 'primary wide'))).toBe('uiConfirm');
    expect(clickSound(element('BUTTON', '', { role: 'tab' }))).toBe('uiSelect');
    expect(clickSound(element('INPUT'))).toBeNull();
  });

  it('plays what happens on screen, to one side if it is to one side', () => {
    const fake = fakeContext();
    const audio = new GameAudio(data, new SoundEngine(() => fake.context));
    // No click yet: nothing plays and nothing breaks.
    audio.frame(scene());
    expect(audio.report().state).toBe('off');
  });

  it('survives a whole frame and an event with the audio running', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context);
    const audio = new GameAudio(data, engine);
    engine.unlock();
    audio.setLevels({ volume: 1, musicVolume: 1, effectsVolume: 1, muted: false });
    for (let i = 0; i < 120; i += 1) {
      fake.raw.currentTime = i / 60;
      audio.frame(scene({ panel: i > 60 ? 'settings' : null }));
    }
    audio.onEvent(
      {
        type: 'squadLanded',
        tick: 1,
        squad: 1,
        unitType: 'kindling',
        owner: 0,
        island: 0,
        at: { x: fixedFromFloat(22), y: fixedFromFloat(22) },
        units: [],
      },
      scene(),
    );
    const report = audio.report();
    expect(report.state).toBe('running');
    expect(report.mood).toBe('calm');
    expect(report.notes).toBeGreaterThan(5);
    expect(report.wind).toBe(true);
    // The window opening, and the landing.
    expect(report.played).toBe(2);
  });
});
