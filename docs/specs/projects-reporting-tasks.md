# Implementation Tasks: Projects Reporting

**Status:** `ready for implementation` — reviewed; all six decisions in §D are resolved and encoded in the tasks. Start at T1.

**Spec:** [docs/reporting-requirements.md](../reporting-requirements.md)
**Style:** Kiro spec-driven development — this `tasks.md` is the **source of truth for progress**. Agents mark `[x]` on completion and commit the updated checkbox with the work.

---

## Overview

The spec defines two reporting surfaces: a **project execution report** (full-screen modal off the Quick Stats card) and a **renovator portfolio report** (new `/reports` page). Neither can be built without six data-model prerequisites (DM-1…DM-6) and a charting library that is not installed today.

The plan is sequenced so the risky, high-value part — the **metric contract** (§3 of the spec) — lands early as **pure, DB-free functions with unit tests**, before any endpoint or chart depends on it. Ambiguity in the metric contract is called out in the spec as "the primary risk in the whole feature," so it is encoded in code and tests first.

Implementation order:

```
Phase 0  data-model prerequisites + UI primitives   (T1–T8, T51–T53)
Phase 1  report contract + pure metric kernel       (T9–T14)
Phase 2  backend report services and endpoints      (T15–T20)
Phase 3  frontend data layer + chart foundation     (T21–T27)
Phase 4  project execution report UI                (T28–T37)
Phase 5  portfolio report UI                        (T38–T46)
Phase 6  cross-cutting hardening + enablement       (T47–T50)
Optional follow-ups                                 (O1–O4)
```

---

## Grounding: what actually exists today

Verified against the codebase at time of writing. Several of these correct or refine assumptions in the spec — read this section before starting any task.

| Spec assumption | Reality in code |
|---|---|
| DM-1 no project area field | Correct. `Project.ts` has no `area`/`size` column. |
| DM-2 no expense date on budget items | Correct. `BudgetItem.ts` has only `created_at`/`updated_at`. `custom_category` (varchar 100, nullable) **does** exist. |
| DM-3 `calculateTotalTaskCosts` sums all tasks | Correct. `TaskService.ts:260–274` sums `actualPrice` for every task, no status filter. `actualPrice` is a **stored** column, computed as `price × amount` by `computeActualPrice` on create/update. |
| DM-4 no cross-project aggregate | Correct. `routes/projects.ts` exposes only `POST /`, `GET /`, `GET /search`, `GET /:id`, `PUT /:id`, `DELETE /:id`, `POST /:id/archive`. |
| DM-5 milestone progress has no route | Correct. `calculateProgress`, `calculateMilestoneProgress`, `getTimeline`, `checkOverdueMilestones` are service-only. |
| DM-6 Modal caps at `xl` | Correct. `Modal.tsx:41–46` maps `xl → max-w-4xl`. Escape (`:21–37`) and backdrop click (`:54`) already handled. |
| §3 overdue status is never written | **Confirmed** — `MilestoneStatus.OVERDUE` appears only in the enum definition; nothing in the backend writes it. `MilestoneList.tsx:82–84` checks `status === OVERDUE`, so the UI overdue badge is currently dead code. |
| RR-1 sidebar entry in `Sidebar.tsx` | **Incorrect.** `Sidebar.tsx` is a generic layout primitive used only by `ComponentShowcase`. Real navigation is the `NAV_ITEMS` array in `components/layout/AppShell.tsx:46–62`. Tasks target `AppShell.tsx`. |
| X-1 no charting library | Correct. Frontend deps are React 18, React Router 6, i18next, lucide-react, Sentry, and axios (**axios is installed but unused** — `utils/api.ts` is a `fetch` wrapper). |
| X-3 reuse existing formatters | `utils/currency.ts` exists (`formatCurrency(amount, lang)`). **No shared date helper** — `formatDate` is re-implemented locally in at least nine components. |

Additional constraints that shape the tasks:

- **No shared types.** There is no `src/types/` directory. Backend entity shapes are duplicated as local interfaces per file (`Project` is declared in both `ProjectDetail.tsx:34–48` and `Dashboard.tsx:14–28`). `statusColors.ts:12–15` explicitly notes the absence.
- **No validation library.** No zod/joi/express-validator. Routes validate inline (`routes/projects.ts:17–43`) and services validate UUIDs by regex.
- **No feature-flag mechanism.** Backend `config/index.ts` has no flags section; the Unleash work in `.kiro/specs/feature-flags-dark-mode/tasks.md` is entirely unstarted. Gating in this plan therefore uses plain config/env values, **not** Unleash.
- **`synchronize: true` in development** (`config/database.ts:52`), and `VITEST=true` disables the migration glob (`:44–49`). So in dev and in tests, entity changes apply without a migration. A migration is still mandatory for production parity, and it **must** match what `synchronize` would emit, or dev and prod will drift.
- **`ProjectDetail.tsx` is 1302 lines** and declares its own `Project`/`Task`/`Budget` types. Quick Stats is at `:1157–1182`. `Card`'s `CardHeader` already accepts an `action?: React.ReactNode` slot (`Card.tsx:36–40`), which is the natural home for PR-1's expand affordance — no primitive change needed.
- **`ProjectDetail` does not use `BudgetOverview`.** Budget UI is inlined at `:979–1138`. The threshold alerts (10/20 percent) live in `BudgetOverview.tsx:53–73` and are not on the project page today.

### Testing layout — correction

The task brief refers to a `tests/unit/`, `tests/contract/`, `tests/e2e/` layout. **That layout does not exist in this repo.** Tests are co-located `*.test.ts` / `*.test.tsx` beside their source, per `.kiro/steering/structure.md`. Acceptance criteria below use the real conventions:

| Brief's term | This repo's equivalent |
|---|---|
| unit | Co-located `*.test.ts(x)`. Backend `describe`/`test`; frontend `describe`/`it` with Vitest + Testing Library. |
| contract | Co-located `*.contract.test.ts` — a convention **introduced by this plan** (T9, T21) for DTO-shape and frontend/backend parity guarantees. |
| e2e | **Out of scope entirely** (decision D6). No runner exists and none will be added. The highest automated level is Testing Library component/page tests and supertest route tests. |

**No end-to-end tests and no browser automation in this plan (D6).** Implementing agents must not install Playwright or Cypress, must not run browser checks, and must not attempt to screenshot or visually verify the UI. Visual and interaction verification is performed manually by the maintainer. Where a task's outcome is inherently visual (T48), its automated acceptance criteria are limited to what jsdom can assert, and the visual sign-off is explicitly the maintainer's.

One more constraint that drives Phase 1's design: **backend service and route tests are real-Postgres integration tests.** They call `AppDataSource.initialize()`, create real users and projects, and clean up afterwards (`services/BudgetService.test.ts`, `routes/projects.test.ts`). They fail without a database. This is exactly why T10–T14 put every metric definition in **pure functions with no TypeORM import** — those tests run anywhere, and they are the tests that actually pin down the metric contract.

---

## D. Resolved decisions

All six decisions are settled. These are now **binding constraints**, not suggestions — the tasks below implement them directly. Treat this section the way spec §1 treats its confirmed scope decisions.

### D1 — Charting library: **Recharts** ✅

Decided after a comparative evaluation of Visx, Nivo, Chart.js, ECharts, Observable Plot, Victory, MUI X Charts, Tremor, and Unovis against this stack. Pin **`recharts@^3.10.1`** (latest stable, published 2026-07-25; registry confirms `react: ^16.8 || ^17 || ^18 || ^19` peer support).

Why it wins here, in order of weight:

1. **It is React-rendered SVG, so it is testable in jsdom.** This is decisive given D6. Component tests can query real DOM nodes and fire real `userEvent.click` handlers on data points. The canvas-based libraries (Chart.js, ECharts) are **traps for this project**: in jsdom a canvas is opaque, and per-point click handlers resolve the clicked datum by comparing pointer coordinates against internally-computed canvas geometry — which jsdom reports as 0×0. RR-6's click-to-navigate requirement would be untestable by construction. Chart.js's escape hatch, the native `canvas` package, also forces Vitest into single-threaded mode, slowing the **entire** suite.
2. **All three required chart types are native, with no custom scaffolding.** `ReferenceLine x={today}` for the burndown marker (PR-6), `Pie` + `innerRadius` + `Legend` for the donuts (PR-8, PR-9), and `ScatterChart` + `ZAxis range` for bubble-size-as-third-dimension (RR-6). Visx is the better-engineered library and tree-shakes far smaller, but it is explicitly *not* a charting library — no bubble chart, no donut-with-legend, no reference line — and hand-writing scales, domains, margins, and axis composition is a recurring cost, not a one-time one. That cost was ruled out as unacceptable for a solo maintainer who is not a React specialist.
3. **Accessibility is the best of the field and on by default.** Recharts v3 enables `accessibilityLayer` automatically, which sets `role="application"` and `tabIndex={0}`, binds `ArrowLeft`/`ArrowRight` to move between data points, and makes the tooltip a live region. This substantially discharges the keyboard-accessibility criteria in T24–T26 and T43 rather than requiring custom work.
4. **Largest support corpus by a wide margin** (~57M weekly downloads vs. Nivo's ~1.7M and Visx's ~0.1M), which is the maintenance-burden metric that matters most for a solo non-expert maintainer.
5. **No framework peers.** Styleable via `className`, so Tailwind stays the single source of styling truth. MUI X Charts was the strongest library on pure merit and was **rejected** because it requires `@mui/material` plus Emotion — adopting a component framework and a CSS-in-JS runtime into a Tailwind 3 project, for charts.

Rejected candidates worth recording so this is not relitigated: **Tremor** is abandoned (Vercel acquired it and redirected development to shadcn/ui; last publish Jan 2025) *and* depends on Recharts 2.x *and* has no scatter/bubble chart at all. **Victory** is dormant (no release in ~20 months) and never validated React 18. **Nivo** is the only genuinely viable alternative but has published nothing in 16 months and is still pre-1.0 after 89 releases. **Observable Plot** is not a React library and has no donut mark.

Accepted trade-offs, recorded honestly: Recharts is **not** the smallest option (~151 KB gzipped for the full UMD bundle, vs. ~49 KB for `@visx/xychart`), and **v3 carries Redux Toolkit and `react-redux` as transitive dependencies** for its internal state. For a small private dashboard this is the cheapest of the available trade-offs, but T23 must record the real bundle delta so the cost is visible rather than assumed.

### D2 — Date-range semantics: **overlap, defaulting to a trailing 12 months** ✅

- **Inclusion rule:** a project is included when its active span **overlaps** the selected range, adopting RR-2's stated assumption. Spec §9 flagged this as needing confirmation; it is now confirmed. The alternative (start-date-within-range) would exclude long-running projects that are demonstrably active during the window, which is the wrong answer for a renovator's portfolio.
- **Default range on first load:** **trailing 12 months** — `from = today - 12 months`, `to = today`. Not all-time.
- A project's active span is `start_date` → `actual_end_date` when completed, otherwise `start_date` → today, consistent with §3's project-duration definition.

### D3 — Cost-weighted progress: **completed-milestone actual cost ÷ `total_estimated`** ✅

Option (b). Formally:

```
costWeightedProgress = (Σ milestone actual cost where milestone.status = completed) / budgets.total_estimated
```

Returns `null` when `total_estimated` is zero, and is **not** clamped to 100 — a project that has spent more than its estimate on completed milestones legitimately reads above 100 percent, and hiding that would defeat PR-4's purpose. Note the denominator is the **estimate**, not actual cost, so this figure answers "how much of the budgeted work is finished," which is why it can and should diverge from the milestone-count percent.

### D4 — Time burndown: **both units, as a user toggle** ✅

PR-7 offered count *or* value; the decision is **both**, switchable in the UI. The backend returns two series (`remainingTaskCount` and `remainingTaskValue`) from one payload, so toggling is a client-side render switch and never refetches. Default view is **task count**, since it reads as schedule pace most directly; the value series is the money-weighted cross-check.

### D5 — Unassigned cost in cohort math: **included in totals, broken out only for display** ✅

Confirmed. Cost on tasks and budget items with a null `milestone_id` is part of `budgets.total_actual`, so it counts fully toward a project's total for every portfolio and cohort figure. The **Unassigned** bucket is a presentation-layer breakout only (§3, PR-5, PR-8). Cohort comparison must never silently exclude it, or projects with poor milestone hygiene would appear artificially cheap.

### D6 — End-to-end tests: **out of scope entirely** ✅

No e2e runner will be added, and **agents must not run browser checks or attempt visual verification**. Automated coverage stops at Testing Library component/page tests and supertest route tests. The maintainer performs UI testing manually. The direct consequence is that **T48 is a code-and-review task, not a screenshot task**, and T50's smoke check is maintainer-performed.

---

## Phase 0 — Data-model prerequisites and UI primitives

Purely additive groundwork. Nothing in this phase changes an existing screen's behavior except by adding one optional form field each in T3 and T6.

- [x] **T1. Add optional `area_sqm` to the Project entity and migration**
  - **Decision (maintainer, T1):** the `migration.test.ts` discovery-test criterion below is **intentionally skipped**. `getMigrationPaths()` is module-private and returns `[]` under `VITEST`, so it cannot be asserted as written, and the maintainer chose not to add a filesystem-based substitute. The up → down → up cycle was verified manually on a throwaway database instead. The same limitation applies to T4's equivalent criterion — confirm before implementing T4.
  - **Spec reference:** §2 DM-1; §7 "Capture area now"
  - **Depends on:** none
  - **Files touched:**
    - `packages/backend/src/entities/Project.ts` (modified — add `areaSqm?: number`)
    - `packages/backend/src/migrations/<timestamp>-AddAreaSqmToProjects.ts` (new)
  - **Acceptance criteria:**
    - Column added as `@Column({ name: 'area_sqm', type: 'decimal', precision: 10, scale: 2, nullable: true })`, matching the nullable-decimal style of `Task.price`.
    - Migration follows the established convention: file `<timestamp>-AddAreaSqmToProjects.ts`, class `AddAreaSqmToProjects<timestamp>`, `name` property set, raw `queryRunner.query()` SQL, with a `down` that drops the column.
    - `up` then `down` then `up` runs clean against a migrated database.
    - Extend `packages/backend/src/config/migration.test.ts` with a case asserting the new migration is discovered by the glob in `getMigrationPaths()`.
    - `npm run test --workspace=backend` passes unchanged otherwise.
  - **Non-breaking note:** Nullable additive column; no existing query selects it, and every existing row reads `null`. Because `synchronize: true` in development, verify the hand-written SQL matches what TypeORM emits for this decorator (`ALTER TABLE "projects" ADD "area_sqm" numeric(10,2)`) so dev and production schemas stay identical.
  - **Out of scope:** Service/route plumbing (T2), the form field (T3), any reporting use of the value (T14, T18).

- [x] **T2. Accept and return `areaSqm` through ProjectService and the projects routes**
  - **Implementation note:** `projects.test.ts` previously called the service directly; the new `areaSqm (DM-1)` cases drive the real router via supertest with only `authenticate` stubbed (same pattern as `documents.test.ts`). `decimal` columns come back from `pg` as strings (like `Task.price`), so `areaSqm` is serialized as e.g. `"85.50"`; consumers (T3, T14) must coerce with `Number()`.
  - **Spec reference:** §2 DM-1
  - **Depends on:** T1
  - **Files touched:**
    - `packages/backend/src/services/ProjectService.ts` (modified — add to the create/update data interfaces and assignment)
    - `packages/backend/src/routes/projects.ts` (modified — destructure and validate on `POST /` and `PUT /:id`)
    - `packages/backend/src/routes/README.md` (modified — document the field)
    - `packages/backend/src/routes/projects.test.ts` (modified)
  - **Acceptance criteria:**
    - Inline validation consistent with the existing style at `routes/projects.ts:17–43`: when `areaSqm` is present it must be a number greater than 0, otherwise `400 { error: 'Invalid area' }`. Absent or `null` is valid and clears the value.
    - New cases in `projects.test.ts`: `test('should persist areaSqm on create')`, `test('should clear areaSqm when set to null')`, `test('should reject a non-positive areaSqm')`.
    - `GET /api/projects/:id` and `GET /api/projects` include `areaSqm` in the response.
  - **Non-breaking note:** The field is optional on input, so every existing client payload remains valid. Responses gain one key, which no current consumer reads.
  - **Out of scope:** The form field (T3) and cohort logic (T14).

- [x] **T3. Add the area field to the project create/edit form**
  - **Decision (maintainer-approved, T3):** "empty submits as `undefined`" holds for create mode and for edit mode on a project that had no area. In **edit mode, when the loaded project had an area and the field is blanked, the form submits `areaSqm: null`**, because `PUT` ignores an omitted key (T2) and the area could otherwise never be cleared from the UI. The value is always sent as a `number`, never a string; the loaded `"85.50"` string is shown as `85.5`. This is additive — the existing edit test is unaffected. Extra test: `it('sends null to clear a previously set area')`. (`clientEmail`/`clientPhone`/`description` share the same pre-existing can't-clear flaw; out of scope.)
  - **Test-suite finding:** the existing `ProjectForm.test.tsx` helper `renderWithRouter` mounts only `/projects/:id`, so `/projects/new` is rendered as id=`"new"` (edit mode, spinner). 5 of the file's original 7 tests (all create-mode ones plus the two Form Interactions) **fail on the baseline**, contrary to the "existing cases pass untouched" note below. They were left alone; the new area tests use a separate `renderAtRealRoutes` helper that mirrors `router.tsx` (`projects/new`, `projects/:id/edit`). Fixing the stale helper is a separate cleanup.
  - **Spec reference:** §2 DM-1; §7 "Capture area now"
  - **Depends on:** T2
  - **⚠️ Depends on T2 — do not commit/push before T2 lands.** Without T2 the backend silently discards `areaSqm`, so the field would appear to save and then lose the value on reload. This task's acceptance criteria cannot be verified until T2 is merged.
  - **Files touched:**
    - `packages/frontend/src/pages/ProjectForm.tsx` (modified — add to `ProjectFormData`, `FormErrors`, the field list, `validateForm`, and the submit payload)
    - `packages/frontend/src/pages/ProjectForm.test.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified — `projectForm.areaSqm`, `projectForm.areaSqmHelp`, `projectForm.validation.areaSqm`)
  - **Acceptance criteria:**
    - Optional `Input type="number"` with `step="0.01"`, placed after `description`, using the existing `useState` + manual `validateForm()` pattern (no form library).
    - Validation rejects zero, negative, and non-numeric input with `projectForm.validation.areaSqm`; empty submits as `undefined`.
    - Edit mode pre-populates from the loaded project.
    - New cases in `ProjectForm.test.tsx`: `it('submits areaSqm when provided')`, `it('omits areaSqm when left blank')`, `it('shows a validation error for a negative area')`.
    - All strings via `useTranslation()`, with `uk.json` parity (X-2).
  - **Non-breaking note:** One optional field on an existing form. Required-field validation and the submit contract are unchanged, so existing `ProjectForm.test.tsx` cases pass untouched.
  - **Out of scope:** Backfilling area on existing projects, which §9 accepts as manual.

- [x] **T4. Add optional `expense_date` to the BudgetItem entity and migration**
  - **Decision (carried over from T1):** the `migration.test.ts` discovery-test criterion below is **intentionally skipped** for the same reason as T1 (`getMigrationPaths()` is private and returns `[]` under `VITEST`). The up → down → up cycle was verified manually on a throwaway database instead. Applied by precedent without a fresh answer — revisit if a discovery test is wanted.
  - **Spec reference:** §2 DM-2
  - **Depends on:** none (parallel with T1)
  - **Files touched:**
    - `packages/backend/src/entities/BudgetItem.ts` (modified — add `expenseDate?: Date`)
    - `packages/backend/src/migrations/<timestamp>-AddExpenseDateToBudgetItems.ts` (new)
  - **Acceptance criteria:**
    - Column added as `@Column({ name: 'expense_date', type: 'date', nullable: true })`, matching `Task.completedDate`.
    - Migration follows the convention established in T1's acceptance criteria, with a `down` that drops the column.
    - `migration.test.ts` extended to assert discovery.
    - No data backfill in the migration — DM-2 specifies a **read-time** fallback to `created_at`, which is implemented in T13.
  - **Non-breaking note:** Nullable additive column. Existing rows read `null` and fall back to `created_at` at read time, so no historical row loses its place on the time axis.
  - **Out of scope:** Route plumbing (T5), form field (T6), the `created_at` fallback itself (T13).

- [x] **T5. Accept and return `expenseDate` through BudgetService and the budget-items routes**
  - **Implementation note:** validation is layered. The routes parse strings and return `400 { error: 'Invalid date format' }`; `BudgetService` additionally throws `Invalid expense date` for an invalid `Date` object, which is what the service-level test `should reject a malformed expenseDate` exercises. On update, `null`/`""` clears the date and an omitted key leaves it untouched. The route 400 paths have no permanent test (`routes/budgets.test.ts` is outside this task's file list); they were verified once with a throwaway supertest file that was not committed.
  - **Spec reference:** §2 DM-2
  - **Depends on:** T4
  - **Files touched:**
    - `packages/backend/src/services/BudgetService.ts` (modified — create/update item data interfaces)
    - `packages/backend/src/routes/budgets.ts` (modified — budget-item create/update handlers)
    - `packages/backend/src/routes/README.md` (modified)
    - `packages/backend/src/services/BudgetService.test.ts` (modified)
  - **Acceptance criteria:**
    - Date parsing and validation follow the existing pattern (`new Date(...)` plus `isNaN(parsed.getTime())` → `400 { error: 'Invalid date format' }`).
    - New cases: `test('should persist expenseDate on a budget item')`, `test('should default expenseDate to null when omitted')`, `test('should reject a malformed expenseDate')`.
    - `recalculateBudgetTotals` behavior is **unchanged** — `expense_date` never affects any total, only the time axis.
  - **Non-breaking note:** Optional input field; budget totals are untouched, so `BudgetService.test.ts`'s existing total and alert assertions pass unchanged.
  - **Out of scope:** Form field (T6), burndown series construction (T13).

- [x] **T6. Add the expense date field to the budget item form**
  - **Decision (T3 precedent applied, not separately approved):** "omits `expenseDate` when left blank" holds for create mode and for edit mode on an item that had no date. In **edit mode, when the item had a date and the field is blanked, the form submits `expenseDate: null`**, because `PUT` ignores an omitted key (T5) and the date could otherwise never be cleared from the UI. Same reasoning and mechanism as T3's area field. Extra tests: `it('sends null to clear a previously set expense date')`, `it('omits expenseDate on edit when the item never had one and it is left blank')`, `it('pre-populates expenseDate from the item being edited')`. The label "Expense Date" was chosen so it cannot match the existing `/cost/i`, `/notes/i`, `/category/i` label queries.
  - **Spec reference:** §2 DM-2
  - **Depends on:** T5
  - **⚠️ Depends on T5 — do not commit/push before T5 lands.** Same reason as T3: the backend would drop the value, making the field misleading rather than merely inert.
  - **Files touched:**
    - `packages/frontend/src/components/BudgetItemForm.tsx` (modified)
    - `packages/frontend/src/components/BudgetItemForm.test.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified — `budgetItemForm.expenseDate`, `budgetItemForm.expenseDateHelp`)
  - **Acceptance criteria:**
    - Optional `Input type="date"`, matching the existing field/validation style in the component.
    - New cases: `it('submits expenseDate when provided')`, `it('omits expenseDate when left blank')`.
    - Help text states that a blank date falls back to the creation date in reports, so the burndown behavior is not a surprise.
    - `uk.json` parity (X-2).
  - **Non-breaking note:** One optional field; existing form submission and validation paths unchanged.
  - **Out of scope:** Bulk editing of dates on historical items.

- [x] **T7. Add a report-scale size to the Modal primitive**
  - **Implementation note:** confirmed the Tailwind config has no `maxWidth` override, so `max-w-7xl` is the default 80rem (1280px). Beyond the two named tests, added coverage for the unchanged `sm`/`md`/`lg` mappings and the `md` default, the retained height cap and internal scroll at `report`, Escape ignoring other keys and a closed modal, and backdrop-click dismissal at `report`.
  - **Spec reference:** §2 DM-6
  - **Depends on:** none
  - **Files touched:**
    - `packages/frontend/src/components/ui/Modal.tsx` (modified — extend the `size` union and `sizeStyles` map)
    - `packages/frontend/src/components/ui/Modal.test.tsx` (modified)
  - **Acceptance criteria:**
    - `size` union becomes `'sm' | 'md' | 'lg' | 'xl' | 'report'`; `sizeStyles` gains `report: 'max-w-7xl'` (1280px, comfortably inside the 1440px target in X-6).
    - Default remains `'md'`; the four existing size→class mappings are byte-for-byte unchanged.
    - New cases: `it('applies max-w-7xl for size="report"')` and `it('still applies max-w-4xl for size="xl"')` — the second is a regression guard on the existing mapping.
    - Existing `max-h-[calc(100vh-4rem)]` cap and internal scroll are retained, so a long report scrolls inside the modal (already covered by the `U4.4 — capped modal height` describe block).
    - Escape and backdrop dismissal continue to work at the new size; add `it('closes on Escape at size="report"')` — note that **Escape is currently untested** for any size, so this adds real coverage for PR-1.
  - **Non-breaking note:** Additive union member plus one new map key. No existing call site passes `'report'`, so every current modal renders identically.
  - **Out of scope:** The report content itself (T28).

- [x] **T8. Extract a shared date formatting helper**
  - **Implementation note (deliberate refinement of "reproduce the existing pattern"):** the existing local helpers do `new Date(str).toLocaleDateString(...)`. For a bare `YYYY-MM-DD` string — which is how the API serializes every `date` column, including `expenseDate` — that parses as UTC midnight and renders **the previous day** west of UTC (verified: `2024-01-15` → `Jan 14, 2024` under `TZ=America/Los_Angeles`). The helper therefore formats bare date strings with `timeZone: 'UTC'`; full timestamps and `Date` objects keep local-time behaviour like the originals. Output is identical to the existing pattern in UTC and in Kyiv, so it only differs where the existing pattern is wrong. Locale selection follows `utils/currency.ts` (`startsWith('uk')`), slightly more tolerant than the originals' `=== 'uk'`. The 25 tests were run under `TZ` = Europe/Kyiv, UTC, America/Los_Angeles, Pacific/Auckland, Pacific/Kiritimati, Pacific/Pago_Pago (UTC−11…+14) and pass in all of them.
  - **Spec reference:** §6 X-3
  - **Depends on:** none
  - **Files touched:**
    - `packages/frontend/src/utils/date.ts` (new)
    - `packages/frontend/src/utils/date.test.ts` (new)
  - **Acceptance criteria:**
    - Exports `formatDate(value: string | Date | null | undefined, lang: string): string` reproducing the dominant existing pattern — `toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' })` as used in `ProjectDetail.tsx:659–667` and `MilestoneList.tsx:59–66`.
    - Exports `formatDateShort` for dense chart axis labels (month + day).
    - Null, undefined, empty string, and unparseable input all return `''` rather than `"Invalid Date"`.
    - Unit tests cover `en` and `uk` locales plus every empty/invalid input case.
  - **Non-breaking note:** New file with **no call sites changed**. The nine existing local `formatDate` implementations are deliberately left in place; migrating them is unrelated refactoring that would touch nine tested components. Report components (Phase 4–5) import this helper from the start, satisfying X-3 for new code.
  - **Out of scope:** Migrating existing components to the shared helper.

### Phase 0b — "Exclude from reporting" flag (added after review)

Added at the maintainer's request while T14 was being approved: a renovator can opt a project out of **portfolio** analytics, defaulting to included. Spec: DM-7, RR-10. The flag is a pure data-model addition (T51, T52), one optional form control (T53), and a filter in the portfolio query (added to T18). It never affects the project's own execution report (T16, T17). The pure metric kernel (T9–T14) is unaffected: it receives whatever project list it is given, and the exclusion is applied upstream in the query so every panel and every cohort baseline stays consistent.

- [x] **T51. Add `exclude_from_reporting` to the Project entity and migration**
  - **Spec reference:** §2 DM-7; §5 RR-10
  - **Depends on:** none
  - **Files touched:**
    - `packages/backend/src/entities/Project.ts` (modified — add `excludeFromReporting: boolean`)
    - `packages/backend/src/migrations/<timestamp>-AddExcludeFromReportingToProjects.ts` (new)
  - **Acceptance criteria:**
    - Column added as `@Column({ name: 'exclude_from_reporting', type: 'boolean', default: false })` — **NOT NULL with default `false`**, so every existing row is included in portfolio analytics without a data backfill and the property is always a boolean (never `null`) on read.
    - Migration follows the T1/T4 convention (`<timestamp>-AddExcludeFromReportingToProjects.ts`, class `AddExcludeFromReportingToProjects<timestamp>`, `name` set, raw `queryRunner.query()` SQL, `down` drops the column). The SQL must match what `synchronize` emits for the decorator (`ALTER TABLE "projects" ADD "exclude_from_reporting" boolean NOT NULL DEFAULT false`) so dev and production schemas do not drift.
    - `up` → `down` → `up` verified manually on a throwaway database. The `migration.test.ts` discovery-test criterion is skipped by the T1/T4 precedent (`getMigrationPaths()` is private and returns `[]` under `VITEST`).
    - `npm run test --workspace=backend` passes unchanged otherwise.
  - **Non-breaking note:** Additive column with a default; no existing query selects it and every existing row reads `false`.
  - **Out of scope:** Route plumbing (T52), the UI control (T53), the portfolio filter (T18).

- [ ] **T52. Accept and return `excludeFromReporting` through ProjectService and the projects routes**
  - **Spec reference:** §2 DM-7
  - **Depends on:** T51
  - **Files touched:**
    - `packages/backend/src/services/ProjectService.ts` (modified — create/update data interfaces and assignment)
    - `packages/backend/src/routes/projects.ts` (modified — destructure and validate on `POST /` and `PUT /:id`)
    - `packages/backend/src/routes/README.md` (modified)
    - `packages/backend/src/routes/projects.test.ts` (modified)
  - **Acceptance criteria:**
    - Inline validation in the existing style: when `excludeFromReporting` is present it must be a boolean, otherwise `400 { error: 'Invalid excludeFromReporting' }`. Absent leaves the stored value untouched on `PUT`, and defaults to `false` on `POST`. There is no `null`: clearing the flag means sending `false`.
    - `GET /api/projects/:id` and `GET /api/projects` include `excludeFromReporting` in the response.
    - New cases (supertest, same pattern as the `areaSqm (DM-1)` cases from T2): `test('defaults excludeFromReporting to false on create')`, `test('should persist excludeFromReporting true on create')`, `test('should toggle excludeFromReporting on update')`, `test('should reject a non-boolean excludeFromReporting')`, `test('leaves excludeFromReporting unchanged when omitted on update')`.
  - **Non-breaking note:** Optional on input; responses gain one key which no current consumer reads.
  - **Out of scope:** The UI control (T53); the portfolio filter (T18).

- [ ] **T53. Add the "Exclude from reporting" checkbox to the project UI**
  - **⚠️ Open question for the maintainer (do not decide silently):** the request says "a checkbox in project details". That can mean (a) a checkbox on the project **create/edit form** (`ProjectForm.tsx`, consistent with T3's `areaSqm` field and the only place project fields are edited today), or (b) a toggle on the read-only **project detail page** (`ProjectDetail.tsx`, 1302 lines, which has no inline-edit pattern for project fields and would need its own save call). Option (a) is the smaller change and the plan below assumes it; confirm before implementing. If (b) is wanted, this task grows and should be split.
  - **Spec reference:** §2 DM-7; §5 RR-10
  - **Depends on:** T52
  - **⚠️ Depends on T52 — do not commit/push before T52 lands.** Without it the backend silently discards the value, so the checkbox would appear to save and then reset on reload.
  - **Files touched (assuming option a):**
    - `packages/frontend/src/pages/ProjectForm.tsx` (modified — add to `ProjectFormData`, the field list and the submit payload)
    - `packages/frontend/src/pages/ProjectForm.test.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified — `projectForm.excludeFromReporting`, `projectForm.excludeFromReportingHelp`)
  - **Acceptance criteria:**
    - A checkbox labelled "Exclude from reporting", **unchecked by default** (project is included unless the user deliberately opts out). Help text states the consequence precisely: the project is left out of portfolio analytics (status summary, KPIs, charts and cohort averages), while its own project report remains available.
    - Edit mode pre-populates from the loaded project. The value is always submitted as a boolean (`true`/`false`), so unchecking an excluded project submits `false` and genuinely re-includes it (unlike the T3/T6 optional fields, there is no omit-to-clear problem because the value is never `null`).
    - New cases in `ProjectForm.test.tsx`, using the `renderAtRealRoutes` helper from T3 (the original `renderWithRouter` mounts `/projects/new` as id `"new"`; see T3's test-suite finding): `it('defaults the checkbox to unchecked')`, `it('submits excludeFromReporting true when checked')`, `it('pre-populates the checkbox for an excluded project')`, `it('submits false when an excluded project is unchecked')`.
    - Reuse an existing checkbox primitive in `components/ui/` if one exists; otherwise a plain `<input type="checkbox">` styled like the rest of the form. Do not add a new primitive for one control.
    - All strings via `useTranslation()`, with `uk.json` parity (X-2).
  - **Non-breaking note:** One optional control on an existing form; required-field validation and the rest of the submit contract are unchanged.
  - **Out of scope:** Any indicator on the project list/detail showing a project is excluded (see O5); the portfolio filter (T18).

---

## Phase 1 — Report contract and pure metric kernel

The core of the plan. Every task here adds a **pure module with no TypeORM import**, so its tests run without a database and the metric definitions in spec §3 become executable. Each metric family is its own file, which keeps tasks session-sized and lets these land in any order after T9 without merge conflicts.

- [x] **T9. Define the report DTO contracts**
  - **Implementation note:** `tsconfig.json` excludes `*.test.ts` and vitest does not typecheck, so the `satisfies`/`expectTypeOf` assertions do **not** fail `npm run build` or `vitest --run` by themselves. They were verified by compiling `src/services/reports/*.ts` (tests included) with a throwaway tsconfig; deleting `committedTotal` from the header produced 5 compile errors. The test also carries runtime assertions so `vitest --run` stays meaningful. Beyond the listed names, the contract adds `IsoDate`, `ReportProjectStatus`, `ReportMilestoneStatus`, `ReportBudgetCategory`, `BudgetHealth`, `OutlierSuppressionReason` and `ProjectDeviation`. Status/category types are string-literal unions rather than entity imports so the module stays TypeORM-free; the test pins them to the entity enums via `` `${Enum}` `` type equality. `realizedToDate`/`committedTotal` live on `ProjectReportHeader` only, not duplicated on `BurndownSeries`. Shapes for T10–T14 outputs (e.g. `BurndownSeries`, `CohortStats`, `ProjectDeviation`) are a first cut and may be adjusted by those tasks.
  - **Spec reference:** §3 (whole section); §6 X-4
  - **Depends on:** none
  - **Files touched:**
    - `packages/backend/src/services/reports/contracts.ts` (new)
    - `packages/backend/src/services/reports/contracts.contract.test.ts` (new)
  - **Acceptance criteria:**
    - Type-only module (no runtime logic) declaring `ProjectReport`, `ProjectReportHeader`, `ProjectProgress`, `MilestoneReportRow`, `BurndownSeries`, `BurndownPoint`, `SpendSlice`, `PortfolioReport`, `PortfolioKpis`, `StatusSummaryRow`, `CohortStats`, `ProjectBubblePoint`, `PortfolioFilters`, and `SizeCohort`.
    - Field names encode §3's distinctions explicitly and unambiguously: `realizedToDate` and `committedTotal` are **separate fields** (DM-3), never collapsed; `totalActual`, `totalEstimated`, `varianceAbsolute`, `variancePercent`, `budgetHealth: 'ok' | 'warning' | 'critical'`.
    - `MilestoneReportRow` includes `isUnassigned: boolean` so the Unassigned bucket (§3) is a first-class row rather than a magic `null` id.
    - `SizeCohort = 'small' | 'medium' | 'large' | 'unknown'`, where `'unknown'` is the "no area recorded" bucket DM-1 requires be visible rather than dropped.
    - A doc comment on each money field naming its §3 definition, so the contract is self-documenting at the point of use.
    - `contracts.contract.test.ts` asserts structural guarantees that a reviewer could otherwise regress: a `satisfies`-checked example object compiles, and `realizedToDate`/`committedTotal` are both present and independently assignable. TypeScript-only assertions are acceptable here — the test's job is to fail the build if the contract is flattened.
  - **Non-breaking note:** New types-only file, imported by nothing yet. Zero runtime footprint; cannot affect behavior.
  - **Out of scope:** Any computation (T10–T14), the frontend mirror (T21).

- [x] **T10. Pure money and budget-health metrics**
  - **Implementation note:** "dated budget items" in `realizedToDate` is read through DM-2: an item's effective date is `expenseDate ?? createdAt`, so every persisted item counts as realized and only an item with neither date (impossible for a real row) is committed-only. The alternative reading (only items with an explicit `expense_date`) would make `realizedToDate` disagree with the T13 actual-burndown line, which uses the same `created_at` fallback. `computeVariance` returns `{ varianceAbsolute, variancePercent }` (names match `ProjectReportHeader`) and gives a `null` percent for any non-positive estimate, not just zero, mirroring the `> 0` guard in `checkBudgetAlerts`. `classifyBudgetHealth` uses the original's exact expression, and a sweep test compares it against a verbatim copy of the rule. Money inputs accept `number | string | null | undefined` (pg decimals are strings); non-numeric values count as 0. Date inputs that are empty or unparseable count as undated.
  - **Spec reference:** §3 (total actual cost, estimated budget, task cost, budget health); §2 DM-3
  - **Depends on:** T9
  - **Files touched:**
    - `packages/backend/src/services/reports/metrics/money.ts` (new)
    - `packages/backend/src/services/reports/metrics/money.test.ts` (new)
  - **Acceptance criteria:**
    - `computeVariance(totalActual, totalEstimated)` returns absolute and percent variance; percent is `null` when `totalEstimated === 0` (never `Infinity` or `NaN` reaching the UI).
    - `classifyBudgetHealth(totalActual, totalEstimated)` reproduces `BudgetService.checkBudgetAlerts` (`:273–300`) exactly: `> 20%` → `critical`, `> 10%` → `warning`, else `ok`. Underspend is **not** flagged, matching the documented existing rule in §3.
    - `splitRealizedVsCommitted(tasks, budgetItems)` returns `{ realizedToDate, committedTotal }` where `committedTotal` matches `budgets.total_actual` (every task's `actual_price` regardless of status, per `TaskService.ts:260–274`) and `realizedToDate` counts only tasks with a non-null `completed_date` plus dated budget items.
    - `test('classifies 20.0% overspend as warning, not critical')` pins the boundary as strictly-greater-than, matching the existing `> 20` comparison.
    - `test('returns null variance percent for a zero estimate')`.
    - `test('committedTotal includes incomplete tasks while realizedToDate excludes them')` — the DM-3 consequence, asserted directly.
    - Functions accept plain input shapes (arrays of `{ actualPrice, completedDate }` etc.), **not** TypeORM entities, so tests need no database.
  - **Non-breaking note:** New module with no callers. `BudgetService` is not modified — this duplicates the threshold rule deliberately rather than refactoring shared code, so no existing budget behavior or test can regress. §3 requires reports not compute a competing *total*; the health *thresholds* are a classification, and T16 sources the total from `budgets.total_actual`.
  - **Out of scope:** Reading from the database (T16); the frontend health indicator (T29).

- [x] **T11. Pure schedule and duration metrics**
  - **Implementation note:** every input is reduced to a whole calendar-day number (UTC epoch days) before subtracting, so results do not depend on the process timezone or DST. `YYYY-MM-DD` strings are taken literally; `Date` objects and date-time strings use their local calendar date (same convention as `checkOverdueMilestones`'s `setHours(0,0,0,0)`). For date columns this is identical to `getForecastVarianceDays`' `Math.round(ms / day)`; a test compares against a verbatim copy. It differs only for time-of-day inputs, which date columns never produce. `isOverdue` = no completed date AND target strictly before `today`: due today is not overdue, and a milestone completed late is not overdue (its lateness is `scheduleVarianceDays`). `projectDurationDays` switches on the presence of `actualEndDate` (no status parameter) and returns the raw difference, so it can be negative for a not-yet-started project; T16 decides presentation. Unparseable or impossible dates (e.g. `2026-02-30`) give `null`/`false`, never `NaN`. Verified under `TZ` = Europe/Kyiv, UTC, America/Los_Angeles, Pacific/Auckland, Pacific/Kiritimati, Pacific/Pago_Pago.
  - **Spec reference:** §3 (milestone schedule variance, overdue, project duration)
  - **Depends on:** T9
  - **Files touched:**
    - `packages/backend/src/services/reports/metrics/schedule.ts` (new)
    - `packages/backend/src/services/reports/metrics/schedule.test.ts` (new)
  - **Acceptance criteria:**
    - `scheduleVarianceDays(targetDate, completedDate)` matches `MilestoneList.getForecastVarianceDays` (`:90–97`) exactly — `completed - target` in whole days, negative meaning early, `null` when `completedDate` is absent.
    - `isOverdue(targetDate, completedDate, today)` is computed **purely from dates** and never reads `MilestoneStatus`, per §3. Accepts `today` as a parameter so tests are deterministic (no `Date.now()` inside).
    - `projectDurationDays(startDate, actualEndDate, today)` returns `actualEnd - start` when completed, otherwise `today - start`. `plannedDurationDays(startDate, estimatedEndDate)` returns `estimatedEnd - start`.
    - `test('computes overdue from dates even when status is not overdue')` — the guardrail for the §3 rule, and directly relevant because `MilestoneStatus.OVERDUE` is never written by any code path.
    - `test('reports a milestone completed before its target date as negative variance')`.
    - Tests cover a DST boundary to confirm whole-day rounding does not drift by one.
  - **Non-breaking note:** New module, no callers. `MilestoneList.tsx` is not touched, so the frontend's current status-based overdue check is left exactly as-is (see optional O2).
  - **Out of scope:** Changing `MilestoneList`'s overdue check (O2); writing `MilestoneStatus.OVERDUE` (§7 recommendation, deferred).

- [x] **T12. Pure progress metrics**
  - **Implementation note:** exports `milestoneCountProgress`, `costWeightedProgress` and a convenience `computeProgress` that returns the `ProjectProgress` contract shape (both percents plus the milestone counts). `costWeightedProgress` returns a percent (D3's ratio times 100), **unrounded** (the UI formats it; only the count measure rounds, because that rounding is inherited from the dashboard), and `null` for any non-positive `totalEstimated`, not just zero, consistent with T10. Inputs are `{ status, actualCost }` per milestone, where `actualCost` is the §3 milestone actual computed by the caller (T16); the Unassigned bucket has no status and must not be passed in. Only `status === 'completed'` counts as finished. The small money-coercion helper is duplicated privately from `money.ts` rather than exporting it, to stay inside this task's file list; T16 may consolidate. `MilestoneStatus` enum members are assignable to the input's `status` type (checked with a throwaway compile).
  - **Spec reference:** §4 PR-4; §7 "Add cost-weighted progress"
  - **Depends on:** T9, T10
  - **Files touched:**
    - `packages/backend/src/services/reports/metrics/progress.ts` (new)
    - `packages/backend/src/services/reports/metrics/progress.test.ts` (new)
  - **Acceptance criteria:**
    - `milestoneCountProgress(milestones)` reproduces `MilestoneService.calculateProgress` (`:148–166`) exactly, including `Math.round` and returning `0` for an empty list — this is PR-4's "current definition" and must stay identical so the report agrees with the dashboard.
    - `costWeightedProgress(milestones, totalEstimated)` implements **D3** exactly: the summed actual cost of milestones whose status is `completed`, divided by `budgets.total_estimated`.
    - Returns `null` when `total_estimated` is zero. **Not clamped to 100** — a value above 100 percent is a legitimate, meaningful reading (D3).
    - Both figures are returned as distinctly named fields, satisfying PR-4's requirement that they be labeled separately.
    - `test('reports 100% milestone progress for a single completed milestone')` — encodes the known-misleading behavior PR-4 calls out as visible on the live dashboard, so the report is provably consistent with it rather than accidentally diverging.
    - `test('reports cost-weighted progress below milestone progress when the completed milestone is cheap')` — demonstrates the two numbers diverging, which is the entire point of PR-4.
    - `test('returns above 100 percent when completed milestones exceed the estimate')` — pins the no-clamp rule from D3.
    - `test('returns null cost-weighted progress when total_estimated is zero')`.
    - `test('excludes incomplete milestones from the numerator')`.
  - **Non-breaking note:** New module, no callers. `MilestoneService.calculateProgress` is duplicated rather than refactored, so the existing dashboard progress path and its tests are untouched.
  - **Out of scope:** Estimate-at-completion forecast (optional O1); per-milestone task progress rollup (T16).

- [x] **T13. Pure burndown series builder**
  - **Decision (Opus consult, maintainer-approved, T13):** the plan left gaps; this design was recommended and approved. Exports `buildPlannedLine(totalEstimated, start, end, today?)`, `buildActualRemainingLine(totalEstimated, tasks, budgetItems, start, today)`, `buildRemainingTaskLines(tasks, start, today)` (both D4 series in one pass, identical dates) and a top-level `buildBurndown(input): BurndownSeries`. Rules:
    - **Planned clamp:** `buildPlannedLine` takes an optional `today`; when it is past the end date a `{ today, 0 }` point is added (the plan's signature had no `today`, so this is how the clamp test is met). `[]` when start/end is missing or invalid, end is not after start, or the estimate is not positive.
    - **Event lines** (actual remaining, task count, task value): events grouped per calendar day, ascending; a start anchor only when the start is valid and strictly before the first event (spend before the start gets no anchor); last value carried forward to `today` when `today` is later; events are never cut off at `today`, so the actual line ends at `totalEstimated - realizedToDate` (T10).
    - **Overspend:** `actualRemaining` is **not clamped** and goes negative; a negative cost (refund) raises it. Zero-amount events are dropped so they cannot create a flat non-empty line.
    - **Task lines:** start from ALL tasks (count; sum of `actualPrice`), step down at each `completedDate`, end at the incomplete tasks. "Completed" = has a `completedDate` (as in T10), not a status. Both lines are `[]` together when no task has a `completedDate`.
    - **Empty states:** `actualRemaining` is `[]` with no positive estimate or no non-zero dated spend. A missing start/end only empties `planned`; the data-driven lines are still built.
    - **`today`:** `buildBurndown` returns `todayMarker` as normalized `YYYY-MM-DD` and throws `RangeError` for a missing/invalid `today` (a caller bug, not a data state). The individual builders treat an invalid `today` as "no carry-forward".
    - Date/money helpers are private copies (same calendar-day convention as `schedule.ts`) to stay inside the file list. `contracts.ts` got a comment-only update documenting the clamp, the no-budget empty case, and the negative-value meaning.
  - **Notes for later tasks:** (1) The four lines do not share a date grid, so the T24/T32/T33 charts must use a **time/day-number X axis with one shared domain**, not a categorical axis, or points and the `ReferenceLine x={today}` marker will be misplaced. (2) A reopened task keeps its `completedDate` (`TaskService.updateTask` never clears it), so it still counts as completed here and in T10; consistent but arguably wrong, and out of scope. (3) Cumulative subtraction can differ from T10's sums by float noise; compare with `toBeCloseTo`.
  - **Spec reference:** §4 PR-6, PR-7; §1 "Burndown baseline"; §2 DM-2, DM-3
  - **Depends on:** T9, T10
  - **Files touched:**
    - `packages/backend/src/services/reports/metrics/burndown.ts` (new)
    - `packages/backend/src/services/reports/metrics/burndown.test.ts` (new)
  - **Acceptance criteria:**
    - `buildPlannedLine(totalEstimated, startDate, estimatedEndDate)` returns a straight line from the estimate at start to zero at estimated end, per the §1 baseline decision.
    - Per **D4**, the time burndown returns **two series from one call** — `remainingTaskCount` and `remainingTaskValue` — over the same date span, so the UI toggle in T33 is a pure render switch with no refetch. `test('returns both remaining count and remaining value series')`.
    - `buildActualRemainingLine(...)` builds a cumulative-spend-subtracted series from dated budget-item spend and task completion dates. Budget items with a null `expense_date` **fall back to `created_at`** (DM-2). Tasks with no `completed_date` are excluded from the series and surface in `committedTotal` only (DM-3).
    - `todayMarker` is returned as data, and `today` is an injected parameter — never read from the clock inside the function.
    - `test('falls back to created_at for budget items with no expense date')`.
    - `test('excludes incomplete tasks from the actual line so it does not reach the committed total')` — asserts the DM-3 consequence PR-6 requires be explained in the UI.
    - `test('returns an empty series rather than throwing when there is no dated spend')` — feeds PR-10's "no dated spend" state.
    - `test('clamps the planned line at zero when today is past the estimated end date')`.
    - Spend on the same calendar date is aggregated into one point; output is sorted ascending by date.
  - **Non-breaking note:** New module, no callers, no clock or database access.
  - **Out of scope:** Rendering (T32, T33); mutable-baseline handling, which §9 accepts as a known v1 risk.

- [x] **T14. Pure size-cohort and outlier statistics**
  - **Decision (Opus consult, maintainer-approved, T14):** the plan did not define what an outlier is or how per-sq.m. averages are formed; this design was recommended and approved.
    - **Outlier rule (RR-8):** a **completed** project is flagged when its **cost per sq.m. or days per sq.m. is strictly more than 25% above or below** its cohort average (`OUTLIER_THRESHOLD_PERCENT`, one exported constant), provided the cohort has at least 4 completed projects (`MIN_COMPLETED_FOR_OUTLIERS`). Both directions count. The project is part of its own baseline. Raw cost and raw duration deviations are reported but never flag, because a cohort band spans a wide size range (medium = 1.8×) and raw cost would flag size, not performance. In-progress projects get deviations but are never flagged. `daysPerSqm` additionally needs ≥4 completed projects with a usable duration (`durationSampleCount`). Rejected: z-score (cannot fire below 6 projects: max |z| = (n−1)/√n), IQR fences (quartile method ambiguity at n=4–10), leave-one-out baseline (differs from the average shown in RR-7).
    - **"Average per sq.m." = mean of per-project ratios** (each project's cost / area, and duration / area), not total/total. One definition for both RR-5 (`averageCostPerSqm(projects)`, exported) and RR-7.
    - **Baseline = `status === 'completed'` only**; archived/planning/on-hold/active are never in it. `computeCohortStats` always returns four entries in the order small, medium, large, unknown. The `unknown` cohort gets counts only (all averages `null`) and is always suppressed with reason `'insufficient_sample'`, so the UI must tell "no area" from "small sample" by `cohort === 'unknown'`. `computeDeviations(project, cohorts)` looks the cohort up itself and returns `null` only when there is no baseline (unknown cohort, or no completed project in the cohort).
    - **Inputs:** `{ status, areaSqm, totalActual, durationDays }`, with `durationDays` precomputed by the caller via T11 (so this module needs no `today`). A completed project with no `actual_end_date` should be passed `durationDays: null` (T18 note).
    - **Contract changes (additive, `contracts.ts`):** new `OutlierMetric` type; `ProjectDeviation.outlierMetrics` (which metrics triggered the flag, so the UI can say "cost per sq.m. 38% above average"); `CohortStats.durationSampleCount`; doc comments now state the mean-of-ratios definition. The T9 contract test's two example objects each gained one property; no assertion changed.
  - **Residual risks:** 25% is a judgment call (tune the constant); a very small project can dominate a small cohort's mean of ratios; days per sq.m. is not linear in area (fixed overhead), accepted for v1 per §9.
  - **Spec reference:** §3 (size cohorts, cohort baseline); §5 RR-7, RR-8
  - **Depends on:** T9
  - **Files touched:**
    - `packages/backend/src/services/reports/metrics/cohorts.ts` (new)
    - `packages/backend/src/services/reports/metrics/cohorts.test.ts` (new)
  - **Acceptance criteria:**
    - `classifyCohort(areaSqm)` implements §3's thresholds exactly: `< 50` small, `50 <= area <= 90` medium, `> 90` large, and `null`/`undefined` → `'unknown'`. Boundary tests at exactly 50 and exactly 90 assert the inclusive medium band.
    - Per **D5**, a project's total cost for all cohort math is `budgets.total_actual`, which **includes** cost on tasks and budget items with a null `milestone_id`. Unassigned cost is never netted out of a cohort figure. `test('includes unassigned cost in a project total used for cohort averages')`.
    - `computeCohortStats(projects)` returns per cohort: project count, average and median total cost, average cost per sq.m., average duration in days, average days per sq.m. (RR-7).
    - **Averages are computed from completed projects only** (§3 cohort baseline). In-progress projects are returned in the payload for plotting but excluded from every average. `test('excludes in-progress projects from cohort averages')` is the guardrail for the §3 rationale that partially-spent projects otherwise drag averages down.
    - `computeDeviations(project, cohortStats)` returns deviation from the cohort average for cost and duration, in both raw and per-sq.m. terms (RR-8).
    - Outlier flagging is **suppressed** when a cohort has fewer than four completed projects, and the return value carries a machine-readable reason (e.g. `suppressed: true, reason: 'insufficient_sample'`) so RR-8's required explanation is rendered from data, not hardcoded in the UI. `test('suppresses outlier flags for a cohort with three completed projects')`.
    - Median is exact for both even and odd counts.
    - Projects with no area never reach `classifyCohort`-derived per-sq.m. math; they land in `'unknown'` and are counted (DM-1).
  - **Non-breaking note:** New module, no callers, no database access.
  - **Out of scope:** Querying projects (T18); rendering (T44, T45).

---

## Phase 2 — Backend report services and endpoints

- [x] **T15. Add a `reports` config section with a disabled-by-default flag**
  - **Spec reference:** §6 X-4 (enabling additive wiring); non-breaking strategy for T17, T19
  - **Depends on:** none
  - **Files touched:**
    - `packages/backend/src/config/index.ts` (modified — add `reports: { enabled: boolean }`)
    - `packages/backend/src/config/index.test.ts` (new)
    - `.env.example`, `.env.production.example` (modified — document `REPORTS_ENABLED`)
  - **Acceptance criteria:**
    - `config.reports.enabled` reads `process.env.REPORTS_ENABLED === 'true'` and **defaults to `false`**.
    - Follows the existing pattern of a typed section on the `Config` interface with `process.env` read only inside `config/index.ts`, per `.kiro/steering/structure.md`.
    - Tests: `test('defaults reports.enabled to false')`, `test('enables reports when REPORTS_ENABLED is "true"')`, `test('treats any other value as false')`.
    - Note in the acceptance review that this is a plain config flag, **not** Unleash — the Unleash spec is unstarted, and reporting must not depend on it.
  - **Non-breaking note:** New config section with a `false` default. No behavior changes anywhere until T17 reads it. This flag is what makes T17 and T19 safe to merge before the UI exists.
  - **Out of scope:** Frontend flag (T22); flipping the default (T50).

- [x] **T16. Implement `ProjectReportService`**
  - **Maintainer decisions (binding, T16):**
    1. **Unassigned row:** `name: 'unassigned'` (matches the `SpendSlice` key), `orderIndex: null`, `status: null`, `isOverdue: false`; always emitted, even when empty.
    2. **`spendByMilestone`:** one slice per milestone in `order_index` order, plus Unassigned always last, even at zero cost.
    3. **`spendByCategory`:** only categories with non-zero spend, in enum order (budget items only, `itemsOnly: true`).
    4. **Labels:** milestone slices use the milestone name; category slices use the category key (the UI translates); for `other`, `custom_category`, falling back to `'other'` when null/blank.
    5. **No budget row:** zeros for the header money fields, `budgetHealth: 'ok'`, `variancePercent: null`, empty burndown lines.
    6. **`other` category slices:** one slice per distinct trimmed `custom_category` label inside `other` (case-sensitive match), sorted by label. A blank/null label falls back to `'other'` with key `other`; named groups use key `other:<label>`; every slice carries `category: 'other'`.
  - **Accepted implementation notes (T16):** `completedTaskCount` counts tasks with `status === 'completed'` (matches `MilestoneService.calculateMilestoneProgress`; burndown and realized-to-date use `completedDate`). `committedTotal` equals `budgets.total_actual`; `realizedToDate` comes from T10's split of dated rows. With no budget row, decision 5 applies to the header money fields and burndown lines only; milestone rows and `spendByMilestone` still sum the tasks' own `actual_price`. Sums computed by the service are rounded to cents. `ProjectReportService` takes an optional clock in its constructor (`new ProjectReportService(() => Date)`) so `getProjectReport(projectId, ownerId)` keeps its signature; today is the local calendar date.
  - **Spec reference:** §4 PR-3 – PR-9; §2 DM-5; §6 X-5, X-7
  - **Depends on:** T1, T4, T9, T10, T11, T12, T13, T51
  - **Files touched:**
    - `packages/backend/src/services/ProjectReportService.ts` (new)
    - `packages/backend/src/services/ProjectReportService.test.ts` (new)
    - `packages/backend/src/services/index.ts` (modified — barrel export)
  - **Acceptance criteria:**
    - `getProjectReport(projectId: string, ownerId: string): Promise<ProjectReport>` — `ownerId` is **required, not optional**, unlike `ProjectService.getProject(id, ownerId?)`. A report must never be obtainable unscoped (X-5). Throws `Error('Project not found')` for a missing project, a wrong owner, or an invalid UUID, mirroring the existing indistinguishable-error convention at `ProjectService.ts:69–91`.
    - `totalActual` and `totalEstimated` are read **directly from the `budgets` row**, never recomputed (§3: "Reports must not compute a competing total"). `test('sources totalActual from budgets.total_actual rather than re-summing')`.
    - Assembles milestone rows sorted by `order_index` (PR-5) with target date, completed date, status, schedule variance from T11, task count, completed task count, and actual cost.
    - Always emits the **Unassigned** row for tasks and budget items with a null `milestone_id`, including when its total is zero (§3 requires it "always displayed"). `test('always includes an Unassigned row even when empty')`.
    - Emits `spendByMilestone` (PR-8) and `spendByCategory` (PR-9). Category slices cover **budget items only**, use `custom_category` as the label when `category === 'other'`, and carry a flag marking them as items-only so the UI cannot mislabel them as a slice of the same total.
    - Emits both burndown series from T13 and both progress figures from T12.
    - Satisfies DM-5 by returning milestone progress server-side, so the browser never recomputes it.
    - X-7: the service performs **no writes**. `test('performs no repository save or delete calls')` using `vi.spyOn` on the repositories.
    - PR-10 partial states: `test('returns a coherent report for a project with no budget')`, `test('...with no milestones')`, `test('...with one milestone and one task')`. Each asserts populated empty collections rather than thrown errors or nulls.
    - Follows the existing integration-test convention (real `AppDataSource`, seeded user/project, cleanup in `afterAll`).
    - **Ignores the `exclude_from_reporting` flag (DM-7, RR-10):** the flag only removes a project from the portfolio report; a project's own report must still be available. `test('returns a report for a project flagged excludeFromReporting')`.
  - **Non-breaking note:** New service, exercised only by its own tests. No existing service is modified — `BudgetService`, `TaskService`, and `MilestoneService` are read from via repositories, not changed. Nothing in the running app constructs this class until T17.
  - **Out of scope:** The HTTP route (T17); portfolio aggregation (T18).

- [x] **T17. Add the project report endpoint behind the config flag**
  - **Spec reference:** §4 PR-3 – PR-9; §6 X-4, X-5, X-7; §2 DM-4
  - **Depends on:** T15, T16
  - **⚠️ Land behind a disabled default.** Mount the router only when `config.reports.enabled` is true, so on `main` with `REPORTS_ENABLED` unset the endpoint returns the normal 404 and the app is byte-for-byte unchanged. T50 flips the default once the UI exists.
  - **Files touched:**
    - `packages/backend/src/routes/reports.ts` (new)
    - `packages/backend/src/index.ts` (modified — conditional `app.use('/api/reports', reportRoutes)`)
    - `packages/backend/src/routes/reports.test.ts` (new)
    - `packages/backend/src/routes/README.md` (modified)
  - **Acceptance criteria:**
    - `GET /api/reports/projects/:projectId` with per-route `authenticate` middleware, matching the existing per-route (not router-level) style in `routes/projects.ts`.
    - Passes `req.userId!` as `ownerId` (X-5). `it('returns 404 for a project owned by another user')` — asserts 404, not 403, consistent with the existing convention.
    - Errors follow the house shape: `404 { error: 'Project not found' }`, `500 { error: 'Failed to generate project report' }` with `console.error`.
    - Route is thin — all logic in `ProjectReportService`, per `.kiro/steering/structure.md`.
    - `it('rejects an unauthenticated request with 401')`.
    - Uses supertest with `vi.mock` on the service, following the pattern in `routes/documents.test.ts` (note that `routes/projects.test.ts` despite its location tests the service directly and is **not** the pattern to copy for HTTP-level assertions).
    - `it('is not mounted when config.reports.enabled is false')` — the guardrail for the flag itself.
  - **Non-breaking note:** New route file plus one flag-guarded `app.use` in `index.ts`. With the flag off, the Express middleware stack is identical to today. No existing route registration is reordered — important because `index.ts:53–69` mounts several routers on overlapping prefixes and order matters there.
  - **Out of scope:** Portfolio endpoint (T19); any frontend consumption (T27).

- [x] **T18. Implement `PortfolioReportService`**
  - **Maintainer decisions (binding, T18):**
    1. **Completed project with no `actual_end_date`:** for the D2 overlap span only, its end falls back to `estimated_end_date`. It is left out of BOTH numerator and denominator of the on-time rate (`onTimeCompletionRate` is `null` when no completed project has an end date). Its `durationDays` is `null` (T14 note).
    2. **Status summary:** one row per status in `filters.statuses`, in `ProjectStatus` enum order, zeros included; `archived` is absent unless selected.
    3. **Area-less projects (T9 contract extended by maintainer approval):** `PortfolioReport` gained `projectsWithoutArea: ProjectBubblePoint[]`; `projects` now holds only projects with a usable (positive) area. Area-less rows have `areaSqm: null`, `cohort: 'unknown'`, `deviation: null`. They still count in the status summary, `kpis.totalActualCost`, `activeProjectCount` and the `unknown` cohort's `projectCount` (D5); they feed no area-dependent figure (cost per sq.m., cohort averages). The edited assertion in `contracts.contract.test.ts` (`portfolio report > is assembled from the declared panels`) now expects the key list `cohorts, filters, kpis, projects, projectsWithoutArea, statusSummary`; the `portfolioReport` example object gained `projectsWithoutArea: []`. No other assertion changed.
  - **Accepted implementation notes (T18):** one SQL statement returns one lean row per project (no hydration, no per-project queries), so the query count is constant in the project count; statistics are delegated to T14. Constructor takes an optional clock like T16 (`new PortfolioReportService(() => Date)`, today = local calendar date). Span end is never earlier than the start (a not-yet-started project is a one-day span at its start). `statuses: []` matches nothing; a non-UUID `ownerId` gives an empty report; a malformed `from`/`to` throws `RangeError` (the route validates user input in T19). Duration uses status: completed projects use `actual_end_date`, all others use today; negative durations are `null`. Sums are rounded to cents; the on-time rate and averages are unrounded. `projects` and `projectsWithoutArea` are each sorted by start date, then name, then id. "No baseline" is `cohorts.every(c => c.completedCount === 0)`; the contract has no separate flag.
  - **Spec reference:** §5 RR-2, RR-4, RR-5, RR-6, RR-7, RR-8; §2 DM-4; §6 X-4, X-5, X-7
  - **Depends on:** T1, T9, T10, T11, T14, T51
  - **Added after review (DM-7, RR-10):** projects with `exclude_from_reporting = true` are filtered out **in the query**, before any aggregation, so that the status summary, KPIs, bubble points and cohort baselines all agree and an excluded project can never skew a cohort average. See the acceptance criteria below.
  - **Implementation inputs from T14 (approved design):** build one `CohortProjectInput[]` from the filtered set and pass it to `computeCohortStats`, `computeDeviations` and `averageCostPerSqm` (the RR-5 KPI, so the KPI and the cohort figures share one definition: mean of per-project ratios). `durationDays` comes from T11's `projectDurationDays`, but pass **`null` for a completed project that has no `actual_end_date`**, otherwise the fallback to "today" makes its duration grow every day. Baselines use the **filtered** project set, so the default trailing-12-month range shrinks samples; the response must let the UI tell "no area" apart from "small sample" via `cohort === 'unknown'` rather than via `suppressionReason`.
  - **Files touched:**
    - `packages/backend/src/services/PortfolioReportService.ts` (new)
    - `packages/backend/src/services/PortfolioReportService.test.ts` (new)
    - `packages/backend/src/services/index.ts` (modified — barrel export)
  - **Acceptance criteria:**
    - `getPortfolioReport(ownerId: string, filters: PortfolioFilters): Promise<PortfolioReport>`, with `ownerId` required (X-5). `test('never returns a project owned by another user')` seeds two users and asserts isolation.
    - Aggregation happens in SQL/TypeORM, not by materializing every project in memory (X-4). `test('issues a bounded number of queries regardless of project count')`.
    - Range filtering implements **D2**: a project is included when its active span **overlaps** the range, where the span is `start_date` → `actual_end_date` for completed projects and `start_date` → today otherwise. `test('includes a project whose span straddles the range start')`, `test('includes a long-running project that spans the entire range')`, `test('excludes a project that ended before the range began')`, `test('excludes a project that starts after the range ends')`.
    - **Archived projects are excluded unless explicitly selected** (RR-2). `test('excludes archived projects by default')`, `test('includes archived projects when the status filter names them')`.
    - Status summary returns counts and total portfolio value per status (RR-4).
    - KPIs: active project count, total portfolio actual cost, average cost per sq.m. across **completed projects that have an area**, and on-time completion rate defined as completed projects whose `actual_end_date <= estimated_end_date` (RR-5). `test('excludes projects without an area from average cost per sq.m.')`.
    - Bubble points carry project name, client, area, cost, duration, and status (RR-6). Projects with **no area are returned in a separate collection**, never omitted (RR-6, DM-1). `test('returns area-less projects in a separate list rather than dropping them')`.
    - **Excluded projects (DM-7, RR-10):** a project with `exclude_from_reporting = true` appears in **no** portfolio figure — not in the status summary counts or values, the KPIs, the bubble points, the no-area list, nor any cohort count, average or deviation. `test('excludes projects flagged excludeFromReporting from every panel')`, `test('includes a project by default when excludeFromReporting is false')`, `test('does not let an excluded project skew a cohort average')` (seed an extreme-cost excluded project beside normal ones and assert the cohort average ignores it).
    - Cohort stats and deviations delegate to T14's pure functions — no statistics are re-implemented here.
    - X-7: no writes. `test('performs no repository save or delete calls')`.
    - RR-9 states: `test('returns empty structures rather than throwing when no projects match')`, `test('signals that no baseline exists when no project is completed')`.
  - **Non-breaking note:** New service with no callers until T19. `ProjectService.listProjects` is not modified; this service queries repositories directly so the existing dashboard listing path is untouched.
  - **Out of scope:** The HTTP route (T19); URL filter state (T38).

- [x] **T19. Add the portfolio report endpoint with query validation**
  - **Maintainer decisions (binding, T19):**
    1. **Duplicate statuses** (`active,active`) are removed, keeping first-seen order; the echoed `filters.statuses` is the deduped list. Entries are trimmed; a blank entry (`a,,b`, `a,`) is a 400.
    2. **Repeated or non-string params** (`status=a&status=b`, `from=x&from=y`) → `400` (`Invalid project status` / `Invalid date format`); never silently ignored.
    3. **Default `from` = today − 12 months, day clamped to the end of a shorter month** (2028-02-29 → 2027-02-28). Today is the local calendar date.
    4. **One bound supplied:** the omitted bound takes its default literally against today (`from` = today − 12 months, `to` = today). A resulting reversed range is a `400`.
    5. **Reversed range message:** `400 { error: 'Invalid date range' }`.
    - Also settled: an absent or empty `status`/`from`/`to` counts as omitted; `to` equal to `from` is allowed; a future `to` is allowed; checks run in the order status → date format → range; `isIsoDate` is duplicated in the route file (the service's copy is private).
  - **Spec reference:** §5 RR-2, RR-3; §2 DM-4; §6 X-5
  - **Depends on:** T17, T18
  - **⚠️ Land behind the same disabled default as T17** (`config.reports.enabled`), for the same reason.
  - **Files touched:**
    - `packages/backend/src/routes/reports.ts` (modified — add the portfolio handler)
    - `packages/backend/src/routes/reports.test.ts` (modified)
    - `packages/backend/src/routes/README.md` (modified)
  - **Acceptance criteria:**
    - `GET /api/reports/portfolio?status=a,b&from=YYYY-MM-DD&to=YYYY-MM-DD` with `authenticate`.
    - Manual query validation in the existing inline style (no validation library is available): unknown status values → `400 { error: 'Invalid project status' }` via `Object.values(ProjectStatus).includes(...)`; malformed dates → `400 { error: 'Invalid date format' }`; `to` before `from` → `400`.
    - Omitted parameters resolve to the **D2 default range: trailing 12 months** (`from = today - 12 months`, `to = today`) and the default status set (everything except `archived`). `it('defaults to a trailing 12 month range when no range is supplied')`.
    - The resolved filters are **echoed in the response** so the frontend can reflect the applied defaults in the URL (RR-3). Without this echo the URL would omit the default range and a bookmark would silently re-resolve to a different window on a later date.
    - `it('rejects an unknown status value')`, `it('rejects a reversed date range')`, `it('echoes resolved filters in the response')`, `it('rejects an unauthenticated request with 401')`.
  - **Non-breaking note:** Adds one handler to the flag-guarded router created in T17. No change to `index.ts`.
  - **Out of scope:** Frontend filter UI (T40).

- [x] **T20. Expose milestone progress and timeline over HTTP**
  - **Maintainer decisions (binding, T20):**
    1. **`/progress` response shape:** `200 { "progressPercentage": <number> }` (not a bare number). `/timeline` returns `MilestoneService.getTimeline` unmodified.
    2. **Double-mount side effect accepted:** because `milestoneRoutes` is mounted on both `/api/projects` and `/api/milestones`, the new paths are also reachable as `/api/milestones/:projectId/timeline` and `/progress` (same as the existing `GET /:projectId/milestones`). Ownership is still enforced; left as is.
    3. **Collision check approach:** `routes/milestones.test.ts` mounts the project, milestone, task, budget, document, photo and resource routers in `index.ts` order on the same prefixes and asserts that `GET /api/projects/:id` and `PUT`/`POST …/complete`/`DELETE /api/milestones/:id` behave unchanged (`GET /api/milestones/:id` stays 404) and that the other `/api/projects/:projectId/*` routes remain reachable.
    4. Invalid, missing, or foreign project ids all return `404 { error: 'Project not found' }` (existing `getProject` convention); handler failures return `500 { error: 'Failed to get milestone timeline' }` / `{ error: 'Failed to calculate milestone progress' }`.
  - **Spec reference:** §2 DM-5
  - **Depends on:** T15
  - **Files touched:**
    - `packages/backend/src/routes/milestones.ts` (modified — add two GET handlers)
    - `packages/backend/src/routes/milestones.test.ts` (modified)
    - `packages/backend/src/routes/README.md` (modified)
  - **Acceptance criteria:**
    - `GET /api/projects/:projectId/timeline` returns `MilestoneService.getTimeline`, and `GET /api/projects/:projectId/progress` returns `calculateProgress` — both currently service-only with no route, which is precisely the DM-5 gap.
    - Ownership verified via `projectService.getProject(projectId, req.userId!)` before responding, matching the existing pattern in this file.
    - `it('returns 404 for a project owned by another user')`, `it('returns a zeroed timeline for a project with no milestones')` (mirroring the service's documented empty-list behavior).
    - Read-only handlers (X-7).
  - **Non-breaking note:** Two additive GET routes on an existing router. No existing handler is modified. Note that `milestoneRoutes` is mounted on **both** `/api/projects` and `/api/milestones` (`index.ts:56–57`), so confirm the new paths do not collide with `/api/milestones/:id` — hence anchoring them under the `projects/:projectId` prefix.
  - **Out of scope:** Writing `MilestoneStatus.OVERDUE` (§7 recommendation, see O2).

---

## Phase 3 — Frontend data layer and chart foundation

- [x] **T21. Mirror the report contracts on the frontend**
  - **Spec reference:** §3; §6 X-4
  - **Depends on:** T9
  - **Files touched:**
    - `packages/frontend/src/types/reports.ts` (new)
    - `packages/frontend/src/types/reports.contract.test.ts` (new)
  - **Acceptance criteria:**
    - Type-only mirror of `services/reports/contracts.ts`, with field names identical so a rename on either side is caught.
    - `reports.contract.test.ts` asserts parity by constructing fixtures that satisfy the frontend types and checking the field-name sets against a **checked-in JSON fixture generated from the backend contract**, so drift fails a test rather than surfacing as a runtime `undefined`. Assert at minimum that `realizedToDate` and `committedTotal` both exist and are distinct (DM-3), and that `SizeCohort` includes `'unknown'` (DM-1).
    - Document in a header comment that this is a deliberate duplication: there is **no shared types package** in this monorepo today, and entity shapes are already duplicated per file (`ProjectDetail.tsx:34–48`, `Dashboard.tsx:14–28`).
  - **Non-breaking note:** New types-only file in a **new `src/types/` directory**. This is a small deviation from `.kiro/steering/structure.md`, which does not list `types/` — flag it in review. Zero runtime footprint; no existing local interface is touched or consolidated.
  - **Out of scope:** Migrating existing duplicated interfaces into `src/types/`; introducing a shared package.

- [x] **T22. Add a frontend reports feature flag**
  - **Spec reference:** §6 X-4 (safe additive wiring)
  - **Depends on:** none
  - **Files touched:**
    - `packages/frontend/src/config/index.ts` (modified — add `reports: { enabled: boolean }`)
    - `packages/frontend/src/config/index.test.ts` (new)
    - `packages/frontend/.env.example` (modified — `VITE_REPORTS_ENABLED`)
  - **Acceptance criteria:**
    - `config.reports.enabled` reads `import.meta.env.VITE_REPORTS_ENABLED === 'true'`, defaulting to `false`.
    - Read only inside `src/config/index.ts`, never `import.meta.env` at call sites, per `.kiro/steering/structure.md`.
    - Tests: `it('defaults reports.enabled to false')`, `it('enables reports when VITE_REPORTS_ENABLED is "true"')`.
  - **Non-breaking note:** New config key with a `false` default; no consumer until T37 and T39. This is what lets the report UI merge to `main` invisibly.
  - **Out of scope:** Flipping the default (T50).

- [x] **T23. Install Recharts behind a wrapper boundary and make it testable in jsdom**
  - **Spec reference:** §6 X-1; decision D1
  - **Depends on:** none
  - **Files touched:**
    - `packages/frontend/package.json` (modified — add `recharts@^3.10.1`)
    - `package-lock.json` (modified)
    - `packages/frontend/src/components/reports/charts/chartLib.ts` (new — single re-export boundary)
    - `packages/frontend/src/components/reports/charts/chartLib.test.tsx` (new — render smoke test)
    - `packages/frontend/src/test/setup.ts` (modified — add a `ResizeObserver` stub)
  - **Acceptance criteria:**
    - `recharts@^3.10.1` installed per **D1**. Verify `npm install` completes with **no peer-dependency warnings**. Note Recharts declares `react-is` as a peer: the repo currently hoists `react-is@16.13.1`, which satisfies the `^16.8.0` branch of its range, but add `react-is@^18` explicitly to the frontend workspace so the version is deliberate and matches React 18.2 rather than being an incidental transitive.
    - **A `ResizeObserver` stub is added to `src/test/setup.ts`** — currently absent, and required. Recharts' `ResponsiveContainer` measures its parent, and jsdom reports every element as 0×0, so without this stub charts render **nothing** and every chart test in T24–T26 silently asserts against an empty container. The stub must report a fixed non-zero rect. Solving this here rather than rediscovering it three times is the main point of this task.
    - `chartLib.ts` is the **only** file in the repo that imports `recharts` by name; every chart component imports from it. Add a guard test asserting the boundary (e.g. scan `src/` for `from 'recharts'` and assert a single match), so replacing the library later is a one-file change.
    - Smoke test renders one trivial line chart and one trivial scatter chart, asserting real SVG nodes appear in the container — proving the jsdom setup works for both the standard and scatter code paths before any real panel depends on it.
    - A second smoke case fires `userEvent.click` on a rendered scatter point and asserts the handler receives the datum. This de-risks RR-6's click-to-navigate requirement, which is the single most likely thing to fail late.
    - `npm run build --workspace=frontend` succeeds. **Record the real bundle-size delta in the PR description** — D1 accepted Recharts' size (~151 KB gzipped full UMD, and v3 pulls Redux Toolkit and `react-redux` transitively) as a known trade-off, so the actual number must be visible rather than assumed.
    - Confirm `accessibilityLayer` is on by default in v3, and note in the PR that this is what discharges much of the keyboard-navigation criteria in T24–T26 and T43.
  - **Non-breaking note:** A dependency addition plus a new file imported by nothing shipped. Because no page imports it yet, tree-shaking keeps the production bundle effectively unchanged. The `ResizeObserver` stub is additive to `setup.ts` — confirm the existing frontend suite still passes, since that file is shared by every frontend test.
  - **Out of scope:** Actual chart components (T24–T26). Do **not** install Playwright or any browser-based visual testing (D6).

- [x] **T24. Line chart panel primitive**
  - **Spec reference:** §4 PR-6, PR-7; §6 X-6
  - **Depends on:** T21, T23
  - **Files touched:**
    - `packages/frontend/src/components/reports/charts/LineChartPanel.tsx` (new)
    - `packages/frontend/src/components/reports/charts/LineChartPanel.test.tsx` (new)
  - **Acceptance criteria:**
    - Renders multiple named series plus an optional vertical "today" reference marker, consuming `BurndownSeries` from T21. Built on Recharts `LineChart` with `ReferenceLine x={today}` for the marker (D1), imported via `chartLib.ts`.
    - Accepts an optional `yUnit` label and formatter so the same primitive serves both the money burndown (T32) and the two-unit time burndown (T33) without a fork.
    - Renders an explicit empty state when every series is empty, rather than an empty axis frame (PR-10).
    - Responsive: readable at 1440px, collapses to a single stacked column on mobile via Tailwind classes (X-6).
    - Axis labels use `formatDateShort` from T8 and `formatCurrency` from `utils/currency.ts` (X-3).
    - All strings via `useTranslation()` (X-2), with `uk.json` parity.
    - Tests: `it('renders one line per series')`, `it('renders the today marker when supplied')`, `it('renders an empty state for empty series')`.
  - **Non-breaking note:** New presentational component with no callers.
  - **Out of scope:** Data fetching (T27); burndown wiring (T32, T33).

- [x] **T25. Donut chart panel primitive**
  - **Spec reference:** §4 PR-8, PR-9
  - **Depends on:** T21, T23
  - **Files touched:**
    - `packages/frontend/src/components/reports/charts/DonutChartPanel.tsx` (new)
    - `packages/frontend/src/components/reports/charts/DonutChartPanel.test.tsx` (new)
  - **Acceptance criteria:**
    - Renders `SpendSlice[]` with a legend, percentage labels, and a **required caption prop** so PR-9's "budget items only" qualifier is structurally impossible to omit. Built on Recharts `PieChart` + `Pie` with `innerRadius` for the donut hole, plus `Legend` (D1), imported via `chartLib.ts`.
    - Zero-value slices are retained in the legend when flagged (so the Unassigned bucket stays visible per §3) but contribute no arc.
    - Empty state when all slices are zero (PR-10).
    - Reuses `utils/statusColors.ts` where slices map to statuses; otherwise a stable palette so the same category keeps its color between renders.
    - Tests: `it('renders one slice per non-zero entry')`, `it('keeps a zero-value slice in the legend when flagged')`, `it('renders the required caption')`, `it('renders an empty state when every slice is zero')`.
  - **Non-breaking note:** New presentational component with no callers.
  - **Out of scope:** Spend panels themselves (T34, T35).

- [x] **T26. Bubble chart panel primitive**
  - **Spec reference:** §5 RR-6; §1 "Bubble chart axes"
  - **Depends on:** T21, T23
  - **Files touched:**
    - `packages/frontend/src/components/reports/charts/BubbleChartPanel.tsx` (new)
    - `packages/frontend/src/components/reports/charts/BubbleChartPanel.test.tsx` (new)
  - **Acceptance criteria:**
    - X = area in sq.m., Y = total actual cost, bubble size = total actual cost, color = status, per §1. Built on Recharts `ScatterChart` with `ZAxis range={[min, max]}` supplying the size dimension and per-point `fill` for status color (D1), imported via `chartLib.ts`.
    - Hover tooltip shows project name, client, area, cost, and duration (RR-6), via a custom `Tooltip content` component.
    - Click invokes an `onSelect(projectId)` callback — the component does **not** navigate itself, keeping it presentational and testable.
    - Keyboard-accessible point selection, since click-to-navigate is a primary interaction. Recharts v3's `accessibilityLayer` is on by default and provides arrow-key traversal between points plus a live-region tooltip; verify it is active here and only add custom handling for what it does not cover (activating the focused point via Enter/Space).
    - Status colors sourced from `utils/statusColors.ts` so the chart matches badges elsewhere.
    - Tests: `it('renders one bubble per point')`, `it('calls onSelect with the project id on click')`, `it('shows name, client, area, cost, and duration in the tooltip')`, `it('renders an empty state with no points')`.
  - **Non-breaking note:** New presentational component with no callers.
  - **Out of scope:** The area-less project list beneath the chart (T43); navigation (T43).
  - **Decision note (user-approved):** `utils/statusColors.ts` only maps statuses to Badge variants, not chart-usable colors. To satisfy "status colors sourced from `statusColors.ts`", the status→chart-color mapping was added **to `utils/statusColors.ts`** (`STATUS_VARIANT_CHART_COLORS` and `getProjectStatusChartColor`, derived from `getProjectStatusVariant`, hex = the matching Tailwind 500 tokens) — a file outside this task's original **Files touched** list, added additively with new tests in `statusColors.test.ts`. `archived` intentionally shares the `completed` gray (both resolve to the `default` variant); the tooltip still shows the status text. `chartLib.ts` also gained a `useActiveTooltipDataPoints` re-export, used to know which bubble is keyboard-focused for Enter/Space activation.

- [x] **T27. `useProjectReport` data hook**
  - **Spec reference:** §4 PR-3 – PR-9; §6 X-4
  - **Depends on:** T21, T22
  - **Files touched:**
    - `packages/frontend/src/hooks/useProjectReport.ts` (new)
    - `packages/frontend/src/hooks/useProjectReport.test.ts` (new)
  - **Acceptance criteria:**
    - `useProjectReport(projectId: string | null, enabled: boolean)` returns `{ report, loading, error, reload }`.
    - Fetches `GET /api/reports/projects/:projectId` via `apiClient.get<ProjectReport>` — all API calls go through `utils/api.ts` per `.kiro/steering/structure.md`.
    - Fetches **only** when `enabled` is true and `projectId` is non-null, so opening `ProjectDetail` costs nothing until the modal is opened (X-4).
    - Surfaces a 404 as a typed not-found state rather than a thrown error.
    - Tests with `vi.mock('../utils/api')`, following the mocking pattern in `pages/ProjectDetail.test.tsx`: `it('does not fetch when disabled')`, `it('fetches once when enabled')`, `it('exposes an error state on failure')`, `it('refetches on reload')`.
  - **Non-breaking note:** New hook with no callers. Note there is no data-fetching library (no React Query) — this follows the repo's plain `useState` + `useEffect` convention.
  - **Out of scope:** Modal wiring (T28, T37).
  - **Decision note (user-approved):** `apiClient` threw a plain `Error` with no status, so a 404 could not be detected reliably (message matching would be fragile and would miss the flag-off Express 404). `utils/api.ts` therefore gained an additive `ApiError extends Error` with a `status` field, thrown from the `!response.ok` branch with the **same message as before** — a file outside this task's original **Files touched** list, covered by new cases in a new `utils/api.test.ts`. The hook returns `{ report, loading, error, notFound, reload }`: not-found is a separate `notFound: boolean` flag (set on `instanceof ApiError && status === 404`), and `error: string | null` is for real failures only (`null` on not-found).

---

## Phase 4 — Project execution report UI

**⚠️ Applies to T28 through T36:** these render inside a modal that no user can open until **T37** wires the Quick Stats affordance. Each is individually verifiable by component test and safe to merge, but none is manually verifiable in the running app until T37 lands. Do not treat "I couldn't click it" as a defect before T37.

- [x] **T28. `ProjectReportModal` shell**
  - **Implementation note:** props are `{ projectId: string | null; isOpen; onClose }`; `isOpen` is passed to `useProjectReport` as `enabled`. Content slots are `<section>` placeholders with stable test ids `project-report-{header,progress,milestones,budget-burndown,time-burndown,spend-by-milestone,spend-by-category}` inside `project-report-content`; T29–T36 fill one slot each. Error alert (`project-report-error`) shows a translated message plus a retry button wired to `reload`, and does not echo the raw server message so it stays localized; not-found renders a separate warning alert (`project-report-not-found`). Extra tests: close button, not-found, loading, retry, lazy fetch on open, null id, inside-click not closing, en/uk `reports.project` key parity.
  - **Spec reference:** §4 PR-1; §2 DM-6
  - **Depends on:** T7, T21, T27
  - **⚠️ Land with no caller until T37.** The component is exported but referenced only by its own test.
  - **Files touched:**
    - `packages/frontend/src/components/reports/ProjectReportModal.tsx` (new)
    - `packages/frontend/src/components/reports/ProjectReportModal.test.tsx` (new)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified — `reports.project.*` scaffold keys)
  - **Acceptance criteria:**
    - Uses `Modal` with `size="report"` from T7, driven by `isOpen`/`onClose`.
    - Dismissible via close button, backdrop click, and Escape (PR-1) — all three asserted, since Escape has no existing coverage anywhere.
    - Consumes `useProjectReport` and renders loading (`Spinner`), error (`Alert`), and not-found states. Blocks for the content panels are placeholders at this stage.
    - Vertical scroll works within the modal's existing height cap for content taller than the viewport.
    - Tests: `it('renders nothing when closed')`, `it('fetches and renders when opened')`, `it('closes on Escape')`, `it('closes on backdrop click')`, `it('renders an error alert when the fetch fails')`.
  - **Non-breaking note:** New component, no caller. `Modal` is consumed, not modified.
  - **Out of scope:** All content blocks (T29–T36); the entry point (T37).

- [x] **T29. Header block**
  - **Implementation note:** `ProjectReportHeader` takes `{ header: ProjectReportHeader }` (the payload's `header` block) and renders every figure and the health level straight from it; the 10/20 thresholds are not recomputed client-side. Health is an `Alert` (`success`/`warning`/`danger`, the `BudgetOverview` treatment) inside `project-report-budget-health` with a `data-health` attribute. A `null` (or non-finite) `variancePercent` renders as an em dash, as do missing start/estimated end dates; the actual end date row is omitted when `null`. Mounted by `ProjectReportModal` in the `project-report-header` slot only; other slots untouched. i18n under `reports.project.header.*` (en/uk parity, asserted).
  - **Spec reference:** §4 PR-3; §3 (budget health, total actual, estimated budget); §7 "Decide on resources explicitly"
  - **Depends on:** T28
  - **Files touched:**
    - `packages/frontend/src/components/reports/ProjectReportHeader.tsx` (new)
    - `packages/frontend/src/components/reports/ProjectReportHeader.test.tsx` (new)
    - `packages/frontend/src/components/reports/ProjectReportModal.tsx` (modified — mount the block)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified)
  - **Acceptance criteria:**
    - Renders project name, client name, status badge, start date, estimated end date, actual end date when present, current actual cost, estimated budget, variance in **both** absolute and percentage terms, and a budget health indicator on the 10/20 percent thresholds (PR-3).
    - Health indicator styling reuses the `warning`/`danger` treatment already in `BudgetOverview.tsx:53–73` so reports look consistent with the rest of the app.
    - Includes a short footnote stating that **resource costs are excluded** from budget totals — §7 recommends leaving `resources.cost` out of v1 but saying so in the report UI, and §3 confirms the exclusion matches `recalculateBudgetTotals`.
    - Variance percentage renders as an em dash, not `NaN` or `Infinity`, when the estimate is zero (PR-10).
    - Money via `formatCurrency`, dates via T8's helper (X-3). All strings translated with `uk.json` parity (X-2).
    - Tests: `it('renders absolute and percentage variance')`, `it('shows a critical indicator above 20 percent overspend')`, `it('omits the actual end date when absent')`, `it('renders a dash for variance percent when the estimate is zero')`, `it('states that resource costs are excluded')`.
  - **Non-breaking note:** New component mounted only inside the unreachable T28 modal.
  - **Out of scope:** Progress (T30); charts (T32–T35).

- [x] **T30. Progress block**
  - **Implementation note:** `ProjectProgressBlock` takes `{ progress: ProjectProgress }` (the payload's `progress` block) and renders both figures from it without recomputing anything. Two side-by-side cards, "Milestone completion" (with an "N of M milestones completed" detail from `completedMilestoneCount`/`milestoneCount`) and "Cost-weighted completion", plus a hint paragraph explaining why they differ. Each card has a visual bar (`role="progressbar"`, `aria-valuetext` carries the real figure); the bar width is capped at 100% but the number text is formatted with `Intl.NumberFormat` (max 1 fraction digit) and is **never clamped**, so 130 renders `130%`. A `null` or non-finite cost-weighted value renders an em dash, an empty bar and an "estimate missing" note; `0` renders `0%`. Mounted by `ProjectReportModal` in the `project-report-progress` slot only. i18n under `reports.project.progress.*` (en/uk parity, asserted). The existing modal test fixtures gained a `progress` block (fixture data only, no assertions changed) because the slot now reads `report.progress`.
  - **Spec reference:** §4 PR-4; §7 "Add cost-weighted progress"
  - **Depends on:** T28
  - **Files touched:**
    - `packages/frontend/src/components/reports/ProjectProgressBlock.tsx` (new)
    - `packages/frontend/src/components/reports/ProjectProgressBlock.test.tsx` (new)
    - `packages/frontend/src/components/reports/ProjectReportModal.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified)
  - **Acceptance criteria:**
    - Shows milestone-based completion percent **and** cost-weighted completion percent side by side, each with a **distinct label** naming what it measures — PR-4's central requirement, since a single completed milestone reading "100%" is the exact misleading behavior visible on the live dashboard.
    - Renders an explanatory hint distinguishing the two, so the divergence reads as informative rather than as a bug.
    - Cost-weighted percent renders a dash when the backend returns `null` (zero denominator).
    - Tests: `it('renders both progress figures with distinct labels')`, `it('renders a dash when cost-weighted progress is null')`, `it('shows 100 percent milestone progress alongside a lower cost-weighted figure')`.
  - **Non-breaking note:** New component inside the unreachable modal. The existing `progress` calculation on `ProjectDetail` (`:671–675`) is **not** modified, so the collapsed Quick Stats number is unchanged (PR-2).
  - **Out of scope:** EAC forecast (O1).

- [x] **T31. Milestone table**
  - **Implementation note:** `MilestoneReportTable` takes `{ milestones: MilestoneReportRow[] }` (the payload's `milestones` block) and renders every figure from it, including `scheduleVarianceDays` and `isOverdue`. Real milestones are sorted by `orderIndex` (ties keep payload order); the Unassigned row (`isUnassigned`) always renders last, shaded and italic, with a translated label and hint, and em dashes for date/status/variance. Variance reuses the `milestoneList.completedOnTime/Late/Early` keys and thresholds of `getForecastVarianceLabel`; that function is a closure inside `MilestoneList`, so it is mirrored, not imported. Overdue row styling and the "Overdue" marker read **only** `row.isOverdue` (date-based); `status === 'overdue'` never drives styling (asserted). The status badge still renders the stored status via `getMilestoneStatusVariant`. **Empty-state choice:** with no real milestones the table shows the empty message in the body *and* still renders the Unassigned row, because the payload always emits that row (even when empty, §3) and the criteria say it is always shown; the component does not synthesize a row the payload did not supply. Responsive via an `overflow-x-auto` wrapper with a min table width and a mobile-only scroll hint. Mounted by `ProjectReportModal` in the `project-report-milestones` slot only. i18n under `reports.project.milestones.*` (en/uk parity, asserted). The modal test fixtures gained a `milestones` array (fixture data only, no assertions changed).
  - **Spec reference:** §4 PR-5; §3 (milestone actual, schedule variance, Unassigned bucket)
  - **Depends on:** T28
  - **Files touched:**
    - `packages/frontend/src/components/reports/MilestoneReportTable.tsx` (new)
    - `packages/frontend/src/components/reports/MilestoneReportTable.test.tsx` (new)
    - `packages/frontend/src/components/reports/ProjectReportModal.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified)
  - **Acceptance criteria:**
    - One row per milestone with target date, completed date, status, schedule variance in days, task count, completed task count, and actual cost, sorted by `order_index` (PR-5).
    - The **Unassigned** row is always rendered and visually distinguished from real milestones (§3, and §7 "Surface unassigned cost prominently").
    - Schedule variance labeled early/on-time/late, reusing the phrasing already established by `getForecastVarianceLabel` in `MilestoneList.tsx` so the two surfaces agree.
    - Overdue styling derives from the **date-based** figures in the payload, never from `MilestoneStatus.OVERDUE` (§3) — necessary because nothing writes that status.
    - Empty state when the project has no milestones (PR-10).
    - Responsive at 1440px, horizontally scrollable or stacked on mobile (X-6).
    - Tests: `it('sorts rows by order index')`, `it('always renders the Unassigned row')`, `it('labels a negative variance as early')`, `it('marks a past-due incomplete milestone as overdue from dates alone')`, `it('renders an empty state with no milestones')`.
  - **Non-breaking note:** New component inside the unreachable modal; `MilestoneList.tsx` untouched.
  - **Out of scope:** Aligning `MilestoneList`'s own overdue check (O2).

- [x] **T32. Budget burndown panel**
  - **Implementation note:** `BudgetBurndownPanel` takes `{ burndown: BurndownSeries; realizedToDate: number; committedTotal: number }`; the modal passes `report.burndown` and `report.header.realizedToDate` / `committedTotal` (the two DM-3 figures live on the header block). It draws `planned` (grey, dashed) and `actualRemaining` through `LineChartPanel` with `today={burndown.todayMarker}` and `formatValue={formatCurrency}`; nothing is computed client-side. **Empty state:** read from the payload — T13 makes `actualRemaining` empty exactly when there is no positive estimate or no non-zero dated spend, so `actualRemaining.length === 0` shows a translated empty state *instead of the chart* (a planned-only chart is not drawn). **Two-number treatment:** shown iff `committedTotal > realizedToDate` at cent precision (guards float noise); independent of the empty state, so committed cost with no dated spend is still surfaced. Equal figures render neither the pair nor the note. i18n under `reports.project.budgetBurndown.*` (en/uk parity, asserted). The modal test fixtures gained `header.realizedToDate`/`committedTotal` and a `burndown` block (fixture data only, no assertions changed) because the slot now reads them.
  - **Spec reference:** §4 PR-6; §2 DM-3
  - **Depends on:** T24, T28
  - **Files touched:**
    - `packages/frontend/src/components/reports/BudgetBurndownPanel.tsx` (new)
    - `packages/frontend/src/components/reports/BudgetBurndownPanel.test.tsx` (new)
    - `packages/frontend/src/components/reports/ProjectReportModal.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified)
  - **Acceptance criteria:**
    - Renders the planned line, the actual-remaining line, and the today marker through `LineChartPanel` (PR-6).
    - When `committedTotal > realizedToDate`, shows **both figures as separate labeled numbers** with an explanatory note — DM-3's explicit requirement that the difference is surfaced rather than hidden, and the reason the actual line does not reach the headline total.
    - The two-number treatment is omitted when the figures are equal, so the note never appears without cause.
    - Empty state when there is no dated spend (PR-10).
    - Tests: `it('renders planned and actual series with a today marker')`, `it('shows realized and committed as two labeled numbers when they differ')`, `it('omits the explanatory note when they are equal')`, `it('renders an empty state with no dated spend')`.
  - **Non-breaking note:** New component inside the unreachable modal.
  - **Out of scope:** Time burndown (T33); the mutable-baseline caveat §9 accepts for v1.

- [x] **T33. Time burndown panel with a count/value toggle**
  - **Implementation note:** `TimeBurndownPanel` takes `{ burndown: BurndownSeries }` (the payload's `burndown` block; the modal passes `report.burndown`) and uses only `remainingTaskCount`, `remainingTaskValue` and `todayMarker`. The unit lives in local `useState` (`'count'` default, `'value'`), so toggling swaps the single series handed to `LineChartPanel` and its formatter (plain integer `Intl.NumberFormat` for count, `formatCurrency` for value) with no fetch and no recomputation. The toggle is a `role="group"` (accessible name "Burndown unit") of two real `<button type="button" aria-pressed>` elements. Toggle labels ("Task count"/"Task value"), the legend entry ("Remaining task count"/"Remaining task value") and the Y-axis caption (`yUnit`) each name the active unit. **Empty state:** shown instead of the chart when either task series is empty (T13 makes them empty together), so both units always agree; the toggle stays visible and usable. **Date span:** the same payload and the same `todayMarker` as T32 (task lines run from the project start, carried to today); the panel does not widen the X domain to the planned end date, because `LineChartPanel` derives its domain from the series it draws. i18n under `reports.project.timeBurndown.*` (en/uk parity, asserted). The modal test fixtures needed no change (`burndown` already carried the task lines); a mounted-in-modal block asserts one `get` call across a toggle.
  - **Spec reference:** §4 PR-7; decision D4
  - **Depends on:** T24, T28
  - **Files touched:**
    - `packages/frontend/src/components/reports/TimeBurndownPanel.tsx` (new)
    - `packages/frontend/src/components/reports/TimeBurndownPanel.test.tsx` (new)
    - `packages/frontend/src/components/reports/ProjectReportModal.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified)
  - **Acceptance criteria:**
    - Renders remaining work over the same date span as T32, so schedule pace is readable independently of money (PR-7).
    - Per **D4**, exposes a **toggle between two units** — remaining **task count** and remaining **task value** — defaulting to task count.
    - The toggle is a **pure client-side render switch** over the two series already present in the T13 payload. It must **not** refetch. `it('does not refetch when the unit is toggled')` is a required test.
    - The Y axis, legend, and toggle labels all name the active unit explicitly, so neither view can be misread as the money burndown. Value mode formats with `formatCurrency`; count mode formats as a plain integer.
    - Toggle is a keyboard-operable control with an accessible name, not a bare styled `div`.
    - Empty state when no tasks have completion dates (PR-10), shown consistently in both units.
    - Tests: `it('defaults to the task count unit')`, `it('switches the rendered series when toggled to value')`, `it('does not refetch when the unit is toggled')`, `it('formats the value unit as currency and the count unit as an integer')`, `it('renders an empty state with no completed tasks')`.
  - **Non-breaking note:** New component inside the unreachable modal.
  - **Out of scope:** Money burndown (T32).

- [x] **T34. Spend by milestone panel**
  - **Implementation note:** `SpendByMilestonePanel` takes `{ spendByMilestone: SpendSlice[] }` (the payload's `spendByMilestone` block; the modal passes `report.spendByMilestone`) and hands the slices unchanged to `DonutChartPanel` (unmodified) with translated title, subtitle and caption; nothing is summed or re-bucketed client-side, and Unassigned stays part of the total (D5). Behavior comes from the primitive: a non-zero Unassigned slice draws an arc even when it is the only slice; a zero-value Unassigned slice stays in the legend (0, 0%) with no arc when other slices have cost; when **every** slice is zero (or there are none) the primitive's empty state ("No spend to chart yet.", `role="status"`) replaces the chart and legend, and the caption still renders. The caption (`reports.project.spendByMilestone.caption`) says it covers all actual cost, tasks plus budget items, including cost not linked to a milestone, as the complement of T35's "budget items only". The spend-by-milestone slot was already ordered above the spend-by-category slot (asserted in the mounted-in-modal test). i18n under `reports.project.spendByMilestone.*` (en/uk parity, asserted; uk uses the existing "етап"/"Без етапу" terminology). The modal test fixtures gained `spendByMilestone` (fixture data only, no assertions changed) because the slot now reads `report.spendByMilestone`.
  - **Spec reference:** §4 PR-8; §3 (Unassigned bucket)
  - **Depends on:** T25, T28
  - **Files touched:**
    - `packages/frontend/src/components/reports/SpendByMilestonePanel.tsx` (new)
    - `packages/frontend/src/components/reports/SpendByMilestonePanel.test.tsx` (new)
    - `packages/frontend/src/components/reports/ProjectReportModal.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified)
  - **Acceptance criteria:**
    - Donut of actual cost per milestone including the **Unassigned** slice, presented as the **primary** money breakdown per PR-8 — placed above T35 in the modal, because tasks carry most of the cost and have no category.
    - Caption states that this covers all actual cost (tasks plus budget items), the complement of T35's caption.
    - Empty state when there is no actual cost (PR-10).
    - Tests: `it('renders a slice per milestone including Unassigned')`, `it('renders the Unassigned slice even when it is the only one')`, `it('renders an empty state with no actual cost')`.
  - **Non-breaking note:** New component inside the unreachable modal.
  - **Out of scope:** Category breakdown (T35).

- [x] **T35. Spend by budget category panel**
  - **Implementation note:** `SpendByCategoryPanel` takes `{ spendByCategory: SpendSlice[] }` (the payload's `spendByCategory` block; the modal passes `report.spendByCategory`) and hands the slices to `DonutChartPanel` (unmodified) with translated title, subtitle and caption; nothing is summed or re-bucketed. The backend (T16 decision 4/6) labels a slice with the untranslated category **key**, except `other`, which carries `custom_category` (key `other:<label>`) or falls back to the plain `'other'` label, so no contract change was needed; the panel only resolves the **display label** on the frontend: known categories use the existing `budgetCategory.*` keys (no new category keys), `other` shows a non-blank payload label as is, and a null/blank custom label (payload label `'other'` or blank) shows the translated `budgetCategory.other`. The `category` field still drives the stable slice color. Caption (`reports.project.spendByCategory.caption`) states "Covers budget items only, not task cost" and that the slices are not a share of the milestone chart's total, the complement of T34's "all actual cost" caption. Empty state (including all-zero) comes from the primitive, with the caption retained. One unavoidable edge: a user-typed `custom_category` of exactly `other` is indistinguishable from the null fallback (same label and key) and renders as the generic Other. Mounted by `ProjectReportModal` in the `project-report-spend-by-category` slot only. i18n under `reports.project.spendByCategory.*` (en/uk parity, asserted). The modal test fixtures gained `spendByCategory` (fixture data only, no assertions changed) because the slot now reads `report.spendByCategory`.
  - **Spec reference:** §4 PR-9; §1 "Categories"
  - **Depends on:** T25, T28
  - **Files touched:**
    - `packages/frontend/src/components/reports/SpendByCategoryPanel.tsx` (new)
    - `packages/frontend/src/components/reports/SpendByCategoryPanel.test.tsx` (new)
    - `packages/frontend/src/components/reports/ProjectReportModal.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified)
  - **Acceptance criteria:**
    - Donut over the **7** `BudgetCategory` values, using `custom_category` as the label when `category === 'other'` (PR-9). Confirmed present as `custom_category` varchar(100) on `BudgetItem`.
    - Caption **explicitly** states this covers budget items only, not task cost (PR-9), so the two donuts are never mistaken for slices of the same total. `it('states that the chart covers budget items only')` is a required test — this is the spec's named trust risk.
    - Falls back to the translated `budgetCategory.other` label when `category === 'other'` and `custom_category` is null.
    - Category labels reuse the existing `budgetCategory.*` i18n keys rather than introducing new ones.
    - Empty state when the project has no budget items (PR-10).
    - Tests: `it('uses custom_category as the label for other')`, `it('falls back to the generic other label when custom_category is null')`, `it('renders an empty state with no budget items')`.
  - **Non-breaking note:** New component inside the unreachable modal.
  - **Out of scope:** Task categorization, explicitly out of scope for v1 per §8.

- [x] **T36. Empty and partial state pass across the report**
  - **Implementation note:** test-only integration pass; no production code changed (`ProjectReportModal.tsx` and the i18n files needed no edits: every empty-state string already existed from T29–T35, and all seven blocks already degrade on their own). New fully typed `ProjectReport` fixtures (no casts) mirror what the backend emits, taken from running the pure kernels (`money`, `progress`, `burndown`, `schedule`) rather than guessed: the named minimal project (no budget row, so zero header money, `variancePercent`/`costWeightedPercent` `null`, empty burndown lines; one `not_started` milestone with one unpriced, incomplete task), a no-budget project (budget row with a zero estimate, completed milestone with a $500 task), a no-milestones project (only the Unassigned row, with cost), no-dated-spend (task completed at price 0, so task lines exist but the money line is empty) and no-completed-tasks (dated budget item, so the money line exists but both task lines are empty). Each test asserts every slot, that each chart slot is either drawn with real series/sectors or replaced by its empty state (no `.recharts-wrapper` / axis frame without a line), that the DOM contains no `NaN`/`Infinity`/`undefined`, and that `console.error` was never called. Findings (nothing blocked, nothing fixed): (1) no block throws or blanks a neighbour on any of these payloads, so no per-block error boundary was added; whether to add one is a design choice left to the maintainer. (2) A project with no milestones reads "0%" milestone completion with "0 of 0 milestones completed" (the backend contract returns `0` for no milestones, inherited from `MilestoneService.calculateProgress`), and a project with no estimate reads the "On budget" success alert because `classifyBudgetHealth(x, 0)` is `ok`; both are contract-faithful but arguably misleading and are left as-is. (3) The slot wrappers still use the T28 placeholder `border-dashed` styling and the modal keeps its now-unreachable placeholder `<h3>` fallback branch; harmless, untouched.
  - **Spec reference:** §4 PR-10
  - **Depends on:** T29, T30, T31, T32, T33, T34, T35
  - **Files touched:**
    - `packages/frontend/src/components/reports/ProjectReportModal.tsx` (modified)
    - `packages/frontend/src/components/reports/ProjectReportModal.test.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified — any missing empty-state strings)
  - **Acceptance criteria:**
    - Each block degrades **independently**: no budget set, no milestones, no dated spend, no completed tasks. One missing input never blanks or breaks a neighboring block (PR-10).
    - `it('renders a coherent report for a minimal project with one milestone and one task')` — PR-10's named acceptance scenario, asserted at the modal level with every block present and no broken or empty chart.
    - `it('renders the milestone table when the project has no budget')` and `it('renders the header when the project has no milestones')` prove independence rather than assuming it.
    - No block throws, and none renders a bare axis frame with no data.
  - **Non-breaking note:** Integration pass over components that are still only reachable from tests.
  - **Out of scope:** The entry point (T37).

- [x] **T37. Wire the Quick Stats expand affordance**
  - **Implementation note:** `CardHeader`'s `action` is `config.reports.enabled ? <IconButton … Maximize2 /> : undefined`, so with the flag off `CardHeader` renders exactly the DOM it did before (its `action &&` guard emits nothing). `ProjectReportModal` is mounted at the end of the page's modal list only when `config.reports.enabled && id`, driven by one `isReportOpen` state; the report is fetched by `useProjectReport` only while `isOpen`. i18n key `projectDetail.expandQuickStats` (en/uk). In `ProjectDetail.test.tsx` the existing mock *setup* was extended (not any assertion): the `../utils/api` mock now spreads `importOriginal()` so `ApiError` survives, and the `../config` mock gained a hoisted mutable `reports` object (reset to `enabled: false` in `beforeEach`) — without it `config.reports` would be undefined in the existing tests.
  - **Spec reference:** §4 PR-1, PR-2
  - **Depends on:** T22, T28, T36
  - **⚠️ This is the enablement task for Phase 4** — the first change users can see, and the only one in this phase touching an existing screen. Gate it on `config.reports.enabled` (T22) so merging to `main` with the flag off leaves `ProjectDetail` visually identical.
  - **Files touched:**
    - `packages/frontend/src/pages/ProjectDetail.tsx` (modified — Quick Stats card at `:1157–1182`, plus modal state)
    - `packages/frontend/src/pages/ProjectDetail.test.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified — `projectDetail.expandQuickStats`)
  - **Acceptance criteria:**
    - Expand affordance rendered via `CardHeader`'s existing `action` slot (`Card.tsx:36–40`) as an `IconButton` with a translated `aria-label` — **no change to the `Card` primitive is required**.
    - Opens `ProjectReportModal` for the current project (PR-1).
    - The **existing collapsed Quick Stats content is byte-for-byte unchanged** — milestone count, task count, and progress percent all still render exactly as before (PR-2). The existing Quick Stats assertions in `ProjectDetail.test.tsx` must pass **without modification**; if they need editing, PR-2 has been violated.
    - The affordance is absent and no report request is made when `config.reports.enabled` is false.
    - The report is fetched **only on open**, so the page's initial four API calls are unchanged (X-4). `it('does not request the report on page load')`.
    - Tests: `it('renders the expand affordance when reports are enabled')`, `it('hides the affordance when reports are disabled')`, `it('opens the report modal on click')`, `it('leaves the collapsed quick stats content unchanged')`.
  - **Non-breaking note:** Additive, flag-gated change to a 1302-line page. Only the Quick Stats `CardHeader` and a `useState` pair are added; no existing data flow, type, or handler in `ProjectDetail.tsx` is modified. With the flag off, the rendered DOM is identical to today.
  - **Out of scope:** The portfolio report (Phase 5); flipping the flag on (T50).

---

## Phase 5 — Portfolio report UI

- [x] **T38. Portfolio filter state and data hook**
  - **Implementation note:** URL format is the backend query contract verbatim: `?status=a,b&from=YYYY-MM-DD&to=YYYY-MM-DD` (archived is included only when `archived` is listed; there is no separate flag). Reads never throw and never rewrite the URL: a bad/unknown/repeated/blank `status` → default statuses; a malformed, repeated or reversed date → the whole default range; one valid bound takes the other's default (as T19 does). Writes serialize the full resolved state (statuses + both dates) so a bookmark pins the window (T19's echo rationale), preserve unrelated params and use `replace`; an empty status selection drops the `status` param (the backend cannot express "no statuses"). `usePortfolioFilters({ today? })` returns `{ filters, defaults, isDefault, setStatuses, narrowToStatus, setDateRange (returns false and no-ops on an invalid/reversed range), resetFilters }`. `usePortfolioReport(filters, enabled, { debounceMs? })` fetches immediately on mount, then debounces filter changes (300 ms, `PORTFOLIO_REPORT_DEBOUNCE_MS`); `loading` is also true while a change waits out the debounce; `reload` skips a pending debounce. Not-found is not special-cased (no per-project 404 on this endpoint).
  - **Spec reference:** §5 RR-2, RR-3; §6 X-4
  - **Depends on:** T19, T21, T22
  - **Files touched:**
    - `packages/frontend/src/hooks/usePortfolioFilters.ts` (new)
    - `packages/frontend/src/hooks/usePortfolioFilters.test.ts` (new)
    - `packages/frontend/src/hooks/usePortfolioReport.ts` (new)
    - `packages/frontend/src/hooks/usePortfolioReport.test.ts` (new)
  - **Acceptance criteria:**
    - `usePortfolioFilters` reads and writes filters to the URL query string via React Router's `useSearchParams`, so a view is bookmarkable and re-openable (RR-3).
    - On first load with no query string, filters resolve to the **D2 default: trailing 12 months**, archived excluded. `it('resolves an empty query string to a trailing 12 month range')`.
    - Malformed or unknown URL parameters fall back to those defaults rather than throwing — a bookmarked URL must never break the page.
    - `usePortfolioReport(filters, enabled)` fetches `GET /api/reports/portfolio` via `apiClient` and returns `{ report, loading, error, reload }`.
    - Filter changes are debounced or coalesced so dragging a date input does not issue a request per keystroke.
    - Tests: `it('serializes status and range into the URL')`, `it('hydrates filters from the URL on mount')`, `it('falls back to defaults for an unparseable range')`, `it('does not fetch when disabled')`, `it('refetches when filters change')`.
  - **Non-breaking note:** Two new hooks with no callers.
  - **Out of scope:** Filter UI controls (T40).

- [x] **T39. Portfolio report page, route, and navigation entry**
  - **Implementation note:** **RR-1 spec correction:** the nav entry lives in `AppShell`'s nav list (`components/layout/AppShell.tsx`), not `Sidebar.tsx` (a generic primitive used only by `ComponentShowcase`); `Sidebar.tsx` is untouched. Record this in the PR description. The flag is read in two places with different timing: `router.tsx` reads `config.reports.enabled` once at module load (the router is a module-level object) and spreads a `reportsRoutes` array into the `AppShell` children after `suppliers`, so flag-off registers nothing and `/reports` falls to `NotFound`; `AppShell` resolves its nav list at render time (`getNavItems()` returns the untouched three-item `NAV_ITEMS`, plus a `REPORTS_NAV_ITEM` appended last when the flag is on). The page (`PortfolioReport.tsx`) calls `usePortfolioFilters()` and `usePortfolioReport(filters, config.reports.enabled)`, sends no owner parameter, and renders: title, an always-mounted `portfolio-report-filters` slot (outside the loading gate, so T40's controls keep focus while a filter change refetches; the hook clears `report` during a refetch), then a `portfolio-report-loading` Spinner, or a `portfolio-report-error` Alert with a retry button, or `portfolio-report-content` containing empty placeholder sections `portfolio-report-status-summary`, `-kpis`, `-bubble`, `-cohorts`, `-outliers` (T41-T46 fill one slot each). Tests: the existing `AppShell` tests are unchanged; the new flag cases flip `config.reports.enabled` on the real config object. The route-gating tests re-import `router.tsx` with `vi.resetModules()` and inspect `router.routes`.
  - **Spec reference:** §5 RR-1
  - **Depends on:** T22, T38
  - **⚠️ Land flag-gated.** The route and nav item must be absent when `config.reports.enabled` is false, so merging to `main` adds no visible navigation. The page body is a shell at this stage; panels arrive in T41–T46.
  - **Files touched:**
    - `packages/frontend/src/pages/PortfolioReport.tsx` (new)
    - `packages/frontend/src/pages/PortfolioReport.test.tsx` (new)
    - `packages/frontend/src/router.tsx` (modified — add the `/reports` child route)
    - `packages/frontend/src/components/layout/AppShell.tsx` (modified — add to `NAV_ITEMS` at `:46–62`)
    - `packages/frontend/src/components/layout/AppShell.test.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified — `nav.reports`, `reports.portfolio.title`)
  - **Acceptance criteria:**
    - `/reports` registered as a child of the existing `ProtectedRoute` → `AppShell` tree with a `handle: { crumbKey: 'nav.reports' }`, matching the sibling routes. Statically imported, since the router uses no lazy loading today.
    - Nav item added to **`NAV_ITEMS` in `AppShell.tsx`**, not `Sidebar.tsx`. RR-1 names `Sidebar.tsx`, but that file is a generic primitive used only by `ComponentShowcase`; the live navigation is `AppShell`'s array. **Record this spec correction in the PR description.**
    - Nav item uses a `lucide-react` icon at `w-4 h-4 strokeWidth={1.5}`, consistent with the three existing items.
    - Route and nav entry are both omitted when the flag is off. `it('does not register the reports nav item when reports are disabled')`.
    - Data covers only the signed-in user's projects, enforced server-side by T18 (X-5) — the page sends no owner parameter.
    - Tests: `it('renders the portfolio page at /reports')`, `it('shows a loading state then the shell')`, `it('renders the nav item when reports are enabled')`.
  - **Non-breaking note:** One additive route and one additive nav item, both flag-gated. No existing route or nav entry is modified or reordered. With the flag off, `AppShell` renders exactly three nav items as today, so its existing tests pass unchanged.
  - **Out of scope:** All panels (T40–T46).

- [x] **T40. Filter controls**
  - **Implementation note:** `PortfolioFilterBar` is a controlled component (props `filters`, `isDefault`, `onStatusesChange(statuses)`, `onDateRangeChange(range) => boolean`); `PortfolioReport` wires it to `usePortfolioFilters` inside the existing `portfolio-report-filters` slot, which stays outside the loading gate. The status multi-select is a checkbox group built from the existing `Checkbox` primitive (no new primitive; `Select` is single-value and was not needed), labelled with `projectStatus.*`; the unchecked Archived box carries an "Excluded by default" hint. The range is two `Input type="date"` fields always filled with the resolved dates, plus a caption (`Trailing 12 months: <from> – <to>.` while default, `Showing …` otherwise) formatted with `utils/date`. An invalid or reversed range (`setDateRange` returns `false`) keeps the typed value, shows an inline `role="alert"` message and leaves the URL and request untouched until the range is valid again. Unchecking the last status passes `[]` through, which the hook turns into the default set (the backend cannot express "no statuses"). No reset control (T46 owns the no-match reset). Strings live under `reports.portfolio.filters.*`.
  - **Spec reference:** §5 RR-2, RR-3
  - **Depends on:** T39
  - **Files touched:**
    - `packages/frontend/src/components/reports/PortfolioFilterBar.tsx` (new)
    - `packages/frontend/src/components/reports/PortfolioFilterBar.test.tsx` (new)
    - `packages/frontend/src/pages/PortfolioReport.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified)
  - **Acceptance criteria:**
    - Status multi-select over the five `ProjectStatus` values and a date-range filter (RR-2), reusing the existing `Select` and `Input type="date"` primitives.
    - **Archived is excluded unless explicitly selected** (RR-2), and the control makes that default state visible rather than implicit. `it('excludes archived by default and shows that it is excluded')`.
    - Filters apply to every panel (RR-3) — enforced by keeping all panels driven from the single `usePortfolioReport` payload, so no panel can hold its own filter state.
    - Status labels reuse the existing `projectStatus.*` i18n keys.
    - The date-range control shows the **trailing 12 month** default on first load (D2) as concrete resolved dates, not an empty pair of inputs, so the active window is never ambiguous.
    - Tests: `it('reflects selected statuses in the URL')`, `it('applies the date range on change')`, `it('shows a trailing 12 month range on first load')`.
  - **Non-breaking note:** New component on the flag-gated page.
  - **Out of scope:** Panel rendering (T41–T46).

- [x] **T41. Status summary panel**
  - **Implementation note:** `PortfolioStatusSummary` is presentational with props `statusSummary: StatusSummaryRow[]` (the payload block) and `onSelectStatus(status)`; the page wires the latter to `usePortfolioFilters().narrowToStatus` and fills only the `portfolio-report-status-summary` slot (the other slots stay placeholders). It renders exactly the payload's rows: the backend (T18) returns one row per status in the applied filter, in enum order, zeros included, and `archived` only when selected, so a zero row is a real row with count `0` / `$0.00`, and an excluded archived status has no row (none is invented client-side). "Total portfolio value" is the payload's `totalValue` (sum of `totalActual`, §3, Unassigned included per D5), shown via `formatCurrency`; the panel caption says it is total actual cost. Each count is a real `<button>` (accessible name `Show only <status> projects (<count>)`); the status badge uses `getProjectStatusVariant`. After narrowing, the refetched payload carries only the one selected status, so the other rows disappear until the filter is widened in the filter bar. The existing page-test `fakeReport` fixture gained `statusSummary: []` (fixture addition, no assertion changed). Strings live under `reports.portfolio.statusSummary.*`.
  - **Spec reference:** §5 RR-4
  - **Depends on:** T39, T40
  - **Files touched:**
    - `packages/frontend/src/components/reports/PortfolioStatusSummary.tsx` (new)
    - `packages/frontend/src/components/reports/PortfolioStatusSummary.test.tsx` (new)
    - `packages/frontend/src/pages/PortfolioReport.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified)
  - **Acceptance criteria:**
    - Project counts grouped by status with total portfolio value per status (RR-4).
    - Each count is clickable and **narrows the status filter** (RR-4), routed through `usePortfolioFilters` so the URL updates too.
    - Counts are keyboard-activatable, since they are interactive controls.
    - Status colors from `utils/statusColors.ts`.
    - Tests: `it('renders a row per status with count and value')`, `it('narrows the status filter on click')`, `it('renders zero rows for statuses with no projects')`.
  - **Non-breaking note:** New panel on the flag-gated page.
  - **Out of scope:** KPIs (T42).

- [x] **T42. KPI row**
  - **Implementation note:** `PortfolioKpiRow` is presentational with a single prop `kpis: PortfolioKpis` (the payload block, RR-5), so it has nothing to derive from (X-4); the page fills only the `portfolio-report-kpis` slot. Contract nullability (T9/T18): `averageCostPerSqm` is `null` when no completed project has an area; `onTimeCompletionRate` is a 0-100 percent and `null` when no completed project has an actual end date to judge (a completed project without one is left out of numerator and denominator). Both render an em dash plus a hint, never `0`; a real `0` renders as `$0.00` / `0%`. Money via `formatCurrency`; the rate via `Intl.NumberFormat` (max 1 fraction digit) plus `%`. "Active project count" is the payload's `activeProjectCount` (projects with status `active` within the filters; it is `0`, not hidden, when the status filter excludes active). Each KPI shows a basis line; the on-time basis states the definition (actual end on or before estimated end) and that it is not an average schedule variance. The page test's `fakeReport` and `summaryReport` fixtures gained a `kpis` block (fixture addition, no assertion changed). Strings live under `reports.portfolio.kpis.*`.
  - **Spec reference:** §5 RR-5
  - **Depends on:** T39, T40
  - **Files touched:**
    - `packages/frontend/src/components/reports/PortfolioKpiRow.tsx` (new)
    - `packages/frontend/src/components/reports/PortfolioKpiRow.test.tsx` (new)
    - `packages/frontend/src/pages/PortfolioReport.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified)
  - **Acceptance criteria:**
    - Renders active project count, total portfolio actual cost, average cost per sq.m. across completed projects with an area, and on-time completion rate (RR-5).
    - Average cost per sq.m. shows a dash with an explanatory hint when no completed project has an area — not `0`, which would read as a real measurement (RR-9, DM-1).
    - On-time rate is labeled with its definition (actual end on or before estimated end) so it is not confused with a schedule-variance average.
    - Money via `formatCurrency` (X-3).
    - Tests: `it('renders all four KPIs')`, `it('renders a dash for cost per sq.m. when no completed project has an area')`, `it('computes nothing client-side beyond formatting')` — asserting X-4 by checking the component reads server-provided values rather than deriving them.
  - **Non-breaking note:** New panel on the flag-gated page.
  - **Out of scope:** Cohort statistics (T44).

- [x] **T43. Portfolio bubble chart panel**
  - **Implementation note:** `PortfolioBubblePanel` is presentational and payload-driven with props `projects: ProjectBubblePoint[]` (`PortfolioReport.projects`, plotted) and `projectsWithoutArea: ProjectBubblePoint[]` (`PortfolioReport.projectsWithoutArea`, listed); the page fills only the `portfolio-report-bubble` slot. It wraps `BubbleChartPanel` unchanged and passes `onSelect` that calls `useNavigate()` to `/projects/:id` (the route in `router.tsx`); the primitive still never navigates. Area-less projects are listed beneath the chart in a section with a pluralised count heading and a prompt to add an area; each item shows name (a `Link` to `/projects/:id`), client (or "No client"), status badge and total actual cost. **Empty behavior:** with no plottable project the chart shows `BubbleChartPanel`'s own empty state, and the area-less list is still shown whenever the payload has area-less projects; the section is absent when there are none. The page-level RR-9 "no project has an area" message stays with T46. Layout: the list is a 1 / 2 / 3 column grid (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`), so it stacks on mobile. The page test's three fixtures gained `projects: []` and `projectsWithoutArea: []` (fixture additions, no assertion changed). Strings live under `reports.portfolio.bubble.*` (uk has the extra `_few`/`_many` plural forms).
  - **Spec reference:** §5 RR-6; §1 "Bubble chart axes"
  - **Depends on:** T26, T39, T40
  - **Files touched:**
    - `packages/frontend/src/components/reports/PortfolioBubblePanel.tsx` (new)
    - `packages/frontend/src/components/reports/PortfolioBubblePanel.test.tsx` (new)
    - `packages/frontend/src/pages/PortfolioReport.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified)
  - **Acceptance criteria:**
    - Wraps `BubbleChartPanel` (T26) and navigates to `/projects/:id` via `useNavigate` on point selection (RR-6).
    - Projects **without a recorded area are listed beneath the chart**, never silently omitted (RR-6, DM-1), with a count and a prompt to add an area. `it('lists area-less projects beneath the chart')` is a required test — silent omission is the failure mode the spec names.
    - Each listed area-less project links to its project page so the gap is one click from being fixed.
    - Readable at 1440px, stacked on mobile (X-6).
    - Tests: `it('navigates to the project on bubble click')`, `it('lists area-less projects beneath the chart')`, `it('renders an empty state when no project has an area')`.
  - **Non-breaking note:** New panel on the flag-gated page.
  - **Out of scope:** Cohort grouping (T44).

- [x] **T44. Cohort analysis panel**
  - **Implementation note:** `CohortAnalysisTable` is presentational and payload-driven with a single prop `cohorts: CohortStats[]` (`PortfolioReport.cohorts`, RR-7); the page fills only the `portfolio-report-cohorts` slot. The backend (T14/T18) always emits four entries (small, medium, large, unknown, empty ones included), so no payload contradiction exists. The three size-band rows are rendered from a fixed list and matched to the payload **by cohort key** (order-independent), so an empty band shows a count of `0` with em dashes, and a band missing from the payload would render the same way; this is row scaffolding, not a metric. The thresholds are **not** in the payload; the §3 edges (under 50, 50-90 inclusive, over 90 sq.m.) are display constants in the component, interpolated into the i18n strings (a hint sentence plus a range under each band name). One table, two header groups: **Raw totals** (average total cost, median total cost, average duration in days) and **Per sq.m.** (average cost per sq.m., average days per sq.m.), after the project-count column, which also shows `completedCount` ("Completed: N") so the sample behind each row is visible. A caption states averages and medians come from completed projects only and that in-progress projects are counted but not averaged. `null` figures render an em dash, never `0` (a real `0` renders as `$0.00` / `0`); durations use up to 1 fraction digit, days per sq.m. up to 2. The `unknown` cohort is never a row: a separate "N projects have no area recorded" block below the table (always shown, even at 0) says they are in no size band and have no averages but still count in portfolio totals (D5). The table sits in an `overflow-x-auto` wrapper with a mobile scroll hint. The page test's four fixtures (`fakeReport`, `summaryReport`, `kpiReport`, `bubbleReport`) gained `cohorts: []` (fixture additions, no assertion changed). Strings live under `reports.portfolio.cohorts.*` (uk has the extra `_few`/`_many` plural forms for the no-area count).
  - **Spec reference:** §5 RR-7; §3 (size cohorts, cohort baseline)
  - **Depends on:** T39, T40
  - **Files touched:**
    - `packages/frontend/src/components/reports/CohortAnalysisTable.tsx` (new)
    - `packages/frontend/src/components/reports/CohortAnalysisTable.test.tsx` (new)
    - `packages/frontend/src/pages/PortfolioReport.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified)
  - **Acceptance criteria:**
    - Groups projects into small, medium, and large with the §3 thresholds stated in the UI (under 50, 50–90 inclusive, over 90 sq.m.), so the reader knows the bands without consulting the spec.
    - Per cohort: project count, average and median total cost, average cost per sq.m., average duration in days, average days per sq.m. (RR-7).
    - States that **averages come from completed projects only** (§3 cohort baseline) — otherwise the numbers look wrong to anyone with in-progress work.
    - Shows both raw totals and per-sq.m. normalized values (§1 cohort comparison decision).
    - The `'unknown'` cohort renders as a visible "no area recorded" count (DM-1), never as a fourth size band.
    - Tests: `it('renders a row per cohort with all six statistics')`, `it('states that averages use completed projects only')`, `it('renders the no-area-recorded bucket')`, `it('renders an empty cohort row rather than omitting the cohort')`.
  - **Non-breaking note:** New panel on the flag-gated page.
  - **Out of scope:** Outlier deviations (T45).

- [x] **T45. Outlier identification panel**
  - **Implementation note:** `OutlierPanel` is presentational and payload-driven with props `cohorts: CohortStats[]` (`PortfolioReport.cohorts`, for each band's `completedCount`, `outlierFlaggingSuppressed` and `suppressionReason`) and `projects: ProjectBubblePoint[]` (`PortfolioReport.projects`, each carrying `cohort` and `deviation`); the page fills only the `portfolio-report-outliers` slot. The payload already carries all four deviations per project (`costAbsolute/Percent`, `durationAbsolute/Percent`, `costPerSqmAbsolute/Percent`, `daysPerSqmAbsolute/Percent`; deviation = value minus cohort average, positive = above), so nothing is computed client-side beyond number formatting and reading the sign for the arrow and label. Three fixed size-band sections (small, medium, large), projects grouped by `project.cohort`, one table per band with the T44 column groups (**Raw totals**: total cost, duration in days; **Per sq.m.**: cost, days) plus status and an Outlier column. **Suppression** comes from the band's `outlierFlaggingSuppressed`, never from the number of projects listed (a test feeds five projects against a suppressed flag, and one project against an unsuppressed flag); while a band is suppressed no flag is shown even if a project's own `isOutlier` were true (the band-level fact wins), and every project in it reads "Flagging off". The reason is the machine code `suppressionReason` (`'insufficient_sample'`), mapped to a translated sentence under `reports.portfolio.outliers.suppression.reasons.*`; an unknown or missing code falls back to a generic sentence (never the raw code). If a band has no `cohorts` entry the panel falls back to its projects' `deviation.suppressed`. **Direction is not colour alone:** each cell has an arrow icon (up / down / dash, `aria-hidden`), the sign on the number, and a visible caption ("above average" / "below average" / "same as average"); red/green is reinforcement only. Flagged rows show an "Outlier" badge with a warning icon plus the triggering metrics from `outlierMetrics`; unflagged projects in an active band read "Not flagged". `null` figures render an em dash (never `0`, with an sr-only "Not available"); a real `0` shows as `0` / `$0.00` and "same as average". A project with `deviation: null` (cohort has no completed project) shows dashes. **`unknown` cohort:** consistent with T44 it is never a band; `projectsWithoutArea` are not passed in (they have no deviation), and a one-line note says they are not compared here. Two display constants mirror T14's rule for the explanatory text only (`RULE.minCompleted = 4`, `RULE.thresholdPercent = 25`), like T44's band edges; the payload has no thresholds and the server decides who is flagged. Tables are in `overflow-x-auto` wrappers with a mobile scroll hint; names link to `/projects/:id`. The page test's fixtures already carried `projects` and `cohorts` (read by T43/T44), so none needed a new field. Strings live under `reports.portfolio.outliers.*` (no plural forms needed in either language).
  - **Spec reference:** §5 RR-8; §3 (cohort baseline)
  - **Depends on:** T44
  - **Files touched:**
    - `packages/frontend/src/components/reports/OutlierPanel.tsx` (new)
    - `packages/frontend/src/components/reports/OutlierPanel.test.tsx` (new)
    - `packages/frontend/src/pages/PortfolioReport.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified)
  - **Acceptance criteria:**
    - Within each cohort, every project shows its deviation from the cohort average for **both cost and duration**, in **raw and per-sq.m.** terms (RR-8).
    - When a cohort has fewer than four completed projects, outlier flagging is **suppressed and the panel states why** (RR-8) — rendered from the backend's `suppressed`/`reason` fields (T14), not from a client-side count.
    - Deviation direction is conveyed by more than color alone, for accessibility.
    - Tests: `it('renders cost and duration deviation in raw and per-sqm terms')`, `it('suppresses flags and explains why for a cohort with three completed projects')`, `it('flags outliers for a cohort with four or more completed projects')`.
  - **Non-breaking note:** New panel on the flag-gated page.
  - **Out of scope:** Statistical method changes; §9 accepts small-sample instability for v1.

- [x] **T46. Portfolio empty states**
  - **Implementation note:** The three RR-9 cases are decided in `PortfolioReport.tsx` (`getEmptyStates`) from server-provided arrays and counts only, nothing recomputed. **No match:** `projects` and `projectsWithoutArea` are both empty **and** `statusSummary` counts sum to 0 (the backend answers 200 with zero rows, T18). **No area:** not no-match, `projects` is empty and `projectsWithoutArea` is not (everything that matched lacks an area). **No baseline:** not no-match, `cohorts` is non-empty and every cohort's `completedCount` is 0, **including `unknown`** (the message says no project is completed, so a completed project that merely lacks an area does not trigger it; that case is covered by the no-area state and the panels' own text). No-match excludes the other two; no-area and no-baseline are independent and both show when both hold (two distinct messages). **Composition:** the states are rendered as `EmptyState` blocks (the `components/ui` component `BudgetOverview` uses, unchanged) in sections `portfolio-empty-no-match`, `-no-area`, `-no-baseline` **above** the panel grid inside `portfolio-report-content`; they never replace a panel, so all five panels still mount and degrade on their own (PR-10), as the T41-T45 notes describe (zero status rows, em-dash KPIs, chart empty text plus the area-less list, empty band rows). Replacing the grid for no-match was rejected because the existing page tests render empty-array payloads and assert every panel slot (`fakeReport`, the KPI/cohort/outlier fixtures), which would have meant editing existing assertions. Nothing renders while loading or on error. **No-match action:** `Reset filters` calls `usePortfolioFilters().resetFilters` (clears `status`/`from`/`to`, keeps unrelated params, returns to the D2 default). It is shown only when `!isDefault`; with default filters the description says the default view (trailing 12 months, archived excluded) is empty and to widen the range or include archived, since a reset would be a no-op. **No-area link:** project editing is the existing `/projects/:id/edit` route (`ProjectForm`); the state lists one `Add area: <name>` link per area-less project, capped at 5 (`NO_AREA_LINK_LIMIT`) with a pointer to the bubble panel's full list for the rest. Strings live under `reports.portfolio.empty.*` (no plural forms, so en and uk have identical keys). Tests were added in `PortfolioReport.test.tsx`; no existing assertion or fixture was changed.
  - **Spec reference:** §5 RR-9
  - **Depends on:** T41, T42, T43, T44, T45
  - **Files touched:**
    - `packages/frontend/src/pages/PortfolioReport.tsx` (modified)
    - `packages/frontend/src/pages/PortfolioReport.test.tsx` (modified)
    - `packages/frontend/src/i18n/locales/en.json`, `uk.json` (modified)
  - **Acceptance criteria:**
    - Distinct, clear messaging for the three cases RR-9 names: no projects match the filters, no projects have an area recorded, and no projects are completed yet so no baseline exists.
    - The no-match state offers a reset-filters action, since an over-narrow filter is the likely cause.
    - The no-area state links to project editing, connecting the gap to the fix (§7 "Capture area now").
    - Reuses the existing `EmptyState` treatment seen in `BudgetOverview.tsx`.
    - Tests: `it('shows a no-match state with a reset action')`, `it('shows a no-area state linking to project editing')`, `it('shows a no-baseline state when nothing is completed')`.
  - **Non-breaking note:** State handling on the flag-gated page.
  - **Out of scope:** Onboarding flows.

---

## Phase 6 — Cross-cutting hardening and enablement

- [x] **T47. i18n parity guardrail for report strings**
  - **Implementation note:** `i18n/i18n.test.ts` is the central guardrail, scoped to `reports.*` (repo-wide drift stays out of scope). Parity compares **base keys** after stripping the i18next plural suffixes (`_zero|_one|_two|_few|_many|_other`), so en `_one/_other` vs uk `_one/_few/_many/_other` is not mis-flagged; each base key in one locale needs a non-empty variant in the other, no value may be empty, and a separate case checks each locale carries its own complete plural categories. The hardcoded-string scan uses the TypeScript compiler API (`typescript` is already a frontend dependency) over non-test files in `components/reports/` (incl. `charts/`) and `pages/PortfolioReport.tsx`. It flags JSX text and `{'literal'}` / ternary / `&&` / `||` literals in JSX children that contain a letter, and natural-language literals in user-facing attributes (`aria-label`, `title`, `placeholder`, `alt`, `label`, `description`, `name`, `unit`, `message`, `text`, and similar). It allows whitespace, punctuation/symbol-only text, numbers, `{expression}` content and every other attribute (className, data-testid, role, type, key, to, dataKey, ...). The scanner has its own unit tests against sample sources (including deliberate injected strings). A third case checks that every `t('literal')` key, every `'reports.…'` literal passed around as data, and every dynamic `reports.…${x}` template pattern resolves in `en.json` (plural-aware). No uk gaps and no hardcoded strings were found, so `uk.json` is unchanged.
  - **Spec reference:** §6 X-2
  - **Depends on:** T29 – T46 (all string-adding tasks)
  - **Files touched:**
    - `packages/frontend/src/i18n/i18n.test.ts` (new)
    - `packages/frontend/src/i18n/locales/uk.json` (modified — fill any gaps)
  - **Acceptance criteria:**
    - Test asserting every key under `reports.*` in `en.json` exists in `uk.json` with a non-empty value, and vice versa. `it('has uk translations for every reports key')`.
    - A second case asserting no report component contains a hardcoded user-facing string, by scanning the `components/reports/` directory for suspicious literals in JSX text positions.
    - Note that `en.json` (600 lines) and `uk.json` (614 lines) currently differ in length, so scope this guardrail to `reports.*` rather than the whole file — a repo-wide parity assertion would fail on pre-existing gaps unrelated to this work.
  - **Non-breaking note:** A new test file plus translation additions. Scoping to `reports.*` keeps the guardrail from failing on pre-existing drift elsewhere in the locale files.
  - **Out of scope:** Repo-wide i18n parity, which would need its own remediation task.

- [x] **T48. Responsive layout pass for report surfaces** — maintainer visual sign-off at 1440px and 390px confirmed (2026-12-02).
  - **Spec reference:** §6 X-6; decision D6
  - **Depends on:** T37, T46
  - **⚠️ No browser checks in this task (D6).** The agent does **not** screenshot, run a browser, or visually verify anything. It makes the responsive classes correct and consistent by code review, asserts what jsdom can assert, and then hands off. **Visual sign-off at 1440px and 390px is performed manually by the maintainer.** Leave the checkbox unmarked until that sign-off happens.
  - **Files touched:**
    - `packages/frontend/src/components/reports/**` (modified — Tailwind class adjustments only)
    - `packages/frontend/src/pages/PortfolioReport.tsx` (modified — grid/stacking classes)
  - **Acceptance criteria:**
    - Every report panel uses the same responsive grid idiom already used by `ProjectDetail`'s `lg:col-span-*` layout, so reports stack to a **single column** below the `lg` breakpoint (X-6).
    - No panel has a fixed pixel width that could force horizontal page scroll at 390px; chart containers size from their parent.
    - Tables that cannot stack (T31's milestone table, T44's cohort table) are wrapped in an explicitly `overflow-x-auto` container rather than overflowing the page.
    - Charts pass an explicit aspect ratio or height so they have non-zero size in every layout — the same underlying constraint the T23 `ResizeObserver` stub addresses in tests.
    - Automated assertions are limited to what jsdom can verify: that the expected responsive class names are present on the layout containers. No visual or geometric assertion is attempted, because jsdom has no layout engine and any such test would be theatre.
    - Changes are Tailwind class adjustments only — no structural or logic changes — so every component test from Phases 4 and 5 stays green without modification.
    - A short handoff note in the PR listing what the maintainer should look at, so manual verification is targeted rather than exploratory.
  - **Non-breaking note:** Styling-only pass over new report components. No shared primitive is restyled, so no existing screen is affected.
  - **Out of scope:** Tablet-specific breakpoints; restyling non-report screens; screenshots and any `docs/ux-review/` captures (D6 — the maintainer handles visual review).
  - **Implementation note (code done; checkbox deliberately left `[ ]`):** Implementation committed; awaiting maintainer visual sign-off at 1440px and 390px. Class-only changes. **Grid idiom:** both surfaces now use `grid grid-cols-1 gap-6 lg:grid-cols-2` on their content container (replacing `space-y-6`; same 24px gap) with `lg:col-span-*` children, the `ProjectDetail` idiom (`grid-cols-1 lg:grid-cols-3`, `lg:col-span-2`), so everything is one column below `lg`. Every child also carries `min-w-0` so a wide table scrolls inside its own `overflow-x-auto` wrapper instead of stretching its grid column. **Arrangement chosen (most conservative):** the portfolio page is a single column at every width, with all five panels and the RR-9 empty states `lg:col-span-2` (status summary and KPI row each hold their own `lg:grid-cols-4` card grid sized to the viewport, so pairing them would cram four cards into half a column and need inner class changes; no other pair is natural). The project modal is single column too, except the two spend donuts (`lg:col-span-1` each, side by side from `lg`: same chart type, complementary captions). Header, progress, milestone table and both burndown charts are `lg:col-span-2`. Pairing the two burndown charts was rejected as the less conservative option (date ticks and currency Y labels at about 580px); it is a one-class change per block in `REPORT_BLOCKS` if the maintainer wants it. **Audit (no change needed):** no `w-[Npx]` anywhere; the only arbitrary widths are `min-w-[44rem]` (milestone, cohort) and `min-w-[52rem]` (outlier) on `<table>`s inside `overflow-x-auto` wrappers; the one inline width is the progress bar's `%`; all three `ResponsiveContainer`s are `100%`/`100%` inside wrappers `h-64|h-72 sm:h-80 lg:h-96 w-full`; the Y/X axis `width`/`height` props are Recharts-internal. **Small defensive additions:** `break-words` on the project name in the modal header and on the no-area project links, `min-w-0` on those list items. **Left alone, flagged:** the modal blocks still use the T28 `border-dashed` placeholder border, and the portfolio panels contain `Card`s (charts) inside a bordered `<section>`, both pre-existing styling. **Tests:** new `components/reports/responsive.test.tsx` (class presence only, no geometry) plus a source audit for pixel widths. No existing test or assertion changed.
  - **Maintainer handoff (T48):** check only these, at **1440px** and **390px** (DevTools device toolbar), with `VITE_REPORTS_ENABLED` on:
    - **Portfolio `/reports` at 1440px:** single column of five full-width panels, 24px gaps; filter bar status checkboxes and date inputs side by side; status/KPI cards 4 across; bubble chart about 384px tall; the area-less list 3 across; cohort table fits without a scrollbar; outlier tables may scroll (832px floor) inside a band card, not the page.
    - **Portfolio at 390px:** no horizontal scrollbar on the page itself (the thing to confirm); filter bar stacks (statuses wrap, the two date inputs wrap onto separate lines if they do not fit); status and KPI cards one per column; bubble chart about 288px tall with a readable Y axis and tooltips; cohort table and each outlier table scroll horizontally inside their own box and show the "scroll" hint; the area-less list one column with long names wrapping.
    - **Nested cards:** on the portfolio page the bubble chart `Card` sits inside the bordered panel `<section>` (double border and padding); judge whether it reads as clutter.
    - **Empty-state heights:** trigger each RR-9 state (no-match via a future date range, no-area, no-baseline). Each `EmptyState` is `py-12` plus an icon, so about 280px each; at 390px stacked together they push the panels well down. Confirm that is acceptable and the Reset / Add-area links are tappable.
    - **Project modal at 1440px (`/projects/:id`, Quick Stats expand):** header, progress, milestone table, both burndowns each full width; the two donuts side by side with their captions and legends not clipped; the milestone table needs no scrollbar.
    - **Project modal at 390px:** modal near edge-to-edge (16px page padding plus 24px inner padding) and **scrolls vertically inside the modal**, not the page behind it; no horizontal scrollbar on the modal body; milestone table scrolls inside its box with the hint; the donuts stack, legends wrap; charts non-zero height (about 256px / 288px); the toggle on the time burndown fits on one line; header figures two across.
    - **Charts at 390px:** line chart X-axis date ticks not overlapping, Y labels not clipped (fixed Y-axis width), today marker label visible.

- [x] **T49. Read-only guarantee for the report surface**
  - **Implementation note (T49):** Test-only; no production file changed. `routes/reports.test.ts` gained `it('exposes only GET handlers on /api/reports')` (walks the router stack, including nested routers, and asserts every route is `get` only; checks the two known report paths are in the stack so it cannot pass on an empty stack) and a runtime check that POST/PUT/PATCH/DELETE on both report paths return 404/405 and never reach a service (with a GET control on the same paths). `services/reports/readonly.contract.test.ts` has three parts. (1) A source scan of the report surface that flags `.save(`/`.remove(`/`.insert(`/`.update(`/`.delete(`/`.upsert(`/`.softRemove(`/`.softDelete(`/`.restore(`/`.recover(`/`.increment(`/`.decrement(`/transaction calls, any `QueryRunner` identifier or import, and `.query(` unless its argument is a literal `SELECT`; comments and string contents are masked so prose never trips it. Note the two report services live in `services/` (not `services/reports/`), so the scan covers `services/reports/**`, `ProjectReportService.ts`, `PortfolioReportService.ts` and `routes/reports.ts`. (2) Unit tests of the scanner and of the read-only SQL classifier against injected-violation samples. (3) A real-Postgres test that seeds a rich project and a portfolio, generates both reports, and asserts that no `Repository`, `EntityManager`, `DataSource`, query-builder (`insert`/`update`/`delete`/`softDelete`/`restore`/`relation`/`execute`) or transaction entry point was called and that every statement reaching `PostgresQueryRunner.query` was a `SELECT`. A control test proves each spy fires when its mutation is performed (and that a raw `UPDATE` is seen and rejected by the classifier), so the guarantee is not vacuous.
  - **Spec reference:** §6 X-7
  - **Depends on:** T17, T19
  - **Files touched:**
    - `packages/backend/src/routes/reports.test.ts` (modified)
    - `packages/backend/src/services/reports/readonly.contract.test.ts` (new)
  - **Acceptance criteria:**
    - `test('exposes only GET handlers on /api/reports')` — enumerates the router stack and asserts no POST, PUT, PATCH, or DELETE route exists (X-7).
    - `test('report services never call save, remove, insert, update, or delete')` — spies on the repositories used by `ProjectReportService` and `PortfolioReportService` and asserts every mutating method is uncalled across a representative report generation.
    - A source-level assertion that no file under `services/reports/` imports a `QueryRunner` or calls `.save(`, catching a future regression at review time.
  - **Non-breaking note:** Test-only task. It adds the guardrail that makes X-7 enforceable rather than aspirational, and touches no production code.
  - **Out of scope:** Data-mutation features, which §8 places out of scope for v1.

- [ ] **T50. Enable reporting by default**
  - **Implementation note (code done; checkbox deliberately left `[ ]`):** Implementation committed; awaiting the maintainer's smoke test. **Flag rule (both workspaces, read only in the two `config/index.ts` files):** `enabled = env !== 'false'`. Unset, empty, `true`, `1`, `TRUE`, `FALSE`, `0`, `off`, `' false'` and every other value leave reporting **enabled**; only the exact string `false` disables it (the kill switch; the backend then does not mount `/api/reports`, the frontend registers no `/reports` route, nav item or expand icon). This is the literal inversion of the old "only exact `true` enables" rule; the plan does not ask for case-insensitive or trimmed matching, so none was added. Note `VITE_REPORTS_ENABLED` is build-time: changing it needs a rebuild or dev-server restart. **Tests:** both `config/index.test.ts` files now assert default `true`, `"true"` stays `true`, `"false"` disables, and a table of other values (`FALSE`, `0`, `off`, `''`, ...) stay enabled (the old "treats any other value as false" case was replaced by its inverse, as the acceptance criteria allow). No other test needed changes: `AppShell.test.tsx`, `ProjectDetail.test.tsx`, `responsive.test.tsx` and backend `reports.test.ts` already set the flag explicitly. **Docs:** README gains a "Reporting" section; the three `.env` examples now show `...=true` with kill-switch comments (and `.env.production.example` gains `VITE_REPORTS_ENABLED`); `routes/README.md` no longer says "Disabled by default". **Deployment finding (not edited):** `render.yaml` sets neither `REPORTS_ENABLED` nor `VITE_REPORTS_ENABLED`, so the next Render deploy of this code enables reporting on both services. To keep a kill switch on Render, add `REPORTS_ENABLED=false` (backend) and `VITE_REPORTS_ENABLED=false` (frontend static site, then rebuild) in the dashboard or `render.yaml`.
  - **Maintainer smoke-test checklist (T50, not run by the agent, D6):**
    1. With neither `REPORTS_ENABLED` nor `VITE_REPORTS_ENABLED` set (remove them from your local `.env` files, restart backend and frontend), open a project and click the Quick Stats expand icon: the report modal loads.
    2. Open `/reports` from the nav, apply a status filter and a date range: the URL reflects them (`status`, `from`, `to`), and a reload keeps them.
    3. Set both `REPORTS_ENABLED=false` and `VITE_REPORTS_ENABLED=false`, restart: the nav item, the expand icon and `/reports` are gone, and `/api/reports/*` returns 404 (kill switch).
  - **Spec reference:** §6 X-4; whole spec
  - **Depends on:** T37, T46, T47, T48, T49
  - **⚠️ Final enablement task — the only user-visible switch.** Everything before this merged dark. Do not land T50 until every prior task is `[x]`.
  - **Files touched:**
    - `packages/backend/src/config/index.ts` (modified — default `reports.enabled` to `true`)
    - `packages/backend/src/config/index.test.ts` (modified)
    - `packages/frontend/src/config/index.ts` (modified — default to `true`)
    - `packages/frontend/src/config/index.test.ts` (modified)
    - `.env.example`, `.env.production.example`, `packages/frontend/.env.example` (modified)
    - `README.md` (modified — document the reporting features)
  - **Acceptance criteria:**
    - Both flags default to `true`; setting the env var to `false` still fully disables both surfaces, retaining the kill switch.
    - Config tests updated to assert the inverted default and the explicit-off path.
    - Full suite green: `npm run test` across both workspaces.
    - `npm run build` succeeds for both workspaces.
    - **Maintainer-performed smoke test (not the agent's — D6):** open the project report from Quick Stats, and load `/reports` with filters applied and reflected in the URL. The agent prepares a short checklist in the PR and stops; it must not run a browser. Leave this checkbox unmarked until the maintainer confirms.
    - README gains a short reporting section describing both surfaces and the flag.
  - **Non-breaking note:** This task **intentionally** changes runtime behavior — it is the single point at which reporting becomes visible. The kill switch is retained so a rollback is a config change, not a revert.
  - **Out of scope:** Anything in §8's out-of-scope list — export/print, per-milestone estimates, cross-renovator aggregation, client-facing links, task categorization, scheduled reports, resource costs in totals.

---

## Optional follow-ups

Not required by the spec's acceptance criteria. Each is independently landable after T50 and is listed because §7 recommends it or because this plan deliberately deferred it.

- [ ] **O1. Estimate-at-completion forecast**
  - **Spec reference:** §7 "Add a forecast figure"
  - **Depends on:** T12, T30
  - Adds actual-to-date ÷ progress as an EAC figure to `progress.ts` and the progress block. §7 calls it "the single most decision-useful number for a renovator mid-project," and it needs no new data. Note it should divide by the **cost-weighted** progress from D3 rather than the milestone-count percent, or the forecast inherits exactly the small-project distortion PR-4 exists to correct.

- [ ] **O2. Align `MilestoneList`'s overdue check with the date-based rule**
  - **Spec reference:** §7 "Close the overdue-status gap"; §3
  - **Depends on:** T11, T31
  - `MilestoneList.tsx:82–84` checks `status === MilestoneStatus.OVERDUE`, which **nothing in the backend ever writes** — so the overdue badge is currently unreachable. Either compute it from dates in the UI (matching T11) or have the backend write the status. **⚠️ This changes existing user-visible behavior**: milestone rows that render normally today would begin showing overdue styling. It is deliberately excluded from v1 for that reason and needs its own review.

- [ ] **O3. Task categories for per-trade benchmarking**
  - **Spec reference:** §7 "Add task categories later"; §8 (out of scope for v1)
  - **Depends on:** T50
  - Blocked only by tasks not persisting the work-item template's category. §7 calls cost per sq.m. by trade "the most valuable benchmark a renovator can have."

- [ ] **O4. Drawer primitive for reports**
  - **Spec reference:** §7 "Consider a Drawer primitive later"
  - **Depends on:** T50
  - A slide-over preserving dashboard context. The modal is correct for v1; revisit only if reporting grows.

- [ ] **O5. Make exclusion visible**
  - **Spec reference:** §2 DM-7; §5 RR-10
  - **Depends on:** T53, T18, T41
  - Excluded projects silently vanish from portfolio analytics, which is the requested behavior but can later look like missing data. Candidates: an "Excluded" badge on the project list/detail, and an "N projects excluded from these figures" note on the portfolio page (needs a count in the `PortfolioReport` payload, i.e. a contract change in T9/T21). Not requested for v1, so deliberately left out; revisit if the omission causes confusion.

---

## Notes for implementing agents

- **This file is the progress source of truth.** Mark `[x]` and commit the checkbox with the work in the same commit.
- **One task per session.** Each task is scoped to be implementable, tested, and committed in one focused session. If a task turns out larger than that, split it and add the split back to this document rather than expanding scope.
- **Non-breaking by default.** Every task except T50 (and T3/T6/T53, which add one optional form field each) is designed to merge to `main` without changing runtime behavior. If you find yourself needing to edit an existing test's assertions, stop — that is a signal the change is not additive, and it needs review.
- **Respect the ⚠️ markers.** They now mean a hard ordering or commit constraint. Do not sequence around them silently.
- **§D is binding.** The six decisions are resolved and encoded in the tasks that implement them. Do not substitute a different charting library, date-range rule, progress formula, or burndown unit. If implementation reveals a decision is actually unworkable, stop and raise it rather than quietly choosing an alternative.
- **No e2e, no browser automation, no visual verification (D6).** Do not install Playwright or Cypress. Do not run browser checks or take screenshots. Automated coverage stops at Testing Library and supertest. The maintainer does UI testing manually — T48 and T50 have explicit maintainer-performed steps, and their checkboxes stay unmarked until that sign-off.
- **Run the right suite.** `npm run test --workspace=frontend` needs no services. `npm run test --workspace=backend` needs a **live PostgreSQL** — service and route tests initialize a real `AppDataSource`. The pure metric modules from T10–T14 deliberately have no TypeORM import so their tests run without a database.
- **Charts need the jsdom stub.** After T23, `src/test/setup.ts` carries a `ResizeObserver` stub. Without it Recharts' `ResponsiveContainer` renders nothing in jsdom and chart tests pass while asserting against an empty container. If a chart test mysteriously finds no SVG nodes, check that stub first.
- **Follow house conventions** in `.kiro/steering/structure.md` and `tech.md`: thin routes, logic in services, config read only in `config/index.ts`, co-located tests, no `any`, no hardcoded UI strings.

## Task dependency graph

Waves of tasks with no unmet dependencies, safe to run in parallel within a wave. With §D resolved, no task is decision-blocked and the graph is executable as-is from wave 0.

```json
{
  "waves": [
    { "id": 0,  "tasks": ["T1", "T4", "T7", "T8", "T9", "T15", "T22", "T23", "T51"] },
    { "id": 1,  "tasks": ["T2", "T5", "T10", "T11", "T14", "T20", "T21", "T52"] },
    { "id": 2,  "tasks": ["T3", "T6", "T12", "T24", "T25", "T26", "T53"] },
    { "id": 3,  "tasks": ["T13", "T18"] },
    { "id": 4,  "tasks": ["T16"] },
    { "id": 5,  "tasks": ["T17"] },
    { "id": 6,  "tasks": ["T19", "T27"] },
    { "id": 7,  "tasks": ["T28", "T38", "T49"] },
    { "id": 8,  "tasks": ["T29", "T30", "T31", "T32", "T33", "T34", "T35", "T39"] },
    { "id": 9,  "tasks": ["T36", "T40"] },
    { "id": 10, "tasks": ["T37", "T41", "T42", "T43", "T44"] },
    { "id": 11, "tasks": ["T45"] },
    { "id": 12, "tasks": ["T46"] },
    { "id": 13, "tasks": ["T47", "T48"] },
    { "id": 14, "tasks": ["T50"] }
  ]
}
```
