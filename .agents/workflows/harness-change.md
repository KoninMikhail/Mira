# Harness change

Change what the model is told or how a pack is tuned: review and assistant prompts, system
prompts, `pack.yml` limits, model-to-pack mapping. See
[`worker-layer.md`](../../docs/04-architecture/worker-layer.md).

```
- [ ] 1. Classify the change
- [ ] 2. Edit the pack
- [ ] 3. Check what it affects
- [ ] 4. Tests
- [ ] 5. Verify and commit
```

## 1. Classify

| Want to change | Goes to |
| --- | --- |
| What the model should look for, tone, output rules | `harness/default/prompts/*.md`, `harness/default/system/*.md` |
| Chunk size, attempts, repo-rules budget | `harness/default/pack.yml` |
| A different pack for some models | a new pack dir (`extends: default`) + a rule in `harness/harness.yml` |
| Triggers, globs, strictness, model choice per project | YAML policy, not the harness ([`policy-config.md`](../../docs/03-reference/policy-config.md)) |
| Text the bot posts itself (acks, errors) | `locales/ru` and `locales/en`, not the harness |
| The JSON shape of findings | `schema/findings.schema.json` + contract: [`worker-contract-change.md`](worker-contract-change.md) |

Prompt copy follows the prompts/ pack voice. Do not translate it
as a side effect of the change.

## 2. Edit

Keep edits targeted: one intent per change, so a reviewer can tie a behavior change to a line.
Do not move rules between files without a reason.

## 3. What it affects

- The pack revision (`harnessRevision`, `<pack>@<sha8>`) is provenance only and not part of the
  review idempotency key, so a harness edit does not re-review MRs that were already reviewed.
- The worker checks the default pack against the engine at startup (`assertHarnessFitsEngine`).
- The worker loads packs once at startup (`createHarnessCatalog`). A change takes effect after a
  worker restart; the copy baked into the image changes only with a new image.

## 4. Tests

- `npm test` covers pack loading (`src/entrypoints/worker/builtin-harness.test.ts`,
  `src/worker/harness/`) and review handling with `testHarnessPack()` from
  `src/worker/testing/fakes.ts`.
- If rendered prompt text or parsing changed, run the golden tests in `src/entrypoints/parity/`
  and update fixtures only for intended changes, saying so in the report.
- Unit tests cannot judge review quality. For a quality change, say in the report which MRs
  the team should re-run by hand (`@mira review`) to compare; do not run them yourself.

## 5. Verify and commit

[`verify-change`](../skills/verify-change/SKILL.md), then `feat(harness): …` or
`fix(harness): …` ([`commit-messages`](../skills/commit-messages/SKILL.md)). The body states the
intended behavior change of the model.

## Done when

- The change sits in the right place (harness vs policy vs locales).
- Pack loading tests and parity tests are green.
- The report names the expected effect and how to check it on real MRs.
