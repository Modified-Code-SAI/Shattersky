/**
 * The Field Codex: an interactive encyclopedia of every Paragon hero, troop,
 * stronghold structure, and Invocation in Shattersky, drawn live from
 * `GAME_DATA` and `about.ts`.
 */
import { useState } from 'preact/hooks';
import {
  GAME_DATA,
  type AscensionTier,
  type ParagonDef,
  type StructureCategory,
  type StructureDef,
  type UnitDef,
} from '@shattersky/data';
import { PARAGON_THEMES, isParagonId, type ParagonId } from '../game/paragons.ts';
import type { UiActions } from './actions.ts';
import { aboutParagon, aboutStructure, aboutUnit } from './about.ts';
import { roman } from './format.ts';
import { Modal } from './Menus.tsx';
import { Portrait } from './Portrait.tsx';
import { signOf } from './signs.ts';

type CodexTab = 'paragons' | 'troops' | 'structures' | 'invocations';

const TABS: readonly { readonly id: CodexTab; readonly label: string }[] = [
  { id: 'paragons', label: 'Paragons' },
  { id: 'troops', label: 'Troops' },
  { id: 'structures', label: 'Structures' },
  { id: 'invocations', label: 'Invocations' },
];

const STRUCTURE_GROUPS: readonly {
  readonly id: StructureCategory;
  readonly label: string;
}[] = [
  { id: 'defense', label: 'Defenses' },
  { id: 'resource', label: 'Economy' },
  { id: 'army', label: 'Army & Utility' },
  { id: 'trap', label: 'Hidden Traps' },
  { id: 'wall', label: 'Walls & Gates' },
  { id: 'core', label: 'Core' },
];

const INVOCATION_NOTES: Readonly<Record<string, string>> = {
  starstrike:
    'Calls down a blazing meteor strike that blasts structures and troops in a wide area.',
  mendingLight: 'Bathes an area in golden light, steadily healing your ground squads inside.',
  galeSurge: 'Unleashes a violent gust in the chosen direction, shoving units and bending shots.',
  aegisVeil: 'Wraps nearby raiders in a shimmering shield that absorbs incoming defense fire.',
  frostbind: 'Freezes defenses inside the ring, sharply slowing their fire rate and movement.',
  riftStep: 'Opens a sky-rift that accelerates allied troops surging through the target zone.',
};

const WARDEN_NOTES: Readonly<Record<string, string>> = {
  mend: 'Instantly repairs a damaged structure on your island while under raid.',
  ward: 'Shields a chosen structure so it takes no damage for several seconds.',
  thunderclap: 'Strikes a spot on your island with thunder, stunning nearby raiders.',
};

function formatDps(damage: number, cooldownMs: number): string {
  if (damage <= 0 || cooldownMs <= 0) return '—';
  const dps = Math.round((damage * 1000) / cooldownMs);
  return `${dps} DPS`;
}

function tierBadge(tier: AscensionTier): string {
  return `Tier ${roman(tier)}`;
}

function costLine(cost: {
  readonly skystone?: number;
  readonly aether?: number;
  readonly starshards?: number;
}): string {
  const parts: string[] = [];
  if ((cost.skystone ?? 0) > 0) parts.push(`${cost.skystone} Skystone`);
  if ((cost.aether ?? 0) > 0) parts.push(`${cost.aether} Aether`);
  if ((cost.starshards ?? 0) > 0) parts.push(`${cost.starshards} Starshards`);
  return parts.length === 0 ? 'Free' : parts.join(' · ');
}

function ParagonsTab({
  selectedParagon,
  actions,
}: {
  selectedParagon: ParagonId;
  actions: UiActions;
}) {
  return (
    <div class="codex-grid codex-paragons" data-testid="codex-paragons">
      {GAME_DATA.paragons.map((paragon: ParagonDef) => {
        const about = aboutParagon(paragon.id);
        const lv1 = paragon.levels[0];
        const chosen = paragon.id === selectedParagon;
        const theme = isParagonId(paragon.id) ? PARAGON_THEMES[paragon.id] : null;
        return (
          <article
            key={paragon.id}
            class={chosen ? 'codex-card paragon-entry active' : 'codex-card paragon-entry'}
            style={theme === null ? undefined : { '--paragon-accent': theme.accent }}
            data-testid={`codex-paragon-${paragon.id}`}
          >
            <div class="codex-head">
              <Portrait id={paragon.id} />
              <div class="codex-title">
                <h3>{paragon.name}</h3>
                <p class="codex-meta">
                  {paragon.title} · {paragon.archetype}
                </p>
                <p class="codex-stats">
                  {paragon.layer === 'air' ? 'Flying' : 'Ground'}
                  {lv1 === undefined
                    ? ''
                    : ` · ${lv1.hp} HP · ${formatDps(lv1.damage, paragon.attack.cooldownMs)}`}
                </p>
              </div>
              {isParagonId(paragon.id) ? (
                <button
                  type="button"
                  class={chosen ? 'on codex-pick' : 'codex-pick'}
                  aria-pressed={chosen}
                  onClick={() => actions.changeSetting('paragon', paragon.id as ParagonId)}
                  data-testid={`codex-select-${paragon.id}`}
                >
                  {chosen ? 'Active' : 'Select'}
                </button>
              ) : null}
            </div>
            {about === null ? null : (
              <div class="codex-copy">
                <p>{about.does}</p>
                <p class="dim small">{about.use}</p>
              </div>
            )}
            <ul class="codex-powers">
              {paragon.powers.map((power) => (
                <li key={power.id}>
                  <strong>{power.name}</strong>
                  <span class="dim small">
                    {tierBadge(power.unlockTier)} · {Math.round(power.cooldownMs / 1000)}s CD
                    {costLine(power.cost) === 'Free' ? '' : ` · ${costLine(power.cost)}`}
                  </span>
                </li>
              ))}
            </ul>
          </article>
        );
      })}
    </div>
  );
}

function TroopsTab() {
  return (
    <div class="codex-grid codex-troops" data-testid="codex-troops">
      {GAME_DATA.units.map((unit: UnitDef) => {
        const about = aboutUnit(unit.id);
        const lv1 = unit.levels[0];
        const sign = signOf(unit);
        const statLine =
          lv1 === undefined
            ? ''
            : unit.attack !== undefined
              ? `${lv1.hp} HP · ${formatDps(lv1.damage, unit.attack.cooldownMs)}`
              : lv1.heal !== undefined
                ? `${lv1.hp} HP · Heals ${lv1.heal}`
                : `${lv1.hp} HP`;
        return (
          <article key={unit.id} class="codex-card" data-testid={`codex-unit-${unit.id}`}>
            <div class="codex-head">
              <Portrait id={unit.id} sign={sign} />
              <div class="codex-title">
                <h3>
                  {unit.name} <span class="codex-tier">{tierBadge(unit.unlockTier)}</span>
                </h3>
                <p class="codex-meta">
                  {unit.role} · Squad of {unit.squadSize} ·{' '}
                  {unit.slot === 'siege' ? 'Siege slot' : `${unit.capacity} cap`}
                </p>
                <p class="codex-stats">
                  {statLine} · {unit.layer === 'air' ? 'Flying' : 'Ground'}
                  {lv1 === undefined ? '' : ` · ${costLine(lv1.cost)}`}
                </p>
              </div>
            </div>
            {about === null ? null : (
              <div class="codex-copy">
                <p>{about.does}</p>
                {about.weak === null ? null : (
                  <p class="codex-weak small">
                    <strong>Countered by:</strong> {about.weak}
                  </p>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

function StructuresTab() {
  return (
    <div class="codex-sections" data-testid="codex-structures">
      {STRUCTURE_GROUPS.map((group) => {
        const items = GAME_DATA.structures.filter((s: StructureDef) => s.category === group.id);
        if (items.length === 0) return null;
        return (
          <section key={group.id} class="codex-group">
            <h3>{group.label}</h3>
            <div class="codex-grid codex-structures-grid">
              {items.map((structure: StructureDef) => {
                const about = aboutStructure(structure.id);
                const lv1 = structure.levels[0];
                const weaponStat =
                  structure.weapon !== undefined && lv1?.damage !== undefined && lv1.damage > 0
                    ? ` · ${formatDps(lv1.damage, structure.weapon.cooldownMs)} (${structure.weapon.hits})`
                    : '';
                const prodStat =
                  structure.produces !== undefined && (lv1?.producedPerMinute ?? 0) > 0
                    ? ` · +${lv1?.producedPerMinute}/m ${structure.produces}`
                    : '';
                return (
                  <article key={structure.id} class="codex-card compact">
                    <div class="codex-title">
                      <h4>
                        {structure.name}{' '}
                        <span class="codex-tier">{tierBadge(structure.unlockTier)}</span>
                      </h4>
                      <p class="codex-stats">
                        {lv1 === undefined ? '' : `${lv1.hp} HP`}
                        {weaponStat}
                        {prodStat}
                        {lv1 === undefined ? '' : ` · ${costLine(lv1.cost)}`}
                      </p>
                    </div>
                    {about === null ? null : <p class="small">{about.does}</p>}
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function InvocationsTab() {
  return (
    <div class="codex-sections" data-testid="codex-invocations">
      <section class="codex-group">
        <h3>Raid Invocations</h3>
        <div class="codex-grid codex-structures-grid">
          {GAME_DATA.invocations.map((inv) => (
            <article key={inv.id} class="codex-card compact">
              <div class="codex-title">
                <h4>
                  {inv.name} <span class="codex-tier">{tierBadge(inv.unlockTier)}</span>
                </h4>
                <p class="codex-stats">
                  {costLine(inv.cost)} · {Math.round(inv.prepareMs / 1000)}s prepare
                  {inv.durationMs === undefined ? '' : ` · ${Math.round(inv.durationMs / 1000)}s`}
                </p>
              </div>
              <p class="small">
                {INVOCATION_NOTES[inv.id] ?? 'Cast from your skyship during an active raid.'}
              </p>
            </article>
          ))}
        </div>
      </section>
      <section class="codex-group">
        <h3>Warden Defense Powers</h3>
        <div class="codex-grid codex-structures-grid">
          {GAME_DATA.wardenPowers.map((power) => (
            <article key={power.id} class="codex-card compact">
              <div class="codex-title">
                <h4>{power.name}</h4>
                <p class="codex-stats">
                  {costLine(power.cost)} · {Math.round(power.cooldownMs / 1000)}s cooldown
                </p>
              </div>
              <p class="small">
                {WARDEN_NOTES[power.id] ?? 'Used while defending your island from a raid.'}
              </p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

export function CodexPanel({
  selectedParagon,
  actions,
}: {
  selectedParagon: ParagonId;
  actions: UiActions;
}) {
  const [tab, setTab] = useState<CodexTab>('paragons');

  return (
    <Modal title="Field Codex" testid="codex" kicker="Shattersky Reference" wide>
      <div class="codex-tabs" role="tablist" aria-label="Codex sections">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            class={tab === entry.id ? 'on' : undefined}
            onClick={() => setTab(entry.id)}
            data-testid={`codex-tab-${entry.id}`}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <div class="scroll codex-body">
        {tab === 'paragons' ? (
          <ParagonsTab selectedParagon={selectedParagon} actions={actions} />
        ) : tab === 'troops' ? (
          <TroopsTab />
        ) : tab === 'structures' ? (
          <StructuresTab />
        ) : (
          <InvocationsTab />
        )}
      </div>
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
}
