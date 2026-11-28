/**
 * The match server. Not built yet.
 *
 * It will hold a room for every live match, check each command a player
 * sends, run the same simulation the browsers run, and send every player the
 * confirmed commands and a checksum for each tick. The message shapes are
 * drafted in `@shattersky/protocol` (net.ts). The multiplayer thread builds
 * this at milestone 3.
 */
import { PROTOCOL_VERSION, TICK_RATE } from '@shattersky/protocol';

console.log(
  `Shattersky match server: not built yet. Protocol version ${PROTOCOL_VERSION}, ${TICK_RATE} ticks a second.`,
);
