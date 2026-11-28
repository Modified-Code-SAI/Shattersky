import { describe, expect, it } from 'vitest';
import { HeldKeys } from './held-keys.ts';

describe('HeldKeys', () => {
  it('counts a key held right through as all the time since the last reading', () => {
    const keys = new HeldKeys();
    keys.press('KeyD', 990);
    keys.read(1000, 250, true);
    expect(keys.held('KeyD')).toBe(10);
    keys.read(1016, 250, true);
    expect(keys.held('KeyD')).toBe(16);
    expect(keys.held('KeyA')).toBe(0);
  });

  it('counts a key that went down part way through from when it went down', () => {
    const keys = new HeldKeys();
    keys.read(1000, 250, true);
    keys.press('KeyD', 1015);
    keys.read(1020, 250, true);
    expect(keys.held('KeyD')).toBe(5);
  });

  it('counts a key that came up part way through until it came up', () => {
    const keys = new HeldKeys();
    keys.press('KeyD', 900);
    keys.read(1000, 250, true);
    expect(keys.release('KeyD', 1005)).toBe(true);
    keys.read(1020, 250, true);
    expect(keys.held('KeyD')).toBe(5);
    keys.read(1040, 250, true);
    expect(keys.held('KeyD')).toBe(0);
  });

  it('still counts a tap that went down and came up between two slow frames', () => {
    const keys = new HeldKeys();
    keys.read(1000, 250, true);
    keys.press('KeyE', 1050);
    keys.release('KeyE', 1150);
    keys.read(1400, 250, true);
    expect(keys.held('KeyE')).toBe(100);
  });

  it('adds up two taps between readings', () => {
    const keys = new HeldKeys();
    keys.read(1000, 250, true);
    keys.press('KeyE', 1010);
    keys.release('KeyE', 1030);
    keys.press('KeyE', 1050);
    keys.release('KeyE', 1070);
    keys.read(1100, 250, true);
    expect(keys.held('KeyE')).toBe(40);
  });

  it('never counts more than the limit, and does not keep the rest for later', () => {
    const keys = new HeldKeys();
    keys.press('KeyD', 0);
    keys.read(1000, 250, true);
    expect(keys.held('KeyD')).toBe(250);
    keys.release('KeyD', 1000);
    keys.read(1100, 250, true);
    expect(keys.held('KeyD')).toBe(0);
  });

  it('ignores the repeats a held key sends', () => {
    const keys = new HeldKeys();
    keys.press('KeyD', 1000);
    keys.press('KeyD', 1500);
    keys.read(2000, 5000, true);
    expect(keys.held('KeyD')).toBe(1000);
  });

  it('leaves a press stamped after the reading to the next one', () => {
    const keys = new HeldKeys();
    keys.press('KeyD', 1004);
    keys.read(1000, 250, true);
    expect(keys.held('KeyD')).toBe(0);
    keys.read(1016, 250, true);
    expect(keys.held('KeyD')).toBe(12);
  });

  it('throws held time away while it is not counting, and does not save it up', () => {
    const keys = new HeldKeys();
    keys.press('KeyD', 1000);
    keys.read(1100, 250, false);
    expect(keys.held('KeyD')).toBe(0);
    keys.read(1200, 250, false);
    // Counting again: only the time since the last reading is there.
    keys.read(1300, 250, true);
    expect(keys.held('KeyD')).toBe(100);
  });

  it('keeps what is owed for the next reading when there is no time to count it in', () => {
    const keys = new HeldKeys();
    keys.press('KeyD', 900);
    keys.release('KeyD', 950);
    keys.read(1000, 0, true);
    expect(keys.held('KeyD')).toBe(0);
    keys.read(1016, 250, true);
    expect(keys.held('KeyD')).toBe(50);
  });

  it('forgets every key when cleared, and a key up that follows means nothing', () => {
    const keys = new HeldKeys();
    keys.press('KeyD', 1000);
    keys.clear();
    expect(keys.release('KeyD', 1050)).toBe(false);
    keys.read(1100, 250, true);
    expect(keys.held('KeyD')).toBe(0);
  });
});
