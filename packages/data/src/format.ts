/**
 * The game data format: interface 2 of the three shared interfaces.
 *
 * Every unit, building and power in Shattersky is described by plain data in
 * this format. The simulation reads it, the client shows it, and the balance
 * tools tune it. See docs/interfaces.md.
 *
 * Rules that keep the simulation deterministic:
 *
 * - Every number is an integer. There are no fractions anywhere in game data.
 * - Distances are in millitiles: 1000 = one tile = one metre. Field names end
 *   in `Milli`.
 * - Durations are in milliseconds and must be a multiple of one simulation
 *   tick (50 ms). Field names end in `Ms`.
 * - Shares and multipliers are in permille: 1000 = 100%. Field names end in
 *   `Permille`.
 * - Lists are ordered. The order of a list is part of the data, because the
 *   simulation processes things in list order.
 */

/** Bumped when the shape of the format changes in a way old data cannot satisfy. */
export const DATA_FORMAT_VERSION = 1;

/** One simulation tick in milliseconds. Every `Ms` value is a multiple of this. */
export const DATA_TICK_MS = 50;

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

/** Identifier of a unit type, for example `kindling`. Lower camel case. */
export type UnitTypeId = string;
/** Identifier of a structure type, for example `boltTurret`. Lower camel case. */
export type StructureTypeId = string;
/** Identifier of a Paragon, for example `orrinVale`. Lower camel case. */
export type ParagonTypeId = string;
/** Identifier of an Invocation, for example `starstrike`. Lower camel case. */
export type InvocationTypeId = string;
/** Identifier of a Warden power, for example `mend`. Lower camel case. */
export type WardenPowerId = string;
/** Identifier of any ability: a Paragon power, an Invocation or a Warden power. */
export type AbilityId = string;

// ---------------------------------------------------------------------------
// Shared vocabulary
// ---------------------------------------------------------------------------

/** The three resources of the economy. */
export type Resource = 'skystone' | 'aether' | 'starshards';

/** All resources, in the order the simulation processes them. */
export const RESOURCES: readonly Resource[] = ['skystone', 'aether', 'starshards'];

/** An amount of each resource. A missing resource means zero. */
export interface ResourceAmounts {
  readonly skystone?: number;
  readonly aether?: number;
  readonly starshards?: number;
}

/** Ascension tier, I to V. */
export type AscensionTier = 1 | 2 | 3 | 4 | 5;

/** The highest Ascension tier, which is also the highest unit and structure level. */
export const MAX_TIER = 5;

/** Whether something moves on the ground or in the air. */
export type MovementLayer = 'ground' | 'air';

/** Which movement layers an attack can hit. Structures count as ground. */
export type TargetLayers = 'ground' | 'air' | 'both';

/**
 * What a structure is for. Troops choose targets by category, and Sigils count
 * only some categories.
 */
export type StructureCategory =
  /** The Starheart. */
  | 'core'
  /** Collectors and stores: what looters seek. */
  | 'resource'
  /** War Hall, Muster Field, Sky Dock and the other army and utility buildings. */
  | 'army'
  /** Anything that fights back. */
  | 'defense'
  /** Hidden until sprung. */
  | 'trap'
  /** Walls and gates. */
  | 'wall';

/** All structure categories, in a fixed order. */
export const STRUCTURE_CATEGORIES: readonly StructureCategory[] = [
  'core',
  'resource',
  'army',
  'defense',
  'trap',
  'wall',
];

/** What a unit walks toward when it has no order. */
export type TargetPreference =
  /** The nearest structure of any kind that counts for destruction. */
  | 'nearest'
  | 'defenses'
  | 'resources'
  | 'walls'
  /** The Starheart. */
  | 'core'
  /** Wounded ground allies. Used by healers. */
  | 'woundedAllies';

// ---------------------------------------------------------------------------
// Attacks
// ---------------------------------------------------------------------------

/** How an attack reaches its target. */
export type AttackDelivery =
  /** A blow at arm's length. Lands at the end of the wind-up. */
  | { readonly kind: 'melee' }
  /** A bolt or beam that arrives the moment it is fired. */
  | { readonly kind: 'instant'; readonly visual: string }
  /**
   * A shot that takes time to arrive. With `arc` it flies a ballistic arc to a
   * point on the ground and can miss a target that moved.
   */
  | {
      readonly kind: 'projectile';
      readonly speedMilliPerSec: number;
      readonly arc: boolean;
      /** Names the look and sound of the shot, for the renderer and audio. */
      readonly visual: string;
    }
  /**
   * A breath or a wave that fans out towards the target and strikes
   * everything in its way at the end of the wind-up. The cone starts at the
   * attacker, is as long as the attack's range measured from the attacker's
   * edge, and is `widthMilli` wide at its far end. Like a blast, it harms the
   * layers the attack `hits` and no others.
   *
   * With `fixed`, which is for a structure's weapon only, the cone follows no
   * target: it always goes the way the structure faces, so it is aimed when
   * the structure is built. The weapon goes off whenever a raider it can harm
   * is in the cone, and strikes whoever is in it at the end of the wind-up.
   *
   * With `wind`, the cone is a wind: as it throws the units in it with its
   * `knockback`, it also bends the shots of its foes in flight through it,
   * along the way it blows, as `rules.physics.shotMass` says.
   */
  | {
      readonly kind: 'cone';
      readonly widthMilli: number;
      readonly fixed?: boolean;
      readonly wind?: boolean;
      /** Names the look and sound of the breath, for the renderer and audio. */
      readonly visual: string;
    }
  /**
   * A shockwave that goes out all round a structure. For a structure's weapon
   * only. It follows no target: the weapon goes off whenever a raider it can
   * harm is in the wave's reach, and at the end of the wind-up it strikes
   * everyone it reaches at once, each thrown straight away from the
   * structure's middle. The attack's range is counted from the structure's
   * side, so the wave is a circle round its middle that is half its base
   * wider than the range. Like a blast, it harms the layers the attack `hits`
   * and no others.
   */
  | {
      readonly kind: 'pulse';
      /** Names the look and sound of the wave, for the renderer and audio. */
      readonly visual: string;
    }
  /**
   * Lightning that leaps from one raider to the next, or a beam that splits.
   * For a structure's weapon only. At the end of the wind-up it strikes the
   * raider the weapon is aimed at. From there it leaps to the nearest raider
   * it has not struck yet whose body is within `jumpRangeMilli` of the middle
   * of the one before, and so on, `jumps` times at most. Every raider it
   * strikes takes the whole of the attack's damage. It leaps only to raiders
   * on the layers the attack `hits`.
   *
   * With `fork` it splits instead: every leap starts from the raider the
   * weapon was aimed at, so it reaches the `jumps` raiders nearest to that
   * one, within `jumpRangeMilli` of it, and goes no farther.
   */
  | {
      readonly kind: 'chain';
      /** How many times it leaps on from the raider it was aimed at. */
      readonly jumps: number;
      readonly jumpRangeMilli: number;
      readonly fork?: boolean;
      /** Names the look and sound of the lightning, for the renderer and audio. */
      readonly visual: string;
    };

/** The attack of a unit, a Paragon or a defense. Damage is per level. */
export interface AttackDef {
  readonly hits: TargetLayers;
  /** Reach, measured from the attacker's edge to the target's edge. */
  readonly rangeMilli: number;
  /** A blind spot: targets closer than this cannot be attacked. */
  readonly minRangeMilli?: number;
  /** Time from the start of one attack to the start of the next. */
  readonly cooldownMs: number;
  /**
   * Time from the start of the attack to the blow or the launch. The attack
   * animation is made to land its hit at this moment, so keep the two together:
   * the hit time of each clip is in the models' `manifest.json`.
   */
  readonly windupMs: number;
  readonly delivery: AttackDelivery;
  /** Everything within this distance of the impact is hit. */
  readonly splashRadiusMilli?: number;
  /**
   * Push applied to units that are hit. A unit's speed change is this value
   * divided by its mass, in millitiles per second.
   */
  readonly knockback?: number;
  /** Damage multipliers against structure categories. 2000 means double damage. */
  readonly bonusAgainst?: readonly {
    readonly category: StructureCategory;
    readonly permille: number;
  }[];
  /**
   * A beam that grows stronger the longer it stays on one raider, such as the
   * Sunlance's. For a structure's weapon that aims, so not a pulse or a cone
   * that is fixed. Each attack in a row on the raider it is aimed at does
   * `stepPermille` more of the attack's damage than the one before, up to
   * `maxPermille` of it. It starts again from the attack's own damage as soon
   * as the structure aims at another raider, or at nothing.
   */
  readonly focus?: { readonly stepPermille: number; readonly maxPermille: number };
}

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

/**
 * A special rule of a unit. Each kind names one behaviour rule in the
 * simulation. A new unit is a data entry plus, at most, one new kind here.
 */
export type UnitTrait =
  /** Takes only part of any knockback. 1000 means immune. */
  | { readonly kind: 'knockbackResist'; readonly permille: number }
  /** Launch Plates do not throw it. */
  | { readonly kind: 'immuneToLaunch' }
  /**
   * Jumps over walls and gates instead of going around or through. A leap
   * takes `leapMs` however far it goes, and the unit can do nothing in the
   * air. The time also sets how high it rises, since the game's gravity pulls
   * on it like on anything thrown: 1000 ms is 2.5 tiles at the top, above a
   * wall and a gate, and 600 ms is 0.9 tiles, lower than a wall is tall.
   */
  | { readonly kind: 'leapsWalls'; readonly leapMs: number }
  /**
   * Passes through walls and gates without breaking them. It is on the far
   * side at once, and cannot attack for `blinkMs` after that.
   */
  | { readonly kind: 'blinksThroughWalls'; readonly blinkMs: number }
  /** Breaks every wall it walks into. */
  | { readonly kind: 'walksThroughWalls' }
  /**
   * Its blows grow with its run-up. Each tile it has run since its last blow
   * adds `perTilePermille` to the damage of the next, up to `maxPermille`
   * more: 250 and 2000 make a blow after four tiles twice as hard, and one
   * after eight tiles or more three times as hard.
   */
  | {
      readonly kind: 'chargesBlows';
      readonly perTilePermille: number;
      readonly maxPermille: number;
    }
  /**
   * Carries one squad into a raid and lets it out where it dies. Its Warden
   * or their partner puts the squad aboard at home, and it may take up to
   * `capacity` of army capacity. Only a unit that lands alone can carry: one
   * with a squad size of 1.
   */
  | { readonly kind: 'carriesSquad'; readonly capacity: number }
  /**
   * Heals its own side instead of attacking, so the unit has no `attack`. It
   * keeps by the nearest wounded ally on the ground. When it is within
   * `rangeMilli` of that ally, edge to edge, it starts to mend: `windupMs`
   * later every wounded ally on the ground within `radiusMilli` of the one it
   * tends gets back as many hit points as the unit level's `heal`. It can
   * start again `cooldownMs` after it started. It never heals a unit that
   * flies, or a structure.
   */
  | {
      readonly kind: 'mendsAllies';
      readonly rangeMilli: number;
      readonly radiusMilli: number;
      readonly cooldownMs: number;
      readonly windupMs: number;
    };

/** The numbers of a unit that change with its level. */
export interface UnitLevel {
  readonly hp: number;
  /** Damage of one attack. Zero for units that do not attack. */
  readonly damage: number;
  /**
   * Hit points each ally gets back when the unit mends. Required for a unit
   * with the `mendsAllies` trait, and absent for any other.
   */
  readonly heal?: number;
  /** Cost to train one squad at this level. */
  readonly cost: ResourceAmounts;
  /**
   * What researching this level costs at the Research Spire, and how long it
   * takes. Required on every level but the first, which needs no research,
   * and absent there.
   */
  readonly researchCost?: ResourceAmounts;
  readonly researchMs?: number;
}

export interface UnitDef {
  readonly id: UnitTypeId;
  /** Display name. */
  readonly name: string;
  /** A short label for the interface, for example "Melee swarm". */
  readonly role: string;
  /** The Ascension tier that unlocks it. */
  readonly unlockTier: AscensionTier;
  /** How many units one squad holds. */
  readonly squadSize: number;
  /** Army capacity one squad takes. Zero for siege units, which use the siege slot. */
  readonly capacity: number;
  readonly slot: 'army' | 'siege';
  readonly layer: MovementLayer;
  readonly seeks: TargetPreference;
  readonly speedMilliPerSec: number;
  /** Units are discs: this is the radius of the disc. */
  readonly radiusMilli: number;
  /** How tall the unit is, for shots and for the renderer. */
  readonly heightMilli: number;
  /**
   * How high above the ground the underside of a flying unit stays. Required
   * for a unit whose `layer` is `air`, and absent for one on the ground.
   */
  readonly flyHeightMilli?: number;
  /** Mass decides how far knockback throws it. */
  readonly mass: number;
  /** Absent for units that do not attack. */
  readonly attack?: AttackDef;
  readonly traits: readonly UnitTrait[];
  /** Time to train one squad. */
  readonly trainMs: number;
  /** Index 0 is level 1. At least one level, at most five. */
  readonly levels: readonly UnitLevel[];
}

// ---------------------------------------------------------------------------
// Structures
// ---------------------------------------------------------------------------

/**
 * What an army or utility building is for. Each role names one rule in the
 * simulation, the way a unit trait does.
 */
export type StructureRole =
  /** The War Hall: squads are trained while one stands and works. */
  | 'trainsSquads'
  /**
   * The Invocation Forge: Invocations are prepared while one stands and works,
   * and its level says how many its Warden may carry.
   */
  | 'preparesInvocations'
  /**
   * The Garrison Hall: it holds defending squads, which come out to fight
   * when raiders come close. Its level says how much army capacity it holds.
   */
  | 'holdsGarrison'
  /**
   * The Research Spire: a unit type or an Invocation is researched while one
   * stands and works.
   */
  | 'researches'
  /**
   * The Sky Dock: a raid is launched while one stands and works, and its level
   * says how long the skyship takes to recharge after a raid.
   */
  | 'launchesRaids'
  /**
   * The Muster Field: a Warden's army has the capacity of their tier while
   * one stands, and none without it.
   */
  | 'mustersArmy'
  /**
   * The Paragon Sanctum: the Paragon stands at its door, and comes back to
   * life there while it stands and works.
   */
  | 'homesParagon';

/** Every structure role, in a fixed order. */
export const STRUCTURE_ROLES: readonly StructureRole[] = [
  'trainsSquads',
  'preparesInvocations',
  'holdsGarrison',
  'researches',
  'launchesRaids',
  'mustersArmy',
  'homesParagon',
];

/**
 * What a trap does when it goes off. Each kind names one rule in the
 * simulation, the way a unit trait does.
 */
export type TrapEffect =
  /**
   * A blast: the level's `damage` to every raider it reaches, and a push
   * straight away from the trap.
   */
  | { readonly kind: 'blast'; readonly knockback?: number }
  /**
   * Flings every raider it reaches the way the trap faces, and does no damage.
   * A unit's speed is the push divided by its mass, as with knockback, so
   * light troops fly far and heavy ones hardly move. A unit with the trait
   * `immuneToLaunch` is not thrown at all.
   */
  | { readonly kind: 'launch'; readonly push: number }
  /**
   * A vortex that lies over the trap for `holdMs`. Every raider it reaches,
   * as long as it lasts, is held there and can do nothing, and is drawn in
   * towards the trap at `pullMilliPerSec`, so that the raiders it catches end
   * up in a knot. It cannot draw a raider through a wall or a building, and
   * a unit that takes part of a knockback is drawn in that much slower: one
   * that takes none is held where it stands. It does no damage of its own.
   */
  | { readonly kind: 'vortex'; readonly holdMs: number; readonly pullMilliPerSec: number }
  /**
   * Releases `count` spectral copies of the unit `unitType` round the trap.
   * They guard the island as its own troops do, at the level the trap's Warden
   * has researched for that unit, and go for the nearest raider. They fade
   * after `lifeMs`, or when the raid is over, and never go into a Garrison
   * Hall. The unit must be one of the army's, with an attack.
   */
  | {
      readonly kind: 'phantoms';
      readonly unitType: UnitTypeId;
      readonly count: number;
      readonly lifeMs: number;
    };

/** The hidden part of a trap: what sets it off and what it does. */
export interface TrapDef {
  /** Which raiders set it off, and which it reaches when it goes off. */
  readonly hits: TargetLayers;
  /** A raider whose middle comes this close to the trap's middle sets it off. */
  readonly triggerRadiusMilli: number;
  /**
   * Time from being set off to going off. The trap can be seen from the moment
   * it is set off. Zero means it goes off at once.
   */
  readonly fuseMs: number;
  /** It reaches every raider whose edge is within this distance of its middle. */
  readonly radiusMilli: number;
  readonly effect: TrapEffect;
  /** What it costs to re-arm after it has gone off. */
  readonly rearmCost: ResourceAmounts;
}

/**
 * The rules of a defense that lies in wait: hidden until raiders come close.
 *
 * While it is hidden it takes up no room, so troops walk over it, and it can
 * be neither aimed at nor harmed. It wakes when a raider its weapon can harm
 * comes within `wakeRangeMilli`, and it also wakes when nothing else that
 * counts toward destruction is left standing in sight on its island, so that
 * a raid can always find it. Once awake it is a defense like any other until
 * the raid is over, and then it hides again.
 */
export interface AmbushDef {
  /** Measured from its side to the raider's edge, as a weapon's range is. */
  readonly wakeRangeMilli: number;
  /** The time it takes to rise: from waking until its weapon can begin an attack. */
  readonly riseMs: number;
}

/**
 * A weapon that watches the whole raid, and not what comes near it.
 *
 * It sleeps while the raiders on its island are worth less army capacity than
 * `wakeCapacity`: every raider that stands there counts, on the ground and in
 * the air, each as its share of its squad's capacity. Asleep it takes no aim,
 * and it loses a wind-up it had begun. Awake, it does not take the nearest
 * raider. It takes the one in the thick of them: the raider its weapon can
 * harm with the most such raiders within the weapon's blast of it, and it
 * chooses anew for every shot.
 */
export interface MassWatchDef {
  readonly wakeCapacity: number;
}

/**
 * One way a defense can fight. Its Warden picks one at home with
 * `setStructureMode`, and the defense fights that way until they pick another:
 * through raids, rebuilding and moving. A new one starts in its first mode.
 */
export interface StructureModeDef {
  /**
   * Lower camel case, and not used by another of the structure's modes. It is
   * what `setStructureMode` names. Other structures' modes may use it too.
   */
  readonly id: string;
  /** Display name. */
  readonly name: string;
  /**
   * The weapon it fights with in this mode, with the damage of its level as
   * in any mode. Absent on the first mode, which fights with the structure's
   * own `weapon`, and required on every other.
   */
  readonly weapon?: AttackDef;
}

/** The numbers of a structure that change with its level. */
export interface StructureLevel {
  readonly hp: number;
  /** Cost to build at level 1, or to upgrade to this level. */
  readonly cost: ResourceAmounts;
  /** Time one Wisp is busy building or upgrading to this level. */
  readonly buildMs: number;
  /**
   * Damage of one attack, or of a trap's blast. Required when the structure
   * has a weapon or is a trap that blasts.
   */
  readonly damage?: number;
  /**
   * How many Invocations its Warden may carry. Required when the structure's
   * role is `preparesInvocations`.
   */
  readonly invocationSlots?: number;
  /**
   * The army capacity of the defending squads it holds. Required when the
   * structure's role is `holdsGarrison`.
   */
  readonly garrisonCapacity?: number;
  /**
   * How long its Warden's skyship recharges after a raid. Required when the
   * structure's role is `launchesRaids`.
   */
  readonly skyshipRechargeMs?: number;
  /** Amount produced each minute. Required when the structure produces. */
  readonly producedPerMinute?: number;
  /** How much it stores. Required when the structure stores anything. */
  readonly storage?: ResourceAmounts;
}

export interface StructureDef {
  readonly id: StructureTypeId;
  /** Display name. */
  readonly name: string;
  readonly category: StructureCategory;
  /** The Ascension tier that unlocks it. */
  readonly unlockTier: AscensionTier;
  /** Size on the grid, in tiles. */
  readonly footprint: { readonly w: number; readonly h: number };
  /** How tall it is, for shots, toppling and the renderer. */
  readonly heightMilli: number;
  /** Tall structures fall over when destroyed and crush what they land on. */
  readonly topples: boolean;
  /** Whether it counts toward the destruction percentage. False for walls and traps. */
  readonly countsForDestruction: boolean;
  /**
   * Raiders cannot see it until it acts. True for traps, and for a defense
   * that lies in wait, which has `ambush` rules.
   */
  readonly hiddenFromRaiders: boolean;
  /**
   * True for a gate: the owner's own units and a partner's walk through it,
   * and to raiders it is a wall like any other. Absent means false.
   */
  readonly passableByOwner?: boolean;
  /** How many a Warden may own at each Ascension tier. Index 0 is tier I. Five entries. */
  readonly maxCount: readonly number[];
  /** Present on defenses. */
  readonly weapon?: AttackDef;
  /** Present on traps, and only on them. */
  readonly trap?: TrapDef;
  /**
   * Present on a defense that lies in wait, and only on one: a structure that
   * is no trap, has a weapon and is `hiddenFromRaiders`.
   */
  readonly ambush?: AmbushDef;
  /**
   * Present on a defense that wakes to a mass landing: a structure in plain
   * sight whose weapon has a blast (`splashRadiusMilli`).
   */
  readonly massWatch?: MassWatchDef;
  /**
   * The level from which the weapon works, on a structure that has one only
   * once it has grown: the Starheart, from Ascension IV. Its levels below
   * this one have no `damage`, and every level from it has.
   */
  readonly weaponFromLevel?: number;
  /**
   * Present on a defense that can be switched between ways of fighting, such
   * as the Aether Repeater: a long reach on the ground, or a shorter one that
   * takes in the air too. Two modes at least. Absent on a structure with no
   * weapon, and on one that watches for a mass landing.
   */
  readonly modes?: readonly StructureModeDef[];
  /**
   * Present on a defense that burns its Warden's stores as it fights, such as
   * the Aether Repeater. In a match with an economy, this is taken from the
   * stores as each attack starts. When they hold too little it holds its
   * fire and aims at nothing, until they hold enough again. In a match with
   * no economy it fights for free. Absent on a structure with no weapon.
   */
  readonly shotCost?: ResourceAmounts;
  /** Present on buildings that a rule of their own depends on, such as the War Hall. */
  readonly role?: StructureRole;
  /**
   * Present on collectors, and on a Starheart that gives a trickle of
   * Starshards. What is produced goes straight into the Warden's stores, and
   * is lost when they are full.
   */
  readonly produces?: Resource;
  /** Present on stores and on the Starheart. */
  readonly stores?: readonly Resource[];
  /**
   * Index 0 is level 1. At least one level, at most five. A structure can be
   * raised to a level only while the Warden's tier is at least that level. A
   * Starheart's level is the Warden's tier: the cost and time of Ascension are
   * in the `ascension` list, and a tier with no level of its own here uses the
   * numbers of the last level there is.
   */
  readonly levels: readonly StructureLevel[];
}

// ---------------------------------------------------------------------------
// Abilities: Paragon powers, Invocations and Warden powers
// ---------------------------------------------------------------------------

/** What the player points at when using an ability. */
export type AbilityTargeting =
  /** Nothing: it happens around the caster. */
  | 'none'
  /** A spot on the island. */
  | 'point'
  /** A spot and a direction from it. */
  | 'direction'
  | 'structure'
  | 'unit';

/**
 * A power. The shape of its effect lives in the simulation, in the rule named
 * by `behaviour`. The numbers that rule reads live here, in `params`.
 */
export interface AbilityDef {
  readonly id: AbilityId;
  /** Display name. */
  readonly name: string;
  readonly targeting: AbilityTargeting;
  readonly cooldownMs: number;
  /**
   * Time from the start of the cast to the moment the effect happens, for a
   * power that has a cast animation. Absent means it happens at once.
   */
  readonly windupMs?: number;
  readonly cost: ResourceAmounts;
  /** How far from the caster it can be aimed. Absent means anywhere. */
  readonly rangeMilli?: number;
  /** Size of the affected area. */
  readonly radiusMilli?: number;
  /** How long the effect lasts. */
  readonly durationMs?: number;
  /** Names the rule in the simulation that carries this ability out. */
  readonly behaviour: string;
  /** Integer tuning values read by that rule. Keys are sorted when processed. */
  readonly params: Readonly<Record<string, number>>;
}

/** What research changes in an Invocation at one level above the first. */
export interface InvocationLevel {
  /**
   * Values that take the place of the ones of the same name in the
   * Invocation's `params` at this level. Anything not named here stays as it
   * is at level 1.
   */
  readonly params: Readonly<Record<string, number>>;
  /** Takes the place of the Invocation's `radiusMilli` at this level. */
  readonly radiusMilli?: number;
  /** Takes the place of the Invocation's `durationMs` at this level. */
  readonly durationMs?: number;
  /** What researching this level costs at the Research Spire. */
  readonly researchCost: ResourceAmounts;
  /** Time the Research Spire takes to research this level. */
  readonly researchMs: number;
}

/**
 * An Invocation: a spell the Warden casts during a raid. Its `cost` is what
 * preparing one costs at the Invocation Forge.
 */
export interface InvocationDef extends AbilityDef {
  readonly id: InvocationTypeId;
  readonly unlockTier: AscensionTier;
  /** Time the Invocation Forge takes to prepare one. */
  readonly prepareMs: number;
  /**
   * The levels research can raise it to. Index 0 is level 2. At most four.
   * Absent for an Invocation that stays at level 1.
   */
  readonly upgrades?: readonly InvocationLevel[];
}

/** A Warden power: used while defending. */
export interface WardenPowerDef extends AbilityDef {
  readonly id: WardenPowerId;
}

/** One of a Paragon's three powers. */
export interface ParagonPowerDef extends AbilityDef {
  /** 0 is the first power, 1 the second, 2 the ultimate. */
  readonly slot: 0 | 1 | 2;
  /** The Ascension tier that unlocks it: I, II and III. */
  readonly unlockTier: AscensionTier;
}

/** The numbers of a Paragon that change with its level. */
export interface ParagonLevel {
  readonly hp: number;
  readonly damage: number;
}

export interface ParagonDef {
  readonly id: ParagonTypeId;
  /** Display name, for example "Orrin Vale". */
  readonly name: string;
  /** Epithet, for example "the Mountain". */
  readonly title: string;
  /** A short label for the interface, for example "Titan bruiser". */
  readonly archetype: string;
  readonly layer: MovementLayer;
  readonly speedMilliPerSec: number;
  readonly radiusMilli: number;
  readonly heightMilli: number;
  /** As for a unit: required for a Paragon that flies, absent for one that walks. */
  readonly flyHeightMilli?: number;
  readonly mass: number;
  readonly attack: AttackDef;
  readonly traits: readonly UnitTrait[];
  /** Exactly three, one per slot, in slot order. */
  readonly powers: readonly ParagonPowerDef[];
  /** Index 0 is level 1. At least one level, at most five. */
  readonly levels: readonly ParagonLevel[];
}

// ---------------------------------------------------------------------------
// Ascension and match rules
// ---------------------------------------------------------------------------

/** What one Ascension tier grants. */
export interface AscensionTierDef {
  readonly tier: AscensionTier;
  readonly armyCapacity: number;
  /**
   * How many structures a Warden may own. Walls and traps do not count here:
   * each has its own limit in `maxCount`.
   */
  readonly structureLimit: number;
  /** How many builder Wisps the Warden has. */
  readonly wisps: number;
  /** Cost to reach this tier. Empty for tier I. */
  readonly ascendCost: ResourceAmounts;
  /** Time the Starheart takes to reach this tier. Zero for tier I. */
  readonly ascendMs: number;
}

/** The lengths of the three phases of a match. */
export interface MatchLengthDef {
  readonly foundingMs: number;
  readonly openWarMs: number;
  readonly starfallMs: number;
}

/** The rules of a match that are numbers. Starting values, tuned in playtests. */
export interface MatchRules {
  readonly match: {
    readonly standard: MatchLengthDef;
    readonly quick: MatchLengthDef;
  };
  readonly island: {
    /** The island fits in a square of this many tiles. */
    readonly sizeTiles: number;
    /** Distance from the centre to the rim. Past it, units fall. */
    readonly rimRadiusMilli: number;
    /** Distance from the centre to the edge of the buildable ground. */
    readonly buildRadiusMilli: number;
  };
  readonly raid: {
    readonly scoutMs: number;
    readonly assaultMs: number;
    /** Time a squad takes to fall as a comet. */
    readonly cometFallMs: number;
    readonly skyshipRechargeMs: number;
    /** Time survivors take to heal at home. A Paragon at home heals at the same rate. */
    readonly survivorHealMs: number;
    /**
     * How near an enemy unit has to be for a Paragon or a defending squad to
     * go for it of its own accord, and how far a raider follows one that
     * attacked it before it goes back to what it was doing.
     */
    readonly engageMilli: number;
    /**
     * How near a raider has to come to a Garrison Hall, measured from the
     * hall's edge, for the squads inside to come out.
     */
    readonly sallyMilli: number;
    /**
     * How many siege units a Warden may have at a time: the ones ready, in
     * training, away on a raid and healing. They take no army capacity.
     */
    readonly siegeSlots: number;
  };
  readonly sigils: {
    /** Share of structures destroyed that earns the Breach Sigil. */
    readonly breachPermille: number;
    /** Starshards each raider gains for every Sigil earned, as far as they have room. */
    readonly starshards: number;
  };
  readonly loot: {
    /** Share of the target's holdings a raid takes if every store falls. */
    readonly skystonePermille: number;
    readonly aetherPermille: number;
    readonly starshardsPermille: number;
  };
  readonly shield: {
    readonly perSigilMs: number;
    readonly minimumMs: number;
  };
  /**
   * Destroyed structures rebuild free after the raid that broke them. The
   * Starheart is back after `minMs`, and the others follow one by one, the
   * last after `maxMs`.
   */
  readonly rebuild: {
    readonly minMs: number;
    readonly maxMs: number;
  };
  readonly renown: {
    readonly perSigil: number;
    readonly cleanDefense: number;
    readonly leaderBonus: number;
    /** Sigils needed against the leader to earn the leader bonus. */
    readonly leaderBonusMinSigils: number;
    /** Renown multiplier during Starfall, in permille. */
    readonly starfallPermille: number;
    /**
     * How built up a stronghold has to be for a raid on it to earn Renown for
     * every Sigil: its buildings, as a share of its tier's structure limit.
     * Walls and traps are not buildings. Against a stronghold with fewer, the
     * raid earns Renown for two Sigils at most, and against one with fewer
     * than half as many, for one. The Sigils themselves are earned as ever.
     */
    readonly builtUpPermille: number;
  };
  /** How Starfall changes the clocks. */
  readonly starfall: {
    /** Rebuild times and the skyship's recharge during Starfall, as a share of the usual. */
    readonly timersPermille: number;
  };
  readonly paragon: {
    readonly reviveMs: number;
  };
  /** The numbers behind gameplay physics: throws, falls and toppling towers. */
  readonly physics: {
    /** How hard thrown units and arcing shots are pulled down. */
    readonly gravityMilliPerSec2: number;
    /**
     * How steeply a knockback throws a unit: its upward speed as a share of its
     * sideways speed. 500 throws it at about 27 degrees.
     */
    readonly knockUpPermille: number;
    /** A knockback slower than this, after mass and resistance, does nothing. */
    readonly knockbackMinMilliPerSec: number;
    /**
     * How hard a wind bends a shot in flight: it pushes the shot as it would
     * push a unit of this mass that resists nothing, and the shot drifts that
     * way at that speed for the rest of its flight. A drift slower than
     * `knockbackMinMilliPerSec` does nothing.
     */
    readonly shotMass: number;
    /** Time a unit that went over the rim stays in view before it is gone. */
    readonly rimFallMs: number;
    /** Time a toppling structure takes to reach the ground. */
    readonly toppleMs: number;
    /**
     * What a toppling structure does to the units and walls it lands on, as a
     * share of its own full hit points.
     */
    readonly toppleDamagePermille: number;
  };
  readonly disconnect: {
    /** Time before a bot takes over a disconnected seat. */
    readonly botTakeoverMs: number;
  };
}

// ---------------------------------------------------------------------------
// The whole data set
// ---------------------------------------------------------------------------

/** Everything the simulation needs to know about the game's content. */
export interface GameData {
  /** Must equal `DATA_FORMAT_VERSION`. */
  readonly formatVersion: number;
  /** Bumped whenever any value changes, so two machines can check they agree. */
  readonly contentVersion: number;
  readonly rules: MatchRules;
  /** Five entries, tier I to V, in order. */
  readonly ascension: readonly AscensionTierDef[];
  readonly units: readonly UnitDef[];
  readonly structures: readonly StructureDef[];
  readonly paragons: readonly ParagonDef[];
  readonly invocations: readonly InvocationDef[];
  readonly wardenPowers: readonly WardenPowerDef[];
}
