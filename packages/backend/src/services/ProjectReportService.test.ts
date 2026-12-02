import { describe, test, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { AppDataSource } from '../config/database';
import { ProjectReportService } from './ProjectReportService';
import { User } from '../entities/User';
import { Project, ProjectStatus } from '../entities/Project';
import { Milestone, MilestoneStatus } from '../entities/Milestone';
import { Task, TaskStatus } from '../entities/Task';
import { Budget } from '../entities/Budget';
import { BudgetItem, BudgetCategory } from '../entities/BudgetItem';

// Local noon on 2026-06-15, so the local calendar date is 2026-06-15 in any timezone.
const TODAY = new Date(2026, 5, 15, 12, 0, 0);

describe('ProjectReportService', () => {
  let service: ProjectReportService;
  let owner: User;
  let otherUser: User;

  const projectRepo = () => AppDataSource.getRepository(Project);
  const milestoneRepo = () => AppDataSource.getRepository(Milestone);
  const taskRepo = () => AppDataSource.getRepository(Task);
  const budgetRepo = () => AppDataSource.getRepository(Budget);
  const itemRepo = () => AppDataSource.getRepository(BudgetItem);

  async function createUser(label: string): Promise<User> {
    const repo = AppDataSource.getRepository(User);
    return repo.save(
      repo.create({
        email: `project-report-${label}-${randomUUID()}@example.com`,
        firstName: 'Report',
        lastName: label,
        idpUserId: `project-report-${label}-${randomUUID()}`,
      })
    );
  }

  async function seedProject(overrides: Partial<Project> = {}): Promise<Project> {
    return projectRepo().save(
      projectRepo().create({
        name: 'Report Project',
        clientName: 'Report Client',
        startDate: new Date('2026-01-01'),
        estimatedEndDate: new Date('2026-12-31'),
        ownerId: owner.id,
        status: ProjectStatus.ACTIVE,
        ...overrides,
      })
    );
  }

  async function seedBudget(projectId: string, values: Partial<Budget> = {}): Promise<Budget> {
    return budgetRepo().save(budgetRepo().create({ projectId, ...values }));
  }

  async function seedMilestone(
    projectId: string,
    values: Partial<Milestone> & Pick<Milestone, 'name' | 'orderIndex'>
  ): Promise<Milestone> {
    return milestoneRepo().save(
      milestoneRepo().create({
        projectId,
        targetDate: new Date('2026-03-01'),
        status: MilestoneStatus.NOT_STARTED,
        ...values,
      })
    );
  }

  async function seedTask(
    projectId: string,
    values: Partial<Task> & Pick<Task, 'name'>
  ): Promise<Task> {
    return taskRepo().save(taskRepo().create({ projectId, ...values }));
  }

  async function seedItem(
    budgetId: string,
    values: Partial<BudgetItem> & Pick<BudgetItem, 'name' | 'category'>
  ): Promise<BudgetItem> {
    return itemRepo().save(itemRepo().create({ budgetId, ...values }));
  }

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }
    service = new ProjectReportService(() => TODAY);
    owner = await createUser('owner');
    otherUser = await createUser('other');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (AppDataSource.isInitialized) {
      // Projects cascade to milestones, tasks and budgets (and budget items).
      await projectRepo().delete({ ownerId: owner.id });
      await projectRepo().delete({ ownerId: otherUser.id });
      const userRepo = AppDataSource.getRepository(User);
      await userRepo.delete({ id: owner.id });
      await userRepo.delete({ id: otherUser.id });
      await AppDataSource.destroy();
    }
  });

  describe('owner scoping (X-5)', () => {
    test('throws Project not found for a missing project', async () => {
      await expect(service.getProjectReport(randomUUID(), owner.id)).rejects.toThrow(
        'Project not found'
      );
    });

    test('throws Project not found for a project owned by another user', async () => {
      const project = await seedProject();
      await expect(service.getProjectReport(project.id, otherUser.id)).rejects.toThrow(
        'Project not found'
      );
    });

    test('throws Project not found for an invalid project UUID or owner UUID', async () => {
      const project = await seedProject();
      await expect(service.getProjectReport('not-a-uuid', owner.id)).rejects.toThrow(
        'Project not found'
      );
      await expect(service.getProjectReport(project.id, 'not-a-uuid')).rejects.toThrow(
        'Project not found'
      );
    });
  });

  describe('header (PR-3)', () => {
    test('sources totalActual from budgets.total_actual rather than re-summing', async () => {
      const project = await seedProject({ actualEndDate: undefined });
      const budget = await seedBudget(project.id, {
        totalEstimated: 1000,
        // Deliberately different from the sum of the rows below (150).
        totalActual: 777,
      });
      await seedItem(budget.id, { name: 'Boards', category: BudgetCategory.MATERIALS, actualCost: 100 });
      await seedTask(project.id, { name: 'Paint', actualPrice: 50 });

      const { header } = await service.getProjectReport(project.id, owner.id);

      expect(header.totalActual).toBe(777);
      expect(header.committedTotal).toBe(777);
      expect(header.totalEstimated).toBe(1000);
      expect(header.varianceAbsolute).toBe(-223);
      expect(header.variancePercent).toBeCloseTo(-22.3, 5);
      expect(header.budgetHealth).toBe('ok');
    });

    test('reports project fields, dates, variance and budget health', async () => {
      const project = await seedProject({
        name: 'Kitchen',
        clientName: 'Ann',
        startDate: new Date('2026-02-01'),
        estimatedEndDate: new Date('2026-08-01'),
        actualEndDate: new Date('2026-09-01'),
        status: ProjectStatus.COMPLETED,
      });
      await seedBudget(project.id, { totalEstimated: 1000, totalActual: 1250 });

      const { header } = await service.getProjectReport(project.id, owner.id);

      expect(header).toMatchObject({
        projectId: project.id,
        name: 'Kitchen',
        clientName: 'Ann',
        status: 'completed',
        startDate: '2026-02-01',
        estimatedEndDate: '2026-08-01',
        actualEndDate: '2026-09-01',
        totalActual: 1250,
        totalEstimated: 1000,
        varianceAbsolute: 250,
        variancePercent: 25,
        budgetHealth: 'critical',
      });
    });

    test('separates realizedToDate from committedTotal', async () => {
      const project = await seedProject();
      const budget = await seedBudget(project.id, {
        totalEstimated: 1000,
        totalActual: 600,
      });
      await seedTask(project.id, {
        name: 'Done',
        status: TaskStatus.COMPLETED,
        completedDate: new Date('2026-03-01'),
        actualPrice: 200,
      });
      await seedTask(project.id, { name: 'Open', actualPrice: 300 });
      await seedItem(budget.id, {
        name: 'Tiles',
        category: BudgetCategory.MATERIALS,
        actualCost: 100,
        expenseDate: new Date('2026-02-10'),
      });

      const { header } = await service.getProjectReport(project.id, owner.id);

      expect(header.committedTotal).toBe(600);
      expect(header.realizedToDate).toBe(300);
    });
  });

  describe('milestones (PR-5)', () => {
    test('lists milestones by order_index with variance, overdue flag, counts and cost, then Unassigned last', async () => {
      const project = await seedProject();
      const budget = await seedBudget(project.id, { totalEstimated: 1000, totalActual: 0 });
      // Inserted out of order on purpose.
      const second = await seedMilestone(project.id, {
        name: 'Second',
        orderIndex: 2,
        targetDate: new Date('2026-04-01'),
      });
      const first = await seedMilestone(project.id, {
        name: 'First',
        orderIndex: 1,
        targetDate: new Date('2026-02-01'),
        completedDate: new Date('2026-01-30'),
        status: MilestoneStatus.COMPLETED,
      });
      await seedTask(project.id, {
        name: 'A',
        milestoneId: first.id,
        status: TaskStatus.COMPLETED,
        actualPrice: 100,
      });
      await seedTask(project.id, { name: 'B', milestoneId: first.id, actualPrice: 20 });
      await seedItem(budget.id, {
        name: 'Item',
        category: BudgetCategory.LABOR,
        milestoneId: first.id,
        actualCost: 5.5,
      });

      const { milestones } = await service.getProjectReport(project.id, owner.id);

      expect(milestones.map((m) => m.name)).toEqual(['First', 'Second', 'unassigned']);
      expect(milestones[0]).toMatchObject({
        milestoneId: first.id,
        isUnassigned: false,
        orderIndex: 1,
        targetDate: '2026-02-01',
        completedDate: '2026-01-30',
        status: 'completed',
        scheduleVarianceDays: -2,
        isOverdue: false,
        taskCount: 2,
        completedTaskCount: 1,
        actualCost: 125.5,
      });
      // Target 2026-04-01 is before today (2026-06-15) and the status is not
      // 'overdue': overdue comes from dates only.
      expect(milestones[1]).toMatchObject({
        milestoneId: second.id,
        status: 'not_started',
        scheduleVarianceDays: null,
        isOverdue: true,
        taskCount: 0,
        completedTaskCount: 0,
        actualCost: 0,
      });
    });

    test('always includes an Unassigned row even when empty', async () => {
      const project = await seedProject();
      await seedBudget(project.id);
      await seedMilestone(project.id, { name: 'Only', orderIndex: 1 });

      const { milestones } = await service.getProjectReport(project.id, owner.id);

      const last = milestones[milestones.length - 1];
      expect(last).toEqual({
        milestoneId: null,
        isUnassigned: true,
        name: 'unassigned',
        orderIndex: null,
        targetDate: null,
        completedDate: null,
        status: null,
        scheduleVarianceDays: null,
        isOverdue: false,
        taskCount: 0,
        completedTaskCount: 0,
        actualCost: 0,
      });
      expect(milestones.filter((m) => m.isUnassigned)).toHaveLength(1);
    });

    test('rolls tasks and budget items without a milestone into Unassigned', async () => {
      const project = await seedProject();
      const budget = await seedBudget(project.id, { totalEstimated: 500 });
      await seedTask(project.id, { name: 'Loose', actualPrice: 40 });
      await seedItem(budget.id, { name: 'Loose item', category: BudgetCategory.PERMITS, actualCost: 10 });

      const { milestones } = await service.getProjectReport(project.id, owner.id);

      expect(milestones).toHaveLength(1);
      expect(milestones[0]).toMatchObject({ isUnassigned: true, taskCount: 1, actualCost: 50 });
    });
  });

  describe('progress (PR-4)', () => {
    test('returns both progress figures from the pure metrics', async () => {
      const project = await seedProject();
      const budget = await seedBudget(project.id, { totalEstimated: 1000, totalActual: 0 });
      const done = await seedMilestone(project.id, {
        name: 'Done',
        orderIndex: 1,
        status: MilestoneStatus.COMPLETED,
        completedDate: new Date('2026-02-01'),
      });
      await seedMilestone(project.id, { name: 'Todo', orderIndex: 2 });
      await seedItem(budget.id, {
        name: 'Spend',
        category: BudgetCategory.LABOR,
        milestoneId: done.id,
        actualCost: 250,
      });

      const { progress } = await service.getProjectReport(project.id, owner.id);

      expect(progress).toEqual({
        milestoneCountPercent: 50,
        costWeightedPercent: 25,
        milestoneCount: 2,
        completedMilestoneCount: 1,
      });
    });
  });

  describe('burndown (PR-6, PR-7)', () => {
    test('emits planned, actual remaining and both task series with the today marker', async () => {
      const project = await seedProject({
        startDate: new Date('2026-01-01'),
        estimatedEndDate: new Date('2026-12-31'),
      });
      const budget = await seedBudget(project.id, { totalEstimated: 1000, totalActual: 300 });
      await seedTask(project.id, {
        name: 'Done',
        status: TaskStatus.COMPLETED,
        completedDate: new Date('2026-03-01'),
        actualPrice: 100,
      });
      await seedTask(project.id, { name: 'Open', actualPrice: 100 });
      await seedItem(budget.id, {
        name: 'Boards',
        category: BudgetCategory.MATERIALS,
        actualCost: 100,
        expenseDate: new Date('2026-02-01'),
      });

      const { burndown } = await service.getProjectReport(project.id, owner.id);

      expect(burndown.todayMarker).toBe('2026-06-15');
      expect(burndown.planned).toEqual([
        { date: '2026-01-01', value: 1000 },
        { date: '2026-12-31', value: 0 },
      ]);
      expect(burndown.actualRemaining.map((p) => p.value)).toEqual([1000, 900, 800, 800]);
      expect(burndown.remainingTaskCount.map((p) => p.value)).toEqual([2, 1, 1]);
      expect(burndown.remainingTaskValue.map((p) => p.value)).toEqual([200, 100, 100]);
    });
  });

  describe('spend breakdowns (PR-8, PR-9)', () => {
    test('spendByMilestone has one slice per milestone in order, Unassigned last even at zero', async () => {
      const project = await seedProject();
      const budget = await seedBudget(project.id, { totalEstimated: 1000 });
      const b = await seedMilestone(project.id, { name: 'B', orderIndex: 2 });
      const a = await seedMilestone(project.id, { name: 'A', orderIndex: 1 });
      await seedTask(project.id, { name: 'T', milestoneId: b.id, actualPrice: 30 });
      await seedItem(budget.id, {
        name: 'I',
        category: BudgetCategory.LABOR,
        milestoneId: a.id,
        actualCost: 20,
      });

      const { spendByMilestone } = await service.getProjectReport(project.id, owner.id);

      expect(spendByMilestone).toEqual([
        { key: a.id, label: 'A', amount: 20, isUnassigned: false, itemsOnly: false, category: null },
        { key: b.id, label: 'B', amount: 30, isUnassigned: false, itemsOnly: false, category: null },
        {
          key: 'unassigned',
          label: 'unassigned',
          amount: 0,
          isUnassigned: true,
          itemsOnly: false,
          category: null,
        },
      ]);
    });

    test('spendByCategory covers budget items only, non-zero categories, in enum order', async () => {
      const project = await seedProject();
      const budget = await seedBudget(project.id, { totalEstimated: 1000 });
      // Task cost must never appear in the category breakdown.
      await seedTask(project.id, { name: 'Task', actualPrice: 999 });
      await seedItem(budget.id, { name: 'P', category: BudgetCategory.PERMITS, actualCost: 5 });
      await seedItem(budget.id, { name: 'L1', category: BudgetCategory.LABOR, actualCost: 10 });
      await seedItem(budget.id, { name: 'L2', category: BudgetCategory.LABOR, actualCost: 15 });
      await seedItem(budget.id, { name: 'Zero', category: BudgetCategory.EQUIPMENT, actualCost: 0 });

      const { spendByCategory } = await service.getProjectReport(project.id, owner.id);

      expect(spendByCategory).toEqual([
        { key: 'labor', label: 'labor', amount: 25, isUnassigned: false, itemsOnly: true, category: 'labor' },
        {
          key: 'permits',
          label: 'permits',
          amount: 5,
          isUnassigned: false,
          itemsOnly: true,
          category: 'permits',
        },
      ]);
    });

    test('labels other slices with custom_category, falling back to other when blank', async () => {
      const project = await seedProject();
      const budget = await seedBudget(project.id, { totalEstimated: 1000 });
      await seedItem(budget.id, {
        name: 'Skip',
        category: BudgetCategory.OTHER,
        customCategory: 'Skip hire',
        actualCost: 40,
      });
      await seedItem(budget.id, {
        name: 'Blank',
        category: BudgetCategory.OTHER,
        customCategory: '   ',
        actualCost: 7,
      });
      await seedItem(budget.id, { name: 'Null', category: BudgetCategory.OTHER, actualCost: 3 });

      const { spendByCategory } = await service.getProjectReport(project.id, owner.id);

      expect(spendByCategory.map((s) => [s.key, s.label, s.amount, s.category])).toEqual([
        ['other', 'other', 10, 'other'],
        ['other:Skip hire', 'Skip hire', 40, 'other'],
      ]);
      expect(spendByCategory.every((s) => s.itemsOnly)).toBe(true);
    });
  });

  describe('read-only (X-7)', () => {
    test('performs no repository save or delete calls', async () => {
      const project = await seedProject();
      const budget = await seedBudget(project.id, { totalEstimated: 100, totalActual: 10 });
      const milestone = await seedMilestone(project.id, { name: 'M', orderIndex: 1 });
      await seedTask(project.id, { name: 'T', milestoneId: milestone.id, actualPrice: 10 });
      await seedItem(budget.id, { name: 'I', category: BudgetCategory.LABOR, actualCost: 1 });

      const writeMethods = [
        'save',
        'insert',
        'update',
        'upsert',
        'delete',
        'remove',
        'softDelete',
        'softRemove',
        'increment',
        'decrement',
      ] as const;
      const spies = [Project, Milestone, Task, Budget, BudgetItem].flatMap((entity) => {
        const repo = AppDataSource.getRepository(entity);
        return writeMethods.map((method) => vi.spyOn(repo, method as 'save'));
      });
      const managerSave = vi.spyOn(AppDataSource.manager, 'save');
      const managerRemove = vi.spyOn(AppDataSource.manager, 'remove');
      const managerDelete = vi.spyOn(AppDataSource.manager, 'delete');
      const managerQuery = vi.spyOn(AppDataSource.manager, 'query');

      await service.getProjectReport(project.id, owner.id);

      for (const spy of spies) {
        expect(spy).not.toHaveBeenCalled();
      }
      expect(managerSave).not.toHaveBeenCalled();
      expect(managerRemove).not.toHaveBeenCalled();
      expect(managerDelete).not.toHaveBeenCalled();
      expect(managerQuery).not.toHaveBeenCalled();
    });
  });

  describe('partial states (PR-10)', () => {
    test('returns a coherent report for a project with no budget', async () => {
      const project = await seedProject();

      const report = await service.getProjectReport(project.id, owner.id);

      expect(report.header).toMatchObject({
        totalActual: 0,
        totalEstimated: 0,
        varianceAbsolute: 0,
        variancePercent: null,
        budgetHealth: 'ok',
        realizedToDate: 0,
        committedTotal: 0,
      });
      expect(report.progress).toEqual({
        milestoneCountPercent: 0,
        costWeightedPercent: null,
        milestoneCount: 0,
        completedMilestoneCount: 0,
      });
      expect(report.burndown).toEqual({
        planned: [],
        actualRemaining: [],
        remainingTaskCount: [],
        remainingTaskValue: [],
        todayMarker: '2026-06-15',
      });
      expect(report.milestones).toHaveLength(1);
      expect(report.milestones[0].isUnassigned).toBe(true);
      expect(report.spendByMilestone).toHaveLength(1);
      expect(report.spendByCategory).toEqual([]);
    });

    test('returns a coherent report for a project with no milestones', async () => {
      const project = await seedProject();
      const budget = await seedBudget(project.id, { totalEstimated: 500, totalActual: 20 });
      await seedTask(project.id, { name: 'T', actualPrice: 20 });
      await seedItem(budget.id, { name: 'I', category: BudgetCategory.LABOR, actualCost: 0 });

      const report = await service.getProjectReport(project.id, owner.id);

      expect(report.progress).toEqual({
        milestoneCountPercent: 0,
        costWeightedPercent: 0,
        milestoneCount: 0,
        completedMilestoneCount: 0,
      });
      expect(report.milestones).toHaveLength(1);
      expect(report.milestones[0]).toMatchObject({ isUnassigned: true, taskCount: 1, actualCost: 20 });
      expect(report.spendByMilestone).toEqual([
        {
          key: 'unassigned',
          label: 'unassigned',
          amount: 20,
          isUnassigned: true,
          itemsOnly: false,
          category: null,
        },
      ]);
      expect(report.burndown.planned).toHaveLength(2);
      expect(report.burndown.actualRemaining).toEqual([]);
      expect(report.burndown.remainingTaskCount).toEqual([]);
    });

    test('returns a coherent report for a project with one milestone and one task', async () => {
      const project = await seedProject();
      await seedBudget(project.id, { totalEstimated: 100, totalActual: 10 });
      const milestone = await seedMilestone(project.id, { name: 'Only', orderIndex: 1 });
      await seedTask(project.id, { name: 'T', milestoneId: milestone.id, actualPrice: 10 });

      const report = await service.getProjectReport(project.id, owner.id);

      expect(report.milestones.map((m) => m.name)).toEqual(['Only', 'unassigned']);
      expect(report.milestones[0]).toMatchObject({ taskCount: 1, completedTaskCount: 0, actualCost: 10 });
      expect(report.spendByMilestone.map((s) => s.amount)).toEqual([10, 0]);
      expect(report.progress.milestoneCount).toBe(1);
      expect(report.burndown.planned).toHaveLength(2);
      expect(report.burndown.actualRemaining).toEqual([]);
      expect(report.burndown.remainingTaskCount).toEqual([]);
      expect(report.burndown.remainingTaskValue).toEqual([]);
    });
  });

  describe('excludeFromReporting (DM-7, RR-10)', () => {
    test('returns a report for a project flagged excludeFromReporting', async () => {
      const project = await seedProject();
      await projectRepo().update({ id: project.id }, { excludeFromReporting: true });
      const reloaded = await projectRepo().findOneByOrFail({ id: project.id });
      expect(reloaded.excludeFromReporting).toBe(true);
      await seedBudget(project.id, { totalEstimated: 100, totalActual: 10 });

      const report = await service.getProjectReport(project.id, owner.id);

      expect(report.header.projectId).toBe(project.id);
      expect(report.header.totalActual).toBe(10);
    });
  });
});
