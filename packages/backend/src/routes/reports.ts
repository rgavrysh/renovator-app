import { Router, Request, Response } from 'express';
import { ProjectStatus } from '../entities/Project';
import { ProjectReportService } from '../services/ProjectReportService';
import { PortfolioReportService } from '../services/PortfolioReportService';
import type { IsoDate, PortfolioFilters, ReportProjectStatus } from '../services/reports/contracts';
import { authenticate } from '../middleware';

const router = Router();
const projectReportService = new ProjectReportService();

const KNOWN_STATUSES: string[] = Object.values(ProjectStatus);

function isReportStatus(value: string): value is ReportProjectStatus {
  return KNOWN_STATUSES.includes(value);
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `true` for a real `YYYY-MM-DD` calendar date (rejects `2026-02-30`). */
function isIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) {
    return false;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day
  );
}

/** Local calendar date as `YYYY-MM-DD`. */
function toLocalIsoDate(year: number, monthIndex: number, day: number): IsoDate {
  return [
    String(year).padStart(4, '0'),
    String(monthIndex + 1).padStart(2, '0'),
    String(day).padStart(2, '0'),
  ].join('-');
}

/** `today` minus `months`, clamping the day to the last day of the target month (29 Feb -> 28 Feb). */
function monthsBefore(today: Date, months: number): IsoDate {
  const target = new Date(today.getFullYear(), today.getMonth() - months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return toLocalIsoDate(target.getFullYear(), target.getMonth(), Math.min(today.getDate(), lastDay));
}

type PortfolioQuery = { filters: PortfolioFilters } | { error: string };

/**
 * Validates the portfolio query string and resolves defaults (D2, RR-2):
 * statuses = every status except `archived`; range = trailing 12 months ending today.
 * An absent or empty parameter counts as omitted.
 */
function resolvePortfolioFilters(query: Request['query'], now: Date): PortfolioQuery {
  const { status, from, to } = query;

  let statuses: ReportProjectStatus[];
  if (status === undefined || status === '') {
    statuses = KNOWN_STATUSES.filter(isReportStatus).filter((s) => s !== ProjectStatus.ARCHIVED);
  } else {
    const requested = typeof status === 'string' ? status.split(',').map((s) => s.trim()) : [];
    if (requested.length === 0 || !requested.every(isReportStatus)) {
      return { error: 'Invalid project status' };
    }
    statuses = Array.from(new Set(requested));
  }

  const today = toLocalIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
  const rawFrom = from === undefined || from === '' ? monthsBefore(now, 12) : from;
  const rawTo = to === undefined || to === '' ? today : to;
  if (
    typeof rawFrom !== 'string' ||
    typeof rawTo !== 'string' ||
    !isIsoDate(rawFrom) ||
    !isIsoDate(rawTo)
  ) {
    return { error: 'Invalid date format' };
  }
  if (rawTo < rawFrom) {
    return { error: 'Invalid date range' };
  }

  return { filters: { statuses, from: rawFrom, to: rawTo } };
}

/**
 * GET /api/reports/projects/:projectId
 * Project execution report. Read-only; scoped to the authenticated owner.
 * Mounted only when `config.reports.enabled` is true (see index.ts).
 */
router.get('/projects/:projectId', authenticate, async (req: Request, res: Response) => {
  try {
    const { projectId } = req.params;

    const report = await projectReportService.getProjectReport(projectId, req.userId!);
    res.json(report);
  } catch (error) {
    if (error instanceof Error && error.message === 'Project not found') {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    console.error('Error generating project report:', error);
    res.status(500).json({ error: 'Failed to generate project report' });
  }
});

/**
 * GET /api/reports/portfolio?status=a,b&from=YYYY-MM-DD&to=YYYY-MM-DD
 * Renovator portfolio report. Read-only; scoped to the authenticated owner.
 * Omitted parameters resolve to the defaults (D2) and the resolved filters are
 * echoed in the response (RR-3).
 * Mounted only when `config.reports.enabled` is true (see index.ts).
 */
router.get('/portfolio', authenticate, async (req: Request, res: Response) => {
  try {
    const resolved = resolvePortfolioFilters(req.query, new Date());
    if ('error' in resolved) {
      res.status(400).json({ error: resolved.error });
      return;
    }

    const report = await new PortfolioReportService().getPortfolioReport(
      req.userId!,
      resolved.filters
    );
    res.json(report);
  } catch (error) {
    console.error('Error generating portfolio report:', error);
    res.status(500).json({ error: 'Failed to generate portfolio report' });
  }
});

export default router;
