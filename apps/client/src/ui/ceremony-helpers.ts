/**
 * Pure formatting helpers for F23 (Ceremonies) and F24 (Portrait-Backed Captions).
 * Kept DOM-free so Vitest can verify caption parsing and ceremony presentation rules.
 */
import { BOSS_CALLOUTS } from '../audio/callouts.ts';
import { PARAGON_THEMES, type ParagonId } from '../game/paragons.ts';
import { BIOMES } from '../render/biomes.ts';
import type { CaptionSpeaker, CeremonyModel } from './model.ts';

export interface ParsedCaption {
  readonly showPortrait: boolean;
  readonly paragon: ParagonId | null;
  readonly speakerName: string | null;
  readonly body: string;
}

export interface CeremonyDisplay {
  readonly kicker: string;
  readonly title: string;
  readonly subtitle: string | null;
  readonly quote: string | null;
  readonly sigilCount: number;
  readonly accent: string;
  readonly biomeName: string | null;
  readonly paragon: ParagonId | null;
}

const PARAGON_SPEAKERS = new Set<string>(['orrinVale', 'vessaKirin', 'isoldeWren', 'solMaren']);

export function isParagonSpeaker(speaker: CaptionSpeaker | null): speaker is ParagonId {
  return speaker !== null && PARAGON_SPEAKERS.has(speaker);
}

/**
 * Splits a Paragon caption (`"Orrin Vale: The mountain has come to you."`) into
 * speaker label + spoken body WITHOUT ever duplicating the speaker prefix that
 * `main.tsx` already prepended.
 *
 * Announcer and non-Paragon captions return `showPortrait: false` and keep `body`
 * strictly identical to `text` so plain-text E2E contracts hold verbatim.
 */
export function parseCaption(text: string, speaker: CaptionSpeaker | null): ParsedCaption {
  if (!isParagonSpeaker(speaker)) {
    return {
      showPortrait: false,
      paragon: null,
      speakerName: null,
      body: text,
    };
  }
  const sep = text.indexOf(': ');
  if (sep > 0) {
    const speakerName = text.slice(0, sep).trim();
    const body = text.slice(sep + 2);
    if (speakerName.length > 0 && body.length > 0) {
      return {
        showPortrait: true,
        paragon: speaker,
        speakerName,
        body,
      };
    }
  }
  return {
    showPortrait: true,
    paragon: speaker,
    speakerName: null,
    body: text,
  };
}

/**
 * Normalizes a `CeremonyModel` into presentation fields for `Ceremony.tsx`.
 */
export function ceremonyDisplay(ceremony: CeremonyModel): CeremonyDisplay {
  const biomeMeta = ceremony.biome !== undefined ? BIOMES[ceremony.biome] : null;
  const paragon = ceremony.paragon ?? null;
  const paragonTheme = paragon !== null ? PARAGON_THEMES[paragon] : null;

  if (ceremony.kind === 'bossIntro') {
    const bossScript = ceremony.bossId !== undefined ? BOSS_CALLOUTS[ceremony.bossId] : undefined;
    const rawSubtitle = ceremony.subtitle?.trim() ?? '';
    const bossQuote = bossScript?.intro ?? null;
    // Avoid repeating the quote if `subtitle` already equals the boss intro quote.
    const quote = bossQuote !== null && bossQuote !== rawSubtitle ? bossQuote : null;
    const subtitle = rawSubtitle.length > 0 ? rawSubtitle : (bossScript?.commander ?? null);
    return {
      kicker: biomeMeta !== null ? `${biomeMeta.name} · Boss Fortress` : 'Boss Fortress',
      title: ceremony.title,
      subtitle,
      quote,
      sigilCount: 0,
      accent: biomeMeta?.accentHex ?? paragonTheme?.accent ?? '#f4cd78',
      biomeName: biomeMeta?.name ?? null,
      paragon,
    };
  }

  const trimmedSubtitle = ceremony.subtitle?.trim() ?? '';
  const nonEmptySubtitle = trimmedSubtitle.length > 0 ? trimmedSubtitle : null;

  if (ceremony.kind === 'sigil') {
    const count = Math.max(1, Math.min(3, Math.round(ceremony.sigilCount ?? 1)));
    const kicker =
      count >= 3
        ? 'Total Ruin · III / III'
        : count === 2
          ? 'Sigil Claimed · II / III'
          : 'Sigil Claimed · I / III';
    return {
      kicker,
      title: ceremony.title,
      subtitle: nonEmptySubtitle,
      quote: null,
      sigilCount: count,
      accent: count >= 3 ? '#ffe082' : '#f4cd78',
      biomeName: null,
      paragon: null,
    };
  }

  return {
    kicker: 'Stronghold Ascension',
    title: ceremony.title,
    subtitle: nonEmptySubtitle,
    quote: null,
    sigilCount: 0,
    accent: paragonTheme?.accent ?? '#7ac7f0',
    biomeName: biomeMeta?.name ?? null,
    paragon,
  };
}
