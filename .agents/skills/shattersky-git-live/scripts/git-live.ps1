[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('configure-local', 'preflight', 'start', 'verify-local', 'ship', 'verify-live')]
  [string]$Action,

  [string]$Branch = '',
  [switch]$Worktree,
  [string]$Title = '',
  [string]$Body = '',
  [switch]$Watch,
  [switch]$Merge,
  [string]$Commit = '',
  [switch]$Wait
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$env:GIT_TERMINAL_PROMPT = '0'

$script:ExpectedGhUser = 'Modified-Code-SAI'
$script:RepoSlug = 'Modified-Code-SAI/Shattersky'
$script:PagesUrl = 'https://modified-code-sai.github.io/Shattersky/'

$script:LocalGitConfig = @(
  @{ Key = 'user.name'; Value = 'ModifiedCode' },
  @{ Key = 'user.email'; Value = '294345752+Modified-Code-SAI@users.noreply.github.com' },
  @{ Key = 'credential.https://github.com.username'; Value = 'Modified-Code-SAI' },
  @{ Key = 'core.autocrlf'; Value = 'input' },
  @{ Key = 'core.eol'; Value = 'lf' },
  @{ Key = 'core.longpaths'; Value = 'true' },
  @{ Key = 'init.defaultbranch'; Value = 'main' },
  @{ Key = 'fetch.prune'; Value = 'true' },
  @{ Key = 'fetch.prunetags'; Value = 'true' },
  @{ Key = 'push.autosetupremote'; Value = 'true' },
  @{ Key = 'push.default'; Value = 'simple' },
  @{ Key = 'pull.ff'; Value = 'only' },
  @{ Key = 'merge.conflictstyle'; Value = 'zdiff3' },
  @{ Key = 'rerere.enabled'; Value = 'true' },
  @{ Key = 'http.postbuffer'; Value = '524288000' }
)

function Invoke-NativeCapture {
  param(
    [Parameter(Mandatory = $true)][string]$Command,
    [string[]]$Arguments = @()
  )
  $prevPref = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $raw = & $Command @Arguments 2>&1
    $exitCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevPref
  }
  $stdout = @()
  $stderr = @()
  foreach ($item in @($raw)) {
    if ($item -is [System.Management.Automation.ErrorRecord]) {
      $stderr += $item.ToString()
    } elseif ($null -ne $item) {
      $stdout += [string]$item
    }
  }
  return [pscustomobject]@{
    ExitCode = $exitCode
    Output   = @($stdout + $stderr)
    Stdout   = $stdout
    Stderr   = $stderr
  }
}

function Invoke-Native {
  param(
    [Parameter(Mandatory = $true)][string]$Command,
    [string[]]$Arguments = @(),
    [string]$FailureMessage = ''
  )
  & $Command @Arguments
  if ($LASTEXITCODE -ne 0) {
    if ($FailureMessage -ne '') {
      throw "$FailureMessage (exit code $LASTEXITCODE)"
    }
    throw "Command failed: $Command $($Arguments -join ' ') (exit code $LASTEXITCODE)"
  }
}

function Get-RepoRoot {
  $res = Invoke-NativeCapture -Command 'git' -Arguments @('rev-parse', '--show-toplevel')
  if ($res.ExitCode -ne 0 -or $res.Output.Count -eq 0) {
    throw 'Not inside a Git repository.'
  }
  return ($res.Output[0]).Trim()
}

function Get-PrimaryWorktreePath {
  $res = Invoke-NativeCapture -Command 'git' -Arguments @('worktree', 'list', '--porcelain')
  if ($res.ExitCode -ne 0) {
    throw 'Unable to list git worktrees.'
  }
  foreach ($line in $res.Output) {
    if ($line -like 'worktree *') {
      return $line.Substring(9).Trim()
    }
  }
  return Get-RepoRoot
}

function Test-IsLinkedWorktree {
  $gitDirRes = Invoke-NativeCapture -Command 'git' -Arguments @('rev-parse', '--git-dir')
  $commonRes = Invoke-NativeCapture -Command 'git' -Arguments @('rev-parse', '--git-common-dir')
  if ($gitDirRes.ExitCode -ne 0 -or $commonRes.ExitCode -ne 0) {
    throw 'Unable to determine git worktree status.'
  }
  $gitDir = (Resolve-Path -LiteralPath ($gitDirRes.Output[0]).Trim()).Path
  $commonDir = (Resolve-Path -LiteralPath ($commonRes.Output[0]).Trim()).Path
  return ($gitDir -ne $commonDir)
}

function Ensure-GhAccount {
  $res = Invoke-NativeCapture -Command 'gh' -Arguments @('api', 'user', '--jq', '.login')
  if ($res.ExitCode -eq 0 -and $res.Stdout.Count -gt 0 -and ($res.Stdout[0]).Trim() -eq $script:ExpectedGhUser) {
    return
  }
  Write-Output "Active gh account is not $($script:ExpectedGhUser). Attempting switch..."
  $sw = Invoke-NativeCapture -Command 'gh' -Arguments @('auth', 'switch', '--hostname', 'github.com', '--user', $script:ExpectedGhUser)
  if ($sw.ExitCode -ne 0) {
    throw "Unable to switch gh to $($script:ExpectedGhUser). Run 'gh auth login' for $($script:ExpectedGhUser) and retry."
  }
  $check = Invoke-NativeCapture -Command 'gh' -Arguments @('api', 'user', '--jq', '.login')
  if ($check.ExitCode -ne 0 -or $check.Stdout.Count -eq 0 -or ($check.Stdout[0]).Trim() -ne $script:ExpectedGhUser) {
    throw "gh account verification failed after switching. Expected $($script:ExpectedGhUser)."
  }
}

function Get-LocalConfigDrift {
  $drift = @()
  foreach ($entry in $script:LocalGitConfig) {
    $res = Invoke-NativeCapture -Command 'git' -Arguments @('config', '--local', '--get', $entry.Key)
    $actual = ''
    if ($res.ExitCode -eq 0 -and $res.Output.Count -gt 0) {
      $actual = ($res.Output[0]).Trim()
    }
    if ($actual -ne $entry.Value) {
      $drift += "$($entry.Key): expected '$($entry.Value)', got '$actual'"
    }
  }
  return $drift
}

function Invoke-ConfigureLocal {
  $root = Get-RepoRoot
  Push-Location -LiteralPath $root
  try {
    foreach ($entry in $script:LocalGitConfig) {
      Invoke-Native -Command 'git' -Arguments @('config', '--local', $entry.Key, $entry.Value) -FailureMessage "Failed setting $($entry.Key)"
    }
    $drift = @(Get-LocalConfigDrift)
    if ($drift.Count -gt 0) {
      throw "Local git config verification failed: $($drift -join '; ')"
    }
    Write-Output 'Repo-local Git configuration applied and verified:'
    foreach ($entry in $script:LocalGitConfig) {
      Write-Output "  $($entry.Key)=$($entry.Value)"
    }
  } finally {
    Pop-Location
  }
}

function Invoke-Preflight {
  $root = Get-RepoRoot
  Push-Location -LiteralPath $root
  try {
    Ensure-GhAccount
    Write-Output "gh account: $($script:ExpectedGhUser) (verified)"

    $drift = @(Get-LocalConfigDrift)
    if ($drift.Count -gt 0) {
      Write-Warning 'Repo-local Git config drift detected. Run -Action configure-local to fix:'
      foreach ($item in $drift) {
        Write-Warning "  $item"
      }
    } else {
      Write-Output 'Repo-local Git config: OK (all 15 hardened settings match)'
    }

    Invoke-Native -Command 'git' -Arguments @('fetch', 'origin', '--prune') -FailureMessage 'git fetch origin --prune failed'

    $curBranchRes = Invoke-NativeCapture -Command 'git' -Arguments @('branch', '--show-current')
    $curBranch = if ($curBranchRes.Output.Count -gt 0 -and ($curBranchRes.Output[0]).Trim() -ne '') {
      ($curBranchRes.Output[0]).Trim()
    } else {
      '(detached HEAD)'
    }
    Write-Output "Current branch: $curBranch"

    $statusRes = Invoke-NativeCapture -Command 'git' -Arguments @('status', '--short')
    if ($statusRes.Output.Count -eq 0) {
      Write-Output 'Working tree: clean'
    } else {
      Write-Output 'Working tree: DIRTY'
      foreach ($line in $statusRes.Output) {
        Write-Output "  $line"
      }
    }

    $countsRes = Invoke-NativeCapture -Command 'git' -Arguments @('rev-list', '--left-right', '--count', 'origin/main...HEAD')
    if ($countsRes.ExitCode -eq 0 -and $countsRes.Output.Count -gt 0) {
      $parts = ($countsRes.Output[0]).Trim() -split '\s+'
      if ($parts.Count -ge 2) {
        Write-Output "Relative to origin/main: behind $($parts[0]), ahead $($parts[1])"
      }
    }

    Write-Output 'Worktrees:'
    $wtRes = Invoke-NativeCapture -Command 'git' -Arguments @('worktree', 'list')
    foreach ($line in $wtRes.Output) {
      Write-Output "  $line"
    }
  } finally {
    Pop-Location
  }
}

function Invoke-Start {
  if ([string]::IsNullOrWhiteSpace($Branch)) {
    throw 'Specify -Branch <type/slug> (for example: feat/my-change).'
  }
  $cleanBranch = $Branch.Trim()
  if ($cleanBranch -eq 'main' -or $cleanBranch -eq 'refs/heads/main' -or $cleanBranch -eq 'origin/main') {
    throw "Refusing to use protected live branch name '$cleanBranch'. Choose a feature branch name."
  }

  $root = Get-RepoRoot
  Push-Location -LiteralPath $root
  try {
    Ensure-GhAccount
    Invoke-Native -Command 'git' -Arguments @('fetch', 'origin', '--prune') -FailureMessage 'git fetch origin --prune failed'

    $existsRes = Invoke-NativeCapture -Command 'git' -Arguments @('show-ref', '--verify', '--quiet', "refs/heads/$cleanBranch")
    if ($existsRes.ExitCode -eq 0) {
      throw "Local branch '$cleanBranch' already exists. Choose a new name or switch to it manually."
    }

    if ($Worktree) {
      $primaryRoot = Get-PrimaryWorktreePath
      $parentDir = Split-Path -Parent $primaryRoot
      $repoLeaf = Split-Path -Leaf $primaryRoot
      $safeName = $cleanBranch -replace '[^A-Za-z0-9._-]', '-'
      $wtPath = Join-Path $parentDir "$repoLeaf-wt-$safeName"
      Invoke-Native -Command 'git' -Arguments @('worktree', 'add', '--no-track', '-b', $cleanBranch, $wtPath, 'origin/main') -FailureMessage "Failed to create worktree at $wtPath"
      Write-Output "Created isolated worktree: $wtPath"
      Write-Output "Branch: $cleanBranch (from origin/main)"
      Write-Output 'Next steps:'
      Write-Output "  1. Set working directory to: $wtPath"
      Write-Output '  2. Run npm ci inside the worktree if building, formatting, or testing there.'
      Write-Output "  3. After shipping and merging, clean up with: git worktree remove `"$wtPath`""
      return
    }

    $statusRes = Invoke-NativeCapture -Command 'git' -Arguments @('status', '--porcelain')
    if ($statusRes.Output.Count -gt 0) {
      throw "Working tree is dirty. Re-run with -Worktree to isolate this conversation without touching uncommitted work."
    }
    $curBranchRes = Invoke-NativeCapture -Command 'git' -Arguments @('branch', '--show-current')
    $curBranch = if ($curBranchRes.Output.Count -gt 0) { ($curBranchRes.Output[0]).Trim() } else { '' }
    if ($curBranch -ne 'main') {
      throw "Current checkout is on '$curBranch' (not 'main'). Re-run with -Worktree so you do not disturb another conversation's branch."
    }

    Invoke-Native -Command 'git' -Arguments @('pull', '--ff-only', 'origin', 'main') -FailureMessage 'Cannot fast-forward local main to origin/main'
    Invoke-Native -Command 'git' -Arguments @('checkout', '--no-track', '-b', $cleanBranch, 'origin/main') -FailureMessage "Failed creating branch '$cleanBranch'"
    Write-Output "Ready on new branch '$cleanBranch' (from latest origin/main)."
  } finally {
    Pop-Location
  }
}

function Invoke-VerifyLocal {
  $root = Get-RepoRoot
  Push-Location -LiteralPath $root
  try {
    Write-Output '=== npm run check ==='
    Invoke-Native -Command 'npm' -Arguments @('run', 'check') -FailureMessage 'npm run check failed'

    Write-Output '=== npm run build ==='
    Invoke-Native -Command 'npm' -Arguments @('run', 'build') -FailureMessage 'npm run build failed'

    Write-Output '=== npm run release:check -- --built ==='
    Invoke-Native -Command 'npm' -Arguments @('run', 'release:check', '--', '--built') -FailureMessage 'npm run release:check -- --built failed'

    Write-Output 'Local quality gate passed.'
  } finally {
    Pop-Location
  }
}

function Invoke-Ship {
  $root = Get-RepoRoot
  Push-Location -LiteralPath $root
  try {
    Ensure-GhAccount

    $curBranchRes = Invoke-NativeCapture -Command 'git' -Arguments @('branch', '--show-current')
    $curBranch = if ($curBranchRes.Output.Count -gt 0) { ($curBranchRes.Output[0]).Trim() } else { '' }
    if ($curBranch -eq '') {
      throw 'Cannot ship from a detached HEAD. Checkout a feature branch first.'
    }
    if ($curBranch -eq 'main') {
      throw "Refusing to ship directly from 'main'. Work on a feature branch and open a PR."
    }

    $statusRes = Invoke-NativeCapture -Command 'git' -Arguments @('status', '--porcelain')
    if ($statusRes.Output.Count -gt 0) {
      throw 'Working tree has uncommitted changes. Commit or stash them before shipping.'
    }

    Write-Output "Pushing branch '$curBranch' to origin..."
    Invoke-Native -Command 'git' -Arguments @('push', '-u', 'origin', 'HEAD') -FailureMessage "git push failed for '$curBranch'"

    $prUrl = ''
    $prNum = ''
    $prView = Invoke-NativeCapture -Command 'gh' -Arguments @('pr', 'view', '--json', 'number,url,state')
    if ($prView.ExitCode -eq 0 -and $prView.Stdout.Count -gt 0) {
      $existingPr = ($prView.Stdout -join "`n") | ConvertFrom-Json
      if ($existingPr.state -eq 'OPEN') {
        $prNum = [string]$existingPr.number
        $prUrl = [string]$existingPr.url
        Write-Output "Reusing open PR #$prNum ($prUrl)."
      }
    }

    if ($prNum -eq '') {
      if ([string]::IsNullOrWhiteSpace($Title)) {
        throw 'No open PR exists for this branch. Provide -Title "<PR title>" to create one.'
      }
      Write-Output "Creating pull request targeting main..."
      $createArgs = @('pr', 'create', '--base', 'main', '--title', $Title, '--body', $Body)
      $created = Invoke-NativeCapture -Command 'gh' -Arguments $createArgs
      if ($created.ExitCode -ne 0) {
        throw "gh pr create failed: $($created.Output -join "`n")"
      }
      $prViewAfter = Invoke-NativeCapture -Command 'gh' -Arguments @('pr', 'view', '--json', 'number,url,state')
      if ($prViewAfter.ExitCode -ne 0) {
        throw "Unable to read created PR details: $($prViewAfter.Output -join "`n")"
      }
      $newPr = ($prViewAfter.Stdout -join "`n") | ConvertFrom-Json
      $prNum = [string]$newPr.number
      $prUrl = [string]$newPr.url
      Write-Output "Created PR #$prNum ($prUrl)."
    }

    if ($Watch -or $Merge) {
      Write-Output "Waiting for CI checks to register on PR #$prNum..."
      $registered = $false
      $deadline = (Get-Date).AddSeconds(90)
      while ((Get-Date) -lt $deadline) {
        $checksRes = Invoke-NativeCapture -Command 'gh' -Arguments @('pr', 'checks', $prNum, '--json', 'name,state')
        if ($checksRes.Stdout.Count -gt 0) {
          try {
            $rawJson = ($checksRes.Stdout -join "`n").Trim()
            if ($rawJson.StartsWith('[')) {
              $parsedChecks = $rawJson | ConvertFrom-Json
              $checks = @($parsedChecks)
              if ($checks.Count -gt 0) {
                $registered = $true
                break
              }
            }
          } catch {
            # Still registering checks; retry shortly.
          }
        }
        Start-Sleep -Seconds 5
      }
      if (-not $registered) {
        throw "No CI checks registered on PR #$prNum within 90 seconds."
      }

      Write-Output "Watching CI checks on PR #$prNum..."
      Invoke-Native -Command 'gh' -Arguments @('pr', 'checks', $prNum, '--watch') -FailureMessage "PR #$prNum checks failed"
    }

    if ($Merge) {
      $isLinked = Test-IsLinkedWorktree
      Write-Output "Merging PR #$prNum into main..."
      if ($isLinked) {
        Invoke-Native -Command 'gh' -Arguments @('pr', 'merge', $prNum, '--merge') -FailureMessage "gh pr merge failed for PR #$prNum"
        Invoke-Native -Command 'git' -Arguments @('fetch', 'origin', '--prune') -FailureMessage 'git fetch origin --prune failed'
        $primaryRoot = Get-PrimaryWorktreePath
        Write-Output "Merged PR #$prNum from linked worktree."
        Write-Output 'Run these commands from the primary checkout to clean up:'
        Write-Output "  git -C `"$primaryRoot`" pull --ff-only origin main"
        Write-Output "  git -C `"$primaryRoot`" worktree remove `"$root`""
        Write-Output "  git -C `"$primaryRoot`" branch -d $curBranch"
      } else {
        Invoke-Native -Command 'gh' -Arguments @('pr', 'merge', $prNum, '--merge', '--delete-branch') -FailureMessage "gh pr merge failed for PR #$prNum"
        $onBranch = (Invoke-NativeCapture -Command 'git' -Arguments @('branch', '--show-current')).Output
        $curAfter = if ($onBranch.Count -gt 0) { ($onBranch[0]).Trim() } else { '' }
        if ($curAfter -ne 'main') {
          Invoke-Native -Command 'git' -Arguments @('checkout', 'main') -FailureMessage 'Failed switching back to main'
        }
        Invoke-Native -Command 'git' -Arguments @('fetch', 'origin', '--prune') -FailureMessage 'git fetch origin --prune failed'
        Invoke-Native -Command 'git' -Arguments @('pull', '--ff-only', 'origin', 'main') -FailureMessage 'Failed fast-forwarding local main'
        $refCheck = Invoke-NativeCapture -Command 'git' -Arguments @('show-ref', '--verify', '--quiet', "refs/heads/$curBranch")
        if ($refCheck.ExitCode -eq 0) {
          Invoke-Native -Command 'git' -Arguments @('branch', '-d', $curBranch) -FailureMessage "Failed deleting merged local branch '$curBranch'"
        }
        $mainSha = (Invoke-NativeCapture -Command 'git' -Arguments @('rev-parse', 'HEAD')).Output[0].Trim()
        Write-Output "Merged PR #$prNum. Local main synced to $mainSha."
      }
      Write-Output 'Next step: verify live deployments with -Action verify-live -Wait'
    }
  } finally {
    Pop-Location
  }
}

function Find-WorkflowRunForCommit {
  param(
    [Parameter(Mandatory = $true)][string]$WorkflowFile,
    [Parameter(Mandatory = $true)][string]$CommitSha
  )
  $res = Invoke-NativeCapture -Command 'gh' -Arguments @(
    'run', 'list',
    '--repo', $script:RepoSlug,
    '--workflow', $WorkflowFile,
    '--branch', 'main',
    '--limit', '15',
    '--json', 'databaseId,headSha,status,conclusion,url,name'
  )
  if ($res.ExitCode -ne 0 -or $res.Stdout.Count -eq 0) {
    return $null
  }
  $raw = ($res.Stdout -join "`n").Trim()
  if ($raw -eq '' -or -not $raw.StartsWith('[')) {
    return $null
  }
  $parsedRuns = $raw | ConvertFrom-Json
  $runs = @($parsedRuns)
  foreach ($run in $runs) {
    if ($run.headSha -eq $CommitSha) {
      return $run
    }
  }
  return $null
}

function Invoke-VerifyLive {
  $root = Get-RepoRoot
  Push-Location -LiteralPath $root
  try {
    Ensure-GhAccount
    Invoke-Native -Command 'git' -Arguments @('fetch', 'origin', '--prune') -FailureMessage 'git fetch origin --prune failed'

    $targetCommit = $Commit.Trim()
    if ($targetCommit -eq '') {
      $shaRes = Invoke-NativeCapture -Command 'git' -Arguments @('rev-parse', 'origin/main')
      if ($shaRes.ExitCode -ne 0 -or $shaRes.Output.Count -eq 0) {
        throw 'Unable to resolve origin/main.'
      }
      $targetCommit = ($shaRes.Output[0]).Trim()
    }
    Write-Output "Verifying live deployments for main commit: $targetCommit"

    $workflows = @(
      @{ Label = 'CI (Pages publish + live E2E)'; File = 'ci.yml' },
      @{ Label = 'Match server (Cloud Run)'; File = 'match-server.yml' }
    )

    $foundRuns = @{}
    $regDeadline = (Get-Date).AddSeconds(120)
    foreach ($wf in $workflows) {
      $run = Find-WorkflowRunForCommit -WorkflowFile $wf.File -CommitSha $targetCommit
      while ($null -eq $run -and $Wait -and (Get-Date) -lt $regDeadline) {
        Start-Sleep -Seconds 5
        $run = Find-WorkflowRunForCommit -WorkflowFile $wf.File -CommitSha $targetCommit
      }
      if ($null -eq $run) {
        throw "Could not find a $($wf.File) workflow run on main for commit $targetCommit."
      }
      $foundRuns[$wf.File] = $run
      Write-Output "Found $($wf.Label): run $($run.databaseId) ($($run.status)) - $($run.url)"
    }

    foreach ($wf in $workflows) {
      $run = $foundRuns[$wf.File]
      if ($Wait -and $run.status -ne 'completed') {
        Write-Output "Watching $($wf.Label) run $($run.databaseId)..."
        Invoke-Native -Command 'gh' -Arguments @('run', 'watch', [string]$run.databaseId, '--repo', $script:RepoSlug, '--exit-status') -FailureMessage "$($wf.Label) run $($run.databaseId) failed"
      }
      $viewRes = Invoke-NativeCapture -Command 'gh' -Arguments @('run', 'view', [string]$run.databaseId, '--repo', $script:RepoSlug, '--json', 'status,conclusion,url,headSha')
      if ($viewRes.ExitCode -ne 0) {
        throw "Unable to query $($wf.Label) run $($run.databaseId)."
      }
      $final = ($viewRes.Stdout -join "`n") | ConvertFrom-Json
      if ($final.status -ne 'completed' -or $final.conclusion -ne 'success') {
        throw "$($wf.Label) run $($run.databaseId) is $($final.status)/$($final.conclusion) ($($final.url))."
      }
      Write-Output "OK: $($wf.Label) succeeded - $($final.url)"
    }

    Write-Output "Checking live GitHub Pages version stamp at $($script:PagesUrl)version.json..."
    $stampDeadline = (Get-Date).AddMinutes(5)
    $matched = $false
    $lastSeen = 'none'
    while ($true) {
      $unixMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
      $versionUrl = "$($script:PagesUrl)version.json?fresh=$unixMs"
      try {
        $stamp = Invoke-RestMethod -Uri $versionUrl -Headers @{ 'Cache-Control' = 'no-cache' } -TimeoutSec 15
        if ($null -ne $stamp -and $stamp.PSObject.Properties['commit']) {
          $lastSeen = [string]$stamp.commit
          if ($lastSeen -eq $targetCommit) {
            $versionText = if ($stamp.PSObject.Properties['version']) { [string]$stamp.version } else { 'unknown' }
            Write-Output "OK: Live Pages serves commit $lastSeen (version $versionText)."
            $matched = $true
            break
          }
        } else {
          $lastSeen = 'missing commit field'
        }
      } catch {
        $lastSeen = $_.Exception.Message
      }
      if (-not $Wait -or (Get-Date) -ge $stampDeadline) {
        break
      }
      Start-Sleep -Seconds 10
    }

    if (-not $matched) {
      throw "Live Pages version.json does not serve $targetCommit (last seen: $lastSeen)."
    }

    Write-Output "Live verification passed for $($script:PagesUrl) at commit $targetCommit."
  } finally {
    Pop-Location
  }
}

switch ($Action) {
  'configure-local' { Invoke-ConfigureLocal }
  'preflight' { Invoke-Preflight }
  'start' { Invoke-Start }
  'verify-local' { Invoke-VerifyLocal }
  'ship' { Invoke-Ship }
  'verify-live' { Invoke-VerifyLive }
}
