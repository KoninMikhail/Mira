---
phase: 03-llm-workspace
plan: "04"
subsystem: infra
tags: [git, workspace, checkout, rules]

requires:
  - phase: 03-01
    provides: WorkspaceError and secretFromEnv, which this plan's preconditions check
provides:
  - SHA-pinned read-only GitWorkspaceProvider behind WorkspaceProvider
  - Allowlisted git child env with the token only in GIT_CONFIG_VALUE_0
  - readRepoRules port of the legacy rules tail
affects: [03-05, worker-runtime]

tech-stack:
  added: []
  patterns:
    - "Git credentials travel only in GIT_CONFIG_VALUE_0 of an allowlisted child env"
    - "Checkout failures delete the partial directory before the error propagates"
    - "A blobless mirror worktree is a promisor remote plus objects/info/alternates"

key-files:
  created:
    - src/adapters/workspace/git/git-env.ts
    - src/adapters/workspace/git/workspace-dir.ts
    - src/adapters/workspace/git/repo-rules.ts
    - src/adapters/workspace/git/git-workspace.ts
    - src/adapters/workspace/git/index.ts
  modified: []

key-decisions:
  - "The git token is a Basic header in GIT_CONFIG_VALUE_0; argv, the remote URL, and .git/config stay clean"
  - "gcWorkspaces removes only stale names that start with mira-work-"
  - "A blobless mirror worktree gets a promisor remote so checkout can fetch missing blobs"

patterns-established:
  - "Pattern: workspace adapters import contracts and worker ports only"
  - "Pattern: missing values use one isPresent predicate (value !== undefined)"

requirements-completed: [WS-01]

duration: 22min
completed: 2026-12-16
---

# Phase 3 Plan 04: Git Workspace Summary

**SHA-pinned read-only git workspace with an allowlisted child env, the legacy rules tail, and a local bare-repo checkout**

## Performance

- **Duration:** 22 min
- **Started:** 2026-12-16T02:48:00Z
- **Completed:** 2026-12-16T03:10:00Z
- **Tasks:** 4 (Task 0 was a precondition gate and produced no commit)
- **Files modified:** 10

## Accomplishments

- `GitWorkspaceProvider` checks out `diffRefs.headSha` detached and diffs `baseSha..headSha`.
- Git children receive only `GIT_ENV_ALLOWLIST` plus git control variables. The token is `Authorization: Basic …` in `GIT_CONFIG_VALUE_0`.
- `readRepoRules` ports the legacy rules tail: `AGENTS.md`, sorted `.cursor/rules`, realpath containment, and the 48 KiB `\ntruncated` marker.
- A local `file://` bare repository proves fresh and mirror checkout, the diff, and `dispose()`.

## Task Commits

Each task was committed atomically:

1. **Task 1: Git env and workspace naming** - `a48c602` (feat)
2. **Task 2: Repository rules reader** - `e4ec36f` (feat)
3. **Task 3: GitWorkspaceProvider with a fake GitRunner** - `7a2718d` (feat)
4. **Task 4: Real git test against a local bare repository** - `97b4829` (test)

**Plan metadata:** pending docs commit for this summary.

## Files Created/Modified

- `src/adapters/workspace/git/git-env.ts` - `GIT_ENV_ALLOWLIST` and `gitEnv`
- `src/adapters/workspace/git/git-env.test.ts` - allowlist, header, and undefined-key cases
- `src/adapters/workspace/git/workspace-dir.ts` - `buildWorkspaceDirName`, `mirrorKey`, prefixed `gcWorkspaces`
- `src/adapters/workspace/git/workspace-dir.test.ts` - naming, mirror key, and TTL cases
- `src/adapters/workspace/git/repo-rules.ts` - `readRepoRules` and `RULES_BUDGET`
- `src/adapters/workspace/git/repo-rules.test.ts` - rules order, dotenv skip, symlink, truncation
- `src/adapters/workspace/git/git-workspace.ts` - `GitWorkspaceProvider` and the default `git` spawn
- `src/adapters/workspace/git/git-workspace.test.ts` - scripted argv, secrets, cleanup, sweep
- `src/adapters/workspace/git/git-workspace.real.test.ts` - fresh and mirror checkout against a local bare repo
- `src/adapters/workspace/git/index.ts` - public exports from INTERFACES.md §6.3

## Decisions Made

- `gitEnv` takes the username as an argument. The literal `oauth2:` is not hardcoded in that module; tests pass `oauth2`.
- `gcWorkspaces` skips names that do not start with `mira-work-`. The TTL case uses prefixed names. A separate case keeps an old `other-dir`.
- `objects/info` is created before writing `alternates`, because `git init` does not always create that directory.
- Missing-value checks in new code use one `isPresent` helper (`value !== undefined`).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Skip every `.env*` rules file, not only `.env`**

- **Found during:** Task 2 (Repository rules reader)
- **Issue:** Legacy `walkRules` / `readInside` skip only the exact basename `.env`. The plan's test and the spec's `.env*` also require `.env.local` to be omitted.
- **Fix:** `isEnvFileName` treats a name that starts with `.env` as skipped, in both the walk and `readInside`.
- **Files modified:** `src/adapters/workspace/git/repo-rules.ts`
- **Verification:** `readRepoRules skips .env and .env.local under cursor rules`
- **Committed in:** `e4ec36f` (Task 2)

**2. [Rule 1 - Bug] Blobless mirror checkout left the worktree without blobs**

- **Found during:** Task 4 (Real git test)
- **Issue:** `git fetch --filter=blob:none` into the bare mirror plus `objects/info/alternates` does not put blobs in the worktree. `git checkout` exited 0 and `a.txt` was missing (`status` showed `D a.txt`).
- **Fix:** After `git init` of the worktree, add `origin` as a promisor remote (`remote.origin.promisor=true`, `partialclonefilter=blob:none`) before `cat-file` and `checkout`. The URL is `repo.httpUrl` with no token. Fake argv expectations include those three commands. An existing bare mirror is still not re-inited and its remote is not added again; the worktree promisor remote is.
- **Files modified:** `src/adapters/workspace/git/git-workspace.ts`, `src/adapters/workspace/git/git-workspace.test.ts`
- **Verification:** `mirror checkout against a local bare repository` reads `a.txt` as `two`; fake mirror argv test updated
- **Committed in:** `97b4829` (Task 4)

---

**Total deviations:** 2 auto-fixed (1 missing critical, 1 bug)
**Impact on plan:** Both keep the checkout correct. The promisor remote is three extra git commands on the worktree only. No new dependencies.

## Issues Encountered

- `return undefined` at the end of `readInside` tripped `no-useless-return`. The catch is empty and unreadable files stay omitted.
- Plan verification `rg oauth2: src/adapters/workspace` also matches the legacy redact regex in `git-workspace.ts` (`(oauth2:)[^@\s/]+(@)`), which the plan requires, and the tests. `git-env.ts` builds the header from the username argument, so it has no `oauth2:` literal.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- `GitWorkspaceProvider` is ready for plan 03-05 to wire from worker config.
- This summary does not tick `03-SPEC.md` or edit `STATE.md`. The orchestrator does that after both wave plans finish.
- Follow-up: none in this plan.

## Self-Check: PASSED

- Files listed under key-files exist on disk.
- Commits `a48c602`, `e4ec36f`, `7a2718d`, and `97b4829` are in `git log`.

---

*Phase: 03-llm-workspace*
*Completed: 2026-12-16*
