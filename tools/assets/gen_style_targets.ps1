# Shattersky style targets: five clearly different art directions for the same scene, painted by SDXL.
# These are pictures to choose a direction from, not game assets. Nothing here is shipped.
# Needs SKY_ART_DIR (art work folder) and SKY_PIPELINE_TOOLS (pipeline tools folder). ASCII only.
[CmdletBinding()]
param(
    [string[]]$Only = @(),
    [long[]]$Seeds = @(101, 202),
    [int]$Width = 1344,
    [int]$Height = 768
)
$ErrorActionPreference = 'Stop'
foreach ($v in 'SKY_ART_DIR', 'SKY_PIPELINE_TOOLS') {
    if (-not (Test-Path "env:$v")) { throw "Set the $v environment variable first." }
}
$gen = Join-Path $env:SKY_PIPELINE_TOOLS 'gen-image.ps1'
$out = Join-Path $env:SKY_ART_DIR 'style\targets'
New-Item -ItemType Directory -Force $out | Out-Null

$scene = 'a small fortified village on a floating grassy island in the sky, a tall glowing teal crystal at its centre held by curved stone arches with bronze rings, timber houses with curved upturned boat-hull roofs in red, a leaning stone watchtower, chunky cream stone walls, tiny soldiers in the yard, waterfalls spilling off the island edge, clouds below, other small floating islands in the distance, seen from a high three-quarter camera angle, wide shot'
$neg = 'text, watermark, logo, signature, user interface, hud, frame, border, blurry, lowres, deformed, people close up, modern buildings, cars'

$styles = [ordered]@{
    A_painterly_storybook = 'lush hand-painted fantasy game environment, visible soft brushwork, rich saturated colour, warm sunlight and cool shadows, highly detailed foliage and stonework, painterly 3D game art, whimsical and bright'
    B_stylised_realism    = 'high-end stylised 3D game environment render, detailed physically based materials, weathered stone and wood grain, realistic global illumination, soft volumetric sun shafts, atmospheric haze, depth of field, cinematic, ultra detailed'
    C_bold_cel_shaded     = 'cel-shaded 3D game environment, crisp dark ink outlines, flat bold colour with two-tone shading, vivid blue sky with graphic clouds, clean shapes, anime background art style'
    D_epic_dramatic       = 'dramatic epic fantasy game environment, golden hour, long shadows, glowing magical light from the crystal, god rays through towering clouds, deep contrast, rich detail, grand sense of scale, cinematic concept art'
    E_starfall_twilight   = 'twilight fantasy game environment, deep indigo and magenta sky streaked with falling meteors, warm lantern light in the windows, the crystal casting teal light over the grass, bloom, moody and magical, detailed stylised 3D render'
}
$names = if ($Only.Count) { $Only } else { @($styles.Keys) }
foreach ($n in $names) {
    foreach ($s in $Seeds) {
        $file = Join-Path $out ("{0}_s{1}.png" -f $n, $s)
        if (Test-Path -LiteralPath $file) { Write-Host "skip $file"; continue }
        & $gen -Prompt ("{0}, {1}" -f $styles[$n], $scene) -Negative $neg -Out $file -Seed $s -Raw -Kind object -Width $Width -Height $Height -KeepRunning
    }
}
& (Join-Path $env:SKY_PIPELINE_TOOLS 'gpu-stop.ps1')
Write-Host 'TARGETS_DONE'
