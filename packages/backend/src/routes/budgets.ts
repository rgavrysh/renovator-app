import { Router, Request, Response } from 'express';
import { BudgetService } from '../services/BudgetService';
import { ProjectService } from '../services/ProjectService';
import { authenticate } from '../middleware';
import { BudgetCategory } from '../entities/BudgetItem';

const router = Router();
const budgetService = new BudgetService();
const projectService = new ProjectService();

type ParsedExpenseDate =
  | { valid: true; value: Date | null | undefined }
  | { valid: false };

/**
 * Parse an optional expense date from a request body.
 * Absent -> undefined; null or '' -> null (clears on update); otherwise a
 * date string that must parse to a real date.
 */
function parseExpenseDate(value: unknown): ParsedExpenseDate {
  if (value === undefined) return { valid: true, value: undefined };
  if (value === null || value === '') return { valid: true, value: null };
  if (typeof value !== 'string') return { valid: false };

  const parsed = new Date(value);
  if (isNaN(parsed.getTime())) return { valid: false };
  return { valid: true, value: parsed };
}

/**
 * POST /api/projects/:projectId/budget
 * Create a budget for a project
 */
router.post('/:projectId/budget', authenticate, async (req: Request, res: Response) => {
  try {
    const { projectId } = req.params;

    // Verify project exists and user owns it
    try {
      await projectService.getProject(projectId, req.userId!);
    } catch (error) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const { totalEstimated } = req.body || {};

    if (totalEstimated !== undefined) {
      if (typeof totalEstimated !== 'number' || totalEstimated < 0) {
        res.status(400).json({ error: 'totalEstimated must be a non-negative number' });
        return;
      }
    }

    const budget = await budgetService.createBudget(projectId, { totalEstimated });
    res.status(201).json(budget);
  } catch (error) {
    if (error instanceof Error && error.message === 'Budget already exists for this project') {
      res.status(409).json({ error: 'Budget already exists for this project' });
      return;
    }
    console.error('Error creating budget:', error);
    res.status(500).json({ error: 'Failed to create budget' });
  }
});

/**
 * GET /api/projects/:projectId/budget
 * Get budget for a project
 */
router.get('/:projectId/budget', authenticate, async (req: Request, res: Response) => {
  try {
    const { projectId } = req.params;

    // Verify project exists and user owns it
    try {
      await projectService.getProject(projectId, req.userId!);
    } catch (error) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const budget = await budgetService.getBudget(projectId);
    res.json(budget);
  } catch (error) {
    if (error instanceof Error && error.message === 'Budget not found') {
      res.status(404).json({ error: 'Budget not found' });
      return;
    }
    console.error('Error getting budget:', error);
    res.status(500).json({ error: 'Failed to get budget' });
  }
});

/**
 * PUT /api/projects/:projectId/budget
 * Update a budget (e.g. totalEstimated)
 */
router.put('/:projectId/budget', authenticate, async (req: Request, res: Response) => {
  try {
    const { projectId } = req.params;

    // Verify project exists and user owns it
    try {
      await projectService.getProject(projectId, req.userId!);
    } catch (error) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const { totalEstimated } = req.body;

    if (totalEstimated !== undefined) {
      if (typeof totalEstimated !== 'number' || totalEstimated < 0) {
        res.status(400).json({ error: 'totalEstimated must be a non-negative number' });
        return;
      }
    }

    const budget = await budgetService.updateBudget(projectId, { totalEstimated });
    res.json(budget);
  } catch (error) {
    if (error instanceof Error && error.message === 'Budget not found') {
      res.status(404).json({ error: 'Budget not found' });
      return;
    }
    console.error('Error updating budget:', error);
    res.status(500).json({ error: 'Failed to update budget' });
  }
});

/**
 * DELETE /api/projects/:projectId/budget
 * Delete the entire budget for a project (including all budget items)
 */
router.delete('/:projectId/budget', authenticate, async (req: Request, res: Response) => {
  try {
    const { projectId } = req.params;

    // Verify project exists and user owns it
    try {
      await projectService.getProject(projectId, req.userId!);
    } catch (error) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    await budgetService.deleteBudget(projectId);
    res.status(204).send();
  } catch (error) {
    if (error instanceof Error && error.message === 'Budget not found') {
      res.status(404).json({ error: 'Budget not found' });
      return;
    }
    console.error('Error deleting budget:', error);
    res.status(500).json({ error: 'Failed to delete budget' });
  }
});

/**
 * POST /api/budgets/:budgetId/items
 * Add a budget item to a budget
 */
router.post('/:budgetId/items', authenticate, async (req: Request, res: Response) => {
  try {
    const { budgetId } = req.params;
    const { name, category, customCategory, actualCost, expenseDate, notes, milestoneId } = req.body;

    // Validate required fields
    if (!name || !category) {
      res.status(400).json({ 
        error: 'Missing required fields: name, category' 
      });
      return;
    }

    // Validate category
    if (!Object.values(BudgetCategory).includes(category)) {
      res.status(400).json({ error: 'Invalid budget category' });
      return;
    }

    if (actualCost !== undefined && (typeof actualCost !== 'number' || actualCost < 0)) {
      res.status(400).json({ error: 'actualCost must be a non-negative number' });
      return;
    }

    const parsedExpenseDate = parseExpenseDate(expenseDate);
    if (!parsedExpenseDate.valid) {
      res.status(400).json({ error: 'Invalid date format' });
      return;
    }

    // Verify budget exists and user owns the project
    try {
      const budget = await budgetService.calculateVariance(budgetId);
      await projectService.getProject(budget.projectId, req.userId!);
    } catch (error) {
      if (error instanceof Error && error.message === 'Budget not found') {
        res.status(404).json({ error: 'Budget not found' });
        return;
      }
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const budgetItem = await budgetService.addBudgetItem(budgetId, {
      name,
      category,
      customCategory,
      actualCost,
      expenseDate: parsedExpenseDate.value,
      notes,
      milestoneId,
    });

    res.status(201).json(budgetItem);
  } catch (error) {
    console.error('Error adding budget item:', error);
    res.status(500).json({ error: 'Failed to add budget item' });
  }
});

/**
 * PUT /api/budget-items/:id
 * Update a budget item
 */
router.put('/budget-items/:id', authenticate, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { name, category, customCategory, actualCost, expenseDate, notes, milestoneId } = req.body;

    const updateData: any = {};

    if (name !== undefined) updateData.name = name;
    if (notes !== undefined) updateData.notes = notes;
    if (milestoneId !== undefined) updateData.milestoneId = milestoneId || null;

    // Validate category if provided
    if (category !== undefined) {
      if (!Object.values(BudgetCategory).includes(category)) {
        res.status(400).json({ error: 'Invalid budget category' });
        return;
      }
      updateData.category = category;
      updateData.customCategory = category === BudgetCategory.OTHER ? (customCategory || null) : null;
    }

    if (actualCost !== undefined) {
      if (typeof actualCost !== 'number' || actualCost < 0) {
        res.status(400).json({ error: 'actualCost must be a non-negative number' });
        return;
      }
      updateData.actualCost = actualCost;
    }

    // Expense date: null/'' clears it, otherwise it must parse to a real date
    const parsedExpenseDate = parseExpenseDate(expenseDate);
    if (!parsedExpenseDate.valid) {
      res.status(400).json({ error: 'Invalid date format' });
      return;
    }
    if (parsedExpenseDate.value !== undefined) {
      updateData.expenseDate = parsedExpenseDate.value;
    }

    // Get budget item to verify ownership
    try {
      const budgetItem = await budgetService.updateBudgetItem(id, {});
      const budget = await budgetService.calculateVariance(budgetItem.budgetId);
      await projectService.getProject(budget.projectId, req.userId!);
    } catch (error) {
      if (error instanceof Error && error.message === 'Budget item not found') {
        res.status(404).json({ error: 'Budget item not found' });
        return;
      }
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const updatedItem = await budgetService.updateBudgetItem(id, updateData);
    res.json(updatedItem);
  } catch (error) {
    console.error('Error updating budget item:', error);
    res.status(500).json({ error: 'Failed to update budget item' });
  }
});

/**
 * DELETE /api/budget-items/:id
 * Delete a budget item
 */
router.delete('/budget-items/:id', authenticate, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    // Get budget item to verify ownership
    try {
      const budgetItem = await budgetService.updateBudgetItem(id, {});
      const budget = await budgetService.calculateVariance(budgetItem.budgetId);
      await projectService.getProject(budget.projectId, req.userId!);
    } catch (error) {
      if (error instanceof Error && error.message === 'Budget item not found') {
        res.status(404).json({ error: 'Budget item not found' });
        return;
      }
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    await budgetService.deleteBudgetItem(id);
    res.status(204).send();
  } catch (error) {
    console.error('Error deleting budget item:', error);
    res.status(500).json({ error: 'Failed to delete budget item' });
  }
});

/**
 * GET /api/budgets/:budgetId/alerts
 * Get budget alerts for a budget
 */
router.get('/:budgetId/alerts', authenticate, async (req: Request, res: Response) => {
  try {
    const { budgetId } = req.params;

    // Verify budget exists and user owns the project
    try {
      const budget = await budgetService.calculateVariance(budgetId);
      await projectService.getProject(budget.projectId, req.userId!);
    } catch (error) {
      if (error instanceof Error && error.message === 'Budget not found') {
        res.status(404).json({ error: 'Budget not found' });
        return;
      }
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const alerts = await budgetService.checkBudgetAlerts(budgetId);
    res.json(alerts);
  } catch (error) {
    console.error('Error getting budget alerts:', error);
    res.status(500).json({ error: 'Failed to get budget alerts' });
  }
});

/**
 * POST /api/projects/:projectId/budget/recalculate-tasks
 * Recalculate budget totals from tasks
 */
router.post('/:projectId/budget/recalculate-tasks', authenticate, async (req: Request, res: Response) => {
  try {
    const { projectId } = req.params;

    // Verify project exists and user owns it
    try {
      await projectService.getProject(projectId, req.userId!);
    } catch (error) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    await budgetService.recalculateBudgetTotalsForProject(projectId);
    const budget = await budgetService.getBudget(projectId);
    res.json(budget);
  } catch (error) {
    if (error instanceof Error && error.message === 'Budget not found') {
      res.status(404).json({ error: 'Budget not found' });
      return;
    }
    console.error('Error recalculating budget:', error);
    res.status(500).json({ error: 'Failed to recalculate budget' });
  }
});

/**
 * GET /api/projects/:projectId/budget/export
 * Export budget to PDF
 */
router.get('/:projectId/budget/export', authenticate, async (req: Request, res: Response) => {
  try {
    const { projectId } = req.params;

    // Verify project exists and user owns it
    try {
      await projectService.getProject(projectId, req.userId!);
    } catch (error) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    // Get language from query parameter (default to 'en')
    const lang = (req.query.lang as string) || 'en';
    const milestoneId = req.query.milestoneId as string | undefined;

    // Generate PDF
    const pdfBuffer = await budgetService.exportBudgetToPDF(projectId, lang, milestoneId);

    // Set response headers for PDF download
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="budget-${projectId}.pdf"`);
    res.setHeader('Content-Length', pdfBuffer.length);

    res.send(pdfBuffer);
  } catch (error) {
    if (error instanceof Error && error.message === 'Budget not found') {
      res.status(404).json({ error: 'Budget not found' });
      return;
    }
    console.error('Error exporting budget to PDF:', error);
    res.status(500).json({ error: 'Failed to export budget to PDF' });
  }
});

export default router;
