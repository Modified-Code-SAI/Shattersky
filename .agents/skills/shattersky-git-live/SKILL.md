---
name: shattersky-git-live
description: >-
  Standardized multi-conversation Git, Pull Request, worktree isolation, and
  live deployment verification workflow for Shattersky. Use whenever pulling,
  branching, committing, resolving conflicts, opening or merging pull requests
  to main, or verifying GitHub Pages and Cloud Run live deployments.
---

# Shattersky Git & Live Deployment Workflow

`main` is the single live branch for `Modified-Code-SAI/Shattersky`. Every merge
to `main` publishes the client to GitHub Pages
(`https://modified-code-sai.github.io/Shattersky/`) via
`.github/workflows/ci.yml` and triggers Google Cloud Run to rebuild the live
match server (verified by `.github/workflows/match-server.yml`).

Use `npm` (not `pnpm`). In Windows PowerShell 5.1, chain commands with `;` and
check `$LASTEXITCODE` instead of `&&` or `||`.

## Quick Command Reference (`scripts/git-live.ps1`)

Run from the repository root (or any linked worktree of the repo):

```powershell
# 1. Fresh clone setup: apply all hardened repo-local .git/config settings
powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/shattersky-git-live/scripts/git-live.ps1 -Action configure-local

# 2. Start every conversation: verify gh auth, local config, fetch --prune, status & worktrees
powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/shattersky-git-live/scripts/git-live.ps1 -Action preflight

# 3. Start a branch off origin/main (clean main checkout)
powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/shattersky-git-live/scripts/git-live.ps1 -Action start -Branch feat/my-change

# 3b. Start an isolated sibling worktree (when main checkout is busy, dirty, or parallel)
powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/shattersky-git-live/scripts/git-live.ps1 -Action start -Branch feat/my-change -Worktree

# 4. Run full local quality gate before pushing
powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/shattersky-git-live/scripts/git-live.ps1 -Action verify-local

# 5. Push, open/reuse PR to main, wait for CI, merge, delete branch, sync main
powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/shattersky-git-live/scripts/git-live.ps1 -Action ship -Title "feat: summary" -Body "Details" -Watch -Merge

# 6. Confirm live GitHub Pages + Cloud Run match server match origin/main
powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/shattersky-git-live/scripts/git-live.ps1 -Action verify-live -Wait
```

## Equivalent Manual Commands (PowerShell 5.1 Safe)

```powershell
$env:GIT_TERMINAL_PROMPT = "0"
gh auth status
git fetch origin --prune
git status --short
git pull --ff-only origin main
git checkout --no-track -b feat/my-change origin/main

# Local checks before push
npm run check
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run release:check -- --built
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# Push and open PR
git push -u origin HEAD
gh pr create --base main --title "feat: summary" --body "Details"
gh pr checks --watch
gh pr merge --merge --delete-branch

# Sync local main
git checkout main
git fetch origin --prune
git pull --ff-only origin main
```

## Parallel Conversation Worktree Lifecycle

Always use a linked `git worktree` when another conversation may be editing the
main folder, when `git status --short` is non-empty, or when the main folder is
checked out on a different feature branch:

1. Create sibling worktree off `origin/main`:
   `git-live.ps1 -Action start -Branch feat/my-change -Worktree`
   This creates `../<repo>-wt-feat-my-change` without touching the main folder.
2. Work inside that worktree directory. Run `npm ci` inside the worktree if you
   need to build, lint, format, or run tests there.
3. Run `-Action verify-local` and `-Action ship -Watch -Merge` from inside the
   worktree. When run from a linked worktree, `ship -Merge` merges via GitHub
   and prints exact cleanup commands instead of trying to check out `main`
   (which is already checked out in the primary folder).
4. After merging, return to the primary checkout and clean up:
   ```powershell
   git worktree remove ../Shattersky-wt-feat-my-change
   git branch -d feat/my-change
   git worktree prune
   git pull --ff-only origin main
   ```

## Updating a Stale PR Branch & Resolving Conflicts

Repo-local `merge.conflictStyle=zdiff3` shows base, ours, and theirs sections,
and `rerere.enabled=true` remembers prior conflict resolutions.

```powershell
$env:GIT_TERMINAL_PROMPT = "0"
git fetch origin --prune
git merge origin/main
# Resolve any conflict markers (<<<<<<< / ||||||| / ======= / >>>>>>>)
# Run npm run format; npm run check; npm run build; npm run release:check -- --built
git add -A
git commit
git push
```

If there are no local conflicts and you only need GitHub to sync the PR branch:

```powershell
gh pr update-branch
```

## Live Deployment Verification Checklist

After merging a PR to `main`, confirm every item below (automated by
`-Action verify-live -Wait`):

1. **`CI` workflow (`.github/workflows/ci.yml`) on `main`** for the exact
   merged commit SHA succeeded — including `Check`, `Browser tests (1..4/4)`,
   `Match server container`, `Publish to GitHub Pages`, and
   `Check the published game (1..4/4)`.
2. **Live client build stamp:**
   `https://modified-code-sai.github.io/Shattersky/version.json?fresh=<timestamp>`
   returns JSON whose `commit` equals the merged `main` commit SHA.
3. **`Match server` workflow (`.github/workflows/match-server.yml`) on `main`**
   for the exact merged commit SHA succeeded against Google Cloud Run.
4. **Firebase rules (only if `firestore.rules` changed):** Confirm
   `Database rules` (`.github/workflows/rules.yml`) passed, and remind the owner
   in plain words to paste and publish the updated `firestore.rules` in Firebase
   project `shattersky-5e4a6` (Firestore Database -> Rules -> Publish).

## Recovery Playbooks

- **Wrong active GitHub account:**
  Multiple GitHub accounts may be stored in Windows Credential Manager. Run
  `gh auth switch --hostname github.com --user Modified-Code-SAI`, then re-run
  `-Action preflight`.
- **Fresh clone missing hardened settings:**
  Run `-Action configure-local` to reapply `user.name`, noreply `user.email`,
  `credential.https://github.com.username`, LF line endings, `core.longpaths`,
  `fetch.prune`, `push.autoSetupRemote`, `pull.ff=only`, `zdiff3`, `rerere`, and
  `http.postBuffer`.
- **Diverged local `main` (`pull.ff=only` rejects pull):**
  Never blindly merge into `main`. Inspect `git log --oneline origin/main..main`
  and `git status --short`. Rescue any local commits onto a new branch
  (`git branch backup/local-main`), then reset `main` cleanly to `origin/main`
  (`git reset --hard origin/main`) only after confirming nothing uncommitted
  will be lost.
- **CRLF or Prettier formatting failure:**
  Run `npm run format`, confirm `git diff` only shows expected LF formatting,
  and re-run `npm run format:check`.
- **`release:check` privacy or licence failure:**
  Remove any personal email, local user path, or secret from tracked and
  untracked non-ignored files (note: if a secret was ever pushed, rotate it
  immediately because the repo is public). If an asset is flagged, add its row
  in backticks to `docs/licences.md`.
- **GitHub Pages CDN caching lag:**
  The live `version.json` endpoint may briefly return the previous commit after
  deployment. Pass `-Wait` to `-Action verify-live`, which busts caches with a
  timestamp query parameter and retries for up to 5 minutes.
