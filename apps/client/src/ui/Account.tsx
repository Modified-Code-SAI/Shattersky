/**
 * The Warden's own window: their name, whether they are signed in, where
 * their stronghold is kept, and their record.
 */
import { useEffect, useState } from 'preact/hooks';
import { EXPEDITION_RELICS, GAME_DATA } from '@shattersky/data';
import type { AccountModel } from '../account/account.ts';
import { RECORD_KEYS, type WardenRecord } from '../account/record.ts';
import { NAME_MAX } from '../account/save.ts';
import {
  MAX_CAMPAIGN_STARS,
  bossesDefeated,
  emptyCampaignProgress,
  totalCampaignStars,
  type CampaignProgress,
} from '../game/campaign.ts';
import {
  emptyChronicle,
  wardenLevelSummary,
  wardenPowerScore,
  type WardenChronicle,
} from '../game/chronicle.ts';
import {
  emptyMasteryProgress,
  masterySummaryFor,
  totalMasteryRank,
  type MasteryProgress,
} from '../game/mastery.ts';
import { PARAGON_IDS } from '../game/paragons.ts';
import type { UiActions } from './actions.ts';
import { Bar } from './Bar.tsx';
import { amount } from './format.ts';
import { Modal } from './Menus.tsx';
import { Portrait } from './Portrait.tsx';

const RECORD_LABELS: Record<keyof WardenRecord, string> = {
  matches: 'Matches played',
  won: 'Matches won',
  raids: 'Raids flown',
  sigils: 'Sigils earned',
  destroyed: 'Buildings brought down',
  cleanDefenses: 'Raids turned away',
};

/** Where the save is kept, as a sentence. */
function keepingInWords(model: AccountModel): string {
  if (!model.online) {
    return 'Your name, your stronghold and your record are saved in this browser. Signing in, to have them on every computer you play on, arrives with online play.';
  }
  if (model.keeping === 'account') {
    return 'Your name, your stronghold and your record are saved to your account. Sign in on any computer and they are there.';
  }
  if (model.keeping === 'saving') return 'Saving to your account.';
  if (model.keeping === 'waiting') {
    return 'Saved in this browser. Your account could not be reached, so it does not have your latest changes yet.';
  }
  return 'Your name, your stronghold and your record are saved in this browser only. Sign in to have them on every computer you play on.';
}

/**
 * Takes what is in the name field as the Warden's name, and shows the name the
 * game then holds: the typed one tidied up, or the old one when it was refused.
 * The game is asked for that name, because the one this window was last drawn
 * with can be a name behind. Taking the same name twice changes nothing, so
 * Enter and leaving the field can both call this.
 */
function takeName(field: HTMLInputElement, actions: UiActions): void {
  field.value = actions.renameWarden(field.value);
}

export function AccountPanel({
  model,
  chronicle = emptyChronicle(),
  campaign = emptyCampaignProgress(),
  mastery = emptyMasteryProgress(),
  actions,
}: {
  model: AccountModel;
  chronicle?: WardenChronicle;
  campaign?: CampaignProgress;
  mastery?: MasteryProgress;
  actions: UiActions;
}) {
  const signedIn = model.signedIn;
  const levelInfo = wardenLevelSummary(chronicle.xp);
  const stars = totalCampaignStars(campaign);
  const bosses = bossesDefeated(campaign);
  const relicsOwned = Object.keys(chronicle.ownedRelics).length;
  const heroicClears =
    Object.values(chronicle.heroicStars).filter((s) => s > 0).length +
    Object.values(chronicle.mythicStars).filter((s) => s > 0).length;
  const topParagonRank = Math.max(
    1,
    ...PARAGON_IDS.map((id) => masterySummaryFor(mastery, id).rank),
  );
  const fleetPower = wardenPowerScore(chronicle, topParagonRank);
  const combinedMastery = totalMasteryRank(mastery);
  return (
    <Modal title="Your Warden" testid="account" onClose={() => actions.closePanel()}>
      <div class="account">
        <label class="field name">
          <span>Name</span>
          <input
            // The window is drawn again many times a second, so the field keeps what is
            // typed in it by itself, and is the same field from one drawing to the next:
            // a field that was swapped for a new one would lose what was being typed.
            // A name from the game (signing in can bring one) is put in only while the
            // player is not typing.
            ref={(field) => {
              if (field === null || document.activeElement === field) return;
              if (field.value !== model.name) field.value = model.name;
            }}
            type="text"
            defaultValue={model.name}
            maxLength={NAME_MAX}
            autocomplete="off"
            spellcheck={false}
            // The name is taken when Enter is pressed, which also leaves the field,
            // and when the field is left any other way.
            onBlur={(event) => takeName(event.currentTarget, actions)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              takeName(event.currentTarget, actions);
              event.currentTarget.blur();
            }}
            data-testid="account-name"
          />
        </label>

        {signedIn ? (
          <p data-testid="account-who">
            Signed in{model.signedInAs === null ? '' : ` as ${model.signedInAs}`}.
          </p>
        ) : null}
        <p class="dim" data-testid="account-keeping" data-keeping={model.keeping}>
          {keepingInWords(model)}
        </p>
        <p class="notice" role="status" data-testid="account-notice">
          {model.notice}
        </p>

        {model.hasSetAside ? (
          <button
            type="button"
            onClick={() => actions.bringBackBlueprint()}
            data-testid="account-bring-back"
          >
            Bring back the stronghold this browser held
          </button>
        ) : null}

        {model.hasBlueprint ? (
          <p class="dim small" data-testid="account-blueprint">
            Stronghold blueprint saved — press Build next in any match to place it step by step.
          </p>
        ) : null}

        {model.standings === undefined ? null : (
          <>
            <h3>Live standings</h3>
            <dl class="record" data-testid="account-standings">
              <div>
                <dt>Sky league</dt>
                <dd data-testid="standings-league">{model.standings.league}</dd>
              </div>
              <div>
                <dt>Rating</dt>
                <dd data-testid="standings-rating">{amount(model.standings.rating)}</dd>
              </div>
              <div>
                <dt>Live matches</dt>
                <dd data-testid="standings-matches">{amount(model.standings.matches)}</dd>
              </div>
              <div>
                <dt>Live wins</dt>
                <dd data-testid="standings-won">{amount(model.standings.won)}</dd>
              </div>
              <div>
                <dt>Live Renown</dt>
                <dd data-testid="standings-renown">{amount(model.standings.renown)}</dd>
              </div>
            </dl>
          </>
        )}

        <section
          class="chronicle-ledger"
          aria-label="Warden Chronicle & Conquest Ledger"
          data-testid="warden-chronicle-ledger"
        >
          <div class="ledger-head">
            <div>
              <h3>
                Warden Chronicle · Lv. {levelInfo.level} ({levelInfo.title})
              </h3>
              <p class="dim small">
                Fleet Power <strong>{amount(fleetPower)}</strong> · {amount(chronicle.crowns)} ☀
                Starfire · {amount(chronicle.dust)} ✧ Dust ·{' '}
                {chronicle.keys.ironwood + chronicle.keys.gilded + chronicle.keys.mythic} Vault Keys
              </p>
            </div>
            <div class="ledger-links">
              <button
                type="button"
                class="quiet"
                onClick={() => actions.openPanel('campaign')}
                data-testid="ledger-to-campaign"
              >
                Campaign
              </button>
              <button
                type="button"
                class="quiet"
                onClick={() => actions.openPanel('warforge')}
                data-testid="ledger-to-forge"
              >
                War-Forge
              </button>
              <button
                type="button"
                class="quiet"
                onClick={() => actions.openPanel('vault')}
                data-testid="ledger-to-vault"
              >
                Vault
              </button>
            </div>
          </div>
          <div class="warden-xp-track">
            <Bar share={levelInfo.progress} />
          </div>
          <dl class="record ledger-stats">
            <div>
              <dt>Campaign Sigils</dt>
              <dd>
                {stars} / {MAX_CAMPAIGN_STARS} ★
              </dd>
            </div>
            <div>
              <dt>Boss Fortresses</dt>
              <dd>{bosses} / 4</dd>
            </div>
            <div>
              <dt>Bonus Objectives</dt>
              <dd>{chronicle.objectivesDone.length} / 60</dd>
            </div>
            <div>
              <dt>Sky-Relics Owned</dt>
              <dd>
                {relicsOwned} / {EXPEDITION_RELICS.length}
              </dd>
            </div>
            <div>
              <dt>Best Combo Chain</dt>
              <dd>{chronicle.stats.bestComboChain}×</dd>
            </div>
            <div>
              <dt>Vault Chests Opened</dt>
              <dd>{amount(chronicle.chestsOpened)}</dd>
            </div>
            <div>
              <dt>Heroic / Mythic Clears</dt>
              <dd>{heroicClears}</dd>
            </div>
            <div>
              <dt>War-Forge Ranks</dt>
              <dd>{chronicle.totalForgeUpgrades}</dd>
            </div>
          </dl>
          <div class="ledger-boss-seals" data-testid="ledger-boss-seals">
            {(() => {
              const totalHeroic = Object.values(chronicle.heroicStars).reduce((s, n) => s + n, 0);
              const totalMythic = Object.values(chronicle.mythicStars).reduce((s, n) => s + n, 0);
              const bossSeals = [
                {
                  id: 'hm-3',
                  bossId: 'verdantWarden',
                  name: 'Sylvaron',
                  act: 'Act I',
                  accent: '#6ec47c',
                },
                {
                  id: 'sc-3',
                  bossId: 'solarWyrm',
                  name: 'Ignis-Vael',
                  act: 'Act II',
                  accent: '#f59e0b',
                },
                {
                  id: 'fs-3',
                  bossId: 'glacialSovereign',
                  name: 'Borealis Rex',
                  act: 'Act III',
                  accent: '#7dd3fc',
                },
                {
                  id: 'sp-3',
                  bossId: 'tempestLeviathan',
                  name: 'Valkyra-Thane',
                  act: 'Act IV',
                  accent: '#c084fc',
                },
              ] as const;
              return (
                <>
                  <div class="ledger-roster-head">
                    <span class="small">
                      <strong>Boss Titan Seals &amp; Saga Mastery</strong>
                    </span>
                    <span class="dim small tabular">
                      {stars}/60 ★ · {totalHeroic}/60 ◆ · {totalMythic}/60 ✦
                    </span>
                  </div>
                  <div class="boss-seal-grid">
                    {bossSeals.map((seal) => {
                      const earned = campaign.stars[seal.id] ?? 0;
                      const slain = earned > 0;
                      return (
                        <div
                          key={seal.id}
                          class={`boss-seal-chip${slain ? ' vanquished' : ''}`}
                          style={{ '--seal-accent': seal.accent }}
                        >
                          <span class="boss-seal-crest" aria-hidden="true">
                            <Portrait id={seal.bossId} />
                          </span>
                          <span class="boss-seal-meta">
                            <strong>{seal.name}</strong>
                            <small>
                              {slain
                                ? `${seal.act} · ${'★'.repeat(earned)}`
                                : `${seal.act} · Sealed`}
                            </small>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </>
              );
            })()}
          </div>
          <div class="ledger-paragon-roster" data-testid="ledger-paragon-roster">
            <div class="ledger-roster-head">
              <span class="small">
                <strong>Paragon Mastery Roster</strong>
              </span>
              <span class="dim small">Total Rank {combinedMastery} / 40</span>
            </div>
            <div class="ledger-paragon-grid">
              {PARAGON_IDS.map((id) => {
                const def = GAME_DATA.paragons.find((p) => p.id === id);
                const sum = masterySummaryFor(mastery, id);
                return (
                  <div key={id} class="ledger-paragon-chip">
                    <Portrait id={id} />
                    <span class="ledger-paragon-meta">
                      <strong>{def?.name ?? id}</strong>
                      <small>
                        R{sum.rank} · {sum.title}
                      </small>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <h3>Your record</h3>
        <dl class="record" data-testid="account-record">
          {RECORD_KEYS.map((key) => (
            <div key={key}>
              <dt>{RECORD_LABELS[key]}</dt>
              <dd data-testid={`record-${key}`}>{amount(model.record[key])}</dd>
            </div>
          ))}
        </dl>
        <p class="dim small">Matches you play to the end are counted here.</p>

        {model.quests !== undefined && model.quests.length > 0 ? (
          <>
            <h3>Warden Quests</h3>
            <div class="quest-list" data-testid="account-quests">
              {model.quests.map((quest) => (
                <div key={quest.id} class={quest.done ? 'quest-row done' : 'quest-row'}>
                  <div>
                    <strong>{quest.title}</strong>
                    <div class="dim small">{quest.detail}</div>
                  </div>
                  <span class="small">
                    {quest.done ? '✓ Complete' : `${quest.current}/${quest.goal}`} · +
                    {quest.xpReward} XP
                  </span>
                </div>
              ))}
            </div>
          </>
        ) : null}

        {model.history !== undefined && model.history.length > 0 ? (
          <>
            <h3>Recent matches</h3>
            <div class="quest-list" data-testid="account-history">
              {model.history.slice(0, 5).map((entry) => (
                <div key={entry.id} class="quest-row">
                  <span>
                    <strong>{entry.mode}</strong> · {entry.outcome.toUpperCase()}
                  </span>
                  <span class="dim small">
                    {entry.renown} Renown · {entry.sigils} Sigils
                  </span>
                </div>
              ))}
            </div>
          </>
        ) : null}

        <AccountDataControls actions={actions} />

        <div class="row">
          {model.online && model.keeping === 'waiting' ? (
            <button
              type="button"
              onClick={() => actions.retryAccount()}
              data-testid="account-retry"
            >
              Try again
            </button>
          ) : null}
          {model.online && !signedIn ? (
            <button
              type="button"
              class="primary"
              disabled={model.busy}
              onClick={() => actions.signIn()}
              data-testid="account-sign-in"
            >
              {model.busy ? 'Signing in' : 'Sign in with Google'}
            </button>
          ) : null}
          {signedIn ? (
            <button
              type="button"
              disabled={model.busy}
              onClick={() => actions.signOut()}
              data-testid="account-sign-out"
            >
              Sign out
            </button>
          ) : null}
          <button
            type="button"
            class={model.online && !signedIn ? undefined : 'primary'}
            onClick={() => actions.closePanel()}
            data-testid="close-panel"
          >
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}

function AccountDataControls({ actions }: { actions: UiActions }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    if (!confirmDelete) return;
    const timer = window.setTimeout(() => setConfirmDelete(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmDelete]);
  return (
    <div class="row" data-testid="account-data-controls">
      {actions.exportAccountData === undefined ? null : (
        <button
          type="button"
          class="quiet"
          onClick={() => actions.exportAccountData?.()}
          data-testid="account-export"
        >
          Export save JSON
        </button>
      )}
      {actions.deleteAccountData === undefined ? null : (
        <button
          type="button"
          class={confirmDelete ? 'danger' : 'quiet'}
          onClick={() => {
            if (confirmDelete) {
              setConfirmDelete(false);
              actions.deleteAccountData?.();
            } else {
              setConfirmDelete(true);
            }
          }}
          data-testid="account-delete"
        >
          {confirmDelete ? 'Confirm: Erase all save data?' : 'Delete save data'}
        </button>
      )}
      <button
        type="button"
        class="quiet"
        onClick={() => actions.openPanel('legal')}
        data-testid="account-legal"
      >
        Privacy &amp; Terms
      </button>
    </div>
  );
}
