/**
 * Community Strongholds Gallery & Global Warden Leaderboard modal.
 *
 * Players can browse and immediately raid strongholds across all 4 biomes,
 * publish their own Home Citadel layout, and track their standing on the
 * Global Warden Leaderboard.
 */
import { GAME_DATA, indexGameData } from '@shattersky/data';
import { memo } from 'preact/compat';
import { useMemo, useState } from 'preact/hooks';
import type { AccountModel } from '../account/account.ts';
import {
  STRONGHOLD_TITLE_MAX,
  queryStrongholds,
  strongholdDefenseSummary,
  type CommunityModel,
  type StrongholdSortMode,
} from '../account/community.ts';
import { MAX_CAMPAIGN_STARS } from '../game/campaign.ts';
import { BIOMES, BIOME_LIST, type BiomeId } from '../render/biomes.ts';
import type { UiActions } from './actions.ts';
import { amount, roman } from './format.ts';
import { ArmyIcon } from './Icons.tsx';
import { Modal } from './Menus.tsx';

const COMMUNITY_DATA = indexGameData(GAME_DATA);

type CommunityTab = 'strongholds' | 'leaderboard';

export const CommunityModal = memo(function CommunityModal({
  community,
  account,
  citadelBiome,
  hasBlueprint,
  actions,
}: {
  community: CommunityModel;
  account: AccountModel;
  citadelBiome: BiomeId;
  hasBlueprint: boolean;
  actions: UiActions;
}) {
  const [tab, setTab] = useState<CommunityTab>('strongholds');
  const [biomeFilter, setBiomeFilter] = useState<BiomeId | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<StrongholdSortMode>('featured');
  const existingOwn = community.strongholds.find((entry) => entry.own === true);
  const [title, setTitle] = useState(() => existingOwn?.title ?? `${account.name}'s Citadel`);

  const visibleStrongholds = useMemo(
    () =>
      queryStrongholds(community.strongholds, COMMUNITY_DATA, {
        biome: biomeFilter,
        query: searchQuery,
        sort: sortMode,
      }),
    [community.strongholds, biomeFilter, searchQuery, sortMode],
  );
  const biomeCounts = useMemo(() => {
    const counts: Record<BiomeId, number> = {
      highmeadow: 0,
      suncrest: 0,
      frostspire: 0,
      stormpeak: 0,
    };
    for (const s of community.strongholds) counts[s.biome] += 1;
    return counts;
  }, [community.strongholds]);

  const onPublish = (event: Event): void => {
    event.preventDefault();
    actions.publishHomeCitadel(title);
  };

  return (
    <Modal
      title="Community & Ranks"
      testid="community"
      kicker="Global Strongholds & Standings"
      wide
      onClose={() => actions.closePanel()}
    >
      <div class="community-tabbar">
        <div class="codex-tabs" role="tablist" aria-label="Community sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'strongholds'}
            class={tab === 'strongholds' ? 'on' : ''}
            onClick={() => setTab('strongholds')}
            data-testid="community-tab-strongholds"
          >
            Strongholds Gallery ({community.strongholds.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'leaderboard'}
            class={tab === 'leaderboard' ? 'on' : ''}
            onClick={() => setTab('leaderboard')}
            data-testid="community-tab-leaderboard"
          >
            Global Leaderboard
          </button>
        </div>
        <button
          type="button"
          class="quiet community-refresh"
          disabled={community.loading}
          onClick={() => actions.refreshCommunity()}
          data-testid="community-refresh"
        >
          {community.loading ? 'Syncing…' : 'Refresh'}
        </button>
      </div>

      {community.notice === null ? null : (
        <p class="community-notice" role="status" data-testid="community-notice">
          {community.notice}
        </p>
      )}

      {tab === 'strongholds' ? (
        <>
          <form class="publish-bar" onSubmit={onPublish} data-testid="publish-stronghold-form">
            <div class="publish-bar-copy">
              <strong>Publish Your Home Citadel</strong>
              <span class="dim small">
                {hasBlueprint
                  ? `Ready to share your ${BIOMES[citadelBiome].name} stronghold for others to raid.`
                  : 'Open Home Citadel and save a blueprint first to publish it here.'}
              </span>
            </div>
            <div class="publish-bar-controls">
              <input
                type="text"
                maxLength={STRONGHOLD_TITLE_MAX}
                value={title}
                onInput={(event) => setTitle(event.currentTarget.value)}
                placeholder="Name your stronghold…"
                aria-label="Stronghold title"
                disabled={!hasBlueprint || community.publishing}
                data-testid="publish-title"
              />
              <button
                type="submit"
                class="primary"
                disabled={!hasBlueprint || community.publishing}
                data-testid="publish-submit"
              >
                {community.publishing ? 'Publishing…' : 'Publish'}
              </button>
            </div>
          </form>

          <div class="community-toolbar">
            <div class="biome-filter-row" role="group" aria-label="Filter strongholds by biome">
              <button
                type="button"
                class={biomeFilter === 'all' ? 'on' : ''}
                aria-pressed={biomeFilter === 'all'}
                onClick={() => setBiomeFilter('all')}
                data-testid="community-filter-all"
              >
                All Biomes ({community.strongholds.length})
              </button>
              {BIOME_LIST.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  class={biomeFilter === entry.id ? 'on' : ''}
                  aria-pressed={biomeFilter === entry.id}
                  onClick={() => setBiomeFilter(entry.id)}
                  data-testid={`community-filter-${entry.id}`}
                >
                  {entry.shortName} ({biomeCounts[entry.id]})
                </button>
              ))}
            </div>
            <div class="community-search-bar">
              <input
                type="search"
                value={searchQuery}
                onInput={(event) => setSearchQuery(event.currentTarget.value)}
                placeholder="Search citadel or Warden…"
                aria-label="Search community strongholds"
                data-testid="community-search"
              />
              <select
                value={sortMode}
                onChange={(event) => setSortMode(event.currentTarget.value as StrongholdSortMode)}
                aria-label="Sort community strongholds"
                data-testid="community-sort"
              >
                <option value="featured">Sort: Featured</option>
                <option value="defense">Sort: Highest Defense</option>
                <option value="tier">Sort: Highest Tier</option>
              </select>
            </div>
          </div>

          <div class="scroll community-grid" data-testid="community-strongholds">
            {visibleStrongholds.length === 0 ? (
              <div class="community-empty" data-testid="community-empty">
                <p class="dim">
                  No strongholds match{' '}
                  {searchQuery.trim() !== ''
                    ? `"${searchQuery.trim()}"`
                    : biomeFilter === 'all'
                      ? 'this gallery'
                      : BIOMES[biomeFilter].name}
                  .
                </p>
                {biomeFilter !== 'all' || searchQuery.trim() !== '' ? (
                  <button
                    type="button"
                    class="quiet"
                    onClick={() => {
                      setBiomeFilter('all');
                      setSearchQuery('');
                    }}
                  >
                    Reset filters
                  </button>
                ) : null}
              </div>
            ) : (
              visibleStrongholds.map((fortress) => {
                const biomeMeta = BIOMES[fortress.biome];
                const defense = strongholdDefenseSummary(fortress, COMMUNITY_DATA);
                const holdPct =
                  fortress.raids > 0
                    ? Math.round((fortress.defenses / fortress.raids) * 100)
                    : null;
                return (
                  <article
                    key={fortress.id}
                    class={`stronghold-card${fortress.own === true ? ' own' : ''}`}
                    style={{ '--biome-accent': biomeMeta.accentHex }}
                    data-testid={`stronghold-${fortress.id}`}
                  >
                    <div class="stronghold-head">
                      <div>
                        <h3>{fortress.title}</h3>
                        <p class="dim small">
                          by {fortress.ownerName}
                          {fortress.own === true ? ' (You)' : ''}
                        </p>
                      </div>
                      <span class="stronghold-biome">{biomeMeta.shortName}</span>
                    </div>
                    <div class="stronghold-defense-row">
                      <span
                        class="stronghold-defense-pill tnum"
                        data-testid={`stronghold-defense-${fortress.id}`}
                        title={`${defense.defenses} Defenses · ${defense.traps} Traps · ${defense.walls} Walls · ${fortress.synergyCount} Synergies`}
                      >
                        <ArmyIcon /> {amount(defense.rating)} · {defense.grade}
                      </span>
                      {holdPct !== null ? (
                        <span class="stronghold-hold-rate tabular">{holdPct}% held</span>
                      ) : null}
                    </div>
                    <div class="stronghold-stats">
                      <span>Tier {roman(fortress.tier)}</span>
                      <span>{fortress.layout.length} structures</span>
                      <span>{fortress.synergyCount} synergies</span>
                      {fortress.raids > 0 ? (
                        <span>
                          {fortress.defenses}/{fortress.raids} defended
                        </span>
                      ) : null}
                    </div>
                    <div class="stronghold-foot">
                      <button
                        type="button"
                        class="primary"
                        onClick={() => actions.raidStronghold(fortress)}
                        data-testid={`raid-stronghold-${fortress.id}`}
                      >
                        Raid Stronghold
                      </button>
                      {fortress.own === true && actions.unpublishStronghold !== undefined ? (
                        <button
                          type="button"
                          class="quiet"
                          onClick={() => actions.unpublishStronghold?.()}
                          data-testid="unpublish-stronghold"
                        >
                          Unpublish
                        </button>
                      ) : null}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </>
      ) : (
        <div class="scroll leaderboard-wrap" data-testid="community-leaderboard">
          <table class="standings leaderboard-table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col" class="who">
                  Warden
                </th>
                <th scope="col">Biome</th>
                <th scope="col" title={`Sky-Conquest Campaign Sigils (max ${MAX_CAMPAIGN_STARS})`}>
                  Campaign ★
                </th>
                <th scope="col" title="Combined Mastery Rank across all 4 Paragons">
                  Mastery
                </th>
                <th scope="col">Wins</th>
                <th scope="col">Renown</th>
              </tr>
            </thead>
            <tbody>
              {community.leaderboard.map((row, idx) => (
                <tr
                  key={row.uid}
                  class={row.local === true ? 'local' : undefined}
                  data-testid={row.local === true ? 'leaderboard-local' : `leaderboard-${idx + 1}`}
                >
                  <td class={`place${idx < 3 ? ` place-${idx + 1}` : ''}`}>{idx + 1}</td>
                  <th scope="row" class="who">
                    {row.name}
                    {row.local === true ? ' (You)' : ''}
                  </th>
                  <td>{BIOMES[row.citadelBiome].shortName}</td>
                  <td>
                    {row.campaignStars}/{MAX_CAMPAIGN_STARS}
                  </td>
                  <td>Rank {row.masteryRank}</td>
                  <td>{row.wins}</td>
                  <td class="renown">{row.renown}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!account.signedIn ? (
            <p class="dim small leaderboard-note">
              Sign in with Google from your Warden account panel to post your rank and strongholds
              globally.
            </p>
          ) : null}
        </div>
      )}

      <div class="row">
        <button
          type="button"
          class="primary"
          onClick={() => actions.closePanel()}
          data-testid="close-panel"
        >
          Done
        </button>
      </div>
    </Modal>
  );
});
