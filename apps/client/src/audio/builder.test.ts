import { describe, expect, it } from 'vitest';
import { BUILDS_AT_ONCE, type BuildJob, SampleBuilder, type WorkerLike } from './builder.ts';
import { SoundEngine } from './engine.ts';
import { fakeContext } from './fake-context.ts';
import { buildNote } from './instruments.ts';
import { MusicPlayer } from './music.ts';
import { buildSound } from './sounds.ts';

/** A worker that builds on the spot and answers a moment later, or fails as told. */
function fakeWorker(behaviour: 'works' | 'breaks' | 'refuses' = 'works') {
  const asked: BuildJob[] = [];
  /** How many were asked for and not answered yet, now and at the most. */
  const owed = { now: 0, most: 0 };
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    terminate: () => undefined,
    postMessage(message) {
      if (behaviour === 'refuses') throw new Error('Cannot be sent.');
      const { id, job } = message as { id: number; job: BuildJob };
      asked.push(job);
      owed.now += 1;
      owed.most = Math.max(owed.most, owed.now);
      setTimeout(() => {
        owed.now -= 1;
        if (behaviour === 'breaks') {
          worker.onerror?.({});
          return;
        }
        const samples =
          job.kind === 'sound'
            ? buildSound(job.name, job.rate, job.variant ?? 0)
            : buildNote(job.voice, job.rate, job.base);
        worker.onmessage?.({ data: { id, samples } });
      }, 0);
    },
  };
  return { worker, asked, owed };
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

describe('building sounds in the background', () => {
  it('hands back what the worker built', async () => {
    const { worker, asked } = fakeWorker();
    const builder = new SampleBuilder(() => worker);
    let got: Float32Array | null | undefined;
    builder.build({ kind: 'sound', name: 'uiClick', rate: 8000 }, (samples) => (got = samples));
    expect(got).toBeUndefined();
    await tick();
    expect(got).toBeInstanceOf(Float32Array);
    expect(got).toEqual(buildSound('uiClick', 8000));
    expect(asked).toHaveLength(1);
    expect(builder.background).toBe(true);
  });

  it('says at once to build it on the page where there is no worker', () => {
    for (const make of [
      () => null,
      () => {
        throw new Error('No workers here.');
      },
    ]) {
      const builder = new SampleBuilder(make);
      let got: Float32Array | null | undefined;
      builder.build({ kind: 'sound', name: 'uiClick', rate: 8000 }, (samples) => (got = samples));
      expect(got).toBeNull();
      expect(builder.background).toBe(false);
    }
  });

  it('gives up on a worker that breaks or will not listen, and owes nobody an answer', async () => {
    for (const behaviour of ['breaks', 'refuses'] as const) {
      const builder = new SampleBuilder(() => fakeWorker(behaviour).worker);
      const answers: (Float32Array | null)[] = [];
      builder.build({ kind: 'sound', name: 'uiClick', rate: 8000 }, (s) => answers.push(s));
      builder.build({ kind: 'sound', name: 'hitStone', rate: 8000 }, (s) => answers.push(s));
      await tick();
      expect(answers).toEqual([null, null]);
      expect(builder.background).toBe(false);
    }
  });

  it('lets the engine warm every sound in the background, a few at a time', async () => {
    const fake = fakeContext();
    const { worker, asked, owed } = fakeWorker();
    const engine = new SoundEngine(() => fake.context, new SampleBuilder(() => worker));
    engine.unlock();
    engine.warm();
    engine.warm();
    engine.warm();
    // No more are asked for while a few are being built.
    expect(asked).toHaveLength(BUILDS_AT_ONCE);
    for (let i = 0; i < 400 && !engine.warmed; i += 1) {
      engine.warm();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(engine.warmed).toBe(true);
    const report = engine.report();
    expect(report.background).toBe(true);
    expect(report.built).toBe(asked.length);
    expect(owed.most).toBe(BUILDS_AT_ONCE);
    // A sound already built is played at once, with nothing built on the page.
    engine.play('collapseHeart');
    expect(engine.report().played).toBe(1);
  });

  it('starts the next sound as soon as the worker answers, so a slow page does not slow it', async () => {
    const fake = fakeContext();
    const { worker } = fakeWorker();
    const engine = new SoundEngine(() => fake.context, new SampleBuilder(() => worker));
    engine.unlock();
    // One frame, and then no more: on a page that draws few frames, every sound is still built.
    engine.warm();
    for (let i = 0; i < 400 && !engine.warmed; i += 1) await tick();
    expect(engine.warmed).toBe(true);
  });

  it('builds every instrument note the same way, from a single frame of music', async () => {
    const fake = fakeContext();
    const { worker, asked, owed } = fakeWorker();
    const engine = new SoundEngine(() => fake.context, new SampleBuilder(() => worker));
    engine.unlock();
    const music = new MusicPlayer(engine);
    music.setMood('menu');
    music.frame();
    expect(music.building).toBe(true);
    for (let i = 0; i < 400 && music.building; i += 1) await tick();
    expect(music.building).toBe(false);
    expect(asked.every((job) => job.kind === 'note')).toBe(true);
    expect(asked.length).toBeGreaterThan(BUILDS_AT_ONCE);
    expect(owed.most).toBeLessThanOrEqual(BUILDS_AT_ONCE);
  });

  it('builds one a frame on the page where there is no worker, and never all at once', () => {
    const fake = fakeContext();
    const engine = new SoundEngine(() => fake.context, new SampleBuilder(() => null));
    engine.unlock();
    engine.warm();
    expect(engine.report().built).toBe(1);
    engine.warm();
    expect(engine.report().built).toBe(2);
  });
});
