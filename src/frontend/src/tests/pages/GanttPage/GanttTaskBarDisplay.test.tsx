/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { render, screen, fireEvent } from '../../test-support/test-utils';
import { ArcherContainer } from 'react-archer';
import GanttTaskBarDisplay from '../../../pages/GanttPage/GanttChart/GanttChartComponents/GanttTaskBar/GanttTaskBarDisplay';
import { GanttTask, GanttTimeWindow, getElementPositionPx, getGanttScale } from '../../../utils/gantt.utils';

const scale = getGanttScale(new Date('2026-01-05T00:00:00Z'), new Date('2026-04-06T00:00:00Z'), GanttTimeWindow.Month);

const originalStart = new Date('2026-02-02T00:00:00Z');
const originalEnd = new Date('2026-02-16T00:00:00Z');

const buildTask = (overrides: Partial<GanttTask<unknown>> = {}): GanttTask<unknown> => ({
  id: 'wp-1',
  element: {},
  name: 'Bodywork',
  start: new Date('2026-02-09T00:00:00Z'),
  end: new Date('2026-03-02T00:00:00Z'),
  blocking: [],
  children: [],
  overlays: [],
  events: [],
  root: false,
  ...overrides
});

const renderBar = (task: GanttTask<unknown>, handleOnMouseOver = vi.fn()) =>
  render(
    <ArcherContainer>
      <GanttTaskBarDisplay
        scale={scale}
        task={task}
        handleOnMouseOver={handleOnMouseOver}
        handleOnMouseLeave={vi.fn()}
        onShowChildrenToggle={vi.fn()}
        isExpanded={false}
        highlightTaskComparator={() => false}
        highlightSubtaskComparator={() => false}
      />
    </ArcherContainer>
  );

describe('GanttTaskBarDisplay retrospective bracket', () => {
  const retroTask = buildTask({ retro: { comparativeStart: originalStart, comparativeEnd: originalEnd } });

  it('labels the bracket with the original dates', () => {
    renderBar(retroTask);
    expect(screen.getByText('Original: 02/02/2026 – 02/16/2026')).toBeInTheDocument();
  });

  it('spans the original dates, not the actual ones', () => {
    renderBar(retroTask);
    const { left, width } = getElementPositionPx(originalStart, originalEnd, scale);
    const bracket = screen.getByTestId('retro-bracket');
    expect(bracket.style.marginLeft).toBe(`${left}px`);
    expect(bracket.style.width).toBe(`${width}px`);
  });

  it('is open at the bottom', () => {
    renderBar(retroTask);
    const bracket = screen.getByTestId('retro-bracket');
    expect(bracket.style.borderTop).toContain('dotted');
    expect(bracket.style.borderLeft).toContain('dotted');
    expect(bracket.style.borderRight).toContain('dotted');
    expect(bracket.style.borderBottom).toBe('');
  });

  it('lets the mouse pass through to the bars underneath', () => {
    const handleOnMouseOver = vi.fn();
    renderBar(retroTask, handleOnMouseOver);
    const bracket = screen.getByTestId('retro-bracket');

    expect(bracket.style.pointerEvents).toBe('none');
    fireEvent.mouseOver(bracket);
    fireEvent.mouseEnter(bracket);
    expect(handleOnMouseOver).not.toHaveBeenCalled();
  });

  it('shows the actual dates on the bar', () => {
    renderBar(retroTask);
    expect(screen.getByText('02/09/2026 – 03/02/2026')).toBeInTheDocument();
  });

  it('has no bracket when the original dates are unknown, but still shows the actual dates', () => {
    renderBar(buildTask({ retro: {} }));
    expect(screen.queryByTestId('retro-bracket')).not.toBeInTheDocument();
    expect(screen.getByText('02/09/2026 – 03/02/2026')).toBeInTheDocument();
  });

  it('draws nothing extra outside the retrospective view', () => {
    renderBar(buildTask());
    expect(screen.queryByTestId('retro-bracket')).not.toBeInTheDocument();
    expect(screen.queryByText('02/09/2026 – 03/02/2026')).not.toBeInTheDocument();
    expect(screen.getByText('Bodywork')).toBeInTheDocument();
  });
});
