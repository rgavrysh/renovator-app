# Reporting Features: Requirements

Status: reviewed, scope and prerequisites confirmed
Scope: requirements only. This document deliberately contains no implementation plan, task breakdown, or technical design.

Two new reporting areas are specified:

1. **Project execution report** — an expanded view of a single project, opened from the existing Quick Stats tile on the project detail page.
2. **Renovator portfolio report** — a cross-project view for the signed-in renovator, covering status mix, cost/size distribution, and outlier identification.

---

## 1. Confirmed scope decisions

These were settled before writing the spec and constrain everything below.

- **Time-series data**: add real dated spend data rather than approximating a curve from record-creation timestamps.
- **Categories**: report the 7 `budget_items` categories only. Tasks stay uncategorized; task spend gets its own milestone-based breakdown instead.
- **Milestone money**: actuals only, derived from linked tasks and budget items. No per-milestone estimate field is introduced.
- **Project size**: a new optional area field on the project, with fixed cohort thresholds.
- **Report surface**: a centered full-screen modal, using the existing `Modal` component.
- **Audience**: the signed-in renovator's own projects only. Internal use; nothing client-facing.
- **Burndown baseline**: a straight line from the total estimate at start date down to zero at estimated end date.
- **Bubble chart axes**: X = area in sq.m., Y = total cost, bubble size = cost, color = status.
- **Cohort comparison**: show both raw totals and per-sq.m. normalized values, with each project's deviation from its cohort average.
- **Export**: out of scope for v1.

---

## 2. Data-model prerequisites

These are requirements, not implementation steps. The reports below cannot meet their acceptance criteria without them. DM-1 to DM-6 were accepted as in-scope at review; DM-7 was added afterwards at the maintainer's request.

- **DM-1 Project area.** Add an optional numeric area in sq.m. to [Project](../packages/backend/src/entities/Project.ts) and to the project create/edit form. There is no size or area field today. Projects without a value are excluded from all area-based reporting and are counted in a visible "no area recorded" bucket rather than silently dropped.

- **DM-2 Spend date on budget items.** Add an optional expense date to [BudgetItem](../packages/backend/src/entities/BudgetItem.ts). The entity currently has `actual_cost` but no expense date, only `created_at`/`updated_at`, so no time axis exists. Existing rows fall back to `created_at`.

- **DM-3 Task spend recognition.** Task cost is recognized on `tasks.completed_date`. No new field is needed, but a consequence must be surfaced in the UI: `calculateTotalTaskCosts` in [TaskService](../packages/backend/src/services/TaskService.ts) sums `actual_price` for **every** task regardless of status, so incomplete tasks contribute to `budgets.total_actual` while having no date to plot. The burndown curve therefore will not end at the headline total. Reports must show **realized to date** and **committed total** as two distinct, labeled numbers rather than hiding the difference.

- **DM-4 Portfolio aggregate endpoint.** No cross-project aggregate API exists; [projects.ts](../packages/backend/src/routes/projects.ts) only lists projects scoped by `owner_id`. The renovator report requires a server-side aggregate scoped identically.

- **DM-5 Milestone progress exposure.** `calculateProgress`, `calculateMilestoneProgress`, and `getTimeline` already exist in [MilestoneService](../packages/backend/src/services/MilestoneService.ts) but have no HTTP route. Reports need these server-side rather than recomputed in the browser.

- **DM-6 Modal size.** [Modal](../packages/frontend/src/components/ui/Modal.tsx) caps out at `size="xl"`, which is `max-w-4xl`. A report-scale width is required. Escape-key and backdrop-click dismissal are already handled by the component.

- **DM-7 Exclude from reporting.** Add a per-project flag, defaulting to "included", that the renovator can set from the project's details. Every existing and new project is included in portfolio analytics unless the renovator deliberately marks it "Exclude from reporting". The flag applies to the portfolio report only (see RR-10); it never affects the project's own execution report.

---

## 3. Metric contract

Every number in both reports must resolve to exactly one of these definitions. Ambiguity here is the primary risk in the whole feature: the same word meaning two things in two panels destroys trust in the reports.

- **Total actual cost** = `budgets.total_actual`, which equals `total_actual_from_items` + `total_actual_from_tasks`. `resources.cost` is deliberately excluded, matching `recalculateBudgetTotals` in [BudgetService](../packages/backend/src/services/BudgetService.ts). Reports must not compute a competing total.
- **Estimated budget** = `budgets.total_estimated`. This is the only estimate in the system; per-line estimates were removed from both tasks and budget items in earlier migrations.
- **Task cost** = `tasks.actual_price`, which is `price * amount`.
- **Milestone actual** = sum of `tasks.actual_price` plus sum of `budget_items.actual_cost` for rows whose `milestone_id` matches. Tasks and budget items with a null `milestone_id` roll into an explicit **Unassigned** bucket that is always displayed.
- **Milestone schedule variance** = `completed_date` minus `target_date`, in days, negative meaning early. Consistent with `getForecastVarianceDays` in [MilestoneList](../packages/frontend/src/components/MilestoneList.tsx).
- **Overdue** is always computed from dates, never from `MilestoneStatus.OVERDUE`. `checkOverdueMilestones` queries by date but never writes that status, so any status-based overdue count would read zero.
- **Project duration** = `actual_end_date` minus `start_date` when the project is completed, otherwise today minus `start_date`. Planned duration = `estimated_end_date` minus `start_date`.
- **Budget health** reuses the existing thresholds from `checkBudgetAlerts`: warning when actual exceeds estimate by more than 10 percent, critical beyond 20 percent. Note the existing rule only fires on overspend; underspend is not flagged.
- **Size cohorts**: small when area is under 50 sq.m., medium when area is 50 to 90 inclusive, large when area is over 90.
- **Cohort baseline** is computed from **completed projects only**. In-progress projects are plotted for reference but excluded from averages; otherwise partially-spent projects drag every average downward and make comparison meaningless.

---

## 4. Part 1: Project execution report

### Entry point

- **PR-1** The Quick Stats card in [ProjectDetail.tsx](../packages/frontend/src/pages/ProjectDetail.tsx) gains an expand affordance in its header, opening a full-screen centered modal. It must be dismissible via close button, backdrop click, and the Escape key.
- **PR-2** The existing collapsed Quick Stats content stays unchanged, so the current dashboard is not disrupted.

### Report content

- **PR-3 Header block.** Project name, client name, status badge, start date, estimated end date, actual end date when present, current actual cost, estimated budget, variance in both absolute and percentage terms, and a budget health indicator using the 10/20 percent thresholds.

- **PR-4 Progress block.** Milestone-based completion percent (the current definition) shown alongside a cost-weighted completion percent. Both must be labeled distinctly. A project with a single completed milestone currently reads 100 percent overall, which is misleading and is the exact behavior visible on the live dashboard today.

- **PR-5 Milestone table.** One row per milestone with target date, completed date, status, schedule variance in days, task count and completed task count, and actual cost. Includes an **Unassigned** row for cost not linked to any milestone. Sorted by `order_index`.

- **PR-6 Budget burndown chart.** A planned line from estimated budget at start date to zero at estimated end date, plus an actual-remaining line built from dated budget-item spend and task completion dates, plus a "today" marker. Where committed total exceeds realized-to-date, both figures are shown with an explanatory note (see DM-3).

- **PR-7 Time burndown chart.** Remaining task count or remaining task value over the same date span, so schedule pace is readable independently of money.

- **PR-8 Spend by milestone chart.** Pie or donut of actual cost per milestone, including the Unassigned slice. This is the **primary** money breakdown, because tasks carry most of the cost and have no category.

- **PR-9 Spend by budget category chart.** A separate pie of `budget_items` actual cost across the 7 categories, using `custom_category` as the label where category is `other`. Explicitly labeled as covering budget items only, not task cost, so the two charts are never mistaken for slices of the same total.

- **PR-10 Empty and partial states.** Each block degrades independently: no budget set, no milestones, no dated spend, no completed tasks. A minimal project with one milestone and one task must render a coherent report rather than broken or empty charts.

---

## 5. Part 2: Renovator portfolio report

### Entry point

- **RR-1** A new top-level route and sidebar entry, for example `/reports`, registered in [router.tsx](../packages/frontend/src/router.tsx) and [Sidebar.tsx](../packages/frontend/src/components/layout/Sidebar.tsx). Data covers only projects whose `owner_id` is the signed-in user.

### Filters

- **RR-2** A status multi-select over the five `ProjectStatus` values, and a date-range filter. Default range semantics: a project is included when its active span **overlaps** the selected range. Archived projects are excluded unless explicitly selected.
- **RR-3** Filters apply to every panel on the page and are reflected in the URL, so a view can be bookmarked and re-opened.

### Panels

- **RR-4 Status summary.** Project counts grouped by status, with total portfolio value per status. Each count is clickable and narrows the status filter.

- **RR-5 KPI row.** Active project count, total portfolio actual cost, average cost per sq.m. across completed projects that have an area, and on-time completion rate, defined as completed projects whose actual end date is on or before the estimated end date.

- **RR-6 Bubble chart.** X = area in sq.m., Y = total actual cost, bubble size = total actual cost, color = status. Hover reveals project name, client, area, cost, and duration. Clicking navigates to the project. Projects without a recorded area are listed separately beneath the chart rather than silently omitted.

- **RR-7 Cohort analysis.** Projects grouped into small, medium, and large. Per cohort: number of projects, average and median total cost, average cost per sq.m., average duration in days, and average days per sq.m.

- **RR-8 Outlier identification.** Within each cohort, every project shows its deviation from the cohort average for both cost and duration, in raw and per-sq.m. terms. Outlier flagging is suppressed when a cohort has fewer than four completed projects, and the panel states why, because an early portfolio is too small for the label to carry meaning.

- **RR-9 Empty states.** Clear messaging when no projects match the filters, when no projects have an area recorded, and when no projects are completed yet so no baseline exists.

- **RR-10 Excluded projects.** A project flagged "Exclude from reporting" (DM-7) is omitted from every portfolio panel: status summary, KPIs, bubble chart, cohort averages and outlier deviations. It is omitted from the baseline as well as from the display, so excluding an unrepresentative project (a one-off, a test entry, a partial job) cannot skew the cohorts. The project's own execution report (Part 1) remains available regardless of the flag.

---

## 6. Cross-cutting requirements

- **X-1** A charting library must be introduced; none is installed today. It must work with React 18, Vite, and Tailwind, and support line, pie/donut, and bubble/scatter charts.
- **X-2** All new user-facing strings go through i18next, matching the existing convention.
- **X-3** Money and date formatting reuses existing helpers so reports match the rest of the app.
- **X-4** Aggregation happens server-side in the new report endpoints, not by loading all projects into the browser.
- **X-5** Every report endpoint enforces `owner_id` scoping, consistent with `getProject` in [ProjectService](../packages/backend/src/services/ProjectService.ts).
- **X-6** Charts must be readable at the 1440px desktop width used in `docs/ux-review`, and degrade to a stacked single column on mobile.
- **X-7** No report may mutate data.

---

## 7. Recommendations

Items below were not requested but are proposed on the basis of what the current data model and dashboard reveal.

- **Capture area now.** Ship the area field on the project form ahead of the reports themselves. Cohort analysis is worthless until data accumulates, and every project created in the meantime is a permanent gap in the dataset.
- **Add cost-weighted progress.** Milestone-count progress is actively misleading on small projects; the current dashboard shows 100 percent on a project that is one milestone long.
- **Add a forecast figure.** Estimate-at-completion — actual-to-date divided by progress — is the single most decision-useful number for a renovator mid-project, and requires no new data.
- **Surface unassigned cost prominently.** `milestone_id` is nullable on both tasks and budget items, so unassigned cost is likely to be significant. Making it visible drives data hygiene, which improves every other chart.
- **Close the overdue-status gap.** `checkOverdueMilestones` queries by date but never writes `MilestoneStatus.OVERDUE`, while the frontend checks that status. Either write it or drop the enum value, otherwise report and UI logic will keep diverging.
- **Decide on resources explicitly.** `resources.cost` exists but is excluded from budget totals. Reports will make that omission conspicuous. Recommendation: leave it out of v1 but state it in the report UI.
- **Add task categories later.** Cost per sq.m. broken down by trade would be the most valuable benchmark a renovator can have. It is blocked only by tasks not persisting the work-item template's category, and is worth doing once these reports land.
- **Consider a Drawer primitive later.** The modal is right for v1, but if reporting grows, a slide-over that preserves dashboard context will age better.

---

## 8. Out of scope for v1

- Any export or print output, PDF or CSV.
- Per-milestone or per-category estimated budgets.
- Team, company, or cross-renovator aggregation.
- Client-facing or shareable report links.
- Task-level categorization.
- Scheduled or emailed reports, saved report configurations, and alerting.
- Resource costs in budget totals.

---

## 9. Open questions and known risks

- **Mutable baseline.** `total_estimated` is editable, so changing it retroactively rewrites the entire burndown baseline. Recommendation: accept for v1, revisit only if it causes confusion in practice.
- **Date-range semantics.** RR-2 assumes overlap rather than start-date-within-range. This needs confirmation, as it changes every portfolio-level number.
- **No currency field.** Cost comparison across projects assumes a single currency. A multi-currency portfolio would invalidate the cohort analysis.
- **Small sample sizes.** Most cohort statistics will be unstable for a new user. Partly mitigated by RR-8, but worth monitoring.
- **Backfilling area** for existing projects is manual, so the cohort report may stay thin for some time after launch.
