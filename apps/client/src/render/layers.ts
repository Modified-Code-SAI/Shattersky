/**
 * Drawing layers. Every object is on one of them, and each drawing pass
 * chooses which it includes.
 */

/** Solid things. Drawn in every pass. */
export const LAYER_SOLID = 0;
/**
 * Fine or see-through things: grass, particles, water, glows. Left out of the
 * first cheap pass that works out creases and corners, where they would only
 * cost time and add noise.
 */
export const LAYER_FINE = 1;
/**
 * Light shapes that only cast a shadow, in place of something heavy: the few
 * boxes that stand for a troop, a coarse copy of the cliffs. Only the sun's
 * shadow draws this layer, so they are never seen themselves.
 */
export const LAYER_SHADOW = 2;
