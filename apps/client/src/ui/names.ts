/**
 * The Wardens' names in a match played with other people.
 *
 * Against the computer nobody has a name, and a Warden is told apart by their
 * seat: "Warden 2". The names reach the panels through `Names`, so that every
 * panel says the same name for the same seat.
 */
import { createContext } from 'preact';

/**
 * The names by seat. A seat nobody named holds null. The whole list is null
 * in a match against the computer.
 */
export type SeatNames = readonly (string | null)[] | null;

/** A Warden by name, or by their seat where they have none. */
export function seatName(seat: number, names: SeatNames): string {
  const name = names?.[seat];
  return name === undefined || name === null || name === '' ? `Warden ${seat + 1}` : name;
}

/**
 * Names that tell every seat apart. Two Wardens who gave the same name, or
 * none, get their seat's number after it: "Warden 1" and "Warden 2".
 */
export function distinctNames(names: readonly (string | null)[]): (string | null)[] {
  return names.map((name, seat) => {
    if (name === null || name === '') return null;
    const shared = names.some((other, at) => at !== seat && other === name);
    return shared ? `${name} ${seat + 1}` : name;
  });
}

/** The names of the match on screen, for any panel that names a Warden. */
export const Names = createContext<SeatNames>(null);
