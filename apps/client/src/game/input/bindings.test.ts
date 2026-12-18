import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  KEYS_PER_ACTION,
  actionDef,
  actionForKey,
  defaultBindings,
  isBindable,
  keyLabel,
  keysOf,
  rebind,
  sanitiseBindings,
  unbind,
} from './bindings.ts';

describe('the default keys', () => {
  it('gives every action a name of its own and no more than two keys', () => {
    const ids = ACTIONS.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of ACTIONS) expect(entry.keys.length).toBeLessThanOrEqual(KEYS_PER_ACTION);
  });

  it('never puts one key on two actions that could both answer it', () => {
    for (const scope of ['always', 'placing'] as const) {
      const seen = new Map<string, string>();
      for (const entry of ACTIONS) {
        if (entry.scope !== scope) continue;
        for (const key of entry.keys) {
          expect(seen.get(key), `${key} is on ${seen.get(key)} and ${entry.id}`).toBeUndefined();
          seen.set(key, entry.id);
        }
      }
    }
  });

  it('follows the design: W A S D, Q and E, digits, F G R, Z to B, Space and Tab', () => {
    const bindings = defaultBindings();
    expect(keysOf(bindings, 'panForward')).toEqual(['KeyW', 'ArrowUp']);
    expect(keysOf(bindings, 'rotateLeft')).toEqual(['KeyQ']);
    expect(keysOf(bindings, 'slot1')).toEqual(['Digit1']);
    expect(keysOf(bindings, 'paragonPower3')).toEqual(['KeyR']);
    expect(keysOf(bindings, 'invocation5')).toEqual(['KeyB']);
    expect(keysOf(bindings, 'jumpToAlert')).toEqual(['Space']);
    expect(keysOf(bindings, 'swapView')).toEqual(['Tab']);
  });

  it('knows its actions by name', () => {
    expect(actionDef('cancel')?.label).toBe('Put down, or open the menu');
    expect(actionDef('nothing')).toBeUndefined();
  });

  it('provides zero-collision defaults for Follow-Cam, Rally Flare, and Quick Blueprint', () => {
    const bindings = defaultBindings();
    expect(keysOf(bindings, 'toggleFollowCam')).toEqual(['KeyL']);
    expect(keysOf(bindings, 'rallyFlare')).toEqual(['KeyH']);
    expect(keysOf(bindings, 'quickBlueprint')).toEqual(['KeyP']);
    expect(actionDef('toggleFollowCam')?.group).toBe('Camera');
    expect(actionDef('rallyFlare')?.group).toBe('Paragon');
    expect(actionDef('quickBlueprint')?.group).toBe('Building');
    expect(actionForKey(bindings, 'KeyL', false)).toBe('toggleFollowCam');
    expect(actionForKey(bindings, 'KeyH', false)).toBe('rallyFlare');
    expect(actionForKey(bindings, 'KeyP', false)).toBe('quickBlueprint');
    // Existing C/F/B bindings remain intact without collision.
    expect(actionForKey(bindings, 'KeyC', false)).toBe('invocation3');
    expect(actionForKey(bindings, 'KeyF', false)).toBe('paragonPower1');
    expect(actionForKey(bindings, 'KeyB', false)).toBe('invocation5');
  });
});

describe('actionForKey', () => {
  const bindings = defaultBindings();

  it('finds the action a key means', () => {
    expect(actionForKey(bindings, 'KeyW', false)).toBe('panForward');
    expect(actionForKey(bindings, 'ArrowUp', false)).toBe('panForward');
    expect(actionForKey(bindings, 'KeyK', false)).toBeNull();
  });

  it('lets R turn a piece while one is in hand, and fire the ultimate otherwise', () => {
    expect(actionForKey(bindings, 'KeyR', true)).toBe('rotatePiece');
    expect(actionForKey(bindings, 'KeyR', false)).toBe('paragonPower3');
  });
});

describe('rebind', () => {
  it('gives an action a new first key and keeps its second', () => {
    const result = rebind(defaultBindings(), 'panForward', 0, 'KeyI');
    expect(result.bindings.panForward).toEqual(['KeyI', 'ArrowUp']);
    expect(result.displaced).toEqual([]);
  });

  it('adds a second key to an action that had one', () => {
    const result = rebind(defaultBindings(), 'rotateLeft', 1, 'Comma');
    expect(result.bindings.rotateLeft).toEqual(['KeyQ', 'Comma']);
  });

  it('takes the key from the action that had it, and says which', () => {
    const result = rebind(defaultBindings(), 'rotateLeft', 0, 'KeyE');
    expect(result.bindings.rotateLeft).toEqual(['KeyE']);
    expect(result.bindings.rotateRight).toEqual([]);
    expect(result.displaced).toEqual(['rotateRight']);
  });

  it('lets a piece key share with an everyday key', () => {
    const result = rebind(defaultBindings(), 'rotatePiece', 0, 'KeyF');
    expect(result.displaced).toEqual([]);
    expect(result.bindings.paragonPower1).toEqual(['KeyF']);
  });

  it('changes nothing when the action already has that key', () => {
    const result = rebind(defaultBindings(), 'panForward', 1, 'KeyW');
    expect(result.bindings.panForward).toEqual(['KeyW', 'ArrowUp']);
    expect(result.displaced).toEqual([]);
  });

  it('ignores an action it does not know, and a place that does not exist', () => {
    expect(rebind(defaultBindings(), 'nothing', 0, 'KeyI').bindings).toEqual(defaultBindings());
    expect(rebind(defaultBindings(), 'panForward', 5, 'KeyI').bindings).toEqual(defaultBindings());
  });

  it('leaves the bindings it was given untouched', () => {
    const before = defaultBindings();
    rebind(before, 'panForward', 0, 'KeyI');
    expect(before).toEqual(defaultBindings());
  });
});

describe('unbind', () => {
  it('takes one key away and keeps the other', () => {
    expect(unbind(defaultBindings(), 'panForward', 0).panForward).toEqual(['ArrowUp']);
    expect(unbind(defaultBindings(), 'panForward', 1).panForward).toEqual(['KeyW']);
  });
});

describe('sanitiseBindings', () => {
  it('fills in the defaults for anything that is missing or broken', () => {
    expect(sanitiseBindings(null)).toEqual(defaultBindings());
    expect(sanitiseBindings('nonsense')).toEqual(defaultBindings());
    expect(sanitiseBindings({ panForward: 'KeyW' }).panForward).toEqual(['KeyW', 'ArrowUp']);
  });

  it('keeps what the player chose, including an action with no key', () => {
    const saved = { panForward: ['KeyI'], rotateLeft: [] };
    const clean = sanitiseBindings(saved);
    expect(clean.panForward).toEqual(['KeyI']);
    expect(clean.rotateLeft).toEqual([]);
    expect(clean.panBack).toEqual(['KeyS', 'ArrowDown']);
  });

  it('drops unknown actions, repeats, junk and keys beyond the second', () => {
    const clean = sanitiseBindings({
      made_up: ['KeyZ'],
      panForward: ['KeyI', 'KeyI', 7, '', 'KeyO', 'KeyP'],
    });
    expect(clean.made_up).toBeUndefined();
    expect(clean.panForward).toEqual(['KeyI', 'KeyO']);
  });
});

describe('keyLabel', () => {
  it('writes keys the way a keyboard shows them', () => {
    expect(keyLabel('KeyW')).toBe('W');
    expect(keyLabel('Digit4')).toBe('4');
    expect(keyLabel('Numpad7')).toBe('Num 7');
    expect(keyLabel('ArrowLeft')).toBe('←');
    expect(keyLabel('Escape')).toBe('Esc');
    expect(keyLabel('F3')).toBe('F3');
  });
});

describe('isBindable', () => {
  it('refuses keys that belong to the system', () => {
    expect(isBindable('KeyW')).toBe(true);
    expect(isBindable('MetaLeft')).toBe(false);
    expect(isBindable('CapsLock')).toBe(false);
    expect(isBindable('')).toBe(false);
  });
});
