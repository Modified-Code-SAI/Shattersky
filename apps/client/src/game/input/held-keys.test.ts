import { describe, expect, it } from 'vitest';
import { HeldKeys, LONGEST_HOLD_MS } from './held-keys.ts';

describe('HeldKeys', () => {
  it('counts a key held right through as all the time since the last reading', () => {
    const keys = new HeldKeys();
    keys.press('KeyD', 990);
    keys.read(1000, true);
    expect(keys.held('KeyD')).toBe(10);
    keys.read(1016, true);
    expect(keys.held('KeyD')).toBe(16);
    expect(keys.held('KeyA')).toBe(0);
  });

  it('counts a key that went down part way through from when it went down', () => {
    const keys = new HeldKeys();
    keys.read(1000, true);
    keys.press('KeyD', 1015);
    keys.read(1020, true);
    expect(keys.held('KeyD')).toBe(5);
  });

  it('counts a key that came up part way through until it came up', () => {
    const keys = new HeldKeys();
    keys.press('KeyD', 900);
    keys.read(1000, true);
    expect(keys.release('KeyD', 1005)).toBe(true);
    keys.read(1020, true);
    expect(keys.held('KeyD')).toBe(5);
    keys.read(1040, true);
    expect(keys.held('KeyD')).toBe(0);
  });

  it('still counts a tap that went down and came up between two slow frames', () => {
    const keys = new HeldKeys();
    keys.read(1000, true);
    keys.press('KeyE', 1050);
    keys.release('KeyE', 1150);
    keys.read(1400, true);
    expect(keys.held('KeyE')).toBe(100);
  });

  it('adds up two taps between readings', () => {
    const keys = new HeldKeys();
    keys.read(1000, true);
    keys.press('KeyE', 1010);
    keys.release('KeyE', 1030);
    keys.press('KeyE', 1050);
    keys.release('KeyE', 1070);
    keys.read(1100, true);
    expect(keys.held('KeyE')).toBe(40);
  });

  // The build server did this. Its browser was behind, so it handed a frame a
  // time one screen refresh after the frame before, though a key had gone
  // down and come up in between. Only 17 ms of a 400 ms hold moved the camera.
  it('counts a whole hold heard between two readings stamped one refresh apart', () => {
    const keys = new HeldKeys();
    keys.read(1000, true);
    keys.press('KeyD', 1100);
    keys.release('KeyD', 1500);
    keys.read(1016.7, true);
    expect(keys.held('KeyD')).toBe(400);
    keys.read(1033.4, true);
    expect(keys.held('KeyD')).toBe(0);
  });

  it('counts a hold in full when the readings fall behind it, a part at a time', () => {
    const keys = new HeldKeys();
    keys.read(1000, true);
    keys.press('KeyA', 1010);
    // Each reading is stamped earlier than the key events already heard.
    keys.read(1200, true);
    let total = keys.held('KeyA');
    keys.release('KeyA', 3510);
    keys.read(1217, true);
    total += keys.held('KeyA');
    keys.read(4000, true);
    total += keys.held('KeyA');
    expect(total).toBe(2500);
  });

  it('counts a key for no more than the longest hold in one reading, and drops the rest', () => {
    const keys = new HeldKeys();
    keys.press('KeyD', 0);
    keys.read(60_000, true);
    expect(keys.held('KeyD')).toBe(LONGEST_HOLD_MS);
    keys.release('KeyD', 60_000);
    keys.read(60_100, true);
    expect(keys.held('KeyD')).toBe(0);
  });

  it('ignores the repeats a held key sends', () => {
    const keys = new HeldKeys();
    keys.press('KeyD', 1000);
    keys.press('KeyD', 1500);
    keys.read(1900, true);
    expect(keys.held('KeyD')).toBe(900);
  });

  it('leaves a press stamped after the reading to the next one', () => {
    const keys = new HeldKeys();
    keys.press('KeyD', 1004);
    keys.read(1000, true);
    expect(keys.held('KeyD')).toBe(0);
    keys.read(1016, true);
    expect(keys.held('KeyD')).toBe(12);
  });

  it('throws held time away while it is not counting, and does not save it up', () => {
    const keys = new HeldKeys();
    keys.press('KeyD', 1000);
    keys.read(1100, false);
    expect(keys.held('KeyD')).toBe(0);
    keys.read(1200, false);
    // Counting again: only the time since the last reading is there.
    keys.read(1300, true);
    expect(keys.held('KeyD')).toBe(100);
  });

  it('counts a key that came up before the reading, however close the readings are', () => {
    const keys = new HeldKeys();
    keys.press('KeyD', 900);
    keys.release('KeyD', 950);
    keys.read(1000, true);
    expect(keys.held('KeyD')).toBe(50);
    keys.read(1000, true);
    expect(keys.held('KeyD')).toBe(0);
  });

  it('forgets every key when cleared, and a key up that follows means nothing', () => {
    const keys = new HeldKeys();
    keys.press('KeyD', 1000);
    keys.clear();
    expect(keys.release('KeyD', 1050)).toBe(false);
    keys.read(1100, true);
    expect(keys.held('KeyD')).toBe(0);
  });
});
