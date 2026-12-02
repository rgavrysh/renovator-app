# API Routes Documentation

All endpoints require authentication via Bearer token in the Authorization header.

## Project Routes

Base path: `/api/projects`

### Endpoints

#### Create Project
- **POST** `/api/projects`
- **Body**:
  ```json
  {
    "name": "Kitchen Renovation",
    "clientName": "John Doe",
    "clientEmail": "john@example.com",
    "clientPhone": "555-1234",
    "description": "Complete kitchen remodel",
    "areaSqm": 85.5, // optional, number > 0 (square metres)
    "startDate": "2024-01-01",
    "estimatedEndDate": "2024-03-01",
    "status": "planning" // optional
  }
  ```
- **Response**: `201 Created` with project object
- **Errors**: 
  - `400` - Missing required fields or invalid data (`{ "error": "Invalid area" }` when `areaSqm` is present but not a number greater than 0)
  - `401` - Unauthorized

#### List Projects
- **GET** `/api/projects`
- **Query Parameters**:
  - `status` - Filter by status (single or comma-separated: `active,planning`)
  - `startDateFrom` - Filter by start date (ISO format)
  - `startDateTo` - Filter by start date (ISO format)
  - `estimatedEndDateFrom` - Filter by estimated end date (ISO format)
  - `estimatedEndDateTo` - Filter by estimated end date (ISO format)
- **Response**: `200 OK` with array of projects
- **Errors**: 
  - `400` - Invalid query parameters
  - `401` - Unauthorized

#### Search Projects
- **GET** `/api/projects/search?q=kitchen`
- **Query Parameters**:
  - `q` - Search query (searches name and client name)
- **Response**: `200 OK` with array of matching projects
- **Errors**: 
  - `400` - Missing or invalid search query
  - `401` - Unauthorized

#### Get Project
- **GET** `/api/projects/:id`
- **Response**: `200 OK` with project object
- **Errors**: 
  - `404` - Project not found
  - `401` - Unauthorized

#### Update Project
- **PUT** `/api/projects/:id`
- **Body**: Any subset of project fields
  ```json
  {
    "name": "Updated Name",
    "status": "active"
  }
  ```
  `areaSqm` may be set to a number greater than 0, or to `null` to clear it.
- **Response**: `200 OK` with updated project object
- **Errors**: 
  - `400` - Invalid data (`{ "error": "Invalid area" }` for a non-positive or non-numeric `areaSqm`)
  - `404` - Project not found
  - `401` - Unauthorized

#### Delete Project
- **DELETE** `/api/projects/:id`
- **Response**: `204 No Content`
- **Errors**: 
  - `404` - Project not found
  - `401` - Unauthorized

#### Archive Project
- **POST** `/api/projects/:id/archive`
- **Response**: `200 OK` with archived project object
- **Errors**: 
  - `404` - Project not found
  - `401` - Unauthorized

### Project Status Values
- `planning` - Project is in planning phase
- `active` - Project is actively being worked on
- `on_hold` - Project is temporarily paused
- `completed` - Project is finished
- `archived` - Project is archived

### Authentication
All endpoints require a valid Bearer token:
```
Authorization: Bearer <access_token>
```

The authenticated user's ID is automatically used to scope all operations (users can only access their own projects).


## Milestone Routes

Base paths: 
- `/api/projects/:projectId/milestones` - For creating and listing milestones
- `/api/projects/:projectId/timeline` and `/api/projects/:projectId/progress` - Read-only milestone timeline and progress (not behind the reports flag)
- `/api/milestones/:id` - For updating, deleting, and completing milestones

### Endpoints

#### Create Milestone
- **POST** `/api/projects/:projectId/milestones`
- **Body**:
  ```json
  {
    "name": "Foundation Complete",
    "description": "Complete foundation work",
    "targetDate": "2024-03-01",
    "orderIndex": 1,
    "status": "not_started" // optional
  }
  ```
- **Response**: `201 Created` with milestone object
- **Errors**: 
  - `400` - Missing required fields or invalid data
  - `404` - Project not found
  - `401` - Unauthorized

#### List Milestones
- **GET** `/api/projects/:projectId/milestones`
- **Response**: `200 OK` with array of milestones (sorted by target date)
- **Errors**: 
  - `404` - Project not found
  - `401` - Unauthorized

#### Get Milestone Timeline
- **GET** `/api/projects/:projectId/timeline`
- **Response**: `200 OK` with `{ "projectId", "startDate", "endDate", "milestones": [...], "progressPercentage" }`. `startDate`/`endDate` are the first and last milestone target dates. A project with no milestones returns an empty `milestones` array, `progressPercentage: 0`, and today's date for both dates. Read-only: no data is written.
- **Errors**:
  - `404` - `{ "error": "Project not found" }` for a missing project, a project owned by another user, or an invalid project id
  - `500` - `{ "error": "Failed to get milestone timeline" }`
  - `401` - Unauthorized

#### Get Milestone Progress
- **GET** `/api/projects/:projectId/progress`
- **Response**: `200 OK` with `{ "progressPercentage": 50 }` - the whole-number percentage of the project's milestones that are completed (`0` when there are no milestones). Read-only: no data is written.
- **Errors**:
  - `404` - `{ "error": "Project not found" }` for a missing project, a project owned by another user, or an invalid project id
  - `500` - `{ "error": "Failed to calculate milestone progress" }`
  - `401` - Unauthorized

#### Update Milestone
- **PUT** `/api/milestones/:id`
- **Body**: Any subset of milestone fields
  ```json
  {
    "name": "Updated Name",
    "description": "Updated description",
    "targetDate": "2024-04-01",
    "status": "in_progress",
    "orderIndex": 2
  }
  ```
- **Response**: `200 OK` with updated milestone object
- **Errors**: 
  - `400` - Invalid data
  - `404` - Milestone or project not found
  - `401` - Unauthorized

#### Delete Milestone
- **DELETE** `/api/milestones/:id`
- **Response**: `204 No Content`
- **Errors**: 
  - `404` - Milestone or project not found
  - `401` - Unauthorized

#### Complete Milestone
- **POST** `/api/milestones/:id/complete`
- **Response**: `200 OK` with completed milestone object (status set to "completed", completedDate set to current date)
- **Errors**: 
  - `404` - Milestone or project not found
  - `401` - Unauthorized

### Milestone Status Values
- `not_started` - Milestone has not been started
- `in_progress` - Milestone is actively being worked on
- `completed` - Milestone is finished
- `overdue` - Milestone is past target date and not completed

### Notes
- Milestones are automatically sorted by target date when listing
- The `orderIndex` field allows manual ordering of milestones with the same target date
- Completing a milestone automatically sets the `completedDate` to the current date
- Users can only access milestones for projects they own

## Budget Item Routes

Only the budget-item date field is documented here; see `routes/budgets.ts` for the full budget API.

### Endpoints

#### Add Budget Item
- **POST** `/api/budgets/:budgetId/items`
- **Body** (excerpt):
  ```json
  {
    "name": "Tiles",
    "category": "materials",
    "actualCost": 300,
    "expenseDate": "2024-05-10" // optional, date string (YYYY-MM-DD)
  }
  ```
- **Response**: `201 Created` with the budget item
- **Errors**:
  - `400` - `{ "error": "Invalid date format" }` when `expenseDate` is present but not a valid date string

#### Update Budget Item
- **PUT** `/api/budget-items/:id`
- **Body**: Any subset of budget item fields. `expenseDate` may be set to a date string, or to `null` (or `""`) to clear it; omitting it leaves the stored value unchanged.
- **Response**: `200 OK` with the updated budget item
- **Errors**:
  - `400` - `{ "error": "Invalid date format" }` for an invalid `expenseDate`

### Notes
- `expenseDate` only positions an expense on the time axis in reports. It never affects any budget total.
- When `expenseDate` is blank, reports fall back to the item's creation date (`createdAt`) at read time.
- Like other `date` columns, `expenseDate` is returned as a `YYYY-MM-DD` string.

## Report Routes

Base path: `/api/reports`

> **Enabled by default.** The router is mounted in `index.ts` whenever `config.reports.enabled` is true, which is the case unless `REPORTS_ENABLED` is set to exactly `false` (kill switch). With `REPORTS_ENABLED=false`, every `/api/reports/*` path returns the normal Express `404`. This is a plain config flag, not Unleash.

### Endpoints

#### Get Project Report
- **GET** `/api/reports/projects/:projectId`
- **Response**: `200 OK` with the project execution report (header money figures, progress, milestone rows including the always-present `unassigned` row, burndown series, `spendByMilestone`, `spendByCategory`). Read-only: no data is written.
- **Errors**:
  - `404` - `{ "error": "Project not found" }` for a missing project, a project owned by another user, or an invalid project id (deliberately indistinguishable; never `403`)
  - `500` - `{ "error": "Failed to generate project report" }`
  - `401` - Unauthorized

#### Get Portfolio Report
- **GET** `/api/reports/portfolio?status=a,b&from=YYYY-MM-DD&to=YYYY-MM-DD`
- **Query** (all optional; an absent or empty parameter counts as omitted):
  - `status` - comma-separated project statuses (`planning`, `active`, `on_hold`, `completed`, `archived`). Default: every status except `archived`; `archived` is included only when named.
  - `from`, `to` - calendar dates (`YYYY-MM-DD`). A project is included when its active span overlaps `[from, to]`. Defaults: `to` = today, `from` = today minus 12 months (local calendar date; the day is clamped to the end of a shorter month, so 29 Feb becomes 28 Feb). `to` may equal `from` or lie in the future.
- **Response**: `200 OK` with the portfolio report (`filters`, `kpis`, `statusSummary`, `projects`, `projectsWithoutArea`, `cohorts`). `filters` echoes the **resolved** statuses and range (defaults filled in, duplicate statuses removed) so the client can reflect them in the URL. Read-only: no data is written.
- **Errors**:
  - `400` - `{ "error": "Invalid project status" }` for an unknown, blank, or repeated `status` value
  - `400` - `{ "error": "Invalid date format" }` when `from` or `to` is not a real `YYYY-MM-DD` date
  - `400` - `{ "error": "Invalid date range" }` when the resolved `to` is before the resolved `from`
  - `500` - `{ "error": "Failed to generate portfolio report" }`
  - `401` - Unauthorized

### Notes
- The authenticated user's ID is always used as the report owner; a report can never be requested unscoped.
- Projects flagged `excludeFromReporting` never appear in the portfolio report.
- A project flagged `excludeFromReporting` still has its own report; the flag only removes it from the portfolio report.
