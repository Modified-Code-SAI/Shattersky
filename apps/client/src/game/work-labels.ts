/**
 * The small labels that float over structures being built, upgraded or
 * rebuilt: a bar that fills, and the time left. A trap that has gone off has
 * one too, with words in place of the bar and the clock.
 *
 * They follow the camera every frame. The interface's model is only made
 * afresh once a tick, which would leave them trailing behind a moving view, so
 * they are moved here by hand instead.
 */
import { clock } from '../ui/format.ts';
import type { WorkModel } from '../ui/economy.ts';

/** One piece of work, or one trap that has gone off, and where it is in the window. */
export interface WorkLabel extends Omit<WorkModel, 'kind'> {
  /** `sprung` is a trap that has gone off and waits to be re-armed. */
  readonly kind: WorkModel['kind'] | 'sprung';
  readonly x: number;
  readonly y: number;
}

/** What a label says in place of a clock. */
const SPRUNG_WORDS = 'Gone off';

interface Parts {
  readonly root: HTMLElement;
  readonly fill: HTMLElement;
  readonly time: HTMLElement;
  lastTransform: string;
  lastWidth: string;
}

export class WorkLabels {
  readonly #parent: HTMLElement;
  readonly #labels = new Map<number, Parts>();
  readonly #seen = new Set<number>();

  constructor(parent: HTMLElement) {
    this.#parent = parent;
  }

  /** Shows exactly these labels, each at its place. */
  show(works: readonly WorkLabel[]): void {
    if (works.length === 0 && this.#labels.size === 0) return;
    const seen = this.#seen;
    seen.clear();
    for (const work of works) {
      seen.add(work.structure);
      const parts = this.#labels.get(work.structure) ?? this.#make(work);
      const sprung = work.kind === 'sprung';
      if (parts.root.dataset.kind !== work.kind) parts.root.dataset.kind = work.kind;
      const testid = `${sprung ? 'sprung' : 'work'}-${work.structureType}`;
      if (parts.root.dataset.testid !== testid) parts.root.dataset.testid = testid;
      const transform = `translate(${work.x.toFixed(1)}px, ${work.y.toFixed(1)}px)`;
      if (parts.lastTransform !== transform) {
        parts.lastTransform = transform;
        parts.root.style.transform = transform;
      }
      const width = `${(work.progress * 100).toFixed(1)}%`;
      if (parts.lastWidth !== width) {
        parts.lastWidth = width;
        parts.fill.style.width = width;
      }
      const time = sprung ? SPRUNG_WORDS : clock(work.secondsLeft);
      if (parts.time.textContent !== time) parts.time.textContent = time;
    }
    for (const [structure, parts] of this.#labels) {
      if (seen.has(structure)) continue;
      parts.root.remove();
      this.#labels.delete(structure);
    }
  }

  dispose(): void {
    for (const parts of this.#labels.values()) parts.root.remove();
    this.#labels.clear();
    this.#seen.clear();
  }

  #make(work: WorkLabel): Parts {
    const root = document.createElement('div');
    root.className = 'work-label';
    const bar = document.createElement('span');
    bar.className = 'bar';
    const fill = document.createElement('span');
    bar.append(fill);
    const time = document.createElement('span');
    time.className = 'time';
    root.append(bar, time);
    this.#parent.append(root);
    const parts: Parts = { root, fill, time, lastTransform: '', lastWidth: '' };
    this.#labels.set(work.structure, parts);
    return parts;
  }
}
