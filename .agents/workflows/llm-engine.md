# LLM engine

Add a model engine or change an existing adapter behind the `LlmRunner` port
(`src/worker/ports/llm.ts`).
Current engines: `openai`, `anthropic`, `cursor`, `opencode`, `cli`, selected by `WORKER_ENGINE`.

```
- [ ] 1. New engine or adapter change
- [ ] 2. Stop gate
- [ ] 3. Adapter
- [ ] 4. Config and wiring
- [ ] 5. Harness fit
- [ ] 6. Tests
- [ ] 7. Image, docs, verify, commit
```

## 1. Classify

- **Adapter change** (request shape, error mapping, retries, a new SDK option): steps 3, 6, 7.
- **New engine**: all steps. Check first whether an existing engine already reaches the provider
  (`openai` with `WORKER_LLM_BASE_URL`, or `opencode` with
  `WORKER_OPENCODE_PROVIDER`). Prefer that over a new adapter.

## 2. Stop gate

A new SDK in `package.json`, a change to `deploy/Dockerfile`, or a new secret is a stop-gate
item ([`autonomous-task`](../skills/autonomous-task/SKILL.md) §3). Only the worker calls a model
and sends MR code to the provider; a new provider needs an information-security check
([`security.md`](../../docs/05-operations/security.md)). Ask before coding.

## 3. Adapter

`src/adapters/llm/<engine>/`: the runner and an SDK fake for tests, following an existing engine
as the template. The adapter stays thin: map the SDK to `LlmRunner`, classify SDK errors into
`LlmError`, and redact secrets with the helpers in `src/adapters/llm/` (`redact.ts`,
`secret.ts`). Worker-side adapters never import `core/`.

## 4. Config and wiring

- `src/config/worker.ts`: add the engine to the `WORKER_ENGINE` values and any new settings,
  read only there ([`add-config-field`](../skills/add-config-field/SKILL.md)).
- `src/entrypoints/worker/providers.ts`: register the factory in `ENGINE_FACTORIES`.
- Core never reads `LLM_*` or engine settings.

## 5. Harness fit

The worker refuses to start when a pack does not fit the engine (`assertHarnessFitsEngine`).
Check `harness/default/` and `harness/harness.yml` against the new engine; see
[`harness-change.md`](harness-change.md) if a pack needs changes.

## 6. Tests

- `runLlmContractSuite` from `src/adapters/llm/contract/` with the SDK fake.
- Request-shape tests and error-mapping tests for each `LlmError` class.
- `src/config/worker.test.ts`: the engine parses; missing engine-specific settings fail with the
  variable name.
- `src/entrypoints/worker/providers.test.ts`: `ENGINE_FACTORIES lists every engine` and the
  engine's required settings.
- No real provider calls in `npm test`.

## 7. Image, docs, verify, commit

- `deploy/Dockerfile`: the worker target keeps model SDKs, the core target removes them. A new
  SDK must end up only in the worker image.
- Docs: `docs/03-reference/environment.md`, `.env.example`, `.agents/instructions/tech-stack.md`.
- [`verify-change`](../skills/verify-change/SKILL.md), then `feat(llm): …`; the dependency and
  the Dockerfile go in the same or the next commit, each one green.

## Done when

- The engine passes the shared contract suite.
- The worker starts with the engine and a fitting pack; config errors name the variable.
- Core image does not contain the new SDK.
