/**
 * The build drawer and the stronghold panel: every piece by category, what is
 * selected on the island, and beside it either the builder's blueprint buttons
 * or, in a match, the Wisps at work, the army and the sky chart. While the
 * stronghold is raided the drawer holds the Warden's powers instead of pieces,
 * and the Paragon that guards the island with its own powers.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { StructureCategory } from '@shattersky/data';
import { CITADEL_SKY_MOODS } from '../game/atmosphere-clock.ts';
import { citadelDefenseSummary } from '../game/blueprint.ts';
import { PRESETS } from '../game/presets.ts';
import type { DrawerTab, FrontMeaning } from '../game/tools/build-tool.ts';
import { BIOME_LIST } from '../render/biomes.ts';
import type { UiActions } from './actions.ts';
import { Bar } from './Bar.tsx';
import {
  CancelIcon,
  ModeSwitchIcon,
  RearmIcon,
  RemoveIcon,
  RotateIcon,
  UpgradeIcon,
} from './Icons.tsx';
import type { DefenseModel, DefenseParagonModel, WardenCardModel } from './defense.ts';
import {
  aboardInWords,
  inReach,
  laterTiers,
  type ArmyModel,
  type SiegeModel,
  type WorkModel,
} from './economy.ts';
import { clock, hpTone, roman } from './format.ts';
import type { HomeParagonModel } from './home-paragon.ts';
import type {
  BuildModel,
  BuildNextModel,
  BulkWallSelectionModel,
  DrawerCardModel,
  DrawerTabKeys,
  DrawerTabModel,
  SelectionModel,
} from './model.ts';
import { Portrait } from './Portrait.tsx';
import { Price, priceInWords } from './Price.tsx';
import { PowerCard } from './RaidHud.tsx';
import type { MakingModel } from './services.ts';
import { Forge, Garrison, Rearm, Research } from './Services.tsx';
import { SkyChart } from './SkyChart.tsx';
import type { ModesModel } from './structure-modes.ts';
import { TipButton, TipLine } from './Tip.tsx';
import { paragonTip, pieceTip, sendTip, troopTip } from './tips.ts';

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

const WORK_NAMES: Record<WorkModel['kind'], string> = {
  building: 'Building',
  upgrading: 'Upgrading',
  ascending: 'Ascending',
  rebuilding: 'Rebuilding',
};

/** What the arrow at the front of a standing piece tells the player. */
const FRONT_NOTES: Record<FrontMeaning, string> = {
  throws: 'It throws raiders the way the arrow points. Turn it to aim.',
  door: 'The arrow marks its door, where the garrison comes out.',
  blows: 'It blows raiders back the way the arrow points, and never turns. Turn it to aim.',
};

function PieceCard({
  card,
  guided,
  actions,
}: {
  card: DrawerCardModel;
  /** True when the guide asks for this piece: the card is marked, until it is in hand. */
  guided: boolean;
  actions: UiActions;
}) {
  const locked = card.lockedUntilTier !== null;
  const note = locked
    ? `Unlocks at tier ${roman(card.lockedUntilTier)}`
    : `${card.footprint.w} by ${card.footprint.h} tiles`;
  // In a match the card says what a piece costs. In the builder it says how big it is.
  const priced = !locked && (card.price.length > 0 || card.buildSeconds > 0);
  // What the piece is for, its weapon and its cost open over the card under the pointer.
  return (
    <TipButton
      tip={pieceTip(card)}
      side="above"
      class={card.selected ? 'card piece selected' : guided ? 'card piece guided' : 'card piece'}
      disabled={!card.available && !card.selected}
      onClick={() => actions.pickPiece(card.type)}
      data-testid={`piece-${card.type}`}
    >
      <Portrait id={card.type} keyLabel={card.key} />
      <span class="name">{card.name}</span>
      {priced ? (
        <Price price={card.price} seconds={card.buildSeconds} class="role" />
      ) : (
        <span class="role">{note}</span>
      )}
      <span class="count">
        {card.owned}/{card.limit}
      </span>
    </TipButton>
  );
}

/** The ways the selected defense can fight: a button for each, the one it is in lit. */
function Modes({ modes, actions }: { modes: ModesModel; actions: UiActions }) {
  return (
    <>
      <p class="dim note">How it fights:</p>
      <div class="row modes" role="group" aria-label="How it fights" data-testid="modes">
        {modes.choices.map((choice) => (
          <button
            type="button"
            key={choice.id}
            class={choice.current ? 'mode current' : 'mode'}
            aria-pressed={choice.current}
            disabled={!choice.current && modes.blocked !== null}
            onClick={() => actions.setMode(choice.id)}
            data-testid={`mode-${choice.id}`}
            title={`${choice.name}: ${choice.line}.${modes.blocked === null ? '' : ` ${modes.blocked}`}`}
          >
            {choice.name}
          </button>
        ))}
      </div>
      {modes.blocked === null ? null : (
        <p class="why" data-testid="modes-why">
          {modes.blocked}
        </p>
      )}
    </>
  );
}

/** Floating 3D-anchored proximity action ring orbiting the currently selected building. */
function ProximityActionRing({
  selection,
  anchor,
  actions,
}: {
  selection: SelectionModel;
  anchor: { readonly x: number; readonly y: number };
  actions: UiActions;
}) {
  const { work, upgrade, modes } = selection;
  const nextMode =
    modes === null || modes.choices.length < 2
      ? null
      : (modes.choices[(modes.choices.findIndex((c) => c.current) + 1) % modes.choices.length] ??
        null);

  return (
    <div
      class="proximity-ring"
      style={{ left: `${anchor.x}px`, top: `${anchor.y}px` }}
      role="toolbar"
      aria-label={`${selection.name} quick actions`}
      data-testid="proximity-ring"
    >
      <div class="proximity-ring-badge tnum">
        <span>{selection.name}</span>
        <span class="lvl">Lv.{selection.level}</span>
      </div>
      <div class="proximity-ring-actions">
        {upgrade !== null ? (
          <button
            type="button"
            class="prox-btn upgrade-pill"
            disabled={!upgrade.ready}
            onClick={() => actions.upgradeSelected()}
            title={upgrade.blocked ?? upgrade.label}
            data-testid="prox-upgrade"
          >
            <UpgradeIcon />
            <span>{upgrade.label}</span>
          </button>
        ) : null}
        {selection.canRotate ? (
          <button
            type="button"
            class="prox-btn"
            onClick={() => actions.rotateSelected()}
            title={`Rotate${selection.turnKey === '' ? '' : ` (${selection.turnKey})`}`}
            data-testid="prox-rotate"
          >
            <RotateIcon />
            <span>Turn</span>
          </button>
        ) : null}
        {nextMode !== null && modes !== null ? (
          <button
            type="button"
            class="prox-btn"
            disabled={modes.blocked !== null}
            onClick={() => actions.setMode(nextMode.id)}
            title={modes.blocked ?? `Switch to ${nextMode.name}`}
            data-testid="prox-mode"
          >
            <ModeSwitchIcon />
            <span>{nextMode.name}</span>
          </button>
        ) : null}
        {selection.sprung ? (
          <button
            type="button"
            class="prox-btn upgrade-pill"
            onClick={() => actions.rearmTraps()}
            title="Re-arm trap"
            data-testid="prox-rearm"
          >
            <RearmIcon />
            <span>Re-arm</span>
          </button>
        ) : null}
        {work !== null &&
        actions.cancelSelectedWork !== undefined &&
        (work.kind === 'building' || work.kind === 'upgrading') ? (
          <button
            type="button"
            class="prox-btn danger-pill"
            onClick={() => actions.cancelSelectedWork?.()}
            title="Cancel (75% refund)"
            data-testid="prox-cancel"
          >
            <CancelIcon />
            <span>Cancel</span>
          </button>
        ) : null}
        {selection.canRemove ? (
          <button
            type="button"
            class="prox-btn danger-pill"
            onClick={() => actions.removeSelected()}
            title={`Remove${selection.removeKey === '' ? '' : ` (${selection.removeKey})`}`}
            data-testid="prox-remove"
          >
            <RemoveIcon />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Law 1 Non-Jumping Live Selection Card: stable header -> pinned actions -> volatile status below. */
function Selection({ selection, actions }: { selection: SelectionModel; actions: UiActions }) {
  const { work, upgrade } = selection;
  const hpShare = selection.hp / Math.max(1, selection.maxHp);
  return (
    <div class="selection" data-testid="selection">
      {/* Stable header (never toggles height) */}
      <div class="selection-stable-head">
        <h3>{selection.name}</h3>
        <span class="dim small tnum">Lv.{selection.level}</span>
      </div>
      <div class="selection-hp-row">
        <div class={`hp-meter ${hpTone(hpShare)}`} aria-hidden="true">
          <Bar share={hpShare} notched />
        </div>
        <span class="selection-hp-nums tnum">
          {selection.hp}/{selection.maxHp}
        </span>
      </div>

      {/* Pinned action controls (Law 1: strictly above volatile rows) */}
      <div class="row">
        <button
          type="button"
          onClick={() => actions.rotateSelected()}
          data-testid="rotate"
          title={`Turn${selection.turnKey === '' ? '' : ` (${selection.turnKey})`}`}
        >
          <RotateIcon /> Turn
        </button>
        <button
          type="button"
          disabled={!selection.canRemove}
          onClick={() => actions.removeSelected()}
          data-testid="remove"
          title={
            selection.canRemove
              ? `Remove${selection.removeKey === '' ? '' : ` (${selection.removeKey})`}`
              : 'Cannot remove Starheart'
          }
        >
          <RemoveIcon /> Remove
        </button>
      </div>

      {upgrade === null ? null : (
        <button
          type="button"
          class="upgrade"
          disabled={!upgrade.ready}
          onClick={() => actions.upgradeSelected()}
          data-testid="upgrade"
          title={upgrade.blocked ?? upgrade.label}
        >
          <UpgradeIcon /> {upgrade.label}
          <Price price={upgrade.price} seconds={upgrade.seconds} />
        </button>
      )}

      {selection.modes === null ? null : <Modes modes={selection.modes} actions={actions} />}

      {selection.category === 'defense' && actions.setTargetPriority !== undefined ? (
        <div
          class="blueprint-slots"
          role="group"
          aria-label="Target priority"
          data-testid="target-priority"
        >
          {(['nearest', 'strongest', 'weakest'] as const).map((prio) => (
            <button
              key={prio}
              type="button"
              class="quiet"
              onClick={() => actions.setTargetPriority?.(prio)}
              data-testid={`priority-${prio}`}
              title={`Target ${prio}`}
            >
              {prio[0]!.toUpperCase() + prio.slice(1)}
            </button>
          ))}
        </div>
      ) : null}

      {selection.category === 'wall' &&
      actions.selectWallRow !== undefined &&
      actions.selectConnectedWalls !== undefined ? (
        <div class="row wall-quick-select" role="group" aria-label="Select multiple walls">
          <button
            type="button"
            class="quiet"
            onClick={() => actions.selectWallRow?.()}
            data-testid="select-wall-row"
          >
            Select Row
          </button>
          <button
            type="button"
            class="quiet"
            onClick={() => actions.selectConnectedWalls?.()}
            data-testid="select-wall-connected"
          >
            Select Connected
          </button>
        </div>
      ) : null}

      {selection.forge === null ? null : <Forge forge={selection.forge} actions={actions} />}
      {selection.research === null ? null : (
        <Research research={selection.research} actions={actions} />
      )}
      {selection.garrison === null ? null : (
        <Garrison garrison={selection.garrison} actions={actions} />
      )}

      {/* Volatile status rows strictly BELOW interactive buttons (Law 1) */}
      <div class="selection-volatile-zone">
        {upgrade !== null && upgrade.gains.length > 0 ? (
          <p class="dim note">{upgrade.gains.join(' · ')}</p>
        ) : null}
        {upgrade !== null && upgrade.blocked !== null ? (
          <p class="why" data-testid="upgrade-why">
            {upgrade.blocked}
          </p>
        ) : null}
        {selection.weapon === null ? null : (
          <p class="dim note" data-testid="selection-weapon">
            {selection.weapon}
          </p>
        )}
        {selection.synergies !== undefined && selection.synergies.length > 0 ? (
          <ul class="synergy-list" data-testid="selection-synergies" aria-label="Active synergies">
            {selection.synergies.map((badge) => (
              <li key={badge.kind} class={`synergy-item syn-${badge.kind}`}>
                <strong>{badge.name}</strong>
                <span>{badge.effect}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {selection.holdsFire === null ? null : (
          <p class="why" data-testid="selection-holds-fire">
            {selection.holdsFire}
          </p>
        )}
        {work === null ? null : (
          <div class="work" data-testid="selection-work">
            <span class="tnum">
              {WORK_NAMES[work.kind]} · {clock(work.secondsLeft)}
            </span>
            <Bar share={work.progress} />
            {actions.cancelSelectedWork !== undefined &&
            (work.kind === 'building' || work.kind === 'upgrading') ? (
              <button
                type="button"
                class="quiet"
                onClick={() => actions.cancelSelectedWork?.()}
                data-testid="cancel-work"
                title="Cancel (75% refund)"
              >
                <CancelIcon /> Cancel (75%)
              </button>
            ) : null}
          </div>
        )}
        {selection.sprung ? (
          <p class="work" data-testid="selection-sprung">
            Sprung — Re-arm trap
          </p>
        ) : null}
        {selection.front === null ? null : (
          <p class="dim note" data-testid="selection-front">
            {FRONT_NOTES[selection.front]}
          </p>
        )}
      </div>
    </div>
  );
}

/** Multi-wall selection summary panel: bulk lowest-level-first upgrade and bulk remove. */
function BulkWalls({ bulk, actions }: { bulk: BulkWallSelectionModel; actions: UiActions }) {
  const parts: string[] = [];
  if (bulk.wallCount > 0)
    parts.push(`${bulk.wallCount} ${bulk.wallCount === 1 ? 'wall' : 'walls'}`);
  if (bulk.gateCount > 0)
    parts.push(`${bulk.gateCount} ${bulk.gateCount === 1 ? 'gate' : 'gates'}`);
  const levelSpan =
    bulk.minLevel === bulk.maxLevel
      ? `Level ${bulk.minLevel}`
      : `Levels ${bulk.minLevel}–${bulk.maxLevel}`;
  const upgradeLabel =
    bulk.affordable > 0
      ? bulk.affordable === bulk.total
        ? `Upgrade ${bulk.affordable} ${bulk.affordable === 1 ? 'wall' : 'walls'}`
        : `Upgrade ${bulk.affordable}/${bulk.total} walls`
      : `Upgrade 0/${bulk.total} walls`;

  return (
    <div class="selection bulk-walls" data-testid="bulk-walls">
      <h3>{parts.join(' & ')} selected</h3>
      <p class="dim">{levelSpan} · Lowest level upgraded first</p>
      <button
        type="button"
        class="upgrade"
        disabled={bulk.affordable === 0 || bulk.blocked !== null}
        onClick={() => actions.upgradeSelectedWalls?.()}
        data-testid="bulk-wall-upgrade"
        title={bulk.blocked ?? upgradeLabel}
      >
        {upgradeLabel}
        {bulk.price.length > 0 ? <Price price={bulk.price} seconds={0} /> : null}
      </button>
      {bulk.blocked === null ? null : (
        <p class="why" data-testid="bulk-wall-why">
          {bulk.blocked}
        </p>
      )}
      <div class="row">
        <button
          type="button"
          class="quiet"
          onClick={() => actions.removeSelectedWalls?.()}
          data-testid="bulk-wall-remove"
          title="Remove all selected walls and gates from the island"
        >
          Remove all ({bulk.total})
        </button>
        <button
          type="button"
          class="quiet"
          onClick={() => actions.clearWallSelection?.()}
          data-testid="bulk-wall-clear"
          title="Clear wall selection"
        >
          Clear
        </button>
      </div>
    </div>
  );
}

/**
 * Everything a Wisp or the Starheart is busy with, soonest done first, and
 * after it what the Forge and the Spire are making.
 */
function Works({ works, making }: { works: readonly WorkModel[]; making: readonly MakingModel[] }) {
  if (works.length === 0 && making.length === 0) return null;
  return (
    <ul class="works" data-testid="works" aria-label="Work under way">
      {works.map((work) => (
        <li key={work.structure}>
          <span>
            {WORK_NAMES[work.kind]} the {work.name}
          </span>
          <span class="time">{clock(work.secondsLeft)}</span>
        </li>
      ))}
      {making.map((entry) => (
        <li key={entry.kind} data-testid={`making-${entry.kind}`}>
          <span>{entry.label}</span>
          <span class="time">{clock(entry.secondsLeft)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Training at the War Hall, and the squads at home. */
function Army({
  army,
  paragon,
  guided,
  actions,
}: {
  army: ArmyModel;
  paragon: HomeParagonModel | null;
  /** The troop the guide's hint names: its card glows while it can be trained. */
  guided: string | null;
  actions: UiActions;
}) {
  const first = army.queue[0];
  // A whole card for every troop the Warden can use now. The rest wait below, small.
  const cards = army.cards.filter(inReach);
  const later = laterTiers(army.cards);
  // What stops every squad alike, such as no War Hall, is said once under the cards.
  const open = cards.filter((card) => card.lockedUntilTier === null);
  const shared =
    open.length > 0 && open.every((card) => card.blocked === open[0]?.blocked)
      ? (open[0]?.blocked ?? null)
      : null;
  return (
    <section class="army" aria-label="Your army" data-testid="army">
      <h3>
        Army
        <span class="dim" data-testid="army-room">
          {army.used} of {army.capacity}
        </span>
      </h3>
      {/* One to a row: a picture and a whole name tell the troops apart at a glance. */}
      <div class="train wide">
        {cards.map((card) => (
          <TipButton
            key={card.unitType}
            tip={troopTip(card)}
            side="left"
            class={
              card.unitType === guided && card.ready
                ? 'train-card pictured guided'
                : 'train-card pictured'
            }
            disabled={!card.ready}
            onClick={() => actions.trainSquad(card.unitType)}
            data-testid={`train-${card.unitType}`}
          >
            <Portrait id={card.unitType} sign={card.sign} />
            <span class="name">{card.name}</span>
            {card.lockedUntilTier !== null ? (
              <span class="role">Tier {roman(card.lockedUntilTier)}</span>
            ) : (
              <Price price={card.price} seconds={card.seconds} class="role" />
            )}
            <span class="count" data-testid={`ready-${card.unitType}`}>
              ×{card.count}
            </span>
          </TipButton>
        ))}
      </div>
      {shared === null ? null : (
        <p class="why" data-testid="army-why">
          {shared}
        </p>
      )}
      {paragon === null ? null : (
        <TipLine
          class="work"
          data-testid="home-paragon"
          tip={paragonTip(paragon.type, paragon.name, [
            'Your skyship can take your Paragon on a raid, alone or with your squads.',
          ])}
          side="left"
        >
          <span>
            <strong>{paragon.name}</strong> · {paragon.line}
          </span>
          {paragon.hp < paragon.maxHp ? <Bar share={paragon.hp / paragon.maxHp} /> : null}
        </TipLine>
      )}
      {first === undefined ? null : (
        <div class="work" data-testid="training">
          <span>
            Training {first.name} · {clock(first.secondsLeft)}
            {army.queue.length > 1 ? `, and ${army.queue.length - 1} more` : ''}
          </span>
          <Bar share={first.progress} />
          {actions.cancelTraining !== undefined ? (
            <button
              type="button"
              class="quiet"
              onClick={() => actions.cancelTraining?.(0)}
              data-testid="cancel-training"
              title="Cancel this training slot and recover 75% of the cost"
            >
              Cancel
            </button>
          ) : null}
        </div>
      )}
      {actions.dismissSquad !== undefined && cards.some((card) => card.count > 0) ? (
        <div class="blueprint-slots" role="group" aria-label="Dismiss ready squads">
          {cards
            .filter((card) => card.count > 0)
            .slice(0, 3)
            .map((card) => (
              <button
                key={card.unitType}
                type="button"
                class="quiet"
                onClick={() => actions.dismissSquad?.(card.unitType)}
                data-testid={`dismiss-${card.unitType}`}
                title={`Dismiss one ready ${card.name} squad to free army room`}
              >
                Dismiss {card.name}
              </button>
            ))}
        </div>
      ) : null}
      {army.healing.map((entry, index) => (
        <p class="dim note" key={`${entry.unitType}-${index}`} data-testid="healing">
          {entry.count} {entry.name} {entry.count === 1 ? 'squad' : 'squads'} healing ·{' '}
          {clock(entry.secondsLeft)}
        </p>
      ))}
      {army.siege === null ? null : <Siege siege={army.siege} actions={actions} />}
      {later.length === 0 ? null : (
        <section class="later" aria-label="Troops of later tiers" data-testid="later-troops">
          <h4 title="Raise your Starheart to a higher Ascension tier to train these.">
            Later tiers
          </h4>
          <div class="later-rows">
            {later.map((row) => (
              <div class="later-row" key={row.tier} data-testid={`later-tier-${row.tier}`}>
                <span class="dim">Tier {roman(row.tier)}</span>
                {row.cards.map((card) => (
                  // Small, and all of it under the pointer: the name, what it does, its price.
                  <TipButton
                    key={card.unitType}
                    tip={troopTip(card)}
                    side="left"
                    class="later-troop"
                    disabled
                    data-testid={`train-${card.unitType}`}
                    aria-label={`${card.name}. Unlocks at tier ${roman(row.tier)}.`}
                  >
                    <Portrait id={card.unitType} sign={card.sign} />
                  </TipButton>
                ))}
              </div>
            ))}
          </div>
        </section>
      )}
    </section>
  );
}

/** The siege unit at home: the squad aboard, and the ready squads that could go. */
function Siege({ siege, actions }: { siege: SiegeModel; actions: UiActions }) {
  return (
    <section class="service" aria-label={siege.name} data-testid="siege">
      <h4>
        {siege.name}
        <span class="dim" data-testid="siege-aboard">
          {aboardInWords(siege.aboard)}
        </span>
      </h4>
      {siege.cards.length === 0 ? null : (
        <div class="train wide">
          {siege.cards.map((card) => (
            <TipButton
              key={card.unitType}
              tip={sendTip(card, `Send aboard the ${siege.name}`, [
                `A click sends a ${card.name} squad aboard the ${siege.name}. It leaves your ` +
                  `army for good, rides along on the next raid and comes out to fight where ` +
                  `the ${siege.name} falls.`,
                `${card.ready} ready.`,
              ])}
              side="left"
              class="train-card pictured"
              disabled={!card.canSend}
              onClick={() => actions.loadSquad(card.unitType)}
              data-testid={`load-${card.unitType}`}
            >
              <Portrait id={card.unitType} />
              <span class="name">{card.name}</span>
              <span class="role">{card.ready} ready</span>
              <span class="count">Send</span>
            </TipButton>
          ))}
        </div>
      )}
      {actions.unloadSiege !== undefined && siege.aboard.length > 0 ? (
        <div class="blueprint-slots" role="group" aria-label="Unload siege">
          {siege.aboard.map((entry) => (
            <button
              key={entry.unitType}
              type="button"
              class="quiet"
              onClick={() => actions.unloadSiege?.(entry.unitType)}
              data-testid={`unload-siege-${entry.unitType}`}
              title={`Return one ${entry.name} squad from the ${siege.name} to your ready army`}
            >
              Unload {entry.name}
            </button>
          ))}
        </div>
      ) : null}
      {siege.note === null ? null : (
        <p class={siege.cards.length > 0 ? 'why' : 'dim note'} data-testid="siege-note">
          {siege.note}
        </p>
      )}
    </section>
  );
}

/**
 * In a match: the next step toward the saved blueprint, with its price. It is
 * lit when the game would take the step, and says why when it would not.
 */
function BuildNext({ next, actions }: { next: BuildNextModel; actions: UiActions }) {
  return (
    <button
      type="button"
      class="next"
      disabled={!next.ready}
      onClick={() => actions.buildNext()}
      data-testid="build-next"
      title={
        next.moves
          ? `Your blueprint has the ${next.name} somewhere else. This moves it there.`
          : `Build the next piece of your saved blueprint: the ${next.name}.`
      }
    >
      <span class="what">
        {next.key === '' ? null : <span class="key">{next.key}</span>}
        {next.moves ? 'Move next' : 'Build next'}: {next.name}
        <Price price={next.price} />
      </span>
      {next.blocked === null ? null : <small data-testid="build-next-why">{next.blocked}</small>}
    </button>
  );
}

/** The drawer's tabs: one kind of piece at a time, so the drawer stays one row. */
function DrawerTabs({
  tabs,
  keys,
  guided,
  actions,
}: {
  tabs: readonly DrawerTabModel[];
  keys: DrawerTabKeys;
  /** The tab that holds the card the guide asks for. Null when there is none. */
  guided: DrawerTab | null;
  actions: UiActions;
}) {
  return (
    <div class="tabs" role="tablist" aria-label="Kinds of piece" data-testid="drawer-tabs">
      {keys.previous === '' ? null : (
        <span class="key" title="Opens the tab to the left">
          {keys.previous}
        </span>
      )}
      {tabs.map((tab) => (
        <button
          type="button"
          role="tab"
          key={tab.id}
          class={tab.open ? 'tab selected' : tab.id === guided ? 'tab guided' : 'tab'}
          aria-selected={tab.open}
          onClick={() => actions.openDrawerTab(tab.id)}
          data-testid={`tab-${tab.id}`}
        >
          {tab.name}
          {/* The piece in hand may be under a tab that is closed: its tab says so. */}
          {tab.holdsPiece && !tab.open ? <span class="in-hand" title="In hand" /> : null}
        </button>
      ))}
      {keys.next === '' ? null : (
        <span class="key" title="Opens the tab to the right">
          {keys.next}
        </span>
      )}
    </div>
  );
}

/** One Warden power as a card that takes it in hand. Used at home and on a partner's stronghold. */
export function WardenCard({ power, actions }: { power: WardenCardModel; actions: UiActions }) {
  const cost = power.price.length > 0 ? ` Costs ${priceInWords(power.price)}.` : '';
  const cooling = power.cooldown > 0;
  const sweep = Math.max(0.04, Math.min(1, power.cooldownRatio ?? 1));
  return (
    <button
      type="button"
      class={`card power warden${power.selected ? ' selected' : ''}${cooling ? ' cooling' : ''}`}
      disabled={!power.ready && !power.selected}
      onClick={() => actions.armWardenPower(power.id)}
      data-testid={`warden-${power.id}`}
      title={`${power.name}. ${power.does}${cost}${power.blocked === null ? '' : ` ${power.blocked}`}`}
    >
      {cooling ? (
        <span class="cd-sweep" aria-hidden="true" style={{ transform: `scaleX(${sweep})` }} />
      ) : null}
      <Portrait id={power.id} keyLabel={power.key} />
      <span class="name">{power.name}</span>
      <span class="role">{power.does}</span>
      <span class="count">{cooling ? `${power.cooldown}s` : <Price price={power.price} />}</span>
    </button>
  );
}

/**
 * The Paragon in the defense drawer: how it fares, and its powers. The card
 * itself is not a button: at home there is nowhere to send it from, and a
 * right click on the island is what steers it.
 */
function Defender({ paragon, actions }: { paragon: DefenseParagonModel; actions: UiActions }) {
  const home = paragon.state === 'home';
  return (
    <div class="paragon" role="group" aria-label="Your Paragon" data-testid="defender">
      <div
        class={home ? 'card hero still' : 'card hero still away'}
        data-testid="defender-card"
        title={
          home
            ? `${paragon.name}. ${paragon.line} Right click a raider to send ${paragon.name} at it, or open ground to send it there.`
            : `${paragon.name}. ${paragon.line}`
        }
      >
        <Portrait id={paragon.type} />
        <span class="name">{paragon.name}</span>
        <span class="role">{home ? `${paragon.hp} of ${paragon.maxHp}` : paragon.line}</span>
        {home ? (
          <div
            class={`hp-meter ${hpTone(paragon.hp / Math.max(1, paragon.maxHp))}`}
            aria-hidden="true"
          >
            <Bar share={paragon.hp / Math.max(1, paragon.maxHp)} />
          </div>
        ) : null}
      </div>
      <div class="powers">
        {paragon.powers.map((power, slot) => (
          <PowerCard
            key={power.id}
            power={power}
            onPick={() => actions.pickPower(slot as 0 | 1 | 2)}
            testid={`defender-power-${slot + 1}`}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * What the drawer holds while the stronghold is raided: how the raid is going,
 * the Warden's three powers and the Paragon. Building waits, so the pieces are
 * put away.
 */
function Defend({ defense, actions }: { defense: DefenseModel; actions: UiActions }) {
  const phase = defense.phase === 'scout' ? 'Scouting' : 'Under raid';
  const fallenPct =
    defense.destructible > 0
      ? Math.min(100, Math.round((defense.destroyed / defense.destructible) * 100))
      : 0;
  return (
    <div class="defend" data-testid="defend">
      <p class="status">
        <strong data-testid="defend-clock">
          {phase} · {clock(defense.secondsLeft)}
        </strong>
        <span class="dim" data-testid="defend-fallen">
          {defense.destroyed} of {defense.destructible} buildings fallen
        </span>
        {defense.holdingFire === null ? null : (
          <span class="why" data-testid="defend-holding-fire">
            {defense.holdingFire}
          </span>
        )}
      </p>
      <div
        class={`raid-meter defend-meter${fallenPct >= 50 ? ' breached' : ''}`}
        aria-hidden="true"
        title={`${fallenPct}% of your stronghold fallen`}
      >
        <span class="raid-meter-fill" style={{ width: `${fallenPct}%` }} />
        <span class="breach-mark" />
      </div>
      <div class="cards">
        <div class="powers" role="group" aria-label="Warden powers">
          {defense.powers.map((power) => (
            <WardenCard key={power.id} power={power} actions={actions} />
          ))}
        </div>
        {defense.paragon === null ? null : <Defender paragon={defense.paragon} actions={actions} />}
      </div>
    </div>
  );
}

export function BuildHud({
  model,
  guided,
  guidedUnit,
  bossMonumentsCount = 0,
  actions,
}: {
  model: BuildModel;
  /** The piece the guide asks for, by its id. Null when it asks for none, or is put away. */
  guided: string | null;
  /** The troop the guide's hint names, by its id. Null when it names none. */
  guidedUnit: string | null;
  /** Count of conquered Act Boss 3D Trophy Monuments standing on the Home Citadel (0..4). */
  bossMonumentsCount?: number;
  actions: UiActions;
}) {
  const selection = model.selection;
  const defense = model.defense;
  const openTab = model.tabs.find((tab) => tab.open);
  const groups = byCategory(model.cards.filter((card) => card.tab === openTab?.id));
  return (
    <>
      {defense === null && selection !== null && model.selectionAnchor != null ? (
        <ProximityActionRing
          selection={selection}
          anchor={model.selectionAnchor}
          actions={actions}
        />
      ) : null}
      <section
        class="panel deck drawer"
        aria-label={defense === null ? 'Build drawer' : 'Your defense'}
        data-testid="drawer"
      >
        <p class="hint" data-testid="hint">
          {model.hint}
        </p>
        {defense === null ? (
          <>
            <div class="cards" role="tabpanel" aria-label={openTab?.name}>
              {groups.map((group) => (
                <div
                  class="group squads"
                  key={group[0]?.category}
                  role="group"
                  aria-label={
                    group[0] === undefined ? undefined : CATEGORY_NAMES[group[0].category]
                  }
                >
                  {group.map((card) => (
                    <PieceCard
                      key={card.type}
                      card={card}
                      guided={card.type === guided && card.available}
                      actions={actions}
                    />
                  ))}
                </div>
              ))}
              {openTab?.id === 'walls' && actions.toggleWallSelectMode !== undefined ? (
                <div class="group squads" role="group" aria-label="Wall tools">
                  <button
                    type="button"
                    class={model.wallSelectMode ? 'card piece selected' : 'card piece'}
                    aria-pressed={model.wallSelectMode === true}
                    onClick={() => actions.toggleWallSelectMode?.()}
                    data-testid="toggle-wall-select"
                    title="Drag a box over your walls and gates to bulk-upgrade or remove them (or hold Shift + drag anytime)"
                  >
                    <span class="name">
                      {model.wallSelectMode ? 'Selecting Walls' : 'Select Walls'}
                    </span>
                    <span class="role">Drag box to bulk upgrade</span>
                  </button>
                </div>
              ) : null}
            </div>
            <DrawerTabs
              tabs={model.tabs}
              keys={model.tabKeys}
              guided={
                model.cards.find((card) => card.type === guided && card.available && !card.selected)
                  ?.tab ?? null
              }
              actions={actions}
            />
          </>
        ) : (
          <Defend defense={defense} actions={actions} />
        )}
      </section>

      <aside class="panel plan" aria-label="Your stronghold">
        <h2>{model.sandbox ? 'Home Citadel' : 'Stronghold'}</h2>
        {model.sandbox ? (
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
        ) : null}
        <p class="dim" data-testid="structure-count">
          {model.structures.count} of {model.structures.limit} buildings
          {model.synergyCount !== undefined && model.synergyCount > 0 ? (
            <span class="synergy-summary" data-testid="synergy-count">
              {' '}
              · {model.synergyCount} {model.synergyCount === 1 ? 'synergy' : 'synergies'}
            </span>
          ) : null}
        </p>
        {!model.sandbox && model.canQuickBlueprint === true ? (
          <button
            type="button"
            class="primary quick-blueprint-btn"
            onClick={() => actions.quickDeployBlueprint?.()}
            data-testid="build-quick-blueprint"
            title="Instantly deploy affordable pieces of your saved blueprint during the Founding truce"
          >
            {model.quickBlueprintKey !== undefined && model.quickBlueprintKey !== '' ? (
              <span class="key">{model.quickBlueprintKey}</span>
            ) : null}
            Quick-Deploy Blueprint
          </button>
        ) : null}
        {!model.sandbox && model.buildNext !== null ? (
          <BuildNext next={model.buildNext} actions={actions} />
        ) : null}
        {/* The middle scrolls when it is long, so the selection controls and primary buttons never collide or leave the screen. */}
        <div class="plan-body">
          {model.sandbox ? null : <Works works={model.works} making={model.making} />}
          {model.rearm === null ? null : <Rearm rearm={model.rearm} actions={actions} />}
          {model.bulkWalls !== undefined && model.bulkWalls !== null ? (
            <BulkWalls bulk={model.bulkWalls} actions={actions} />
          ) : selection === null ? null : (
            <Selection selection={selection} actions={actions} />
          )}
          {model.army === null ? null : (
            <Army army={model.army} paragon={model.paragon} guided={guidedUnit} actions={actions} />
          )}
          {model.sandbox ? (
            <div class="citadel-tools">
              <div class="biome-picker" role="group" aria-label="Home Citadel sky biome">
                {BIOME_LIST.map((entry) => {
                  const active = (model.biome ?? 'highmeadow') === entry.id;
                  return (
                    <button
                      type="button"
                      key={entry.id}
                      class={active ? 'biome-btn selected' : 'biome-btn'}
                      aria-pressed={active}
                      style={{ '--biome-accent': entry.accentHex }}
                      onClick={() => actions.setCitadelBiome(entry.id)}
                      data-testid={`citadel-biome-${entry.id}`}
                      title={`${entry.name}: ${entry.subtitle}`}
                    >
                      <span class="biome-swatch" aria-hidden="true" />
                      <span>{entry.shortName}</span>
                    </button>
                  );
                })}
              </div>
              <div class="citadel-mood-picker" role="group" aria-label="Home Citadel sky lighting">
                {CITADEL_SKY_MOODS.map((entry) => {
                  const active = (model.mood ?? 'noon') === entry.id;
                  return (
                    <button
                      type="button"
                      key={entry.id}
                      class={active ? 'mood-btn selected' : 'mood-btn'}
                      aria-pressed={active}
                      onClick={() => actions.setCitadelMood?.(entry.id)}
                      data-testid={`citadel-mood-${entry.id}`}
                      title={`Preview Home Citadel under ${entry.label} lighting`}
                    >
                      {entry.label}
                    </button>
                  );
                })}
              </div>
              {(() => {
                const def = citadelDefenseSummary(model.cards, model.tier, model.synergyCount ?? 0);
                const nextGrade =
                  def.rating >= 2400
                    ? null
                    : def.rating >= 1700
                      ? { label: 'Sovereign Keep', target: 2400 }
                      : def.rating >= 1150
                        ? { label: 'Citadel', target: 1700 }
                        : def.rating >= 700
                          ? { label: 'Bastion', target: 1150 }
                          : { label: 'Fortified', target: 700 };
                const gradeShare =
                  nextGrade === null ? 1 : Math.min(1, def.rating / nextGrade.target);
                const synergies = model.synergyCount ?? 0;
                return (
                  <div class="citadel-defense-badge" data-testid="citadel-defense-rating">
                    <div class="citadel-defense-top">
                      <span class="dim small">Defense</span>
                      <strong class="tnum">
                        {def.rating} · {def.grade}
                      </strong>
                    </div>
                    <div class="citadel-grade-track" data-testid="citadel-grade-progress">
                      <Bar share={gradeShare} />
                      <span class="dim small tnum">
                        {nextGrade === null
                          ? 'Sovereign Keep'
                          : `${nextGrade.target - def.rating} to ${nextGrade.label}`}
                      </span>
                    </div>
                    <span class="dim small tnum">
                      {def.defenses} Def · {def.traps} Trap · {def.walls} Wall
                    </span>
                    <span class="citadel-monument-row small" data-testid="citadel-monument-count">
                      <span>Trophies</span>
                      <strong class="tabular">{bossMonumentsCount} / 4</strong>
                    </span>
                    <span
                      class="citadel-synergy-tip small tnum"
                      data-testid="citadel-synergy-tip"
                      title="Cluster defenses near Wells, Walls, and Starheart for +85 rating each"
                    >
                      {synergies > 0
                        ? `Synergies: ${synergies} (+${synergies * 85})`
                        : 'Synergies: 0 (cluster defenses)'}
                    </span>
                  </div>
                );
              })()}
              <div class="presets" role="group" aria-label="Starter fortress layouts">
                <span class="dim small presets-label">Presets</span>
                <div class="row presets-row">
                  {PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      class="quiet preset-btn"
                      title={`${preset.name}: ${preset.summary}`}
                      onClick={() => actions.applyPreset(preset.id)}
                      data-testid={`preset-${preset.id}`}
                    >
                      {preset.shortName}
                    </button>
                  ))}
                </div>
              </div>
              {actions.saveBlueprintSlot !== undefined &&
              actions.loadBlueprintSlot !== undefined ? (
                <div class="blueprint-slots" role="group" aria-label="Tier blueprint slots">
                  <button
                    type="button"
                    class="quiet"
                    onClick={() => actions.saveBlueprintSlot?.(model.tier)}
                    data-testid="blueprint-slot-save"
                    title={`Save current layout into Tier ${roman(model.tier)} slot`}
                  >
                    Save T{roman(model.tier)}
                  </button>
                  <button
                    type="button"
                    class="quiet"
                    onClick={() => actions.loadBlueprintSlot?.(model.tier)}
                    data-testid="blueprint-slot-load"
                    title={`Load saved Tier ${roman(model.tier)} slot`}
                  >
                    Load T{roman(model.tier)}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {model.sandbox ? (
          <div class="stack">
            <button
              type="button"
              disabled={model.buildNext === null}
              onClick={() => actions.buildNext()}
              data-testid="build-next"
              title="Place the next piece of your saved blueprint"
            >
              {model.buildNext === null ? 'Build next' : `Build next: ${model.buildNext.name}`}
            </button>
            <button type="button" onClick={() => actions.saveBlueprint()} data-testid="build-save">
              Save Blueprint
            </button>
            <button
              type="button"
              class="primary"
              onClick={() => actions.raidThis()}
              data-testid="build-raid"
            >
              Test Raid
            </button>
            <div class="citadel-foot-row">
              <button
                type="button"
                class="quiet"
                onClick={() => {
                  actions.saveBlueprint();
                  actions.openPanel('community');
                }}
                data-testid="build-publish"
              >
                Share Citadel
              </button>
              <ClearIslandButton actions={actions} />
            </div>
          </div>
        ) : model.chart === null ? null : (
          <SkyChart chart={model.chart} actions={actions} />
        )}
      </aside>
    </>
  );
}

function ClearIslandButton({ actions }: { actions: UiActions }) {
  const [confirm, setConfirm] = useState(false);
  const confirmRef = useRef(false);
  useEffect(() => {
    confirmRef.current = confirm;
    if (!confirm) return;
    const timer = window.setTimeout(() => {
      confirmRef.current = false;
      setConfirm(false);
    }, 15_000);
    return () => window.clearTimeout(timer);
  }, [confirm]);
  return (
    <button
      type="button"
      class={confirm ? 'danger' : 'quiet'}
      onClick={() => {
        if (!confirmRef.current) {
          confirmRef.current = true;
          setConfirm(true);
          return;
        }
        confirmRef.current = false;
        setConfirm(false);
        actions.startOver();
      }}
      data-testid="build-clear"
    >
      {confirm ? 'Confirm clear?' : 'Clear island'}
    </button>
  );
}
