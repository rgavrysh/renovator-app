# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.2.0] - 2026-12-02

### Added

- **Project report** modal, opened from the Quick Stats expand icon on the
  project page. It shows a header with variance and budget health, milestone and
  cost-weighted progress side by side, a milestone table (with an always-on
  "Unassigned" row and date-based overdue), budget and time burndown charts (time
  burndown toggles between task count and value), and spend donuts by milestone
  and by budget category. Blocks degrade individually when data is missing.
- **Portfolio report** page at `/reports` (new "Reports" nav entry): filter by
  status and date range (kept in the URL, so views are bookmarkable), KPI row,
  status summary, size-vs-cost bubble chart with a list of projects that have no
  area, size-cohort comparison (raw and per sq.m., completed-only baseline) with
  per-project deviation and outlier flags, and distinct empty states.
- Optional **area (sq.m.)** on projects, editable in the project create/edit
  form, and optional **expense date** on budget items, editable in the budget
  item form.
- `exclude_from_reporting` flag on projects to opt a project out of portfolio
  analytics.
- Read-only, owner-scoped endpoints `GET /api/reports/projects/:projectId` and
  `GET /api/reports/portfolio`, plus milestone progress and timeline endpoints.
- Report UI is available in English and Ukrainian; tests guard translation
  parity and hardcoded strings.
- Local demo seed for `roman@renovator.com` with five full projects.
- Database migrations for `area_sqm`, `expense_date` and
  `exclude_from_reporting`.

### Changed

- Report views stack to one column below the `lg` breakpoint and wide tables
  scroll in place.
- `Modal` supports a larger report size.

### Configuration

- Reporting is enabled by default. Set `REPORTS_ENABLED=false` (backend; the
  `/api/reports/*` endpoints return `404`) and `VITE_REPORTS_ENABLED=false`
  (frontend, build-time; hides the nav item, expand icon and `/reports` route)
  to turn it off.

## [1.1.0] - 2026-11-05

### Added

- Milestone filter on the **Budget Summary** panel. Choose all milestones, no
  milestone, or a specific milestone; Total Actual, From Budget Items and From
  Tasks are recalculated to include only the matching budget items and tasks.
  While filtered, Variance and Spent are replaced by the selection's share of the
  project total, and the estimated budget is labelled as project-wide.
- Independent milestone filter on the **Budget Items** panel, with category
  groups, counts and totals recalculated and a no-match message.
- Reusable `MilestoneFilter` menu (icon trigger, keyboard navigation, outside
  click to close) and `MilestoneFilterChip` showing the active filter with a
  one-click clear.
- Budget PDF export pre-selects the milestone currently filtered in the Budget
  Summary.

### Changed

- Budget Summary header actions ("Export to PDF", "Add budget item") are now
  compact icon buttons with tooltips, alongside the filter.
- Budget breakdown amounts are right-aligned with tabular figures.
- UI upgrade (batches A–H): type scale, control heights, flat surfaces and
  motion, self-hosted Inter, semantic status colors, persistent app shell with
  collapsible sidebar, uniform iconography and status glyphs, reading comfort,
  unified list rows, refreshed login and empty states.

### Removed

- "View" link next to the From Tasks amount in the Budget Summary.

### Fixed

- `ProjectDetail` tests no longer fail intermittently: the shared fetch mock
  overrode the photo/document responses, so the photo gallery received a
  non-array payload.

## [1.0.0] - 2026-08-19

- Initial tagged release.

[Unreleased]: ../../compare/v1.2...HEAD
[1.2.0]: ../../compare/v1.1...v1.2
[1.1.0]: ../../compare/v1.0...v1.1
[1.0.0]: ../../releases/tag/v1.0
