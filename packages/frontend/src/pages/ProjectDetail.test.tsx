import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ProjectDetail } from './ProjectDetail';
import { AuthProvider } from '../contexts/AuthContext';
import * as apiModule from '../utils/api';

// Mock the API client
// Keep the real ApiError export (ProjectReportModal -> useProjectReport imports it).
vi.mock('../utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/api')>();
  return {
    ...actual,
    apiClient: {
      get: vi.fn(),
      post: vi.fn(),
    },
  };
});

// Mutable so individual tests can flip the reports flag; defaults to off like production.
const reportsConfig = vi.hoisted(() => ({ enabled: false }));

// Mock the config
vi.mock('../config', () => ({
  default: {
    api: {
      url: 'http://localhost:4000',
    },
    reports: reportsConfig,
  },
}));

// Mock fetch globally
const mockFetch = vi.fn();
global.fetch = mockFetch;

const mockUser = {
  id: 'user-1',
  email: 'test@example.com',
  firstName: 'Test',
  lastName: 'User',
};

const mockProject = {
  id: 'project-1',
  name: 'Kitchen Renovation',
  clientName: 'John Doe',
  clientEmail: 'john@example.com',
  clientPhone: '555-1234',
  description: 'Complete kitchen remodel',
  startDate: '2024-01-01',
  estimatedEndDate: '2024-03-01',
  status: 'active',
  ownerId: 'user-1',
  createdAt: '2024-01-01T00:00:00Z',
  updatedAt: '2024-01-01T00:00:00Z',
};

const mockMilestones = [
  {
    id: 'milestone-1',
    projectId: 'project-1',
    name: 'Demolition',
    description: 'Remove old cabinets',
    targetDate: '2024-01-15',
    status: 'completed',
    completedDate: '2024-01-14',
    order: 1,
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-14T00:00:00Z',
  },
  {
    id: 'milestone-2',
    projectId: 'project-1',
    name: 'Installation',
    description: 'Install new cabinets',
    targetDate: '2024-02-15',
    status: 'in_progress',
    order: 2,
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-01T00:00:00Z',
  },
];

const mockTasks = [
  {
    id: 'task-1',
    projectId: 'project-1',
    milestoneId: 'milestone-1',
    name: 'Remove cabinets',
    description: 'Remove all old cabinets',
    status: 'completed',
    priority: 'high',
    dueDate: '2024-01-10',
    completedDate: '2024-01-09',
    actualPrice: 450,
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-09T00:00:00Z',
  },
  {
    id: 'task-2',
    projectId: 'project-1',
    milestoneId: 'milestone-2',
    name: 'Install cabinets',
    description: 'Install new cabinets',
    status: 'in_progress',
    priority: 'high',
    dueDate: '2024-02-10',
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-01T00:00:00Z',
  },
];

const mockBudget = {
  id: 'budget-1',
  projectId: 'project-1',
  totalEstimated: 10000,
  totalActual: 5000,
  createdAt: '2024-01-01T00:00:00Z',
  updatedAt: '2024-01-01T00:00:00Z',
};

const renderWithRouter = (route = '/projects/project-1') => {
  // Setup auth state in localStorage
  const mockTokens = {
    accessToken: 'valid-token',
    refreshToken: 'refresh-token',
    expiresIn: 3600,
  };

  localStorage.setItem('auth_tokens', JSON.stringify(mockTokens));
  localStorage.setItem('auth_user', JSON.stringify(mockUser));

  // Mock the /me endpoint to verify token; photo/document lists must stay arrays.
  mockFetch.mockImplementation((url: string) => {
    if (typeof url === 'string' && (url.includes('/photos') || url.includes('/documents'))) {
      return Promise.resolve({ ok: true, json: async () => [] });
    }
    return Promise.resolve({ ok: true, json: async () => mockUser });
  });

  return render(
    <MemoryRouter initialEntries={[route]}>
      <AuthProvider>
        <Routes>
          <Route path="/projects/:id" element={<ProjectDetail />} />
          <Route path="/projects/:id/edit" element={<div>Edit Project Page</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  );
};

const mockApiForProject = (project: typeof mockProject) => {
  mockFetch.mockImplementation((url: string) => {
    if (typeof url === 'string' && (url.includes('/photos') || url.includes('/documents'))) {
      return Promise.resolve({ ok: true, json: async () => [] });
    }
    return Promise.resolve({ ok: true, json: async () => mockUser });
  });

  vi.mocked(apiModule.apiClient.get).mockImplementation((endpoint: string) => {
    if (endpoint.includes('/milestones')) return Promise.resolve(mockMilestones);
    if (endpoint.includes('/tasks')) return Promise.resolve(mockTasks);
    if (endpoint.includes('/budget')) return Promise.resolve(mockBudget);
    return Promise.resolve(project);
  });
};

describe('ProjectDetail', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    reportsConfig.enabled = false;
    localStorage.clear();
    sessionStorage.clear();
  });

  it('should render loading state initially', () => {
    vi.mocked(apiModule.apiClient.get).mockImplementation(() => new Promise(() => {}));

    renderWithRouter();

    const spinner = document.querySelector('.animate-spin');
    expect(spinner).toBeInTheDocument();
  });

  it('should display project information', async () => {
    // Mock fetch for photos and documents BEFORE rendering
    mockFetch.mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/photos')) {
        return Promise.resolve({
          ok: true,
          json: async () => [],
        });
      }
      if (typeof url === 'string' && url.includes('/documents')) {
        return Promise.resolve({
          ok: true,
          json: async () => [],
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => mockUser,
      });
    });

    vi.mocked(apiModule.apiClient.get).mockImplementation((endpoint: string) => {
      if (endpoint.includes('/milestones')) return Promise.resolve(mockMilestones);
      if (endpoint.includes('/tasks')) return Promise.resolve(mockTasks);
      if (endpoint.includes('/budget')) return Promise.resolve(mockBudget);
      return Promise.resolve(mockProject);
    });

    renderWithRouter();

    await waitFor(() => {
      expect(screen.getByText('Kitchen Renovation')).toBeInTheDocument();
    });

    expect(screen.getByText('Client: John Doe')).toBeInTheDocument();
    expect(screen.getByText('Complete kitchen remodel')).toBeInTheDocument();
    expect(screen.getByText('john@example.com')).toBeInTheDocument();
    expect(screen.getByText('555-1234')).toBeInTheDocument();
  });

  it('should display milestones', async () => {
    // Mock fetch for photos and documents BEFORE rendering
    mockFetch.mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/photos')) {
        return Promise.resolve({
          ok: true,
          json: async () => [],
        });
      }
      if (typeof url === 'string' && url.includes('/documents')) {
        return Promise.resolve({
          ok: true,
          json: async () => [],
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => mockUser,
      });
    });

    vi.mocked(apiModule.apiClient.get).mockImplementation((endpoint: string) => {
      if (endpoint.includes('/milestones')) return Promise.resolve(mockMilestones);
      if (endpoint.includes('/tasks')) return Promise.resolve(mockTasks);
      if (endpoint.includes('/budget')) return Promise.resolve(mockBudget);
      return Promise.resolve(mockProject);
    });

    renderWithRouter();

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Demolition' })).toBeInTheDocument();
    });

    expect(screen.getByRole('heading', { name: 'Installation' })).toBeInTheDocument();
    expect(screen.getByText('Remove old cabinets')).toBeInTheDocument();
  });

  it('should display task statistics', async () => {
    // Mock fetch for photos and documents BEFORE rendering
    mockFetch.mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/photos')) {
        return Promise.resolve({
          ok: true,
          json: async () => [],
        });
      }
      if (typeof url === 'string' && url.includes('/documents')) {
        return Promise.resolve({
          ok: true,
          json: async () => [],
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => mockUser,
      });
    });

    vi.mocked(apiModule.apiClient.get).mockImplementation((endpoint: string) => {
      if (endpoint.includes('/milestones')) return Promise.resolve(mockMilestones);
      if (endpoint.includes('/tasks')) return Promise.resolve(mockTasks);
      if (endpoint.includes('/budget')) return Promise.resolve(mockBudget);
      return Promise.resolve(mockProject);
    });

    renderWithRouter();

    await waitFor(() => {
      expect(screen.getByText('Kitchen Renovation')).toBeInTheDocument();
    });

    // Verify task names are displayed in the tasks section
    expect(screen.getByText('Remove cabinets')).toBeInTheDocument();
    expect(screen.getByText('Install cabinets')).toBeInTheDocument();
    // Check for the Tasks card header (using getAllByText since it appears in multiple places)
    const tasksHeaders = screen.getAllByText('Tasks');
    expect(tasksHeaders.length).toBeGreaterThan(0);
  });

  it('should display budget summary', async () => {
    // Mock fetch for photos and documents BEFORE rendering
    mockFetch.mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/photos')) {
        return Promise.resolve({
          ok: true,
          json: async () => [],
        });
      }
      if (typeof url === 'string' && url.includes('/documents')) {
        return Promise.resolve({
          ok: true,
          json: async () => [],
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => mockUser,
      });
    });

    vi.mocked(apiModule.apiClient.get).mockImplementation((endpoint: string) => {
      if (endpoint.includes('/milestones')) return Promise.resolve(mockMilestones);
      if (endpoint.includes('/tasks')) return Promise.resolve(mockTasks);
      if (endpoint.includes('/budget')) return Promise.resolve(mockBudget);
      return Promise.resolve(mockProject);
    });

    renderWithRouter();

    await waitFor(() => {
      expect(screen.getByText('$10,000.00')).toBeInTheDocument();
    });

    expect(screen.getByText('$5,000.00')).toBeInTheDocument();
    expect(screen.getByText('-$5,000.00')).toBeInTheDocument(); // Variance
  });

  it('should handle missing budget gracefully', async () => {
    // Mock fetch for photos and documents BEFORE rendering
    mockFetch.mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/photos')) {
        return Promise.resolve({
          ok: true,
          json: async () => [],
        });
      }
      if (typeof url === 'string' && url.includes('/documents')) {
        return Promise.resolve({
          ok: true,
          json: async () => [],
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => mockUser,
      });
    });

    vi.mocked(apiModule.apiClient.get).mockImplementation((endpoint: string) => {
      if (endpoint.includes('/milestones')) return Promise.resolve(mockMilestones);
      if (endpoint.includes('/tasks')) return Promise.resolve(mockTasks);
      if (endpoint.includes('/budget')) return Promise.reject(new Error('Not found'));
      return Promise.resolve(mockProject);
    });

    renderWithRouter();

    await waitFor(() => {
      expect(screen.getByText('No budget set')).toBeInTheDocument();
    });
  });

  it('should display error message when project fails to load', async () => {
    vi.mocked(apiModule.apiClient.get).mockRejectedValue(
      new Error('Failed to load project')
    );

    renderWithRouter();

    await waitFor(() => {
      expect(screen.getByText('Failed to load project')).toBeInTheDocument();
    });
  });

  it('should calculate progress correctly', async () => {
    // Mock fetch for photos and documents BEFORE rendering
    mockFetch.mockImplementation((url: string) => {
      if (typeof url === 'string' && url.includes('/photos')) {
        return Promise.resolve({
          ok: true,
          json: async () => [],
        });
      }
      if (typeof url === 'string' && url.includes('/documents')) {
        return Promise.resolve({
          ok: true,
          json: async () => [],
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => mockUser,
      });
    });

    vi.mocked(apiModule.apiClient.get).mockImplementation((endpoint: string) => {
      if (endpoint.includes('/milestones')) return Promise.resolve(mockMilestones);
      if (endpoint.includes('/tasks')) return Promise.resolve(mockTasks);
      if (endpoint.includes('/budget')) return Promise.resolve(mockBudget);
      return Promise.resolve(mockProject);
    });

    renderWithRouter();

    await waitFor(() => {
      // 1 out of 2 milestones completed = 50%
      expect(screen.getByText('Progress: 50%')).toBeInTheDocument();
    });
  });

  describe('budget milestone filter', () => {
    const budgetWithItems = {
      ...mockBudget,
      totalActual: 3750,
      totalActualFromItems: 3300,
      totalActualFromTasks: 450,
      items: [
        { id: 'item-a', budgetId: 'budget-1', milestoneId: 'milestone-1', name: 'Dumpster', category: 'equipment', actualCost: 1000, createdAt: '', updatedAt: '' },
        { id: 'item-b', budgetId: 'budget-1', milestoneId: 'milestone-2', name: 'Cabinets', category: 'materials', actualCost: 2000, createdAt: '', updatedAt: '' },
        { id: 'item-c', budgetId: 'budget-1', name: 'Building permit fee', category: 'permits', actualCost: 300, createdAt: '', updatedAt: '' },
      ],
    };

    const renderWithBudgetItems = async () => {
      mockApiForProject(mockProject);
      vi.mocked(apiModule.apiClient.get).mockImplementation((endpoint: string) => {
        if (endpoint.includes('/milestones')) return Promise.resolve(mockMilestones);
        if (endpoint.includes('/tasks')) return Promise.resolve(mockTasks);
        if (endpoint.includes('/budget')) return Promise.resolve(budgetWithItems);
        return Promise.resolve(mockProject);
      });

      renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('$3,750.00')).toBeInTheDocument();
      });

      // Budget Summary's trigger comes before Budget Items' in document order.
      const [summaryFilter, itemsFilter] = screen.getAllByRole('button', { name: 'Filter by milestone' });
      return { summaryFilter, itemsFilter };
    };

    it('renders the summary header actions as labelled icon buttons', async () => {
      await renderWithBudgetItems();

      expect(screen.getByRole('button', { name: 'Export to PDF' })).toHaveAttribute('title', 'Export to PDF');
      expect(screen.getByRole('button', { name: 'Add budget item' })).toHaveAttribute('title', 'Add budget item');
    });

    it('recalculates the summary for the selected milestone and swaps variance for share of total', async () => {
      const { summaryFilter } = await renderWithBudgetItems();
      expect(screen.getByText('Variance')).toBeInTheDocument();

      fireEvent.click(summaryFilter);
      fireEvent.click(screen.getByRole('menuitemradio', { name: 'Demolition' }));

      // 1000 from items + 450 from task-1
      expect(screen.getByText('$1,450.00')).toBeInTheDocument();
      expect(screen.queryByText('$3,750.00')).not.toBeInTheDocument();
      expect(screen.queryByText('Variance')).not.toBeInTheDocument();
      expect(screen.getByText('Share of project total')).toBeInTheDocument();
      expect(screen.getByText('39%')).toBeInTheDocument();
    });

    it('supports the "No milestone" option and clearing via the chip', async () => {
      const { summaryFilter } = await renderWithBudgetItems();

      fireEvent.click(summaryFilter);
      fireEvent.click(screen.getByRole('menuitemradio', { name: 'No milestone' }));

      expect(screen.getByText('8%')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
      expect(screen.getByText('$3,750.00')).toBeInTheDocument();
      expect(screen.getByText('Variance')).toBeInTheDocument();
    });

    it('filters the Budget Items panel independently of the summary', async () => {
      const { itemsFilter } = await renderWithBudgetItems();
      expect(screen.getByText('Cabinets')).toBeInTheDocument();

      fireEvent.click(itemsFilter);
      fireEvent.click(screen.getByRole('menuitemradio', { name: 'Installation' }));

      expect(screen.getByText('Cabinets')).toBeInTheDocument();
      expect(screen.queryByText('Dumpster')).not.toBeInTheDocument();
      expect(screen.queryByText('Building permit fee')).not.toBeInTheDocument();
      expect(screen.getByText('$3,750.00')).toBeInTheDocument();
    });
  });

  describe('U4.2 / U4.3 — reading comfort and the properties rail', () => {
    it('shows a clickable placeholder and routes to Edit when the description is missing', async () => {
      mockApiForProject({ ...mockProject, description: undefined });

      renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Renovation')).toBeInTheDocument();
      });

      const placeholder = screen.getByRole('button', { name: /add a description/i });
      expect(placeholder).toBeInTheDocument();

      fireEvent.click(placeholder);

      expect(screen.getByText('Edit Project Page')).toBeInTheDocument();
    });

    it('shows quiet "add" placeholders when client email and phone are missing', async () => {
      mockApiForProject({ ...mockProject, clientEmail: undefined, clientPhone: undefined });

      renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Renovation')).toBeInTheDocument();
      });

      expect(screen.getByRole('button', { name: /add client email/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /add client phone/i })).toBeInTheDocument();
      expect(screen.queryByText('john@example.com')).not.toBeInTheDocument();
    });

    it('renders multi-paragraph descriptions as separate paragraphs at reading size', async () => {
      mockApiForProject({ ...mockProject, description: 'First paragraph.\nSecond paragraph.' });

      renderWithRouter();

      await waitFor(() => {
        expect(screen.getByText('Kitchen Renovation')).toBeInTheDocument();
      });

      const first = screen.getByText('First paragraph.');
      const second = screen.getByText('Second paragraph.');
      expect(first.tagName).toBe('P');
      expect(second.tagName).toBe('P');
      expect(first.className).toContain('text-body');
    });
  });

  describe('T37 — Quick Stats expand affordance (PR-1, PR-2, X-4)', () => {
    const EXPAND_LABEL = 'Open project report';

    /** The report endpoint never resolves, so an opened modal stays in its loading state. */
    const mockApiWithPendingReport = () => {
      mockApiForProject(mockProject);
      vi.mocked(apiModule.apiClient.get).mockImplementation((endpoint: string) => {
        if (endpoint.startsWith('/api/reports/')) return new Promise(() => {});
        if (endpoint.includes('/milestones')) return Promise.resolve(mockMilestones);
        if (endpoint.includes('/tasks')) return Promise.resolve(mockTasks);
        if (endpoint.includes('/budget')) return Promise.resolve(mockBudget);
        return Promise.resolve(mockProject);
      });
    };

    const renderLoaded = async () => {
      mockApiWithPendingReport();
      const view = renderWithRouter();
      await waitFor(() => {
        expect(screen.getByText('Kitchen Renovation')).toBeInTheDocument();
      });
      return view;
    };

    const getQuickStatsCard = (): HTMLElement => {
      const heading = screen.getByRole('heading', { name: 'Quick Stats' });
      const card = heading.closest('.rounded-linear');
      if (!(card instanceof HTMLElement)) throw new Error('Quick Stats card not found');
      return card;
    };

    const reportRequests = () =>
      vi
        .mocked(apiModule.apiClient.get)
        .mock.calls.filter(([endpoint]) => endpoint.startsWith('/api/reports/'));

    it('renders the expand affordance when reports are enabled', async () => {
      reportsConfig.enabled = true;
      await renderLoaded();

      const button = within(getQuickStatsCard()).getByRole('button', { name: EXPAND_LABEL });
      expect(button).toHaveAttribute('title', EXPAND_LABEL);
    });

    it('hides the affordance when reports are disabled', async () => {
      reportsConfig.enabled = false;
      await renderLoaded();

      expect(screen.queryByRole('button', { name: EXPAND_LABEL })).not.toBeInTheDocument();
      expect(screen.queryByTestId('project-report-modal-body')).not.toBeInTheDocument();
      expect(reportRequests()).toHaveLength(0);
    });

    it('opens the report modal on click', async () => {
      reportsConfig.enabled = true;
      await renderLoaded();
      expect(screen.queryByTestId('project-report-modal-body')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: EXPAND_LABEL }));

      await waitFor(() => {
        expect(screen.getByTestId('project-report-modal-body')).toBeInTheDocument();
      });
      expect(reportRequests()).toEqual([['/api/reports/projects/project-1']]);
    });

    it('leaves the collapsed quick stats content unchanged', async () => {
      reportsConfig.enabled = false;
      const off = await renderLoaded();
      const offContent = getQuickStatsCard().querySelector('.space-y-3')?.outerHTML;
      off.unmount();

      reportsConfig.enabled = true;
      await renderLoaded();
      const card = getQuickStatsCard();
      const onContent = card.querySelector('.space-y-3');

      expect(onContent?.outerHTML).toBe(offContent);
      const stats = within(card);
      expect(stats.getByText('Milestones').nextElementSibling).toHaveTextContent('2');
      expect(stats.getByText('Tasks').nextElementSibling).toHaveTextContent('2');
      expect(stats.getByText('Progress').nextElementSibling).toHaveTextContent('50%');
    });

    it('does not request the report on page load', async () => {
      reportsConfig.enabled = false;
      const off = await renderLoaded();
      const callsWithFlagOff = vi.mocked(apiModule.apiClient.get).mock.calls.length;
      off.unmount();
      vi.mocked(apiModule.apiClient.get).mockClear();

      reportsConfig.enabled = true;
      await renderLoaded();
      const callsWithFlagOn = vi.mocked(apiModule.apiClient.get).mock.calls.length;

      expect(callsWithFlagOn).toBe(callsWithFlagOff);
      expect(reportRequests()).toHaveLength(0);
    });
  });
});
