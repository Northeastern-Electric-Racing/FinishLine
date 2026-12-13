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

// the retrospective box above a bar: its height (in px, since its outline is drawn as an SVG path), and its dotted
// outline's thickness, gap between dots, and corner rounding
export const RETRO_BOX_HEIGHT_PX = 28;
export const RETRO_BOX_LINE_WIDTH_PX = 2;
export const RETRO_BOX_DOT_SPACING_PX = 5;
export const RETRO_BOX_CORNER_RADIUS_PX = 4;

// the label is inside the box, inset from its outline so its background doesn't cover the dots
// runs past the box's right edge rather than being cut off
// background covers the outline and any dependency arrow passing behind it
export const retroBracketLabelStyles = (color: string, backgroundColor: string): CSSProperties => {
  return {
    color,
    backgroundColor,
    width: 'fit-content', // the background covers just the text
    marginLeft: '3px',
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
