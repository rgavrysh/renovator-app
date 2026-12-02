import React from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '../ui/Modal';
import { Spinner } from '../ui/Spinner';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { useProjectReport } from '../../hooks/useProjectReport';
import { ProjectReportHeader } from './ProjectReportHeader';
import { ProjectProgressBlock } from './ProjectProgressBlock';
import { MilestoneReportTable } from './MilestoneReportTable';
import { BudgetBurndownPanel } from './BudgetBurndownPanel';
import { TimeBurndownPanel } from './TimeBurndownPanel';
import { SpendByMilestonePanel } from './SpendByMilestonePanel';
import { SpendByCategoryPanel } from './SpendByCategoryPanel';

export interface ProjectReportModalProps {
  /** Project to report on. Nothing is fetched while this is `null`. */
  projectId: string | null;
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Layout of a block inside the report grid (X-6), the same idiom as
 * `ProjectDetail`'s `lg:col-span-*` layout: one column below `lg`, a two-column
 * grid from `lg` up. `min-w-0` lets a block shrink below its content's
 * minimum width, so a wide table scrolls inside its own `overflow-x-auto`
 * wrapper instead of stretching the grid column (and with it the modal).
 *
 * Most blocks are wide (header, progress, the milestone table, the burndown
 * charts) and span both columns. The two spend donuts are the one natural
 * pair: same chart type, complementary captions (all cost vs budget items
 * only), so they sit side by side from `lg` up.
 */
const FULL_WIDTH_BLOCK = 'min-w-0 lg:col-span-2';
const HALF_WIDTH_BLOCK = 'min-w-0 lg:col-span-1';

/**
 * Stable slots for the report content blocks (PR-3 – PR-9). Each slot renders
 * a delimited placeholder container with a fixed `data-testid`; T29–T36 replace
 * the placeholder body of one slot at a time without touching the shell.
 */
const REPORT_BLOCKS = [
  { testId: 'project-report-header', titleKey: 'reports.project.blocks.header', layout: FULL_WIDTH_BLOCK },
  { testId: 'project-report-progress', titleKey: 'reports.project.blocks.progress', layout: FULL_WIDTH_BLOCK },
  { testId: 'project-report-milestones', titleKey: 'reports.project.blocks.milestones', layout: FULL_WIDTH_BLOCK },
  { testId: 'project-report-budget-burndown', titleKey: 'reports.project.blocks.budgetBurndown', layout: FULL_WIDTH_BLOCK },
  { testId: 'project-report-time-burndown', titleKey: 'reports.project.blocks.timeBurndown', layout: FULL_WIDTH_BLOCK },
  { testId: 'project-report-spend-by-milestone', titleKey: 'reports.project.blocks.spendByMilestone', layout: HALF_WIDTH_BLOCK },
  { testId: 'project-report-spend-by-category', titleKey: 'reports.project.blocks.spendByCategory', layout: HALF_WIDTH_BLOCK },
] as const;

/**
 * Full-screen project execution report (PR-1). A shell only: it owns the
 * modal chrome, the data fetch and the loading / error / not-found states.
 * `isOpen` doubles as the hook's `enabled` flag, so nothing is requested until
 * the modal is opened (X-4). Rendering is gated on the reports feature flag by
 * the caller, not here.
 */
export const ProjectReportModal: React.FC<ProjectReportModalProps> = ({
  projectId,
  isOpen,
  onClose,
}) => {
  const { t } = useTranslation();
  const { report, loading, error, notFound, reload } = useProjectReport(projectId, isOpen);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('reports.project.title')} size="report">
      <div data-testid="project-report-modal-body">
        {loading && (
          <div
            role="status"
            data-testid="project-report-loading"
            className="flex flex-col items-center justify-center py-12"
          >
            <Spinner size="lg" className="text-primary-600" />
            <p className="mt-4 text-ui text-gray-600">{t('reports.project.loading')}</p>
          </div>
        )}

        {!loading && error !== null && (
          <div role="alert" data-testid="project-report-error">
            <Alert variant="danger" title={t('reports.project.error.title')}>
              <p>{t('reports.project.error.message')}</p>
              <div className="mt-3">
                <Button variant="secondary" size="sm" onClick={reload}>
                  {t('reports.project.error.retry')}
                </Button>
              </div>
            </Alert>
          </div>
        )}

        {!loading && notFound && (
          <div role="alert" data-testid="project-report-not-found">
            <Alert variant="warning" title={t('reports.project.notFound.title')}>
              {t('reports.project.notFound.message')}
            </Alert>
          </div>
        )}

        {!loading && report !== null && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2" data-testid="project-report-content">
            {REPORT_BLOCKS.map(({ testId, titleKey, layout }) => (
              <section
                key={testId}
                data-testid={testId}
                aria-label={t(titleKey)}
                className={`${layout} rounded-linear border border-dashed border-border p-4`}
              >
                {testId === 'project-report-header' ? (
                  <ProjectReportHeader header={report.header} />
                ) : testId === 'project-report-progress' ? (
                  <ProjectProgressBlock progress={report.progress} />
                ) : testId === 'project-report-milestones' ? (
                  <MilestoneReportTable milestones={report.milestones} />
                ) : testId === 'project-report-budget-burndown' ? (
                  <BudgetBurndownPanel
                    burndown={report.burndown}
                    realizedToDate={report.header.realizedToDate}
                    committedTotal={report.header.committedTotal}
                  />
                ) : testId === 'project-report-time-burndown' ? (
                  <TimeBurndownPanel burndown={report.burndown} />
                ) : testId === 'project-report-spend-by-milestone' ? (
                  <SpendByMilestonePanel spendByMilestone={report.spendByMilestone} />
                ) : testId === 'project-report-spend-by-category' ? (
                  <SpendByCategoryPanel spendByCategory={report.spendByCategory} />
                ) : (
                  <h3 className="text-ui font-medium text-gray-700">{t(titleKey)}</h3>
                )}
              </section>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
};
