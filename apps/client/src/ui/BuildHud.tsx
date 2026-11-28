/**
 * The build drawer: every piece by category, what is selected on the island,
 * and the blueprint buttons.
 */
import type { StructureCategory } from '@shattersky/data';
import type { UiActions } from './actions.ts';
import { roman } from './format.ts';
import type { BuildModel, DrawerCardModel } from './model.ts';

const CATEGORY_NAMES: Record<StructureCategory, string> = {
  core: 'Starheart',
  defense: 'Defenses',
  wall: 'Walls',
  trap: 'Traps',
  resource: 'Economy',
  army: 'Army',
};

const TIERS = [1, 2, 3, 4, 5];

/** The drawer's cards, kept in order and split where the category changes. */
function byCategory(cards: readonly DrawerCardModel[]): DrawerCardModel[][] {
  const groups: DrawerCardModel[][] = [];
  for (const card of cards) {
    const last = groups[groups.length - 1];
    if (last?.[0]?.category === card.category) last.push(card);
    else groups.push([card]);
  }
  return groups;
}

function PieceCard({ card, actions }: { card: DrawerCardModel; actions: UiActions }) {
  const note =
    card.lockedUntilTier !== null
      ? `Unlocks at tier ${roman(card.lockedUntilTier)}`
      : `${card.footprint.w} by ${card.footprint.h} tiles`;
  return (
    <button
      type="button"
      class={card.selected ? 'card piece selected' : 'card piece'}
      disabled={!card.available && !card.selected}
      onClick={() => actions.pickPiece(card.type)}
      data-testid={`piece-${card.type}`}
      title={`${card.name}: ${note}. You have ${card.owned} of ${card.limit}.`}
    >
      {card.key === '' ? null : <span class="key">{card.key}</span>}
      <span class="name">{card.name}</span>
      <span class="role">{note}</span>
      <span class="count">
        {card.owned}/{card.limit}
      </span>
    </button>
  );
}

export function BuildHud({ model, actions }: { model: BuildModel; actions: UiActions }) {
  const selection = model.selection;
  return (
    <>
      <section class="panel deck drawer" aria-label="Build drawer">
        <p class="hint" data-testid="hint">
          {model.hint}
        </p>
        <div class="cards">
          {byCategory(model.cards).map((group) => (
            <div class="group" key={group[0]?.category}>
              <span class="group-name">
                {group[0] === undefined ? '' : CATEGORY_NAMES[group[0].category]}
              </span>
              <div class="squads">
                {group.map((card) => (
                  <PieceCard key={card.type} card={card} actions={actions} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <aside class="panel plan" aria-label="Your stronghold">
        <h2>Stronghold</h2>
        <div class="tiers" role="group" aria-label="Ascension tier">
          {TIERS.map((tier) => (
            <button
              type="button"
              key={tier}
              class={tier === model.tier ? 'tier selected' : 'tier'}
              aria-pressed={tier === model.tier}
              onClick={() => actions.setTier(tier)}
              data-testid={`tier-${tier}`}
              title={`Build with the limits of Ascension tier ${roman(tier)}`}
            >
              {roman(tier)}
            </button>
          ))}
        </div>
        <p class="dim" data-testid="structure-count">
          {model.structures.count} of {model.structures.limit} buildings
        </p>

        {selection === null ? null : (
          <div class="selection" data-testid="selection">
            <h3>{selection.name}</h3>
            <p class="dim">
              Level {selection.level} · {selection.hp} of {selection.maxHp} hit points
            </p>
            <div class="row">
              <button
                type="button"
                onClick={() => actions.rotateSelected()}
                data-testid="rotate"
                title={`Turn the ${selection.name} a quarter where it stands`}
              >
                Turn
              </button>
              <button
                type="button"
                disabled={!selection.canRemove}
                onClick={() => actions.removeSelected()}
                data-testid="remove"
                title={
                  selection.canRemove
                    ? `Take the ${selection.name} off the island${selection.removeKey === '' ? '' : ` (${selection.removeKey})`}`
                    : `The ${selection.name} can be moved, but never removed`
                }
              >
                Remove
              </button>
            </div>
          </div>
        )}

        <div class="stack">
          <button
            type="button"
            disabled={model.buildNext === null}
            onClick={() => actions.buildNext()}
            data-testid="build-next"
            title="Place the next piece of your saved blueprint"
          >
            {model.buildNext === null ? 'Build next' : `Build next: ${model.buildNext}`}
          </button>
          <button type="button" onClick={() => actions.saveBlueprint()} data-testid="build-save">
            Save as blueprint
          </button>
          <button
            type="button"
            class="primary"
            onClick={() => actions.raidThis()}
            data-testid="build-raid"
          >
            Raid this stronghold
          </button>
          <button
            type="button"
            class="quiet"
            onClick={() => actions.startOver()}
            data-testid="build-clear"
          >
            Clear the island
          </button>
        </div>
      </aside>
    </>
  );
}
