/**
 * Post-raid Tactical Coach: gives players concise, actionable upgrade or
 * combat-counter recommendations immediately after every raid based on their
 * Sigil outcome, active Campaign mission mutators, and live Warden Chronicle.
 */
import { EXPEDITION_RELICS, relicById } from '@shattersky/data';
import type { CampaignMission } from './campaign.ts';
import {
  MAX_EQUIPPED_RELICS,
  availableTalentPoints,
  factionResonances,
  type RaidRewardReceipt,
  type WardenChronicle,
} from './chronicle.ts';

export type CoachActionKind = 'forge' | 'vault' | 'campaign' | null;

export interface TacticalAdvice {
  readonly headline: string;
  readonly tip: string;
  readonly action: CoachActionKind;
  readonly actionLabel: string | null;
}

export interface TacticalAdviceInput {
  readonly sigils: number;
  readonly destroyed: number;
  readonly destructible: number;
  readonly mission: CampaignMission | null;
  readonly chronicle: WardenChronicle;
  readonly receipt: RaidRewardReceipt | null;
  readonly usedParagon?: boolean;
}

/** Computes one high-signal post-raid coaching recommendation tailored to the player's current state. */
export function postRaidAdvice(input: TacticalAdviceInput): TacticalAdvice {
  const { sigils, mission, chronicle, receipt } = input;
  const totalKeys = chronicle.keys.ironwood + chronicle.keys.gilded + chronicle.keys.mythic;
  const availTalents = availableTalentPoints(chronicle);
  const ownedIds = Object.keys(chronicle.ownedRelics);
  const unequippedOwned = ownedIds.filter((id) => !chronicle.equippedRelics.includes(id));

  // 1. Defeat or partial clear (< 3 Sigils): prioritize immediate power upgrades, then tactical counters.
  if (sigils < 3) {
    if (availTalents > 0) {
      return {
        headline: 'Unspent Warden Talent Point',
        tip: `You have ${availTalents} Talent Point${availTalents > 1 ? 's' : ''} ready — invest in Vanguard or Artificer to boost your squads & Boss damage.`,
        action: 'forge',
        actionLabel: 'Spend Talent Point',
      };
    }

    if (chronicle.equippedRelics.length < MAX_EQUIPPED_RELICS && unequippedOwned.length > 0) {
      return {
        headline: 'Empty Sky-Relic Socket',
        tip: `Socket your unequipped Sky-Relic in War-Forge to add passive damage, speed, or cooldown power to every Campaign raid.`,
        action: 'forge',
        actionLabel: 'Equip Sky-Relic',
      };
    }

    // Check if the player owns >=2 relics of one faction but has no active resonance yet.
    if (factionResonances(chronicle.equippedRelics).length === 0 && ownedIds.length >= 2) {
      const counts = new Map<string, number>();
      for (const id of ownedIds) {
        const def = relicById(id);
        if (def !== undefined) counts.set(def.faction, (counts.get(def.faction) ?? 0) + 1);
      }
      for (const count of counts.values()) {
        if (count >= 2) {
          return {
            headline: 'Awaken Faction Resonance',
            tip: 'Use a 1-click Faction Preset in War-Forge → Sky-Relics to equip 2+ matching relics and unlock a Resonance set bonus!',
            action: 'forge',
            actionLabel: 'Activate Resonance',
          };
        }
      }
    }

    if (chronicle.crowns >= 120) {
      return {
        headline: 'War-Forge Upgrade Ready',
        tip: `You hold ${chronicle.crowns} Starfire Crowns — forge higher troop or Invocation ranks in War-Forge to punch deeper into defenses.`,
        action: 'forge',
        actionLabel: 'Upgrade in War-Forge',
      };
    }

    if (totalKeys > 0) {
      return {
        headline: 'Vault Chest Ready to Unseal',
        tip: `You hold ${totalKeys} Vault Key${totalKeys > 1 ? 's' : ''} — open an Astrolabe Chest for Crowns, Astral Dust, and Rare/Legendary Sky-Relics!`,
        action: 'vault',
        actionLabel: 'Open Vault Chest',
      };
    }

    if (mission !== null) {
      if (mission.mutatorIds.includes('reinforcedWalls')) {
        return {
          headline: 'Tactical Counter · Reinforced Walls',
          tip: 'Lead with Tuskrams or cast Tremor on the perimeter walls before committing ranged Glintshots into the breach.',
          action: null,
          actionLabel: null,
        };
      }
      if (mission.mutatorIds.includes('volatileTraps')) {
        return {
          headline: 'Tactical Counter · Volatile Traps',
          tip: 'Send a sacrificial Kindling vanguard ahead to spring Snapmines & Launch Plates before landing your core army.',
          action: null,
          actionLabel: null,
        };
      }
      if (mission.mutatorIds.includes('overchargedSpires') && !mission.isBoss) {
        return {
          headline: 'Tactical Counter · Overcharged Spires',
          tip: 'Cast Stasis or Starstrike on clustered Watchspires & Sunlances so your vanguard breaches untouched.',
          action: null,
          actionLabel: null,
        };
      }
      if (mission.isBoss) {
        return {
          headline: 'Boss Fortress Counter',
          tip: 'Hold Battle Hymn and your Paragon Ultimate until the Boss Titan exposes its weak point in Phase II, then Rally Flare your fleet onto it!',
          action: null,
          actionLabel: null,
        };
      }
      if (input.usedParagon === false) {
        return {
          headline: 'Deploy Your Paragon Early',
          tip: 'Land your Paragon right behind your vanguard Cragbacks — Paragon abilities turn tight mid-raid stalemates into 3-Sigil sweeps.',
          action: null,
          actionLabel: null,
        };
      }
    }

    return {
      headline: 'Tactical Debrief',
      tip: 'Drop Cragbacks first to absorb Watchspire fire, flank with Glintshots, and use your Rally Flare (H) to focus the Starheart.',
      action: null,
      actionLabel: null,
    };
  }

  // 2. Flawless 3-Sigil Victory: celebrate and point toward next exciting dopamine milestone!
  if (receipt?.leveledUp) {
    return {
      headline: 'Warden Ascended!',
      tip: 'Your new Talent Point and Gilded Key are waiting — spend your point in War-Forge or unseal a Vault Chest!',
      action: 'forge',
      actionLabel: 'Spend Talent Point',
    };
  }

  if (totalKeys > 0) {
    return {
      headline: 'Flawless 3-Sigil Blitz!',
      tip: `Clean sweep! Unseal your Astrolabe Vault (${totalKeys} key${totalKeys > 1 ? 's' : ''} ready) to chase Legendary Sky-Relics and build Faction Resonances.`,
      action: 'vault',
      actionLabel: 'Open Vault Chest',
    };
  }

  if (mission !== null) {
    const ownedCount = ownedIds.length;
    if (ownedCount < EXPEDITION_RELICS.length && chronicle.crowns >= 260) {
      return {
        headline: 'Mastery Confirmed!',
        tip: 'Revisit War-Forge to push your favorite squads toward Rank V, or challenge Heroic / Mythic difficulty in Sky-Conquest for up to 1.85× loot!',
        action: 'forge',
        actionLabel: 'Visit War-Forge',
      };
    }
    return {
      headline: 'Flawless 3-Sigil Victory!',
      tip: 'Heroic & Mythic difficulties in Sky-Conquest award +40% to +85% Crowns, Astral Dust, and Gilded/Mythic Vault Keys!',
      action: 'campaign',
      actionLabel: 'View Sky-Conquest',
    };
  }

  return {
    headline: 'Total Annihilation!',
    tip: 'Commanding 3-Sigil sweep — test your fleet in Sky-Conquest Boss Fortresses or Endless Sky-Expedition!',
    action: null,
    actionLabel: null,
  };
}
