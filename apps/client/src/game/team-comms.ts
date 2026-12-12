/**
 * Ephemeral 2v2 team communications: 3D tactical pings (6 s TTL), quick
 * callouts, and profanity-filtered team-only chat (max 40 entries).
 *
 * Online, pings and chat relay through `LiveSession`; offline against bots,
 * they stay local and trigger bot partner responses via `Session.notifyTeamPing`.
 */
import type { PlayerId, TeamPingKind, Vec2 } from '@shattersky/protocol';
import { fixedToFloat } from '@shattersky/protocol';
import type { PingMark } from './overlay.ts';

/** How long a 3D tactical map ping pulses before fading out. */
export const PING_TTL_MS = 6000;
/** Maximum live pings kept simultaneously. */
const MAX_ACTIVE_PINGS = 12;
/** Maximum team chat entries kept in the collapsible drawer. */
const MAX_CHAT_ENTRIES = 40;
/** Maximum chat length matching protocol. */
const MAX_CHAT_CHARS = 160;

export type QuickCalloutId = 'attack' | 'defend' | 'needResources' | 'onMyWay';

export interface QuickCalloutDef {
  readonly id: QuickCalloutId;
  readonly label: string;
  readonly text: string;
  readonly pingKind: TeamPingKind;
}

export const QUICK_CALLOUTS: readonly QuickCalloutDef[] = [
  { id: 'attack', label: 'Attack here', text: 'Attack here!', pingKind: 'attack' },
  { id: 'defend', label: 'Help defend!', text: 'Help defend!', pingKind: 'defend' },
  { id: 'needResources', label: 'Need resources', text: 'Need resources!', pingKind: 'warning' },
  { id: 'onMyWay', label: 'On my way', text: 'On my way!', pingKind: 'rally' },
];

export interface ActiveTeamPing {
  readonly id: number;
  readonly sender: PlayerId;
  readonly kind: TeamPingKind;
  readonly island: PlayerId;
  readonly x: number;
  readonly z: number;
  readonly createdAt: number;
}

export interface TeamChatEntry {
  readonly id: number;
  readonly sender: PlayerId;
  readonly text: string;
  readonly timestamp: number;
  readonly system?: boolean;
}

const BLOCKED_WORDS =
  /\b(n+i+g{2,}(?:e+r+|a+s?)|f+a+g{2,}o+t+|r+e+t+a+r+d+|k+i+k+e+s?|c+h+i+n+k+s?|s+p+i+c+s?|n+a+z+i+s?)\b/giu;

/** Cleans and profanity-filters a team chat line before display or transmission. */
export function filterTeamChat(raw: string): string {
  const cleaned = raw
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_CHAT_CHARS);
  if (cleaned.length === 0) return '';
  return cleaned.replace(BLOCKED_WORDS, '***');
}

export class TeamComms {
  #pings: ActiveTeamPing[] = [];
  #chat: TeamChatEntry[] = [];
  #nextId = 1;
  #unread = 0;
  #open = false;
  #pingMode: TeamPingKind | null = null;

  get open(): boolean {
    return this.#open;
  }

  get unread(): number {
    return this.#unread;
  }

  /** Active click-to-ping mode (toggled via HUD button or `G` key), or null. */
  get pingMode(): TeamPingKind | null {
    return this.#pingMode;
  }

  get messages(): readonly TeamChatEntry[] {
    return this.#chat;
  }

  setOpen(open: boolean): void {
    this.#open = open;
    if (open) this.#unread = 0;
  }

  toggleOpen(): void {
    this.setOpen(!this.#open);
  }

  setPingMode(kind: TeamPingKind | null): void {
    this.#pingMode = this.#pingMode === kind ? null : kind;
  }

  clearPingMode(): void {
    this.#pingMode = null;
  }

  reset(): void {
    this.#pings = [];
    this.#chat = [];
    this.#unread = 0;
    this.#pingMode = null;
  }

  addPing(
    sender: PlayerId,
    kind: TeamPingKind,
    island: PlayerId,
    at: Vec2,
    now = Date.now(),
  ): void {
    this.prune(now);
    this.#pings.push({
      id: this.#nextId++,
      sender,
      kind,
      island,
      x: fixedToFloat(at.x),
      z: fixedToFloat(at.y),
      createdAt: now,
    });
    if (this.#pings.length > MAX_ACTIVE_PINGS) {
      this.#pings.splice(0, this.#pings.length - MAX_ACTIVE_PINGS);
    }
  }

  addChat(sender: PlayerId, rawText: string, localPlayer: PlayerId, now = Date.now()): boolean {
    const text = filterTeamChat(rawText);
    if (text.length === 0) return false;
    this.#chat.push({
      id: this.#nextId++,
      sender,
      text,
      timestamp: now,
    });
    if (this.#chat.length > MAX_CHAT_ENTRIES) {
      this.#chat.splice(0, this.#chat.length - MAX_CHAT_ENTRIES);
    }
    if (!this.#open && sender !== localPlayer) {
      this.#unread += 1;
    }
    return true;
  }

  prune(now = Date.now()): void {
    if (this.#pings.length === 0) return;
    this.#pings = this.#pings.filter((ping) => now - ping.createdAt < PING_TTL_MS);
  }

  /** Active 3D overlay marks for the island currently in view. */
  overlayPings(island: PlayerId, now = Date.now()): PingMark[] {
    this.prune(now);
    const out: PingMark[] = [];
    for (const ping of this.#pings) {
      if (ping.island !== island) continue;
      const remainingMs = Math.max(0, PING_TTL_MS - (now - ping.createdAt));
      out.push({ x: ping.x, z: ping.z, kind: ping.kind, remainingMs });
    }
    return out;
  }
}
