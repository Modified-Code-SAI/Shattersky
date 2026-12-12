/**
 * Dramatic non-blocking ceremony banner (F23):
 * - Sigil Seal Stamps (1–3 escalating brass seals)
 * - Boss Fortress Encounter Intro (biome crest, commander title, opening taunt & defender portrait)
 * - Stronghold Ascension Tier-Up reveal
 *
 * Strictly `pointer-events: none` and compositor-only animations (`opacity`/`transform`).
 */
import { ceremonyDisplay } from './ceremony-helpers.ts';
import { BrassCrest, CornerFiligree } from './Filigree.tsx';
import { SigilIcon } from './Icons.tsx';
import type { CeremonyModel } from './model.ts';
import { portraitOf } from './portraits.ts';

const SIGIL_SLOTS = [1, 2, 3] as const;

export function Ceremony({ ceremony }: { ceremony: CeremonyModel }) {
  const display = ceremonyDisplay(ceremony);
  const defenderPortrait = display.paragon !== null ? portraitOf(display.paragon) : null;

  return (
    <div
      key={ceremony.id}
      class={`ceremony-banner ceremony-${ceremony.kind}`}
      role="status"
      aria-live="polite"
      data-testid="ceremony-banner"
      data-ceremony={ceremony.kind}
      style={{ '--ceremony-accent': display.accent }}
    >
      <CornerFiligree variant="ceremony" />
      <div class="ceremony-inner">
        {defenderPortrait !== null ? (
          <div class="ceremony-avatar" aria-hidden="true">
            <img
              src={defenderPortrait}
              alt=""
              width="192"
              height="192"
              draggable={false}
              class="ceremony-avatar-img"
            />
          </div>
        ) : null}
        <div class="ceremony-copy">
          <span class="ceremony-kicker">{display.kicker}</span>
          <strong class="ceremony-title">{display.title}</strong>
          {ceremony.kind === 'sigil' ? (
            <div class="ceremony-sigils" aria-hidden="true">
              {SIGIL_SLOTS.map((slot) => (
                <span
                  key={slot}
                  class={
                    slot === display.sigilCount
                      ? 'ceremony-sigil-slot stamped'
                      : slot < display.sigilCount
                        ? 'ceremony-sigil-slot earned'
                        : 'ceremony-sigil-slot'
                  }
                >
                  <SigilIcon earned={slot <= display.sigilCount} />
                </span>
              ))}
            </div>
          ) : null}
          {display.subtitle !== null ? (
            <span class="ceremony-subtitle">{display.subtitle}</span>
          ) : null}
          {display.quote !== null ? (
            <p class="ceremony-quote">&ldquo;{display.quote}&rdquo;</p>
          ) : null}
        </div>
      </div>
      <BrassCrest className="ceremony-crest" />
    </div>
  );
}
