import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ProjectProgress } from '../../types/reports';
import en from '../../i18n/locales/en.json';
import uk from '../../i18n/locales/uk.json';
import { ProjectProgressBlock } from './ProjectProgressBlock';

const makeProgress = (overrides: Partial<ProjectProgress> = {}): ProjectProgress => ({
  milestoneCountPercent: 50,
  costWeightedPercent: 40,
  milestoneCount: 4,
  completedMilestoneCount: 2,
  ...overrides,
});

const renderBlock = (overrides: Partial<ProjectProgress> = {}) =>
  render(<ProjectProgressBlock progress={makeProgress(overrides)} />);

const value = (testId: string): string => screen.getByTestId(`${testId}-value`).textContent ?? '';

describe('ProjectProgressBlock', () => {
  it('renders both progress figures with distinct labels', () => {
    renderBlock({ milestoneCountPercent: 50, costWeightedPercent: 40 });

    const milestone = screen.getByTestId('project-report-progress-milestone');
    const costWeighted = screen.getByTestId('project-report-progress-cost-weighted');

    expect(milestone).toHaveTextContent('Milestone completion');
    expect(costWeighted).toHaveTextContent('Cost-weighted completion');
    expect(milestone).not.toHaveTextContent('Cost-weighted completion');
    expect(costWeighted).not.toHaveTextContent('Milestone completion');
    expect(value('project-report-progress-milestone')).toBe('50%');
    expect(value('project-report-progress-cost-weighted')).toBe('40%');
    expect(screen.getByText('2 of 4 milestones completed')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Milestone completion' })).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: 'Cost-weighted completion' })
    ).toBeInTheDocument();
  });

  it('renders an explanatory hint distinguishing the two figures', () => {
    renderBlock();

    const hint = screen.getByTestId('project-report-progress-hint');
    expect(hint).toHaveTextContent('measure different things');
    expect(hint).toHaveTextContent('one finished milestone can read 100%');
  });

  it('renders a dash when cost-weighted progress is null', () => {
    renderBlock({ costWeightedPercent: null });

    expect(value('project-report-progress-cost-weighted')).toBe('—');
    expect(screen.getByTestId('project-report-progress-cost-weighted').textContent).not.toMatch(
      /NaN|Infinity|null/
    );
    expect(
      screen.getByText('Not available: the project has no estimated budget.')
    ).toBeInTheDocument();
    expect(screen.getByTestId('project-report-progress-cost-weighted-bar')).toHaveStyle({
      width: '0%',
    });
    // The milestone figure is unaffected.
    expect(value('project-report-progress-milestone')).toBe('50%');
  });

  it('renders a dash for a non-finite cost-weighted value', () => {
    renderBlock({ costWeightedPercent: Number.NaN });

    expect(value('project-report-progress-cost-weighted')).toBe('—');
  });

  it('shows 100 percent milestone progress alongside a lower cost-weighted figure', () => {
    renderBlock({
      milestoneCountPercent: 100,
      costWeightedPercent: 25,
      milestoneCount: 1,
      completedMilestoneCount: 1,
    });

    expect(value('project-report-progress-milestone')).toBe('100%');
    expect(value('project-report-progress-cost-weighted')).toBe('25%');
    expect(screen.getByText('1 of 1 milestones completed')).toBeInTheDocument();
  });

  it('renders cost-weighted progress above 100 percent unclamped', () => {
    renderBlock({ milestoneCountPercent: 100, costWeightedPercent: 130 });

    expect(value('project-report-progress-cost-weighted')).toBe('130%');
    expect(screen.getByRole('progressbar', { name: 'Cost-weighted completion' })).toHaveAttribute(
      'aria-valuetext',
      '130%'
    );
    // Only the bar is capped to its track, never the number.
    expect(screen.getByTestId('project-report-progress-cost-weighted-bar')).toHaveStyle({
      width: '100%',
    });
  });

  it('renders zero progress as 0 percent, not a dash', () => {
    renderBlock({ milestoneCountPercent: 0, costWeightedPercent: 0 });

    expect(value('project-report-progress-milestone')).toBe('0%');
    expect(value('project-report-progress-cost-weighted')).toBe('0%');
  });

  it('keeps one decimal place for fractional cost-weighted progress', () => {
    renderBlock({ costWeightedPercent: 33.333333 });

    expect(value('project-report-progress-cost-weighted')).toBe('33.3%');
  });
});

describe('reports.project.progress i18n', () => {
  const flatten = (value: unknown, prefix = ''): string[] => {
    if (typeof value !== 'object' || value === null) {
      return [prefix];
    }
    return Object.entries(value).flatMap(([key, child]) =>
      flatten(child, prefix ? `${prefix}.${key}` : key)
    );
  };

  it('has identical keys in en.json and uk.json', () => {
    expect(flatten(uk.reports.project.progress).sort()).toEqual(
      flatten(en.reports.project.progress).sort()
    );
  });
});
