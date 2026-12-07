/**
 * The worker that builds sounds for `builder.ts`, on a thread of its own.
 * It is told what to build and hands back the samples, moved rather than
 * copied. A recipe that fails is answered with null, and the page builds it.
 */
import type { BuildAnswer, BuildJob } from './builder.ts';
import { buildNote } from './instruments.ts';
import { buildSound } from './sounds.ts';

interface Scope {
  onmessage:
    ((event: { readonly data: { readonly id: number; readonly job: BuildJob } }) => void) | null;
  postMessage(message: BuildAnswer, transfer?: Transferable[]): void;
}

const scope = globalThis as unknown as Scope;

scope.onmessage = (event) => {
  const { id, job } = event.data;
  let samples: Float32Array | null;
  try {
    samples =
      job.kind === 'sound'
        ? buildSound(job.name, job.rate, job.variant ?? 0)
        : buildNote(job.voice, job.rate, job.base);
  } catch {
    samples = null;
  }
  scope.postMessage({ id, samples }, samples === null ? [] : [samples.buffer]);
};
