# Memory bank sync

Bring `.agents/instructions/` and the `docs/` it links to back in line with the code. Run on the
request "update memory bank", after a structural change, or when you catch a digest saying
something the code no longer does. Rules: `.cursor/rules/memory-bank.mdc`,
`.cursor/rules/docs-structure.mdc`.

```
- [ ] 1. Collect what changed
- [ ] 2. Check every digest against the code
- [ ] 3. Check the linked docs
- [ ] 4. Fix in priority order
- [ ] 5. Verify links and commit
```

## 1. Collect

- `git log --oneline <last docs(agents) commit>..HEAD` for features, renames, removals.
- `graphify update .`, then `graphify query "<area>"` for each area the log touches.
- `feat!` commits and `BREAKING CHANGE:` footers first: they rename env vars, fields, and tools.

## 2. Check every digest

On "update memory bank" read **all** files in `.agents/instructions/`, not only the ones that
look affected. For each claim (path, env var, port, command, ADR number), confirm it with `rg`
or graphify. Typical drift:

| Digest | Drifts when |
| --- | --- |
| `codebase-map.md` | a directory is added, moved, or removed |
| `architecture.md` | a port, process role, flow step, or lint boundary changes |
| `tech-stack.md` | a dependency, command, env var, or image target changes |
| `conventions.md` | a shared-helper category or config rule changes |
| `project-brief.md` | a locked decision or boundary changes (usually with an ADR) |

## 3. Linked docs

The digests point to `docs/`. When a digest was wrong, the doc it links to is often wrong too:
`docs/03-reference/environment.md`, `ports.md`, `worker-contract.md`, `docs/04-architecture/*`.
Fix the doc in the same pass, or list it in the report when the fix is large.

## 4. Fix in priority order

`codebase-map.md` / `architecture.md` → `tech-stack.md` → the rest. Keep digests short: a fact
and a link, not a copy of the doc. A new stable topic may get its own file; add it to
[`../README.md`](../README.md). Never add `active-context.md`, `progress.md`, or task status.

## 5. Verify and commit

- Every relative link resolves (a short node or python script over the changed files).
- `npm test` if `scripts/` or anything under `src/` changed; otherwise docs-only is enough.
- `docs(agents): …` for `.agents/`, `docs(<area>): …` for `docs/`; separate commits when both
  changed for unrelated reasons.

## Done when

- Every claim in the digests matches the code at `HEAD`.
- The report lists what was stale and anything left for later.
