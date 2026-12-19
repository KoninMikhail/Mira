---
name: create-adr
description: >-
  Drafts, writes, and links an Architecture Decision Record in docs/04-architecture/adr/ in the
  format this repository uses, and supersedes older ADRs correctly. Use when the ADR gate in
  .cursor/rules/adr.mdc fires or the user asks to record a decision.
---

# Create an ADR

Policy (when an ADR is needed, where it is not): `.cursor/rules/adr.mdc`. This skill is the
procedure.

## 1. Gate and approval

An ADR records a decision the team made. Under the `autonomous-task` stop gate, a decision that
needs an ADR also needs the user's approval:

1. Present the decision in the chat: context, the decision, 2+ alternatives with trade-offs, and
   your recommendation.
2. Write the file only after the user picks an option.

The user asking "record ADR for X" is the approval.

## 2. Number and file

```bash
ls docs/04-architecture/adr
```

Next number = highest `NNN` + 1, zero-padded to three digits, or `001` when the index has no
records. File: `NNN-kebab-slug.md`. The slug names the decision, not the problem.

## 3. Template

Keep it to about 40 lines. Write the decision in the present tense.

```markdown
# NNN. <Decision as a sentence>

- Status: Accepted
- Date: YYYY-MM
- Context links: [NNN-related.md](./NNN-related.md)

## Scope

<What question this decision answers, one or two sentences.>

## Context

<The forces: what was wrong or missing, constraints. No discussion minutes.>

## Decision

<What we do now, concretely: components, files, env, behavior.>

## Alternatives

| Option | Why not |
| --- | --- |
| <option> | <reason> |

## Consequences

- <What becomes easier or harder; follow-up steps; rollout order.>

## References

- [docs/…](../../…)
```

Every ADR has at least one rejected alternative. Omit `Context links` when there are none.

## 4. Supersede an older ADR

Never delete or rewrite an old ADR. A full wipe of the log happens only when the user
explicitly retires every record (as on 2026-12-19). In the old file:

```markdown
- Status: Superseded
- Date: <original date>

> **Superseded by** [NNN-new-slug.md](./NNN-new-slug.md).
```

In the new ADR, link the old one in `Context links`.

## 5. Link it

1. `docs/04-architecture/adr/README.md`: add a row `| NNN | <Title> | Accepted | [file](./file) |`
   and set superseded rows to `Superseded`.
2. The architecture doc that describes the area (`docs/04-architecture/*.md`): an inline
   "see [ADR NNN](adr/NNN-slug.md)" next to the choice.
3. If the decision changes a locked decision or boundary, update the decision text in
   `.agents/instructions/project-brief.md`. Do not keep a catalogue of every ADR number there.
   Link the new record from the architecture page that states the choice, and add a row to
   `docs/04-architecture/adr/README.md`.

## 6. Commit

`docs(adr): record <decision>` on its own, or in the same commit as the code that implements
it if they ship together (`commit-messages` skill).
