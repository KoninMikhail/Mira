---
name: parallel-composer
description: >-
  Runs a task with maximum parallelism:   decomposes the work into independent
  subtasks and starts them at the same time via Task subagents. Use when the user asks to parallelize a task, run
  work concurrently, "распараллель", "сделай параллельно", "запусти агентов",
  speed up a large multi-part task, or fan out work across many subagents.
disable-model-invocation: true
---

# Parallel Composer

Parallelize task execution as much as possible: everything that can be done independently
is done at the same time by `Task` subagents.

## When to use

- The task has several parts that do not depend on each other.
- A large piece of work needs to go faster (a refactor across many files, generating tests,
  writing independent modules, migrations, bulk search/edits).

If the task is essentially linear (each step depends on the previous one), there is
nothing to parallelize: do it sequentially and do not spawn subagents.

## Workflow

```
Progress:
- [ ] 1. Decompose into subtasks
- [ ] 2. Build the dependency graph (waves)
- [ ] 3. Launch a wave: the maximum number of parallel Task agents
- [ ] 4. Collect the wave's results
- [ ] 5. Repeat for the next wave until dependencies are closed
- [ ] 6. Final assembly and check
```

### 1. Decomposition

Break the task into the smallest self-contained units of work. Each unit must
finish without looking at intermediate results of other units in the same wave.

### 2. Dependency graph → waves

Group subtasks into "waves":

- A **wave** is a set of subtasks with no dependencies between them → they run in parallel.
- A subtask goes into the next wave only if it depends on a result from the
  previous one. Minimize the number of waves; maximize the width of each.

### 3. Launching a wave (the key rule)

Launch **all** subtasks of one wave **in a single message** — several `Task`
calls in a row (that is the parallelism). For each call:

- `subagent_type`: `generalPurpose` (for edits / multi-step work) or `explore`
  (read-only / investigation).
- `model`: omit it, so subagents inherit the current model. Set it only when the user names a
  model, and only to a slug from the current list of available subagent models.
- `run_in_background`: `true` — so agents run at the same time and do not block.
- `description`: 3–5 words, unique per agent.
- `prompt`: fully self-contained (the subagent does not see this chat): give context,
  exact file paths, what to do, constraints, and exactly what to return in the answer.

Aim for the maximum wave width. If there are many subtasks, launch as many
parallel agents as there are independent units; do not artificially split them into
sequential batches.

### 4. Non-overlapping write zones

So parallel edits do not conflict, give each agent a **non-overlapping
set of files/directories**. Edit shared files (configs, indexes, aggregation points)
yourself after results are collected, not inside the parallel agents.

### 5. Collecting results and the next wave

After a wave finishes, collect the results, then launch the next wave the same
way. Do not start a dependent subtask until its prerequisites are ready.

### 6. Final assembly

Do the steps that need global coordination yourself (merging, editing shared
entry points, running the linter/tests), and check the result.

## Prompt template for a subagent

```
Context: <what the project/task is, the minimum needed>
Files in your zone: <exact paths, only those>
Do: <the concrete result>
Constraints: <style, rules, what NOT to touch>; run `graphify query "<question>"` before
             Read/Grep/Glob; do not commit
Return: <a short report: what changed, problems, what is left>
```

## Anti-patterns

- Launching agents one at a time in separate messages when they are independent (parallelism is lost).
- Giving two parallel agents the same file to write.
- Parallelizing steps that have a real data dependency.
- Hard-coding a model slug in this skill: slugs change and a stale one breaks every launch.
- Letting subagents commit: each prompt says "do not commit"; you commit after the final
  check (`verify-change`, `commit-messages`).
