import { Repository } from 'typeorm';
import { AppDataSource } from '../config/database';
import { Project } from '../entities/Project';
import { Milestone } from '../entities/Milestone';
import { Task, TaskStatus } from '../entities/Task';
import { Budget } from '../entities/Budget';
import { BudgetItem, BudgetCategory } from '../entities/BudgetItem';
import type {
  BurndownSeries,
  IsoDate,
  MilestoneReportRow,
  ProjectReport,
  ProjectReportHeader,
  SpendSlice,
} from './reports/contracts';
import { classifyBudgetHealth, computeVariance, splitRealizedVsCommitted } from './reports/metrics/money';
import type { MoneyInput } from './reports/metrics/money';
import { isOverdue, scheduleVarianceDays } from './reports/metrics/schedule';
import { computeProgress } from './reports/metrics/progress';
import { buildBurndown } from './reports/metrics/burndown';

// UUID validation regex (same convention as ProjectService)
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUUID(id: string): boolean {
  return UUID_REGEX.test(id);
}

/** Stable key/label of the Unassigned bucket (matches the `SpendSlice` key; the UI translates it). */
const UNASSIGNED_KEY = 'unassigned';

/** `YYYY-MM-DD` of a calendar date, using the local calendar date for `Date` objects. */
function toIsoDate(value: Date | string | null | undefined): IsoDate | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  if (typeof value === 'string') {
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
    return match ? match[1] : null;
  }
  if (Number.isNaN(value.getTime())) {
    return null;
  }
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${value.getFullYear()}-${month}-${day}`;
}

/** Coerces a pg `decimal` (string) or number to a finite number; absent values are 0. */
function toAmount(value: MoneyInput): number {
  if (value === null || value === undefined || value === '') {
    return 0;
  }
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

/** Rounds a sum of cent-precision amounts to cents, removing float noise (and `-0`). */
function roundMoney(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Label of a budget-category slice (PR-9): the category key (the UI
 * translates it), except `other`, which uses `custom_category`, falling back
 * to `'other'` when that is null or blank.
 */
function categoryLabel(item: BudgetItem): string {
  if (item.category === BudgetCategory.OTHER) {
    const custom = item.customCategory?.trim();
    return custom ? custom : BudgetCategory.OTHER;
  }
  return item.category;
}

export class ProjectReportService {
  private projectRepository: Repository<Project>;
  private milestoneRepository: Repository<Milestone>;
  private taskRepository: Repository<Task>;
  private budgetRepository: Repository<Budget>;
  private budgetItemRepository: Repository<BudgetItem>;

  /**
   * @param now Clock, injectable so tests are deterministic. The metric
   *   modules never read the clock; this is the only place "today" comes from.
   */
  constructor(private readonly now: () => Date = () => new Date()) {
    this.projectRepository = AppDataSource.getRepository(Project);
    this.milestoneRepository = AppDataSource.getRepository(Milestone);
    this.taskRepository = AppDataSource.getRepository(Task);
    this.budgetRepository = AppDataSource.getRepository(Budget);
    this.budgetItemRepository = AppDataSource.getRepository(BudgetItem);
  }

  /**
   * Builds the project execution report (PR-3..PR-9).
   *
   * Read-only (X-7) and always owner-scoped (X-5): `ownerId` is required, and a
   * missing project, a wrong owner and an invalid UUID are indistinguishable
   * (`Error('Project not found')`). Ignores `excludeFromReporting`: that flag
   * only removes a project from the portfolio report (DM-7, RR-10).
   */
  async getProjectReport(projectId: string, ownerId: string): Promise<ProjectReport> {
    if (!isValidUUID(projectId) || !isValidUUID(ownerId)) {
      throw new Error('Project not found');
    }

    const project = await this.projectRepository.findOne({
      where: { id: projectId, ownerId },
    });
    if (!project) {
      throw new Error('Project not found');
    }

    const today = toIsoDate(this.now()) as IsoDate;

    const budget = await this.budgetRepository.findOne({ where: { projectId } });
    const [milestones, tasks, budgetItems] = await Promise.all([
      this.milestoneRepository.find({ where: { projectId }, order: { orderIndex: 'ASC' } }),
      this.taskRepository.find({ where: { projectId } }),
      budget
        ? this.budgetItemRepository.find({ where: { budgetId: budget.id } })
        : Promise.resolve<BudgetItem[]>([]),
    ]);

    const milestoneRows = this.buildMilestoneRows(milestones, tasks, budgetItems, today);
    const unassignedRow = this.buildUnassignedRow(milestones, tasks, budgetItems);

    // §3: totals are read from the budget row, never recomputed. With no budget
    // row, every header money field is zero (maintainer decision 5).
    const totalActual = budget ? toAmount(budget.totalActual) : 0;
    const totalEstimated = budget ? toAmount(budget.totalEstimated) : 0;

    return {
      header: this.buildHeader(project, budget, tasks, budgetItems, totalActual, totalEstimated),
      progress: computeProgress(
        milestoneRows.map((row) => ({
          status: row.status as NonNullable<MilestoneReportRow['status']>,
          actualCost: row.actualCost,
        })),
        totalEstimated
      ),
      milestones: [...milestoneRows, unassignedRow],
      burndown: this.buildBurndownSeries(project, budget, totalEstimated, tasks, budgetItems, today),
      spendByMilestone: this.buildSpendByMilestone(milestoneRows, unassignedRow),
      spendByCategory: this.buildSpendByCategory(budgetItems),
    };
  }

  private buildHeader(
    project: Project,
    budget: Budget | null,
    tasks: Task[],
    budgetItems: BudgetItem[],
    totalActual: number,
    totalEstimated: number
  ): ProjectReportHeader {
    const { varianceAbsolute, variancePercent } = computeVariance(totalActual, totalEstimated);

    // DM-3: realized-to-date comes from the dated rows; committed total IS the
    // budget row's total_actual (§3), so the two never disagree with the headline.
    const realizedToDate = budget
      ? roundMoney(
          splitRealizedVsCommitted(
            tasks.map((task) => ({
              actualPrice: task.actualPrice,
              completedDate: toIsoDate(task.completedDate),
            })),
            budgetItems.map((item) => ({
              actualCost: item.actualCost,
              expenseDate: toIsoDate(item.expenseDate),
              createdAt: item.createdAt,
            }))
          ).realizedToDate
        )
      : 0;

    return {
      projectId: project.id,
      name: project.name,
      clientName: project.clientName ?? null,
      status: project.status,
      startDate: toIsoDate(project.startDate),
      estimatedEndDate: toIsoDate(project.estimatedEndDate),
      actualEndDate: toIsoDate(project.actualEndDate),
      totalActual,
      totalEstimated,
      varianceAbsolute,
      variancePercent,
      budgetHealth: classifyBudgetHealth(totalActual, totalEstimated),
      realizedToDate,
      committedTotal: totalActual,
    };
  }

  private buildMilestoneRows(
    milestones: Milestone[],
    tasks: Task[],
    budgetItems: BudgetItem[],
    today: IsoDate
  ): MilestoneReportRow[] {
    return milestones.map((milestone) => {
      const milestoneTasks = tasks.filter((task) => task.milestoneId === milestone.id);
      const milestoneItems = budgetItems.filter((item) => item.milestoneId === milestone.id);
      const targetDate = toIsoDate(milestone.targetDate);
      const completedDate = toIsoDate(milestone.completedDate);

      return {
        milestoneId: milestone.id,
        isUnassigned: false,
        name: milestone.name,
        orderIndex: milestone.orderIndex,
        targetDate,
        completedDate,
        status: milestone.status,
        scheduleVarianceDays: scheduleVarianceDays(targetDate, completedDate),
        isOverdue: isOverdue(targetDate, completedDate, today),
        taskCount: milestoneTasks.length,
        completedTaskCount: milestoneTasks.filter((task) => task.status === TaskStatus.COMPLETED)
          .length,
        actualCost: this.sumCost(milestoneTasks, milestoneItems),
      };
    });
  }

  /**
   * The Unassigned bucket (§3): tasks and budget items with no milestone. Always
   * emitted, even when empty. Rows pointing at a milestone that is not part of
   * this project cannot be attributed to a row and are also counted here, so
   * the rows still partition the project's cost.
   */
  private buildUnassignedRow(
    milestones: Milestone[],
    tasks: Task[],
    budgetItems: BudgetItem[]
  ): MilestoneReportRow {
    const known = new Set(milestones.map((milestone) => milestone.id));
    const isUnassigned = (milestoneId?: string | null): boolean =>
      !milestoneId || !known.has(milestoneId);

    const unassignedTasks = tasks.filter((task) => isUnassigned(task.milestoneId));
    const unassignedItems = budgetItems.filter((item) => isUnassigned(item.milestoneId));

    return {
      milestoneId: null,
      isUnassigned: true,
      name: UNASSIGNED_KEY,
      orderIndex: null,
      targetDate: null,
      completedDate: null,
      status: null,
      scheduleVarianceDays: null,
      isOverdue: false,
      taskCount: unassignedTasks.length,
      completedTaskCount: unassignedTasks.filter((task) => task.status === TaskStatus.COMPLETED)
        .length,
      actualCost: this.sumCost(unassignedTasks, unassignedItems),
    };
  }

  /** §3 milestone actual: tasks' `actual_price` plus budget items' `actual_cost`. */
  private sumCost(tasks: Task[], budgetItems: BudgetItem[]): number {
    let total = 0;
    for (const task of tasks) {
      total += toAmount(task.actualPrice);
    }
    for (const item of budgetItems) {
      total += toAmount(item.actualCost);
    }
    return roundMoney(total);
  }

  private buildBurndownSeries(
    project: Project,
    budget: Budget | null,
    totalEstimated: number,
    tasks: Task[],
    budgetItems: BudgetItem[],
    today: IsoDate
  ): BurndownSeries {
    // No budget row: empty lines (maintainer decision 5); only the marker remains.
    if (!budget) {
      return buildBurndown({
        totalEstimated: 0,
        startDate: toIsoDate(project.startDate),
        estimatedEndDate: toIsoDate(project.estimatedEndDate),
        today,
        tasks: [],
        budgetItems: [],
      });
    }

    return buildBurndown({
      totalEstimated,
      startDate: toIsoDate(project.startDate),
      estimatedEndDate: toIsoDate(project.estimatedEndDate),
      today,
      tasks: tasks.map((task) => ({
        actualPrice: task.actualPrice,
        completedDate: toIsoDate(task.completedDate),
      })),
      budgetItems: budgetItems.map((item) => ({
        actualCost: item.actualCost,
        expenseDate: toIsoDate(item.expenseDate),
        createdAt: item.createdAt,
      })),
    });
  }

  /** PR-8: one slice per milestone in `order_index` order, Unassigned always last. */
  private buildSpendByMilestone(
    milestoneRows: MilestoneReportRow[],
    unassignedRow: MilestoneReportRow
  ): SpendSlice[] {
    const slices: SpendSlice[] = milestoneRows.map((row) => ({
      key: row.milestoneId as string,
      label: row.name,
      amount: row.actualCost,
      isUnassigned: false,
      itemsOnly: false,
      category: null,
    }));

    slices.push({
      key: UNASSIGNED_KEY,
      label: UNASSIGNED_KEY,
      amount: unassignedRow.actualCost,
      isUnassigned: true,
      itemsOnly: false,
      category: null,
    });

    return slices;
  }

  /**
   * PR-9: budget items only (`itemsOnly: true`), non-zero spend only, in enum
   * order. Slices are per category, except `other`: items there carry free-text
   * `custom_category` labels, so they are grouped per distinct label (see
   * `categoryLabel`), sorted by label, rather than merged under one arbitrary
   * label.
   */
  private buildSpendByCategory(budgetItems: BudgetItem[]): SpendSlice[] {
    const slices: SpendSlice[] = [];

    for (const category of Object.values(BudgetCategory)) {
      const totals = new Map<string, number>();
      for (const item of budgetItems) {
        if (item.category === category) {
          const label = categoryLabel(item);
          totals.set(label, (totals.get(label) ?? 0) + toAmount(item.actualCost));
        }
      }

      const groups = [...totals.entries()]
        .map(([label, total]) => ({ label, amount: roundMoney(total) }))
        .filter((group) => group.amount !== 0)
        .sort((a, b) => a.label.localeCompare(b.label));

      for (const { label, amount } of groups) {
        slices.push({
          // The fallback group keeps the plain category key; named `other`
          // groups get a distinct, stable key.
          key: label === category ? category : `${category}:${label}`,
          label,
          amount,
          isUnassigned: false,
          itemsOnly: true,
          category,
        });
      }
    }

    return slices;
  }
}
