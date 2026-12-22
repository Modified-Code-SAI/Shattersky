# Shattersky

A public, browser-based 3D base-building and raiding game for 1 to 4 players.
This file holds the rules every separate conversation must follow when working
in this repository.

## Repository & Live Architecture

- **Repository:** `https://github.com/Modified-Code-SAI/Shattersky` (public).
- **Single live branch:** `main`. There is no separate `live` branch.
- Merging a pull request into `main` automatically triggers:
  1. **Client live deploy** via `.github/workflows/ci.yml` (`CI`): runs checks,
     4 Playwright E2E shards, match server container test, publishes to GitHub
     Pages at `https://modified-code-sai.github.io/Shattersky/`, and runs 4 live
     E2E verification shards against the published URL.
  2. **Match server live deploy**: Google Cloud Run automatically rebuilds the
     root `Dockerfile` from `main`, verified by
     `.github/workflows/match-server.yml` (`Match server`).
  3. **Database rules check**: `.github/workflows/rules.yml` (`Database rules`)
     runs when `firestore.rules`, `firebase.json`, `apps/client/src/account/**`,
     `apps/client/package.json`, `package-lock.json`, or `rules.yml` changes.
     Whenever `firestore.rules` changes, remind the owner in plain words to
     publish the updated rules to Firebase project `shattersky-5e4a6` (see
     `docs/accounts.md`).

## Toolchain (`npm`, not `pnpm`)

This repository uses **npm workspaces** with `package-lock.json` and Node
`>=22.18.0`. Always use `npm`, even where older docs still mention `pnpm`.

| Command                              | Purpose                                              |
| ------------------------------------ | ---------------------------------------------------- |
| `npm ci`                             | Clean install matching `package-lock.json`           |
| `npm run dev`                        | Run client dev server (`http://localhost:5173`)      |
| `npm run check`                      | Type check, lint, format check, and unit tests       |
| `npm run format`                     | Auto-format files with Prettier (LF line endings)    |
| `npm run build`                      | Build client into `apps/client/dist`                 |
| `npm run release:check -- --built`   | Licences, privacy/secrets, and bundle size gate      |
| `npm run raid`                       | Headless raid smoke run                              |
| `npm run soak -- --raids 100`        | Determinism soak (matches CI)                        |
| `npm run soak:live -- --matches 100` | Live match server soak (matches CI)                  |
| `npm run test:e2e`                   | Playwright browser tests (run `npm run build` first) |
| `npm run server:check`               | Verify a running match server over WebSockets        |
| `npm run rules`                      | Test `firestore.rules` on the Firebase emulator      |

## Monorepo Layout & Engineering Invariants

| Folder              | Contents                                                  |
| ------------------- | --------------------------------------------------------- |
| `packages/sim`      | Deterministic fixed-point simulation (no graphics or net) |
| `packages/data`     | Units, buildings, and powers as validated data            |
| `packages/protocol` | Commands, readable state, events, and network messages    |
| `apps/client`       | three.js renderer, Preact UI, audio, input, and E2E tests |
| `apps/server`       | Authoritative WebSocket match server (Cloud Run)          |
| `tools/assets`      | 3D asset pipeline scripts                                 |
| `tools/balance`     | Headless raid runner and balance bots                     |
| `tools/quality`     | Soak, performance, visual, and release checks             |
| `docs/`             | Design docs, interfaces, testing, release, licence log    |

- **Public-repo privacy gate:** Never commit or leave untracked non-ignored
  files containing personal email addresses, local user folder paths, keys,
  tokens, or secrets. `npm run release:check` scans tracked and untracked
  non-ignored files and fails CI on findings.
- **No Git LFS:** Never run `git lfs track`; GitHub Pages cannot serve LFS
  pointer files. Keep commits plain Git objects (`http.postBuffer` is raised
  repo-locally for large `.glb`/`.ktx2` assets).
- **Licence log:** Every asset added under `apps/client/public/` or
  `apps/client/src/` must be recorded in `docs/licences.md` in the same pull
  request.
- **TypeScript & determinism:** Use strict erasable TypeScript (no enums,
  namespaces, or constructor parameter properties), end relative imports in
  `.ts` or `.tsx`, import across packages by `@shattersky/*`, and keep
  `packages/sim` deterministic (no `Date`, `Math.random`, or unsafe trig/float
  functions).

## Mandatory Multi-Conversation Git & Live Workflow

Read `.agents/skills/shattersky-git-live/SKILL.md` for full procedures and
recovery playbooks. Use the bundled Windows PowerShell 5.1 helper
`.agents/skills/shattersky-git-live/scripts/git-live.ps1` (or the equivalent
raw `git`/`gh` commands documented in the skill):

1. **Preflight first:** Always run
   `powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/shattersky-git-live/scripts/git-live.ps1 -Action preflight`.
   It enforces `GIT_TERMINAL_PROMPT=0`, checks/switches `gh` to
   `Modified-Code-SAI`, checks repo-local `.git/config`, fetches
   `origin --prune`, and reports working-tree/branch/worktree state.
2. **Isolate concurrent conversations:** Never overwrite uncommitted changes
   or commit onto another conversation's branch. If the main checkout is dirty,
   not on `main`, or another conversation is active, create an isolated sibling
   worktree off `origin/main` using `-Action start -Branch <type/slug> -Worktree`
   and remove it after merging.
3. **Never push directly to `main`:** Always work on a short-lived branch
   (`feat/<slug>`, `fix/<slug>`, `chore/<slug>`, `art/<slug>`).
4. **Verify locally before pushing:** Run `-Action verify-local`
   (`npm run check`, `npm run build`, `npm run release:check -- --built`). Run
   `npm run format` first if formatting drifts.
5. **Ship through PR + CI + merge:** Run `-Action ship -Title "..." -Body "..." -Watch -Merge`
   to push, open/reuse a pull request targeting `main`, wait for PR CI checks
   (`Check`, `Browser tests`, `Match server container`), merge with
   `--merge --delete-branch`, and fast-forward local `main`.
6. **Verify live after merging:** Run `-Action verify-live -Wait` to confirm
   `CI` (including `Publish to GitHub Pages` and `Check the published game`) and
   `Match server` both succeeded for the exact merged commit SHA and that
   `https://modified-code-sai.github.io/Shattersky/version.json` serves it.
