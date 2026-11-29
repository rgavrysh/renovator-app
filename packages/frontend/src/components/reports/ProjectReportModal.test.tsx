import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as apiModule from '../../utils/api';
import type {
  BurndownSeries,
  MilestoneReportRow,
  ProjectProgress,
  ProjectReport,
  ProjectReportHeader,
  SpendSlice,
} from '../../types/reports';
import en from '../../i18n/locales/en.json';
import uk from '../../i18n/locales/uk.json';
import { ProjectReportModal } from './ProjectReportModal';

// Keep the real ApiError (the hook uses `instanceof`); only the client is mocked.
vi.mock('../../utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/api')>();
  return {
    ...actual,
    apiClient: {
      get: vi.fn(),
    },
  };
});

const get = vi.mocked(apiModule.apiClient.get);

/** The shell never inspects the payload, so an opaque marker object is enough. */
const fakeReport = {
  header: { name: 'Kitchen', realizedToDate: 0, committedTotal: 0 },
  burndown: {
    planned: [],
    actualRemaining: [],
    remainingTaskCount: [],
    remainingTaskValue: [],
    todayMarker: '2026-02-10',
  },
  progress: {
    milestoneCountPercent: 0,
    costWeightedPercent: null,
    milestoneCount: 0,
    completedMilestoneCount: 0,
  },
  milestones: [],
  spendByMilestone: [],
  spendByCategory: [],
} as unknown as ProjectReport;

const BLOCK_TEST_IDS = [
  'project-report-header',
  'project-report-progress',
  'project-report-milestones',
  'project-report-budget-burndown',
  'project-report-time-burndown',
  'project-report-spend-by-milestone',
  'project-report-spend-by-category',
];

const renderModal = (props: Partial<React.ComponentProps<typeof ProjectReportModal>> = {}) => {
  const onClose = vi.fn();
  const utils = render(
    <ProjectReportModal projectId="p1" isOpen onClose={onClose} {...props} />
  );
  return { onClose, ...utils };
};

const getBackdrop = (): HTMLElement => {
  const backdrop = document.querySelector<HTMLElement>('.fixed.inset-0.bg-black');
  if (!backdrop) {
    throw new Error('Modal backdrop not found');
  }
  return backdrop;
};

describe('ProjectReportModal', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('renders nothing when closed', () => {
    const { container } = renderModal({ isOpen: false });

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText('Project report')).not.toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
  });

  it('fetches and renders when opened', async () => {
    get.mockResolvedValue(fakeReport);

    renderModal();

    expect(screen.getByText('Project report')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('project-report-content')).toBeInTheDocument()
    );

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('/api/reports/projects/p1');
    expect(screen.queryByTestId('project-report-loading')).not.toBeInTheDocument();
    for (const testId of BLOCK_TEST_IDS) {
      expect(screen.getByTestId(testId)).toBeInTheDocument();
    }
  });

  it('does not fetch while closed and fetches once opened', async () => {
    get.mockResolvedValue(fakeReport);

    const { rerender, onClose } = renderModal({ isOpen: false });
    expect(get).not.toHaveBeenCalled();

    rerender(<ProjectReportModal projectId="p1" isOpen onClose={onClose} />);

    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
  });

  it('shows a loading spinner until the report arrives', async () => {
    let resolve!: (report: ProjectReport) => void;
    get.mockReturnValue(
      new Promise<ProjectReport>((res) => {
        resolve = res;
      })
    );

    renderModal();

    const loading = screen.getByTestId('project-report-loading');
    expect(loading).toHaveAttribute('role', 'status');
    expect(within(loading).getByText('Loading project report…')).toBeInTheDocument();
    expect(screen.queryByTestId('project-report-content')).not.toBeInTheDocument();

    resolve(fakeReport);

    await waitFor(() =>
      expect(screen.queryByTestId('project-report-loading')).not.toBeInTheDocument()
    );
    expect(screen.getByTestId('project-report-content')).toBeInTheDocument();
  });

  it('closes on Escape', async () => {
    get.mockResolvedValue(fakeReport);
    const { onClose } = renderModal();

    await userEvent.keyboard('{Escape}');

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on backdrop click', async () => {
    get.mockResolvedValue(fakeReport);
    const { onClose } = renderModal();

    await userEvent.click(getBackdrop());

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on the close button', async () => {
    get.mockResolvedValue(fakeReport);
    const { onClose } = renderModal();

    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close when clicking inside the report', async () => {
    get.mockResolvedValue(fakeReport);
    const { onClose } = renderModal();

    await userEvent.click(await screen.findByTestId('project-report-header'));

    expect(onClose).not.toHaveBeenCalled();
  });

  it('renders an error alert when the fetch fails', async () => {
    get.mockRejectedValue(new apiModule.ApiError('Failed to generate project report', 500));

    renderModal();

    const alert = await screen.findByRole('alert');
    expect(alert).toBe(screen.getByTestId('project-report-error'));
    expect(within(alert).getByText("Couldn't load the project report")).toBeInTheDocument();
    expect(screen.queryByTestId('project-report-content')).not.toBeInTheDocument();
    expect(screen.queryByTestId('project-report-not-found')).not.toBeInTheDocument();
  });

  it('retries the fetch from the error alert', async () => {
    get.mockRejectedValueOnce(new Error('network down')).mockResolvedValueOnce(fakeReport);

    renderModal();

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    await waitFor(() =>
      expect(screen.getByTestId('project-report-content')).toBeInTheDocument()
    );
    expect(get).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('project-report-error')).not.toBeInTheDocument();
  });

  it('renders a not-found state, not an error, on a 404', async () => {
    get.mockRejectedValue(new apiModule.ApiError('Project not found', 404));

    renderModal();

    const notFound = await screen.findByTestId('project-report-not-found');
    expect(within(notFound).getByText('Project not found')).toBeInTheDocument();
    expect(screen.queryByTestId('project-report-error')).not.toBeInTheDocument();
    expect(screen.queryByTestId('project-report-content')).not.toBeInTheDocument();
  });

  it('does not fetch without a project id', () => {
    renderModal({ projectId: null });

    expect(get).not.toHaveBeenCalled();
  });
});

describe('reports.project i18n scaffold', () => {
  const flatten = (value: unknown, prefix = ''): string[] => {
    if (typeof value !== 'object' || value === null) {
      return [prefix];
    }
    return Object.entries(value).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key)
    );
  };

  it('has identical keys in en.json and uk.json', () => {
    expect(flatten(uk.reports.project).sort()).toEqual(flatten(en.reports.project).sort());
  });
});

describe('ProjectReportModal header block', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('mounts the header block inside the header slot', async () => {
    get.mockResolvedValue({
      progress: fakeReport.progress,
      milestones: fakeReport.milestones,
      burndown: fakeReport.burndown,
      spendByMilestone: fakeReport.spendByMilestone,
      spendByCategory: fakeReport.spendByCategory,
      header: {
        projectId: 'p1',
        name: 'Bathroom refit',
        clientName: 'Acme',
        status: 'active',
        startDate: '2026-02-01',
        estimatedEndDate: '2026-05-01',
        actualEndDate: null,
        totalActual: 5000,
        totalEstimated: 4000,
        varianceAbsolute: 1000,
        variancePercent: 25,
        budgetHealth: 'critical',
        realizedToDate: 4000,
        committedTotal: 5000,
      },
    } as unknown as ProjectReport);

    renderModal();

    const slot = await screen.findByTestId('project-report-header');
    expect(within(slot).getByText('Bathroom refit')).toBeInTheDocument();
    expect(within(slot).getByText('Critical alert')).toBeInTheDocument();
    expect(
      within(slot).getByText('Resource costs are excluded from actual cost and budget totals.')
    ).toBeInTheDocument();
    // The other slots stay untouched placeholders.
    expect(screen.getByTestId('project-report-progress')).toBeInTheDocument();
  });
});

describe('ProjectReportModal progress block', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('mounts the progress block inside the progress slot', async () => {
    get.mockResolvedValue({
      ...fakeReport,
      progress: {
        milestoneCountPercent: 100,
        costWeightedPercent: 130,
        milestoneCount: 1,
        completedMilestoneCount: 1,
      },
    } as unknown as ProjectReport);

    renderModal();

    const slot = await screen.findByTestId('project-report-progress');
    expect(within(slot).getByText('Milestone completion')).toBeInTheDocument();
    expect(within(slot).getByText('Cost-weighted completion')).toBeInTheDocument();
    expect(within(slot).getByTestId('project-report-progress-milestone-value')).toHaveTextContent(
      '100%'
    );
    expect(
      within(slot).getByTestId('project-report-progress-cost-weighted-value')
    ).toHaveTextContent('130%');
    // The other slots stay untouched placeholders.
    expect(screen.getByTestId('project-report-milestones')).toBeInTheDocument();
  });
});

describe('ProjectReportModal milestone table', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('mounts the milestone table inside the milestones slot', async () => {
    get.mockResolvedValue({
      ...fakeReport,
      milestones: [
        {
          milestoneId: 'm1',
          isUnassigned: false,
          name: 'Demolition',
          orderIndex: 0,
          targetDate: '2026-03-01',
          completedDate: '2026-02-27',
          status: 'completed',
          scheduleVarianceDays: -2,
          isOverdue: false,
          taskCount: 3,
          completedTaskCount: 3,
          actualCost: 1200,
        },
        {
          milestoneId: null,
          isUnassigned: true,
          name: 'unassigned',
          orderIndex: null,
          targetDate: null,
          completedDate: null,
          status: null,
          scheduleVarianceDays: null,
          isOverdue: false,
          taskCount: 1,
          completedTaskCount: 0,
          actualCost: 50,
        },
      ],
    } as unknown as ProjectReport);

    renderModal();

    const slot = await screen.findByTestId('project-report-milestones');
    expect(within(slot).getByText('Demolition')).toBeInTheDocument();
    expect(within(slot).getByText('2 days early')).toBeInTheDocument();
    expect(within(slot).getByTestId('project-report-milestone-row-unassigned')).toBeInTheDocument();
    // The other slots stay untouched placeholders.
    expect(screen.getByTestId('project-report-budget-burndown')).toBeInTheDocument();
  });
});

describe('ProjectReportModal budget burndown panel', () => {
  beforeEach(() => {
    get.mockReset();
  });

  it('mounts the budget burndown panel inside the budget burndown slot', async () => {
    get.mockResolvedValue({
      ...fakeReport,
      header: { ...fakeReport.header, realizedToDate: 3000, committedTotal: 4000 },
      burndown: {
        planned: [
          { date: '2026-01-01', value: 5000 },
          { date: '2026-03-01', value: 0 },
        ],
        actualRemaining: [
          { date: '2026-01-10', value: 4000 },
          { date: '2026-02-01', value: 2000 },
        ],
        remainingTaskCount: [],
        remainingTaskValue: [],
        todayMarker: '2026-02-10',
      },
    } as unknown as ProjectReport);

    renderModal();

    const slot = await screen.findByTestId('project-report-budget-burndown');
    expect(slot.querySelectorAll('.recharts-line')).toHaveLength(2);
    expect(slot.querySelectorAll('.recharts-reference-line')).toHaveLength(1);
    expect(within(slot).getByTestId('project-report-budget-burndown-realized-value')).toHaveTextContent(
      '$3,000.00'
    );
    expect(within(slot).getByTestId('project-report-budget-burndown-committed-value')).toHaveTextContent(
      '$4,000.00'
    );
    expect(within(slot).getByTestId('project-report-budget-burndown-note')).toBeInTheDocument();
    // The other slots stay untouched placeholders.
    expect(screen.getByTestId('project-report-time-burndown')).toBeInTheDocument();
  });

  it('shows the empty state in the slot when the payload has no dated spend', async () => {
    get.mockResolvedValue(fakeReport);

    renderModal();

    const slot = await screen.findByTestId('project-report-budget-burndown');
    expect(within(slot).getByTestId('project-report-budget-burndown-empty')).toBeInTheDocument();
  });
});

describe('ProjectReportModal time burndown panel', () => {
  beforeEach(() => {
    get.mockReset();
  });

  const reportWithTasks = {
    ...fakeReport,
    burndown: {
      planned: [],
      actualRemaining: [],
      remainingTaskCount: [
        { date: '2026-01-01', value: 4 },
        { date: '2026-02-01', value: 1 },
      ],
      remainingTaskValue: [
        { date: '2026-01-01', value: 4000 },
        { date: '2026-02-01', value: 900 },
      ],
      todayMarker: '2026-02-10',
    },
  } as unknown as ProjectReport;

  it('mounts the time burndown panel inside the time burndown slot', async () => {
    get.mockResolvedValue(reportWithTasks);

    renderModal();

    const slot = await screen.findByTestId('project-report-time-burndown');
    expect(within(slot).getByTestId('project-report-time-burndown-panel')).toBeInTheDocument();
    expect(slot.querySelectorAll('.recharts-line')).toHaveLength(1);
    expect(slot.querySelectorAll('.recharts-reference-line')).toHaveLength(1);
    expect(within(slot).getByRole('button', { name: 'Task count' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    // The budget slot is a separate panel with no spend to chart in this payload.
    expect(
      within(screen.getByTestId('project-report-budget-burndown')).queryByTestId(
        'project-report-time-burndown-panel'
      )
    ).not.toBeInTheDocument();
  });

  it('does not refetch when the unit is toggled', async () => {
    const user = userEvent.setup();
    get.mockResolvedValue(reportWithTasks);

    renderModal();

    const slot = await screen.findByTestId('project-report-time-burndown');
    expect(get).toHaveBeenCalledTimes(1);

    await user.click(within(slot).getByRole('button', { name: 'Task value' }));
    expect(within(slot).getByText('Remaining task value')).toBeInTheDocument();
    await user.click(within(slot).getByRole('button', { name: 'Task count' }));
    expect(within(slot).getByText('Remaining task count')).toBeInTheDocument();

    expect(get).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('project-report-loading')).not.toBeInTheDocument();
  });

  it('shows the empty state in the slot when no task has a completion date', async () => {
    get.mockResolvedValue(fakeReport);

    renderModal();

    const slot = await screen.findByTestId('project-report-time-burndown');
    expect(within(slot).getByTestId('project-report-time-burndown-empty')).toBeInTheDocument();
  });
});

describe('ProjectReportModal spend by milestone panel', () => {
  beforeEach(() => {
    get.mockReset();
  });

  const reportWithSpend = {
    ...fakeReport,
    spendByMilestone: [
      {
        key: 'm-1',
        label: 'Demolition',
        amount: 300,
        isUnassigned: false,
        itemsOnly: false,
        category: null,
      },
      {
        key: 'unassigned',
        label: 'Unassigned',
        amount: 100,
        isUnassigned: true,
        itemsOnly: false,
        category: null,
      },
    ],
  } as unknown as ProjectReport;

  it('mounts the spend by milestone panel inside its slot, above the category slot', async () => {
    get.mockResolvedValue(reportWithSpend);

    renderModal();

    const slot = await screen.findByTestId('project-report-spend-by-milestone');
    expect(
      within(slot).getByTestId('project-report-spend-by-milestone-panel')
    ).toBeInTheDocument();
    expect(slot.querySelectorAll('.recharts-pie-sector')).toHaveLength(2);
    expect(within(slot).getAllByTestId('donut-legend-item')).toHaveLength(2);

    // It is the primary money breakdown: it precedes the category slot (PR-8).
    const categorySlot = screen.getByTestId('project-report-spend-by-category');
    expect(
      slot.compareDocumentPosition(categorySlot) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      within(categorySlot).queryByTestId('project-report-spend-by-milestone-panel')
    ).not.toBeInTheDocument();
  });

  it('states in the slot that the chart covers all actual cost', async () => {
    get.mockResolvedValue(reportWithSpend);

    renderModal();

    const slot = await screen.findByTestId('project-report-spend-by-milestone');
    expect(within(slot).getByText(en.reports.project.spendByMilestone.caption)).toBeInTheDocument();
    expect(en.reports.project.spendByMilestone.caption).toMatch(/all actual cost/i);
    expect(en.reports.project.spendByMilestone.caption).toMatch(/tasks plus budget items/i);
  });

  it('shows the empty state in the slot when there is no actual cost', async () => {
    get.mockResolvedValue(fakeReport);

    renderModal();

    const slot = await screen.findByTestId('project-report-spend-by-milestone');
    expect(within(slot).getByRole('status')).toHaveTextContent(en.reports.charts.donut.empty);
    expect(slot.querySelectorAll('.recharts-pie-sector')).toHaveLength(0);
    expect(within(slot).getByText(en.reports.project.spendByMilestone.caption)).toBeInTheDocument();
  });
});

describe('ProjectReportModal spend by category panel', () => {
  beforeEach(() => {
    get.mockReset();
  });

  const categorySlice = (
    key: string,
    label: string,
    amount: number,
    category: string
  ) => ({ key, label, amount, isUnassigned: false, itemsOnly: true, category });

  const reportWithCategories = {
    ...fakeReport,
    spendByCategory: [
      categorySlice('materials', 'materials', 300, 'materials'),
      categorySlice('other:Skip hire', 'Skip hire', 100, 'other'),
    ],
  } as unknown as ProjectReport;

  it('mounts the spend by category panel inside its slot, below the milestone slot', async () => {
    get.mockResolvedValue(reportWithCategories);

    renderModal();

    const slot = await screen.findByTestId('project-report-spend-by-category');
    expect(
      within(slot).getByTestId('project-report-spend-by-category-panel')
    ).toBeInTheDocument();
    expect(slot.querySelectorAll('.recharts-pie-sector')).toHaveLength(2);
    const items = within(slot).getAllByTestId('donut-legend-item');
    expect(items[0]).toHaveTextContent(en.budgetCategory.materials);
    expect(items[1]).toHaveTextContent('Skip hire');

    const milestoneSlot = screen.getByTestId('project-report-spend-by-milestone');
    expect(
      milestoneSlot.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      within(milestoneSlot).queryByTestId('project-report-spend-by-category-panel')
    ).not.toBeInTheDocument();
  });

  it('states in the slot that the chart covers budget items only', async () => {
    get.mockResolvedValue(reportWithCategories);

    renderModal();

    const slot = await screen.findByTestId('project-report-spend-by-category');
    expect(within(slot).getByText(en.reports.project.spendByCategory.caption)).toBeInTheDocument();
    expect(en.reports.project.spendByCategory.caption).toMatch(/budget items only/i);
    expect(en.reports.project.spendByCategory.caption).toMatch(/not task cost/i);
  });

  it('shows the empty state in the slot when there are no budget items', async () => {
    get.mockResolvedValue(fakeReport);

    renderModal();

    const slot = await screen.findByTestId('project-report-spend-by-category');
    expect(within(slot).getByRole('status')).toHaveTextContent(en.reports.charts.donut.empty);
    expect(slot.querySelectorAll('.recharts-pie-sector')).toHaveLength(0);
    expect(within(slot).getByText(en.reports.project.spendByCategory.caption)).toBeInTheDocument();
  });
});

/**
 * T36 / PR-10: empty and partial states at modal level.
 *
 * Unlike the shell fixtures above (opaque markers), these payloads are fully
 * typed and mirror what the backend actually emits: `ProjectReportService`
 * assembles the header, rows and slices, and the pure kernels
 * (`metrics/{money,progress,burndown,schedule}.ts`) produce the progress and
 * burndown blocks. Values below were taken from running those kernels, not
 * guessed (e.g. no positive estimate gives `variancePercent: null`,
 * `costWeightedPercent: null` and empty burndown lines; a task completed with
 * a zero price gives task lines but an empty money line).
 */
describe('ProjectReportModal empty and partial states (PR-10)', () => {
  const TODAY = '2026-03-15';

  const headerOf = (overrides: Partial<ProjectReportHeader> = {}): ProjectReportHeader => ({
    projectId: 'p1',
    name: 'Hallway refit',
    clientName: 'Acme',
    status: 'planning',
    startDate: '2026-03-01',
    estimatedEndDate: '2026-04-01',
    actualEndDate: null,
    totalActual: 0,
    totalEstimated: 0,
    varianceAbsolute: 0,
    variancePercent: null,
    budgetHealth: 'ok',
    realizedToDate: 0,
    committedTotal: 0,
    ...overrides,
  });

  const noBurndown: BurndownSeries = {
    planned: [],
    actualRemaining: [],
    remainingTaskCount: [],
    remainingTaskValue: [],
    todayMarker: TODAY,
  };

  const progressOf = (overrides: Partial<ProjectProgress> = {}): ProjectProgress => ({
    milestoneCountPercent: 0,
    costWeightedPercent: null,
    milestoneCount: 0,
    completedMilestoneCount: 0,
    ...overrides,
  });

  const milestoneRowOf = (overrides: Partial<MilestoneReportRow> = {}): MilestoneReportRow => ({
    milestoneId: 'm1',
    isUnassigned: false,
    name: 'Foundation',
    orderIndex: 0,
    targetDate: '2026-04-01',
    completedDate: null,
    status: 'not_started',
    scheduleVarianceDays: null,
    isOverdue: false,
    taskCount: 0,
    completedTaskCount: 0,
    actualCost: 0,
    ...overrides,
  });

  const unassignedRowOf = (overrides: Partial<MilestoneReportRow> = {}): MilestoneReportRow => ({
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
    ...overrides,
  });

  const milestoneSlice = (key: string, label: string, amount: number): SpendSlice => ({
    key,
    label,
    amount,
    isUnassigned: false,
    itemsOnly: false,
    category: null,
  });

  const unassignedSlice = (amount: number): SpendSlice => ({
    key: 'unassigned',
    label: 'unassigned',
    amount,
    isUnassigned: true,
    itemsOnly: false,
    category: null,
  });

  /**
   * PR-10's named scenario: one milestone, one task, nothing else. The project
   * has no budget row, so every header money field is zero (T16 decision 5)
   * and the burndown carries only the today marker. The task has no price and
   * is not completed.
   */
  const minimalReport: ProjectReport = {
    header: headerOf(),
    progress: progressOf({ milestoneCount: 1 }),
    milestones: [milestoneRowOf({ taskCount: 1 }), unassignedRowOf()],
    burndown: noBurndown,
    spendByMilestone: [milestoneSlice('m1', 'Foundation', 0), unassignedSlice(0)],
    spendByCategory: [],
  };

  /**
   * A budget row exists but `total_estimated` is 0 (no budget set). The one
   * milestone is completed, with a $500 task completed on 2026-03-05.
   */
  const noBudgetReport: ProjectReport = {
    header: headerOf({
      status: 'active',
      totalActual: 500,
      varianceAbsolute: 500,
      realizedToDate: 500,
      committedTotal: 500,
    }),
    progress: progressOf({
      milestoneCountPercent: 100,
      milestoneCount: 1,
      completedMilestoneCount: 1,
    }),
    milestones: [
      milestoneRowOf({
        status: 'completed',
        completedDate: '2026-03-05',
        scheduleVarianceDays: -27,
        taskCount: 1,
        completedTaskCount: 1,
        actualCost: 500,
      }),
      unassignedRowOf(),
    ],
    burndown: {
      ...noBurndown,
      remainingTaskCount: [
        { date: '2026-03-01', value: 1 },
        { date: '2026-03-05', value: 0 },
        { date: '2026-03-15', value: 0 },
      ],
      remainingTaskValue: [
        { date: '2026-03-01', value: 500 },
        { date: '2026-03-05', value: 0 },
        { date: '2026-03-15', value: 0 },
      ],
    },
    spendByMilestone: [milestoneSlice('m1', 'Foundation', 500), unassignedSlice(0)],
    spendByCategory: [],
  };

  /**
   * Budget of $1000, no milestones at all: the only cost is a $250 budget item
   * dated 2026-03-10, which lands in the always-emitted Unassigned row.
   */
  const noMilestonesReport: ProjectReport = {
    header: headerOf({
      status: 'active',
      totalActual: 250,
      totalEstimated: 1000,
      varianceAbsolute: -750,
      variancePercent: -75,
      realizedToDate: 250,
      committedTotal: 250,
    }),
    progress: progressOf({ costWeightedPercent: 0 }),
    milestones: [unassignedRowOf({ actualCost: 250 })],
    burndown: {
      ...noBurndown,
      planned: [
        { date: '2026-03-01', value: 1000 },
        { date: '2026-04-01', value: 0 },
      ],
      actualRemaining: [
        { date: '2026-03-01', value: 1000 },
        { date: '2026-03-10', value: 750 },
        { date: '2026-03-15', value: 750 },
      ],
    },
    spendByMilestone: [unassignedSlice(250)],
    spendByCategory: [
      {
        key: 'materials',
        label: 'materials',
        amount: 250,
        isUnassigned: false,
        itemsOnly: true,
        category: 'materials',
      },
    ],
  };

  /**
   * Budget of $1000 and a milestone with a $400 task that is NOT completed,
   * plus a second task completed with a zero price on 2026-03-05: the task
   * lines exist, but no non-zero dated spend, so the money line is empty.
   */
  const noDatedSpendReport: ProjectReport = {
    header: headerOf({
      status: 'active',
      totalActual: 400,
      totalEstimated: 1000,
      varianceAbsolute: -600,
      variancePercent: -60,
      realizedToDate: 0,
      committedTotal: 400,
    }),
    progress: progressOf({ costWeightedPercent: 0, milestoneCount: 1 }),
    milestones: [
      milestoneRowOf({ status: 'in_progress', taskCount: 2, completedTaskCount: 1, actualCost: 400 }),
      unassignedRowOf(),
    ],
    burndown: {
      ...noBurndown,
      planned: [
        { date: '2026-03-01', value: 1000 },
        { date: '2026-04-01', value: 0 },
      ],
      remainingTaskCount: [
        { date: '2026-03-01', value: 2 },
        { date: '2026-03-05', value: 1 },
        { date: '2026-03-15', value: 1 },
      ],
      remainingTaskValue: [
        { date: '2026-03-01', value: 400 },
        { date: '2026-03-05', value: 400 },
        { date: '2026-03-15', value: 400 },
      ],
    },
    spendByMilestone: [milestoneSlice('m1', 'Foundation', 400), unassignedSlice(0)],
    spendByCategory: [],
  };

  /**
   * Budget of $1000, a $300 budget item dated 2026-03-10 (Unassigned) and an
   * incomplete $200 task in the milestone: dated spend exists, but no task has
   * a completion date, so both task lines are empty.
   */
  const noCompletedTasksReport: ProjectReport = {
    header: headerOf({
      status: 'active',
      totalActual: 500,
      totalEstimated: 1000,
      varianceAbsolute: -500,
      variancePercent: -50,
      realizedToDate: 300,
      committedTotal: 500,
    }),
    progress: progressOf({ costWeightedPercent: 0, milestoneCount: 1 }),
    milestones: [
      milestoneRowOf({ status: 'in_progress', taskCount: 1, actualCost: 200 }),
      unassignedRowOf({ actualCost: 300 }),
    ],
    burndown: {
      ...noBurndown,
      planned: [
        { date: '2026-03-01', value: 1000 },
        { date: '2026-04-01', value: 0 },
      ],
      actualRemaining: [
        { date: '2026-03-01', value: 1000 },
        { date: '2026-03-10', value: 700 },
        { date: '2026-03-15', value: 700 },
      ],
    },
    spendByMilestone: [milestoneSlice('m1', 'Foundation', 200), unassignedSlice(300)],
    spendByCategory: [
      {
        key: 'materials',
        label: 'materials',
        amount: 300,
        isUnassigned: false,
        itemsOnly: true,
        category: 'materials',
      },
    ],
  };

  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    get.mockReset();
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  const openReport = async (report: ProjectReport) => {
    get.mockResolvedValue(report);
    renderModal();
    await screen.findByTestId('project-report-content');
    return {
      header: screen.getByTestId('project-report-header'),
      progress: screen.getByTestId('project-report-progress'),
      milestones: screen.getByTestId('project-report-milestones'),
      budgetBurndown: screen.getByTestId('project-report-budget-burndown'),
      timeBurndown: screen.getByTestId('project-report-time-burndown'),
      spendByMilestone: screen.getByTestId('project-report-spend-by-milestone'),
      spendByCategory: screen.getByTestId('project-report-spend-by-category'),
    };
  };

  /** Nothing in the report may leak a non-value into the DOM, and React must not complain. */
  const expectCleanRender = () => {
    expect(document.body.textContent).not.toMatch(/NaN|Infinity|undefined/);
    expect(errorSpy).not.toHaveBeenCalled();
  };

  /** A chart panel is either drawn with real data or replaced by its empty state, never a bare frame. */
  const expectNoBareAxisFrame = (slots: HTMLElement[]) => {
    for (const slot of slots) {
      const axes = slot.querySelectorAll('.recharts-cartesian-axis');
      if (axes.length > 0) {
        expect(slot.querySelectorAll('.recharts-line').length).toBeGreaterThan(0);
      }
      if (slot.querySelector('.recharts-pie') !== null) {
        expect(slot.querySelectorAll('.recharts-pie-sector').length).toBeGreaterThan(0);
      }
    }
  };

  const expectEmptyChart = (slot: HTMLElement, emptyTestIdOrText: string) => {
    expect(slot.querySelector('.recharts-wrapper')).toBeNull();
    expect(slot.querySelectorAll('.recharts-line, .recharts-pie-sector')).toHaveLength(0);
    const byTestId = within(slot).queryByTestId(emptyTestIdOrText);
    if (byTestId !== null) {
      expect(byTestId).toHaveAttribute('role', 'status');
    } else {
      expect(within(slot).getByRole('status')).toHaveTextContent(emptyTestIdOrText);
    }
  };

  it('renders a coherent report for a minimal project with one milestone and one task', async () => {
    const slots = await openReport(minimalReport);

    // Every block is present and carries content.
    for (const testId of BLOCK_TEST_IDS) {
      expect(screen.getByTestId(testId)).not.toBeEmptyDOMElement();
    }

    // Header: no estimate, so a dash instead of a percentage, and a zero total.
    expect(within(slots.header).getByText('Hallway refit')).toBeInTheDocument();
    expect(within(slots.header).getByTestId('project-report-estimated-budget')).toHaveTextContent(
      '$0.00'
    );
    expect(within(slots.header).getByTestId('project-report-variance-percent')).toHaveTextContent(
      '—'
    );

    // Progress: both figures present; cost-weighted is a dash with its reason.
    expect(
      within(slots.progress).getByTestId('project-report-progress-milestone-value')
    ).toHaveTextContent('0%');
    expect(
      within(slots.progress).getByTestId('project-report-progress-cost-weighted-value')
    ).toHaveTextContent('—');
    expect(
      within(slots.progress).getByText(en.reports.project.progress.costWeighted.unavailable)
    ).toBeInTheDocument();
    expect(within(slots.progress).getByText('0 of 1 milestones completed')).toBeInTheDocument();

    // Milestones: the real row, the Unassigned row, no "no milestones" message.
    expect(within(slots.milestones).getByText('Foundation')).toBeInTheDocument();
    expect(
      within(slots.milestones).getByTestId('project-report-milestone-row-unassigned')
    ).toBeInTheDocument();
    expect(within(slots.milestones).queryByTestId('project-report-milestones-empty')).toBeNull();

    // Charts: nothing to draw, so each shows its empty state and no axis frame.
    expectEmptyChart(slots.budgetBurndown, 'project-report-budget-burndown-empty');
    expectEmptyChart(slots.timeBurndown, 'project-report-time-burndown-empty');
    expect(
      within(slots.timeBurndown).getByRole('button', { name: 'Task count' })
    ).toBeInTheDocument();
    expectEmptyChart(slots.spendByMilestone, en.reports.charts.donut.empty);
    expectEmptyChart(slots.spendByCategory, en.reports.charts.donut.empty);
    expect(
      within(slots.spendByMilestone).getByText(en.reports.project.spendByMilestone.caption)
    ).toBeInTheDocument();
    expect(
      within(slots.spendByCategory).getByText(en.reports.project.spendByCategory.caption)
    ).toBeInTheDocument();
    expectNoBareAxisFrame(Object.values(slots));

    // No realized/committed pair or note when there is no committed cost.
    expect(within(slots.budgetBurndown).queryByTestId('project-report-budget-burndown-note')).toBeNull();

    expectCleanRender();
  });

  it('renders the milestone table when the project has no budget', async () => {
    const slots = await openReport(noBudgetReport);

    const row = within(slots.milestones).getByTestId('project-report-milestone-row-m1');
    expect(within(row).getByText('Foundation')).toBeInTheDocument();
    expect(within(row).getByText('Completed')).toBeInTheDocument();
    expect(within(row).getByText('$500.00')).toBeInTheDocument();
    expect(
      within(slots.milestones).getByTestId('project-report-milestone-row-unassigned')
    ).toBeInTheDocument();

    // Neighbours degrade on their own: dashes where the estimate is needed...
    expect(within(slots.header).getByTestId('project-report-variance-percent')).toHaveTextContent(
      '—'
    );
    expect(within(slots.header).getByTestId('project-report-actual-cost')).toHaveTextContent(
      '$500.00'
    );
    expect(
      within(slots.progress).getByTestId('project-report-progress-cost-weighted-value')
    ).toHaveTextContent('—');
    expect(
      within(slots.progress).getByTestId('project-report-progress-milestone-value')
    ).toHaveTextContent('100%');
    // ...the money burndown empty, while the task burndown and donut still draw.
    expectEmptyChart(slots.budgetBurndown, 'project-report-budget-burndown-empty');
    expect(slots.timeBurndown.querySelectorAll('.recharts-line')).toHaveLength(1);
    expect(slots.spendByMilestone.querySelectorAll('.recharts-pie-sector')).toHaveLength(1);
    expectEmptyChart(slots.spendByCategory, en.reports.charts.donut.empty);
    expectNoBareAxisFrame(Object.values(slots));

    expectCleanRender();
  });

  it('renders the header when the project has no milestones', async () => {
    const slots = await openReport(noMilestonesReport);

    expect(within(slots.header).getByText('Hallway refit')).toBeInTheDocument();
    expect(within(slots.header).getByText('Acme')).toBeInTheDocument();
    expect(within(slots.header).getByTestId('project-report-actual-cost')).toHaveTextContent(
      '$250.00'
    );
    expect(within(slots.header).getByTestId('project-report-estimated-budget')).toHaveTextContent(
      '$1,000.00'
    );
    expect(within(slots.header).getByTestId('project-report-variance-percent')).toHaveTextContent(
      '-75.0%'
    );

    // Progress still renders both figures, as 0 of 0 / 0% rather than NaN.
    expect(
      within(slots.progress).getByTestId('project-report-progress-milestone-value')
    ).toHaveTextContent('0%');
    expect(within(slots.progress).getByText('0 of 0 milestones completed')).toBeInTheDocument();
    expect(
      within(slots.progress).getByTestId('project-report-progress-cost-weighted-value')
    ).toHaveTextContent('0%');

    // The table shows its empty message and still the Unassigned row with its cost.
    expect(
      within(slots.milestones).getByTestId('project-report-milestones-empty')
    ).toHaveTextContent(en.reports.project.milestones.empty);
    const unassigned = within(slots.milestones).getByTestId('project-report-milestone-row-unassigned');
    expect(within(unassigned).getByText('$250.00')).toBeInTheDocument();

    // The charts that do not depend on milestones are unaffected.
    expect(slots.budgetBurndown.querySelectorAll('.recharts-line')).toHaveLength(2);
    expectEmptyChart(slots.timeBurndown, 'project-report-time-burndown-empty');
    expect(slots.spendByMilestone.querySelectorAll('.recharts-pie-sector')).toHaveLength(1);
    expect(slots.spendByCategory.querySelectorAll('.recharts-pie-sector')).toHaveLength(1);
    expectNoBareAxisFrame(Object.values(slots));

    expectCleanRender();
  });

  it('renders the other blocks when there is no dated spend', async () => {
    const slots = await openReport(noDatedSpendReport);

    // The money burndown is replaced by its empty state (no planned-only chart)...
    expectEmptyChart(slots.budgetBurndown, 'project-report-budget-burndown-empty');
    // ...but the committed cost is still surfaced, with realized at zero.
    expect(
      within(slots.budgetBurndown).getByTestId('project-report-budget-burndown-realized-value')
    ).toHaveTextContent('$0.00');
    expect(
      within(slots.budgetBurndown).getByTestId('project-report-budget-burndown-committed-value')
    ).toHaveTextContent('$400.00');

    // Every neighbour still renders with real data.
    expect(within(slots.header).getByText('Hallway refit')).toBeInTheDocument();
    expect(within(slots.milestones).getByText('Foundation')).toBeInTheDocument();
    expect(slots.timeBurndown.querySelectorAll('.recharts-line')).toHaveLength(1);
    expect(slots.spendByMilestone.querySelectorAll('.recharts-pie-sector')).toHaveLength(1);
    expectEmptyChart(slots.spendByCategory, en.reports.charts.donut.empty);
    expectNoBareAxisFrame(Object.values(slots));

    expectCleanRender();
  });

  it('renders the other blocks when no task has been completed', async () => {
    const user = userEvent.setup();
    const slots = await openReport(noCompletedTasksReport);

    // The task burndown is empty in both units; the toggle stays usable.
    expectEmptyChart(slots.timeBurndown, 'project-report-time-burndown-empty');
    await user.click(within(slots.timeBurndown).getByRole('button', { name: 'Task value' }));
    expectEmptyChart(slots.timeBurndown, 'project-report-time-burndown-empty');
    expect(within(slots.timeBurndown).getByRole('button', { name: 'Task value' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    // The money burndown, with the realized/committed gap, is unaffected.
    expect(slots.budgetBurndown.querySelectorAll('.recharts-line')).toHaveLength(2);
    expect(
      within(slots.budgetBurndown).getByTestId('project-report-budget-burndown-realized-value')
    ).toHaveTextContent('$300.00');
    expect(
      within(slots.budgetBurndown).getByTestId('project-report-budget-burndown-committed-value')
    ).toHaveTextContent('$500.00');

    expect(within(slots.header).getByText('Hallway refit')).toBeInTheDocument();
    expect(within(slots.milestones).getByText('Foundation')).toBeInTheDocument();
    expect(slots.spendByMilestone.querySelectorAll('.recharts-pie-sector')).toHaveLength(2);
    expect(slots.spendByCategory.querySelectorAll('.recharts-pie-sector')).toHaveLength(1);
    expectNoBareAxisFrame(Object.values(slots));

    expectCleanRender();
    expect(get).toHaveBeenCalledTimes(1);
  });
});
