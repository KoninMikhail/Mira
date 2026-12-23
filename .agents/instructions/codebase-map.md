# Codebase map

Conventions: kebab-case files; an `index.ts` barrel per module that only re-exports; one exported
unit per file; relative imports end in `.ts`; unit tests sit next to the code as `*.test.ts`.
Shared helpers, config, module layout: [`conventions.md`](conventions.md).

## Tree

```text
src/
  config/          # the only reader of process.env; imported only by entrypoints (conventions.md)
                   #   index.ts (core), worker.ts (worker), route-catalog, auto-webhook,
                   #   runtime-secrets, env-file, policy-config
  contracts/worker/ # wire contract v2: commands, results, review-output, codec, validate, fixtures
  core/            # decisions + publication; no I/O
    domain/        #   ReviewJob, JobKey
    ports/         #   port interfaces grouped by capability (vcs, publishing, state, queue,
                   #   commands, hooks, i18n, time) + fakes/ (one in-memory double per file)
    orchestrator/  #   pipeline.ts (decide + dispatch), handle-result.ts (publish + record)
    dispatch/ routing/       # build worker commands; route catalog
    policy/        #   ProjectPolicy + resolvePolicy
    ci/            #   presence/ (required CI + wait), failures/ (traces), outcome/ (review context)
    presence/      #   pre-review ack
    idempotency/ findings/   # review keys, fingerprints; finding order
    chatops/ assistant/      # classifyNote, markers; note dispatch, intent search and confirmation
    onboarding/ operator/    # auto-webhook reconcile; operator MCP logic
  worker/          # stateless executor
    handlers/      #   review/ (partition, aggregate, normalize), describe/, reply/ (intent classifier and chat)
    harness/       #   pure pack resolution (harness.yml, extends, revision)
    runtime/       #   loop, execute, in-memory test transport
    ports/ shared/ testing/  # worker ports; worker-domain helpers (template render, CI text),
                             #   not general helpers; fakes
  adapters/
    vcs/gitlab/    #   reader, CI reader, writer, hooks.ts (hook admin)
    publisher/     #   log/ (dry-run), gitlab/
    llm/           #   openai, anthropic, cursor, opencode, cli + contract/ (shared adapter test suite)
    queue/rabbit/  store/postgres/  store/sqlite/
    workspace/git/ #   checkout, diff, repo-rules (AGENTS.md, .cursor/rules)
    harness/fs/  operator/mcp/  i18n/
    tools/mcp/   #   McpToolCatalog — MCP servers from harness packs
  entrypoints/
    main.ts role.ts worker-bridge.ts  # core composition root (ROLE api|orchestrator)
    worker/        #   worker composition root, ENGINE_FACTORIES, pack-tools.ts
    api/           #   HTTP: /healthz, /webhook, /admin/secrets
    parity/        #   golden review-result tests
  observability/   # JSON logger with redaction, metrics
  shared/lib/      # shared layer: pure, domain-agnostic helpers, importable from every layer
                   #   guards/ errors/ filters/ formatters/ — <name>.ts + test + index.ts barrel
harness/           # worker prompt packs: harness.yml, default/{prompts,system,pack.yml}
examples/cli-claude-code/ # CLI pack and Dockerfile FROM the worker-api image
deploy/cli-workers/ # one published worker image per agent CLI
locales/{ru,en}/   # bot copy for i18next
schema/            # findings.schema.json
scripts/           # format/ (oxfmt line-break pass), lint/ (oxlint plugin, type-aware
                   #   boolean-shortcut rule + tests), app/ root/ tools/ (server ops shell scripts)
test/integration/  # worker transport/ledger tests (outside npm test)
deploy/            # Dockerfile (core, worker-api), cli-workers/, dev/prod compose
docs/              # 00-onboarding … 05-operations
.github/workflows/ # ci.yml, release.yml
.planning/ graphify-out/ dist/   # GSD planning, code graph, build output (never edit dist/)
```

## Lookup

| Looking for | Where |
| --- | --- |
| Wiring | `src/entrypoints/main.ts`, `src/entrypoints/worker/main.ts` |
| Port interface | `src/core/ports/index.ts`, `src/worker/ports/` |
| Worker command / result shape | `src/contracts/worker/` |
| Review decision path | `src/core/orchestrator/pipeline.ts` |
| Review execution | `src/worker/handlers/review/` |
| Publishing to GitLab | `src/adapters/publisher/gitlab/gitlab-publisher.ts` |
| Prompts the model sees | `harness/default/` |
| Env / policy parsing | `src/config/`, `src/core/policy/` |
| General helper (`isPresent`, `errorMessage`) | `src/shared/lib/<category>/index.ts` |
| Fakes for tests | `src/core/ports/fakes/index.ts`, `src/worker/testing/fakes.ts` |

## Where new code goes

- Decisions, policy, and publication go in `src/core/*`. No I/O there.
- Model execution goes in `src/worker/*`.
- A new external system gets a port in core or worker plus an adapter in `src/adapters/*`.
- Wiring goes only in `src/entrypoints/`.
- A general-purpose helper goes in `src/shared/lib/<category>/`; a domain helper stays in its module.
- A new setting goes in `src/config/<area>.ts` as part of `<area>Config` (skill `add-config-field`).
- A wire-format change goes in `src/contracts/worker/`. Bump the schema when you break compatibility.
- A new engine goes in `src/adapters/llm/<name>/` plus one entry in `ENGINE_FACTORIES`.
- A new model setting is a `pack.yml` key parsed in `src/worker/harness/manifest.ts`.
- Long-lived docs go in `docs/NN-*/`. Task status goes in the MR or chat.
