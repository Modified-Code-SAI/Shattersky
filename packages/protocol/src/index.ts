/**
 * @shattersky/protocol: what the simulation and the rest of the game say to
 * each other.
 *
 * - Interface 1: `commands.ts` (what goes in) and `state.ts` (what can be read).
 * - Interface 3: `events.ts` (what happened, for the renderer and the audio).
 * - Interface 2, the game data format, lives in `@shattersky/data`.
 *
 * See docs/interfaces.md.
 */
export * from './commands.ts';
export * from './events.ts';
export * from './fixed.ts';
export * from './ids.ts';
export * from './net.ts';
export * from './simulation.ts';
export * from './space.ts';
export * from './state.ts';
export * from './time.ts';
