import { describe, expect, it } from 'vitest';
import { type BuildJob, SampleBuilder, type WorkerLike } from './builder.ts';
import { SoundEngine } from './engine.ts';
import { fakeContext } from './fake-context.ts';
import { buildSound } from './sounds.ts';

/** A worker that builds on the spot and answers a moment later, or fails as told. */
function fakeWorker(behaviour: 'works' | 'breaks' | 'refuses' = 'works') {
  const asked: BuildJob[] = [];
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    terminate: () => undefined,
    postMessage(message) {
      if (behaviour === 'refuses') throw new Error('Cannot be sent.');
      const { id, job } = message as { id: number; job: BuildJob };
      asked.push(job);
      setTimeout(() => {
        if (behaviour === 'breaks') {
          worker.onerror?.({});
          return;
        }
        const samples = job.kind === 'sound' ? buildSound(job.name, job.rate) : null;
        worker.onmessage?.({ data: { id, samples } });
      }, 0);
    },
  };
  return { worker, asked };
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

  it('lets the engine warm every sound in the background, one at a time', async () => {
    const fake = fakeContext();
    const { worker, asked } = fakeWorker();
    const engine = new SoundEngine(() => fake.context, new SampleBuilder(() => worker));
    engine.unlock();
    engine.warm();
    engine.warm();
    // The second waits for the first.
    expect(asked).toHaveLength(1);
    for (let i = 0; i < 400 && !engine.warmed; i += 1) {
      engine.warm();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(engine.warmed).toBe(true);
    const report = engine.report();
    expect(report.background).toBe(true);
    expect(report.built).toBe(asked.length);
    // A sound already built is played at once, with nothing built on the page.
    engine.play('collapseHeart');
    expect(engine.report().played).toBe(1);
  });
});
