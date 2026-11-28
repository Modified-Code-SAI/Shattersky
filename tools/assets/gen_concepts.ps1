# Shattersky character concept images (SDXL through the pipeline's gen-image.ps1).
# Needs two environment variables: SKY_ART_DIR (art work folder) and SKY_PIPELINE_TOOLS (pipeline tools folder).
# Front view, A-pose, empty hands: these are inputs for Hunyuan3D. Weapons, crag plates, rock
# gauntlets and glowing parts are modelled by script afterwards so they stay clean and on-palette.
# Round 1 (no tag) came out as 2D illustrations with scenery. Round v2 asks for a 3D toy-figurine
# render first and uses -Raw so the framing words are not pushed past the prompt limit: that works.
# Round v3 redesigns the Glintshot (lens helmet instead of a top hat) and Orrin (no pedestal).
# ASCII only (Windows PowerShell 5.1).
[CmdletBinding()]
param(
    [string[]]$Only = @(),
    [long[]]$Seeds = @(11, 22, 33, 44),
    [string]$Tag = 'v3',
    [string]$OutDir = ''
)
$ErrorActionPreference = 'Stop'
foreach ($v in 'SKY_ART_DIR', 'SKY_PIPELINE_TOOLS') {
    if (-not (Test-Path "env:$v")) { throw "Set the $v environment variable first." }
}
if (-not $OutDir) { $OutDir = Join-Path $env:SKY_ART_DIR 'concepts' }
$gen = Join-Path $env:SKY_PIPELINE_TOOLS 'gen-image.ps1'

$frame = 'front view, facing the camera, standing straight in a symmetrical A-pose, arms held away from the body, open empty hands, full body from head to feet, feet on the floor, centered, isolated on a plain white background, soft even studio lighting, smooth stylized 3D sculpt, chunky proportions, clean simple shapes, matte hand-painted colours, Blender render'
$neg = '2d, illustration, drawing, painting, sketch, comic, lineart, outline, flat shading, photo, photorealistic, realistic skin, weapon, sword, staff, cane, holding object, pedestal, base, stand, rock base, platform, multiple views, character sheet, turnaround, multiple characters, two characters, duo, pair, twins, cropped, cut off, out of frame, back view, side view, dynamic pose, crossed arms, hands on hips, hands in pockets, text, watermark, logo, frame, border, scenery, landscape, background objects, floor shadow, blurry, lowres, extra limbs, deformed hands, dark, grim, horror'

$sets = @{
    v2 = [ordered]@{
        kindling  = '3D render of a cute chubby little imp fighter toy figurine, short round body, big head, oversized pointed quilted cream hood with a small orange flame on its tip, cheeky grin, big mitten hands, red scarf, cream tunic with rope belt, stubby legs, leather boots'
        glintshot = '3D render of a tall skinny marksman toy figurine, long thin limbs, huge wide-brimmed pointed hat, round brass goggles, long slate-blue coat with high collar, red sash, big cuffed boots'
        cragback  = '3D render of a huge hunched friendly troll brute toy figurine, back and shoulders covered in mossy grey boulders with grass and tiny flowers, small head with heavy brow and two blunt tusks, enormous forearms and fists, short thick legs, teal-grey skin, red chest strap'
        orrin     = '3D render of a towering broad-shouldered mountain man hero toy figurine, huge barrel chest, long braided chestnut beard with brass rings, kind face, fur mantle on the shoulders, forearms covered in rough rock gauntlets with glowing amber cracks, wide leather belt with a coiled rope, red sash, short sturdy legs, fur boots'
    }
    # Round v4: style B (stylised realism). Same four characters, with believable materials and
    # slightly more natural proportions. Red still marks the team-colour areas.
    v4 = [ordered]@{
        kindling  = '3D game character render of a small stout mischievous imp fighter with pointed ears, short sturdy body, oversized pointed quilted linen hood, cheeky grin, big leather mittens, red wool scarf, patched linen tunic with rope belt, short legs, worn leather boots, stylised realism, detailed cloth and leather materials'
        glintshot = '3D game character render of a tall lean lookout scout, snug leather aviator cap with brass goggles pushed over the eyes, long weathered teal wool coat with brass buttons and a high collar, red wool scarf, leather gloves, tall cuffed leather boots, stylised realism, detailed cloth and leather materials'
        cragback  = '3D game character render of a huge hunched friendly troll brute, thick mossy hair and small curved horns, heavy brow, underbite with two blunt tusks, teal-grey weathered hide, enormous forearms and big fists hanging low, pot belly, short thick legs, red cloth chest strap, moss and fur kilt, stylised realism, detailed skin and moss materials'
        orrin     = '3D game character render of a towering kindly mountain man hero, extremely broad shoulders and barrel chest, thick bare arms with oversized hands, long chestnut beard in two braids with brass rings, bushy eyebrows, shaggy red fur mantle over the shoulders, sleeveless green leather tunic, wide belt with a coiled climbing rope, short sturdy legs, heavy fur boots, stylised realism, detailed leather and fur materials'
    }
    # Round v5: the next four troops, in the same style B wording. Red marks the team-colour areas.
    v5 = [ordered]@{
        magpie      = '3D game character render of a small wiry sneak thief, short black-and-white feathered cape over the shoulders, snug dark leather hood with a short beak-like peak, round brass goggles, cheeky grin, big patched canvas loot sack strapped on the back, red wool sash at the waist, fingerless gloves, soft leather boots, stylised realism, detailed cloth feather and leather materials'
        flarecaster = '3D game character render of a stout alchemist fire mage, wide-brimmed pointed felt hat, round soot-stained goggles, long dark ochre robe with a scorched hem, red wool mantle over the shoulders, thick leather gauntlets, bandolier of small round glass flasks across the chest, heavy boots, stylised realism, detailed cloth and leather materials'
        vaulter     = '3D game character render of a lean athletic acrobat runner, short tousled hair with a red headband, sleeveless padded linen vest, wrapped forearms, baggy trousers gathered at the knee, leather shin guards, light sandals, coiled rope at the belt, confident smile, stylised realism, detailed cloth and leather materials'
        phasewalker = '3D game character render of a tall slender masked mystic, smooth pale oval mask with two narrow eye slits, deep hood, layered grey-violet robes with teal rune bands at the cuffs and hem, red silk scarf, long sleeves, soft cloth shoes, stylised realism, detailed cloth materials'
    }
    # Round v6: the creatures and the giant. The four-legged ones and the flyers use the creature framing below.
    v6 = [ordered]@{
        tuskram       = '3D game creature render of a stocky armoured ram-boar war beast, two huge curled horns joined into a battering plate on its forehead, two short tusks, shaggy brown wool, thick short legs with hooves, leather harness with a red saddle blanket, stylised realism, detailed wool horn and leather materials'
        siegetortoise = '3D game creature render of a giant ancient tortoise, long wrinkled neck and beaked tortoise head, big domed mossy shell, a small timber howdah platform with railings strapped on top of the shell, red banners hanging from the howdah, thick scaly tortoise legs, stylised realism, detailed shell moss and timber materials'
        thundermanta  = '3D game creature render of a huge flying manta ray sky creature, broad triangular wings spread flat, long thin tail, storm-grey back and pale belly, teal markings along the wing edges, small leather harness with red straps, stylised realism, detailed smooth hide materials'
        mendwing      = '3D game creature render of a gentle giant moth-like healer spirit creature, large soft feathery pale wings spread wide, fluffy cream body, long feathery antennae, red ribbon collar, stylised realism, detailed soft fur and feather materials'
        skywhale      = '3D game creature render of an enormous flying sky whale, barnacled slate-blue hide, long pleated pale throat, broad flippers spread like wings, wide tail flukes, bronze harness with red banners along its flanks, stylised realism, detailed hide and bronze materials'
        colossus      = '3D game character render of a towering armoured stone golem giant, massive boulder shoulders, body of fitted stone blocks bound with bronze bands, small head with two round teal eyes, huge fists, short thick legs, red cloth tabard at the waist, stylised realism, detailed stone and bronze materials'
    }
    v3 = [ordered]@{
        glintshot = '3D render of one single solo tall skinny lookout scout toy figurine with a long neck, wearing a snug leather aviator cap and one giant round brass lens goggle over the eyes, friendly smirk, long teal coat with tails and a high collar, red neckerchief, very long thin arms and legs, oversized cuffed boots'
        orrin     = '3D render of a giant kindly mountain man hero toy figurine, extremely broad shoulders and huge barrel chest, thick arms with bare oversized hands, long chestnut beard in two big braids with brass rings, bushy eyebrows, warm smile, shaggy fur mantle over the shoulders, sleeveless brown leather tunic, wide belt with a coiled climbing rope, red sash, short sturdy legs, heavy fur boots'
        cragback  = '3D render of a huge hunched friendly troll brute toy figurine, wild mossy green hair, small horns, big nose and underbite with two blunt tusks, teal-blue skin, enormous forearms and fists hanging low, pot belly, short thick legs, red chest strap, mossy fur kilt'
    }
}
if (-not $sets.ContainsKey($Tag)) { throw "Unknown tag '$Tag'" }
$chars = $sets[$Tag]

# Creatures are shown whole from a three-quarter side, not in the two-legged front pose.
$creatures = @('tuskram', 'siegetortoise', 'thundermanta', 'mendwing', 'skywhale')
$creatureFrame = 'three-quarter side view, the whole creature visible from nose to tail, level, centered, isolated on a plain white background, soft even studio lighting, no ground shadow, toy figurine'
$names = if ($Only.Count) { $Only } else { @($chars.Keys) }
foreach ($n in $names) {
    if (-not $chars.Contains($n)) { throw "Unknown character '$n'" }
    foreach ($s in $Seeds) {
        $out = Join-Path $OutDir ("{0}_{1}_s{2}.png" -f $n, $Tag, $s)
        if (Test-Path -LiteralPath $out) { Write-Host "skip $out"; continue }
        $f = if ($creatures -contains $n) { $creatureFrame } else { $frame }
        & $gen -Prompt ("{0}, {1}" -f $chars[$n], $f) -Negative $neg -Out $out -Seed $s -Raw -KeepRunning
    }
}
& (Join-Path $env:SKY_PIPELINE_TOOLS 'gpu-stop.ps1')
Write-Host 'CONCEPTS_DONE'
