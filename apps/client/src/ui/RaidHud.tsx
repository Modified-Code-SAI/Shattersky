/**
 * The raid deck and the raid's status: squad cards with counts, the Paragon
 * and its powers, Invocations, the raid clock, Sigils earned and loot taken.
 */
import { SIGILS, type RaidEndReason, type Sigil } from '@shattersky/protocol';
import type { UiActions } from './actions.ts';
import { amount, clock, roman } from './format.ts';
import { AetherIcon, SigilIcon, SkystoneIcon, StarshardIcon } from './Icons.tsx';
import {
  SIGIL_NAMES,
  type ParagonCardModel,
  type PowerCardModel,
  type RaidModel,
} from './model.ts';
import { Portrait } from './Portrait.tsx';
import { Price, priceInWords } from './Price.tsx';
import { barelyBuiltLine } from './sky-chart.ts';
import { TipButton } from './Tip.tsx';
import { paragonTip, squadTip } from './tips.ts';

const SIGIL_MEANINGS: Record<Sigil, string> = {
  breach: 'Breach: half the structures destroyed',
  heartfall: 'Heartfall: the Starheart destroyed',
  ruin: 'Ruin: everything destroyed',
};

/** How a raid ended, as the title of its result. */
export const END_TITLES: Record<RaidEndReason, string> = {
  ruin: 'Ruin!',
  timeUp: 'Time is up',
  noRaiders: 'The raid is spent',
  retreat: 'Retreat',
};

/** The three Sigils of a raid, each lit once it is earned. */
export function Sigils({ earned }: { earned: readonly Sigil[] }) {
  return (
    <span class="sigils" aria-label={`Sigils earned: ${earned.length} of 3`}>
      {SIGILS.map((sigil) => (
        <span key={sigil} title={SIGIL_MEANINGS[sigil]}>
          <SigilIcon earned={earned.includes(sigil)} />
        </span>
      ))}
    </span>
  );
}

/** What a raid has taken so far. Nothing is drawn while that is nothing. */
export function Loot({ loot }: { loot: RaidModel['loot'] }) {
  if (loot.skystone + loot.aether + loot.starshards === 0) return null;
  return (
    <span class="loot" aria-label="Loot taken" data-testid="loot">
      <span class="resource skystone">
        <SkystoneIcon /> {amount(loot.skystone)}
      </span>
      <span class="resource aether">
        <AetherIcon /> {amount(loot.aether)}
      </span>
      <span class="resource starshards">
        <StarshardIcon /> {amount(loot.starshards)}
      </span>
    </span>
  );
}

/** One power of a Paragon, or one Invocation, as a card that takes it in hand. */
export function PowerCard({
  power,
  onPick,
  testid,
}: {
  power: PowerCardModel;
  onPick: () => void;
  testid: string;
}) {
  const title =
    power.lockedUntilTier !== null
      ? `${power.name}. Unlocks at Ascension tier ${roman(power.lockedUntilTier)}.`
      : power.price.length > 0
        ? `${power.name}. Costs ${priceInWords(power.price)}.`
        : power.name;
  return (
    <button
      type="button"
      class={`card power${power.selected ? ' selected' : ''}`}
      disabled={!power.ready}
      onClick={onPick}
      data-testid={testid}
      title={title}
    >
      {power.key === '' ? null : <span class="key">{power.key}</span>}
      <span class="name">{power.name}</span>
      {power.lockedUntilTier !== null ? (
        <span class="role">Tier {roman(power.lockedUntilTier)}</span>
      ) : (
        <Price price={power.price} class="role" />
      )}
      {power.cooldown > 0 ? (
        <span class="count">{power.cooldown}s</span>
      ) : power.count === null ? null : (
        <span class="count">×{power.count}</span>
      )}
    </button>
  );
}

const PARAGON_STATUS: Record<ParagonCardModel['state'], string> = {
  ready: 'Ready to land',
  landing: 'On the way down',
  fighting: '',
  fallen: '',
};

function ParagonCard({ paragon, actions }: { paragon: ParagonCardModel; actions: UiActions }) {
  const status =
    paragon.state === 'fighting'
      ? `${paragon.hp} of ${paragon.maxHp}`
      : paragon.state === 'fallen'
        ? `Revives in ${paragon.revivesIn}s`
        : PARAGON_STATUS[paragon.state];
  return (
    <div class="paragon" aria-label="Your Paragon">
      <TipButton
        tip={paragonTip(paragon.type, paragon.name, [
          'Pick it, then click the sandy ring to land your Paragon. Once it is down, a right click sends it to a spot, or at a building or a defender.',
        ])}
        side="above"
        class={`card hero${paragon.selected ? ' selected' : ''}`}
        disabled={paragon.state !== 'ready'}
        onClick={() => actions.armParagon()}
        data-testid="paragon"
      >
        <Portrait id={paragon.type} keyLabel={paragon.key} />
        <span class="name">{paragon.name}</span>
        <span class="role">{status}</span>
        {paragon.state === 'fighting' ? (
          <span class="bar" aria-hidden="true">
            <span style={{ width: `${(paragon.hp / Math.max(1, paragon.maxHp)) * 100}%` }} />
          </span>
        ) : null}
      </TipButton>
      <div class="powers">
        {paragon.powers.map((power, slot) => (
          <PowerCard
            key={power.id}
            power={power}
            onPick={() => actions.pickPower(slot as 0 | 1 | 2)}
            testid={`power-${slot + 1}`}
          />
        ))}
      </div>
    </div>
  );
}

export function RaidHud({
  model,
  guided,
  actions,
}: {
  model: RaidModel;
  /** The troop the guide's hint names: its squad card glows while it has squads to land. */
  guided: string | null;
  actions: UiActions;
}) {
  const ended = model.phase === 'ended';
  const phase = model.phase === 'scout' ? 'Scout' : 'Assault';
  // A raid that a partner flies too.
  const shared = model.partners.length > 0;
  const built = barelyBuiltLine(model.renownSigils);
  return (
    <>
      <section class="panel raid" aria-label="Raid status">
        <div class="clock" data-testid="clock">
          {ended ? 'Raid over' : `${phase} ${clock(model.secondsLeft)}`}
        </div>
        <div class="progress">
          <span data-testid="destroyed">
            {model.destroyed} of {model.destructible} destroyed
          </span>
          <Sigils earned={model.sigils} />
        </div>
        <Loot loot={model.loot} />
        {model.kind === 'skirmish' && built !== null ? (
          <p class="dim" data-testid="raid-built">
            {built}
          </p>
        ) : null}
        {shared ? (
          <p
            class="together"
            title="Both skyships land on the same stronghold. What the raid takes is split evenly, and each Sigil counts for both of you."
            data-testid="raid-together"
          >
            A raid with your partner
          </p>
        ) : null}
        {/* Up here, away from the deck, where a hurried click cannot end the raid by mistake. */}
        {ended ? null : (
          <button
            type="button"
            class="retreat"
            onClick={() => actions.retreat()}
            data-testid="retreat"
            title={
              shared
                ? 'Leave the raid: your troops and your Paragon fly home, and the raid goes on for your partner.'
                : 'End the raid now and bring the survivors home'
            }
          >
            Retreat
          </button>
        )}
      </section>

      {ended ? (
        <section class="panel result" data-testid="result" aria-label="How the raid ended">
          <h2>{model.endReason === null ? 'Raid over' : END_TITLES[model.endReason]}</h2>
          <div class="earned">
            <Sigils earned={model.sigils} />
          </div>
          <p>
            {model.sigils.length === 0
              ? 'No Sigils earned.'
              : `Sigils earned: ${model.sigils.map((sigil) => SIGIL_NAMES[sigil]).join(', ')}.`}
          </p>
          {model.kind === 'skirmish' && model.sigils.length > model.renownSigils ? (
            <p data-testid="result-built">
              The stronghold was barely built, so only {model.renownSigils} of them earned Renown.
            </p>
          ) : null}
          <p class="dim">
            {model.destroyed} of {model.destructible} structures destroyed.
          </p>
          {shared ? (
            <p class="dim" data-testid="result-together">
              You flew it with your partner. The Sigils count for both of you, and the loot was
              split evenly.
            </p>
          ) : null}
          {model.kind === 'skirmish' ? (
            // In a match the raid is one of many. The survivors are already flying home.
            <div class="row">
              <button
                type="button"
                class="primary"
                onClick={() => actions.goHome()}
                data-testid="go-home"
              >
                Back to your stronghold
              </button>
            </div>
          ) : (
            <div class="row">
              <button
                type="button"
                class="primary"
                onClick={() => actions.restart()}
                data-testid="restart"
              >
                Raid again
              </button>
              {model.kind === 'ownRaid' ? (
                <button
                  type="button"
                  onClick={() => actions.openBuilder()}
                  data-testid="to-builder"
                >
                  Back to the builder
                </button>
              ) : null}
              <button type="button" onClick={() => actions.toMenu()} data-testid="to-menu">
                Main menu
              </button>
            </div>
          )}
        </section>
      ) : (
        <section class="panel deck" aria-label="Your raid deck" data-testid="deck">
          <p class="hint" data-testid="hint">
            {model.hint}
          </p>
          <div class="cards">
            <div class="squads">
              {model.squads.map((squad) => (
                <TipButton
                  key={squad.unitType}
                  tip={squadTip(squad)}
                  side="above"
                  class={
                    squad.selected
                      ? 'card squad selected'
                      : squad.unitType === guided && squad.count > 0
                        ? 'card squad guided'
                        : 'card squad'
                  }
                  disabled={squad.count === 0}
                  onClick={() => actions.armSquad(squad.unitType)}
                  data-testid={`squad-${squad.unitType}`}
                >
                  <Portrait id={squad.unitType} sign={squad.sign} keyLabel={squad.key} />
                  <span class="name">{squad.name}</span>
                  <span class="role" data-testid={`role-${squad.unitType}`}>
                    {squad.carrying === null ? squad.role : `With ${squad.carrying}`}
                  </span>
                  <span class="count">×{squad.count}</span>
                </TipButton>
              ))}
            </div>
            {model.paragon === null ? null : (
              <ParagonCard paragon={model.paragon} actions={actions} />
            )}
            {model.invocations.length === 0 ? null : (
              <div class="powers" aria-label="Invocations">
                {model.invocations.map((invocation) => (
                  <PowerCard
                    key={invocation.id}
                    power={invocation}
                    onPick={() => actions.armInvocation(invocation.id)}
                    testid={`invocation-${invocation.id}`}
                  />
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </>
  );
}
