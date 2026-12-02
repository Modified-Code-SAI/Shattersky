/**
 * Rising 3D-projected floating combat & loot callouts (`+120 Skystone`,
 * `HEARTFALL!`, `TOPPLED!`, `AMBUSHED!`, `BLOWN OVERBOARD!`).
 *
 * Projected every frame from world coordinates so callouts rise cleanly above
 * exact explosions and Sky-Drop shatters without interfering with clicks.
 */

export type PopupTone = 'gold' | 'aether' | 'shard' | 'chrono' | 'danger' | 'victory';

interface ActivePopup {
  readonly id: number;
  readonly island: number;
  readonly worldX: number;
  readonly worldY: number;
  readonly worldZ: number;
  readonly text: string;
  readonly tone: PopupTone;
  readonly duration: number;
  age: number;
  readonly el: HTMLDivElement;
}

const MAX_POPUPS = 14;

export class WorldPopups {
  readonly #parent: HTMLElement;
  readonly #items: ActivePopup[] = [];
  #nextId = 1;

  constructor(parent: HTMLElement) {
    this.#parent = parent;
  }

  spawn(
    island: number,
    worldX: number,
    worldY: number,
    worldZ: number,
    text: string,
    tone: PopupTone = 'gold',
    duration = 1.65,
  ): void {
    while (this.#items.length >= MAX_POPUPS) {
      const oldest = this.#items.shift();
      oldest?.el.remove();
    }
    const el = document.createElement('div');
    el.className = `world-popup tone-${tone}`;
    el.setAttribute('aria-hidden', 'true');
    el.textContent = text;
    this.#parent.append(el);
    this.#items.push({
      id: this.#nextId++,
      island,
      worldX,
      worldY,
      worldZ,
      text,
      tone,
      duration,
      age: 0,
      el,
    });
  }

  clear(): void {
    for (const item of this.#items) item.el.remove();
    this.#items.length = 0;
  }

  update(
    seconds: number,
    viewedIsland: number | null,
    project: (x: number, y: number, z: number) => { readonly x: number; readonly y: number } | null,
  ): void {
    const dt = Math.max(0, seconds);
    for (let i = this.#items.length - 1; i >= 0; i -= 1) {
      const item = this.#items[i]!;
      item.age += dt;
      if (item.age >= item.duration) {
        item.el.remove();
        this.#items.splice(i, 1);
        continue;
      }
      if (viewedIsland === null || item.island !== viewedIsland) {
        item.el.hidden = true;
        continue;
      }
      const t = item.age / item.duration;
      const lift = t * 2.4;
      const screen = project(item.worldX, item.worldY + lift, item.worldZ);
      if (screen === null) {
        item.el.hidden = true;
        continue;
      }
      item.el.hidden = false;
      const alpha = t < 0.14 ? t / 0.14 : t > 0.68 ? Math.max(0, (1 - t) / 0.32) : 1;
      const scale = t < 0.14 ? 0.85 + (t / 0.14) * 0.2 : 1.05 - t * 0.08;
      item.el.style.opacity = alpha.toFixed(2);
      item.el.style.transform = `translate(${screen.x.toFixed(1)}px, ${screen.y.toFixed(1)}px) translate(-50%, -50%) scale(${scale.toFixed(2)})`;
    }
  }

  dispose(): void {
    this.clear();
  }
}
