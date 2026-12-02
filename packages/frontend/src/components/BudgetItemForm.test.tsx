import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { BudgetItemForm } from './BudgetItemForm';
import { BudgetCategory } from './BudgetItemsList';
import { apiClient } from '../utils/api';

vi.mock('../utils/api', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
  },
}));

describe('BudgetItemForm', () => {
  const mockOnClose = vi.fn();
  const mockOnSuccess = vi.fn();
  const budgetId = 'budget-123';

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiClient.get).mockResolvedValue([]);
  });

  describe('Create Mode', () => {
    it('renders create form with empty fields', () => {
      render(
        <BudgetItemForm
          isOpen={true}
          onClose={mockOnClose}
          onSuccess={mockOnSuccess}
          budgetId={budgetId}
          projectId="project-123"
        />
      );

      expect(screen.getByText('Add Budget Item')).toBeInTheDocument();
      expect(screen.getByLabelText(/item name/i)).toHaveValue('');
      expect(screen.getByLabelText(/category/i)).toHaveValue(BudgetCategory.MATERIALS);
      expect(screen.getByLabelText(/cost/i)).toHaveValue(0);
    });

    it('validates required fields', async () => {
      render(
        <BudgetItemForm
          isOpen={true}
          onClose={mockOnClose}
          onSuccess={mockOnSuccess}
          budgetId={budgetId}
          projectId="project-123"
        />
      );

      // Clear cost field to trigger "Cost is required" (default is '0')
      fireEvent.change(screen.getByLabelText(/cost/i), { target: { value: '' } });
      const submitButton = screen.getByRole('button', { name: /add item/i });
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(screen.getByText('Item name is required')).toBeInTheDocument();
        expect(screen.getByText('Cost is required')).toBeInTheDocument();
      });

      expect(apiClient.post).not.toHaveBeenCalled();
    });

    it('validates numeric fields', async () => {
      render(
        <BudgetItemForm
          isOpen={true}
          onClose={mockOnClose}
          onSuccess={mockOnSuccess}
          budgetId={budgetId}
          projectId="project-123"
        />
      );

      const nameInput = screen.getByLabelText(/item name/i);
      const costInput = screen.getByLabelText(/cost/i);

      fireEvent.change(nameInput, { target: { value: 'Test Item' } });
      fireEvent.change(costInput, { target: { value: '-100' } });

      const submitButton = screen.getByRole('button', { name: /add item/i });
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(screen.getByText('Cost cannot be negative')).toBeInTheDocument();
      });

      expect(apiClient.post).not.toHaveBeenCalled();
    });

    it('creates budget item with valid data', async () => {
      vi.mocked(apiClient.post).mockResolvedValueOnce({
        id: 'item-123',
        budgetId,
        name: 'Lumber',
        category: BudgetCategory.MATERIALS,
        actualCost: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      render(
        <BudgetItemForm
          isOpen={true}
          onClose={mockOnClose}
          onSuccess={mockOnSuccess}
          budgetId={budgetId}
          projectId="project-123"
        />
      );

      fireEvent.change(screen.getByLabelText(/item name/i), {
        target: { value: 'Lumber' },
      });
      fireEvent.change(screen.getByLabelText(/category/i), {
        target: { value: BudgetCategory.MATERIALS },
      });
      fireEvent.change(screen.getByLabelText(/cost/i), {
        target: { value: '0' },
      });
      fireEvent.change(screen.getByLabelText(/notes/i), {
        target: { value: 'For framing' },
      });

      const submitButton = screen.getByRole('button', { name: /add item/i });
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(apiClient.post).toHaveBeenCalledWith(`/api/budgets/${budgetId}/items`, {
          name: 'Lumber',
          category: BudgetCategory.MATERIALS,
          milestoneId: undefined,
          actualCost: 0,
          notes: 'For framing',
        });
        expect(mockOnSuccess).toHaveBeenCalled();
        expect(mockOnClose).toHaveBeenCalled();
      });
    });

    it('handles API errors during creation', async () => {
      vi.mocked(apiClient.post).mockRejectedValueOnce(new Error('Network error'));

      render(
        <BudgetItemForm
          isOpen={true}
          onClose={mockOnClose}
          onSuccess={mockOnSuccess}
          budgetId={budgetId}
          projectId="project-123"
        />
      );

      fireEvent.change(screen.getByLabelText(/item name/i), {
        target: { value: 'Test Item' },
      });
      fireEvent.change(screen.getByLabelText(/cost/i), {
        target: { value: '1000' },
      });

      const submitButton = screen.getByRole('button', { name: /add item/i });
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(screen.getByText(/network error/i)).toBeInTheDocument();
      });

      expect(mockOnSuccess).not.toHaveBeenCalled();
      expect(mockOnClose).not.toHaveBeenCalled();
    });
  });

  describe('Edit Mode', () => {
    const existingItem = {
      id: 'item-123',
      name: 'Existing Item',
      category: BudgetCategory.LABOR,
      actualCost: 2800,
      notes: 'Original notes',
    };

    it('renders edit form with existing data', () => {
      render(
        <BudgetItemForm
          isOpen={true}
          onClose={mockOnClose}
          onSuccess={mockOnSuccess}
          budgetId={budgetId}
          projectId="project-123"
          budgetItem={existingItem}
        />
      );

      expect(screen.getByText('Edit Budget Item')).toBeInTheDocument();
      expect(screen.getByLabelText(/item name/i)).toHaveValue('Existing Item');
      expect(screen.getByLabelText(/category/i)).toHaveValue(BudgetCategory.LABOR);
      expect(screen.getByLabelText(/cost/i)).toHaveValue(2800);
      expect(screen.getByLabelText(/notes/i)).toHaveValue('Original notes');
    });

    it('updates budget item with modified data', async () => {
      vi.mocked(apiClient.put).mockResolvedValueOnce({
        ...existingItem,
        name: 'Updated Item',
        actualCost: 3200,
      });

      render(
        <BudgetItemForm
          isOpen={true}
          onClose={mockOnClose}
          onSuccess={mockOnSuccess}
          budgetId={budgetId}
          projectId="project-123"
          budgetItem={existingItem}
        />
      );

      fireEvent.change(screen.getByLabelText(/item name/i), {
        target: { value: 'Updated Item' },
      });
      fireEvent.change(screen.getByLabelText(/cost/i), {
        target: { value: '3200' },
      });

      const submitButton = screen.getByRole('button', { name: /update item/i });
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(apiClient.put).toHaveBeenCalledWith(`/api/budget-items/${existingItem.id}`, {
          name: 'Updated Item',
          category: BudgetCategory.LABOR,
          milestoneId: undefined,
          actualCost: 3200,
          notes: 'Original notes',
        });
        expect(mockOnSuccess).toHaveBeenCalled();
        expect(mockOnClose).toHaveBeenCalled();
      });
    });
  });

  describe('Expense date (expenseDate)', () => {
    const renderCreate = () =>
      render(
        <BudgetItemForm
          isOpen={true}
          onClose={mockOnClose}
          onSuccess={mockOnSuccess}
          budgetId={budgetId}
          projectId="project-123"
        />
      );

    const renderEdit = (expenseDate?: string | null) =>
      render(
        <BudgetItemForm
          isOpen={true}
          onClose={mockOnClose}
          onSuccess={mockOnSuccess}
          budgetId={budgetId}
          projectId="project-123"
          budgetItem={{
            id: 'item-123',
            name: 'Existing Item',
            category: BudgetCategory.LABOR,
            actualCost: 2800,
            expenseDate,
          }}
        />
      );

    it('renders the expense date field with help text about the creation-date fallback', () => {
      renderCreate();

      expect(screen.getByLabelText(/expense date/i)).toHaveAttribute('type', 'date');
      expect(screen.getByText(/reports use the date this item was created/i)).toBeInTheDocument();
    });

    it('submits expenseDate when provided', async () => {
      vi.mocked(apiClient.post).mockResolvedValueOnce({ id: 'item-123' });
      renderCreate();

      fireEvent.change(screen.getByLabelText(/item name/i), { target: { value: 'Lumber' } });
      fireEvent.change(screen.getByLabelText(/expense date/i), {
        target: { value: '2024-05-10' },
      });
      fireEvent.click(screen.getByRole('button', { name: /add item/i }));

      await waitFor(() => {
        expect(apiClient.post).toHaveBeenCalledTimes(1);
      });
      const [url, payload] = vi.mocked(apiClient.post).mock.calls[0] as [string, any];
      expect(url).toBe(`/api/budgets/${budgetId}/items`);
      expect(payload.expenseDate).toBe('2024-05-10');
    });

    it('omits expenseDate when left blank', async () => {
      vi.mocked(apiClient.post).mockResolvedValueOnce({ id: 'item-123' });
      renderCreate();

      fireEvent.change(screen.getByLabelText(/item name/i), { target: { value: 'Lumber' } });
      fireEvent.click(screen.getByRole('button', { name: /add item/i }));

      await waitFor(() => {
        expect(apiClient.post).toHaveBeenCalledTimes(1);
      });
      const payload = vi.mocked(apiClient.post).mock.calls[0][1] as any;
      expect(payload.expenseDate).toBeUndefined();
    });

    it('pre-populates expenseDate from the item being edited', () => {
      renderEdit('2024-05-10');

      expect(screen.getByLabelText(/expense date/i)).toHaveValue('2024-05-10');
    });

    it('sends null to clear a previously set expense date', async () => {
      vi.mocked(apiClient.put).mockResolvedValueOnce({ id: 'item-123' });
      renderEdit('2024-05-10');

      fireEvent.change(screen.getByLabelText(/expense date/i), { target: { value: '' } });
      fireEvent.click(screen.getByRole('button', { name: /update item/i }));

      await waitFor(() => {
        expect(apiClient.put).toHaveBeenCalledTimes(1);
      });
      const payload = vi.mocked(apiClient.put).mock.calls[0][1] as any;
      expect(payload.expenseDate).toBeNull();
    });

    it('omits expenseDate on edit when the item never had one and it is left blank', async () => {
      vi.mocked(apiClient.put).mockResolvedValueOnce({ id: 'item-123' });
      renderEdit(null);

      fireEvent.click(screen.getByRole('button', { name: /update item/i }));

      await waitFor(() => {
        expect(apiClient.put).toHaveBeenCalledTimes(1);
      });
      const payload = vi.mocked(apiClient.put).mock.calls[0][1] as any;
      expect(payload.expenseDate).toBeUndefined();
    });
  });

  describe('Category Selection', () => {
    it('displays all budget categories', () => {
      render(
        <BudgetItemForm
          isOpen={true}
          onClose={mockOnClose}
          onSuccess={mockOnSuccess}
          budgetId={budgetId}
          projectId="project-123"
        />
      );

      const categorySelect = screen.getByLabelText(/category/i);
      const options = Array.from(categorySelect.querySelectorAll('option'));
      const optionValues = options.map((opt) => opt.getAttribute('value'));

      expect(optionValues).toContain(BudgetCategory.LABOR);
      expect(optionValues).toContain(BudgetCategory.MATERIALS);
      expect(optionValues).toContain(BudgetCategory.EQUIPMENT);
      expect(optionValues).toContain(BudgetCategory.SUBCONTRACTORS);
      expect(optionValues).toContain(BudgetCategory.PERMITS);
      expect(optionValues).toContain(BudgetCategory.CONTINGENCY);
      expect(optionValues).toContain(BudgetCategory.OTHER);
    });
  });

  describe('Form Interactions', () => {
    it('clears field errors when user types', async () => {
      render(
        <BudgetItemForm
          isOpen={true}
          onClose={mockOnClose}
          onSuccess={mockOnSuccess}
          budgetId={budgetId}
          projectId="project-123"
        />
      );

      const submitButton = screen.getByRole('button', { name: /add item/i });
      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(screen.getByText('Item name is required')).toBeInTheDocument();
      });

      const nameInput = screen.getByLabelText(/item name/i);
      fireEvent.change(nameInput, { target: { value: 'New Item' } });

      await waitFor(() => {
        expect(screen.queryByText('Item name is required')).not.toBeInTheDocument();
      });
    });

    it('calls onClose when cancel button is clicked', () => {
      render(
        <BudgetItemForm
          isOpen={true}
          onClose={mockOnClose}
          onSuccess={mockOnSuccess}
          budgetId={budgetId}
          projectId="project-123"
        />
      );

      const cancelButton = screen.getByRole('button', { name: /cancel/i });
      fireEvent.click(cancelButton);

      expect(mockOnClose).toHaveBeenCalled();
    });
  });
});
