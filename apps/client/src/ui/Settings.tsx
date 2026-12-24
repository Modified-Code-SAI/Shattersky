/**
 * The settings window: how loud the game is, how the camera feels, how big the
 * interface is, the graphics preset, and which key does what.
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
import { ACTION_GROUPS, Modal } from './Menus.tsx';
import type { SettingsModel } from './model.ts';

const QUALITY_LABELS: Record<QualityName, string> = {
  auto: 'Automatic',
  ultra: 'Ultra',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

const COLORBLIND_LABELS: Record<ColorblindMode, string> = {
  none: 'Default',
  deuteranopia: 'Deuteranopia (Red-Green)',
  protanopia: 'Protanopia (Red-Weak)',
  tritanopia: 'Tritanopia (Blue-Yellow)',
};

const PERSONALITY_INFO: Record<
  RivalPersonalityChoice,
  { readonly label: string; readonly note: string }
> = {
  auto: {
    label: 'Auto',
    note: 'Assigns distinct Rusher, Architect, and Combo rival personalities per seat.',
  },
  rusher: {
    label: 'Rusher',
    note: 'Early aggressive skyship raids and rapid Rally Flare pressure.',
  },
  architect: {
    label: 'Architect',
    note: 'Fortifies walls, layered defenses, and timed Perfect-Ward parries.',
  },
  combo: {
    label: 'Combo',
    note: 'Chains elemental Invocations like Singularity and Arc Overload.',
  },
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
  range,
  values,
  actions,
  testid,
  formatOutput,
}: {
  name: SliderKey;
  label: string;
  range: { readonly min: number; readonly max: number; readonly step: number };
  values: Settings;
  actions: UiActions;
  testid?: string;
  formatOutput?: (value: number) => string;
}) {
  const value = values[name];
  return (
    <label class="field">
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
      <output>{formatOutput ? formatOutput(value) : `${Math.round(value * 100)}%`}</output>
    </label>
  );
}

function Toggle({
  name,
  label,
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
  values: Settings;
  actions: UiActions;
  testid?: string;
}) {
  return (
    <label class="field check">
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
                      title={`Change the key for: ${entry.label}`}
                    >
                      {waiting ? 'Press a key' : key === undefined ? 'Not set' : keyLabel(key)}
                    </button>
                    {key === undefined || waiting ? null : (
                      <button
                        type="button"
                        class="quiet clear"
                        onClick={() => actions.clearBinding(entry.id, place)}
                        data-testid={`unbind-${entry.id}-${place}`}
                        aria-label={`Remove ${keyLabel(key)} from: ${entry.label}`}
                        title="Remove this key"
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
      <div class="scroll">
        <h3>Sound</h3>
        <Slider
          name="volume"
          label="Volume"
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
          label="Sound effects"
          range={VOLUME_RANGE}
          values={values}
          actions={actions}
        />
        <Slider
          name="ambienceVolume"
          label="Ambience & weather"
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
        <Toggle name="muted" label="Mute all sound" values={values} actions={actions} />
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
              {values.muted
                ? 'Audio muted — unmute to test'
                : testedAudio
                  ? '♪ Chime played'
                  : '♪ Test Sound & Effects'}
            </button>
          </div>
        ) : null}
        <Toggle
          name="subtitles"
          label="Show the words of voice lines"
          values={values}
          actions={actions}
        />
        <Slider
          name="subtitleScale"
          label="Subtitle size"
          range={SUBTITLE_SCALE_RANGE}
          values={values}
          actions={actions}
        />

        <h3>Camera</h3>
        <Slider
          name="fovDeg"
          label="Camera FOV (32°–62°)"
          range={FOV_RANGE}
          values={values}
          actions={actions}
          testid="setting-fov"
          formatOutput={(deg) => `${Math.round(deg)}°`}
        />
        <Slider
          name="panSpeed"
          label="Pan speed"
          range={SPEED_RANGE}
          values={values}
          actions={actions}
        />
        <Slider
          name="rotateSpeed"
          label="Turn speed"
          range={SPEED_RANGE}
          values={values}
          actions={actions}
        />
        <Slider
          name="zoomSpeed"
          label="Zoom speed"
          range={SPEED_RANGE}
          values={values}
          actions={actions}
        />
        <Toggle
          name="edgePan"
          label="Pan when the pointer rests on an edge of the window"
          values={values}
          actions={actions}
        />
        <Toggle
          name="screenShake"
          label="Camera shake on heavy combat impacts"
          values={values}
          actions={actions}
        />

        <h3>Display, Comfort &amp; Accessibility</h3>
        <Slider
          name="uiScale"
          label="Interface size"
          range={UI_SCALE_RANGE}
          values={values}
          actions={actions}
        />
        <Slider
          name="fogRelief"
          label="Fog / Darkness relief"
          range={FOG_RELIEF_RANGE}
          values={values}
          actions={actions}
          testid="setting-fog-relief"
        />
        <label class="field">
          <span>Graphics</span>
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
        <label class="field">
          <span>Colourblind palette</span>
          <select
            value={values.colorblindMode}
            onChange={(event) => {
              const chosen = COLORBLIND_MODES.find((mode) => mode === event.currentTarget.value);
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
          label="Reduced motion & bright flash relief"
          values={values}
          actions={actions}
          testid="setting-reduced-motion"
        />
        <Toggle
          name="highContrast"
          label="High contrast edges and focus outlines"
          values={values}
          actions={actions}
        />
        <Toggle
          name="combatNumbers"
          label="Floating combat numbers, healing, and loot popups"
          values={values}
          actions={actions}
        />
        <Toggle
          name="cinematicEffects"
          label="Cinematic Paragon ultimate pulse, aura, and solo hitstop (auto-off with Reduced Motion)"
          values={values}
          actions={actions}
        />
        <Toggle
          name="guide"
          label="Show the live in-game tutorial in every game mode (arrows, highlights & step-by-step coach)"
          values={values}
          actions={actions}
        />
        <Toggle
          name="readAloud"
          label="Read tutorial steps aloud (spoken voice guidance)"
          values={values}
          actions={actions}
        />
        <Toggle
          name="showReadout"
          label="Show the technical readout: renderer, tick and checksum"
          values={values}
          actions={actions}
        />

        <h3>Rival AI Personality</h3>
        <div class="settings-personality" data-testid="setting-personality-group">
          <div class="personality-row" role="group" aria-label="Rival AI personality">
            {RIVAL_PERSONALITY_CHOICES.map((choice) => {
              const selected = values.rivalPersonality === choice;
              return (
                <button
                  key={choice}
                  type="button"
                  class={selected ? 'on' : undefined}
                  aria-pressed={selected}
                  onClick={() => actions.changeSetting('rivalPersonality', choice)}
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

        <h3>Keys</h3>
        <p class="dim">
          Click a key, then press the one you want instead. Esc leaves it as it was. Each action can
          have two keys.
        </p>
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
      </div>
      <div class="row">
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
          {confirmReset ? 'Click again to reset all keys' : 'Put every key back'}
        </button>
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
