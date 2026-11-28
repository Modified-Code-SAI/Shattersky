# Shattersky characters: picked concept image -> Hunyuan3D-2 textured mesh (single view).
# One GPU job at a time: stops ComfyUI first. Output: art\work\gen\<name>\<name>.glb (+ _shape.glb).
# ASCII only (Windows PowerShell 5.1).
[CmdletBinding()]
param(
    [string[]]$Only = @(),
    [int]$TexFaces = 40000,
    [int]$Seed = 7,
    [switch]$Force
)
$ErrorActionPreference = 'Stop'
# Needs three environment variables: SKY_ART_DIR (art work folder), SKY_PIPELINE_TOOLS (pipeline tools
# folder) and SKY_HUNYUAN3D_DIR (the Hunyuan3D-2 install with its .venv).
foreach ($v in 'SKY_ART_DIR', 'SKY_PIPELINE_TOOLS', 'SKY_HUNYUAN3D_DIR') {
    if (-not (Test-Path "env:$v")) { throw "Set the $v environment variable first." }
}
$art = $env:SKY_ART_DIR
$tools = $env:SKY_PIPELINE_TOOLS
$hy = $env:SKY_HUNYUAN3D_DIR
$hp = Join-Path $hy '.venv\Scripts\python.exe'
$picks = [ordered]@{
    # Style B picks (round v4). The first-look picks were kindling_v2_s11, glintshot_v3_s33,
    # cragback_v2_s44 and orrin_v3_s112233445566.
    kindling  = 'kindling_v4_s33.png'
    glintshot = 'glintshot_v4_s33.png'
    cragback  = 'cragback_v4_s33.png'
    orrin     = 'orrin_v4_s11.png'
    # Round v5: the next four troops.
    magpie      = 'magpie_v5_s33.png'
    flarecaster = 'flarecaster_v5_s22.png'
    vaulter     = 'vaulter_v5_s22.png'
    phasewalker = 'phasewalker_v5_s44.png'
    # Round v6: the giant and the creatures. The tortoise picture is the top half of a two-up image.
    colossus      = 'colossus_v6_s22.png'
    tuskram       = 'tuskram_v6_s11.png'
    siegetortoise = 'siegetortoise_v6_s66top.png'
    thundermanta  = 'thundermanta_v6_s22.png'
    mendwing      = 'mendwing_v6_s44.png'
    skywhale      = 'skywhale_v6_s22.png'
}
& (Join-Path $tools 'gpu-stop.ps1')
$names = if ($Only.Count) { $Only } else { @($picks.Keys) }
New-Item -ItemType Directory -Force "$art\concepts\picked" | Out-Null
Push-Location $hy
try {
    foreach ($n in $names) {
        $src = Join-Path "$art\concepts" $picks[$n]
        $front = "$art\concepts\picked\$n.png"
        Copy-Item -LiteralPath $src -Destination $front -Force
        $dir = "$art\work\gen\$n"
        New-Item -ItemType Directory -Force $dir | Out-Null
        $out = "$dir\$n.glb"
        if ((Test-Path -LiteralPath $out) -and -not $Force) { Write-Host "skip $n"; continue }
        $sw = [System.Diagnostics.Stopwatch]::StartNew()
        $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
        & $hp (Join-Path $tools 'hy3d_generate.py') --front $front --out $out --texture --tex-faces $TexFaces --seed $Seed 2>&1 |
            ForEach-Object { "$_" } | Select-String -Pattern 'Traceback|Error|error|saved|wrote|faces|seconds|VRAM|\.glb' | ForEach-Object { $_.Line }
        $code = $LASTEXITCODE
        $ErrorActionPreference = $prev
        Write-Host ("HY3D {0}: exit {1}, {2:N0} s, exists {3}" -f $n, $code, $sw.Elapsed.TotalSeconds, (Test-Path -LiteralPath $out))
    }
} finally { Pop-Location }
Write-Host 'CHARACTERS_DONE'
