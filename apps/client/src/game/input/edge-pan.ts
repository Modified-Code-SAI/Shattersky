/**
 * Panning at the screen edges: rest the pointer against an edge of the window
 * and the view slides that way.
 */

/** How close to an edge the pointer must be over the 3D view, in pixels. */
export const EDGE_MARGIN = 14;
/** Over a panel the pointer has to be right at the edge, so reaching for a button does not pan. */
export const EDGE_MARGIN_OVER_PANEL = 2;

export interface EdgePan {
  /** -1 for the left edge, 1 for the right, 0 otherwise. */
  readonly right: number;
  /** 1 for the top edge, -1 for the bottom, 0 otherwise. */
  readonly forward: number;
}

/** Which way to pan for a pointer at (x, y) in a window of the given size. */
export function edgePan(
  x: number,
  y: number,
  width: number,
  height: number,
  overPanel: boolean,
): EdgePan {
  const margin = overPanel ? EDGE_MARGIN_OVER_PANEL : EDGE_MARGIN;
  // A pointer outside the window has left, and pans nothing.
  if (x < 0 || y < 0 || x > width || y > height) return { right: 0, forward: 0 };
  return {
    right: (x >= width - margin ? 1 : 0) - (x <= margin ? 1 : 0),
    forward: (y <= margin ? 1 : 0) - (y >= height - margin ? 1 : 0),
  };
}
