/**
 * The big animated bouncing arrow and friendly callout badge that points right
 * at a 3D building, open grass spot, or sandy landing ring on the island.
 *
 * Like `WorkLabels`, it moves every frame using the camera's live projection
 * so it never lags behind panning or rotating. If the target is off-screen, it
 * clamps cleanly to the edge of the viewport and rotates to point toward it.
 */

export interface WorldGuidePin {
  /** Screen coordinates in CSS pixels. */
  readonly x: number;
  readonly y: number;
  /** Short friendly callout shown in the badge, e.g. "Click your Starheart!". */
  readonly label: string;
  /** True when the target is outside the current viewport and clamped to an edge. */
  readonly offscreen: boolean;
  /** Angle in degrees to point the arrow when offscreen (0 = down). */
  readonly angleDeg: number;
}

const EDGE_PAD = 120;

/**
 * Turns a raw screen projection into a pin that stays comfortably visible
 * inside the viewport, rotating toward the target if it was panned off-screen.
 */
export function clampGuidePin(
  raw: { readonly x: number; readonly y: number } | null,
  label: string,
  width: number,
  height: number,
): WorldGuidePin | null {
  if (raw === null || width <= 0 || height <= 0) return null;
  const minX = Math.min(EDGE_PAD, width / 2);
  const maxX = Math.max(minX, width - minX);
  const minY = Math.min(112, height / 2);
  const maxY = Math.max(minY, height - 150);
  const offscreen = raw.x < minX || raw.x > maxX || raw.y < minY || raw.y > maxY;
  if (!offscreen) {
    return { x: raw.x, y: raw.y, label, offscreen: false, angleDeg: 0 };
  }
  const cx = width / 2;
  const cy = height / 2;
  const dx = raw.x - cx;
  const dy = raw.y - cy;
  const x = Math.min(maxX, Math.max(minX, raw.x));
  const y = Math.min(maxY, Math.max(minY, raw.y));
  // Arrow SVG points down by default (90 deg in standard atan2); rotate to face (dx, dy).
  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI - 90;
  return { x, y, label, offscreen: true, angleDeg };
}

export class WorldGuideArrow {
  readonly #root: HTMLDivElement;
  readonly #badge: HTMLSpanElement;
  readonly #arrow: SVGSVGElement;
  #visible = false;
  #lastRootTransform = '';
  #lastArrowTransform = '';

  constructor(parent: HTMLElement) {
    const root = document.createElement('div');
    root.className = 'world-guide';
    root.setAttribute('aria-hidden', 'true');
    root.dataset.testid = 'world-guide-arrow';
    root.hidden = true;

    const badge = document.createElement('span');
    badge.className = 'world-guide-badge';

    const svgNS = 'http://www.w3.org/2000/svg';
    const arrow = document.createElementNS(svgNS, 'svg');
    arrow.setAttribute('viewBox', '0 0 44 48');
    arrow.setAttribute('class', 'world-guide-svg');
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', 'M16 4h12v20h10L22 44 6 24h10z');
    arrow.append(path);

    root.append(badge, arrow);
    parent.append(root);
    this.#root = root;
    this.#badge = badge;
    this.#arrow = arrow;
  }

  show(pin: WorldGuidePin | null): void {
    if (pin === null) {
      if (this.#visible) {
        this.#root.hidden = true;
        this.#visible = false;
      }
      return;
    }
    if (!this.#visible) {
      this.#root.hidden = false;
      this.#visible = true;
    }
    this.#root.classList.toggle('offscreen', pin.offscreen);
    const rootTransform = `translate(${pin.x.toFixed(1)}px, ${pin.y.toFixed(1)}px) translate(-50%, -100%)`;
    if (this.#lastRootTransform !== rootTransform) {
      this.#lastRootTransform = rootTransform;
      this.#root.style.transform = rootTransform;
    }
    if (this.#badge.textContent !== pin.label) this.#badge.textContent = pin.label;
    const arrowTransform = pin.offscreen ? `rotate(${pin.angleDeg.toFixed(1)}deg)` : '';
    if (this.#lastArrowTransform !== arrowTransform) {
      this.#lastArrowTransform = arrowTransform;
      this.#arrow.style.transform = arrowTransform;
    }
  }

  dispose(): void {
    this.#root.remove();
  }
}
