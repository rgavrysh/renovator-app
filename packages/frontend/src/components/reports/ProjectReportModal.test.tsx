import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as apiModule from '../../utils/api';
import type { ProjectReport } from '../../types/reports';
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
