---
name: implement-from-plan
description: >-
  Walk a checklist implementation plan one task at a time: implement, test,
  commit, mark [x]. Use when the user asks to implement a phase or tasks from
  docs/specs/*-tasks.md (e.g. projects-reporting-tasks.md) or another
  implementation plan, or says "one task at a time", "mark the checkbox", or
  "if there are pending questions".
---

# Implement From Plan

Walk a checklist-driven implementation plan (typically `docs/specs/<feature>-tasks.md`) **one task at a time**. Do not batch phases.

When coding, also follow the house conventions in `.kiro/steering/structure.md` and `.kiro/steering/tech.md`: thin routes with logic in services, config read only in `src/config/index.ts`, co-located `*.test.ts(x)`, no `any`, all UI strings via i18n (`en.json` + `uk.json` parity).

## Loop

1. Open the plan. Find the next unchecked `- [ ]` in the requested phase (or the first incomplete task if no phase is named).
2. Read that task fully: **Spec reference**, **Depends on**, **Files touched**, **Acceptance criteria**, **Non-breaking note**, **Out of scope**. Also re-read the plan's resolved decisions (§D) and "Notes for implementing agents" if the plan has them — they are binding.
3. Confirm dependencies are `[x]` (same PR may include a prerequisite only if the plan allows it).
4. **Pending questions or unmet dependencies** → consult, then stop. See below. Do not implement yet.
5. Implement only that task. Stay inside its file list and acceptance criteria. Add the tests the task names.
6. Run the relevant suites and fix failures before committing:
   - Frontend: `npm run test --workspace=frontend` (no services needed). Also `npm run build --workspace=frontend` when types change (`tsc` runs there; there is no separate lint script).
   - Backend: `npm run test --workspace=backend` (**needs a live PostgreSQL** — service/route tests use a real `AppDataSource`; start it with `make docker-up` if not running). Also `npm run build --workspace=backend` to typecheck.
   - Pure modules with no TypeORM import (e.g. `services/reports/*`) can be tested alone without a DB: `npx vitest --run <path>` from the package directory.
   - If the DB is unavailable, say so explicitly and report which suites could not run. Do not claim backend tests passed.
7. Commit when the user asked to commit after each task (default for this workflow). Message: `T<n>: <why> (<spec refs>)`, e.g. `T1: add optional area_sqm to Project (DM-1)`. Do not commit secrets or `.env*` files.
8. Mark the task checkbox `[x]` in the plan file (include that in the same commit).
9. Stop. Summarize. Name the next task. Do not start it until the user says so.

## Pending questions and dependencies

If there are pending questions or dependencies, spin up a sub-agent with an Opus model, give it the required context to reason about the question, and ask it for a recommendation. Then show the user that recommendation and ask for approval.

Treat as pending (do not decide silently):

- An open question on the task, in the plan, or in the linked spec (e.g. `docs/reporting-requirements.md`)
- A **Depends on** task that is still `[ ]`
- A ⚠️-marked task whose prerequisite has not landed (ordering/commit constraints are hard)
- A task that appears to contradict a resolved decision in §D (stop and raise it; do not pick an alternative)
- An ambiguous mechanism with two or more valid options that the plan does not settle

### Opus consult

1. Gather: task text, linked spec sections, current code the choice touches, and constraints (non-breaking defaults, additive migrations that match what `synchronize` would emit, §D decisions, house conventions).
2. Launch a **generalPurpose** sub-agent with **Opus** (`model: claude-opus-5-5-high`). If that model is unavailable, tell the user and do not silently pick another model.
3. Prompt the sub-agent to recommend **one** option, with why, what to reject, and residual risk. It must not implement.
4. Show the user that recommendation (quote or faithfully paraphrase). Ask for approval. **Wait.**
5. Only after explicit approval: implement the chosen option, and record the decision in the plan file (a short note under the task, or a new entry in §D if it changes a binding decision).

Do not start a ⚠️-gated task until its prerequisite has landed.

## Do not

- Implement more than one checklist task per turn of this loop
- Invent answers to open questions
- Edit existing tests' assertions to make a change pass — that signals the change is not additive and needs review
- Run browser checks, take screenshots, or install Playwright/Cypress when the plan rules out e2e/visual verification (reporting plan, D6). UI checks are the maintainer's
- Mark maintainer sign-off tasks (e.g. T48, T50 in the reporting plan) `[x]` yourself; leave them unchecked until the user confirms
- Substitute a different library, formula, or rule than the one fixed in the plan's §D
- Read `process.env` outside `src/config/index.ts`, or hardcode UI strings
- Skip tests or the checkbox
