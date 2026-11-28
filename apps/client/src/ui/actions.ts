/**
 * Everything the interface can ask the game to do. The interface calls these
 * and nothing else: it never touches the simulation or the controls directly.
 */
import type { Settings } from '../game/settings.ts';
import type { Panel } from './model.ts';

export interface UiActions {
  // Getting around
  playProvingGround(): void;
  openBuilder(): void;
  /** Raids the saved blueprint. */
  raidBlueprint(): void;
  toMenu(): void;
  openPanel(panel: Panel): void;
  closePanel(): void;

  // Raiding
  armSquad(unitType: string): void;
  armParagon(): void;
  armInvocation(invocation: string): void;
  pickPower(slot: 0 | 1 | 2): void;
  retreat(): void;
  /** Starts the same kind of raid again. */
  restart(): void;

  // Building
  pickPiece(type: string): void;
  rotateSelected(): void;
  /** Takes the selected building off the island. */
  removeSelected(): void;
  saveBlueprint(): void;
  buildNext(): void;
  /** Clears the island back to a lone Starheart. */
  startOver(): void;
  setTier(tier: number): void;
  /** Raids the stronghold as it stands in the builder. */
  raidThis(): void;

  // Settings
  changeSetting<K extends keyof Settings>(key: K, value: Settings[K]): void;
  beginRebind(action: string, place: number): void;
  clearBinding(action: string, place: number): void;
  resetBindings(): void;
}
