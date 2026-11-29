import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Container } from '../components/layout/Container';
import { useAppShell } from '../components/layout/AppShellContext';
import { Card, CardHeader, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Spinner } from '../components/ui/Spinner';
import { Alert } from '../components/ui/Alert';
import { Divider } from '../components/ui/Divider';
import { StatusIcon } from '../components/ui/StatusIcon';
import { IconButton } from '../components/ui/IconButton';
import { Pencil, Check, X, RefreshCw, FileDown, Loader2, Plus, Maximize2 } from 'lucide-react';
import { formatCurrency } from '../utils/currency';
import { MilestoneList, type Milestone, MilestoneStatus } from '../components/MilestoneList';
import { MilestoneForm } from '../components/MilestoneForm';
import { TaskList } from '../components/TaskList';
import { TaskDetail } from '../components/TaskDetail';
import { TaskForm } from '../components/TaskForm';
import { WorkItemsLibraryModal } from '../components/WorkItemsLibraryModal';
import { DocumentUpload } from '../components/DocumentUpload';
import { DocumentList } from '../components/DocumentList';
import { PhotoUpload } from '../components/PhotoUpload';
import { PhotoGallery } from '../components/PhotoGallery';
import { BudgetItemsList, BudgetItem } from '../components/BudgetItemsList';
import { BudgetItemForm } from '../components/BudgetItemForm';
import { ProjectReportModal } from '../components/reports/ProjectReportModal';
import {
  MilestoneFilter,
  MilestoneFilterChip,
  MilestoneFilterValue,
  MILESTONE_FILTER_ALL,
  MILESTONE_FILTER_NONE,
  matchesMilestoneFilter,
  isValidMilestoneFilter,
} from '../components/MilestoneFilter';
import { getProjectStatusIconKind } from '../utils/statusColors';
import { Modal, ModalFooter } from '../components/ui/Modal';
import { Select } from '../components/ui/Select';
import { getAccessToken } from '../contexts/AuthContext';
import { apiClient } from '../utils/api';
import config from '../config';

interface Project {
  id: string;
  name: string;
  clientName: string;
  clientEmail?: string;
  clientPhone?: string;
  description?: string;
  startDate: string;
  estimatedEndDate: string;
  actualEndDate?: string;
  status: ProjectStatus;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
}

enum ProjectStatus {
  PLANNING = 'planning',
  ACTIVE = 'active',
  ON_HOLD = 'on_hold',
  COMPLETED = 'completed',
  ARCHIVED = 'archived',
}

interface Task {
  id: string;
  projectId: string;
  milestoneId?: string;
  name: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate?: string;
  completedDate?: string;
  price?: number;
  amount?: number;
  unit?: string;
  actualPrice?: number;
  notes: string[];
  createdAt: string;
  updatedAt: string;
}

enum TaskStatus {
  TODO = 'todo',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
  BLOCKED = 'blocked',
}

enum TaskPriority {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
  URGENT = 'urgent',
}

interface Budget {
  id: string;
  projectId: string;
  totalEstimated: number;
  totalActual: number;
  totalActualFromItems: number;
  totalActualFromTasks: number;
  createdAt: string;
  updatedAt: string;
}

export const ProjectDetail: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const { setBreadcrumbLabel } = useAppShell();

  const [project, setProject] = useState<Project | null>(null);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [budget, setBudget] = useState<Budget | null>(null);
  const [budgetItems, setBudgetItems] = useState<BudgetItem[]>([]);
  
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);
  const [isCreatingBudget, setIsCreatingBudget] = useState(false);
  const [isRecalculatingTasks, setIsRecalculatingTasks] = useState(false);
  const [isExportingBudget, setIsExportingBudget] = useState(false);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);
  const [isBudgetItemFormOpen, setIsBudgetItemFormOpen] = useState(false);
  const [editingBudgetItem, setEditingBudgetItem] = useState<BudgetItem | undefined>(undefined);
  const [isMilestoneFormOpen, setIsMilestoneFormOpen] = useState(false);
  const [editingMilestone, setEditingMilestone] = useState<Milestone | undefined>(undefined);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [isTaskDetailOpen, setIsTaskDetailOpen] = useState(false);
  const [isTaskFormOpen, setIsTaskFormOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | undefined>(undefined);
  const [isWorkItemsModalOpen, setIsWorkItemsModalOpen] = useState(false);
  const [isDocumentUploadOpen, setIsDocumentUploadOpen] = useState(false);
  const [isPhotoUploadOpen, setIsPhotoUploadOpen] = useState(false);
  const [documentsKey, setDocumentsKey] = useState(0);
  const [photosKey, setPhotosKey] = useState(0);
  const [isExportMilestoneSelectOpen, setIsExportMilestoneSelectOpen] = useState(false);
  const [exportMilestoneId, setExportMilestoneId] = useState<string>('');
  const [isEditingEstimatedBudget, setIsEditingEstimatedBudget] = useState(false);
  const [estimatedBudgetInput, setEstimatedBudgetInput] = useState<string>('');
  const [isSavingEstimatedBudget, setIsSavingEstimatedBudget] = useState(false);
  const [createBudgetEstimated, setCreateBudgetEstimated] = useState<string>('');
  const [budgetMilestoneFilter, setBudgetMilestoneFilter] = useState<MilestoneFilterValue>(MILESTONE_FILTER_ALL);
  const [budgetItemsMilestoneFilter, setBudgetItemsMilestoneFilter] =
    useState<MilestoneFilterValue>(MILESTONE_FILTER_ALL);
  const [isReportOpen, setIsReportOpen] = useState(false);

  // A filter pointing at a deleted milestone would silently show nothing.
  useEffect(() => {
    if (!isValidMilestoneFilter(budgetMilestoneFilter, milestones)) {
      setBudgetMilestoneFilter(MILESTONE_FILTER_ALL);
    }
    if (!isValidMilestoneFilter(budgetItemsMilestoneFilter, milestones)) {
      setBudgetItemsMilestoneFilter(MILESTONE_FILTER_ALL);
    }
  }, [milestones, budgetMilestoneFilter, budgetItemsMilestoneFilter]);

  useEffect(() => {
    if (id) {
      loadProjectData();
    }
    // Clear any stale breadcrumb label from a previously viewed project.
    setBreadcrumbLabel(null);
    return () => setBreadcrumbLabel(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    setBreadcrumbLabel(project?.name ?? null);
  }, [project, setBreadcrumbLabel]);

  const loadProjectData = async () => {
    try {
      setIsLoading(true);
      setError(null);

      // Load project details
      const projectData = await apiClient.get<Project>(`/api/projects/${id}`);
      setProject(projectData);

      // Load milestones
      const milestonesData = await apiClient.get<Milestone[]>(
        `/api/projects/${id}/milestones`
      );
      setMilestones(milestonesData);

      // Load tasks
      const tasksData = await apiClient.get<Task[]>(
        `/api/projects/${id}/tasks`
      );
      setTasks(tasksData);

      // Load budget
      try {
        const budgetData = await apiClient.get<Budget>(
          `/api/projects/${id}/budget`
        );
        setBudget(budgetData);
        
        // Load budget items if budget exists
        if (budgetData && budgetData.id) {
          // Budget items are included in the budget response
          setBudgetItems((budgetData as any).items || []);
        }
      } catch (err) {
        // Budget might not exist yet, that's okay
        console.log('No budget found for project');
        setBudget(null);
        setBudgetItems([]);
      }
    } catch (err: any) {
      console.error('Error loading project data:', err);
      setError(err.message || 'Failed to load project details. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleArchive = async () => {
    if (!project || !window.confirm(t('projectDetail.archiveConfirm'))) {
      return;
    }

    try {
      setIsArchiving(true);
      await apiClient.post(`/api/projects/${id}/archive`);
      
      // Navigate back to dashboard after successful archive
      navigate('/dashboard');
    } catch (err: any) {
      console.error('Error archiving project:', err);
      setError(err.message || 'Failed to archive project. Please try again.');
    } finally {
      setIsArchiving(false);
    }
  };

  const handleEdit = () => {
    navigate(`/projects/${id}/edit`);
  };

  const handleCreateMilestone = () => {
    setEditingMilestone(undefined);
    setIsMilestoneFormOpen(true);
  };

  const handleEditMilestone = (milestone: Milestone) => {
    setEditingMilestone(milestone);
    setIsMilestoneFormOpen(true);
  };

  const handleMilestoneFormClose = () => {
    setIsMilestoneFormOpen(false);
    setEditingMilestone(undefined);
  };

  const handleMilestoneFormSuccess = () => {
    // Reload project data to get updated milestones
    loadProjectData();
  };

  const handleCompleteMilestone = async (milestone: Milestone) => {
    try {
      // Call the complete milestone API endpoint
      await apiClient.post(`/api/milestones/${milestone.id}/complete`);
      
      // Reload project data to get updated milestones and recalculated progress
      await loadProjectData();
    } catch (err: any) {
      console.error('Error completing milestone:', err);
      setError(err.message || 'Failed to complete milestone. Please try again.');
    }
  };

  const handleDeleteMilestone = async (milestone: Milestone) => {
    if (!window.confirm(t('projectDetail.deleteMilestoneConfirm', { name: milestone.name }))) {
      return;
    }

    try {
      // Deleting a milestone unassigns any tasks that were assigned to it
      await apiClient.delete(`/api/milestones/${milestone.id}`);

      // Reload project data to get updated milestones and tasks
      await loadProjectData();
    } catch (err: any) {
      console.error('Error deleting milestone:', err);
      setError(err.message || 'Failed to delete milestone. Please try again.');
    }
  };

  const handleTaskDetailClose = () => {
    setIsTaskDetailOpen(false);
    setSelectedTask(null);
  };

  const handleTaskDelete = async (_taskId: string) => {
    // Reload project data to get updated task list and recalculated progress
    await loadProjectData();
  };

  const handleTaskUpdate = async () => {
    // Reload project data to get updated task with new notes
    await loadProjectData();
    
    // Update the selected task with fresh data
    if (selectedTask) {
      const updatedTask = tasks.find(t => t.id === selectedTask.id);
      if (updatedTask) {
        setSelectedTask(updatedTask);
      }
    }
  };

  const updateTaskLocally = (taskId: string, patch: Partial<Task>) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, ...patch } : t))
    );
    if (selectedTask?.id === taskId) {
      setSelectedTask((prev) => (prev ? { ...prev, ...patch } : prev));
    }
  };

  const refreshTasks = async () => {
    if (!id) return;
    try {
      const tasksData = await apiClient.get<Task[]>(`/api/projects/${id}/tasks`);
      setTasks(tasksData);
    } catch {
      // silently ignore — local state is already updated optimistically
    }
  };

  const handleTaskStatusChange = async (task: Task, newStatus: TaskStatus) => {
    const completedDate = newStatus === TaskStatus.COMPLETED ? new Date().toISOString() : undefined;
    updateTaskLocally(task.id, {
      status: newStatus,
      ...(completedDate ? { completedDate } : { completedDate: undefined }),
    });

    try {
      await apiClient.put(`/api/tasks/${task.id}`, {
        status: newStatus,
        completedDate: completedDate ?? null,
      });
      await refreshTasks();
    } catch (err: any) {
      updateTaskLocally(task.id, { status: task.status, completedDate: task.completedDate });
      console.error('Error updating task status:', err);
      setError(err.message || 'Failed to update task status. Please try again.');
    }
  };

  const handleDeleteTaskFromList = async (task: Task) => {
    if (!globalThis.confirm(t('taskDetail.deleteConfirm', { name: task.name }))) {
      return;
    }
    setTasks((prev) => prev.filter((t) => t.id !== task.id));
    try {
      await apiClient.delete(`/api/tasks/${task.id}`);
      await loadProjectData();
    } catch (err: any) {
      setTasks((prev) => [...prev, task]);
      console.error('Error deleting task:', err);
      setError(err.message || 'Failed to delete task. Please try again.');
    }
  };

  const handleTaskAmountChange = async (task: Task, newAmount: number) => {
    const newActualPrice = (task.price ?? 0) * newAmount;
    updateTaskLocally(task.id, { amount: newAmount, actualPrice: newActualPrice });

    try {
      await apiClient.put(`/api/tasks/${task.id}`, { amount: newAmount });
      await refreshTasks();
    } catch (err: any) {
      updateTaskLocally(task.id, { amount: task.amount, actualPrice: task.actualPrice });
      console.error('Error updating task amount:', err);
      setError(err.message || 'Failed to update task amount. Please try again.');
    }
  };

  const handleTaskPriorityChange = async (task: Task, newPriority: TaskPriority) => {
    updateTaskLocally(task.id, { priority: newPriority });

    try {
      await apiClient.put(`/api/tasks/${task.id}`, { priority: newPriority });
      await refreshTasks();
    } catch (err: any) {
      updateTaskLocally(task.id, { priority: task.priority });
      console.error('Error updating task priority:', err);
      setError(err.message || 'Failed to update task priority. Please try again.');
    }
  };

  const handleCreateTask = () => {
    setEditingTask(undefined);
    setIsTaskFormOpen(true);
  };

  const handleViewTask = (task: Task) => {
    setSelectedTask(task);
    setIsTaskDetailOpen(true);
  };

  const handleEditTask = (task: Task) => {
    setEditingTask(task);
    setIsTaskFormOpen(true);
  };

  const handleEditTaskFromDetail = (task: Task) => {
    handleTaskDetailClose();
    handleEditTask(task);
  };

  const handleTaskFormClose = () => {
    setIsTaskFormOpen(false);
    setEditingTask(undefined);
  };

  const handleTaskFormSuccess = () => {
    // Reload project data to get updated tasks
    loadProjectData();
  };

  const handleAddFromLibrary = () => {
    setIsWorkItemsModalOpen(true);
  };

  const handleWorkItemsModalClose = () => {
    setIsWorkItemsModalOpen(false);
  };

  const handleWorkItemsModalSuccess = () => {
    // Reload project data to get newly created tasks
    loadProjectData();
  };

  const handleDocumentUploadOpen = () => {
    setIsDocumentUploadOpen(true);
  };

  const handleDocumentUploadClose = () => {
    setIsDocumentUploadOpen(false);
  };

  const handleDocumentUploadSuccess = () => {
    // Refresh document list
    setDocumentsKey(prev => prev + 1);
  };

  const handlePhotoUploadOpen = () => {
    setIsPhotoUploadOpen(true);
  };

  const handlePhotoUploadClose = () => {
    setIsPhotoUploadOpen(false);
  };

  const handlePhotoUploadSuccess = () => {
    // Refresh photo gallery
    setPhotosKey(prev => prev + 1);
  };

  const handleCreateBudget = async () => {
    if (!id) return;
    
    try {
      setIsCreatingBudget(true);
      const payload: any = {};
      if (createBudgetEstimated) {
        const parsed = parseFloat(createBudgetEstimated);
        if (!isNaN(parsed) && parsed >= 0) {
          payload.totalEstimated = parsed;
        }
      }
      const newBudget = await apiClient.post<Budget>(`/api/projects/${id}/budget`, payload);
      setBudget(newBudget);
      setBudgetItems([]);
      setCreateBudgetEstimated('');
    } catch (err: any) {
      console.error('Error creating budget:', err);
      setError(err.message || 'Failed to create budget. Please try again.');
    } finally {
      setIsCreatingBudget(false);
    }
  };

  const handleStartEditEstimatedBudget = () => {
    setEstimatedBudgetInput(budget ? String(budget.totalEstimated) : '0');
    setIsEditingEstimatedBudget(true);
  };

  const handleSaveEstimatedBudget = async () => {
    if (!id || !budget) return;

    const parsed = parseFloat(estimatedBudgetInput);
    if (isNaN(parsed) || parsed < 0) return;

    try {
      setIsSavingEstimatedBudget(true);
      const updatedBudget = await apiClient.put<Budget>(`/api/projects/${id}/budget`, {
        totalEstimated: parsed,
      });
      setBudget(updatedBudget);
      setIsEditingEstimatedBudget(false);
    } catch (err: any) {
      console.error('Error updating estimated budget:', err);
      setError(err.message || 'Failed to update estimated budget.');
    } finally {
      setIsSavingEstimatedBudget(false);
    }
  };

  const handleCancelEditEstimatedBudget = () => {
    setIsEditingEstimatedBudget(false);
  };

  const handleRecalculateTasksCosts = async () => {
    if (!id || !budget) return;
    
    try {
      setIsRecalculatingTasks(true);
      const updatedBudget = await apiClient.post<Budget>(`/api/projects/${id}/budget/recalculate-tasks`);
      setBudget(updatedBudget);
      // Also reload budget items in case they changed
      if (updatedBudget && updatedBudget.id) {
        setBudgetItems((updatedBudget as any).items || budgetItems);
      }
    } catch (err: any) {
      console.error('Error recalculating tasks costs:', err);
      setError(err.message || 'Failed to recalculate tasks costs. Please try again.');
    } finally {
      setIsRecalculatingTasks(false);
    }
  };

  const handleAddBudgetItem = () => {
    setEditingBudgetItem(undefined);
    setIsBudgetItemFormOpen(true);
  };

  const handleEditBudgetItem = (item: BudgetItem) => {
    setEditingBudgetItem(item);
    setIsBudgetItemFormOpen(true);
  };

  const handleBudgetItemFormClose = () => {
    setIsBudgetItemFormOpen(false);
    setEditingBudgetItem(undefined);
  };

  const handleBudgetItemFormSuccess = () => {
    // Reload project data to get updated budget and items
    loadProjectData();
  };

  const handleDeleteBudgetItem = async (item: BudgetItem) => {
    if (!window.confirm(t('projectDetail.deleteBudgetItemConfirm', { name: item.name }))) {
      return;
    }

    try {
      await apiClient.delete(`/api/budget-items/${item.id}`);
      // Reload project data to get updated budget and items
      await loadProjectData();
    } catch (err: any) {
      console.error('Error deleting budget item:', err);
      setError(err.message || 'Failed to delete budget item. Please try again.');
    }
  };

  const handleDeleteBudget = async () => {
    if (!id || !budget) return;

    if (!window.confirm(t('projectDetail.removeBudgetConfirm'))) {
      return;
    }

    try {
      await apiClient.delete(`/api/projects/${id}/budget`);
      setBudget(null);
      setBudgetItems([]);
    } catch (err: any) {
      console.error('Error deleting budget:', err);
      setError(err.message || 'Failed to delete budget. Please try again.');
    }
  };

  const handleExportBudgetClick = () => {
    if (!id || !budget) return;
    if (milestones.length > 0) {
      const isSpecificMilestone =
        budgetMilestoneFilter !== MILESTONE_FILTER_ALL && budgetMilestoneFilter !== MILESTONE_FILTER_NONE;
      setExportMilestoneId(isSpecificMilestone ? budgetMilestoneFilter : '');
      setIsExportMilestoneSelectOpen(true);
    } else {
      doExportBudget();
    }
  };

  const handleExportWithMilestone = () => {
    setIsExportMilestoneSelectOpen(false);
    doExportBudget(exportMilestoneId || undefined);
  };

  const doExportBudget = async (milestoneId?: string) => {
    if (!id || !budget) return;
    
    try {
      setIsExportingBudget(true);
      setError(null);
      setExportSuccess(null);
      
      const accessToken = getAccessToken();
      if (!accessToken) {
        throw new Error('Not authenticated');
      }
      
      const currentLang = i18n.language?.startsWith('uk') ? 'uk' : 'en';
      let url = `${config.api.url}/api/projects/${id}/budget/export?lang=${currentLang}`;
      if (milestoneId) {
        url += `&milestoneId=${milestoneId}`;
      }

      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
        },
      });

      if (!response.ok) {
        throw new Error('Failed to export budget');
      }

      const blob = await response.blob();
      
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      const milestoneSuffix = milestoneId 
        ? `-${milestones.find(m => m.id === milestoneId)?.name || 'milestone'}` 
        : '';
      link.download = `${project?.name || 'project'}-budget${milestoneSuffix}-${new Date().toISOString().split('T')[0]}.pdf`;
      document.body.appendChild(link);
      link.click();
      
      document.body.removeChild(link);
      window.URL.revokeObjectURL(downloadUrl);
      
      setExportSuccess(t('projectDetail.budgetExportSuccess'));
      setTimeout(() => {
        setExportSuccess(null);
      }, 3000);
    } catch (err: any) {
      console.error('Error exporting budget:', err);
      setError(err.message || 'Failed to export budget to PDF. Please try again.');
    } finally {
      setIsExportingBudget(false);
    }
  };

  const getStatusIconKind = (status: ProjectStatus) => getProjectStatusIconKind(status);

  const getStatusLabel = (status: ProjectStatus) => {
    return t(`projectStatus.${status}`);
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const locale = i18n.language === 'uk' ? 'uk-UA' : 'en-US';
    return date.toLocaleDateString(locale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  const fmtCurrency = (amount: number) => formatCurrency(amount, i18n.language);

  const calculateProgress = () => {
    if (milestones.length === 0) return 0;
    const completed = milestones.filter(m => m.status === MilestoneStatus.COMPLETED).length;
    return Math.round((completed / milestones.length) * 100);
  };

  if (isLoading) {
    return (
      <Container>
        <div className="flex justify-center items-center py-12">
          <Spinner size="lg" />
        </div>
      </Container>
    );
  }

  if (error || !project) {
    return (
      <Container>
        <Alert variant="danger" className="mb-6">
          {error || t('projectDetail.projectNotFound')}
        </Alert>
        <Button variant="secondary" onClick={() => navigate('/dashboard')}>
          {t('projectDetail.backToDashboard')}
        </Button>
      </Container>
    );
  }

  const progress = calculateProgress();

  // Unfiltered figures come from the server-side totals; filtered ones are
  // derived from the loaded items and tasks, since milestones carry no budget.
  const isBudgetFiltered = budgetMilestoneFilter !== MILESTONE_FILTER_ALL;
  const sumItemCosts = (items: BudgetItem[]) => items.reduce((sum, item) => sum + Number(item.actualCost || 0), 0);
  const sumTaskCosts = (list: Task[]) => list.reduce((sum, task) => sum + Number(task.actualPrice || 0), 0);
  const budgetFigures = (() => {
    if (!budget || !isBudgetFiltered) {
      return {
        fromItems: Number(budget?.totalActualFromItems || 0),
        fromTasks: Number(budget?.totalActualFromTasks || 0),
        total: Number(budget?.totalActual || 0),
        shareOfProject: 100,
      };
    }
    const fromItems = sumItemCosts(
      budgetItems.filter((item) => matchesMilestoneFilter(item.milestoneId, budgetMilestoneFilter))
    );
    const fromTasks = sumTaskCosts(
      tasks.filter((task) => matchesMilestoneFilter(task.milestoneId, budgetMilestoneFilter))
    );
    const total = fromItems + fromTasks;
    const projectTotal = sumItemCosts(budgetItems) + sumTaskCosts(tasks);
    return {
      fromItems,
      fromTasks,
      total,
      shareOfProject: projectTotal > 0 ? Math.round((total / projectTotal) * 100) : 0,
    };
  })();

  return (
    <Container>
        {/* Header Section */}
        <div className="mb-6">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-3 mb-2">
                <h1 className="text-2xl font-bold text-gray-900">{project.name}</h1>
                <span className="inline-flex items-center gap-1.5 text-ui text-gray-600">
                  <StatusIcon status={getStatusIconKind(project.status)} />
                  {getStatusLabel(project.status)}
                </span>
              </div>
              <p className="text-sm text-gray-600">
                {t('projectDetail.client')}: {project.clientName}
              </p>
            </div>
            
            <div className="flex items-center gap-3">
              <Button variant="secondary" onClick={handleEdit}>
                {t('projectDetail.editProject')}
              </Button>
              {project.status !== ProjectStatus.ARCHIVED && (
                <Button
                  variant="secondary"
                  onClick={handleArchive}
                  loading={isArchiving}
                  disabled={isArchiving}
                >
                  {t('projectDetail.archive')}
                </Button>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {/* Main Content - Left Column */}
          <div className="lg:col-span-2 xl:col-span-3 space-y-6">
            {/* Project Information */}
            <Card>
              <CardHeader title={t('projectDetail.projectInformation')} />
              <CardContent>
                {/* Content column + properties rail — U4.3 */}
                <div className="flex flex-col md:flex-row gap-6">
                  <div className="flex-1 min-w-0">
                    <h3 className="text-ui-xs font-medium uppercase tracking-wide text-gray-500 mb-2">
                      {t('common.description')}
                    </h3>
                    {project.description ? (
                      <Container size="prose" padding={false}>
                        {project.description.split('\n').filter((p) => p.trim().length > 0).map((paragraph, index) => (
                          <p key={index} className="text-body text-gray-800 mb-3 last:mb-0">
                            {paragraph}
                          </p>
                        ))}
                      </Container>
                    ) : (
                      <button
                        type="button"
                        onClick={handleEdit}
                        className="text-body text-gray-400 italic hover:text-gray-500 transition-colors text-left"
                      >
                        {t('projectDetail.addDescriptionPlaceholder')}
                      </button>
                    )}
                  </div>

                  <div className="md:w-56 flex-shrink-0 space-y-4">
                    <div>
                      <p className="text-ui-xs text-gray-500 mb-1">{t('projectDetail.startDate')}</p>
                      <p className="text-ui font-medium text-gray-900">
                        {formatDate(project.startDate)}
                      </p>
                    </div>
                    <div>
                      <p className="text-ui-xs text-gray-500 mb-1">{t('projectDetail.estimatedEndDate')}</p>
                      <p className="text-ui font-medium text-gray-900">
                        {formatDate(project.estimatedEndDate)}
                      </p>
                    </div>
                    {project.actualEndDate && (
                      <div>
                        <p className="text-ui-xs text-gray-500 mb-1">{t('projectDetail.actualEndDate')}</p>
                        <p className="text-ui font-medium text-gray-900">
                          {formatDate(project.actualEndDate)}
                        </p>
                      </div>
                    )}

                    <Divider />

                    {project.clientEmail ? (
                      <div>
                        <p className="text-ui-xs text-gray-500 mb-1">{t('projectDetail.clientEmail')}</p>
                        <p className="text-ui text-gray-900 break-words">{project.clientEmail}</p>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleEdit}
                        className="block text-ui text-gray-400 italic hover:text-gray-500 transition-colors text-left"
                      >
                        {t('projectDetail.addClientEmailPlaceholder')}
                      </button>
                    )}
                    {project.clientPhone ? (
                      <div>
                        <p className="text-ui-xs text-gray-500 mb-1">{t('projectDetail.clientPhone')}</p>
                        <p className="text-ui text-gray-900">{project.clientPhone}</p>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleEdit}
                        className="block text-ui text-gray-400 italic hover:text-gray-500 transition-colors text-left"
                      >
                        {t('projectDetail.addClientPhonePlaceholder')}
                      </button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Timeline and Milestones */}
            <Card>
              <CardHeader
                title={t('projectDetail.timelineMilestones')}
                action={
                  <div className="flex items-center gap-3">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleCreateMilestone}
                    >
                      {t('projectDetail.addMilestone')}
                    </Button>
                    <div className="text-sm text-gray-600">
                      {t('projectDetail.progress')}: {progress}%
                    </div>
                  </div>
                }
              />
              <CardContent>
                <MilestoneList 
                  milestones={milestones} 
                  tasks={tasks}
                  showProgress={true}
                  onEdit={handleEditMilestone}
                  onComplete={handleCompleteMilestone}
                  onDelete={handleDeleteMilestone}
                />
              </CardContent>
            </Card>

            {/* Tasks */}
            <Card id="tasks-section">
              <CardHeader 
                title={t('projectDetail.tasks')}
                action={
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={handleAddFromLibrary}
                    >
                      {t('projectDetail.addFromLibrary')}
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleCreateTask}
                    >
                      {t('projectDetail.addTask')}
                    </Button>
                  </div>
                }
              />
              <CardContent>
                <TaskList 
                  tasks={tasks}
                  milestones={milestones}
                  onSelect={handleViewTask}
                  onEdit={handleEditTask}
                  onDelete={handleDeleteTaskFromList}
                  onStatusChange={handleTaskStatusChange}
                  onPriorityChange={handleTaskPriorityChange}
                  onAmountChange={handleTaskAmountChange}
                />
              </CardContent>
            </Card>

            {/* Documents */}
            <Card>
              <CardHeader 
                title={t('projectDetail.documents')}
                action={
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleDocumentUploadOpen}
                  >
                    {t('projectDetail.uploadDocument')}
                  </Button>
                }
              />
              <CardContent>
                <DocumentList 
                  key={documentsKey}
                  projectId={id!}
                  showCard={false}
                />
              </CardContent>
            </Card>

            {/* Photos */}
            <Card>
              <CardHeader 
                title={t('projectDetail.photos')}
                action={
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handlePhotoUploadOpen}
                  >
                    {t('projectDetail.uploadPhotos')}
                  </Button>
                }
              />
              <CardContent>
                <PhotoGallery 
                  key={photosKey}
                  projectId={id!}
                  showCard={false}
                />
              </CardContent>
            </Card>
          </div>

          {/* Sidebar - Right Column */}
          <div className="space-y-6">
            {/* Budget Summary */}
            <Card>
              <CardHeader 
                title={t('projectDetail.budgetSummary')}
                action={
                  budget ? (
                    <div className="flex items-center gap-0.5 -my-1">
                      {milestones.length > 0 && (
                        <MilestoneFilter
                          milestones={milestones}
                          value={budgetMilestoneFilter}
                          onChange={setBudgetMilestoneFilter}
                        />
                      )}
                      <IconButton
                        label={t('projectDetail.exportToPdf')}
                        icon={
                          isExportingBudget ? (
                            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                          ) : (
                            <FileDown className="h-4 w-4" strokeWidth={1.5} />
                          )
                        }
                        onClick={handleExportBudgetClick}
                        disabled={isExportingBudget}
                      />
                      <IconButton
                        label={t('projectDetail.addItem')}
                        icon={<Plus className="h-4 w-4" strokeWidth={1.5} />}
                        onClick={handleAddBudgetItem}
                      />
                    </div>
                  ) : null
                }
              />
              <CardContent>
                {/* Success message */}
                {exportSuccess && (
                  <Alert variant="success" className="mb-4">
                    {exportSuccess}
                  </Alert>
                )}
                
                {!budget ? (
                  <div className="py-4 space-y-4">
                    <p className="text-sm text-gray-500">{t('projectDetail.noBudgetSet')}</p>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">
                        {t('projectDetail.estimatedBudget')} ({t('projectDetail.optional')})
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={createBudgetEstimated}
                        onChange={(e) => setCreateBudgetEstimated(e.target.value)}
                        placeholder="0.00"
                        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary-500 focus:ring-1 focus:ring-primary-500"
                      />
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleCreateBudget}
                      loading={isCreatingBudget}
                      disabled={isCreatingBudget}
                    >
                      {t('projectDetail.createBudget')}
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <MilestoneFilterChip
                      milestones={milestones}
                      value={budgetMilestoneFilter}
                      onClear={() => setBudgetMilestoneFilter(MILESTONE_FILTER_ALL)}
                    />
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <p className="text-xs text-gray-500">
                          {t('projectDetail.totalEstimated')}
                          {isBudgetFiltered && (
                            <span className="text-gray-400"> · {t('projectDetail.entireProject')}</span>
                          )}
                        </p>
                        {!isEditingEstimatedBudget && (
                          <IconButton
                            label={t('common.edit')}
                            icon={<Pencil className="h-3.5 w-3.5" strokeWidth={1.5} />}
                            size="sm"
                            onClick={handleStartEditEstimatedBudget}
                          />
                        )}
                      </div>
                      {isEditingEstimatedBudget ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={estimatedBudgetInput}
                            onChange={(e) => setEstimatedBudgetInput(e.target.value)}
                            className="flex-1 rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:border-primary-500 focus:ring-1 focus:ring-primary-500"
                            autoFocus
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveEstimatedBudget();
                              if (e.key === 'Escape') handleCancelEditEstimatedBudget();
                            }}
                          />
                          <IconButton
                            label={t('common.save')}
                            icon={<Check className="h-4 w-4" strokeWidth={2} />}
                            onClick={handleSaveEstimatedBudget}
                            disabled={isSavingEstimatedBudget}
                            className="text-green-600 hover:text-green-700 hover:bg-green-50"
                          />
                          <IconButton
                            label={t('common.cancel')}
                            icon={<X className="h-4 w-4" strokeWidth={2} />}
                            onClick={handleCancelEditEstimatedBudget}
                          />
                        </div>
                      ) : (
                        <p className="text-xl font-bold text-gray-900">
                          {budget.totalEstimated > 0 ? fmtCurrency(budget.totalEstimated) : t('projectDetail.notSet')}
                        </p>
                      )}
                    </div>
                    
                    <div>
                      <p className="text-xs text-gray-500 mb-1">{t('projectDetail.totalActual')}</p>
                      <p className="text-xl font-bold text-gray-900">
                        {fmtCurrency(budgetFigures.total)}
                      </p>
                      
                      {/* Breakdown of actual costs */}
                      <div className="mt-2 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-gray-500">{t('projectDetail.fromBudgetItems')}</span>
                          <span className="font-medium text-gray-700 tabular-nums">
                            {fmtCurrency(budgetFigures.fromItems)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-1">
                            <span className="text-gray-500">{t('projectDetail.fromTasks')}</span>
                            {!isBudgetFiltered && (
                              <button
                                onClick={handleRecalculateTasksCosts}
                                disabled={isRecalculatingTasks}
                                className="p-0.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded transition-colors"
                                title={t('projectDetail.recalculateTasksCosts')}
                              >
                                <RefreshCw
                                  className={`w-3.5 h-3.5 ${isRecalculatingTasks ? 'animate-spin' : ''}`}
                                  strokeWidth={2}
                                />
                              </button>
                            )}
                          </div>
                          <span className="font-medium text-gray-700 tabular-nums">
                            {fmtCurrency(budgetFigures.fromTasks)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <Divider />

                    {isBudgetFiltered ? (
                      <div>
                        <p className="text-xs text-gray-500 mb-1">{t('projectDetail.shareOfProjectTotal')}</p>
                        <p className="text-lg font-bold text-gray-900">{budgetFigures.shareOfProject}%</p>
                        <div className="mt-2 h-1 w-full rounded-full bg-subtle overflow-hidden">
                          <div
                            className="h-full rounded-full bg-primary-500 transition-[width]"
                            style={{ width: `${Math.min(budgetFigures.shareOfProject, 100)}%` }}
                          />
                        </div>
                      </div>
                    ) : (
                      <div>
                        <p className="text-xs text-gray-500 mb-1">{t('projectDetail.variance')}</p>
                        <p
                          className={`text-lg font-bold ${
                            budget.totalActual > budget.totalEstimated
                              ? 'text-red-600'
                              : 'text-green-600'
                          }`}
                        >
                          {fmtCurrency(budget.totalActual - budget.totalEstimated)}
                        </p>
                      </div>
                    )}

                    {!isBudgetFiltered && budget.totalEstimated > 0 && (
                      <div>
                        <p className="text-xs text-gray-500 mb-1">{t('projectDetail.spent')}</p>
                        <p className="text-lg font-bold text-gray-900">
                          {Math.round((budget.totalActual / budget.totalEstimated) * 100)}%
                        </p>
                      </div>
                    )}

                    <Divider />

                    <div className="pt-1">
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={handleDeleteBudget}
                      >
                        {t('projectDetail.removeBudget')}
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Budget Items */}
            {budget && budgetItems.length > 0 && (
              <Card>
                <CardHeader
                  title={t('projectDetail.budgetItems')}
                  action={
                    milestones.length > 0 ? (
                      <div className="-my-1">
                        <MilestoneFilter
                          milestones={milestones}
                          value={budgetItemsMilestoneFilter}
                          onChange={setBudgetItemsMilestoneFilter}
                        />
                      </div>
                    ) : null
                  }
                />
                <CardContent>
                  <MilestoneFilterChip
                    className="mb-3"
                    milestones={milestones}
                    value={budgetItemsMilestoneFilter}
                    onClear={() => setBudgetItemsMilestoneFilter(MILESTONE_FILTER_ALL)}
                  />
                  <BudgetItemsList 
                    items={budgetItems}
                    milestones={milestones}
                    milestoneFilter={budgetItemsMilestoneFilter}
                    showCard={false}
                    onEditItem={handleEditBudgetItem}
                    onDeleteItem={handleDeleteBudgetItem}
                  />
                </CardContent>
              </Card>
            )}

            {/* Quick Stats */}
            <Card>
              <CardHeader
                title={t('projectDetail.quickStats')}
                action={
                  config.reports.enabled ? (
                    <IconButton
                      label={t('projectDetail.expandQuickStats')}
                      icon={<Maximize2 className="h-4 w-4" strokeWidth={1.5} />}
                      onClick={() => setIsReportOpen(true)}
                    />
                  ) : undefined
                }
              />
              <CardContent>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-gray-600">{t('projectDetail.milestones')}</span>
                    <span className="text-sm font-medium text-gray-900">
                      {milestones.length}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-gray-600">{t('projectDetail.tasks')}</span>
                    <span className="text-sm font-medium text-gray-900">
                      {tasks.length}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-gray-600">{t('projectDetail.progress')}</span>
                    <span className="text-sm font-medium text-gray-900">
                      {progress}%
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Milestone Form Modal */}
        {id && (
          <MilestoneForm
            isOpen={isMilestoneFormOpen}
            onClose={handleMilestoneFormClose}
            onSuccess={handleMilestoneFormSuccess}
            projectId={id}
            existingMilestonesCount={milestones.length}
            milestone={editingMilestone}
          />
        )}

        {/* Task Form Modal */}
        {id && (
          <TaskForm
            isOpen={isTaskFormOpen}
            onClose={handleTaskFormClose}
            onSuccess={handleTaskFormSuccess}
            projectId={id}
            task={editingTask}
          />
        )}

        {/* Work Items Library Modal */}
        {id && (
          <WorkItemsLibraryModal
            isOpen={isWorkItemsModalOpen}
            onClose={handleWorkItemsModalClose}
            onSuccess={handleWorkItemsModalSuccess}
            projectId={id}
          />
        )}

        {/* Task Detail Modal */}
        <TaskDetail
          isOpen={isTaskDetailOpen}
          onClose={handleTaskDetailClose}
          task={selectedTask}
          onEdit={handleEditTaskFromDetail}
          onTaskUpdate={handleTaskUpdate}
          onStatusChange={handleTaskStatusChange}
          onTaskDelete={handleTaskDelete}
        />

        {/* Document Upload Modal */}
        {id && (
          <DocumentUpload
            isOpen={isDocumentUploadOpen}
            onClose={handleDocumentUploadClose}
            onSuccess={handleDocumentUploadSuccess}
            projectId={id}
          />
        )}

        {/* Photo Upload Modal */}
        {id && (
          <PhotoUpload
            isOpen={isPhotoUploadOpen}
            onClose={handlePhotoUploadClose}
            onSuccess={handlePhotoUploadSuccess}
            projectId={id}
            milestones={milestones}
          />
        )}

        {/* Budget Item Form Modal */}
        {budget && id && (
          <BudgetItemForm
            isOpen={isBudgetItemFormOpen}
            onClose={handleBudgetItemFormClose}
            onSuccess={handleBudgetItemFormSuccess}
            budgetId={budget.id}
            projectId={id}
            budgetItem={editingBudgetItem}
          />
        )}

        {/* Export Milestone Selection Modal */}
        <Modal
          isOpen={isExportMilestoneSelectOpen}
          onClose={() => setIsExportMilestoneSelectOpen(false)}
          title={t('projectDetail.exportToPdf')}
          size="sm"
        >
          <div className="space-y-4">
            <p className="text-sm text-gray-600">{t('projectDetail.exportMilestoneHint')}</p>
            <Select
              label={t('projectDetail.exportMilestone')}
              name="exportMilestoneId"
              value={exportMilestoneId}
              onChange={(e) => setExportMilestoneId(e.target.value)}
              options={[
                { value: '', label: t('projectDetail.allProject') },
                ...milestones.map((m) => ({ value: m.id, label: m.name })),
              ]}
              fullWidth
            />
          </div>
          <ModalFooter>
            <Button
              variant="secondary"
              onClick={() => setIsExportMilestoneSelectOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={handleExportWithMilestone}
              loading={isExportingBudget}
            >
              {t('projectDetail.exportToPdf')}
            </Button>
          </ModalFooter>
        </Modal>

        {/* Project Report Modal — flag-gated; fetches only while open */}
        {config.reports.enabled && id && (
          <ProjectReportModal
            projectId={id}
            isOpen={isReportOpen}
            onClose={() => setIsReportOpen(false)}
          />
        )}
    </Container>
  );
};
