import { CSSProperties } from 'react';
import { GanttTask } from '../../../../../utils/gantt.utils';

// A single grid cell the width of the chart; everything in the row stacks in that cell at its own offset
export const ganttTaskBarBackgroundStyles = (chartWidthPx: number): CSSProperties => {
  return {
    width: chartWidthPx,
    display: 'grid',
    gridTemplateRows: `repeat(1, minmax(0, 1fr))`,
    gridTemplateColumns: `${chartWidthPx}px`
  };
};

// Places an element inside the row at its pixel position on the chart
export const ganttElementPositionStyles = ({ left, width }: { left: number; width: number }): CSSProperties => {
  return {
    gridRow: 1,
    gridColumn: 1,
    justifySelf: 'start',
    marginLeft: left,
    width
  };
};

export const ganttTaskBarContainerStyles = (): CSSProperties => {
  return {
    position: 'relative',
    width: '100%',
    marginTop: 10
  };
};

export const webKitBoxContainerStyles = (): CSSProperties => {
  return {
    height: '100%',
    width: '100%',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    overflow: 'visible'
  };
};

export const webKitBoxStyles = (): CSSProperties => {
  return {
    padding: '0.25rem',
    overflow: 'hidden',
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 1,
    userSelect: 'none'
  };
};

export const taskNameContainerStyles = <T>(task: GanttTask<T>): CSSProperties => {
  return {
    color: task.styles ? task.styles.color : '#ffffff',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    padding: '0.25rem'
  };
};

// room above a bar for its original-dates bracket in the retrospective view
export const RETRO_BRACKET_HEIGHT = '1.5rem';

// thickness of the retrospective box's dotted outline
export const RETRO_BOX_BORDER_PX = 2;

// the label sits inside the top of the bracket, and runs past its right edge rather than being cut off when the
// original span is short. Its background covers the bracket's edge and any dependency arrow passing behind it
export const retroBracketLabelStyles = (color: string, backgroundColor: string): CSSProperties => {
  return {
    color,
    backgroundColor,
    width: 'fit-content', // the background covers just the text
    position: 'relative',
    zIndex: 3,
    fontSize: '0.75rem',
    lineHeight: 1,
    whiteSpace: 'nowrap',
    padding: '0.2rem 0.3rem'
  };
};

// the name and actual dates on a retrospective bar share one line the height of the bar. When the dates don't fit
// whole, they wrap onto a second line that's hidden, so a short bar shows just its name
export const retroNameAndDatesStyles = (): CSSProperties => {
  return {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    height: '2rem',
    overflow: 'hidden',
    minWidth: 0
  };
};

// the actual dates after the name on a retrospective bar; never squeezed, only shown when they fit
export const retroActualDatesStyles = <T>(task: GanttTask<T>): CSSProperties => {
  return {
    ...taskNameContainerStyles(task),
    fontSize: '0.75rem',
    flexShrink: 0
  };
};
