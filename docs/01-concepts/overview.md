# Product overview

## TL;DR

**Mira** is an autonomous "first-pass" code-review service for Merge Requests in
self-hosted GitLab. It gathers the MR diff and required CI, runs analysis through
the model API, and returns structured findings with a verdict. It is an
**advisory** assistant: it does not block merge and does not replace a human.

## Value in one sentence

An MR event → context (diff + CI) → model analysis by units →
structured findings → publish the review back to the MR.

## Problem

Manual Merge Request review is a bottleneck: reviewers are overloaded, some bugs
leak into `main`, and whether the code matches the author's stated intent is
checked inconsistently. An automatic "first pass" is needed that
takes the routine off people and catches typical problems before a human reaches the MR.

## What we are building

On every significant change in an MR, Mira:

1. Understands **what was supposed to be done** — the MR title and description
   are the author's statement of intent.
2. Understands **what was actually done** — fetches the MR diff, changed files, and
   the needed repository context.
3. **Thinks like a senior reviewer** — through the model API
   looks for bugs, regressions, security/performance issues, and mismatches with
   that statement of intent.
4. **Returns the result** — publishes structured comments on the MR (where
   possible — inline on lines) and a summary verdict; on `ok` it sets a
   consultative bot Approve (not required for merge).

```mermaid
flowchart LR
    MR[MR event] --> CTX[Context: diff + CI]
    CTX --> ENG[Cursor engine]
    ENG --> RES[Findings + verdict]
    RES --> PUB[Publish to the MR]
```

## Goals

- **G1.** Reduce time to the first MR review (the bot replies in minutes, not hours).
- **G2.** Increase the share of bugs/regressions caught **before** human review.
- **G3.** Check that changes match the **MR's own statement of intent**, not only
  "code for code's sake".
- **G4.** Provide a **flexible** architecture: easy to swap the engine, the VCS,
  and the publishing method.
- **G5.** Run **without GitLab CI/CD pipelines** — a separate service on a dedicated
  server.

## Boundaries: what Mira does **not** do (Non-goals)

| # | Out of scope | Explanation |
| --- | --- | --- |
| N1 | Does not replace CI | We do not run tests/linters as a required stage (we can read their results as context). |
| N2 | Not a gate and not auto-merge | Does not merge, does not make the bot Approve required for merge, does not push fixes to the MR branch (auto-fix is an optional late phase). Optional Approve is a consultative signal to the team lead. |
| N3 | No UI in the MVP | Interaction is through MR comments. |
| N4 | Does not claim 100% accuracy | An assistive tool; false positives are acceptable and are managed by strictness settings. |

Additionally:

- **Not a job in GitLab CI/CD** — triggers and orchestration live outside `.gitlab-ci.yml`.
- **Not a merge gate** — a human decides whether to merge; Mira gives a consultative
  review and lowers the risk of shipping.
## Key design principles

1. **Pluggable everything.** The trigger, VCS provider, review engine, and
   publisher sit behind interfaces. GitLab and the model API are swappable adapters, not
   hard dependencies of the core.
2. **Idempotency.** The auto-trigger does not review the same MR commit twice;
   `@mira review` re-runs and updates previous comments instead of spawning duplicates.
3. **Stateless worker + external state.** The worker does not keep state in memory
   between jobs; everything lives in the state store. That enables horizontal scaling.
4. **Ephemeral workspaces.** Each MR is reviewed in a fresh isolated checkout
   that is deleted after the job.
5. **Degrade, do not fail.** Cannot fetch one file or CI? Review what was
   fetched and mark the skip.
6. **Secure by default.** Minimal token permissions, secrets outside the repository,
   network egress control, isolation of agent execution.

## Users and scenarios

| Role | Scenario |
| --- | --- |
| MR author (developer) | Opens an MR → within minutes gets a structured review and a list of risks; fixes them before a human arrives. |
| Human reviewer | Sees the bot's pre-review and focuses on the hard parts, not the routine. |
| Team lead | Sees the summary on the MR and tracks review quality and metrics for the team. |
| The bot itself (Mira) | `@mira review` (including «давай новое ревью») / `@mira ignore` — review commands; «улучши описание MR» — rewrite the description; a reply in a finding/summary thread — a dialogue without `@mira`; `@mira` with an unknown command — a short joke and a hint to `@mira help`, without a model. |

## Success criteria

- Time from the MR event to publishing the review — target ≤ 3–5 minutes for an average MR.
- Share of MRs where the bot's review contains at least one finding a human accepted.
- False-positive rate — managed and reduced over time.
- No duplicate comments on repeated pushes to the branch.

## Related materials

- Requirements and constraints — [requirements.md](./requirements.md)
- Domain glossary — [domain-glossary.md](./domain-glossary.md)
- Roadmap — [roadmap.md](./roadmap.md)
- Architecture — [../04-architecture/overview.md](../04-architecture/overview.md)
- Domain types (reference) — [../03-reference/domain-types.md](../03-reference/domain-types.md)
