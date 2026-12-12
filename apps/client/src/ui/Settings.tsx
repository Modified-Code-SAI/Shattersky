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
  SPEED_RANGE,
  SUBTITLE_SCALE_RANGE,
  UI_SCALE_RANGE,
  VOLUME_RANGE,
  type ColorblindMode,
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
  | 'voiceVolume';

function Slider({
  name,
  label,
  range,
  values,
  actions,
}: {
  name: SliderKey;
  label: string;
  range: { readonly min: number; readonly max: number; readonly step: number };
  values: Settings;
  actions: UiActions;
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
        data-testid={`setting-${name}`}
      />
      <output>{Math.round(value * 100)}%</output>
    </label>
  );
}

function Toggle({
  name,
  label,
  values,
  actions,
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
    | 'cinematicEffects';
  label: string;
  values: Settings;
  actions: UiActions;
}) {
  return (
    <label class="field check">
      <input
        type="checkbox"
        checked={values[name]}
        onChange={(event) => actions.changeSetting(name, event.currentTarget.checked)}
        data-testid={`setting-${name}`}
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
  const confirmResetRef = useRef(false);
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

        <h3>Display &amp; Accessibility</h3>
        <Slider
          name="uiScale"
          label="Interface size"
          range={UI_SCALE_RANGE}
          values={values}
          actions={actions}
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
