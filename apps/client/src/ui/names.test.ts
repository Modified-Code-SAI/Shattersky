import { describe, expect, it } from 'vitest';
import { distinctNames, seatName } from './names.ts';

describe('the name of a seat', () => {
  it('is the seat number against the computer', () => {
    expect(seatName(1, null)).toBe('Warden 2');
  });

  it('is the name the Warden gave', () => {
    expect(seatName(1, ['Ansel', 'Brindle'])).toBe('Brindle');
  });

  it('is the seat number for a seat nobody named', () => {
    expect(seatName(2, ['Ansel', 'Brindle', null])).toBe('Warden 3');
    expect(seatName(3, ['Ansel', 'Brindle', null])).toBe('Warden 4');
    expect(seatName(0, [''])).toBe('Warden 1');
  });
});

describe('names that tell seats apart', () => {
  it('leaves different names alone', () => {
    expect(distinctNames(['Ansel', 'Brindle', null])).toEqual(['Ansel', 'Brindle', null]);
  });

  it('numbers two Wardens who gave the same name', () => {
    expect(distinctNames(['Warden', 'Warden'])).toEqual(['Warden 1', 'Warden 2']);
    expect(distinctNames(['Ansel', 'Brindle', 'Ansel'])).toEqual(['Ansel 1', 'Brindle', 'Ansel 3']);
  });

  it('gives a seat with no name none', () => {
    expect(distinctNames([null, '', 'Ansel'])).toEqual([null, null, 'Ansel']);
  });
});
