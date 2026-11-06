import { Router, Request, Response } from 'express';
import { ProjectReportService } from '../services/ProjectReportService';
import { authenticate } from '../middleware';

const router = Router();
const projectReportService = new ProjectReportService();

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

export default router;
