import { describe, expect, it } from 'vitest';
import { EDGE_MARGIN, edgePan } from './edge-pan.ts';

describe('edgePan', () => {
  it('does nothing in the middle of the window', () => {
    expect(edgePan(640, 400, 1280, 800, false)).toEqual({ right: 0, forward: 0 });
  });

  it('pans toward the edge the pointer rests on', () => {
    expect(edgePan(0, 400, 1280, 800, false)).toEqual({ right: -1, forward: 0 });
    expect(edgePan(1280, 400, 1280, 800, false)).toEqual({ right: 1, forward: 0 });
    expect(edgePan(640, 0, 1280, 800, false)).toEqual({ right: 0, forward: 1 });
    expect(edgePan(640, 800, 1280, 800, false)).toEqual({ right: 0, forward: -1 });
  });

  it('pans both ways in a corner', () => {
    expect(edgePan(1279, 1, 1280, 800, false)).toEqual({ right: 1, forward: 1 });
  });

  it('starts a little way in from the edge over the view', () => {
    expect(edgePan(EDGE_MARGIN, 400, 1280, 800, false).right).toBe(-1);
    expect(edgePan(EDGE_MARGIN + 1, 400, 1280, 800, false).right).toBe(0);
  });

  it('needs the very edge over a panel, so reaching for a button does not pan', () => {
    expect(edgePan(10, 400, 1280, 800, true).right).toBe(0);
    expect(edgePan(1, 400, 1280, 800, true).right).toBe(-1);
  });

  it('pans nothing once the pointer has left the window', () => {
    expect(edgePan(-5, 400, 1280, 800, false)).toEqual({ right: 0, forward: 0 });
    expect(edgePan(640, 900, 1280, 800, false)).toEqual({ right: 0, forward: 0 });
  });
});
