/**
 * One of the helpers a balance run shares its raids out to, so that a run
 * uses every processor of the machine. It plays the raids it is given and
 * hands each result back.
 */
import { parentPort, workerData } from 'node:worker_threads';
import type { GameData } from '@shattersky/data';
import type { Job } from './field.ts';
import { playJob } from './run.ts';

const { jobs, data } = workerData as {
  readonly jobs: readonly { readonly at: number; readonly job: Job }[];
  readonly data: GameData;
};
for (const { at, job } of jobs) parentPort?.postMessage({ at, record: playJob(job, data) });
