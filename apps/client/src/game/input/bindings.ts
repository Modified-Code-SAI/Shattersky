/**
 * Key bindings: which key does what, and how a player changes that.
 *
 * Every action has a name, a default key or two, and a place in the controls
 * list. A key is named by where it sits on the keyboard (`KeyW`, `Digit1`),
 * not by the letter printed on it, so W A S D stay under the same fingers on
 * every keyboard layout.
 *
 * This file is plain data and arithmetic, with no browser in it.
 */

export type ActionGroup =
  | 'Camera'
  | 'Picking'
  | 'Building'
  | 'Paragon'
  | 'Invocations'
  | 'Warden powers'
  | 'Getting around';

/**
 * When an action listens. A `placing` action only listens while a piece is in
 * hand or a building is selected, and then it wins over an `always` action on
 * the same key.
 */
export type ActionScope = 'always' | 'placing';

export interface ActionDef {
  readonly id: string;
  readonly label: string;
  readonly group: ActionGroup;
  readonly scope: ActionScope;
  /** Key codes, such as `KeyW`. At most two. */
  readonly keys: readonly string[];
  /** True for keys that act for as long as they are held, such as panning. */
  readonly held: boolean;
}

function action(
  id: string,
  label: string,
  group: ActionGroup,
  keys: readonly string[],
  options: { scope?: ActionScope; held?: boolean } = {},
): ActionDef {
  return {
    id,
    label,
    group,
    keys,
    scope: options.scope ?? 'always',
    held: options.held ?? false,
  };
}

const SLOT_COUNT = 9;

/** Every action, in the order the controls list shows them. */
export const ACTIONS = [
  action('panForward', 'Pan up', 'Camera', ['KeyW', 'ArrowUp'], { held: true }),
  action('panBack', 'Pan down', 'Camera', ['KeyS', 'ArrowDown'], { held: true }),
  action('panLeft', 'Pan left', 'Camera', ['KeyA', 'ArrowLeft'], { held: true }),
  action('panRight', 'Pan right', 'Camera', ['KeyD', 'ArrowRight'], { held: true }),
  action('rotateLeft', 'Turn left', 'Camera', ['KeyQ'], { held: true }),
  action('rotateRight', 'Turn right', 'Camera', ['KeyE'], { held: true }),
  action('zoomIn', 'Zoom in', 'Camera', ['Equal', 'NumpadAdd'], { held: true }),
  action('zoomOut', 'Zoom out', 'Camera', ['Minus', 'NumpadSubtract'], { held: true }),
  action('resetCamera', 'See the whole island', 'Camera', ['Home']),
  // KeyC is bound to invocation3, so Follow-Cam defaults to free KeyL ("Lock").
  action('toggleFollowCam', 'Follow Paragon camera', 'Camera', ['KeyL']),
  ...Array.from({ length: SLOT_COUNT }, (_, i) =>
    action(`slot${i + 1}`, `Pick card ${i + 1}`, 'Picking', [`Digit${i + 1}`]),
  ),
  action('cancel', 'Put down, or open the menu', 'Picking', ['Escape']),
  action('rotatePiece', 'Turn the piece in hand, or the selected building', 'Building', ['KeyR'], {
    scope: 'placing',
  }),
  action('removePiece', 'Remove the selected building', 'Building', ['Delete', 'Backspace']),
  action('prevDrawerTab', 'Open the drawer tab to the left', 'Building', ['BracketLeft']),
  action('nextDrawerTab', 'Open the drawer tab to the right', 'Building', ['BracketRight']),
  action('buildNext', 'Build the next piece of your blueprint', 'Building', ['KeyN']),
  // KeyB is bound to invocation5, so Quick Blueprint defaults to free KeyP ("bluePrint").
  action('quickBlueprint', 'Deploy saved blueprint', 'Building', ['KeyP']),
  action('paragonPower1', 'First power', 'Paragon', ['KeyF']),
  action('paragonPower2', 'Second power', 'Paragon', ['KeyG']),
  action('paragonPower3', 'Ultimate', 'Paragon', ['KeyR']),
  // KeyF is bound to paragonPower1, so Rally Flare defaults to free KeyH ("Horn").
  action('rallyFlare', 'Fire Rally Flare', 'Paragon', ['KeyH']),
  action('invocation1', 'Invocation 1', 'Invocations', ['KeyZ']),
  action('invocation2', 'Invocation 2', 'Invocations', ['KeyX']),
  action('invocation3', 'Invocation 3', 'Invocations', ['KeyC']),
  action('invocation4', 'Invocation 4', 'Invocations', ['KeyV']),
  action('invocation5', 'Invocation 5', 'Invocations', ['KeyB']),
  action('wardenPower1', 'Warden power 1', 'Warden powers', ['KeyT']),
  action('wardenPower2', 'Warden power 2', 'Warden powers', ['KeyY']),
  action('wardenPower3', 'Warden power 3', 'Warden powers', ['KeyU']),
  action('jumpToAlert', 'Jump to the latest alert', 'Getting around', ['Space']),
  action('swapView', 'Swap between home and your raid', 'Getting around', ['Tab']),
  action('toggleReadout', 'Show the technical readout', 'Getting around', ['F3']),
  action('toggleMute', 'Turn the sound off, or back on', 'Getting around', ['KeyM']),
] satisfies readonly ActionDef[] as readonly ActionDef[];

/** The name of an action, such as `panForward`. */
export type ActionId = string;

/** The keys of every action. Missing actions use their defaults. */
export type Bindings = Readonly<Record<string, readonly string[]>>;

/** How many keys one action may have. */
export const KEYS_PER_ACTION = 2;

const BY_ID = new Map<string, ActionDef>(ACTIONS.map((entry) => [entry.id, entry]));

export function actionDef(id: string): ActionDef | undefined {
  return BY_ID.get(id);
}

export function defaultBindings(): Record<string, string[]> {
  const bindings: Record<string, string[]> = {};
  for (const entry of ACTIONS) bindings[entry.id] = [...entry.keys];
  return bindings;
}

/** The keys an action listens to. */
export function keysOf(bindings: Bindings, id: string): readonly string[] {
  return bindings[id] ?? BY_ID.get(id)?.keys ?? [];
}

/**
 * Turns whatever was saved into a full, clean set of bindings. Unknown
 * actions are dropped, missing ones get their defaults, and anything that is
 * not a list of key names is ignored.
 */
export function sanitiseBindings(saved: unknown): Record<string, string[]> {
  const bindings = defaultBindings();
  if (typeof saved !== 'object' || saved === null) return bindings;
  const record = saved as Record<string, unknown>;
  for (const entry of ACTIONS) {
    const keys = record[entry.id];
    if (!Array.isArray(keys)) continue;
    const clean: string[] = [];
    for (const key of keys) {
      if (typeof key !== 'string' || key === '' || key.length > 32) continue;
      if (clean.includes(key) || clean.length >= KEYS_PER_ACTION) continue;
      clean.push(key);
    }
    bindings[entry.id] = clean;
  }
  return bindings;
}

/**
 * The action a key press means. While a piece is in hand (`placing`), an
 * action made for that moment wins over an everyday one on the same key.
 */
export function actionForKey(bindings: Bindings, code: string, placing: boolean): string | null {
  let everyday: string | null = null;
  for (const entry of ACTIONS) {
    if (!keysOf(bindings, entry.id).includes(code)) continue;
    if (entry.scope === 'placing') {
      if (placing) return entry.id;
    } else {
      everyday ??= entry.id;
    }
  }
  return everyday;
}

/** Two actions clash when both could answer the same key at the same moment. */
function clashes(a: ActionDef, b: ActionDef): boolean {
  return a.scope === b.scope;
}

export interface RebindResult {
  readonly bindings: Record<string, string[]>;
  /** Actions that lost this key because it now belongs to another. */
  readonly displaced: readonly string[];
}

/**
 * Gives an action a key in one of its two places. If another action that
 * could clash already had that key, it loses it, and the result says so.
 */
export function rebind(bindings: Bindings, id: string, place: number, code: string): RebindResult {
  const next = sanitiseBindings(bindings);
  const target = BY_ID.get(id);
  if (target === undefined || place < 0 || place >= KEYS_PER_ACTION) {
    return { bindings: next, displaced: [] };
  }
  // The action already has this key in one of its places. Nothing to do.
  if ((next[id] ?? []).includes(code)) return { bindings: next, displaced: [] };

  const displaced: string[] = [];
  for (const other of ACTIONS) {
    if (other.id === id || !clashes(other, target)) continue;
    const keys = next[other.id] ?? [];
    if (!keys.includes(code)) continue;
    next[other.id] = keys.filter((key) => key !== code);
    displaced.push(other.id);
  }

  const keys = [...(next[id] ?? [])];
  if (place < keys.length) keys[place] = code;
  else keys.push(code);
  next[id] = keys.slice(0, KEYS_PER_ACTION);
  return { bindings: next, displaced };
}

/** Takes one of an action's keys away. */
export function unbind(bindings: Bindings, id: string, place: number): Record<string, string[]> {
  const next = sanitiseBindings(bindings);
  const keys = next[id];
  if (keys !== undefined) next[id] = keys.filter((_, i) => i !== place);
  return next;
}

const KEY_LABELS: Readonly<Record<string, string>> = {
  Space: 'Space',
  Escape: 'Esc',
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  ShiftLeft: 'Left Shift',
  ShiftRight: 'Right Shift',
  ControlLeft: 'Left Ctrl',
  ControlRight: 'Right Ctrl',
  AltLeft: 'Left Alt',
  AltRight: 'Right Alt',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Comma: ',',
  Period: '.',
  Slash: '/',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num -',
  NumpadMultiply: 'Num *',
  NumpadDivide: 'Num /',
  NumpadDecimal: 'Num .',
  NumpadEnter: 'Num Enter',
};

/** A short name for a key, to show on a button: `KeyW` becomes `W`. */
export function keyLabel(code: string): string {
  const known = KEY_LABELS[code];
  if (known !== undefined) return known;
  if (code.startsWith('Key') && code.length === 4) return code.slice(3);
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (code.startsWith('Numpad') && code.length === 7) return `Num ${code.slice(6)}`;
  return code;
}

/** The keys a player may not bind: they belong to the browser or to typing. */
export function isBindable(code: string): boolean {
  if (code === '' || code === 'Unidentified') return false;
  return !['MetaLeft', 'MetaRight', 'ContextMenu', 'CapsLock', 'NumLock', 'ScrollLock'].includes(
    code,
  );
}
