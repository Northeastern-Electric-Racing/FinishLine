/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { render, screen, fireEvent } from '../../test-support/test-utils';
import { ArcherContainer } from 'react-archer';
import GanttTaskBarDisplay from '../../../pages/GanttPage/GanttChart/GanttChartComponents/GanttTaskBar/GanttTaskBarDisplay';
import { RETRO_BOX_HEIGHT_PX } from '../../../pages/GanttPage/GanttChart/GanttChartComponents/GanttTaskBar/GanttTaskBarDisplayStyles';
import {
  GanttTask,
  GanttTimeWindow,
  getElementPositionPx,
  getGanttScale,
  getRetroBoxOutlinePath
} from '../../../utils/gantt.utils';

// dates arrive on the page as local midnight
const scale = getGanttScale(new Date(2026, 0, 5), new Date(2026, 3, 6), GanttTimeWindow.Month);

const originalStart = new Date(2026, 1, 2);
const originalEnd = new Date(2026, 1, 16);

const buildTask = (overrides: Partial<GanttTask<unknown>> = {}): GanttTask<unknown> => ({
  id: 'wp-1',
  element: {},
  name: 'Bodywork',
  start: new Date(2026, 1, 9),
  end: new Date(2026, 2, 2),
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

  it('draws its outline as one dotted line, only along the bottom where the bar is not underneath', () => {
    // originally 02/02 – 02/16, now 02/09 – 03/02: the bottom runs from the box's start to where the bar starts
    renderBar(retroTask);
    const box = getElementPositionPx(originalStart, originalEnd, scale);
    const bar = getElementPositionPx(retroTask.start, retroTask.end, scale);

    const outline = screen.getByTestId('retro-bracket-outline');
    expect(outline.getAttribute('d')).toBe(
      getRetroBoxOutlinePath(box.width, RETRO_BOX_HEIGHT_PX, [{ left: 0, width: bar.left - box.left }], 4)
    );
    expect(outline.getAttribute('stroke-dasharray')).toBe('0 5');
    expect(outline.getAttribute('stroke-linecap')).toBe('round');
  });

  it('has no bottom when the bar sits right under it', () => {
    renderBar(buildTask({ retro: { comparativeStart: new Date(2026, 1, 9), comparativeEnd: new Date(2026, 2, 2) } }));
    const box = getElementPositionPx(new Date(2026, 1, 9), new Date(2026, 2, 2), scale);

    expect(screen.getByTestId('retro-bracket-outline').getAttribute('d')).toBe(
      getRetroBoxOutlinePath(box.width, RETRO_BOX_HEIGHT_PX, [], 4)
    );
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

  it('gives the label a background so lines passing behind it are hidden', () => {
    renderBar(retroTask);
    const label = screen.getByText('Original: 02/02/2026 – 02/16/2026');

    expect(label).toHaveStyle({ width: 'fit-content', position: 'relative', marginLeft: '3px' });
    expect(getComputedStyle(label).backgroundColor).not.toMatch(/^$|transparent|rgba\(0, 0, 0, 0\)/);
  });

  it('never squeezes the dates on the bar, so on a short bar they move to a hidden line instead', () => {
    renderBar(retroTask);
    const dates = screen.getByText('02/09/2026 – 03/02/2026');

    expect(dates).toHaveStyle({ flexShrink: '0' });
    expect(dates.parentElement).toHaveStyle({ flexWrap: 'wrap', overflow: 'hidden', height: '2rem' });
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
