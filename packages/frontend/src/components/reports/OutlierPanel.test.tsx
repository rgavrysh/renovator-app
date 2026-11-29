import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import en from '../../i18n/locales/en.json';
import uk from '../../i18n/locales/uk.json';
import type {
  CohortStats,
  ProjectBubblePoint,
  ProjectDeviation,
  SizeCohort,
} from '../../types/reports';
import { OutlierPanel } from './OutlierPanel';

const cohortStats = (cohort: SizeCohort, overrides: Partial<CohortStats> = {}): CohortStats => ({
  cohort,
  projectCount: 0,
  completedCount: 0,
  durationSampleCount: 0,
  averageTotalCost: null,
  medianTotalCost: null,
  averageCostPerSqm: null,
  averageDurationDays: null,
  averageDaysPerSqm: null,
  outlierFlaggingSuppressed: true,
  suppressionReason: 'insufficient_sample',
  ...overrides,
});

const deviation = (overrides: Partial<ProjectDeviation> = {}): ProjectDeviation => ({
  costAbsolute: 0,
  costPercent: 0,
  costPerSqmAbsolute: 0,
  costPerSqmPercent: 0,
  durationAbsolute: 0,
  durationPercent: 0,
  daysPerSqmAbsolute: 0,
  daysPerSqmPercent: 0,
  isOutlier: false,
  outlierMetrics: [],
  suppressed: false,
  suppressionReason: null,
  ...overrides,
});

const project = (
  overrides: Partial<ProjectBubblePoint> & Pick<ProjectBubblePoint, 'projectId' | 'name'>
): ProjectBubblePoint => ({
  clientName: null,
  status: 'completed',
  areaSqm: 40,
  totalActual: 10000,
  durationDays: 30,
  cohort: 'small',
  deviation: deviation(),
  ...overrides,
});

// Four completed small projects: flagging is on, one project is an outlier.
const smallCohort = cohortStats('small', {
  projectCount: 4,
  completedCount: 4,
  durationSampleCount: 4,
  averageTotalCost: 10000,
  averageCostPerSqm: 250,
  averageDurationDays: 30,
  averageDaysPerSqm: 0.75,
  outlierFlaggingSuppressed: false,
  suppressionReason: null,
});

// Three completed medium projects: flagging is suppressed by the backend.
const mediumCohort = cohortStats('medium', {
  projectCount: 3,
  completedCount: 3,
  durationSampleCount: 3,
  averageTotalCost: 20000,
  averageCostPerSqm: 300,
  averageDurationDays: 60,
  averageDaysPerSqm: 1,
  outlierFlaggingSuppressed: true,
  suppressionReason: 'insufficient_sample',
});

const largeCohort = cohortStats('large');
const unknownCohort = cohortStats('unknown', { projectCount: 2 });

const outlierProject = project({
  projectId: 'p-outlier',
  name: 'Bathroom refit',
  totalActual: 13000,
  deviation: deviation({
    costAbsolute: 1200.5,
    costPercent: 12.5,
    durationAbsolute: -3.5,
    durationPercent: -11.7,
    costPerSqmAbsolute: 95.25,
    costPerSqmPercent: 38.1,
    daysPerSqmAbsolute: -0.05,
    daysPerSqmPercent: -6.7,
    isOutlier: true,
    outlierMetrics: ['costPerSqm'],
  }),
});

const normalProject = project({ projectId: 'p-normal', name: 'Hallway paint' });

const smallProjects = [
  outlierProject,
  normalProject,
  project({ projectId: 'p-s3', name: 'Shed' }),
  project({ projectId: 'p-s4', name: 'Garage' }),
];

const mediumProjects = ['m1', 'm2', 'm3'].map((id) =>
  project({
    projectId: id,
    name: `Medium ${id}`,
    cohort: 'medium',
    deviation: deviation({
      costPerSqmAbsolute: 150,
      costPerSqmPercent: 50,
      suppressed: true,
      suppressionReason: 'insufficient_sample',
    }),
  })
);

const allCohorts = [smallCohort, mediumCohort, largeCohort, unknownCohort];

const renderPanel = (cohorts: CohortStats[], projects: ProjectBubblePoint[]) =>
  render(
    <MemoryRouter>
      <OutlierPanel cohorts={cohorts} projects={projects} />
    </MemoryRouter>
  );

const slot = (projectId: string, name: string) => screen.getByTestId(`portfolio-outlier-${projectId}-${name}`);

describe('OutlierPanel', () => {
  it('renders cost and duration deviation in raw and per-sqm terms', () => {
    renderPanel(allCohorts, smallProjects);

    // Raw totals group.
    expect(slot('p-outlier', 'cost-absolute')).toHaveTextContent('+$1,200.50');
    expect(slot('p-outlier', 'cost-percent')).toHaveTextContent('+12.5%');
    expect(slot('p-outlier', 'duration-absolute')).toHaveTextContent('-3.5');
    expect(slot('p-outlier', 'duration-percent')).toHaveTextContent('-11.7%');
    // Per sq.m. group.
    expect(slot('p-outlier', 'cost-sqm-absolute')).toHaveTextContent('+$95.25');
    expect(slot('p-outlier', 'cost-sqm-percent')).toHaveTextContent('+38.1%');
    expect(slot('p-outlier', 'days-sqm-absolute')).toHaveTextContent('-0.05');
    expect(slot('p-outlier', 'days-sqm-percent')).toHaveTextContent('-6.7%');

    const table = screen.getByTestId('portfolio-outlier-table-small');
    expect(within(table).getByRole('columnheader', { name: 'Raw totals' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Per sq.m.' })).toBeInTheDocument();
    for (const name of ['Total cost', 'Duration (days)', 'Cost per sq.m.', 'Days per sq.m.']) {
      expect(within(table).getByRole('columnheader', { name })).toBeInTheDocument();
    }
  });

  it('suppresses flags and explains why for a cohort with three completed projects', () => {
    renderPanel(allCohorts, [...smallProjects, ...mediumProjects]);

    const note = screen.getByTestId('portfolio-outlier-suppressed-medium');
    expect(note).toHaveAttribute('data-reason', 'insufficient_sample');
    expect(note).toHaveTextContent('Outlier flagging is off for this size band');
    expect(note).toHaveTextContent('too few completed projects');
    expect(note).toHaveTextContent('at least 4 completed projects');

    expect(screen.getByTestId('portfolio-outlier-cohort-medium')).toHaveAttribute(
      'data-suppressed',
      'true'
    );
    expect(screen.queryByTestId('portfolio-outlier-rule-medium')).not.toBeInTheDocument();
    for (const id of ['m1', 'm2', 'm3']) {
      expect(screen.getByTestId(`portfolio-outlier-flag-${id}`)).toHaveAttribute(
        'data-flag',
        'suppressed'
      );
      expect(screen.getByTestId(`portfolio-outlier-flag-${id}`)).toHaveTextContent('Flagging off');
    }
    // Deviations are still shown while flagging is off.
    expect(slot('m1', 'cost-sqm-percent')).toHaveTextContent('+50%');
    // The other band is unaffected.
    expect(screen.queryByTestId('portfolio-outlier-suppressed-small')).not.toBeInTheDocument();
  });

  it('flags outliers for a cohort with four or more completed projects', () => {
    renderPanel(allCohorts, smallProjects);

    const flag = screen.getByTestId('portfolio-outlier-flag-p-outlier');
    expect(flag).toHaveAttribute('data-flag', 'outlier');
    expect(flag).toHaveTextContent('Outlier');
    expect(within(flag).getByTestId('portfolio-outlier-flag-p-outlier-metrics')).toHaveTextContent(
      'Cost per sq.m.'
    );
    expect(screen.getByTestId('portfolio-outlier-flag-p-normal')).toHaveAttribute('data-flag', 'none');
    expect(screen.getByTestId('portfolio-outlier-flag-p-normal')).toHaveTextContent('Not flagged');
    expect(screen.getByTestId('portfolio-outlier-rule-small')).toHaveTextContent('more than 25%');
    expect(screen.queryByTestId('portfolio-outlier-suppressed-small')).not.toBeInTheDocument();
  });

  it('conveys deviation direction with an icon, a sign and words, not colour alone', () => {
    const equalProject = project({ projectId: 'p-equal', name: 'Exactly average' });
    renderPanel(allCohorts, [outlierProject, equalProject]);

    const above = slot('p-outlier', 'cost');
    expect(above).toHaveAttribute('data-direction', 'above');
    expect(above.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(slot('p-outlier', 'cost-direction')).toHaveTextContent('above average');
    expect(slot('p-outlier', 'cost-absolute').textContent?.startsWith('+')).toBe(true);

    const below = slot('p-outlier', 'duration');
    expect(below).toHaveAttribute('data-direction', 'below');
    expect(below.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(slot('p-outlier', 'duration-direction')).toHaveTextContent('below average');
    expect(slot('p-outlier', 'duration-absolute').textContent?.startsWith('-')).toBe(true);

    // Above and below use different icons, so the arrow differs without colour.
    expect(above.querySelector('svg')?.innerHTML).not.toBe(below.querySelector('svg')?.innerHTML);
    // The visible words are in the cell's text, so assistive tech reads them.
    expect(above).toHaveTextContent('above average');
    expect(below).toHaveTextContent('below average');

    const equal = slot('p-equal', 'cost');
    expect(equal).toHaveAttribute('data-direction', 'equal');
    expect(equal).toHaveTextContent('same as average');
  });

  it('follows the payload suppressed flag, not the number of projects listed', () => {
    // Five projects listed (and one with a contradicting isOutlier), yet the
    // payload says flagging is suppressed: the panel must follow the flag.
    const listed = [
      outlierProject,
      ...['a', 'b', 'c', 'd'].map((id) => project({ projectId: `x-${id}`, name: `Extra ${id}` })),
    ];
    const suppressedSmall = cohortStats('small', {
      projectCount: 5,
      completedCount: 5,
      outlierFlaggingSuppressed: true,
      suppressionReason: 'insufficient_sample',
    });
    renderPanel([suppressedSmall, mediumCohort, largeCohort, unknownCohort], listed);

    expect(screen.getByTestId('portfolio-outlier-suppressed-small')).toBeInTheDocument();
    expect(screen.queryByTestId('portfolio-outlier-rule-small')).not.toBeInTheDocument();
    expect(screen.getByTestId('portfolio-outlier-flag-p-outlier')).toHaveAttribute(
      'data-flag',
      'suppressed'
    );
    expect(screen.getByTestId('portfolio-outlier-flag-p-outlier')).not.toHaveTextContent(/^Outlier/);
    expect(screen.getAllByText('Flagging off')).toHaveLength(5);
  });

  it('does not suppress an unsuppressed cohort that lists fewer than four projects', () => {
    // One project listed (for example after other projects were filtered out of
    // the list), but the payload says flagging is on.
    renderPanel(allCohorts, [outlierProject]);

    expect(screen.queryByTestId('portfolio-outlier-suppressed-small')).not.toBeInTheDocument();
    expect(screen.getByTestId('portfolio-outlier-rule-small')).toBeInTheDocument();
    expect(screen.getByTestId('portfolio-outlier-flag-p-outlier')).toHaveAttribute(
      'data-flag',
      'outlier'
    );
  });

  it('renders null deviations as an em dash, never 0, and keeps real zeros', () => {
    const noBaseline = project({
      projectId: 'p-none',
      name: 'No deviation',
      status: 'active',
      deviation: null,
    });
    const partial = project({
      projectId: 'p-partial',
      name: 'Partial',
      status: 'active',
      deviation: deviation({
        costAbsolute: 500,
        costPercent: null,
        durationAbsolute: null,
        durationPercent: null,
        costPerSqmAbsolute: null,
        costPerSqmPercent: null,
        daysPerSqmAbsolute: null,
        daysPerSqmPercent: null,
      }),
    });
    renderPanel(allCohorts, [noBaseline, partial, normalProject]);

    for (const name of ['cost', 'duration', 'cost-sqm', 'days-sqm']) {
      expect(slot('p-none', name)).toHaveAttribute('data-direction', 'none');
      expect(slot('p-none', name)).toHaveTextContent('—');
      expect(slot('p-none', name)).not.toHaveTextContent('0');
    }
    // A figure the payload gives without a percent shows the figure only.
    expect(slot('p-partial', 'cost-absolute')).toHaveTextContent('+$500.00');
    expect(screen.queryByTestId('portfolio-outlier-p-partial-cost-percent')).not.toBeInTheDocument();
    expect(slot('p-partial', 'duration')).toHaveTextContent('—');
    // A real zero deviation is a measurement, not a dash.
    expect(slot('p-normal', 'cost-absolute')).toHaveTextContent('$0.00');
    expect(slot('p-normal', 'duration-absolute')).toHaveTextContent(/^0$/);
    expect(slot('p-normal', 'cost-percent')).toHaveTextContent('0%');
    expect(slot('p-normal', 'cost')).toHaveTextContent('same as average');
  });

  it('falls back to a generic explanation for an unknown or missing reason code', () => {
    const weird = cohortStats('small', {
      projectCount: 1,
      outlierFlaggingSuppressed: true,
      suppressionReason: 'some_future_code' as unknown as CohortStats['suppressionReason'],
    });
    const noReason = cohortStats('medium', {
      projectCount: 1,
      outlierFlaggingSuppressed: true,
      suppressionReason: null,
    });
    renderPanel([weird, noReason, largeCohort, unknownCohort], [normalProject]);

    for (const band of ['small', 'medium']) {
      const note = screen.getByTestId(`portfolio-outlier-suppressed-${band}`);
      expect(note).toHaveTextContent('Outlier flagging is not available for this size band');
      expect(note.textContent).not.toMatch(/some_future_code|reasons\./);
    }
  });

  it('groups projects under their band by cohort key and renders empty bands', () => {
    renderPanel([unknownCohort, largeCohort, mediumCohort, smallCohort], [
      ...mediumProjects,
      outlierProject,
    ]);

    expect(screen.getAllByTestId(/^portfolio-outlier-cohort-/)).toHaveLength(3);
    expect(
      within(screen.getByTestId('portfolio-outlier-cohort-small')).getByText('Bathroom refit')
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('portfolio-outlier-cohort-medium')).getByText('Medium m1')
    ).toBeInTheDocument();
    expect(screen.getByTestId('portfolio-outlier-empty-large')).toHaveTextContent(
      'No projects in this size band.'
    );
    expect(screen.getByTestId('portfolio-outlier-small-completed')).toHaveTextContent('Completed: 4');
  });

  it('never renders the unknown cohort as a band and notes that area-less projects are not compared', () => {
    renderPanel(allCohorts, smallProjects);

    expect(screen.queryByTestId('portfolio-outlier-cohort-unknown')).not.toBeInTheDocument();
    expect(screen.getByTestId('portfolio-outliers-no-area')).toHaveTextContent(
      'Projects with no area recorded are not in a size band'
    );
  });

  it('renders each project name as a link to its project page', () => {
    renderPanel(allCohorts, smallProjects);

    expect(screen.getByRole('link', { name: 'Bathroom refit' })).toHaveAttribute(
      'href',
      '/projects/p-outlier'
    );
  });

  it('scrolls the tables horizontally on narrow screens', () => {
    renderPanel(allCohorts, smallProjects);

    expect(screen.getByTestId('portfolio-outlier-scroll-small')).toHaveClass('overflow-x-auto');
  });

  const flatten = (value: unknown, prefix = ''): Array<[string, string]> => {
    if (typeof value !== 'object' || value === null) {
      return [[prefix, String(value)]];
    }
    return Object.entries(value).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key)
    );
  };

  it('has uk.json keys and placeholders for every en.json outlier key', () => {
    const enEntries = flatten(en.reports.portfolio.outliers);
    const ukEntries = new Map(flatten(uk.reports.portfolio.outliers));

    expect([...ukEntries.keys()].sort()).toEqual(enEntries.map(([key]) => key).sort());
    const placeholders = (text: string) => (text.match(/\{\{\w+\}\}/g) ?? []).sort();
    for (const [key, text] of enEntries) {
      expect(placeholders(ukEntries.get(key) ?? '')).toEqual(placeholders(text));
    }
    // Every machine code the backend emits has a translated sentence.
    expect(en.reports.portfolio.outliers.suppression.reasons).toHaveProperty('insufficient_sample');
    expect(uk.reports.portfolio.outliers.suppression.reasons).toHaveProperty('insufficient_sample');
  });
});
