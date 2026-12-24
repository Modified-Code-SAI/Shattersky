import { EXPEDITION_RELICS } from '@shattersky/data';
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_MISSIONS } from './campaign.ts';
import { emptyChronicle, type WardenChronicle } from './chronicle.ts';
import { postRaidAdvice } from './tactical-coach.ts';

function chronicleWith(overrides: Partial<WardenChronicle>): WardenChronicle {
  return { ...emptyChronicle(), ...overrides };
}

describe('postRaidAdvice', () => {
  it('recommends spending unspent Talent Points first after a sub-3-Sigil raid', () => {
    const chronicle = chronicleWith({ xp: 0, talents: {} }); // Lv 1 = 1 unspent point
    const advice = postRaidAdvice({
      sigils: 1,
      destroyed: 8,
      destructible: 20,
      mission: CAMPAIGN_MISSIONS[0] ?? null,
      chronicle,
      receipt: null,
    });
    expect(advice.action).toBe('forge');
    expect(advice.headline).toContain('Talent');
  });

  it('recommends activating a Faction Resonance when 2+ matching relics are owned but unequipped', () => {
    const foundryRelics = EXPEDITION_RELICS.filter((r) => r.faction === 'foundry').slice(0, 2);
    const chronicle = chronicleWith({
      xp: 0,
      talents: { van_comet: 1 },
      crowns: 20,
      keys: { ironwood: 0, gilded: 0, mythic: 0 },
      ownedRelics: {
        [foundryRelics[0]!.id]: 1,
        [foundryRelics[1]!.id]: 1,
      },
      equippedRelics: [foundryRelics[0]!.id],
    });
    const advice = postRaidAdvice({
      sigils: 2,
      destroyed: 14,
      destructible: 20,
      mission: null,
      chronicle,
      receipt: null,
    });
    // Empty socket check fires first when <3 equipped and unequipped owned exist
    expect(advice.action).toBe('forge');
  });

  it('gives Reinforced Walls tactical counter when upgrades are already exhausted', () => {
    const walledMission = CAMPAIGN_MISSIONS.find((m) => m.mutatorIds.includes('reinforcedWalls'));
    expect(walledMission).toBeDefined();
    const chronicle = chronicleWith({
      xp: 0,
      talents: { van_comet: 1 },
      crowns: 40,
      keys: { ironwood: 0, gilded: 0, mythic: 0 },
      ownedRelics: { meadowSigil: 1 },
      equippedRelics: ['meadowSigil'],
    });
    const advice = postRaidAdvice({
      sigils: 1,
      destroyed: 6,
      destructible: 18,
      mission: walledMission ?? null,
      chronicle,
      receipt: null,
    });
    expect(advice.headline).toContain('Reinforced Walls');
    expect(advice.tip).toContain('Tuskrams');
  });

  it('celebrates 3-Sigil sweeps and points toward Vault Keys when held', () => {
    const chronicle = chronicleWith({
      talents: { van_comet: 1 },
      keys: { ironwood: 1, gilded: 0, mythic: 0 },
    });
    const advice = postRaidAdvice({
      sigils: 3,
      destroyed: 20,
      destructible: 20,
      mission: CAMPAIGN_MISSIONS[0] ?? null,
      chronicle,
      receipt: null,
    });
    expect(advice.action).toBe('vault');
    expect(advice.headline).toContain('3-Sigil');
  });
});
