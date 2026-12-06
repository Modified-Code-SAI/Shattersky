/**
 * What every building, troop and Paragon is for, in plain words, for the
 * pop-up that opens when the player rests the pointer on its card. Austin
 * asked for one on every building and every military unit: what it is for,
 * when to use it and what it does, simple enough for a 7th grader.
 *
 * The numbers (reach, damage, cost) are not written here: the pop-up takes
 * them from the game data, so the balance thread can change them freely.
 * These words say what a piece is for, which the numbers do not.
 */

/** What a building, a troop or a Paragon is for. */
export interface About {
  /** What it does, in a sentence or two. */
  readonly does: string;
  /** When and how to use it. */
  readonly use: string;
  /** What beats it, or its weak spot. Null when nothing stands out. */
  readonly weak: string | null;
}

/** Every building of the game data, by its id. */
export const STRUCTURE_ABOUT: Readonly<Record<string, About>> = {
  starheart: {
    does: 'The heart of your stronghold. Its tier decides which buildings and troops you can have, and it holds some of every resource.',
    use: 'Raise it to the next tier when you can pay for it, to unlock stronger buildings and troops. From tier IV it also throws back raiders on foot who come close.',
    weak: 'Raiders earn a Sigil when it falls, so keep defenses around it.',
  },
  wall: {
    does: 'A block of stone wall. Pieces placed side by side join up into one wall.',
    use: 'Ring your stores and defenses with it. Troops on foot must walk around or stop to break through, while your defenses shoot them.',
    weak: 'Flyers, which go over it, and troops that jump, slip through or break walls.',
  },
  gate: {
    does: 'A piece of wall that opens for your own troops and stays shut to raiders.',
    use: 'Put one in a wall, so your Paragon and your squads can get in and out.',
    weak: null,
  },
  boltTurret: {
    does: 'Fires quick, single bolts at troops on the ground.',
    use: 'Your first defense. It is cheap, so build several and spread them around your stores.',
    weak: 'Flyers, which it cannot hit, and big crowds or tough troops that soak up its bolts.',
  },
  watchspire: {
    does: 'A tall tower that shoots far, at troops on the ground and in the air.',
    use: 'Build it early as your answer to flyers. Put it near the middle, so it covers much of your island.',
    weak: 'Tough troops such as the Cragback, which take many of its shots to bring down.',
  },
  bastionTower: {
    does: 'An armored corner keep that fires twin bolts and reinforces touching Walls and Gates against siege fire.',
    use: 'Anchor wall corners and chokepoints with Bastion Towers, or place one beside a War Hall or Garrison Hall for faster fire.',
    weak: 'Airborne flyers, which its ground crossbows cannot target.',
  },
  cometcaster: {
    does: 'Lobs heavy boulders that hurt everyone where they land and knock them back.',
    use: 'Great against crowds of small troops packed together, such as Kindlings.',
    weak: 'It cannot hit troops right next to it, and fast troops dodge its boulders. Guard it with other defenses.',
  },
  stormpiercer: {
    does: 'Fires heavy bolts at flyers, and only at flyers.',
    use: 'Build it when rivals send flyers such as Thunder Mantas and Skywhales.',
    weak: 'It never shoots at troops on the ground.',
  },
  galeHorn: {
    does: 'Blows a strong wind the way it faces, pushing raiders back. Flyers and light troops are blown the farthest.',
    use: 'Turn it before you place it, and point it toward the edge of your island so the wind blows raiders over the rim.',
    weak: 'Heavy troops, which its wind barely moves.',
  },
  shardScatterer: {
    does: 'Sprays a cone of sharp shards that hits everything in front of it, on the ground and in the air.',
    use: 'Good against groups of troops that hide behind one big, tough troop.',
    weak: 'Armies that spread out wide, so few are in front of it at once.',
  },
  starOrrery: {
    does: 'Sleeps until a big army has landed on your island. Then it calls down star-rain on the biggest group of raiders on the ground, anywhere on the island.',
    use: 'It punishes rivals who land their whole army at once.',
    weak: 'Small raids, and rivals who land a few squads at a time, never wake it.',
  },
  aetherRepeater: {
    does: 'Fires bolt after bolt from very far away. You switch it between Long reach, for the ground only, and Sky and ground, at a shorter range.',
    use: 'Strong against long, steady attacks. Pick Sky and ground if your rivals send flyers.',
    weak: 'Every shot costs Aether. If your Aether runs out, it stops firing.',
  },
  sunlance: {
    does: 'A beam of light. In Single beam it grows stronger the longer it stays on one raider. In Split beam it spreads across a group.',
    use: 'Single beam melts big troops and Paragons. Split beam is better against crowds. Switch it at home to suit the rival.',
    weak: 'The wrong mode: crowds swamp the single beam, and big troops shrug off the split one.',
  },
  repulsorPylon: {
    does: 'Lets out a shockwave every few seconds that throws nearby troops on the ground outward.',
    use: 'Place it near the edge of your island to throw raiders off it, or among your buildings against crowds that fight up close.',
    weak: 'Flyers, which it cannot hit, and the Colossus, which is too heavy to throw.',
  },
  ambushCoil: {
    does: 'Raiders cannot see it until one comes close. Then it wakes and lets out lightning that leaps from raider to raider.',
    use: 'Put it on the path raiders take to your stores, as a nasty surprise.',
    weak: 'A rival who sends in a cheap squad first, to set it off before the rest arrive.',
  },
  prismTower: {
    does: 'Fires a short beam that splits across a group of raiders, on the ground and in the air.',
    use: 'Put it close to your stores, where crowds of raiders gather.',
    weak: 'Troops that shoot from far away, out of its short reach.',
  },
  quarry: {
    does: 'Digs up Skystone all the time. Skystone pays for buildings, walls and upgrades.',
    use: 'Build these early. More Quarries mean you can build faster.',
    weak: 'When your stores are full, the Skystone it digs is lost. Spend it, or build a Stone Vault.',
  },
  aetherWell: {
    does: 'Draws up Aether all the time. Aether pays for troops, Invocations and research.',
    use: 'Build these early, so you can train an army.',
    weak: 'When your stores are full, the Aether it draws is lost. Spend it, or build an Aether Cistern.',
  },
  stoneVault: {
    does: 'Stores your Skystone, so you can save up for bigger things.',
    use: 'Build another when your Skystone is nearly full. Keep it behind walls and defenses.',
    weak: 'Raiders take Skystone from it when they knock it down, and Magpies go for it first.',
  },
  aetherCistern: {
    does: 'Stores your Aether, so you can save up for a bigger army.',
    use: 'Build another when your Aether is nearly full. Keep it behind walls and defenses.',
    weak: 'Raiders take Aether from it when they knock it down, and Magpies go for it first.',
  },
  shardReliquary: {
    does: 'Stores your Starshards, the rare resource that pays for tiers IV and V.',
    use: 'You may have only one. Put it near the middle, behind walls and defenses.',
    weak: 'It is the prize raiders want most.',
  },
  warHall: {
    does: 'Trains your troops. With it standing, click a troop in the Army list to train a squad.',
    use: 'Build it early: without a War Hall you have no army. Upgrade it as you ascend, since it trains only the troops of its level.',
    weak: null,
  },
  musterField: {
    does: 'Where your trained squads stand and wait. While it stands, your army can be as big as your tier allows.',
    use: 'Keep it standing, and raise your tier for a bigger army.',
    weak: 'Rivals who scout you can see the army standing on it.',
  },
  skyDock: {
    does: 'Where your skyship docks. The skyship carries your army on raids.',
    use: 'Upgrade it, so your skyship is ready to fly again sooner after a raid.',
    weak: 'No raid can leave while it is down.',
  },
  paragonSanctum: {
    does: 'Home of your Paragon, your hero. If your Paragon falls, it comes back to life here after a while.',
    use: 'Keep it standing and guarded, so your Paragon can always come back.',
    weak: null,
  },
  wispLodge: {
    does: 'Home of your Wisps, the little builders that put up and upgrade your buildings.',
    use: 'Most Wardens build one. How many Wisps you have comes with your tier, not with this building.',
    weak: null,
  },
  invocationForge: {
    does: 'Prepares Invocations, spells you cast during a raid, such as Starstrike and Mending Light.',
    use: 'Upgrade it to carry more Invocations on each raid.',
    weak: null,
  },
  garrisonHall: {
    does: 'Holds squads that guard your stronghold. They rush out when raiders come close.',
    use: 'Send a few squads inside, so your stronghold is not left empty while your army is away. In a team match your partner can send squads too.',
    weak: 'Squads inside guard your home instead of going on raids.',
  },
  researchSpire: {
    does: 'Makes one kind of troop or Invocation stronger at a time.',
    use: 'Research the troops you train the most.',
    weak: null,
  },
  snapmine: {
    does: 'A hidden mine that blows up under raiders on the ground.',
    use: 'Hide them where raiders will walk, such as between your walls and your stores.',
    weak: 'Flyers fly over it. Once it goes off, it costs a little Skystone to set again.',
  },
  launchPlate: {
    does: 'A hidden plate that flings raiders on the ground through the air, the way it faces.',
    use: 'Near the edge of your island, aim it outward to throw raiders right off.',
    weak: 'Heavy troops fly only a little way, and the Colossus cannot be flung at all.',
  },
  skyburstMine: {
    does: 'A hidden mine that bursts in the air when flyers pass over it.',
    use: 'Place it where flyers will cross, near the defenses they go for.',
    weak: 'Troops on the ground walk past it without setting it off.',
  },
  greatCharge: {
    does: 'A big hidden blast that hurts every raider on the ground nearby and throws them back hard.',
    use: 'Hide it where raiders bunch up, such as by your stores or a gap in your walls.',
    weak: 'Flyers fly over it.',
  },
  whirlwindSnare: {
    does: 'A hidden whirlwind that pulls raiders on the ground together and holds them still for a few seconds.',
    use: 'Put it in reach of a Cometcaster or another defense that hits a whole group.',
    weak: 'Flyers fly over it.',
  },
  phantomCage: {
    does: 'A hidden cage that lets out phantoms, ghostly troops that fight raiders for a short while and then fade.',
    use: 'Hide it near your most important buildings.',
    weak: 'Flyers fly over it.',
  },
};

/** Every troop of the game data, by its id. */
export const UNIT_ABOUT: Readonly<Record<string, About>> = {
  kindling: {
    does: 'A pack of small, quick fighters that run to the nearest building and hit it up close.',
    use: 'Cheap and fast. Send them to knock down lots of small buildings, or to draw fire away from your other troops.',
    weak: 'Defenses that hit a whole group at once, such as the Cometcaster.',
  },
  glintshot: {
    does: 'Shoots at the nearest building from a distance, right over walls.',
    use: 'Land them behind tougher troops, so they shoot while the others take the hits.',
    weak: 'The Cometcaster, whose boulders crush them.',
  },
  cragback: {
    does: 'A big, tough beast that walks straight to the defenses and takes their hits. It is hard to push back.',
    use: 'Land it first, so the defenses shoot at it while your other troops do the damage.',
    weak: 'The Sunlance, whose beam burns it down.',
  },
  tuskram: {
    does: 'Charges at walls and smashes them. The longer its run, the harder it hits.',
    use: 'Land it a little way from a wall, to break a way in for the rest of your army.',
    weak: 'Snapmines, and the squads that guard a stronghold.',
  },
  magpie: {
    does: 'Very fast looters that go straight for stores and resource buildings, and hit them twice as hard.',
    use: 'Send them to grab loot quickly, while the defenses are busy with your other troops.',
    weak: 'Any defense that can reach them.',
  },
  thunderManta: {
    does: 'Flies over walls to the defenses and drops exploding eggs on them. It is slow.',
    use: 'Send it against strongholds with few defenses that shoot flyers.',
    weak: 'The Stormpiercer, and the wind of the Gale Horn.',
  },
  flarecaster: {
    does: 'Throws fire from a distance. Each blast hurts everything near where it lands.',
    use: 'Good against buildings packed close together.',
    weak: 'Bolt Turrets and Ambush Coils, which pick it off.',
  },
  vaulter: {
    does: 'Leaps over walls and goes straight for the defenses.',
    use: 'Send it against strongholds ringed with walls.',
    weak: 'Great Charges and Launch Plates.',
  },
  mendwing: {
    does: 'Flies over your army and heals your wounded troops on the ground. It does not attack.',
    use: 'Send it with a big ground army, to keep your troops fighting longer.',
    weak: 'Stormpiercers and Skyburst Mines. On its own it cannot win a raid.',
  },
  phasewalker: {
    does: 'Blinks right through walls to reach the buildings behind them.',
    use: 'Send it after stores and buildings hidden behind walls.',
    weak: 'The Prism Tower.',
  },
  skywhale: {
    does: 'A huge flying beast that breathes over everything in front of it.',
    use: 'It is hard to bring down. Send it to wreck whole rows of buildings.',
    weak: 'The Stormpiercer. It takes up a lot of army room.',
  },
  colossus: {
    does: 'A giant in heavy armour. Nothing can push it, throw it or fling it.',
    use: 'Lead with it against Repulsor Pylons, Gale Horns and Launch Plates.',
    weak: 'The Sunlance. It is slow and takes up a lot of army room.',
  },
  siegeTortoise: {
    does: 'Walks right through walls toward the Starheart, with a squad riding inside. When it falls, the squad comes out to fight.',
    use: 'It takes the siege slot, not army room. Send a squad aboard it at home before a raid.',
    weak: 'The Sunlance and the Star Orrery.',
  },
};

/** Every Paragon of the game data, by its id. */
export const PARAGON_ABOUT: Readonly<Record<string, About>> = {
  orrinVale: {
    does: 'Orrin Vale, the Mountain: your hero, a giant bruiser who smashes walls and throws raiders around. You give him orders yourself.',
    use: 'Take him on a raid to break through walls, or keep him home to throw raiders off your island.',
    weak: 'When he is away on a raid, your stronghold has no Paragon to defend it.',
  },
  vessaKirin: {
    does: 'Vessa Kirin, Stormstride: your hero, a fighter as fast as lightning who dashes through raiders and stuns them. You give her orders yourself.',
    use: 'Take her on a raid to slow the defenses with her Static Field, or keep her home: she reaches any landing in moments.',
    weak: 'When she is away on a raid, your stronghold has no Paragon to defend it.',
  },
  isoldeWren: {
    does: 'Isolde Wren, the Weightless: your hero, a gravity mage who drags raiders and their shots into one spot. You give her orders yourself.',
    use: "Take her on a raid to pull the defenses' shots off your troops, or keep her home to gather raiders under your splash defenses.",
    weak: 'Her Hurl needs a fallen building near her. When she is away on a raid, your stronghold has no Paragon to defend it.',
  },
  solMaren: {
    does: 'Sol Maren, Daybreak: your hero, a guardian of light who stops enemy shots with a ring of hardlight and heals your troops. You give her orders yourself.',
    use: 'Take her on a raid to shield your troops from the defenses, or keep her home to shield the building the raiders want most.',
    weak: 'Her ring stops shots but not troops on foot. When she is away on a raid, your stronghold has no Paragon to defend it.',
  },
};

/** What a building is for. Null for one with no words yet. */
export function aboutStructure(type: string): About | null {
  return STRUCTURE_ABOUT[type] ?? null;
}

/** What a troop is for. Null for one with no words yet. */
export function aboutUnit(type: string): About | null {
  return UNIT_ABOUT[type] ?? null;
}

/** What a Paragon is for. Null for one with no words yet. */
export function aboutParagon(type: string): About | null {
  return PARAGON_ABOUT[type] ?? null;
}
