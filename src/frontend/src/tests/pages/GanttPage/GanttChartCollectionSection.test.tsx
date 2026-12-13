/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { render, screen, fireEvent } from '../../test-support/test-utils';
import GanttChartCollectionSection from '../../../pages/GanttPage/GanttChart/GanttChartCollectionSection';
import { GanttEditability } from '../../../pages/GanttPage/GanttChart/GanttChart';
import { GanttCollection, GanttTask, GanttTimeWindow, getGanttScale } from '../../../utils/gantt.utils';

// the rows themselves are covered elsewhere; here we only care whether they're drawn in edit mode
vi.mock('../../../pages/GanttPage/GanttChart/GanttChartSection', () => ({
  __esModule: true,
  default: ({ isEditMode }: { isEditMode: boolean }) => <div>{isEditMode ? 'edit rows' : 'view rows'}</div>
}));

const collection = {
  id: 'team-1',
  element: { teamId: 'team-1' },
  title: 'Data & Controls',
  tasks: [{ id: 'project-1' } as GanttTask<unknown>]
} as GanttCollection<unknown, unknown>;

const editability = {
  onEditPressed: vi.fn(),
  onSavePressed: vi.fn(),
  onCancelChanges: vi.fn(),
  onNewTaskPressed: vi.fn(),
  createTaskTitle: 'Create New Project'
} as unknown as GanttEditability<unknown, unknown>;

const renderSection = (editable: boolean) => (
  <GanttChartCollectionSection
    scale={getGanttScale(new Date(2026, 0, 5), new Date(2026, 2, 2), GanttTimeWindow.Month)}
    collection={collection}
    editability={editable ? editability : undefined}
    toggleExpanded={vi.fn()}
    expanded={new Set()}
  />
);

describe('GanttChartCollectionSection', () => {
  it('never draws edit rows once the chart becomes read-only', () => {
    const { rerender } = render(renderSection(true));
    fireEvent.click(screen.getByTestId('EditIcon'));
    expect(screen.getByText('edit rows')).toBeInTheDocument();

    // e.g. switching to the retrospective view while this team is in edit mode
    rerender(renderSection(false));

    expect(screen.getByText('view rows')).toBeInTheDocument();
    expect(screen.queryByText('Save')).not.toBeInTheDocument();
  });

  it('is still in edit mode when the chart becomes editable again', () => {
    const { rerender } = render(renderSection(true));
    fireEvent.click(screen.getByTestId('EditIcon'));
    rerender(renderSection(false));

    rerender(renderSection(true));

    expect(screen.getByText('edit rows')).toBeInTheDocument();
    expect(screen.getByText('Save')).toBeInTheDocument();
  });
});
