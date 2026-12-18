/**
 * Reading what a browser sent.
 *
 * Nothing a client sends is trusted. A message is taken only if it is one of
 * the shapes in `@shattersky/protocol` (net.ts), with every field of the right
 * kind and nothing oversized. The simulation checks what a command asks for;
 * here we only make sure a command is small, plain, whole-number data, so that
 * it is safe to hand to the simulation and to send on to the other players.
 */
import {
  COMMAND_TYPES,
  MAX_BULK_STRUCTURES,
  MAX_CHAT_LENGTH,
  MAX_MATCH_MINUTES,
  MAX_NAME_LENGTH,
  MAX_PLAYERS,
  MIN_MATCH_MINUTES,
  MS_PER_MINUTE,
  ONLINE_MODES,
  TEAM_PING_KINDS,
  TICK_MS,
  type ClientMessage,
  type Command,
  type CommandType,
  type OnlineMode,
  type TeamPingKind,
} from '@shattersky/protocol';
import { MAX_EXPEDITION_STAGE, MIN_EXPEDITION_STAGE } from './setup.ts';

/** The longest text frame the server reads, in characters. */
export const MAX_MESSAGE_LENGTH = 16_384;
/** The longest command frame accepted, preventing broadcast amplification. */
const MAX_COMMAND_LENGTH = 4096;
/** Maximum uint32 checksum value. */
const MAX_UINT32 = 0xffff_ffff;

/** How deep a command's data may nest. */
const MAX_DEPTH = 6;
/** The most entries a list or an object inside a command may have. */
const MAX_ENTRIES = 32;
/** The longest piece of text inside a command, a match code or a token. */
const MAX_TEXT = 128;
/** The longest Firebase ID token accepted on a lobby message. */
const MAX_ID_TOKEN = 4096;
/** The name a player gets who typed none. */
export const DEFAULT_NAME = 'Warden';

type Fields = Readonly<Record<string, unknown>>;

/** Allowed top-level keys for every command type (strips arbitrary junk fields before relay). */
const COMMAND_KEYS: Readonly<Record<CommandType, readonly string[]>> = {
  placeStructure: ['type', 'structureType', 'tile', 'facing'],
  moveStructure: ['type', 'structure', 'tile', 'facing'],
  removeStructure: ['type', 'structure'],
  removeStructures: ['type', 'structures'],
  upgradeStructure: ['type', 'structure'],
  upgradeStructures: ['type', 'structures'],
  setStructureMode: ['type', 'structure', 'mode'],
  rearmTraps: ['type'],
  trainSquad: ['type', 'unitType'],
  prepareInvocation: ['type', 'invocation'],
  startResearch: ['type', 'subject'],
  garrisonSquad: ['type', 'unitType', 'host'],
  loadSquad: ['type', 'unitType', 'host'],
  startRaid: ['type', 'target'],
  landSquad: ['type', 'unitType', 'at', 'firstTarget'],
  landParagon: ['type', 'at'],
  castInvocation: ['type', 'invocation', 'at', 'direction'],
  orderParagon: ['type', 'order'],
  useParagonPower: ['type', 'slot', 'at', 'target'],
  retreat: ['type'],
  useWardenPower: ['type', 'power', 'island', 'at', 'structure'],
  claimSkyDrop: ['type', 'drop', 'dropId'],
  cancelWork: ['type', 'structure'],
  cancelTraining: ['type', 'index'],
  cancelInvocation: ['type', 'index'],
  cancelResearch: ['type'],
  dismissSquad: ['type', 'unitType'],
  unloadGarrison: ['type', 'unitType'],
  unloadSiege: ['type', 'unitType'],
  setTargetPriority: ['type', 'structure', 'priority'],
  sendResources: ['type', 'recipient', 'resource', 'amount'],
  lendWisp: ['type', 'recipient'],
  aidParagon: ['type', 'island', 'at'],
  reinforceAlly: ['type', 'island', 'unitType', 'at'],
  recallAid: ['type'],
  rallyFlare: ['type', 'at', 'target'],
  draftRelic: ['type', 'relicId'],
  quickBlueprint: ['type', 'structures'],
  claimWorldEvent: ['type', 'eventId'],
};

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_TEXT;
}

/** Keys that could reach into an object's workings. No command has them. */
const FORBIDDEN_KEYS: readonly string[] = ['__proto__', 'constructor', 'prototype'];

/** True for small plain data: whole numbers, short text, booleans, null, lists and objects. */
function isPlain(value: unknown, depth: number, maxArrayEntries = MAX_ENTRIES): boolean {
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isSafeInteger(value);
  if (typeof value === 'string') return value.length <= MAX_TEXT;
  if (depth >= MAX_DEPTH) return false;
  if (Array.isArray(value)) {
    return value.length <= maxArrayEntries && value.every((entry) => isPlain(entry, depth + 1));
  }
  if (!isFields(value)) return false;
  const keys = Object.keys(value);
  if (keys.length > MAX_ENTRIES) return false;
  return keys.every((key) => !FORBIDDEN_KEYS.includes(key) && isPlain(value[key], depth + 1));
}

/**
 * Validates and sanitizes a command: keeps only known fields for its command
 * type so padded junk properties are never relayed to other players.
 */
function sanitizeCommand(value: unknown): Command | null {
  if (!isFields(value)) return null;
  if (!(COMMAND_TYPES as readonly unknown[]).includes(value.type)) return null;
  const keys = Object.keys(value);
  if (keys.length > MAX_ENTRIES) return null;
  const isBulk =
    value.type === 'upgradeStructures' ||
    value.type === 'removeStructures' ||
    value.type === 'quickBlueprint';
  for (const key of keys) {
    if (FORBIDDEN_KEYS.includes(key)) return null;
    const maxEntries = isBulk && key === 'structures' ? MAX_BULK_STRUCTURES : MAX_ENTRIES;
    if (!isPlain(value[key], 1, maxEntries)) return null;
  }
  const allowed = COMMAND_KEYS[value.type as CommandType];
  const clean: Record<string, unknown> = {};
  for (const key of allowed) {
    if (Object.hasOwn(value, key)) clean[key] = value[key];
  }
  return clean as unknown as Command;
}

/** Hate symbols blocked unconditionally in Warden names. */
const BLOCKED_SYMBOLS = /[卐卍]/u;

/**
 * Unambiguous egregious slurs matched after leetspeak/diacritic/separator
 * normalization (never matches normal creative Warden names).
 */
const COMPACT_SLUR_PATTERNS: readonly RegExp[] = [
  /n+i+g{2,}e+r+/u,
  /n+i+g{2,}a+s?\b/u,
  /f+a+g{2,}o+t+/u,
  /r+e+t+a+r+d+/u,
  /t+r+a+n{2,}y+/u,
  /w+e+t+b+a+c+k+/u,
  /h+e+i+l+h+i+t+l+e+r+/u,
];

/**
 * Shorter slurs/hate terms matched only on whole normalized word tokens to
 * avoid false positives inside ordinary names (e.g. "Tycoon", "Spiced", "Con").
 */
const TOKEN_SLUR_PATTERNS: readonly RegExp[] = [
  /^k+i+k+e+s?$/u,
  /^c+h+i+n+k+s?$/u,
  /^s+p+i+c+s?$/u,
  /^c+o{2,}n+s?$/u,
  /^f+a+g+s?$/u,
  /^n+a+z+i+s?$/u,
];

const LEET_MAP: Readonly<Record<string, string>> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
  '!': 'i',
};

function normalizeForFilter(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\p{Mn}\p{Me}]/gu, '')
    .toLowerCase()
    .replace(/[013457@$!]/g, (ch) => LEET_MAP[ch] ?? ch);
}

function hasBlockedLanguage(name: string): boolean {
  if (BLOCKED_SYMBOLS.test(name)) return true;
  const normalized = normalizeForFilter(name);
  const compact = normalized.replace(/[^a-z]/g, '');
  if (compact !== '') {
    for (const pattern of COMPACT_SLUR_PATTERNS) {
      if (pattern.test(compact)) return true;
    }
  }
  const tokens = normalized.split(/[^a-z]+/).filter((token) => token !== '');
  for (const token of tokens) {
    // Collapse 3+ consecutive letters to 2 so elongated slurs still match whole tokens.
    const squeezed = token.replace(/(.)\1{2,}/g, '$1$1');
    for (const pattern of TOKEN_SLUR_PATTERNS) {
      if (pattern.test(token) || pattern.test(squeezed)) return true;
    }
  }
  return false;
}

/**
 * A name as the other players will see it: no control or invisible format
 * characters, capped combining marks, single spaces, no egregious slurs, and
 * no longer than the game shows. An empty or blocked name becomes "Warden".
 */
export function cleanName(name: string): string {
  const cleaned = name
    .replace(/\s+/gu, ' ')
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Cn}]/gu, '')
    .replace(/([\p{Mn}\p{Me}]{2})[\p{Mn}\p{Me}]+/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim();
  const cut = Array.from(cleaned).slice(0, MAX_NAME_LENGTH).join('').trim();
  if (cut === '' || hasBlockedLanguage(cut)) return DEFAULT_NAME;
  return cut;
}

/**
 * Sanitizes one team chat line: strips invisible/control characters, collapses
 * whitespace, caps at `MAX_CHAT_LENGTH`, and drops empty or hateful lines.
 */
export function cleanChat(text: string): string | null {
  const cleaned = text
    .replace(/\s+/gu, ' ')
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Cn}]/gu, '')
    .replace(/([\p{Mn}\p{Me}]{2})[\p{Mn}\p{Me}]+/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim();
  const cut = Array.from(cleaned).slice(0, MAX_CHAT_LENGTH).join('').trim();
  if (cut === '' || hasBlockedLanguage(cut)) return null;
  return cut;
}

/** A match code as the server keeps it: capitals, no spaces. */
export function cleanCode(code: string): string {
  return code.replace(/\s+/gu, '').toUpperCase();
}

/** The two version numbers a first message carries, or null when they are missing. */
function versionsOf(fields: Fields): { protocolVersion: number; contentVersion: number } | null {
  const { protocolVersion, contentVersion } = fields;
  if (!isCount(protocolVersion) || !isCount(contentVersion)) return null;
  return { protocolVersion, contentVersion };
}

function optionalIdToken(value: unknown): { idToken?: string } | null {
  if (value === undefined) return {};
  if (typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_TOKEN) {
    return { idToken: value };
  }
  return null;
}

/**
 * Turns one text frame into a message, or null when it is not one. The result
 * holds only the fields the message has: anything else that was sent is left
 * behind.
 */
export function parseClientMessage(text: string): ClientMessage | null {
  if (text.length > MAX_MESSAGE_LENGTH) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isFields(value)) return null;

  switch (value.type) {
    case 'createMatch':
    case 'findMatch': {
      const versions = versionsOf(value);
      const token = optionalIdToken(value.idToken);
      const { name, mode, seats, length, durationMs, expeditionStage } = value;
      if (versions === null || token === null || !isText(name)) return null;
      if (!(ONLINE_MODES as readonly unknown[]).includes(mode)) return null;
      if (!isCount(seats) || seats < 2 || seats > MAX_PLAYERS) return null;
      if (length !== 'quick' && length !== 'standard') return null;
      if (durationMs !== undefined) {
        const minMs = MIN_MATCH_MINUTES * MS_PER_MINUTE;
        const maxMs = MAX_MATCH_MINUTES * MS_PER_MINUTE;
        if (
          !isCount(durationMs) ||
          durationMs < minMs ||
          durationMs > maxMs ||
          durationMs % TICK_MS !== 0
        ) {
          return null;
        }
      }
      if (expeditionStage !== undefined) {
        if (
          !isCount(expeditionStage) ||
          expeditionStage < MIN_EXPEDITION_STAGE ||
          expeditionStage > MAX_EXPEDITION_STAGE
        ) {
          return null;
        }
      }
      return {
        type: value.type,
        ...versions,
        name,
        mode: mode as OnlineMode,
        seats,
        length,
        ...(durationMs === undefined ? {} : { durationMs }),
        ...(expeditionStage === undefined ? {} : { expeditionStage }),
        ...token,
      };
    }
    case 'joinMatch': {
      const versions = versionsOf(value);
      const token = optionalIdToken(value.idToken);
      const { name, code } = value;
      if (versions === null || token === null || !isText(name) || !isText(code)) return null;
      return { type: 'joinMatch', ...versions, name, code, ...token };
    }
    case 'spectateMatch': {
      const versions = versionsOf(value);
      const { name, code } = value;
      if (versions === null || !isText(name) || !isText(code)) return null;
      return { type: 'spectateMatch', ...versions, name, code };
    }
    case 'hello': {
      const versions = versionsOf(value);
      const { matchId, token } = value;
      if (versions === null || !isText(matchId) || !isText(token)) return null;
      return { type: 'hello', ...versions, matchId, token };
    }
    case 'takeSeat':
      if (!isCount(value.seat) || value.seat >= MAX_PLAYERS) return null;
      return { type: 'takeSeat', seat: value.seat };
    case 'startMatch':
      return { type: 'startMatch' };
    case 'leave':
      return { type: 'leave' };
    case 'command': {
      if (text.length > MAX_COMMAND_LENGTH) return null;
      if (!isCount(value.seq) || value.seq < 1) return null;
      const command = sanitizeCommand(value.command);
      if (command === null) return null;
      return { type: 'command', seq: value.seq, command };
    }
    case 'checksum':
      if (!isCount(value.tick) || !isCount(value.checksum) || value.checksum > MAX_UINT32) {
        return null;
      }
      return { type: 'checksum', tick: value.tick, checksum: value.checksum };
    case 'ping':
      if (typeof value.sentAt !== 'number' || !Number.isFinite(value.sentAt)) return null;
      return { type: 'ping', sentAt: value.sentAt };
    case 'teamPing': {
      const { kind, island, at, target } = value;
      if (typeof kind !== 'string' || !(TEAM_PING_KINDS as readonly string[]).includes(kind)) {
        return null;
      }
      if (!isCount(island) || island >= MAX_PLAYERS) return null;
      let cleanAt: { x: number; y: number } | null = null;
      if (at !== null) {
        if (!isFields(at) || typeof at.x !== 'number' || typeof at.y !== 'number') return null;
        if (!Number.isSafeInteger(at.x) || !Number.isSafeInteger(at.y)) return null;
        cleanAt = { x: at.x, y: at.y };
      }
      if (target !== null && (!isCount(target) || target >= MAX_PLAYERS)) return null;
      return {
        type: 'teamPing',
        kind: kind as TeamPingKind,
        island,
        at: cleanAt as unknown as Extract<ClientMessage, { type: 'teamPing' }>['at'],
        target: target ?? null,
      };
    }
    case 'teamChat': {
      if (typeof value.text !== 'string' || value.text.length > MAX_CHAT_LENGTH * 2) return null;
      const text = cleanChat(value.text);
      if (text === null) return null;
      return { type: 'teamChat', text };
    }
    default:
      return null;
  }
}
