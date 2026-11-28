/**
 * The small labels that float over structures being built, upgraded or
 * rebuilt: a bar that fills, and the time left.
 *
 * They follow the camera every frame. The interface's model is only made
 * afresh once a tick, which would leave them trailing behind a moving view, so
 * they are moved here by hand instead.
 */
import { clock } from '../ui/format.ts';
import type { WorkModel } from '../ui/economy.ts';

/** One piece of work, and where it is in the window. */
export interface WorkLabel extends WorkModel {
  readonly x: number;
  readonly y: number;
}

interface Parts {
  readonly root: HTMLElement;
  readonly fill: HTMLElement;
  readonly time: HTMLElement;
}

export class WorkLabels {
  readonly #parent: HTMLElement;
  readonly #labels = new Map<number, Parts>();

  constructor(parent: HTMLElement) {
    this.#parent = parent;
  }

  /** Shows exactly these labels, each at its place. */
  show(works: readonly WorkLabel[]): void {
    const seen = new Set<number>();
    for (const work of works) {
      seen.add(work.structure);
      const parts = this.#labels.get(work.structure) ?? this.#make(work);
      parts.root.dataset.kind = work.kind;
      parts.root.style.transform = `translate(${work.x.toFixed(1)}px, ${work.y.toFixed(1)}px)`;
      parts.fill.style.width = `${(work.progress * 100).toFixed(1)}%`;
      const time = clock(work.secondsLeft);
      if (parts.time.textContent !== time) parts.time.textContent = time;
    }
    for (const [structure, parts] of this.#labels) {
      if (seen.has(structure)) continue;
      parts.root.remove();
      this.#labels.delete(structure);
    }
  }

  #make(work: WorkLabel): Parts {
    const root = document.createElement('div');
    root.className = 'work-label';
    root.dataset.testid = `work-${work.structureType}`;
    const bar = document.createElement('span');
    bar.className = 'bar';
    const fill = document.createElement('span');
    bar.append(fill);
    const time = document.createElement('span');
    time.className = 'time';
    root.append(bar, time);
    this.#parent.append(root);
    const parts = { root, fill, time };
    this.#labels.set(work.structure, parts);
    return parts;
  }
}
