/**
 * The raid deck and the raid's status: squad cards with counts, the Paragon
 * and its powers, Invocations, the raid clock, Sigils earned and loot taken.
 */
import { relicById } from '@shattersky/data';
import { SIGILS, type RaidEndReason, type Sigil } from '@shattersky/protocol';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { CampaignMission } from '../game/campaign.ts';
import {
  emptyChronicle,
  factionResonances,
  wardenLevelSummary,
  type RaidRewardReceipt,
  type WardenChronicle,
} from '../game/chronicle.ts';
import type { RaidBreakdownModel, RaidContribution } from '../game/raid-recap.ts';
import { postRaidAdvice } from '../game/tactical-coach.ts';
import type { UiActions } from './actions.ts';
import { Bar } from './Bar.tsx';
import { BrassCrest, CornerFiligree } from './Filigree.tsx';
import { amount, clock, hpTone, roman } from './format.ts';
import {
  AetherIcon,
  ArmyIcon,
  CheckIcon,
  CrownSunIcon,
  DustSparkIcon,
  PowerBoltIcon,
  SigilIcon,
  SkystoneIcon,
  StarBadgeIcon,
  StarshardIcon,
  TargetIcon,
} from './Icons.tsx';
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

const BOSS_MONUMENT_META: Readonly<
  Record<string, { readonly monument: string; readonly titan: string; readonly accent: string }>
> = {
  'hm-3': { monument: 'Emerald Verdant Spire', titan: 'Sylvaron', accent: '#6ce89c' },
  'sc-3': { monument: 'Solar Armillary Spire', titan: 'Ignis-Vael', accent: '#ffc65c' },
  'fs-3': { monument: 'Glacial Prism Obelisk', titan: 'Borealis Rex', accent: '#7ee4ff' },
  'sp-3': { monument: 'Shattered Crown Reliquary', titan: 'Valkyra-Thane', accent: '#d18aff' },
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
  const cooling = power.cooldown > 0;
  const sweep = Math.max(0.04, Math.min(1, power.cooldownRatio ?? 1));
  const wasCoolingRef = useRef(cooling);
  const [gleaming, setGleaming] = useState(false);

  useEffect(() => {
    const finishedCooldown = wasCoolingRef.current && !cooling && power.ready;
    wasCoolingRef.current = cooling;
    if (!finishedCooldown) return;
    setGleaming(true);
    const timer = window.setTimeout(() => setGleaming(false), 750);
    return () => window.clearTimeout(timer);
  }, [cooling, power.ready]);

  const cardClass = [
    'card',
    'power',
    power.selected ? 'selected' : '',
    cooling ? 'cooling' : '',
    power.ready && !cooling ? 'power-ready' : '',
    gleaming ? 'ready-gleam-active' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      class={cardClass}
      disabled={!power.ready}
      onClick={onPick}
      data-testid={testid}
      title={title}
    >
      {cooling ? (
        <>
          <span class="cd-sweep" aria-hidden="true" style={{ transform: `scaleX(${sweep})` }} />
          <span class="cd-conic" aria-hidden="true" style={{ '--cd-progress': String(sweep) }} />
        </>
      ) : null}
      {gleaming ? <span class="ready-gleam" aria-hidden="true" /> : null}
      {power.key === '' ? null : <span class="key">{power.key}</span>}
      <span class="name">{power.name}</span>
      {power.lockedUntilTier !== null ? (
        <span class="role">Tier {roman(power.lockedUntilTier)}</span>
      ) : (
        <Price price={power.price} class="role" />
      )}
      {cooling ? (
        <span class="count">{power.cooldown}s</span>
      ) : power.count === null ? null : (
        <span class="count">×{power.count}</span>
      )}
    </button>
  );
}

const PARAGON_STATUS: Record<ParagonCardModel['state'], string> = {
  ready: 'Ready',
  landing: 'Landing',
  fighting: '',
  fallen: '',
};

function ParagonCard({ paragon, actions }: { paragon: ParagonCardModel; actions: UiActions }) {
  const status =
    paragon.state === 'fighting'
      ? `${paragon.hp}/${paragon.maxHp}`
      : paragon.state === 'fallen'
        ? `${paragon.revivesIn}s`
        : PARAGON_STATUS[paragon.state];
  const share = paragon.hp / Math.max(1, paragon.maxHp);
  return (
    <div class="paragon" aria-label="Your Paragon">
      <TipButton
        tip={paragonTip(paragon.type, paragon.name, [
          'Pick it, then click the sandy ring to land your Paragon. Once it is down, a right click sends it to a spot, or at a building or a defender.',
        ])}
        side="above"
        class={`card hero paragon-${paragon.state}${paragon.selected ? ' selected' : ''}`}
        disabled={paragon.state !== 'ready'}
        onClick={() => actions.armParagon()}
        data-testid="paragon"
      >
        <Portrait id={paragon.type} keyLabel={paragon.key} />
        <span class="name">{paragon.name}</span>
        <span class="role">{status}</span>
        {paragon.state === 'fighting' ? (
          <div class={`hp-meter ${hpTone(share)}`} aria-hidden="true">
            <Bar share={share} notched />
          </div>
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

function contributionDetail(item: RaidContribution, side: 'attacker' | 'defender'): string {
  const parts = [`${amount(item.damage)} dmg`];
  if (side === 'attacker' && item.destroyed > 0) {
    parts.push(`${item.destroyed} felled`);
  } else if (item.slain > 0) {
    parts.push(`${item.slain} stopped`);
  }
  return parts.join(' · ');
}

function RaidBreakdown({ breakdown }: { breakdown: RaidBreakdownModel }) {
  if (breakdown.attackers.length === 0 && breakdown.defenders.length === 0) return null;
  const maxAttacker = Math.max(1, ...breakdown.attackers.map((item) => item.damage));
  const maxDefender = Math.max(1, ...breakdown.defenders.map((item) => item.damage));
  return (
    <div class="raid-breakdown" data-testid="raid-breakdown" aria-label="Battle breakdown">
      {breakdown.attackers.length > 0 ? (
        <div class="breakdown-col">
          <h3>Raid vanguard</h3>
          <ul>
            {breakdown.attackers.map((item, idx) => {
              const isMvp = idx === 0 && item.damage > 0;
              return (
                <li key={item.id} class={isMvp ? 'standout-mvp' : undefined}>
                  <div class="entry-head">
                    <span class="entry-name">
                      {item.name}
                      {isMvp ? (
                        <span class="breakdown-badge mvp" data-testid="breakdown-mvp">
                          ★ MVP
                        </span>
                      ) : null}
                    </span>
                    <span class="entry-stat">{contributionDetail(item, 'attacker')}</span>
                  </div>
                  <span class="entry-bar attacker" aria-hidden="true">
                    <span
                      style={{
                        width: `${Math.max(4, Math.round((item.damage / maxAttacker) * 100))}%`,
                      }}
                    />
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {breakdown.defenders.length > 0 ? (
        <div class="breakdown-col">
          <h3>Stronghold standouts</h3>
          <ul>
            {breakdown.defenders.map((item, idx) => {
              const isAnchor = idx === 0 && item.damage > 0;
              return (
                <li key={item.id} class={isAnchor ? 'standout-anchor' : undefined}>
                  <div class="entry-head">
                    <span class="entry-name">
                      {item.name}
                      {isAnchor ? (
                        <span class="breakdown-badge anchor" data-testid="breakdown-anchor">
                          <ArmyIcon /> Anchor
                        </span>
                      ) : null}
                    </span>
                    <span class="entry-stat">{contributionDetail(item, 'defender')}</span>
                  </div>
                  <span class="entry-bar defender" aria-hidden="true">
                    <span
                      style={{
                        width: `${Math.max(4, Math.round((item.damage / maxDefender) * 100))}%`,
                      }}
                    />
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function RaidHud({
  model,
  guided,
  mission = null,
  chronicle = emptyChronicle(),
  receipt = null,
  comboChain = null,
  liveObjectives,
  nextMissionId = null,
  actions,
}: {
  model: RaidModel;
  /** The troop the guide's hint names: its squad card glows while it has squads to land. */
  guided: string | null;
  /** Active Sky-Conquest campaign mission when assaulting a campaign island. */
  mission?: CampaignMission | null;
  /** Persistent Warden Chronicle for contextual post-raid tactical coaching. */
  chronicle?: WardenChronicle;
  /** Post-raid Chronicle XP, Starfire, Dust, Keys, and Bonus Objectives receipt. */
  receipt?: RaidRewardReceipt | null;
  /** Live in-raid rapid destruction combo chain pill. */
  comboChain?: { readonly count: number; readonly label: string } | null;
  /** Live in-raid Campaign Bonus Objectives tracker. */
  liveObjectives?: readonly {
    readonly id: string;
    readonly label: string;
    readonly done: boolean;
    readonly alreadyClaimed: boolean;
    readonly detail?: string;
  }[];
  /** Next unlocked campaign island ID when a mission is cleared. */
  nextMissionId?: string | null;
  actions: UiActions;
}) {
  const ended = model.phase === 'ended';
  const phase = model.phase === 'scout' ? 'Scout' : 'Assault';
  // A raid that a partner flies too.
  const shared = model.partners.length > 0;
  const built = barelyBuiltLine(model.renownSigils);
  const pct =
    model.destructible > 0
      ? Math.min(100, Math.round((model.destroyed / model.destructible) * 100))
      : 0;
  const resultTone =
    model.sigils.length >= 3
      ? 'result-ruin'
      : model.sigils.length > 0
        ? 'result-victory'
        : 'result-defeat';
  const missionXp =
    mission === null
      ? 0
      : model.sigils.length > 0
        ? Math.round(mission.baseXp * (model.sigils.length / 3))
        : 35;
  const coach = ended
    ? postRaidAdvice({
        sigils: model.sigils.length,
        destroyed: model.destroyed,
        destructible: model.destructible,
        mission,
        chronicle,
        receipt,
        usedParagon: model.paragon !== null && model.paragon.state !== 'ready',
      })
    : null;
  return (
    <>
      <section class="panel raid" aria-label="Raid status">
        <div class="clock" data-testid="clock">
          {ended ? 'Raid over' : `${phase} ${clock(model.secondsLeft)}`}
        </div>
        {mission === null ? null : (
          <p class="dim small raid-mission" data-testid="raid-mission" title={mission.mutator}>
            <strong>
              Island {mission.index}: {mission.name}
            </strong>
            {mission.mutator !== '' ? ` · ${mission.mutator}` : ''}
          </p>
        )}
        <div class="progress">
          <span data-testid="destroyed">
            {model.destroyed} of {model.destructible} destroyed
          </span>
          <Sigils earned={model.sigils} />
        </div>
        <div
          class={`raid-meter${pct >= 100 ? ' ruin' : pct >= 50 ? ' breached' : ''}`}
          aria-hidden="true"
          title={`${pct}% destruction — 50% earns Breach`}
        >
          <span class="raid-meter-fill" style={{ width: `${pct}%` }} />
          <span class="breach-mark" />
        </div>
        {!ended && comboChain !== null && comboChain.count >= 2 ? (
          <div class="combo-chain-pill" data-testid="combo-chain" role="status">
            <strong>{comboChain.count}×</strong>
            <span>{comboChain.label}</span>
          </div>
        ) : null}
        {!ended && liveObjectives !== undefined && liveObjectives.length > 0 ? (
          <ul
            class="raid-objectives"
            aria-label="Campaign bonus objectives"
            data-testid="raid-objectives"
          >
            {liveObjectives.map((obj) => (
              <li key={obj.id} class={obj.done ? 'raid-obj-item done' : 'raid-obj-item'}>
                <span class="raid-obj-check" aria-hidden="true">
                  {obj.done ? '✓' : '○'}
                </span>
                <span class="raid-obj-label">{obj.label}</span>
                {obj.detail !== undefined ? (
                  <span class="raid-obj-detail tabular">{obj.detail}</span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {!ended && mission !== null && chronicle.equippedRelics.length > 0
          ? (() => {
              const relics = chronicle.equippedRelics
                .map((id) => relicById(id))
                .filter((r) => r !== undefined);
              const resonances = factionResonances(chronicle.equippedRelics);
              if (relics.length === 0) return null;
              return (
                <div
                  class="raid-relic-strip"
                  aria-label="Equipped Sky-Relics"
                  data-testid="raid-active-relics"
                >
                  {relics.map((relic) => (
                    <span
                      key={relic.id}
                      class={`raid-relic-pill rarity-${relic.rarity}`}
                      title={`${relic.name}: ${relic.tagline}`}
                    >
                      ✦ {relic.name}
                    </span>
                  ))}
                  {resonances.map((res) => (
                    <span key={res.faction} class="raid-relic-pill resonance" title={res.summary}>
                      ◈ {res.name}
                    </span>
                  ))}
                </div>
              );
            })()
          : null}
        <Loot loot={model.loot} />
        {model.kind === 'skirmish' && built !== null ? (
          <p class="dim" data-testid="raid-built">
            {built}
          </p>
        ) : null}
        {shared ? (
          <div class="team-bond-wrap" data-testid="raid-together">
            <p
              class="together"
              title="Both skyships land on the same stronghold (up to 70% army each). Fight near each other or chain Invocations to charge Team Bond!"
            >
              A raid with your partner
            </p>
            {model.teamBond !== undefined && model.teamBond !== null ? (
              <div
                class={model.teamBond.active ? 'team-bond active' : 'team-bond'}
                data-testid="team-bond"
                title="When your units fight within 6 tiles of your partner's troops or chain Invocations, both teams gain +15% Attack & Move Speed and charge a Team Bond Surge!"
              >
                <span class="bond-label">
                  {model.teamBond.active ? 'Team Bond +15% Active!' : 'Team Bond'}
                  {model.teamBond.comboCount > 0 ? ` · ${model.teamBond.comboCount}× Surge` : ''}
                </span>
                <div class="bond-meter" aria-hidden="true">
                  <Bar share={Math.min(1, model.teamBond.charge / 1000)} />
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
        {/* Up here, away from the deck, where a hurried click cannot end the raid by mistake. */}
        {ended ? null : (
          <div class="raid-actions">
            <button
              type="button"
              class={`rally-flare-btn${model.rallyFlareArmed === true ? ' selected' : ''}${model.rallyFlareActive === true ? ' active' : ''}`}
              disabled={model.rallyFlareUsed === true || model.phase !== 'assault'}
              aria-pressed={model.rallyFlareArmed === true}
              onClick={() => actions.armRallyFlare?.()}
              data-testid="raid-rally-flare"
              title={
                model.rallyFlareUsed === true
                  ? 'Rally Flare already spent on this raid'
                  : 'Fire your 1-charge Rally Flare to redirect all living raiders toward a chosen target or spot'
              }
            >
              {model.rallyFlareKey !== undefined && model.rallyFlareKey !== '' ? (
                <span class="key">{model.rallyFlareKey}</span>
              ) : null}
              {model.rallyFlareUsed === true
                ? model.rallyFlareActive === true
                  ? 'Rally Active'
                  : 'Used'
                : 'Rally Flare (1)'}
            </button>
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
          </div>
        )}
      </section>

      {ended ? (
        <section
          class={`panel result ${resultTone}`}
          data-testid="result"
          aria-label="How the raid ended"
        >
          <CornerFiligree variant="ceremony" />
          <span class="result-kicker">
            {mission !== null
              ? `${mission.isBoss ? 'Boss Fortress' : `Island ${mission.index}`} · ${mission.name}`
              : model.sigils.length >= 3
                ? 'Total Victory'
                : model.sigils.length > 0
                  ? 'Raid Victory'
                  : 'Raid Complete'}
          </span>
          <h2>{model.endReason === null ? 'Raid over' : END_TITLES[model.endReason]}</h2>
          <BrassCrest className="result-crest" />
          <div class="earned">
            <Sigils earned={model.sigils} />
          </div>
          <p>
            {model.sigils.length === 0
              ? 'No Sigils earned.'
              : `Sigils earned: ${model.sigils.map((sigil) => SIGIL_NAMES[sigil]).join(', ')}.`}
          </p>
          {mission === null ? null : (
            <p class="dim small" data-testid="result-mission">
              {model.sigils.length > 0
                ? `${model.sigils.length}/3 ★ Campaign Sigils · +${missionXp} Paragon Mastery XP`
                : `Attempt complete · +${missionXp} Paragon Mastery XP`}
            </p>
          )}
          {mission !== null && mission.isBoss && model.sigils.length > 0
            ? (() => {
                const monument = BOSS_MONUMENT_META[mission.id];
                if (monument === undefined) return null;
                return (
                  <div
                    class="result-boss-monument"
                    data-testid="result-boss-monument"
                    style={{ '--monument-accent': monument.accent }}
                  >
                    <div class="result-boss-monument-copy">
                      <span class="result-boss-monument-kicker">
                        {receipt?.firstClearBonus === true
                          ? `✦ Boss Seal Claimed · ${monument.titan} Vanquished`
                          : `✦ Citadel Trophy Active · ${monument.titan}`}
                      </span>
                      <strong>3D Monument Erected: {monument.monument}</strong>
                      <p class="dim small">Standing in 3D on your Home Citadel outer terrace.</p>
                    </div>
                    <button
                      type="button"
                      class="quiet result-visit-citadel"
                      onClick={() => actions.openBuilder()}
                      data-testid="result-visit-citadel"
                    >
                      Visit Citadel →
                    </button>
                  </div>
                );
              })()
            : null}
          {receipt !== null ? (
            <div class="result-chronicle" data-testid="result-chronicle">
              {receipt.leveledUp ? (
                <div class="result-levelup" data-testid="result-levelup">
                  ★ WARDEN LEVEL UP! Lv. {receipt.oldLevel} → Lv. {receipt.newLevel} (+1 Talent
                  Point · +1 Gilded Key!)
                </div>
              ) : null}
              <div class="result-loot-pills tnum">
                <span class="loot-pill xp">+{amount(receipt.xpGained)} XP</span>
                <span class="loot-pill gold">
                  <CrownSunIcon /> +{amount(receipt.crownsGained)}
                </span>
                <span class="loot-pill aether">
                  <DustSparkIcon /> +{amount(receipt.dustGained)}
                </span>
                {receipt.keysGained.ironwood > 0 ? (
                  <span class="loot-pill key">+{receipt.keysGained.ironwood} Ironwood Key</span>
                ) : null}
                {receipt.keysGained.gilded > 0 ? (
                  <span class="loot-pill key gilded">+{receipt.keysGained.gilded} Gilded Key</span>
                ) : null}
                {receipt.keysGained.mythic > 0 ? (
                  <span class="loot-pill key mythic">+{receipt.keysGained.mythic} Mythic Key</span>
                ) : null}
              </div>
              {receipt.firstWinBonus ? (
                <p class="small result-bonus-note" data-testid="result-first-win">
                  <StarBadgeIcon /> 2× First Win Bonus
                </p>
              ) : null}
              {receipt.firstClearBonus ? (
                <p class="small result-bonus-note">
                  <DustSparkIcon /> First-Clear Bonus
                </p>
              ) : null}
              {receipt.comboBonusCrowns > 0 ? (
                <p class="small result-bonus-note tnum">
                  <PowerBoltIcon /> Combo Bonus: +{amount(receipt.comboBonusCrowns)}{' '}
                  <CrownSunIcon />
                </p>
              ) : null}
              {receipt.newlyCompletedObjectives.length > 0 ? (
                <ul class="result-objectives tnum">
                  {receipt.newlyCompletedObjectives.map((obj) => (
                    <li key={obj.id}>
                      <CheckIcon /> {obj.label} (+{obj.crownReward} <CrownSunIcon /> · +
                      {obj.dustReward} <DustSparkIcon />)
                    </li>
                  ))}
                </ul>
              ) : null}
              {(() => {
                const lv = wardenLevelSummary(chronicle.xp);
                return (
                  <div class="result-warden-progress" data-testid="result-warden-progress">
                    <div class="result-warden-head">
                      <strong>
                        Warden Lv. {lv.level} · {lv.title}
                      </strong>
                      <span class="dim small">
                        {lv.nextLevelXp > 0
                          ? `${amount(lv.currentLevelXp)} / ${amount(lv.nextLevelXp)} XP · Next Lv: +1 Talent & Gilded Key`
                          : `${amount(lv.xp)} XP · Max Warden Level`}
                      </span>
                    </div>
                    <div class="warden-xp-track">
                      <Bar share={lv.progress} />
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : null}
          {model.kind === 'skirmish' && model.sigils.length > model.renownSigils ? (
            <p data-testid="result-built">
              The stronghold was barely built, so only {model.renownSigils} of them earned Renown.
            </p>
          ) : null}
          <p class="dim">
            {model.destroyed} of {model.destructible} structures destroyed ({pct}%).
          </p>
          {shared ? (
            <p class="dim" data-testid="result-together">
              You flew it with your partner. The Sigils count for both of you, and the loot was
              split evenly.
            </p>
          ) : null}
          {model.breakdown === undefined || model.breakdown === null ? null : (
            <RaidBreakdown breakdown={model.breakdown} />
          )}
          {coach !== null ? (
            <div class="raid-coach" data-testid="raid-coach">
              <div class="raid-coach-copy">
                <span class="raid-coach-kicker">Tactical Advisor · {coach.headline}</span>
                <p class="small">{coach.tip}</p>
              </div>
              {coach.action !== null && coach.actionLabel !== null ? (
                <button
                  type="button"
                  class="quiet raid-coach-btn"
                  onClick={() =>
                    actions.openPanel(
                      coach.action === 'forge'
                        ? 'warforge'
                        : coach.action === 'vault'
                          ? 'vault'
                          : 'campaign',
                    )
                  }
                  data-testid="result-coach-action"
                >
                  {coach.actionLabel} →
                </button>
              ) : null}
            </div>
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
              {nextMissionId !== null && model.sigils.length > 0 ? (
                <button
                  type="button"
                  class="primary"
                  onClick={() => actions.launchCampaignMission(nextMissionId)}
                  data-testid="next-mission"
                >
                  Next Island →
                </button>
              ) : null}
              {mission !== null && model.sigils.length > 0
                ? (() => {
                    const heroicCleared = (chronicle.heroicStars[mission.id] ?? 0) > 0;
                    const mythicCleared = (chronicle.mythicStars[mission.id] ?? 0) > 0;
                    if (mythicCleared) return null;
                    const nextTier = heroicCleared ? 'mythic' : 'heroic';
                    return (
                      <button
                        type="button"
                        class={`result-escalate-btn tier-${nextTier}`}
                        onClick={() => actions.launchCampaignMission(mission.id, nextTier)}
                        data-testid="result-escalate-difficulty"
                      >
                        {nextTier === 'mythic' ? 'Challenge Mythic ★★' : 'Challenge Heroic ★'}
                      </button>
                    );
                  })()
                : null}
              <button
                type="button"
                class={nextMissionId !== null && model.sigils.length > 0 ? undefined : 'primary'}
                onClick={() => actions.restart()}
                data-testid="restart"
                data-start="true"
              >
                Raid again
              </button>
              {receipt !== null &&
              receipt.keysGained.ironwood + receipt.keysGained.gilded + receipt.keysGained.mythic >
                0 ? (
                <button
                  type="button"
                  onClick={() => actions.openPanel('vault')}
                  data-testid="result-open-vault"
                >
                  Open Vault Chest
                </button>
              ) : null}
              {model.kind === 'ownRaid' && mission === null ? (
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
          {model.hoverTarget !== undefined && model.hoverTarget !== null ? (
            <aside class="raid-hover-inspect" data-testid="raid-hover-inspect" aria-live="polite">
              <div class="raid-hover-head">
                <strong>{model.hoverTarget.name}</strong>
                <span class="raid-hover-lvl">Lv.{model.hoverTarget.level}</span>
                {model.hoverTarget.elevated ? (
                  <span class="raid-hover-badge high-ground">▲ High Ground +15%</span>
                ) : null}
                {model.hoverTarget.category === 'core' ? (
                  <span class="raid-hover-badge core">★ Heartfall Target</span>
                ) : null}
                {model.hoverTarget.engaged ? (
                  <span class="raid-hover-badge engaged">
                    <TargetIcon /> Firing
                  </span>
                ) : null}
                {model.hoverTarget.focus > 0 ? (
                  <span class="raid-hover-badge focused tnum">
                    <PowerBoltIcon /> Focus ×{model.hoverTarget.focus}
                  </span>
                ) : null}
              </div>
              <div class="raid-hover-hp">
                <span
                  class={`raid-hover-bar ${hpTone(model.hoverTarget.hp / Math.max(1, model.hoverTarget.maxHp))}`}
                >
                  <Bar share={model.hoverTarget.hp / Math.max(1, model.hoverTarget.maxHp)} />
                </span>
                <span class="tabular small">
                  {amount(model.hoverTarget.hp)} / {amount(model.hoverTarget.maxHp)} HP
                </span>
              </div>
              {model.hoverTarget.weapon !== null ? (
                <p class="raid-hover-weapon">{model.hoverTarget.weapon}</p>
              ) : null}
            </aside>
          ) : null}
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
