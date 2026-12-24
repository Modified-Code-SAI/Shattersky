/**
 * Canonical 6-Tab Settings Architecture (`/design-game` Vol 05 Ch 04):
 * Gameplay · Controls · Graphics · Audio · Accessibility · Interface
 * Short scannable labels, tabular-nums readouts, zero wall-of-text scroll.
 */
import { Fragment } from 'preact';
import { memo } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  ACTIONS,
  KEYS_PER_ACTION,
  keyLabel,
  keysOf,
  type ActionGroup,
} from '../game/input/bindings.ts';
import {
  COLORBLIND_MODES,
  FOG_RELIEF_RANGE,
  FOV_RANGE,
  RIVAL_PERSONALITY_CHOICES,
  SPEED_RANGE,
  SUBTITLE_SCALE_RANGE,
  UI_SCALE_RANGE,
  VOLUME_RANGE,
  type ColorblindMode,
  type RivalPersonalityChoice,
  type Settings,
} from '../game/settings.ts';
import { QUALITY_NAMES, type QualityName } from '../game/stage.ts';
import type { UiActions } from './actions.ts';
import { AudioWaveIcon } from './Icons.tsx';
import { ACTION_GROUPS, Modal } from './Menus.tsx';
import type { SettingsModel } from './model.ts';

type SettingsTab = 'gameplay' | 'controls' | 'graphics' | 'audio' | 'accessibility' | 'interface';

const SETTINGS_TABS: readonly { readonly id: SettingsTab; readonly label: string }[] = [
  { id: 'gameplay', label: 'Gameplay' },
  { id: 'controls', label: 'Controls' },
  { id: 'graphics', label: 'Graphics' },
  { id: 'audio', label: 'Audio' },
  { id: 'accessibility', label: 'Accessibility' },
  { id: 'interface', label: 'Interface' },
];

const QUALITY_LABELS: Record<QualityName, string> = {
  auto: 'Auto',
  ultra: 'Ultra',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

const COLORBLIND_LABELS: Record<ColorblindMode, string> = {
  none: 'Default',
  deuteranopia: 'Deuteranopia',
  protanopia: 'Protanopia',
  tritanopia: 'Tritanopia',
};

const PERSONALITY_INFO: Record<
  RivalPersonalityChoice,
  { readonly label: string; readonly note: string }
> = {
  auto: { label: 'Auto', note: 'Mixed rival AI styles' },
  rusher: { label: 'Rusher', note: 'Early aggressive raids' },
  architect: { label: 'Architect', note: 'Heavy walls & wards' },
  combo: { label: 'Combo', note: 'Chains elemental spells' },
};

const PLACES = Array.from({ length: KEYS_PER_ACTION }, (_, place) => place);

type SliderKey =
  | 'panSpeed'
  | 'rotateSpeed'
  | 'zoomSpeed'
  | 'uiScale'
  | 'subtitleScale'
  | 'volume'
  | 'musicVolume'
  | 'effectsVolume'
  | 'ambienceVolume'
  | 'voiceVolume'
  | 'fovDeg'
  | 'fogRelief';

function Slider({
  name,
  label,
  tip,
  range,
  values,
  actions,
  testid,
  formatOutput,
}: {
  name: SliderKey;
  label: string;
  tip?: string;
  range: { readonly min: number; readonly max: number; readonly step: number };
  values: Settings;
  actions: UiActions;
  testid?: string;
  formatOutput?: (value: number) => string;
}) {
  const value = values[name];
  return (
    <label class="field" title={tip}>
      <span>{label}</span>
      <input
        type="range"
        min={range.min}
        max={range.max}
        step={range.step}
        value={value}
        onInput={(event) => actions.changeSetting(name, Number(event.currentTarget.value))}
        data-testid={testid ?? `setting-${name}`}
      />
      <output class="tnum">
        {formatOutput ? formatOutput(value) : `${Math.round(value * 100)}%`}
      </output>
    </label>
  );
}

function Toggle({
  name,
  label,
  tip,
  values,
  actions,
  testid,
}: {
  name:
    | 'edgePan'
    | 'showReadout'
    | 'muted'
    | 'subtitles'
    | 'highContrast'
    | 'guide'
    | 'readAloud'
    | 'screenShake'
    | 'combatNumbers'
    | 'cinematicEffects'
    | 'reducedMotion';
  label: string;
  tip?: string;
  values: Settings;
  actions: UiActions;
  testid?: string;
}) {
  return (
    <label class="field check" title={tip}>
      <input
        type="checkbox"
        checked={values[name]}
        onChange={(event) => actions.changeSetting(name, event.currentTarget.checked)}
        data-testid={testid ?? `setting-${name}`}
      />
      <span>{label}</span>
    </label>
  );
}

function KeyRows({
  group,
  model,
  actions,
}: {
  group: ActionGroup;
  model: SettingsModel;
  actions: UiActions;
}) {
  const capture = model.capture;
  return (
    <>
      <tr class="group-row">
        <th colSpan={KEYS_PER_ACTION + 1} scope="colgroup">
          {group}
        </th>
      </tr>
      {ACTIONS.filter((entry) => entry.group === group).map((entry) => {
        const keys = keysOf(model.values.bindings, entry.id);
        return (
          <tr key={entry.id}>
            <th scope="row">{entry.label}</th>
            {PLACES.map((place) => {
              const key = keys[place];
              const waiting = capture?.action === entry.id && capture.place === place;
              return (
                <td key={place}>
                  <span class="bind">
                    <button
                      type="button"
                      class={waiting ? 'keycap waiting' : 'keycap'}
                      onClick={() => actions.beginRebind(entry.id, place)}
                      data-testid={`bind-${entry.id}-${place}`}
                      title={`Rebind ${entry.label}`}
                    >
                      {waiting ? 'Press a key' : key === undefined ? 'Not set' : keyLabel(key)}
                    </button>
                    {key === undefined || waiting ? null : (
                      <button
                        type="button"
                        class="quiet clear"
                        onClick={() => actions.clearBinding(entry.id, place)}
                        data-testid={`unbind-${entry.id}-${place}`}
                        aria-label={`Remove ${keyLabel(key)} from ${entry.label}`}
                        title="Clear key"
                      >
                        ×
                      </button>
                    )}
                  </span>
                </td>
              );
            })}
          </tr>
        );
      })}
    </>
  );
}

export const SettingsPanel = memo(function SettingsPanel({
  model,
  actions,
}: {
  model: SettingsModel;
  actions: UiActions;
}) {
  const values = model.values;
  const [tab, setTab] = useState<SettingsTab>('gameplay');
  const [confirmReset, setConfirmReset] = useState(false);
  const [testedAudio, setTestedAudio] = useState(false);
  const confirmResetRef = useRef(false);

  useEffect(() => {
    if (!testedAudio) return;
    const timer = window.setTimeout(() => setTestedAudio(false), 1400);
    return () => window.clearTimeout(timer);
  }, [testedAudio]);

  useEffect(() => {
    confirmResetRef.current = confirmReset;
    if (!confirmReset) return;
    const timer = window.setTimeout(() => {
      confirmResetRef.current = false;
      setConfirmReset(false);
    }, 15_000);
    return () => window.clearTimeout(timer);
  }, [confirmReset]);

  return (
    <Modal title="Settings" testid="settings" wide onClose={() => actions.closePanel()}>
      <div class="atlas-tabs" role="tablist" aria-label="Settings categories">
        {SETTINGS_TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            class={tab === entry.id ? 'atlas-tab on' : 'atlas-tab'}
            onClick={() => setTab(entry.id)}
            data-testid={`settings-tab-${entry.id}`}
          >
            {entry.label}
          </button>
        ))}
      </div>

      <div class="scroll settings-grid">
        {tab === 'gameplay' ? (
          <>
            <Toggle
              name="guide"
              label="In-Game Coach"
              tip="Show compact objective tips and world highlights"
              values={values}
              actions={actions}
            />
            <Toggle
              name="combatNumbers"
              label="Combat Numbers"
              tip="Floating damage, healing, and loot values"
              values={values}
              actions={actions}
            />
            <Toggle
              name="cinematicEffects"
              label="Cinematic FX"
              tip="Paragon ultimate aura and solo hitstop (off under Reduced Motion)"
              values={values}
              actions={actions}
            />
            <Toggle
              name="screenShake"
              label="Screen Shake"
              tip="Camera impulse on heavy impacts"
              values={values}
              actions={actions}
            />
            <div class="settings-personality" data-testid="setting-personality-group">
              <div class="personality-row" role="group" aria-label="AI Style">
                <span class="dim small">AI Style</span>
                {RIVAL_PERSONALITY_CHOICES.map((choice) => {
                  const selected = values.rivalPersonality === choice;
                  return (
                    <button
                      key={choice}
                      type="button"
                      class={selected ? 'on' : undefined}
                      aria-pressed={selected}
                      onClick={() => actions.changeSetting('rivalPersonality', choice)}
                      title={PERSONALITY_INFO[choice].note}
                      data-testid={`setting-personality-${choice}`}
                    >
                      {PERSONALITY_INFO[choice].label}
                    </button>
                  );
                })}
              </div>
              <p class="dim small" data-testid="setting-personality-note">
                {PERSONALITY_INFO[values.rivalPersonality].note}
              </p>
            </div>
          </>
        ) : null}

        {tab === 'controls' ? (
          <>
            <Slider
              name="panSpeed"
              label="Pan Speed"
              range={SPEED_RANGE}
              values={values}
              actions={actions}
            />
            <Slider
              name="rotateSpeed"
              label="Turn Speed"
              range={SPEED_RANGE}
              values={values}
              actions={actions}
            />
            <Slider
              name="zoomSpeed"
              label="Zoom Speed"
              range={SPEED_RANGE}
              values={values}
              actions={actions}
            />
            <Toggle
              name="edgePan"
              label="Edge Pan"
              tip="Pan camera when cursor touches screen edge"
              values={values}
              actions={actions}
            />
            <p class="notice" role="status" data-testid="settings-notice">
              {model.notice ?? ''}
            </p>
            <table class="bindings">
              <tbody>
                {ACTION_GROUPS.map((group) => (
                  <Fragment key={group}>
                    <KeyRows group={group} model={model} actions={actions} />
                  </Fragment>
                ))}
              </tbody>
            </table>
          </>
        ) : null}

        {tab === 'graphics' ? (
          <>
            <label class="field">
              <span>Quality</span>
              <select
                value={values.quality}
                onChange={(event) => {
                  const chosen = QUALITY_NAMES.find((name) => name === event.currentTarget.value);
                  if (chosen !== undefined) actions.changeSetting('quality', chosen);
                }}
                data-testid="setting-quality"
              >
                {QUALITY_NAMES.map((name) => (
                  <option key={name} value={name}>
                    {QUALITY_LABELS[name]}
                  </option>
                ))}
              </select>
              <output />
            </label>
            <Slider
              name="fovDeg"
              label="Camera FOV"
              range={FOV_RANGE}
              values={values}
              actions={actions}
              testid="setting-fov"
              formatOutput={(deg) => `${Math.round(deg)}°`}
            />
            <Slider
              name="fogRelief"
              label="Fog Relief"
              range={FOG_RELIEF_RANGE}
              values={values}
              actions={actions}
              testid="setting-fog-relief"
            />
          </>
        ) : null}

        {tab === 'audio' ? (
          <>
            <Slider
              name="volume"
              label="Master"
              range={VOLUME_RANGE}
              values={values}
              actions={actions}
            />
            <Slider
              name="musicVolume"
              label="Music"
              range={VOLUME_RANGE}
              values={values}
              actions={actions}
            />
            <Slider
              name="effectsVolume"
              label="SFX"
              range={VOLUME_RANGE}
              values={values}
              actions={actions}
            />
            <Slider
              name="ambienceVolume"
              label="Ambience"
              range={VOLUME_RANGE}
              values={values}
              actions={actions}
            />
            <Slider
              name="voiceVolume"
              label="Voices"
              range={VOLUME_RANGE}
              values={values}
              actions={actions}
            />
            <Toggle name="muted" label="Mute All" values={values} actions={actions} />
            {actions.testAudioCue !== undefined ? (
              <div class="settings-audio-test">
                <button
                  type="button"
                  class="quiet"
                  disabled={values.muted}
                  onClick={() => {
                    actions.testAudioCue?.();
                    setTestedAudio(true);
                  }}
                  data-testid="setting-test-audio"
                >
                  <AudioWaveIcon muted={values.muted} />{' '}
                  {values.muted ? 'Muted' : testedAudio ? 'Played' : 'Test Sound'}
                </button>
              </div>
            ) : null}
          </>
        ) : null}

        {tab === 'accessibility' ? (
          <>
            <label class="field">
              <span>Colourblind</span>
              <select
                value={values.colorblindMode}
                onChange={(event) => {
                  const chosen = COLORBLIND_MODES.find(
                    (mode) => mode === event.currentTarget.value,
                  );
                  if (chosen !== undefined) actions.changeSetting('colorblindMode', chosen);
                }}
                data-testid="setting-colorblindMode"
              >
                {COLORBLIND_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {COLORBLIND_LABELS[mode]}
                  </option>
                ))}
              </select>
              <output />
            </label>
            <Toggle
              name="reducedMotion"
              label="Reduced Motion"
              tip="Disables menu motion, hitstop, and flash pulses"
              values={values}
              actions={actions}
              testid="setting-reduced-motion"
            />
            <Toggle
              name="highContrast"
              label="High Contrast"
              tip="Raises border and scrim contrast (XAG 102)"
              values={values}
              actions={actions}
            />
            <Toggle
              name="subtitles"
              label="Subtitles"
              tip="Display voice captions"
              values={values}
              actions={actions}
            />
            <Slider
              name="subtitleScale"
              label="Subtitle Size"
              range={SUBTITLE_SCALE_RANGE}
              values={values}
              actions={actions}
            />
            <Toggle
              name="readAloud"
              label="Voice Coach"
              tip="Read coach steps aloud"
              values={values}
              actions={actions}
            />
          </>
        ) : null}

        {tab === 'interface' ? (
          <>
            <Slider
              name="uiScale"
              label="UI Scale"
              range={UI_SCALE_RANGE}
              values={values}
              actions={actions}
            />
            <Toggle
              name="showReadout"
              label="Tech Readout (F3)"
              tip="Show FPS, tick, and checksum overlay"
              values={values}
              actions={actions}
            />
          </>
        ) : null}
      </div>

      <div class="row">
        {tab === 'controls' ? (
          <button
            type="button"
            class={confirmReset ? 'danger' : undefined}
            onClick={() => {
              if (!confirmResetRef.current) {
                confirmResetRef.current = true;
                setConfirmReset(true);
                return;
              }
              confirmResetRef.current = false;
              setConfirmReset(false);
              actions.resetBindings();
            }}
            data-testid="reset-keys"
          >
            {confirmReset ? 'Confirm Reset' : 'Reset Keys'}
          </button>
        ) : null}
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
