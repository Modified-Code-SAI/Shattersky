import { GAME_DATA } from '@shattersky/data';
import { MAX_NAME_LENGTH, PROTOCOL_VERSION } from '@shattersky/protocol';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NAME,
  MAX_MESSAGE_LENGTH,
  cleanCode,
  cleanName,
  parseClientMessage,
} from './parse.ts';

const versions = { protocolVersion: PROTOCOL_VERSION, contentVersion: GAME_DATA.contentVersion };
const parse = (value: unknown) => parseClientMessage(JSON.stringify(value));

describe('reading a message', () => {
  it('takes every message a client may send', () => {
    const messages = [
      { type: 'createMatch', ...versions, name: 'Anna', mode: 'teams', seats: 4, length: 'quick' },
      {
        type: 'createMatch',
        ...versions,
        name: 'Anna',
        mode: 'duel',
        seats: 2,
        length: 'quick',
        durationMs: 10 * 60_000,
      },
      {
        type: 'createMatch',
        ...versions,
        name: 'Anna',
        mode: 'expedition',
        seats: 2,
        length: 'quick',
        expeditionStage: 3,
      },
      {
        type: 'findMatch',
        ...versions,
        name: 'Anna',
        mode: 'expedition',
        seats: 2,
        length: 'quick',
        expeditionStage: 5,
      },
      { type: 'joinMatch', ...versions, name: 'Ben', code: 'bcdfg' },
      { type: 'spectateMatch', ...versions, name: 'Watcher', code: 'bcdfg' },
      { type: 'hello', ...versions, matchId: 'BCDFG', token: 'abc' },
      { type: 'takeSeat', seat: 3 },
      { type: 'startMatch' },
      { type: 'leave' },
      { type: 'command', seq: 1, command: { type: 'trainSquad', unitType: 'kindling' } },
      { type: 'checksum', tick: 20, checksum: 4294967295 },
      { type: 'ping', sentAt: 1234.5 },
    ];
    for (const message of messages) expect(parse(message)).toEqual(message);
  });

  it('leaves behind whatever a message should not have', () => {
    expect(parse({ type: 'startMatch', player: 0, admin: true })).toEqual({ type: 'startMatch' });
    expect(parse({ type: 'takeSeat', seat: 1, token: 'x' })).toEqual({ type: 'takeSeat', seat: 1 });
  });

  it('refuses what is not a message', () => {
    const bad: unknown[] = [
      null,
      7,
      'startMatch',
      [],
      {},
      { type: 'dance' },
      { type: 'createMatch', ...versions, name: 'A', mode: 'campaign', seats: 2, length: 'quick' },
      { type: 'createMatch', ...versions, name: 'A', mode: 'duel', seats: 5, length: 'quick' },
      { type: 'createMatch', ...versions, name: 'A', mode: 'duel', seats: 2, length: 'endless' },
      {
        type: 'createMatch',
        ...versions,
        name: 'A',
        mode: 'expedition',
        seats: 2,
        length: 'quick',
        expeditionStage: 0,
      },
      {
        type: 'createMatch',
        ...versions,
        name: 'A',
        mode: 'expedition',
        seats: 2,
        length: 'quick',
        expeditionStage: 6,
      },
      {
        type: 'findMatch',
        ...versions,
        name: 'A',
        mode: 'expedition',
        seats: 2,
        length: 'quick',
        expeditionStage: 1.5,
      },
      {
        type: 'createMatch',
        ...versions,
        name: 'A',
        mode: 'duel',
        seats: 2,
        length: 'quick',
        durationMs: 60_000,
      },
      {
        type: 'createMatch',
        ...versions,
        name: 'A',
        mode: 'duel',
        seats: 2,
        length: 'quick',
        durationMs: 300_025,
      },
      { type: 'createMatch', name: 'A', mode: 'duel', seats: 2, length: 'quick' },
      { type: 'joinMatch', ...versions, name: 7, code: 'BCDFG' },
      { type: 'joinMatch', ...versions, name: 'A', code: 'B'.repeat(500) },
      { type: 'spectateMatch', name: 'Watcher', code: 'BCDFG' },
      { type: 'spectateMatch', ...versions, name: 'Watcher', code: 123 },
      { type: 'hello', ...versions, matchId: 'BCDFG' },
      { type: 'takeSeat', seat: 4 },
      { type: 'takeSeat', seat: -1 },
      { type: 'checksum', tick: 1.5, checksum: 1 },
      { type: 'ping', sentAt: 'now' },
    ];
    for (const value of bad) expect(parse(value)).toBeNull();
    expect(parseClientMessage('{"type":"ping","sentAt":1e999}')).toBeNull();
    expect(parseClientMessage('{')).toBeNull();
    expect(parseClientMessage(' '.repeat(MAX_MESSAGE_LENGTH + 1))).toBeNull();
  });

  it('takes a command only as small, plain, whole-number data of a type the game has', () => {
    const command = (inside: unknown) => parse({ type: 'command', seq: 1, command: inside });
    expect(command({ type: 'trainSquad', unitType: 'kindling' })).not.toBeNull();
    expect(
      command({ type: 'landSquad', at: { x: -65536, y: 0 }, firstTarget: null }),
    ).not.toBeNull();

    expect(command({ type: 'noSuchCommand' })).toBeNull();
    expect(command({ unitType: 'kindling' })).toBeNull();
    expect(command('trainSquad')).toBeNull();
    expect(command({ type: 'trainSquad', count: 0.5 })).toBeNull();
    expect(command({ type: 'trainSquad', unitType: 'k'.repeat(500) })).toBeNull();
    expect(command({ type: 'trainSquad', list: Array.from({ length: 100 }, () => 1) })).toBeNull();
    let deep: unknown = 1;
    for (let i = 0; i < 10; i++) deep = { deeper: deep };
    expect(command({ type: 'trainSquad', deep })).toBeNull();
    expect(
      parseClientMessage(
        '{"type":"command","seq":1,"command":{"type":"trainSquad","__proto__":{"x":1}}}',
      ),
    ).toBeNull();
    expect(parse({ type: 'command', seq: 0, command: { type: 'retreat' } })).toBeNull();
    // Bulk wall upgrades allow up to MAX_BULK_STRUCTURES entries on `structures`, while unknown arrays stay capped.
    expect(
      command({
        type: 'upgradeStructures',
        structures: Array.from({ length: 60 }, (_, i) => i + 1),
      }),
    ).not.toBeNull();
    expect(
      parse({
        type: 'teamPing',
        kind: 'attack',
        island: 2,
        at: { x: 65536, y: 131072 },
        target: null,
      }),
    ).toEqual({
      type: 'teamPing',
      kind: 'attack',
      island: 2,
      at: { x: 65536, y: 131072 },
      target: null,
    });
    expect(parse({ type: 'teamChat', text: '  Push   east!  ' })).toEqual({
      type: 'teamChat',
      text: 'Push east!',
    });
    expect(parse({ type: 'teamChat', text: '   ' })).toBeNull();
  });
});

describe('names and codes', () => {
  it('tidies a name and cuts it to what the game shows', () => {
    expect(cleanName('  Anna   of\tthe  Sky ')).toBe('Anna of the Sky');
    expect(cleanName('Ben\u0000\u0007​')).toBe('Ben');
    expect(cleanName('   ')).toBe(DEFAULT_NAME);
    expect(Array.from(cleanName('x'.repeat(50)))).toHaveLength(MAX_NAME_LENGTH);
    // A name is cut by whole characters, never through the middle of one.
    expect(cleanName('🌩'.repeat(40))).toBe('🌩'.repeat(MAX_NAME_LENGTH));
  });

  it('reads a code however it was typed', () => {
    expect(cleanCode(' bc dfg\n')).toBe('BCDFG');
  });

  it('blocks egregious slurs and strips bidi/combining spam while keeping creative Warden names', () => {
    // Blocked egregious slurs, leetspeak obfuscations, and hate symbols fall back to DEFAULT_NAME.
    expect(cleanName('n1gg3r')).toBe(DEFAULT_NAME);
    expect(cleanName('f 4 g g 0 t')).toBe(DEFAULT_NAME);
    expect(cleanName('Nazi')).toBe(DEFAULT_NAME);
    expect(cleanName('卐Sky')).toBe(DEFAULT_NAME);

    // Strips bidi override characters and caps excessive combining marks (Zalgo).
    expect(cleanName('Sky\u202Eblade')).toBe('Skyblade');
    expect(cleanName('A\u0301\u0302\u0303\u0304\u0305B')).toBe('A\u0301\u0302B');

    // Preserves normal creative Warden names without false positives.
    for (const safe of [
      'Knight',
      'Nightfall',
      'Cassandra',
      'Tycoon',
      'Spiced',
      'Con',
      'Stormwarden',
      'Bastion',
    ]) {
      expect(cleanName(safe)).toBe(safe);
    }
  });
});
