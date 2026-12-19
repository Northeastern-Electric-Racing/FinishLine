/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { render } from '../../test-support/test-utils';
import { addMonths } from 'date-fns';
import { GanttChartTimeline } from '../../../pages/GanttPage/GanttChart/GanttChartComponents/GanttChartTimeline';
import { GanttTimeWindow, getGanttScale } from '../../../utils/gantt.utils';

// a chart around today, so today's column is on it
const scale = getGanttScale(addMonths(new Date(), -1), addMonths(new Date(), 1), GanttTimeWindow.Month);

describe('GanttChartTimeline scrolling to today', () => {
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    scrollIntoView.mockClear();
    // jsdom doesn't lay anything out, so it has no scrollIntoView
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  it('scrolls to today when it first shows', () => {
    render(<GanttChartTimeline scale={scale} todayClickCount={0} />);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('scrolls back to today each time it is asked to', () => {
    const { rerender } = render(<GanttChartTimeline scale={scale} todayClickCount={0} />);

    rerender(<GanttChartTimeline scale={scale} todayClickCount={1} />);
    rerender(<GanttChartTimeline scale={scale} todayClickCount={2} />);

    expect(scrollIntoView).toHaveBeenCalledTimes(3);
    expect(scrollIntoView).toHaveBeenLastCalledWith(expect.objectContaining({ inline: 'center' }));
  });
});
