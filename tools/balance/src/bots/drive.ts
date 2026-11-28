/**
 * Seats bots at a simulation: asks each one what it does every tick and hands
 * its commands on, numbered the way the server numbers a player's.
 */
import type { PlayerCommand, Simulation } from '@shattersky/protocol';
import type { Bot } from './raid-bot.ts';

/**
 * Returns the function a raid run calls before every tick. Each bot looks at
 * the world as it stands and its commands run on the tick that follows.
 */
export function driveBots(bots: readonly Bot[]): (sim: Simulation) => PlayerCommand[] {
  const seqs = new Map<number, number>();
  return (sim) => {
    const commands: PlayerCommand[] = [];
    for (const bot of bots) {
      for (const command of bot.act(sim.world)) {
        const seq = (seqs.get(bot.seat) ?? 0) + 1;
        seqs.set(bot.seat, seq);
        commands.push({ player: bot.seat, seq, command });
      }
    }
    return commands;
  };
}
