import { describe, expect, it } from 'vitest';
import { ceremonyDisplay, isParagonSpeaker, parseCaption } from './ceremony-helpers.ts';

describe('ceremony-helpers', () => {
  it('identifies only the 4 Paragon speakers for portrait captions', () => {
    expect(isParagonSpeaker('orrinVale')).toBe(true);
    expect(isParagonSpeaker('vessaKirin')).toBe(true);
    expect(isParagonSpeaker('isoldeWren')).toBe(true);
    expect(isParagonSpeaker('solMaren')).toBe(true);
    expect(isParagonSpeaker('announcer')).toBe(false);
    expect(isParagonSpeaker('bossCommander')).toBe(false);
    expect(isParagonSpeaker(null)).toBe(false);
  });

  it('keeps announcer and boss captions plain-text without portrait badge', () => {
    expect(parseCaption('The assault begins.', 'announcer')).toEqual({
      showPortrait: false,
      paragon: null,
      speakerName: null,
      body: 'The assault begins.',
    });
    expect(parseCaption('Victory. The raid is won.', null)).toEqual({
      showPortrait: false,
      paragon: null,
      speakerName: null,
      body: 'Victory. The raid is won.',
    });
    expect(parseCaption('Warden Aurelia: "Test your steel!"', 'bossCommander')).toEqual({
      showPortrait: false,
      paragon: null,
      speakerName: null,
      body: 'Warden Aurelia: "Test your steel!"',
    });
  });

  it('splits pre-prefixed Paragon captions without duplicating the speaker name', () => {
    const parsed = parseCaption('Orrin Vale: The mountain has come to you.', 'orrinVale');
    expect(parsed).toEqual({
      showPortrait: true,
      paragon: 'orrinVale',
      speakerName: 'Orrin Vale',
      body: 'The mountain has come to you.',
    });

    const unprefixed = parseCaption('Storm approaches.', 'vessaKirin');
    expect(unprefixed).toEqual({
      showPortrait: true,
      paragon: 'vessaKirin',
      speakerName: null,
      body: 'Storm approaches.',
    });
  });

  it('formats bossIntro, sigil, and ascension ceremony models cleanly', () => {
    const boss = ceremonyDisplay({
      id: 1,
      kind: 'bossIntro',
      title: 'Crown of Highmeadow',
      subtitle: 'Warden Aurelia defends this spire',
      bossId: 'highmeadowBoss',
      biome: 'highmeadow',
      paragon: 'orrinVale',
    });
    expect(boss.kicker).toBe('Highmeadow · Boss Fortress');
    expect(boss.title).toBe('Crown of Highmeadow');
    expect(boss.subtitle).toBe('Warden Aurelia defends this spire');
    expect(boss.quote).toContain('Highmeadow has stood a century');
    expect(boss.paragon).toBe('orrinVale');

    const sigil = ceremonyDisplay({
      id: 2,
      kind: 'sigil',
      title: 'Ruin',
      sigilCount: 3,
    });
    expect(sigil.sigilCount).toBe(3);
    expect(sigil.kicker).toContain('III / III');

    const asc = ceremonyDisplay({
      id: 3,
      kind: 'ascension',
      title: 'Tier III Reached',
      subtitle: 'New defenses unlocked',
    });
    expect(asc.kicker).toBe('Stronghold Ascension');
    expect(asc.subtitle).toBe('New defenses unlocked');
  });
});
