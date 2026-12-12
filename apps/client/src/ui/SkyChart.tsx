/**
 * The sky chart: each rival with its Renown, its Aegis shield, its army and
 * the loot a raid there could carry home. One click sends the skyship.
 */
import { useContext } from 'preact/hooks';
import type { UiActions } from './actions.ts';
import { RESOURCES, aboardInWords, resourcesInWords, type SiegeModel } from './economy.ts';
import { amount, clock, roman } from './format.ts';
import { RenownIcon, SeatEmblem } from './Icons.tsx';
import { Names, seatName, type SeatNames } from './names.ts';
import { Portrait } from './Portrait.tsx';
import { ResourceIcon } from './Price.tsx';
import type { PartnerHallModel } from './services.ts';
import {
  barelyBuiltLine,
  type PartnerModel,
  type RivalModel,
  type SkyChartModel,
} from './sky-chart.ts';
import { TipButton } from './Tip.tsx';
import { sendTip } from './tips.ts';

/** What a rival's army is doing, in a few words. */
function armyLine(rival: RivalModel): string {
  if (rival.raidingYou) return 'Its skyship is over your stronghold.';
  if (rival.raidingPartner) return "Its skyship is over your partner's stronghold.";
  if (rival.away) return 'Its skyship is out on a raid.';
  if (rival.squads === 0) return 'No squads ready to raid.';
  return `${rival.squads} ${rival.squads === 1 ? 'squad' : 'squads'} ready to raid.`;
}

/**
 * One rival's card. Among several rivals the card is small: the button sits
 * beside the loot, and the reason it is dim takes the army's line, so that
 * three cards leave the panel room for everything else.
 */
function Rival({
  rival,
  small,
  actions,
}: {
  rival: RivalModel;
  small: boolean;
  actions: UiActions;
}) {
  const name = seatName(rival.seat, useContext(Names));
  const { launch } = rival;
  const loot = RESOURCES.filter((resource) => rival.loot[resource] > 0);
  const built = barelyBuiltLine(rival.renownSigils);
  const button = (
    <button
      type="button"
      class="primary"
      disabled={!launch.raiding && !launch.ready}
      onClick={() => actions.startRaid(rival.seat)}
      data-testid={`scout-${rival.seat}`}
      aria-label={
        launch.raiding
          ? 'Go to your raid'
          : launch.joins
            ? `Join your partner's raid on ${name}`
            : `Raid ${name}`
      }
      title={
        launch.joins
          ? "Your skyship joins your partner's raid there. You fly it together, and your team shares what it takes."
          : 'Your skyship flies there. You scout the stronghold first, then your squads may land.'
      }
    >
      {small
        ? launch.raiding
          ? 'Your raid'
          : launch.joins
            ? 'Join'
            : 'Raid'
        : launch.raiding
          ? 'Go to your raid'
          : launch.joins
            ? `Join the raid on ${name}`
            : `Raid ${name}`}
      {small || launch.blocked === null ? null : (
        <small data-testid={`scout-why-${rival.seat}`}>{launch.blocked}</small>
      )}
    </button>
  );
  return (
    <article class="rival" aria-label={name} data-testid={`rival-${rival.seat}`}>
      <header>
        <span class="who">
          <SeatEmblem seat={rival.seat} />
          {name}
        </span>
        <span class="dim" title={`Ascension tier ${roman(rival.tier)}`}>
          Tier {roman(rival.tier)}
        </span>
        <span class="renown" title={`${rival.renown} Renown`}>
          <RenownIcon />
          {rival.renown}
        </span>
      </header>
      <div class="offer">
        {loot.length === 0 ? (
          <p class="dim">Nothing to loot.</p>
        ) : (
          <p
            class="loot"
            title={`A raid that brings down every store there takes ${resourcesInWords(rival.loot)}.`}
          >
            <span class="dim">Loot</span>
            <span class="price">
              {loot.map((resource) => (
                <span key={resource} class={`resource ${resource}`}>
                  <ResourceIcon resource={resource} /> {amount(rival.loot[resource])}
                </span>
              ))}
            </span>
          </p>
        )}
        {small ? button : null}
      </div>
      {rival.shield > 0 ? (
        <p class="shield" data-testid={`rival-shield-${rival.seat}`}>
          Aegis shield · {clock(rival.shield)}
        </p>
      ) : null}
      {built === null ? null : (
        <p
          class="built"
          title="It has fewer than half the buildings its tier allows. A raid there still earns every Sigil, but not the Renown for all of them."
          data-testid={`rival-built-${rival.seat}`}
        >
          {built}
        </p>
      )}
      {small && launch.blocked !== null ? (
        <p class="dim" data-testid={`scout-why-${rival.seat}`}>
          {launch.blocked}
        </p>
      ) : (
        <p class="dim">{armyLine(rival)}</p>
      )}
      {small ? null : button}
    </article>
  );
}

/** What a partner is doing, in a few words. */
function partnerLine(partner: PartnerModel, names: SeatNames): string {
  if (partner.raidedBy.length > 0) {
    const raiders = partner.raidedBy.map((seat) => seatName(seat, names)).join(' and ');
    return `Under raid by ${raiders}.`;
  }
  if (partner.raiding !== null) {
    return `Raiding ${seatName(partner.raiding, names)}. You can join from that card.`;
  }
  if (partner.squads === 0) return 'At home. No squads ready.';
  return `At home. ${partner.squads} ${partner.squads === 1 ? 'squad' : 'squads'} ready.`;
}

/**
 * One kind of squad the player could send a partner: its picture and how many
 * stand ready. A click sends one.
 */
function SendButton({
  card,
  what,
  testid,
  send,
}: {
  card: { unitType: string; name: string; ready: number; canSend: boolean; blocked: string | null };
  /** What a click does, as a sentence that ends in a full stop. */
  what: string;
  testid: string;
  send: () => void;
}) {
  return (
    <TipButton
      tip={sendTip(card, 'Send to your partner', [what, `${card.ready} ready.`])}
      side="left"
      class="send"
      disabled={!card.canSend}
      onClick={send}
      data-testid={testid}
      aria-label={what}
    >
      <Portrait id={card.unitType} />
      <span class="count">{card.ready}</span>
    </TipButton>
  );
}

/** A partner's Garrison Hall: how full it is, and the player's squads that could go in. */
function PartnerHall({
  seat,
  hall,
  actions,
}: {
  seat: number;
  hall: PartnerHallModel;
  actions: UiActions;
}) {
  return (
    <div class="lend" data-testid={`partner-hall-${seat}`}>
      <p class="where">
        Their {hall.name}
        <span
          class="dim"
          data-testid={`partner-hall-room-${seat}`}
          title={
            `The squads inside take ${hall.used} of its room of ${hall.capacity}. ` +
            `${hall.yours} of them ${hall.yours === 1 ? 'is' : 'are'} yours.`
          }
        >
          {hall.used} of {hall.capacity}
        </span>
      </p>
      {hall.cards.length === 0 ? null : (
        <div class="sends">
          <span class="dim">Send in</span>
          {hall.cards.map((card) => (
            <SendButton
              key={card.unitType}
              card={card}
              what={
                `Send a ${card.name} squad into your partner's ${hall.name}. It leaves your ` +
                `army for good, takes ${card.capacity} of the hall's room and comes out to ` +
                `fight when raiders come close.`
              }
              testid={`send-hall-${seat}-${card.unitType}`}
              send={() => actions.garrisonSquad(card.unitType, seat)}
            />
          ))}
        </div>
      )}
      {hall.note === null ? null : (
        <p class="dim" data-testid={`partner-hall-note-${seat}`}>
          {hall.note}
        </p>
      )}
    </div>
  );
}

/** A partner's siege unit at home: the squad aboard, and the player's squads that could go. */
function PartnerSiege({
  seat,
  siege,
  actions,
}: {
  seat: number;
  siege: SiegeModel;
  actions: UiActions;
}) {
  return (
    <div class="lend" data-testid={`partner-siege-${seat}`}>
      <p class="where">
        Their {siege.name}
        <span class="dim" data-testid={`partner-siege-aboard-${seat}`}>
          {aboardInWords(siege.aboard)}
        </span>
      </p>
      {siege.cards.length === 0 ? null : (
        <div class="sends">
          <span class="dim">Send aboard</span>
          {siege.cards.map((card) => (
            <SendButton
              key={card.unitType}
              card={card}
              what={
                `Send a ${card.name} squad aboard your partner's ${siege.name}. It leaves your ` +
                `army for good, rides along on their next raid and comes out to fight where ` +
                `the ${siege.name} falls.`
              }
              testid={`send-siege-${seat}-${card.unitType}`}
              send={() => actions.loadSquad(card.unitType, seat)}
            />
          ))}
        </div>
      )}
      {siege.note === null ? null : (
        <p class="dim" data-testid={`partner-siege-note-${seat}`}>
          {siege.note}
        </p>
      )}
    </div>
  );
}

const AID_CHUNKS = [100, 250, 500] as const;

/**
 * A partner's card: who they are, what they are doing, Visit / Help Defend,
 * quick resource aid chunks, Builder Wisp lending, and Garrison/Siege lending.
 */
function Partner({ partner, actions }: { partner: PartnerModel; actions: UiActions }) {
  const raided = partner.raidedBy.length > 0;
  const names = useContext(Names);
  const who = names === null ? 'Your partner' : `Your partner, ${seatName(partner.seat, names)}`;
  const cooling = partner.resourceAidCooldown > 0;
  return (
    <article class="rival partner" aria-label={who} data-testid={`partner-${partner.seat}`}>
      <header>
        <span class="who">
          <SeatEmblem seat={partner.seat} />
          {who}
        </span>
        <span class="dim" title={`Ascension tier ${roman(partner.tier)}`}>
          Tier {roman(partner.tier)}
        </span>
      </header>
      <p class={raided ? 'alarm' : 'dim'} data-testid={`partner-doing-${partner.seat}`}>
        {partnerLine(partner, names)}
      </p>
      <div class="row partner-actions">
        {raided ? (
          <button
            type="button"
            class="primary"
            onClick={() => actions.aidPartner(partner.seat)}
            data-testid={`aid-${partner.seat}`}
            title="Defend your partner's stronghold with Warden powers, your Champion, and up to 35% of your army."
          >
            Help defend it
          </button>
        ) : (
          <button
            type="button"
            class="quiet"
            onClick={() => (actions.visitPartner ?? actions.aidPartner)(partner.seat)}
            data-testid={`visit-${partner.seat}`}
            title="Visit your partner's island to inspect their layout or drop tactical pings."
          >
            Visit island
          </button>
        )}
        {actions.lendWisp !== undefined ? (
          partner.lentWispHere ? (
            <button
              type="button"
              class="quiet"
              onClick={() => actions.lendWisp?.(null)}
              data-testid={`recall-wisp-${partner.seat}`}
              title="Recall your Builder Wisp back to your own stronghold."
            >
              Recall Wisp
            </button>
          ) : (
            <button
              type="button"
              class="quiet"
              disabled={!partner.canLendWisp}
              onClick={() => actions.lendWisp?.(partner.seat)}
              data-testid={`lend-wisp-${partner.seat}`}
              title="Lend an idle Builder Wisp to boost your partner's active builds and upgrades by +50%."
            >
              Lend Wisp (+50%)
            </button>
          )
        ) : null}
      </div>
      {actions.sendResources !== undefined ? (
        <div class="partner-aid-resources" data-testid={`partner-resources-${partner.seat}`}>
          <p class="where">
            Send resources
            {cooling ? (
              <span class="dim" data-testid={`aid-cd-${partner.seat}`}>
                Ready in {partner.resourceAidCooldown}s
              </span>
            ) : null}
          </p>
          <div class="aid-resource-grid">
            {RESOURCES.map((res) => {
              const room = Math.max(0, partner.partnerStorage[res] - partner.partnerResources[res]);
              const have = partner.senderResources[res];
              return (
                <div key={res} class="aid-resource-row">
                  <span
                    class={`resource ${res}`}
                    title={`Partner has ${partner.partnerResources[res]}/${partner.partnerStorage[res]}`}
                  >
                    <ResourceIcon resource={res} />
                  </span>
                  {AID_CHUNKS.map((chunk) => (
                    <button
                      key={chunk}
                      type="button"
                      class="quiet aid-chunk-btn"
                      disabled={cooling || have < chunk || room <= 0}
                      onClick={() => actions.sendResources?.(partner.seat, res, chunk)}
                      data-testid={`send-res-${partner.seat}-${res}-${chunk}`}
                      title={
                        room <= 0
                          ? "Partner's storage is full."
                          : `Send ${chunk} ${res} to your partner (100% received, clamped to storage).`
                      }
                    >
                      {chunk}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
      {partner.hall === null ? null : (
        <PartnerHall seat={partner.seat} hall={partner.hall} actions={actions} />
      )}
      {partner.siege === null ? null : (
        <PartnerSiege seat={partner.seat} siege={partner.siege} actions={actions} />
      )}
    </article>
  );
}

export function SkyChart({ chart, actions }: { chart: SkyChartModel; actions: UiActions }) {
  // One rival has the room for a full card. Several share it.
  const small = chart.rivals.length > 1;
  return (
    <section
      class={small ? 'chart small' : 'chart'}
      aria-label="The sky chart"
      data-testid="sky-chart"
    >
      <h3>Sky chart</h3>
      {chart.partners.map((partner) => (
        <Partner key={partner.seat} partner={partner} actions={actions} />
      ))}
      {chart.rivals.map((rival) => (
        <Rival key={rival.seat} rival={rival} small={small} actions={actions} />
      ))}
    </section>
  );
}
