/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { render, screen, fireEvent } from '../../test-support/test-utils';
import { ArcherContainer } from 'react-archer';
import { GanttTaskBarEditView } from '../../../pages/GanttPage/GanttChart/GanttChartComponents/GanttTaskBar/GanttTaskBarEditView';
import { GanttTask, GanttTimeWindow, getGanttScale } from '../../../utils/gantt.utils';

// Year view is about 2.4px a day, so a one-week bar is drawn at the minimum width, wider than its dates
const scale = getGanttScale(new Date(2026, 0, 5), new Date(2026, 11, 28), GanttTimeWindow.Year);

const oneWeekTask: GanttTask<unknown> = {
  id: 'wp-1',
  element: {},
  name: 'Bodywork',
  start: new Date(2026, 0, 5),
  end: new Date(2026, 0, 12),
  blocking: [],
  children: [],
  overlays: [],
  events: [],
  root: false
};

const renderBar = (createChange: () => void, task: GanttTask<unknown> = oneWeekTask) =>
  render(
    <ArcherContainer>
      <GanttTaskBarEditView scale={scale} task={task} createChange={createChange} onAddTaskPressed={vi.fn()} />
    </ArcherContainer>
  );

// grabs the resize handle at x = 500 and lets go after moving it the given number of pixels
const resize = (pixels: number) => {
  const handle = screen.getByTestId('gantt-resize-handle');
  fireEvent.mouseDown(handle, { clientX: 500 });
  fireEvent.mouseMove(handle, { clientX: 500 + pixels });
  fireEvent.mouseUp(handle, { clientX: 500 + pixels });
};

// a task's deadline is the last day it covers, so January 5 – 12 is 8 days: not a whole number of weeks
const eightDayTask: GanttTask<unknown> = { ...oneWeekTask, id: 'task-1', end: new Date(2026, 0, 12), endIsInclusive: true };

describe('GanttTaskBarEditView resizing', () => {
  it("doesn't change a short bar that's barely moved, even when it's drawn wider than its dates", () => {
    const createChange = vi.fn();
    renderBar(createChange);
    resize(1);
    expect(createChange).not.toHaveBeenCalled();
  });

  it('adds a week once the mouse has moved about a week', () => {
    const createChange = vi.fn();
    renderBar(createChange);
    resize(7 * scale.pixelsPerDay);
    expect(createChange).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'change-end-date', newEnd: new Date(2026, 0, 19) })
    );
  });

  it('never shrinks a bar below one week', () => {
    const createChange = vi.fn();
    renderBar(createChange);
    resize(-30 * scale.pixelsPerDay);
    expect(createChange).not.toHaveBeenCalled();
  });

  it("doesn't change a task that isn't a whole number of weeks long when it's barely moved", () => {
    const createChange = vi.fn();
    renderBar(createChange, eightDayTask);
    resize(1);
    expect(createChange).not.toHaveBeenCalled();
  });

  it('adds a whole week to a task that is not a whole number of weeks long', () => {
    const createChange = vi.fn();
    renderBar(createChange, eightDayTask);
    resize(7 * scale.pixelsPerDay);
    expect(createChange).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'change-end-date', newEnd: new Date(2026, 0, 19) })
    );
  });
});
